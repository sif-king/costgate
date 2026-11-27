#!/usr/bin/env bats

# tests/shell/hermes-proxy-switch.test.bats
# 守卫 agent-proxy-switch 的 set_hermes()：改 Hermes base_url 必须「先校验后写」。
# 2026-11-23 实测踩坑：老实现先写 model.base_url，再因缺 providers.custom.base_url
# 报错退出 —— 本机真实配置 provider=ollama 无 custom 块，一切就把主配置写成半截。
# 判据绑行为（在临时配置上真跑源码里的 Python 体），不绑「仓库现在长什么样」。

setup() {
  ROOT="$(cd "$(dirname "$BATS_TEST_FILENAME")/../.." && pwd)"
  TOOL="$ROOT/tools/agent-proxy-switch"
  TMP="$(mktemp -d)"
}

teardown() {
  rm -rf "$TMP"
}

# 从工具源码抽出 set_hermes 内的 python heredoc 体，写到 $TMP/body.py
extract_body() {
  node -e '
    const fs=require("fs");
    const src=fs.readFileSync(process.argv[1],"utf8");
    const m=src.match(/set_hermes\(\) \{[\s\S]*?NEW_URL="\$new_url" python3 - "\$HERMES_CFG" <<.PY.\n([\s\S]*?)\nPY/);
    if(!m){process.exit(2)}
    fs.writeFileSync(process.argv[2],m[1]);
  ' "$TOOL" "$TMP/body.py"
}

# 造一份「无 custom 块、provider=ollama」的同构配置
make_config() {
  cat > "$TMP/config.yaml" <<'YAML'
model:
  base_url: http://127.0.0.1:11434/v1
  default: qwen3.8:27b-mlx
  provider: ollama
  api_mode: chat_completions

providers:
  ollama:
    base_url: http://127.0.0.1:11434/v1
    name: ollama
  agnes:
    base_url: https://apihub.agnes-ai.com/v1
    name: agnes
YAML
}

run_body() {
  NEW_URL="http://127.0.0.1:18880/v1" python3 - "$TMP/config.yaml" "$TMP/body.py" <<'PY' 2>&1
import sys, runpy
cfg, body = sys.argv[1], sys.argv[2]
sys.argv = [body, cfg]
runpy.run_path(body, run_name="__main__")
PY
}

@test "set_hermes exists and source parses" {
  [ -f "$TOOL" ]
  grep -q 'set_hermes()' "$TOOL"
  bash -n "$TOOL"
}

@test "no custom block: rewrites model.base_url and active provider base_url" {
  extract_body
  make_config
  run run_body
  [ "$status" -eq 0 ] || { echo "$output" >&2; return 1; }
  local n
  n="$(grep -c 'base_url: http://127.0.0.1:18880/v1' "$TMP/config.yaml")"
  [ "$n" -eq 2 ] || { echo "期望 model + ollama 两处改成 18880，实际 $n 处" >&2; cat "$TMP/config.yaml" >&2; return 1; }
}

@test "no custom block: does not touch other providers" {
  extract_body
  make_config
  run run_body
  [ "$status" -eq 0 ] || return 1
  grep -q 'base_url: https://apihub.agnes-ai.com/v1' "$TMP/config.yaml" || {
    echo "agnes 的 base_url 被误改了" >&2; return 1;
  }
}

@test "missing model.base_url: abort before writing anything" {
  extract_body
  make_config
  # 删掉 model.base_url 这一行，制造「无处可写」
  sed -i '' '/^  base_url: http:\/\/127.0.0.1:11434\/v1$/d' "$TMP/config.yaml" 2>/dev/null || \
    sed -i '/^  base_url: http:\/\/127.0.0.1:11434\/v1$/d' "$TMP/config.yaml"
  local before after
  before="$(cat "$TMP/config.yaml")"
  run run_body
  [ "$status" -ne 0 ] || { echo "缺 model.base_url 时竟然成功" >&2; return 1; }
  after="$(cat "$TMP/config.yaml")"
  [ "$before" = "$after" ] || { echo "校验失败却改了文件（半写入回归）" >&2; return 1; }
}

@test "model present but provider base_url missing: abort without half-write" {
  extract_body
  cat > "$TMP/config.yaml" <<'YAML'
model:
  base_url: http://127.0.0.1:11434/v1
  default: qwen3.8:27b-mlx
  provider: ollama

providers:
  ollama:
    name: ollama
YAML
  local before after
  before="$(cat "$TMP/config.yaml")"
  run run_body
  [ "$status" -ne 0 ] || { echo "provider 无 base_url 时竟然成功" >&2; return 1; }
  after="$(cat "$TMP/config.yaml")"
  [ "$before" = "$after" ] || {
    echo "半写入：校验失败却把 model.base_url 改成了 18880" >&2;
    echo "--- after ---" >&2; cat "$TMP/config.yaml" >&2; return 1;
  }
}

@test "costgate owner is registered in detect_owner and switch case" {
  grep -q 'COSTGATE_HERMES_URL="http://127.0.0.1:18880/v1"' "$TOOL" || {
    echo "缺 costgate 目标 URL 常量" >&2; return 1;
  }
  grep -q '\[ "\$url" = "\$COSTGATE_HERMES_URL" \] && { echo costgate' "$TOOL" || {
    echo "detect_owner 不认 costgate" >&2; return 1;
  }
  grep -q '^        costgate)' "$TOOL" || {
    echo "switch_hermes 没有 costgate 分支" >&2; return 1;
  }
}
