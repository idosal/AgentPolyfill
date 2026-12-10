import UIKit
import WebKit

// Simulator-only control using the same private launch URL as the Messages receiver.
@main final class KeyboardControl: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    private var keyboard: CanvasKeyboard?
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey:Any]?) -> Bool {
        let env = ProcessInfo.processInfo.environment
        let fixture = env["TEST_CANVAS_FOCUS"] == "1"
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        if fixture { keyboard = CanvasKeyboard(configuration: config) }
        let page = WKWebView(frame:.zero,configuration:config)
        keyboard?.attach(to: page)
        let controller = UIViewController()
        controller.view = page
        window = UIWindow(frame:UIScreen.main.bounds)
        window?.rootViewController = controller
        window?.makeKeyAndVisible()
        if fixture {
            // The script in the second frame attempts to select its own canvas without a touch.
            // Only the field which the tester actually selects should receive the next key.
            page.loadHTMLString("""
                <meta name="viewport" content="width=device-width,initial-scale=1">
                <iframe style="width:98%;height:180px" sandbox="allow-scripts" srcdoc="
                    <canvas style='background:teal;width:100%;height:100px' tabindex='0' aria-label='Drawing area'></canvas>
                    <p id='result'>Ready</p><script>
                    const c=document.querySelector('canvas'), status=document.getElementById('result');
                    c.onpointerdown=()=>{c.focus();status.textContent='Canvas selected'};
                    c.onkeydown=e=>{status.textContent='Canvas code '+e.keyCode};
                    </script>"></iframe>
                <iframe style="width:98%;height:180px" sandbox="allow-scripts" srcdoc="
                    <label>Note <input aria-label='Note'></label><p id='editorState'></p><canvas tabindex='0'></canvas>
                    <script>const c=document.querySelector('canvas');
                    document.querySelector('input').onfocus=()=>{
                        document.getElementById('editorState').textContent='Editor focused';
                        c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
                        c.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));
                    };
                    </script>"></iframe>
                """, baseURL: nil)
        } else {
            guard let raw = env["TEST_VIEW"], let url = URL(string:raw),
                  url.host == "127.0.0.1", url.path.hasSuffix("/app") else { return false }
            page.load(URLRequest(url:url))
        }
        return true
    }
}
