#!/usr/bin/env bats

# BATS tests for docs/GUARD-MAP.md —— 「规则 → 守卫覆盖图」本身的自带守卫
# Run with: bats tests/shell/guard-coverage.test.bats
#
# 为什么给这张图写守卫：
#   它和 00-codebase-map.md 的区别在于——图会随守卫增减而失效。没有守卫的图，
#   三个月后就是「图里说守卫在，其实早删了」或「新加了一堆守卫，图上一个都没有」。
#   所以钉三件事：图里的路径还在、所有守卫都被登记、静默缺口段没被删空。
#   断言一律 `[[ … ]] || { …; return 1; }`：裸 [[ ]] 失败会被后面命令的返回码盖掉。

MAP="" PROJECT_ROOT=""

setup() {
  PROJECT_ROOT="$(cd "$(dirname "$BATS_TEST_FILENAME")/../.." && pwd)"
  MAP="$PROJECT_ROOT/docs/GUARD-MAP.md"
}

@test "guard map exists" {
  [ -f "$MAP" ]
}

@test "every path named in the guard map still exists" {
  local tok missing=""
  while IFS= read -r tok; do
    case "$tok" in
      ""|*"<"*|*">"*|*" "*|*"~"*|*":"*|*"*"*|*"http"*) continue ;;
    esac
    case "$tok" in
      */*) ;;
      *) continue ;;
    esac
    [ -e "$PROJECT_ROOT/$tok" ] || missing="$missing $tok"
  done < <(grep -oE '`[^`]+`' "$MAP" | tr -d '`' | sort -u)
  [ -z "$missing" ] || {
    echo "覆盖图里这些路径已经不存在了（文件被删/改名，图没跟上）：$missing" >&2
    return 1
  }
}

@test "every shell guard under tests/shell is registered in the guard map" {
  local f b missing=""
  for f in "$PROJECT_ROOT"/tests/shell/*.bats; do
    b="$(basename "$f")"
    grep -qF "$b" "$MAP" || missing="$missing $b"
  done
  [ -z "$missing" ] || { echo "这些 shell 守卫没登记到 docs/GUARD-MAP.md：$missing" >&2; return 1; }
}

@test "every node guard under multi-proxy-manager/tests/node is registered in the guard map" {
  local f b missing=""
  for f in "$PROJECT_ROOT"/multi-proxy-manager/tests/node/*.test.js; do
    b="$(basename "$f")"
    grep -qF "$b" "$MAP" || missing="$missing $b"
  done
  [ -z "$missing" ] || { echo "这些 node 守卫没登记到 docs/GUARD-MAP.md：$missing" >&2; return 1; }
}

@test "every scripts/ guard entry preflight invokes is registered in the guard map" {
  # 从 preflight.sh 抽它真正会调的 scripts/* 入口，逐个要求在覆盖图出现。
  # 注入：从覆盖图删掉任一守卫名（如 meta-guard-mcp-gate.js）-> 本测试红。
  local b missing=""
  while IFS= read -r b; do
    b="$(basename "$b")"
    grep -qF "$b" "$MAP" || missing="$missing $b"
  done < <(grep -oE 'scripts/[A-Za-z0-9_.-]+\.(js|sh|py)' "$PROJECT_ROOT/scripts/preflight.sh" | sort -u)
  [ -z "$missing" ] || { echo "preflight 会调的脚本守卫没登记到 docs/GUARD-MAP.md：$missing" >&2; return 1; }
}

@test "silent-gap register section is present and non-empty" {
  # 覆盖图的核心产出是「静默缺口登记」——这一段被删空，图就只剩漂亮话。
  run grep -c '^| [0-9]' "$MAP"
  [ "$status" -eq 0 ]
  [ "$output" -ge 1 ]
  run grep -qF '### 现存缺口' "$MAP"
  [ "$status" -eq 0 ]
  run grep -qF '### 已堵的缺口' "$MAP"
  [ "$status" -eq 0 ]
}
