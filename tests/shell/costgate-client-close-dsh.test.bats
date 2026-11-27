#!/usr/bin/env bats

# 回归守卫：2026-11-24 老板报的两个原生壳 bug
#   1) 红 X 后 Dock 图标点不开 —— applicationShouldHandleReopen 签名写错，回调根本不触发
#   2) 打开/恢复 costgate 总会拉起 DeepSeek Harness —— checkAndStartBody 里自动 open/restart DSH
# 这里做源码级静态守卫；Swift 编译由 client/build.sh 单独验证。
# 注意：bats 的测试名必须 ASCII，中文会变成乱码并导致 "unknown test name"。

SRC="$(cd "$(dirname "$BATS_TEST_FILENAME")/../../client/src" && pwd)/main.swift"

setup() {
  [ -f "$SRC" ] || return 1
}

@test "dock reopen uses real AppKit signature" {
  grep -Fq 'func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool' "$SRC"
}

@test "close behavior is wired and persisted" {
  grep -Fq 'NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate' "$SRC"
  grep -Fq 'window.delegate = self' "$SRC"
  grep -Fq 'func windowShouldClose(_ sender: NSWindow) -> Bool' "$SRC"
  grep -Fq 'UserDefaults.standard.set(b.rawValue, forKey: CLOSE_BEHAVIOR_KEY)' "$SRC"
  # 默认退出，避免再出现"看着像最小化但点不开"的 Dock 壳
  grep -Fq 'return CloseBehavior(rawValue: raw) ?? .quit' "$SRC"
}

@test "startup path never auto opens or restarts DSH" {
  check_body="$(awk '
    /^    func checkAndStartBody\(\)/ { in_fn = 1 }
    in_fn && /^    func / && $0 !~ /checkAndStartBody\(\)/ { exit }
    in_fn { print }
  ' "$SRC")"
  [ -n "$check_body" ] || return 1
  if echo "$check_body" | grep -Fq 'openDSHApp()'; then
    echo 'FAIL: checkAndStartBody still auto-opens DSH' >&2
    return 1
  fi
  if echo "$check_body" | grep -Fq 'kill \(dsh.pid)'; then
    echo 'FAIL: checkAndStartBody still auto kills/restarts DSH' >&2
    return 1
  fi
  grep -Fq 'DSH 是可选下游，只读观察，绝不自动 open / kill / restart' "$SRC"
}

@test "DSH sync is an explicit menu action" {
  grep -Fq '@objc func syncDSH()' "$SRC"
  grep -Fq '同步 DSH 配置（必要时重启客户端）' "$SRC"
}
