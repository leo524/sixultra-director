import Cocoa
@preconcurrency import WebKit

final class Shell: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler {
    let service = Process(), input = Pipe(), output = Pipe()
    let token = UUID().uuidString
    var window: NSWindow!
    var web: WKWebView!
    var port: Int?
    var busy = false, quitting = false
    var support: URL { FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("SixUltra") }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser
        let old = home.appendingPathComponent("unclesix/output/sixultra-director")
        let projects = fm.fileExists(atPath: old.path) ? old : support.appendingPathComponent("Projects")
        let menu = NSMenu()
        NSApp.mainMenu = menu
        func group(_ label:String) -> NSMenu {
            let item = NSMenuItem()
            let m = NSMenu(title:label)
            item.submenu=m
            menu.addItem(item)
            return m
        }
        let app = group("SixUltra")
        app.addItem(withTitle:"管理 AI 助手…", action:#selector(manage), keyEquivalent:",").target=self
        app.addItem(.separator())
        app.addItem(withTitle:"隐藏 SixUltra", action:#selector(NSApplication.hide(_:)), keyEquivalent:"h")
        app.addItem(withTitle:"退出 SixUltra", action:#selector(NSApplication.terminate(_:)), keyEquivalent:"q")
        let edit = group("编辑")
        for (name, cmd, key) in [("撤销","undo:","z"),("重做","redo:","Z"),("剪切","cut:","x"),("拷贝","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")] {
            edit.addItem(withTitle:name, action:Selector(cmd), keyEquivalent:key)
        }
        let go = group("窗口")
        go.addItem(withTitle:"后退", action:#selector(back), keyEquivalent:"[").target=self
        go.addItem(withTitle:"前进", action:#selector(forward), keyEquivalent:"]").target=self
        go.addItem(withTitle:"刷新", action:#selector(reload), keyEquivalent:"r").target=self
        go.addItem(withTitle:"最小化", action:#selector(NSWindow.performMiniaturize(_:)), keyEquivalent:"m")
        go.addItem(withTitle:"关闭", action:#selector(NSWindow.performClose(_:)), keyEquivalent:"w")
        let cfg=WKWebViewConfiguration()
        cfg.websiteDataStore = .nonPersistent()
        cfg.userContentController.add(self,name:"activity")
        web=WKWebView(frame:.zero,configuration:cfg)
        web.navigationDelegate=self
        web.uiDelegate=self
        web.allowsBackForwardNavigationGestures=true
        let screen=NSScreen.main!.visibleFrame.size
        let rect=NSRect(x:0,y:0,width:min(screen.width-40,1400),height:min(screen.height-74,900))
        window=NSWindow(contentRect:rect,styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        window.isReleasedWhenClosed=false
        window.title="SixUltra"
        window.backgroundColor = .windowBackgroundColor
        window.contentView=web
        window.minSize=NSSize(width:980,height:620)
        window.center()
        window.setFrameAutosaveName("SixUltra.Workspace")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        let res=Bundle.main.resourceURL!
        let runtime=res.appendingPathComponent("python/bin/python3.12")
        service.executableURL=runtime
        service.arguments=["-B","-s",res.appendingPathComponent("director/macos/desktop.py").path,support.path,projects.path]
        service.environment=["HOME":home.path,"PATH":home.path+"/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
            "LANG":"en_US.UTF-8","TMPDIR":NSTemporaryDirectory(),"USER":NSUserName(),"LOGNAME":NSUserName(),
            "PYTHONDONTWRITEBYTECODE":"1","PYTHON":runtime.path,"NODE_PATH":res.appendingPathComponent("director/node_modules").path]
        service.standardInput=input
        service.standardOutput=output
        service.terminationHandler={ _ in DispatchQueue.main.async {
            if !self.quitting { self.failure("工作台服务已退出，请重新打开 SixUltra。") }
        }}
        do {
            try fm.createDirectory(at:support,withIntermediateDirectories:true)
            service.currentDirectoryURL=support
            try service.run()
            input.fileHandleForWriting.write(Data((token+"\n").utf8))
        } catch {failure(error.localizedDescription);return}
        DispatchQueue.global().async {
            var data=Data()
            let pipe=self.output.fileHandleForReading
            while data.count<100, let byte=pipe.readData(ofLength:1).first, byte != 10 {data.append(byte)}
            guard let url=URL(string:String(decoding:data,as:UTF8.self)), url.host=="127.0.0.1",url.scheme=="http",url.port != nil else { return }
            DispatchQueue.main.async {
                self.port=url.port
                let cookie=HTTPCookie(properties:[.name:"sixsession",.value:self.token,.domain:"127.0.0.1",.path:"/",HTTPCookiePropertyKey("HttpOnly"):"TRUE"])!
                self.web.configuration.websiteDataStore.httpCookieStore.setCookie(cookie) {
                    self.web.load(URLRequest(url:url.appendingPathComponent("new")))
                }
            }
        }
    }
    @objc func manage(){web.evaluateJavaScript("window.sixAgents?.()")}
    @objc func back(){web.goBack()}
    @objc func forward(){web.goForward()}
    @objc func reload(){web.reload()}
    func failure(_ message:String){
        let alert=NSAlert()
        alert.messageText="无法连接本机工作台"
        alert.informativeText=message
        alert.runModal()
        busy=false
        NSApp.terminate(nil)
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool {true}
    func applicationShouldTerminate(_ sender:NSApplication)->NSApplication.TerminateReply {
        if busy {
            let a=NSAlert()
            a.messageText="当前任务还在进行，退出会中断处理。"
            a.addButton(withTitle:"继续处理")
            a.addButton(withTitle:"停止并退出")
            if a.runModal() != .alertSecondButtonReturn {window.makeKeyAndOrderFront(nil);return .terminateCancel}
        }
        return .terminateNow
    }
    func applicationWillTerminate(_ notification:Notification){
        quitting=true
        input.fileHandleForWriting.closeFile()
    }
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage){
        if message.frameInfo.isMainFrame {busy=message.body as? Bool ?? false}
    }
    func webView(_ view:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping (WKNavigationActionPolicy)->Void){
        guard let u=action.request.url else {decisionHandler(.cancel);return}
        if u.scheme=="http",u.host=="127.0.0.1",u.port==port {
            if action.shouldPerformDownload {decisionHandler(.download);return}
            if action.targetFrame==nil {decisionHandler(.cancel);view.load(action.request);return}
            decisionHandler(.allow);return
        }
        if u.scheme=="blob",action.shouldPerformDownload {decisionHandler(.download);return}
        if u.scheme=="https",["developers.openai.com","www.codebuddy.cn","nodejs.org","ffmpeg.org"].contains(u.host ?? ""),action.navigationType == .linkActivated {
            NSWorkspace.shared.open(u)
        }
        decisionHandler(.cancel)
    }
    func webView(_ view:WKWebView,decidePolicyFor response:WKNavigationResponse,decisionHandler:@escaping(WKNavigationResponsePolicy)->Void){
        let d=(response.response as? HTTPURLResponse)?.value(forHTTPHeaderField:"Content-Disposition")
        decisionHandler(!response.canShowMIMEType || d?.lowercased().contains("attachment")==true ? .download : .allow)
    }
    func webView(_ view:WKWebView,navigationAction:WKNavigationAction,didBecome download:WKDownload){download.delegate=self}
    func webView(_ view:WKWebView,navigationResponse:WKNavigationResponse,didBecome download:WKDownload){download.delegate=self}
    func download(_ download:WKDownload,decideDestinationUsing response:URLResponse,suggestedFilename:String,completionHandler:@escaping(URL?)->Void){
        let panel=NSSavePanel()
        panel.nameFieldStringValue=(suggestedFilename as NSString).lastPathComponent
        panel.beginSheetModal(for:window){r in completionHandler(r == .OK ? panel.url : nil)}
    }
    func webView(_ view:WKWebView,runOpenPanelWith params:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping([URL]?)->Void){
        let panel=NSOpenPanel()
        panel.allowsMultipleSelection=params.allowsMultipleSelection
        panel.canChooseDirectories=params.allowsDirectories
        panel.canChooseFiles = !params.allowsDirectories
        panel.beginSheetModal(for:window){r in completionHandler(r == .OK ? panel.urls : nil)}
    }
    func webView(_ view:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping(Bool)->Void){
        let a=NSAlert();a.messageText=message;a.addButton(withTitle:"确定");a.addButton(withTitle:"取消")
        a.beginSheetModal(for:window){r in completionHandler(r == .alertFirstButtonReturn)}
    }
    func webView(_ view:WKWebView,runJavaScriptAlertPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping()->Void){
        let a=NSAlert();a.messageText=message;a.beginSheetModal(for:window){_ in completionHandler()}
    }
}
let shell=Shell()
let application=NSApplication.shared
application.setActivationPolicy(.regular)
application.delegate=shell
application.run()
