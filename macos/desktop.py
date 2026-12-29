"""Private, per-launch HTTP bridge for the bundled WebKit window."""
import hmac
import json
import os
from pathlib import Path
import signal
import sys
import threading
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
from agents import Agents
from server import Handler, serve, require


class DesktopHandler(Handler):
    def guard(self):
        super().guard()
        cookies = self.headers.get("Cookie","").split("; ")
        require(any(hmac.compare_digest("sixsession="+self.server.desktop.secret, item)
                    for item in cookies), "请在 SixUltra 客户端内打开")

    def do_GET(self):
        path = urlsplit(self.path).path
        if path not in ("/desktop", "/desktop.js", "/desktop.css"):
            return super().do_GET()
        try:
            self.guard()
            if path == "/desktop":
                return self.reply(self.server.desktop.view())
            data = Path(__file__).with_name(path[1:]).read_bytes()
            self.send_response(200)
            self.send_header("Content-Type","text/css" if path.endswith(".css") else "application/javascript")
            self.send_header("Content-Length",str(len(data)))
            self.send_header("Cache-Control","no-store")
            self.end_headers()
            self.wfile.write(data)
        except Exception:
            self.send_error(403)

    def do_POST(self):
        if self.path != "/desktop":
            return super().do_POST()
        try:
            self.guard()
            require(self.headers.get("Origin")==f"http://127.0.0.1:{self.server.server_port}", "仅限本机窗口")
            length = int(self.headers.get("Content-Length","0"))
            require(0<length<2048,"无效请求")
            return self.reply(self.server.desktop.action(json.loads(self.rfile.read(length))))
        except ValueError as e:
            self.reply(dict(error=str(e)),409)
        except Exception:
            self.reply(dict(error="操作失败，请重新检测。"),409)


if __name__=="__main__":
    support, projects = map(Path,sys.argv[1:3])
    secret = sys.stdin.readline().strip()
    require(len(secret)>=32,"会话无效")
    projects.mkdir(parents=True,exist_ok=True)
    agents = Agents(support,projects)
    agents.secret = secret
    def end(*_):
        agents.cancel()
        os._exit(0)
    def watch():
        sys.stdin.read()
        end()
    threading.Thread(target=watch,daemon=True).start()
    signal.signal(signal.SIGTERM,end)
    agents.restore()
    serve(0,projects,desktop=agents,handler=DesktopHandler)
