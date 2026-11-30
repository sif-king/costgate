import AppKit
import WebKit
import Foundation

// MARK: - 落盘日志（注意：插值必须是单反斜杠 \( ，写成 \\( 会生成反斜杠开头的非法路径 → 静默写不进去）
func log(_ s: String) {
    let home = NSHomeDirectory()
    let dir  = "\(home)/Library/Logs"
    let path = "\(dir)/costgate-client.log"
    if !FileManager.default.fileExists(atPath: dir) {
        try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
    }
    // 注意：直接用 "\(Date())" 打出来的是 UTC，比本地早 8 小时，排障会看错时间
    let f = DateFormatter()
    f.locale = Locale(identifier: "zh_CN")
    f.timeZone = TimeZone.current
    f.dateFormat = "yyyy-MM-dd HH:mm:ss"
    let line = "\(f.string(from: Date())) \(s)\n"
    if FileManager.default.fileExists(atPath: path),
       let h = FileHandle(forWritingAtPath: path) {
        h.seekToEndOfFile(); h.write(Data(line.utf8)); try? h.synchronize()
    } else {
        try? line.write(toFile: path, atomically: true, encoding: .utf8)
    }
    fputs(line, stderr)
}

// MARK: - 常量
/// ⚠️ 开源脱敏：本机绝对路径不能写死。
/// 底座目录按「环境变量 MULTIPROXY_DIR → 若干候选目录探测（含 codex-proxy/proxy.js 落点校验）」解析。
/// 别人 clone 后把目录改成任意名字都能跑；本机（~/Documents/AI项目/multi-proxy）命中第一个候选。
let PROXY_DIR: String = {
    for key in ["COSTGATE_DIR", "MULTIPROXY_DIR"] {
        if let d = ProcessInfo.processInfo.environment[key], !d.isEmpty { return d }
    }
    let fm = FileManager.default
    let home = NSHomeDirectory()
    let candidates = [
        home + "/Documents/AI项目/costgate",
        home + "/Documents/AI项目/multi-proxy",   // 改名前的本地目录名，留着兼容
        home + "/Documents/costgate",
        home + "/Documents/multi-proxy",
        home + "/costgate",
        home + "/multi-proxy",
        home + "/Developer/costgate",
        "/opt/costgate",
    ]
    for c in candidates {
        var isDir: ObjCBool = true
        if fm.fileExists(atPath: c, isDirectory: &isDir), isDir.boolValue,
           fm.fileExists(atPath: c + "/codex-proxy/proxy.js") { return c }
    }
    return candidates[0]
}()
let MANAGE      = "\(PROXY_DIR)/manage.sh"
let CODEX_DIR   = "\(PROXY_DIR)/codex-proxy"
let PROXY_JS    = "\(CODEX_DIR)/proxy.js"
/// node：环境变量 → 托管多版本目录（扫描取可用版本）→ 常见路径。
/// 🔴 为什么托管版本优先（2026-11-13 实测）：本机 /usr/local/bin/node 是 v24，
/// 用它启动 multi-proxy-manager 会**卡在 listen 之前**——进程活着、日志停在
/// `[CORS] Origin`、18792 永远不通；换项目自带的 22.22.2-6 十几秒内正常就绪。
/// 所以先扫 versions 目录，系统 node 只当最后兜底。
/// 🔴 也别写死版本号：这里曾经钉死过 22.22.2-3，node 一升级成 -6 就静默断供
/// （LaunchAgent 里的问题一模一样）。扫描目录才能在升级后自己跟上。
let NODE: String = {
    for key in ["COSTGATE_NODE", "MULTIPROXY_NODE"] {
        if let n = ProcessInfo.processInfo.environment[key], !n.isEmpty { return n }
    }
    let fm = FileManager.default
    let home = NSHomeDirectory()
    let versionsRoot = home + "/.workbuddy/binaries/node/versions"
    if let names = try? fm.contentsOfDirectory(atPath: versionsRoot) {
        let ordered = names.sorted { $0.compare($1, options: .numeric) == .orderedDescending }
        for name in ordered {
            let p = versionsRoot + "/" + name + "/bin/node"
            if fm.isExecutableFile(atPath: p) { return p }
        }
    }
    for c in [home + "/.workbuddy/binaries/node/current/bin/node",
              "/opt/homebrew/bin/node", "/usr/local/bin/node"] {
        if fm.isExecutableFile(atPath: c) { return c }
    }
    return "node"
}()
let HEALTH      = "http://127.0.0.1:18790/health"
/// 面板（管理台）不是网关的一部分，它是另一个进程。此前客户端只管 18790，
/// 于是「网关绿了、面板没起」时窗口会白屏 —— 而面板才是这本账真正被看见的地方。
/// 2026-11-13：客户端改为同时保证 18792 在跑，双击图标就能看到「今天」。
let MANAGER_DIR   = "\(PROXY_DIR)/multi-proxy-manager"
let MANAGER_JS    = "\(MANAGER_DIR)/server.js"
/// 探活不用 /api/readyz：那个端点会逐个代理去问 /health，任一代理挂了就可能非 200，
/// 于是「面板明明在跑」被判成没起。这里只问一件事：面板自己的页面能不能出来。
let PANEL_CHECK   = "http://127.0.0.1:18792/dashboard.html"
let DASHBOARD   = "http://127.0.0.1:18792/dashboard.html"
let APP_NAME    = "costgate"
/// 版本与构建号从自己的 Info.plist 读（build.sh 从 VERSION + git HEAD 写进去），
/// 代码里不重复一份，免得哪天两处对不上。
let APP_VERSION = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "0.0.0"
let APP_COMMIT  = (Bundle.main.infoDictionary?["CGCommit"] as? String) ?? "dev"
let AGENT_ID    = "com.sifking.costgate.client"
let DSH_APP     = "DeepSeek Harness"
let PATCH_FILE  = "\(NSHomeDirectory())/.dsh/profiles/desktop/cordis.patch.yml"
let SETTINGS    = "\(NSHomeDirectory())/.dsh/settings.yaml.imported"
let LAUNCHDIR   = "\(NSHomeDirectory())/Library/LaunchAgents"
let AGENT_PLIST = "\(LAUNCHDIR)/\(AGENT_ID).plist"
// 面板的 LaunchAgent（App 每次启动重写，node 路径跟着运行时解析走）
let MANAGER_AGENT_ID = "com.sifking.costgate.manager"
let MANAGER_PLIST    = "\(LAUNCHDIR)/\(MANAGER_AGENT_ID).plist"
// —— 崩溃自愈（watchdog）：本壳拉起的底座崩溃则退避自动重启；附着模式绝不碰外部进程 ——
let MAX_RESTART        = 5   // 连续自动重启上限，超过则放弃并提示手动
let WATCHDOG_INTERVAL: TimeInterval = 5   // 探活周期（秒），间隔本身即自然退避

// —— 关闭按钮行为（2026-11-24） ——
// 老板报的坑：红 X 后 Dock 图标还在却点不开。修法两件事：
//   1) applicationShouldHandleReopen 用 AppKit 真签名（带 hasVisibleWindows），否则回调根本不触发；
//   2) 给一个能持久化的选择：退出 / 隐藏到 Dock。默认退出，避免再出现"看着像最小化但点不开"。
enum CloseBehavior: String {
    case quit = "quit"   // 红 X = 退出进程（Dock 图标消失）
    case hide = "hide"   // 红 X = 收起窗口，点 Dock 恢复（applicationShouldHandleReopen 兜底）
}
let CLOSE_BEHAVIOR_KEY = "costgate.closeBehavior"
let CLOSE_QUIT_TAG = 1001
let CLOSE_HIDE_TAG = 1002

// MARK: - 工具
/// 子进程的 stdout/stderr 句柄必须一直被持有。
/// ⚠️ 踩过的坑（2026-11-13）：原来写成函数局部的 `let fh`，函数一返回 ARC 就把它释放，
/// 底层 fd 跟着关闭 —— 子进程继续往一个已关闭的 fd 写，直接 EPIPE 崩掉，
/// 表现是「日志文件 0 字节 + 端口起不来」，而且看日志什么线索都没有。
/// 现在统一往这里存，进程活多久就留多久（数量极少，不做回收）。
var childLogHandles: [FileHandle] = []

/// 打开（或追加）子进程日志文件，并把句柄存起来防被释放
func openChildLog(_ path: String) -> FileHandle? {
    let fm = FileManager.default
    if !fm.fileExists(atPath: path) {
        fm.createFile(atPath: path, contents: nil)
    }
    guard let fh = FileHandle(forWritingAtPath: path) else { return nil }
    fh.seekToEndOfFile()
    childLogHandles.append(fh)
    return fh
}


/// 子进程环境。
/// 原做法是从零构造一套变量（只有 PATH/HOME/SHELL/TERM/LANG/USER/LOGNAME），
/// 目的是甩掉 Shell 会话里的 BASH_ENV。代价是连 TMPDIR、__CF_USER_TEXT_ENCODING
/// 这类「不写出来但 node / 系统库会用到」的变量一起丢了。
/// 2026-11-13 改成：**继承父进程环境 + 显式覆盖关键项 + 显式删掉 BASH_ENV/ENV**，
/// 既能甩掉 shim，又不至于让子进程缺东西。GUI 进程的环境本来就干净，继承不会带来 shell 污染。
func childEnvironment() -> [String: String] {
    let home = NSHomeDirectory()
    // node/python 目录同样做候选探测，别写死本机托管版本路径（开源后默认回退通用 PATH）
    let nodeDir  = (NODE as NSString).deletingLastPathComponent
    let pythonDir: String = {
        // 与 NODE 同理：扫版本目录，不写死 3.x.y（写死过一次，升级后 PATH 里就没有 python3 了）
        let root = home + "/.workbuddy/binaries/python/versions"
        if let names = try? FileManager.default.contentsOfDirectory(atPath: root) {
            let ordered = names.sorted { $0.compare($1, options: .numeric) == .orderedDescending }
            for name in ordered {
                let d = root + "/" + name + "/bin"
                if FileManager.default.isExecutableFile(atPath: d + "/python3") { return d }
            }
        }
        if FileManager.default.isExecutableFile(atPath: home + "/.workbuddy/binaries/python/current/bin/python3") {
            return home + "/.workbuddy/binaries/python/current/bin"
        }
        return "/opt/homebrew/bin"
    }()
    var env = ProcessInfo.processInfo.environment
    env["PATH"] = (nodeDir.isEmpty ? "" : nodeDir + ":")
                 + (pythonDir.isEmpty ? "" : pythonDir + ":")
                 + "/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
    env["HOME"] = home
    env["SHELL"] = "/bin/bash"
    env["TERM"] = "dumb"
    env["LANG"] = "zh_CN.UTF-8"
    env["USER"] = NSUserName()
    env["LOGNAME"] = NSUserName()
    // 这两个是 bash 启动时要 source 的脚本入口，shim 卡死历史见 runShell 头注释
    env.removeValue(forKey: "BASH_ENV")
    env.removeValue(forKey: "ENV")
    return env
}

/// ⚠️ 踩过的坑：原来用 Pipe + readDataToEndOfFile() 读输出，
/// 结果卡死 —— manage.sh 里 nohup 起来的一堆 node/python 守护进程继承了管道的写端，
/// 一直往里灌日志把 16KB 管道缓冲区写满，manage.sh 自己卡在 write，
/// 父进程又卡在 readDataToEndOfFile 等 EOF，两边互等死锁（底座起不来、DSH 也开不了）。
/// 改法：子进程 stdout/stderr 直接指向临时文件（非管道 ⇒ 没有 EOF 概念 ⇒ 不会卡），
/// 父进程只在「子进程自己退出」后才去读文件。
func runShell(_ cmd: String, timeout: TimeInterval = 90) -> String {
    let dir = "\(NSHomeDirectory())/Library/Logs/costgate-client-tmp"
    try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
    let outPath = "\(dir)/\(UUID().uuidString).txt"
    FileManager.default.createFile(atPath: outPath, contents: nil)
    guard let fh = FileHandle(forWritingAtPath: outPath) else { return "" }
    defer { try? fh.close(); try? FileManager.default.removeItem(atPath: outPath) }

    let t0 = Date()
    log("runShell -> \(cmd.prefix(80))")
    let t = Process()
    t.launchPath = "/bin/bash"
    t.arguments = ["-c", cmd]
    // ⚠️ 关键：必须给子进程一套「干净环境」。
    // 直接继承父进程环境的话，会把 Shell 会话里的 BASH_ENV（指向 agent 的 shim 脚本）
    // 一起带过去 —— bash -c 会先 source 它，shim 在 GUI 应用进程里会卡死，
    // 表现就是「双击客户端底座起不来、日志只有第一行 startBase」。
    t.environment = childEnvironment()
    t.standardOutput = fh
    t.standardError = fh
    do { try t.run() } catch { return "" }

    // 只等「这个 bash 自己」退出，不等它 fork 出去的守护进程。
    // ⚠️ 别用 Timer.scheduledTimer 轮询 —— 本函数常在后台队列里跑，后台队列没有 run loop，
    // Timer 一次都不触发，只能干等到 90s 信号量超时才返回。用忙等最稳。
    let deadline = Date().addingTimeInterval(timeout)
    while t.isRunning && Date() < deadline {
        Thread.sleep(forTimeInterval: 0.3)
    }
    if t.isRunning {
        log("runShell timeout \(timeout)s -> 杀掉: \(cmd.prefix(60))")
        t.terminate()
    }
    t.waitUntilExit()
    let dt = Date().timeIntervalSince(t0)
    log("runShell 子进程已退出 用时=\(String(format: "%.1f", dt))s cmd=\(cmd.prefix(50))")

    let d = FileManager.default.contents(atPath: outPath) ?? Data()
    return String(data: d, encoding: .utf8) ?? ""
}

func fileMtime(_ path: String) -> Date? {
    guard FileManager.default.fileExists(atPath: path) else { return nil }
    return (try? FileManager.default.attributesOfItem(atPath: path)[.modificationDate] as? Date) ?? nil
}

/// 配置"最后被改"的时间：两处入口都算（agnes 有两份独立配置源）
func configMtime() -> Date? {
    let a = fileMtime(PATCH_FILE), b = fileMtime(SETTINGS)
    guard let x = a, let y = b else { return a ?? b }
    return x > y ? x : y
}

/// macOS 的 ps 没有 `etimes` 这个关键字（只有 Linux 有），写了会报
/// "ps: etimes: keyword not found" 且**只吐 pid + command 两列**，
/// 于是下游 "parts.count >= 3" 永远不成立 ⇒ 永远判"DSH 没起来" ⇒ 永远打不开 DSH。
/// macOS 用 `etime`，格式 `mm:ss` / `hh:mm:ss` / `dd-hh:mm:ss`。
func parseEtime(_ s: Substring) -> Double? {
    var secs: Double = 0
    var tok = s
    if let d = tok.split(separator: "-", omittingEmptySubsequences: true).first,
       tok.contains("-"), let days = Double(d) { secs += days * 86400; tok = tok.split(separator: "-").dropFirst().first ?? tok }
    let cols = tok.split(separator: ":", omittingEmptySubsequences: true)
    guard let last = cols.last, let second = Double(last) else { return nil }
    secs += second
    if cols.count >= 2, let m = Double(cols[cols.count - 2]) { secs += m * 60 }
    if cols.count >= 3, let h = Double(cols[cols.count - 3]) { secs += h * 3600 }
    return secs
}

/// DSH 主进程 pid + 已运行秒数。ago = -1 表示判断不了（宁可不重启，也不能乱杀维护者开着的东西）。
/// ⚠️ 历史坑串：① 早先用 `ps lstart` 解析日期 → split 吃双空格 ⇒ 只有 5 段 ⇒ 恒判"旧配置"狂杀 DSH；
///              ② 后来改 `etimes`（Linux 关键字，macOS 不认）⇒ 永远 nil ⇒ 永远打不开 DSH。
///              现在用 `etime` + parseEtime 自己算秒，不碰任何日期解析。
func dshInfo() -> (pid: Int, ago: Double)? {
    // 过滤 Helper：Electron 的 helper 进程路径里也含 Contents/MacOS/，混进来 pid 就不是主进程
    let out = runShell("ps -eo pid,etime,command | grep -i 'DeepSeek Harness' | grep -v grep | grep -v Helper | head -1")
    let parts = out.split(separator: " ", maxSplits: 2, omittingEmptySubsequences: true)
    guard parts.count >= 3, let pid = Int(parts[0]) else { return nil }
    guard let ago = parseEtime(parts[1]) else { return (pid, -1) }
    return (pid, ago)
}

/// 配置最后被改距今几秒；nil = 读不到
func configAgeSeconds() -> Double? {
    guard let cm = configMtime() else { return nil }
    return Date().timeIntervalSince(cm)
}

func httpOK(_ urlString: String, timeout: TimeInterval = 3) -> Bool {
    guard let url = URL(string: urlString) else { return false }
    var req = URLRequest(url: url); req.timeoutInterval = timeout
    var ok = false
    let sem = DispatchSemaphore(value: 0)
    let task = URLSession.shared.dataTask(with: req) { _, resp, _ in
        if let r = resp as? HTTPURLResponse, r.statusCode == 200 { ok = true }
        sem.signal()
    }
    task.resume()
    _ = sem.wait(timeout: .now() + timeout + 1)
    return ok
}

func healthOK() -> Bool {
    let ok = httpOK(HEALTH)
    log("health -> \(ok)")
    return ok
}

/// 面板（18792）是否在跑。它和网关（18790）是两个进程：网关绿了不代表能看到账。
func panelOK() -> Bool {
    httpOK(PANEL_CHECK, timeout: 2)
}

/// ⚠️ 别再从客户端调 `manage.sh start codex`：同样的命令在终端里 15 秒跑完，
/// 从 GUI 客户端的 bash 子进程里跑就会卡死（输出 0 字节、进程不退出，实测复现多次）。
/// 绕开 shell，客户端直接用 node 起 proxy.js，行为可控、日志自己能收。
func startBase() -> (ok: Bool, output: String) {
    if healthOK() { return (true, "网关本来就在跑") }
    guard FileManager.default.fileExists(atPath: PROXY_JS) else {
        log("startBase 缺 proxy.js: \(PROXY_JS)")
        return (false, "找不到 \(PROXY_JS)，请跑一次依赖安装")
    }

    let logDir = "\(NSHomeDirectory())/Library/Logs/costgate-client"
    try? FileManager.default.createDirectory(atPath: logDir, withIntermediateDirectories: true)
    let logPath = "\(logDir)/codex-proxy.log"
    if !FileManager.default.fileExists(atPath: logPath) {
        FileManager.default.createFile(atPath: logPath, contents: nil)
    }
    guard FileManager.default.isWritableFile(atPath: logPath) else {
        return (false, "日志不可写：\(logPath)")
    }

    // 与 startManager 同一套启动方式：bash 自己开日志并 exec 成 node。
    let t = Process()
    t.launchPath = "/bin/bash"
    t.arguments = ["-c", "exec '\(NODE)' proxy.js >> '\(logPath)' 2>&1"]
    t.currentDirectoryPath = CODEX_DIR
    t.environment = childEnvironment()
    do {
        log("startBase: 起 node proxy.js（cwd=\(CODEX_DIR)）")
        try t.run()
    } catch {
        log("startBase 起 node 失败: \(error)")
        return (false, "起代理失败：\(error)")
    }

    var waited: TimeInterval = 0
    while waited < 45 {
        if healthOK() {
            log("startBase ok=true 用时 \(Int(waited))s")
            return (true, "网关已启动，日志：\(logPath)")
        }
        Thread.sleep(forTimeInterval: 2); waited += 2
        log("startBase 等 health \(Int(waited))s")
    }
    return (false, "等了 45 秒没起来，看日志 \(logPath)")
}

/// 面板起不来时的一次性诊断。
/// ⚠️ 这里**只允许** stat 不读内容：早先版本读了 server.js 前几个字节做校验，
/// 结果 `Data(contentsOf:)` 在 App 权限被系统拦着时会**挂起**（等用户点授权框），
/// 于是整段诊断把主流程卡死，日志停在最后一行之后再无输出 —— 比不诊断更难查。
func diagnoseManagerStart() -> String {
    let fm = FileManager.default
    return "node=\(NODE) 可执行=\(fm.isExecutableFile(atPath: NODE)) · 面板目录存在=\(fm.fileExists(atPath: MANAGER_JS))"
}

/// 让 launchd 托管面板。
/// 为什么比直接 spawn 强：① KeepAlive 保证常驻，App 退出后服务还在；
/// ② launchd 启动的进程不继承 App 自己的权限上下文（App 读用户目录会弹授权框，
/// 那一挂起就是"进程活着、日志 0 字节、端口不通"，2026-11-13 查了很久）；
/// ③ plist 每次由 App 重写，node 路径取自运行时解析的 NODE ——
/// 不把版本号钉死在文件里（钉死过两次，node 一升级就静默断供）。
@discardableResult
func bootstrapManagerAgent() -> String {
    let fm = FileManager.default
    try? fm.createDirectory(atPath: LAUNCHDIR, withIntermediateDirectories: true)
    let outLog = "\(NSHomeDirectory())/Library/Logs/costgate-client/manager.out.log"
    let errLog = "\(NSHomeDirectory())/Library/Logs/costgate-client/manager.err.log"
    let plist = """
    <?xml version="1.0" encoding="UTF-8"?>
    <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
    <plist version="1.0">
    <dict>
      <key>Label</key><string>\(MANAGER_AGENT_ID)</string>
      <key>ProgramArguments</key>
      <array>
        <string>\(NODE)</string>
        <string>\(MANAGER_JS)</string>
      </array>
      <key>WorkingDirectory</key><string>\(MANAGER_DIR)</string>
      <key>RunAtLoad</key><true/>
      <key>KeepAlive</key><true/>
      <key>StandardOutPath</key><string>\(outLog)</string>
      <key>StandardErrorPath</key><string>\(errLog)</string>
    </dict>
    </plist>
    """
    do {
        try plist.write(toFile: MANAGER_PLIST, atomically: true, encoding: .utf8)
    } catch {
        return "写 plist 失败：\(error.localizedDescription)"
    }
    let uid = getuid()
    // 先摘掉可能残留的同一 label，否则 bootstrap 会报 "already bootstrapped"
    _ = runShell("launchctl bootout gui/\(uid)/\(MANAGER_AGENT_ID) 2>/dev/null", timeout: 10)
    let out = runShell("launchctl bootstrap gui/\(uid) '\(MANAGER_PLIST)' 2>&1", timeout: 15)
    let r = out.trimmingCharacters(in: .whitespacesAndNewlines)
    log("bootstrapManagerAgent -> \(r.isEmpty ? "ok" : r)")
    return r
}

/// 起管理台（面板 18792）。和 startBase 同样的理由绕开 manage.sh：
/// 同一个命令在终端里跑得动，从 GUI 客户端的 bash 子进程里跑会卡死。
/// 等待上限给到 60 秒 —— manager 启动要读全量模型定价和上千行账本，比代理慢得多。
func startManager() -> (ok: Bool, output: String) {
    if panelOK() { return (true, "面板本来就在跑") }
    guard FileManager.default.fileExists(atPath: MANAGER_JS) else {
        log("startManager 缺 server.js: \(MANAGER_JS)")
        return (false, "找不到 \(MANAGER_JS)")
    }

    // —— 第一条路：交给 launchd ——
    // 优先走这条，因为它同时解决两个问题：进程常驻（KeepAlive），
    // 以及不继承 App 的权限上下文（App 直接读用户目录会被系统拦下并挂起）。
    let bootOut = bootstrapManagerAgent()
    var bootWaited: TimeInterval = 0
    while bootWaited < 25 {
        if panelOK() {
            log("startManager ok（launchd 托管）用时 \(Int(bootWaited))s")
            return (true, "面板已由 launchd 托管并启动（127.0.0.1:18792）")
        }
        Thread.sleep(forTimeInterval: 1); bootWaited += 1
    }
    log("startManager launchd 25 秒内没就绪，退回直接启动。bootstrap 输出：\(bootOut)")

    let logDir = "\(NSHomeDirectory())/Library/Logs/costgate-client"
    try? FileManager.default.createDirectory(atPath: logDir, withIntermediateDirectories: true)
    let logPath = "\(logDir)/manager.log"
    // bash 会自己打开这个文件做重定向（append，不清空历史），这里只确认可写 ——
    // 不可写就早点说，别白等 60 秒再报「没起来」。
    if !FileManager.default.fileExists(atPath: logPath) {
        FileManager.default.createFile(atPath: logPath, contents: nil)
    }
    guard FileManager.default.isWritableFile(atPath: logPath) else {
        return (false, "日志不可写：\(logPath)")
    }
    // 用 bash 自己打开日志并 exec 成 node：
    // ① 重定向由 bash 完成，与 Swift 的 FileHandle 生命周期彻底解耦（见 openChildLog 的坑）；
    // ② exec 让 bash 原地变成 node，不留中间进程，父进程退出后 node 自己独立活下去。
    let t = Process()
    t.launchPath = "/bin/bash"
    t.arguments = ["-c", "exec '\(NODE)' server.js >> '\(logPath)' 2>&1"]
    t.currentDirectoryPath = MANAGER_DIR
    t.environment = childEnvironment()
    do {
        log("startManager: 起 node server.js（cwd=\(MANAGER_DIR)）")
        try t.run()
    } catch {
        log("startManager 起 node 失败: \(error)")
        return (false, "起面板失败：\(error)")
    }
    // 起来 1.5 秒内就退出 = 一启动就崩，把日志末尾直接带出来。
    // 不这么做的话只能干等 60 秒，最后一句「没起来」，什么线索都没有（2026-11-13 踩过）。
    Thread.sleep(forTimeInterval: 1.5)
    if !t.isRunning {
        let raw = (try? String(contentsOfFile: logPath, encoding: .utf8)) ?? ""
        let tail = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let brief = tail.count > 300 ? String(tail.suffix(300)) : tail
        log("startManager 进程启动后立刻退出，末尾日志：\(brief)")
        return (false, "面板进程启动后立刻退出（日志 \(logPath)）" + (brief.isEmpty ? "" : "\n" + brief))
    }
    var waited: TimeInterval = 0
    while waited < 30 {
        if panelOK() {
            log("startManager ok=true 用时 \(Int(waited))s")
            return (true, "面板已启动，日志：\(logPath)")
        }
        Thread.sleep(forTimeInterval: 2); waited += 2
        log("startManager 等面板 \(Int(waited))s")
    }
    let diag = diagnoseManagerStart()
    let logSize = (try? FileManager.default.attributesOfItem(atPath: logPath)[.size] as? Int) ?? 0
    let running = t.isRunning
    log("startManager 失败诊断：进程存活=\(running) 日志字节=\(logSize ?? 0) \(diag)")
    return (false, "等了 30 秒面板没起来。\n进程存活=\(running) · 日志 \(logSize ?? 0) 字节\n\(diag)")
}

/// 这个 pid 还活着吗（kill 前必查，防误杀）
func pidAlive(_ pid: Int) -> Bool {
    runShell("ps -p \(pid) -o pid=").trimmingCharacters(in: .whitespacesAndNewlines).count > 0
}

/// 读取关闭按钮行为；没设过默认退出（不再制造"Dock 里有个点不开的壳"）。
func currentCloseBehavior() -> CloseBehavior {
    let raw = UserDefaults.standard.string(forKey: CLOSE_BEHAVIOR_KEY) ?? ""
    return CloseBehavior(rawValue: raw) ?? .quit
}

/// 打开 DSH。返回是否真起来了。
/// ⚠️ 两个坑：
/// 1) `open -a '/全路径/xxx.app'`（带 -a 又给全路径）macOS 不认，会静默失败；
///    要么 `open '/全路径/xxx.app'`（直接给路径），要么 `open -a 'xxx'`（只给不带 .app 的名字）。
/// 2) Electron 冷启动要 15~25 秒，等 3 秒判断必然是「没起来」，必须轮询到 25 秒。
@discardableResult
func openDSHApp(pollSeconds: TimeInterval = 25) -> Bool {
    _ = runShell("open '/Applications/DeepSeek Harness.app' 2>/dev/null")
    var waited: TimeInterval = 0
    while waited < pollSeconds {
        sleep(2); waited += 2
        log("openDSHApp 等待进程 \(Int(waited))s")
        if dshInfo() != nil { return true }
    }
    return false
}

// MARK: - 首启数据清理（first-launch-cleanup；从 desktop/first-launch-cleanup.js 语义移植）
// 门控：默认 off=shadow（只算清单 + 打一行日志，零落盘、零删除）；report=写 manifest；on=真删。
// 读取优先级：显式参数（测试）> 环境变量 MPX_FIRSTLAUNCH_CLEANUP > 默认 off。
// force：显式参数 > 环境变量 MPX_CLEANUP_FORCE=1 > 默认 false（force 跳过首启标记判断）。
// 安全不变式（全部保留）：
//  · 绝不删 NEVER_TOUCH_REPO（proxy.db / override-audit.jsonl / .encryption-key / logs）
//  · homedir 用户态目录只报告、绝不删
//  · *.bak-* 仅扫 repo 工作树（跳过 node_modules/.git/repo 根 logs）、近期写过（<2min）跳过、
//    只删「删完变空」的目录（非递归 rmdir，保留还有活文件的目录）
//  · 门控/标记读写都 try/catch，任何异常静默吞掉，绝不影响启动流程
let MANIFEST_BASENAME = "first-launch-cleanup.json"
let MARKER_BASENAME   = ".first-launch-cleanup-done"
let RECENT_WRITE: TimeInterval = 120   // 2 分钟；写入中的文件（活跃 .db-wal / 正在写日志）绝不碰
let DELETABLE_DIR: [String] = ["codex-proxy/trace", "codex-proxy/logs"]
let DELETABLE_FILE: [String] = [
    "cursor-proxy/data/proxy.db-wal",
    "cursor-proxy/data/proxy.db-shm",
    "cursor-proxy/data/pricing-cache.json",
]
let NEVER_TOUCH_REPO: [String] = [
    "cursor-proxy/data/proxy.db",
    "cursor-proxy/data/override-audit.jsonl",
    "cursor-proxy/.encryption-key",
    "logs",
]
let STATE_DIRS_HOMEDIR: [String] = [".costgate", ".multi-proxy-manager", ".multi-proxy"]

private func resolveGate(explicit: String?) -> String {
    if let g = explicit, !g.isEmpty { return g }
    if let e = ProcessInfo.processInfo.environment["MPX_FIRSTLAUNCH_CLEANUP"], !e.isEmpty { return e }
    return "off"
}
private func resolveForce(explicit: Bool?) -> Bool {
    if let f = explicit { return f }
    return ProcessInfo.processInfo.environment["MPX_CLEANUP_FORCE"] == "1"
}
private func mtimeDate(_ path: String) -> Date? {
    let attrs = try? FileManager.default.attributesOfItem(atPath: path)
    return attrs?[.modificationDate] as? Date
}
private func isRecentWritten(_ path: String) -> Bool {
    guard let m = mtimeDate(path) else { return false }
    return Date().timeIntervalSince(m) < RECENT_WRITE
}
/// 仅当目录为空时删除（语义 == JS fs.rmdir，绝不递归）；列不出/非空一律不动（保守）。
@discardableResult
private func removeDirIfEmpty(_ path: String) -> Bool {
    let fm = FileManager.default
    guard let entries = try? fm.contentsOfDirectory(atPath: path) else { return false }
    guard entries.isEmpty else { return false }   // 还有活文件 → 保留
    try? fm.removeItem(atPath: path)
    return !fm.fileExists(atPath: path)
}
/// 递归收集 name 含 ".bak-" 的文件（跳过 node_modules / .git / repo 根 logs；绝不递归进依赖）。
private func collectBakFiles(root: String) -> [String] {
    let fm = FileManager.default
    var out: [String] = []
    func walk(_ dir: String) {
        guard let entries = try? fm.contentsOfDirectory(atPath: dir) else { return }
        for name in entries {
            if name == "node_modules" || name == ".git" { continue }
            let p = dir + "/" + name
            if p == root + "/logs" { continue }   // 绝不碰 repo 根运行日志目录
            var isDir: ObjCBool = false
            guard fm.fileExists(atPath: p, isDirectory: &isDir) else { continue }
            if isDir.boolValue { walk(p) }
            else if name.contains(".bak-") { out.append(p) }
        }
    }
    walk(root)
    return out
}
private func relPath(_ abs: String, root: String) -> String {
    if abs.hasPrefix(root + "/") { return String(abs.dropFirst(root.count + 1)) }
    return abs
}

/// 首启清理主入口。返回一行摘要（同时写进日志）。绝不 throw、绝不 crash。
@discardableResult
func runFirstLaunchCleanup(gate: String? = nil, force: Bool? = nil) -> String {
    let gate0 = resolveGate(explicit: gate)
    let force0 = resolveForce(explicit: force)
    let doDelete = gate0 == "on"
    let writeManifest = gate0 != "off"

    let fm = FileManager.default
    let repoRoot = PROXY_DIR
    let home = NSHomeDirectory()
    let stateBase = home + "/.multi-proxy-manager"
    let manifestPath = stateBase + "/" + MANIFEST_BASENAME
    let markerPath   = stateBase + "/" + MARKER_BASENAME

    // 首启标记：marker 文件已存在 且 非 force → 本轮降级「只报告、不删」（幂等）。
    // 对齐原始 JS：fs.existsSync(markerPath) && !force；marker 内容（JSON/时间戳）不参与判断。
    let alreadyDone = !force0 && fm.fileExists(atPath: markerPath)
    let effectiveDelete = doDelete && !alreadyDone

    var deletedFiles: [String] = []
    var keptRecentFiles: [String] = []
    var failedDeletes: [String] = []

    // —— A. 可删（repo 工作树 dev 残留）——
    for rel in DELETABLE_DIR {
        let p = repoRoot + "/" + rel
        var isDir: ObjCBool = false
        guard fm.fileExists(atPath: p, isDirectory: &isDir), isDir.boolValue else { continue }
        if let entries = try? fm.contentsOfDirectory(atPath: p) {
            for name in entries {
                let fp = p + "/" + name
                var isSub: ObjCBool = false
                guard fm.fileExists(atPath: fp, isDirectory: &isSub) else { continue }
                if isSub.boolValue { continue }   // 子目录不动（只删文件，非递归）
                if isRecentWritten(fp) {
                    keptRecentFiles.append(fp)
                } else if effectiveDelete {
                    do { try fm.removeItem(atPath: fp); deletedFiles.append(fp) }
                    catch { failedDeletes.append(fp) }
                }
            }
        }
        if effectiveDelete { _ = removeDirIfEmpty(p) }
    }
    for rel in DELETABLE_FILE {
        let p = repoRoot + "/" + rel
        guard fm.fileExists(atPath: p) else { continue }
        if isRecentWritten(p) {
            keptRecentFiles.append(p)
        } else if effectiveDelete {
            do { try fm.removeItem(atPath: p); deletedFiles.append(p) }
            catch { failedDeletes.append(p) }
        }
    }
    for abs in collectBakFiles(root: repoRoot) {
        if isRecentWritten(abs) {
            keptRecentFiles.append(abs)
        } else if effectiveDelete {
            do { try fm.removeItem(atPath: abs); deletedFiles.append(abs) }
            catch { failedDeletes.append(abs) }
        }
    }

    // —— B. 绝不碰（只报告）——
    let neverTouched = NEVER_TOUCH_REPO.filter { fm.fileExists(atPath: repoRoot + "/" + $0) }

    // —— C. 用户态（homedir，只报告、绝不删）——
    let userStates = STATE_DIRS_HOMEDIR.filter { fm.fileExists(atPath: home + "/" + $0) }

    // —— manifest（仅 report / on；off=shadow 零落盘）——
    if writeManifest {
        _ = try? fm.createDirectory(atPath: stateBase, withIntermediateDirectories: true)
        let manifest: [String: Any] = [
            "deleted": deletedFiles.map { relPath($0, root: repoRoot) },
            "keptRecent": keptRecentFiles.map { relPath($0, root: repoRoot) },
            "failed": failedDeletes.map { relPath($0, root: repoRoot) },
            "neverTouched": neverTouched,
            "userStatesReportedOnly": userStates,
            "generatedAt": Date().timeIntervalSince1970,
        ]
        if let data = try? JSONSerialization.data(withJSONObject: manifest, options: [.prettyPrinted]) {
            try? data.write(to: URL(fileURLWithPath: manifestPath))
        }
    }
    // —— marker：实际发生删除才写（后续启动据此跳过）——
    if effectiveDelete && !deletedFiles.isEmpty {
        _ = try? fm.createDirectory(atPath: stateBase, withIntermediateDirectories: true)
        let marker: [String: Any] = [
            "deleted": deletedFiles.map { relPath($0, root: repoRoot) },
            "at": Date().timeIntervalSince1970,
        ]
        if let data = try? JSONSerialization.data(withJSONObject: marker) {
            try? data.write(to: URL(fileURLWithPath: markerPath))
        }
    }

    let summary = "[first-launch-cleanup] gate=\(gate0)"
        + (alreadyDone ? "（首启已删过，本轮只报告）" : "")
        + " deleted=\(deletedFiles.count)"
        + " keptRecent=\(keptRecentFiles.count)"
        + " failed=\(failedDeletes.count)"
        + " neverTouched=\(neverTouched.count)"
        + " userStates=\(userStates.count)"
    log(summary)
    return summary
}

// MARK: - 顶部拖拽条（老板 #7：窗口点顶部拖不动）
/// .fullSizeContentView + WebView 铺满整个窗口（含顶部 28pt）是为了让弹窗遮罩能盖住 28pt，
/// 代价是顶部 28pt 带落在 WKWebView 上、被它吃掉 mouseDown —— 点顶带拖不动窗口。
/// 这条透明 NSView 与 contentView 同尺寸、叠在 webView 之上：只在「顶部 28pt 带」内认领鼠标
/// （hitTest 返回 self）并转发成 performDrag；带以外 hitTest 返回 nil 让事件穿透回 webView
/// （侧栏 / 页头按钮照旧可点，遮罩、双指滑动等网页手势不受影响）。
/// 左侧 ~80pt 是交通灯（原生标题栏件），让原生处理、strip 不抢——点那里 = 系统行为。
final class DragStrip: NSView {
    let bandHeight: CGFloat = 28   // 与 safeJS 注入的 28pt 安全区一致（别改这一处忘那一处）
    override var isOpaque: Bool { false }
    override func hitTest(_ point: NSPoint) -> NSView? {
        // point 在本 view 坐标系（NSView 默认非翻转，原点左下）。顶部带 = y > height - bandHeight。
        guard point.y > (bounds.height - bandHeight) else { return nil }   // 带以下 → 穿透回 webView
        guard point.x > 80 else { return nil }                            // 交通灯区 → 原生标题栏处理
        return self
    }
    override func mouseDown(with event: NSEvent) {
        self.window?.performDrag(with: event)
    }
}

// MARK: - 应用委托
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate {
    var window: NSWindow!
    var statusLabel: NSTextField!
    var webView: WKWebView!
    var spinner: NSProgressIndicator!
    // 崩溃自愈状态（常量见文件头 MAX_RESTART / WATCHDOG_INTERVAL）
    var selfStartedBase = false    // 底座是否本壳拉起（false = 外部附着，绝不碰）
    var baseEverHealthy = false    // 底座启动后是否健康过（只在"起过又掉"时自愈）
    var restartAttempts = 0        // 距最近一次"健康"的连续重启次数（恢复即清零）
    // 面板（18792）是独立的第二条命：自己拉的才管，计数与网关分开
    var selfStartedPanel = false
    var panelRestartAttempts = 0
    var isQuitting = false         // 用户主动退出（此时 watchdog 停止重启）
    let watchdogQueue = DispatchQueue(label: "costgate.base.watchdog")  // 串行队列：探活与重启不交错
    var watchdogActive = false   // watchdog 运行标志（防重复启动）
    var statusHideTimer: Timer?  // 瞬时状态浮层的自动收起计时器
    var pageBgTimer: Timer?      // 页面底色轮询（跟随主题，消除启动期色带）
    var contentView: NSView!     // 与窗口同尺寸的内容层
    var dragStrip: DragStrip!    // 顶部 28pt 拖拽带（老板 #7）
    var closeQuitItem: NSMenuItem?
    var closeHideItem: NSMenuItem?

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildUI()
        log("app launched")
        // 首启数据清理：默认 off=shadow（零落盘、零删除）；report/on 由 MPX_FIRSTLAUNCH_CLEANUP 门控。
        // 独立后台队列跑，不阻塞窗口/底座启动。
        DispatchQueue.global(qos: .utility).async { runFirstLaunchCleanup() }
        checkAndStart()
    }

    // 🔴 2026-11-24 修复：旧签名少了 `hasVisibleWindows`，AppKit 根本不调它，
    // 所以"关窗后 Dock 图标还在却点不开"。签名对上之后，隐藏/关窗态点 Dock 才会回来。
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if window == nil { buildUI() }
        if window.isMiniaturized { window.deminiaturize(nil) }
        if !window.isVisible { window.makeKeyAndOrderFront(nil) }
        NSApp.activate(ignoringOtherApps: true)
        return true
    }

    // 关窗不退出应用：保持程序坞常驻，等用户从程序坞或菜单重新打开。
    // 真正决定红 X 行为的是下面的 windowShouldClose（默认退出，可选隐藏）。
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    /// 红 X：按设置决定是退出还是收起到 Dock。
    /// 两条路都返回 false：退出交给 terminate，隐藏由 orderOut 处理，
    /// 避免 NSWindow 真关掉后 window 对象进入不可用态。
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        switch currentCloseBehavior() {
        case .quit:
            if !isQuitting { quitApp() }   // 防 terminate 关窗时再回调一次形成重入
        case .hide:
            sender.orderOut(nil)
            NSApp.setActivationPolicy(.regular)   // 明确保持 Dock 图标可点
            setStatus("已隐藏到程序坞；点 Dock 图标可重新打开", ok: true)
        }
        return false
    }

    func buildUI() {
        let w = 1080, h = 760
        // 🔴 2026-11-25 黑边修复 v2（老板 21:38 复报「顶部还是有黑边」后重做）。
        // v1 用了标准标题栏 + `NSColor.windowBackgroundColor`——但本机系统是 **Dark 模式**，
        // 标准标题栏与 windowBackgroundColor 都是深色，与浅色面板之间就形成一条深色带 = 「黑边」。
        // v2 改法：.fullSizeContentView + 透明标题栏，让窗口背景直接由**页面同色**（浅灰 #f7f8fa）承载；
        // WebView 用 Auto Layout 顶部留 28px 给交通灯、其余三边贴满。顶部 28px 与页面同色，
        // 交通灯浮在上面，不再有任何独立色带；深色系统下也不会露黑。
        window = NSWindow(contentRect: NSRect(x: 260, y: 140, width: w, height: h),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                          backing: .buffered, defer: false)
        window.title = APP_NAME
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden   // 隐藏标题文字，交通灯留在透明标题栏上
        // 与面板浅色主题同色（colors_and_type.css 的浅色 --bg 族），避免深色系统透出黑底
        let pageBg = NSColor(red: 0.969, green: 0.973, blue: 0.980, alpha: 1)   // #f7f8fa
        window.backgroundColor = pageBg
        // 3.3 兜底：关窗（红 X）后窗口对象不被释放，reopen 时 makeKeyAndOrderFront 才有对象可操作。
        window.isReleasedWhenClosed = false
        window.delegate = self   // windowShouldClose 在这里生效；没挂 delegate 时设置项会是死的
        // 2026-11-25：最小尺寸。窄于 768 时页面切 off-canvas 抽屉，汉堡按钮（fixed top:16,left:16）
        // 会撞上交通灯区域；800 是留出侧栏 + 交通灯的安全下限。
        window.minSize = NSSize(width: 800, height: 600)
        // 记住上次的大小/位置；首次启动（没有保存记录）才居中。
        if !window.setFrameUsingName("costgate.main") { window.center() }
        window.setFrameAutosaveName("costgate.main")

        contentView = NSView(frame: NSRect(x: 0, y: 0, width: w, height: h))
        contentView.wantsLayer = true
        contentView.layer?.backgroundColor = pageBg.cgColor
        window.contentView = contentView

        // WebView 真正铺满整个窗口（含顶部 28pt）。顶部安全区不再由原生着色：
        // 页面 .sidebar 是 sticky top:0/height:100vh、.main 自身无背景，WebView 顶到窗口顶后
        // 左侧 28pt 自动是侧栏色、右侧自动是 body 色，与原生的两段色天然一致；
        // 弹窗遮罩（inset:0，动态 rgba）也能完整覆盖 28pt——这是原生自绘永远做不到的
        // （原生拿不到遮罩最终的合成色，2026-11-25 实测会露出未压暗的亮带）。
        // 代价只有一处：交通灯会压在侧栏顶部，故注入一段仅 App 生效的 CSS，给侧栏留出 28pt。
        let cfg = WKWebViewConfiguration()
        // 有侧栏的页面：给侧栏留 28pt（交通灯压在侧栏顶部，logo 下移即可）。
        // 无侧栏页面（login / consent / legal）：给 html 留 28pt，否则居中的卡片会被交通灯压住。
        let safeJS = "(function(){" +
            "var sb=document.querySelector('.sidebar');" +
            "if(sb){var s=document.createElement('style');" +
            "s.textContent='.sidebar{padding-top:28px !important;}';document.head.appendChild(s);}" +
            "else{var h=document.documentElement;h.style.paddingTop='28px';h.style.boxSizing='border-box';}" +
            "})();"
        cfg.userContentController.addUserScript(
            WKUserScript(source: safeJS, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        webView = WKWebView(frame: .zero, configuration: cfg)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.navigationDelegate = self   // 渲染进程崩溃 → didTerminate → 自动重载面板
        webView.allowsBackForwardNavigationGestures = true   // 触控板双指滑动也能后退
        contentView.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: contentView.topAnchor),
            webView.leadingAnchor.constraint(equalTo: contentView.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: contentView.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: contentView.bottomAnchor),
        ])
        // 启动检查期间也保持页面同色底，绝不 isHidden（旧版一隐藏就露黑底）。
        webView.load(URLRequest(url: URL(string: "about:blank")!))

        // 状态提示改成浮在页面上的瞬时条：默认隐藏，只在检查中 / 失败 / 菜单操作时出现，
        // 成功后自动收起。它不再占布局，所以页面上下都不会被它顶出缺口。
        statusLabel = NSTextField(frame: NSRect(x: 20, y: 18, width: w - 100, height: 26))
        statusLabel.isBezeled = false
        statusLabel.drawsBackground = true
        statusLabel.backgroundColor = NSColor.controlBackgroundColor.withAlphaComponent(0.94)
        statusLabel.wantsLayer = true
        statusLabel.layer?.cornerRadius = 6
        statusLabel.isEditable = false
        statusLabel.isSelectable = false
        statusLabel.font = NSFont.systemFont(ofSize: 12, weight: .semibold)
        statusLabel.stringValue = "正在检查服务…"
        statusLabel.isHidden = true
        statusLabel.autoresizingMask = [.width, .maxYMargin]   // 窗口拉伸时宽度跟随、底部固定
        contentView.addSubview(statusLabel)

        spinner = NSProgressIndicator(frame: NSRect(x: w - 52, y: 21, width: 20, height: 20))
        spinner.style = .spinning
        spinner.isHidden = true
        spinner.autoresizingMask = [.minXMargin, .maxYMargin]   // 右侧固定、底部固定
        contentView.addSubview(spinner)

        // 老板 #7：顶部 28pt 拖拽带。z 序放最后（最上层），只在「顶部 28pt 带（交通灯右侧 80pt 外）」
        // 认领鼠标转发 performDrag，带外 hitTest 返回 nil 穿透回 webView——侧栏 logo（已注入 28pt
        // padding）与主区页头按钮都在 28pt 下方，照旧可点；遮罩/双指滑动等网页行为不受影响。
        // frame 与 contentView 一致 + autoresize 跟随窗口拉伸；statusLabel/spinner 贴底且默认隐藏，不冲突。
        dragStrip = DragStrip(frame: NSRect(x: 0, y: 0, width: w, height: h))
        dragStrip.autoresizingMask = [.width, .height]
        contentView.addSubview(dragStrip)

        buildMenu()
    }

    func buildMenu() {
        let appMenu = NSMenu()
        // 2026-11-13：DSH 那几件从主菜单收进「可选集成」子菜单。
        // 理由：DSH 是可选的下游，没装的人看到这一条只会疑惑「这跟我有什么关系」。
        // 主菜单只留「让网关跑起来」相关的动作。
        appMenu.addItem(NSMenuItem(title: "检查并启动服务", action: #selector(recheck), keyEquivalent: "r"))
        appMenu.addItem(NSMenuItem(title: "重新加载面板", action: #selector(reloadPanel), keyEquivalent: "R"))
        // 2026-11-25：补后退/前进。面板里会跳到 /legal、/sessions 等独立页，
        // 没有后退键就只能靠菜单「重新加载面板」绕回去（审计指出 /legal 曾是死路）。
        appMenu.addItem(NSMenuItem(title: "后退", action: #selector(goBack), keyEquivalent: "["))
        appMenu.addItem(NSMenuItem(title: "前进", action: #selector(goForward), keyEquivalent: "]"))
        let agentItem = NSMenuItem(title: "开机自动启动本客户端", action: #selector(toggleAgent), keyEquivalent: "s")
        agentItem.state = FileManager.default.fileExists(atPath: AGENT_PLIST) ? .on : .off
        appMenu.addItem(agentItem)

        // —— 设置：红 X 行为（2026-11-24） ——
        let settings = NSMenuItem(title: "设置", action: nil, keyEquivalent: "")
        let settingsMenu = NSMenu()
        let quitItem = NSMenuItem(title: "点关闭按钮（红 X）时退出应用", action: #selector(setCloseQuit), keyEquivalent: "")
        quitItem.tag = CLOSE_QUIT_TAG
        let hideItem = NSMenuItem(title: "点关闭按钮（红 X）时隐藏到 Dock", action: #selector(setCloseHide), keyEquivalent: "")
        hideItem.tag = CLOSE_HIDE_TAG
        settingsMenu.addItem(quitItem)
        settingsMenu.addItem(hideItem)
        closeQuitItem = quitItem
        closeHideItem = hideItem
        settings.submenu = settingsMenu
        appMenu.addItem(settings)
        refreshCloseMenuState()

        appMenu.addItem(NSMenuItem.separator())
        let integrations = NSMenuItem(title: "可选集成", action: nil, keyEquivalent: "")
        let integrationsMenu = NSMenu()
        integrationsMenu.addItem(NSMenuItem(title: "打开 DSH（若已安装）", action: #selector(openDSH), keyEquivalent: "d"))
        // 自动 open/restart 已从启动链摘除；要吃新配置走这个显式入口。
        integrationsMenu.addItem(NSMenuItem(title: "同步 DSH 配置（必要时重启客户端）", action: #selector(syncDSH), keyEquivalent: ""))
        integrations.submenu = integrationsMenu
        appMenu.addItem(integrations)

        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(NSMenuItem(title: "关于 \(APP_NAME)", action: #selector(about), keyEquivalent: ""))
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(NSMenuItem(title: "隐藏 \(APP_NAME)", action: Selector(("hide:")), keyEquivalent: "h"))
        appMenu.addItem(NSMenuItem(title: "退出", action: #selector(quitApp), keyEquivalent: "q"))
        let appItem = NSMenuItem()
        appItem.submenu = appMenu

        // 编辑菜单：WKWebView 里的 ⌘C/⌘V/⌘A 依赖菜单项把 action 派发给 First Responder。
        // 缺这一项，网页内的复制粘贴在壳里就失效——这是所有 WKWebView 壳的通病，不是 WK 的 bug。
        let editMenu = NSMenuItem(title: "编辑", action: nil, keyEquivalent: "")
        let editSub = NSMenu(title: "编辑")
        editSub.addItem(NSMenuItem(title: "撤销", action: Selector(("undo:")), keyEquivalent: "z"))
        editSub.addItem(NSMenuItem(title: "重做", action: Selector(("redo:")), keyEquivalent: "Z"))
        editSub.addItem(NSMenuItem.separator())
        editSub.addItem(NSMenuItem(title: "剪切", action: Selector(("cut:")), keyEquivalent: "x"))
        editSub.addItem(NSMenuItem(title: "复制", action: Selector(("copy:")), keyEquivalent: "c"))
        editSub.addItem(NSMenuItem(title: "粘贴", action: Selector(("paste:")), keyEquivalent: "v"))
        editSub.addItem(NSMenuItem(title: "全选", action: Selector(("selectAll:")), keyEquivalent: "a"))
        editSub.addItem(NSMenuItem.separator())
        editSub.addItem(NSMenuItem(title: "查找", action: Selector(("performTextFinderAction:")), keyEquivalent: "f"))
        editMenu.submenu = editSub

        // 窗口菜单：最小化 ⌘M / 关闭 ⌘W
        let windowMenu = NSMenuItem(title: "窗口", action: nil, keyEquivalent: "")
        let windowSub = NSMenu(title: "窗口")
        windowSub.addItem(NSMenuItem(title: "最小化", action: Selector(("performMiniaturize:")), keyEquivalent: "m"))
        windowSub.addItem(NSMenuItem(title: "关闭", action: Selector(("performClose:")), keyEquivalent: "w"))
        windowMenu.submenu = windowSub

        let main = NSMenu()
        main.addItem(appItem)
        main.addItem(editMenu)
        main.addItem(windowMenu)
        NSApp.mainMenu = main
        NSApp.windowsMenu = windowSub
    }

    func refreshCloseMenuState() {
        let b = currentCloseBehavior()
        closeQuitItem?.state = (b == .quit) ? .on : .off
        closeHideItem?.state = (b == .hide) ? .on : .off
    }

    func applyCloseBehavior(_ b: CloseBehavior) {
        UserDefaults.standard.set(b.rawValue, forKey: CLOSE_BEHAVIOR_KEY)
        refreshCloseMenuState()
        setStatus("关闭按钮行为：\(b == .quit ? "退出应用" : "隐藏到 Dock（点图标恢复）")", ok: true)
    }

    @objc func setCloseQuit() { applyCloseBehavior(.quit) }
    @objc func setCloseHide() { applyCloseBehavior(.hide) }

    /// 状态刷新一律回主线程（整套检查跑在后台队列里，setStatus 会被频繁调用）。
    /// 2026-11-25：状态条改成瞬时浮层，不再常驻占布局——这是去掉上下黑边的另一半。
    func setStatus(_ s: String, ok: Bool) {
        DispatchQueue.main.async { self.showStatusNow(s, ok: ok) }
    }

    /// 浮层显示：成功态 2.6 秒后自动收起；失败态常驻，等用户看完再操作（错误不能一闪而过）。
    func showStatusNow(_ s: String, ok: Bool) {
        statusHideTimer?.invalidate()
        statusHideTimer = nil
        statusLabel.stringValue = s
        statusLabel.textColor = ok
            ? NSColor(red: 0.05, green: 0.55, blue: 0.25, alpha: 1)
            : .systemRed
        statusLabel.isHidden = false
        spinner.stopAnimation(nil)
        spinner.isHidden = true
        if ok {
            statusHideTimer = Timer.scheduledTimer(withTimeInterval: 2.6, repeats: false) { [weak self] _ in
                self?.statusLabel.isHidden = true
                self?.statusHideTimer = nil
            }
        }
    }

    /// 兼容旧调用点（并行 WIP 的 syncDSH 等）：统一走新的瞬时浮层语义。
    func setStatusNow(_ s: String, ok: Bool) { showStatusNow(s, ok: ok) }

    /// 读取页面 body 的实际背景色，回写窗口与内容层。
    /// WebView 已铺满整个窗口，这层只在启动期（about:blank）与窗口圆角外露处可见，
    /// 作用是避免深色系统下露出窗口默认深色底。
    func syncPageBackground() {
        guard webView != nil, !webView.isHidden,
              let url = webView.url?.absoluteString, url != "about:blank" else { return }
        let js = "(function(){return getComputedStyle(document.body).backgroundColor||'';})()"
        webView.evaluateJavaScript(js) { [weak self] result, _ in
            guard let self = self, let s = result as? String, let c = AppDelegate.cssColor(s) else { return }
            DispatchQueue.main.async {
                self.window?.backgroundColor = c
                self.contentView?.layer?.backgroundColor = c.cgColor
            }
        }
    }

    /// "rgb(246, 247, 248)" / "rgba(38, 41, 47, 1)" → NSColor
    static func cssColor(_ s: String) -> NSColor? {
        let digits = s.replacingOccurrences(of: "[^0-9.,]", with: "", options: .regularExpression)
        let parts = digits.split(separator: ",").compactMap { Double($0) }
        guard parts.count >= 3 else { return nil }
        let a = parts.count >= 4 ? parts[3] : 1.0
        return NSColor(srgbRed: CGFloat(parts[0] / 255.0),
                       green: CGFloat(parts[1] / 255.0),
                       blue: CGFloat(parts[2] / 255.0),
                       alpha: CGFloat(a))
    }

    // MARK: 核心流程
    // 1) 底座没起就起；2) 面板没起就起；3) 绿了才加载面板。
    // DSH 只观察，不再自动 open/restart（2026-11-24，副作用移出启动链）。
    @objc func checkAndStart() {
        log("checkAndStart begin")
        // 先把窗口顶出来，别让维护者盯着桌面空白
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        spinner.startAnimation(nil); spinner.isHidden = false
        statusHideTimer?.invalidate()
        statusLabel.stringValue = "正在检查服务…"
        statusLabel.textColor = .labelColor
        statusLabel.isHidden = false
        // 🔴 不再 webView.isHidden = true：WebView 始终铺满并停在浅色 about:blank，
        // 旧版检查期间把整个 WebView 藏掉，露出的就是那两条黑边的来源。
        // 整套检查（起底座 / 等 DSH 冷启动）最长 40s+，绝不能占主线程，否则窗口一直白屏
        DispatchQueue.global(qos: .userInitiated).async { self.checkAndStartBody() }
    }

    func checkAndStartBody() {
        var msg = ""
        var okFlag = false

        if healthOK() {
            // 附着模式：底座已在跑（外部 / 原生 / LaunchAgent）——绝不碰，退出时不杀
            selfStartedBase = false
            baseEverHealthy = true
            msg = "✅ 网关运行中（127.0.0.1:18790，附着模式）"
            okFlag = true
        } else {
            setStatus("网关未运行，正在启动…", ok: true)
            let r = startBase()
            if healthOK() {
                // 拉起模式：底座由本壳 spawn → watchdog 接管，崩溃时自动重启
                selfStartedBase = true
                baseEverHealthy = true
                msg = "✅ 网关已启动（127.0.0.1:18790）"
                if !r.output.isEmpty { msg += "\n" + trim(r.output, max: 160) }
                okFlag = true
            } else {
                // 拉起失败：底座"从没起来"，不认领、不无限重试，交给手动 manage.sh
                msg = "❌ 网关启动失败。\n手动自查：cd \(PROXY_DIR) && bash ./manage.sh start codex"
                if !r.output.isEmpty { msg += "\n\n" + trim(r.output, max: 300) }
            }
        }

        // —— 面板是另一个进程：网关绿了不代表能看到账 ——
        // 这一段是本客户端存在的理由。此前只保证 18790，于是 manager 没起时窗口一片白，
        // 而「今天花了多少、动了什么」全在面板里，看不到等于这个功能不存在。
        if panelOK() {
            msg += "\n✅ 面板运行中（127.0.0.1:18792）"
            okFlag = true
        } else {
            setStatus("网关就绪，正在启动面板…", ok: true)
            let m = startManager()
            if panelOK() {
                selfStartedPanel = true   // 本壳拉起的才归 watchdog 代管
                msg += "\n✅ 面板已启动（127.0.0.1:18792）"
                okFlag = true
            } else {
                // 面板起不来 → 窗口会是空白，此时绝不能说「✅」
                msg += "\n⚠️ 面板没起来：" + trim(m.output, max: 200)
                okFlag = false
            }
        }

        // —— DSH 是可选下游，只读观察，绝不自动 open / kill / restart ——
        // 老板 2026-11-24 报 bug：打开或从 Dock 恢复 costgate 总会连带拉起 DeepSeek Harness。
        // 根因就是这里原先每次 checkAndStart 都 openDSHApp / kill+重开。
        // 现在启动链零副作用；要吃新配置走「可选集成 → 同步 DSH 配置」显式入口。
        if let dsh = dshInfo() {
            msg += dsh.ago >= 0
                ? "\nDSH 在跑（costgate 未改动它）"
                : "\nDSH 在跑（新旧判断不了，未动它）"
        } else {
            msg += "\nDSH 未运行（需要时到「可选集成」手动打开）"
        }

        finish(msg, ok: okFlag)
    }

    func finish(_ msg: String, ok: Bool) {
        log("checkAndStart done: \(msg)")
        DispatchQueue.main.async {
            self.showStatusNow(msg, ok: ok)
            self.showPanel(ok: ok)
            // 2026-11-25：无论首检成功与否都开看门狗。旧版只在 ok 时开，导致「第一次没起来」
            // 之后就彻底没人重试，用户只能手动点菜单——这与「自动恢复」的承诺相反。
            self.startWatchdog()
        }
    }

    func showPanel(ok: Bool) {
        if ok {
            // WebView 本来就铺满且可见，这里只需换 URL；不要碰 isHidden，否则又会露黑底。
            webView.load(URLRequest(url: URL(string: DASHBOARD)!))
            // 页面每次（重）加载后同步底色；之后每 2s 跟一次主题切换（一次 JS 取值，开销可忽略）。
            pageBgTimer?.invalidate()
            pageBgTimer = Timer.scheduledTimer(withTimeInterval: 2.0, repeats: true) { [weak self] _ in
                self?.syncPageBackground()
            }
        }
    }

    @objc func recheck() { checkAndStart() }

    @objc func openDSH() {
        log("openDSH")
        DispatchQueue.global().async {
            if !healthOK() { _ = startBase() }
            _ = runShell("open '/Applications/DeepSeek Harness.app' 2>/dev/null")
            DispatchQueue.main.async {
                self.setStatusNow("已发指令打开 DSH（冷启动约 15~25 秒）", ok: true)
                self.window.makeKeyAndOrderFront(nil)
                NSApp.activate(ignoringOtherApps: true)
            }
        }
    }

    /// 显式同步 DSH 配置：只有用户点菜单才可能 kill/reopen DSH。
    /// 这条是原来启动链自动重启逻辑的"搬家"，不是新增后台副作用。
    @objc func syncDSH() {
        log("syncDSH (manual)")
        setStatus("正在同步 DSH 配置…", ok: true)
        DispatchQueue.global(qos: .userInitiated).async {
            var msg = ""
            var ok = true
            guard let dsh = dshInfo() else {
                ok = openDSHApp()
                msg = ok ? "DSH 未运行，已打开 ✅" : "DSH 没拉起来，请手动打开 DeepSeek Harness"
                DispatchQueue.main.async { self.setStatusNow(msg, ok: ok) }
                return
            }
            guard dsh.ago >= 0, pidAlive(dsh.pid), let cfgAge = configAgeSeconds() else {
                msg = "DSH 在跑，但新旧判断不了；没动它"
                DispatchQueue.main.async { self.setStatusNow(msg, ok: true) }
                return
            }
            log("syncDSH pid=\(dsh.pid) ago=\(dsh.ago)s configAge=\(cfgAge)s")
            if dsh.ago < cfgAge {
                _ = runShell("kill \(dsh.pid) >/dev/null 2>&1; sleep 3")
                ok = openDSHApp()
                msg = ok ? "DSH 已用新配置重启 ✅" : "已重启 DSH 但没拉起来，请手动打开"
            } else {
                msg = "DSH 已是新配置 ✅"
            }
            DispatchQueue.main.async { self.setStatusNow(msg, ok: ok) }
        }
    }

    @objc func reloadPanel() {
        // 2026-11-25：判断依据从 healthOK（网关 18790）改成 panelOK（面板 18792）。
        // 旧版网关在、面板挂时会 reload 一个打不开的页面，用户看不到任何解释。
        if panelOK() { webView.load(URLRequest(url: URL(string: DASHBOARD)!)) }
        else { checkAndStart() }
    }

    @objc func goBack() {
        if webView.canGoBack { webView.goBack() }
    }

    @objc func goForward() {
        if webView.canGoForward { webView.goForward() }
    }

    @objc func quitApp() {
        isQuitting = true
        stopWatchdog()   // 退出时停止自愈；已拉起的 node 底座是 detached 进程，保持常驻
        log("quitApp")
        NSApplication.shared.terminate(nil)
    }

    @objc func toggleAgent() {
        let fm = FileManager.default
        if fm.fileExists(atPath: AGENT_PLIST) {
            _ = runShell("launchctl unload '\(AGENT_PLIST)' 2>/dev/null; rm -f '\(AGENT_PLIST)'")
            setStatus("已关闭开机自动启动", ok: true)
        } else {
            try? fm.createDirectory(atPath: LAUNCHDIR, withIntermediateDirectories: true)
            let plist = """
            <?xml version="1.0" encoding="UTF-8"?>
            <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
            <plist version="1.0">
            <dict>
              <key>Label</key><string>\(AGENT_ID)</string>
              <key>ProgramArguments</key>
              <array><string>open</string><string>-a</string><string>\(APP_NAME)</string></array>
              <key>RunAtLoad</key><true/>
              <key>KeepAlive</key><false/>
              <key>ProcessType</key><string>Background</string>
            </dict>
            </plist>
            """
            do {
                try plist.write(toFile: AGENT_PLIST, atomically: true, encoding: .utf8)
                _ = runShell("launchctl load '\(AGENT_PLIST)' 2>&1")
                setStatus("已开启开机自动启动（下次登录生效）", ok: true)
            } catch {
                setStatus("写 LaunchAgent 失败：\(error.localizedDescription)", ok: false)
            }
        }
        buildMenu()
    }

    @objc func about() {
        let a = NSAlert()
        a.messageText = "\(APP_NAME) \(APP_VERSION)（\(APP_COMMIT)）"
        a.informativeText = """
        这个窗口是 costgate 的外壳：它保证本地两个进程在跑（网关 18790、面板 18792），然后把面板装进来。

        账本在 ~/.multi-proxy-manager/，两本，都是一行一笔的纯文本，可以直接 grep：
          cost-ledger.jsonl —— 每次请求：谁、哪个模型、多少 token
          fs-ledger.jsonl   —— 每个文件改动：谁动了哪个路径

        面板的「今天」页就是这两本的合订本，同一个数据源，CLI 跑 costgate today 也是它。

        网关统一入口 127.0.0.1:18880，按端口区分 agent（codex 18790 / claude 18791 / cursor 18794 …），
        所以「谁花的」不用猜，看请求落在哪个端口。改了文件的那一半靠进程目录交叉验证，
        验证不出来就照实写「未归因」—— 错的账比没有账更糟。

        如果你装了 DSH，它还会顺手把 DSH 指到新配置；没装就不管这一块。
        """
        a.addButton(withTitle: "好")
        a.runModal()
    }

    // MARK: - 崩溃自愈（watchdog）

    /// 启动看门狗：后台串行队列每 WATCHDOG_INTERVAL 秒重探底座。
    /// 本壳拉起的底座掉线 → 自动重拉（连续最多 MAX_RESTART 次）；附着模式绝不碰外部进程。
    func startWatchdog() {
        guard !watchdogActive else { return }
        watchdogActive = true
        scheduleWatchdogTick()
        log("watchdog 启动 间隔=\(Int(WATCHDOG_INTERVAL))s selfStarted=\(selfStartedBase)")
    }

    /// 递归排 tick：当前 tick（含 startBase 的 45s 阻塞等待）跑完才排下一次，天然串行不重叠
    func scheduleWatchdogTick() {
        watchdogQueue.asyncAfter(deadline: .now() + WATCHDOG_INTERVAL) { [weak self] in
            guard let self = self, self.watchdogActive, !self.isQuitting else { return }
            self.watchdogTick()
            self.scheduleWatchdogTick()
        }
    }

    func stopWatchdog() {
        watchdogActive = false
    }

    /// 在 watchdogQueue 串行队列上执行：探活 + 自愈决策
    func watchdogTick() {
        guard !isQuitting else { return }
        if healthOK() {
            restartAttempts = 0   // 恢复健康，清零连续重启计数
            watchPanel()         // 网关没事，顺手看面板（两条命，分开计数）
            return
        }
        // 底座掉线（18790 不通）
        guard selfStartedBase else {
            // 附着模式：不代管外部进程的重启，只提示用户
            log("watchdog: 附着的外部底座已停（18790 不通），不代为重启")
            DispatchQueue.main.async {
                self.setStatusNow("⚠️ 底座（附着）已停止，点「检查并启动底座」重连", ok: false)
            }
            return
        }
        guard baseEverHealthy else {
            // "从没起来"不算崩溃（首次拉起失败），不无限重试
            return
        }
        restartAttempts += 1
        if restartAttempts > MAX_RESTART {
            log("watchdog: 底座连续 \(MAX_RESTART) 次重启仍未恢复，放弃自愈")
            DispatchQueue.main.async {
                self.setStatusNow("❌ 底座反复崩溃（\(MAX_RESTART) 次重启无果），请手动：cd \(PROXY_DIR) && bash ./manage.sh start codex", ok: false)
            }
            return
        }
        log("watchdog: 底座掉线，第 \(restartAttempts) 次自动重启…")
        DispatchQueue.main.async {
            self.setStatusNow("底座掉线，自动重启中（第 \(self.restartAttempts)/\(MAX_RESTART) 次）…", ok: false)
        }
        _ = startBase()   // 同串行队列重拉，串行保证不重叠
        if healthOK() {
            log("watchdog: 重启成功")
            restartAttempts = 0
        }
    }

    /// 面板自愈。和网关分开计数：面板起不来不该吃掉网关的重启预算，
    /// 反过来也一样 —— 否则一个反复崩的小毛病会把另一个的正常重启次数耗光。
    func watchPanel() {
        if panelOK() {
            if panelRestartAttempts > 0 { log("watchdog: 面板恢复") }
            panelRestartAttempts = 0
            return
        }
        guard selfStartedPanel else {
            // 面板不是本壳拉起的（用户自己 manage.sh 起的），掉线只提示，不代管
            log("watchdog: 外部面板已停（18792 不通），不代为重启")
            DispatchQueue.main.async {
                self.setStatusNow("⚠️ 面板（外部启动）已停止，点「检查并启动服务」重连", ok: false)
            }
            return
        }
        panelRestartAttempts += 1
        if panelRestartAttempts > MAX_RESTART {
            log("watchdog: 面板连续 \(MAX_RESTART) 次重启仍未恢复，放弃自愈")
            DispatchQueue.main.async {
                self.setStatusNow("❌ 面板反复崩溃（\(MAX_RESTART) 次重启无果），请手动：cd \(PROXY_DIR) && bash ./manage.sh start manager", ok: false)
            }
            return
        }
        log("watchdog: 面板掉线，第 \(panelRestartAttempts) 次自动重启…")
        _ = startManager()
        if panelOK() {
            log("watchdog: 面板重启成功")
            panelRestartAttempts = 0
        }
    }

    // MARK: - 渲染进程崩溃自愈（WKWebView）

    /// 页面加载完成：立刻同步一次底色（不等 2s 轮询），让顶部安全区马上和页面对齐。
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        syncPageBackground()
    }

    /// 加载失败别留白屏：给出可读原因 + 重试入口（菜单「重新加载面板」/「检查并启动服务」）。
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        showStatusNow("面板加载失败：\(error.localizedDescription)　可用菜单「重新加载面板」（⇧⌘R）重试", ok: false)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        // about:blank 的取消不算失败（启动期占位页）
        guard webView.url?.absoluteString != "about:blank" else { return }
        showStatusNow("面板加载失败：\(error.localizedDescription)　确认服务在跑，或菜单「检查并启动服务」（⌘R）", ok: false)
    }

    /// 渲染（Web 内容）进程异常退出 → 自动重载面板。macOS 10.11+ 标准 WKNavigationDelegate 回调。
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        log("WKWebView 渲染进程异常退出，自动重载面板")
        DispatchQueue.main.async {
            // 判断依据是「面板（18792）能不能打开」，不是「网关（18790）活着没有」。
            if panelOK() {
                self.webView.load(URLRequest(url: URL(string: DASHBOARD)!))
            } else {
                // 面板也掉线了 → 走整套检查流程，别只 reload 一个白面板
                self.checkAndStart()
            }
        }
    }

    func trim(_ s: String, max: Int) -> String {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.count > max ? String(t.prefix(max)) + "…" : t
    }
}

// MARK: - main
let application = NSApplication.shared
let delegate = AppDelegate()
application.delegate = delegate
application.setActivationPolicy(.regular)
application.run()
