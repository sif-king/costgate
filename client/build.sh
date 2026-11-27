#!/bin/bash
# costgate — Copyright © 2026 sif-king (Jason)
# Licensed under AGPL-3.0 (source) + Commercial license (see LICENSE-COMMERCIAL.md).
#
# 编译 costgate 原生客户端（AppKit + WKWebView，无 Electron、无第三方依赖）
# 输出：client/build/costgate.app
#
# 版本号与构建号一律运行时读（VERSION 首行 + git HEAD），不在这里写死：
# 写死的版本过两天就和仓库对不上，用户看到的是假的。
set -u
SRC="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SRC/.." && pwd)"
OUT="$SRC/build"
APP="$OUT/costgate.app"
BIN="$APP/Contents/MacOS/costgate"

rm -rf "$OUT"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

echo "== 编译 =="
swiftc -O -target "${TARGET:-arm64-apple-macosx12.0}" -o "$BIN" "$SRC/src/main.swift" 2>&1 | tail -20
[ -x "$BIN" ] || { echo "编译失败"; exit 1; }

echo "== 图标 =="
ICONSET="$(mktemp -d)/costgate.iconset"
if swift "$SRC/tools/make-icon.swift" "$ICONSET" >/dev/null 2>&1 &&
   iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/costgate.icns" 2>/dev/null; then
  echo "图标：costgate.icns"
else
  echo "⚠️ 图标生成失败（不影响运行，但会显示系统默认图标）"
fi

cp "$SRC/src/Info.plist" "$APP/Contents/Info.plist"
chmod +x "$BIN"

# 版本：VERSION 首行 + git 短 SHA（无 git 时写 dev，绝不假装有版本号）
VER="$(head -1 "$ROOT/VERSION" 2>/dev/null | tr -d '[:space:]')"
[ -n "${VER:-}" ] || VER="0.0.0"
SHA="$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo dev)"
# 原生源码有未提交改动时标 -dirty：否则「重装了却看不到变化」永远分不清是源码没改还是包装没换。
# 只看 client/src/main.swift（工作区长期有其它线的 WIP，全仓 diff 会一直 dirty，失去信号）。
if ! git -C "$ROOT" diff --quiet -- client/src/main.swift 2>/dev/null; then SHA="${SHA}-dirty"; fi
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $VER" "$APP/Contents/Info.plist" 2>/dev/null
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion ${SHA}" "$APP/Contents/Info.plist" 2>/dev/null
/usr/libexec/PlistBuddy -c "Set :CGCommit ${SHA}" "$APP/Contents/Info.plist" 2>/dev/null
echo "版本：$VER ($SHA)"

echo "== adhoc 签名（本机无 Developer ID）=="
codesign --force --deep --options runtime -s - "$APP" 2>&1 | tail -3

echo "== 落地 =="
xattr -dr com.apple.quarantine "$APP" 2>/dev/null
echo "产物：$APP"

# === 安装到 /Applications（默认执行；SKIP_INSTALL=1 跳过）===
# 为什么放进 build.sh：旧版只构建不安装，用户双击跑的还是 /Applications 里的旧壳，
# 于是「改了没生效」被误报成「修改失败」（2026-11-25 实测踩到：21:24 装的是 v1，
# 之后改的 v2 只躺在 client/build 里）。
INSTALL="/Applications/costgate.app"
if [ "${SKIP_INSTALL:-0}" != "1" ]; then
  echo "== 安装 =="
  if [ -d "$INSTALL" ]; then
    BAK="$HOME/costgate.app.bak-$(date +%Y%m%d-%H%M%S)"
    # 先请运行中的旧版退出，避免 Dock 图标继续指向被移走的 inode
    osascript -e 'tell application "costgate" to quit' >/dev/null 2>&1 || true
    sleep 1
    if mv "$INSTALL" "$BAK" 2>/dev/null; then
      echo "旧版已备份：$BAK"
    else
      echo "⚠️ 旧版备份失败（可能在运行），尝试直接覆盖"
    fi
  fi
  if ditto "$APP" "$INSTALL" 2>/dev/null; then
    SRC_SHA="$(shasum -a 256 "$BIN" | awk '{print $1}')"
    DST_SHA="$(shasum -a 256 "$INSTALL/Contents/MacOS/costgate" 2>/dev/null | awk '{print $1}')"
    if [ "$SRC_SHA" = "$DST_SHA" ]; then
      echo "✓ 已安装并校验：$INSTALL"
    else
      echo "✗ 安装校验失败（SHA 不一致），请手动：ditto \"$APP\" \"$INSTALL\""
    fi
  else
    echo "⚠️ 安装到 $INSTALL 失败（可能无权限），产物仍在：$APP"
  fi
else
  echo "（SKIP_INSTALL=1，跳过安装）"
fi
