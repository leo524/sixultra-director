"""Loopback only, with explicit project asset paths, revision checks and byte ranges."""

import fcntl
import mimetypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, unquote, urlsplit

import relay
import cover
import studio
import rough_studio
import inspiration
import subprocess
import time
import shutil
from director import project_at, root
from director import (
    SKILL,
    Path,
    edit,
    event,
    file,
    json,
    os,
    probe,
    re,
    read,
    require,
    scene,
    uuid,
)

UI = SKILL / "assets" / "review-ui"
# In-place upgrades can retain the older UI for listeners draining ongoing jobs.
if not (UI / "handoff.js").is_file():
    UI = SKILL / "assets" / "handoff-ui"


class StudioServer(ThreadingHTTPServer):
    # Browsers request the entire storyboard strip and player ranges at the same time.
    request_queue_size = 128


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def guard(self):
        address = "127.0.0.1:" + str(self.server.server_port)
        require(self.headers.get("Host") == address, "仅支持本机")
        require(
            self.headers.get("Origin", "http://" + address) == "http://" + address,
            "请从工作台操作",
        )

    def reply(self, obj, status=200):
        b = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def route(self):
        self.guard()
        url = urlsplit(self.path)
        route = unquote(url.path)
        folder = self.server.default
        match = re.fullmatch(r"/p/(" + studio.SLUG + r")(/.*)", route)
        if match:
            folder = self.server.projects / match[1]
            require(studio.valid(folder), "项目不存在")
            route = match[2]
        return folder, route, url.query

    def do_GET(self):
        try:
            folder, route, query = self.route()
            if route == "/aperture.js":
                script = (
                    (SKILL / "scripts/window.cjs")
                    .read_bytes()
                    .split(b"module.exports=")[0]
                )
                self.send_response(200)
                self.send_header("Content-Type", "text/javascript; charset=utf-8")
                self.send_header("Content-Length", str(len(script)))
                self.end_headers()
                self.wfile.write(script)
                return
            if route == "/studio":
                return self.reply(studio.home(self.server))
            if route == "/case":
                return self.reply(
                    inspiration.lookup(self.server.library, parse_qs(query)["id"][0])
                )
            item = re.fullmatch(
                r"/library/(" + inspiration.ID + r")/([0-7]\.jpg|preview\.mp4)", route
            )
            staged = re.fullmatch(r"/staged/(" + studio.TOKEN + r")(?:/(" + studio.TOKEN + r"))?", route)
            reference = re.fullmatch(r"/staged-reference/(" + studio.TOKEN + r")(/thumb|/voice)?", route)
            cut = re.fullmatch(
                r"/rough/(" + rough_studio.ID + r")/(status|draft\.zip|visual|media|samples|rough\.mp4|rough\.srt|original\.wav|listen\.wav|preview\.srt)", route
            )
            download = None
            fallback = "draft.zip"
            if cut:
                job = self.server.projects / ("rough-" + cut[1])
                pending = self.server.staging / cut[1]
                if (
                    not job.exists()
                    and cut[2] == "status"
                    and (pending / "pending.json").is_file()
                ):
                    require(not pending.is_symlink(), "无效原片")
                    return self.reply(read(pending / "pending.json"))
                if cut[2] in ("visual", "media", "samples"):
                    import rough_view

                    state = rough_studio.status(job, details=False)
                    path = rough_view.source(job, state)
                    if cut[2] == "visual":
                        return self.reply(rough_view.snapshot(job, state))
                    if cut[2] == "samples":
                        path = rough_view.samples(job, state, self.headers.get("Range"))
                elif cut[2] in ("original.wav", "listen.wav", "preview.srt", "rough.mp4", "rough.srt"):
                    state = rough_studio.status(job, details=False)
                    fallback = cut[2]
                    if cut[2].startswith("rough."):
                        require(state["stage"] == "ready", "粗剪尚未完成")
                        path = job / ("粗剪字幕.srt" if cut[2] == "rough.srt" else "rough.mp4")
                        if cut[2] == "rough.mp4":
                            receipt = job / ".compatible.json"
                            require(not receipt.is_symlink() and not path.is_symlink() and
                                    read(receipt) == dict(preview=state.get("preview"), size=path.stat().st_size,
                                                          modified=path.stat().st_mtime_ns), "请先生成兼容视频")
                        download = quote("粗剪-" + cut[1][:8] + path.suffix)
                    else:
                        require(state["stage"] == "checking" and state.get("manualReview")
                                and query == "v=" + state["manualReview"]
                                and not (job / "analysis").is_symlink(), "试听已过期")
                        path = job / "analysis" / cut[2]
                        if cut[2] == "preview.srt":
                            download = "preview.srt"
                    require(path.is_file() and not path.is_symlink(), "文件无效")
                elif cut[2] == "status":
                    state = rough_studio.status(job)
                    if state["stage"] == "ready":
                        state["packageUrl"] = studio.cut_project(self.server, state)
                    return self.reply(state)
                else:
                    state = rough_studio.status(job)
                    path = job / "draft.zip"
                    require(
                        state["stage"] == "ready" and not path.is_symlink(), "草稿尚未就绪"
                    )
                    download = quote(state["filename"], safe="")
            elif item:
                path = (self.server.library / item[1] / item[2]).resolve()
                require(path.is_relative_to(self.server.library), "无效路径")
            elif reference:
                item, path = studio.reference(self.server.staging, reference[1])
                if reference[2] == "/voice":
                    require(item.get("narration"), "无效录音")
                    path = path.with_name("voice.m4a")
                elif reference[2]:
                    path = path.with_name("thumb.jpg")
                    require(not path.is_symlink(), "无效预览")
            elif staged:
                base = self.server.staging / staged[1]
                if staged[2]:
                    require(not base.is_symlink(), "无效原片")
                    base = base / staged[2]
                path = studio.video_sequence.clip(base).resolve()
                require(path.is_relative_to(self.server.staging), "无效视频")
            elif route in ("/new", "/library") or route == "/" and folder is None:
                path = UI / "studio.html"
            elif route in (
                "/",
                "/style.css",
                "/handoff.js",
                "/resources.js",
                "/resources.css",
                "/app.js",
                "/studio.js",
                "/strategy.js",
                "/strategy.css",
                "/pack-graphic.webp",
                "/pack-miniature.webp",
                "/rough-view.js",
                "/rough-view.css",
                "/studio.css",
                "/wordmark.svg",
                "/symbol.svg",
                "/tools.js",
            ):
                path = UI / (route[1:] or "index.html")
            else:
                require(folder, "请先选择项目")
                with project_at(folder):
                    if route == "/project":
                        return self.reply(studio.public(self.server))
                    if route == "/cover-status":
                        return self.reply(cover.history(parse_qs(query)["version"][0]))
                    if route == "/sample":
                        import preview

                        return self.reply(preview.ready(parse_qs(query)["key"][0]))
                    output = re.fullmatch(r"/covers/([a-f0-9]{32})/(cover\.(?:png|jpg|webp)|background\.png)", route)
                    cover_asset = re.fullmatch(r"/covers/([a-f0-9]{32})/[a-f0-9]{32}(?:-thumb)?\.(?:png|jpeg|jpg|gif|webp)", route)
                    if cover_asset:
                        brief = cover.job(cover_asset[1])["brief"]
                        require(any(route[1:] in (a["file"], a["thumb"])
                                    for g in cover.GROUPS for a in brief.get(g, [])), "封面素材不可用")
                    require(
                        output or cover_asset or
                        re.fullmatch(
                            r"/(?:input/source\.m4a|(?:input|ideas|boards|reviews|delivery|uploads)/[^/]+\.(?:jpg|jpeg|webp|png|mp4|mov|m4v|mkv|webm|srt)|(?:input/proposal-\d{2,3}|uploads/[a-f0-9]{32})\.(?:gif|mp3|wav|m4a|aac|flac|ogg)|cache/trial-[a-f0-9]{20}\.mp4)",
                            route,
                            re.I,
                        ),
                        "文件不可用",
                    )
                    path = file(route[1:])
                    if output:
                        job = cover.job(output[1])
                        still = output[2] == "background.png" and job["stage"] == "designing"
                        require(still or (job["stage"] == "ready" and job["output"] == output[2]), "封面尚未发布")
                        if not still and query == "download=1":
                            fallback = output[2]
                            ratio = job["brief"]["ratio"].replace(":", "x")
                            download = quote("封面-" + ratio + "-" + job["id"][:8] + path.suffix)
                    elif query == "download=1" and (
                        route == "/input/captions.srt" or
                        (route.startswith("/reviews/") and path.suffix == ".mp4")
                    ):
                        project = read()
                        edition = next((v for v in project["versions"] if v["file"] == route[1:]), None)
                        require(edition or route == "/input/captions.srt", "审阅版不存在")
                        title = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", project["title"])[:60].strip()
                        suffix = "-" + path.stem if edition else ""
                        fallback = "film.mp4" if edition else "captions.srt"
                        download = quote((title or "成片") + suffix + path.suffix, safe="")
            with path.open("rb") as f:
                size = os.fstat(f.fileno()).st_size
                end = size - 1
                start = 0
                part = self.headers.get("Range")
                if part:
                    m = re.fullmatch(r"bytes=(\d*)-(\d*)", part)
                    if not m or not any(m.groups()):
                        return self.send_error(416)
                    if m[1]:
                        start = int(m[1])
                        end = min(end, int(m[2])) if m[2] else end
                    else:
                        start = max(0, size - int(m[2]))
                    if start > end:
                        return self.send_error(416)
                self.send_response(206 if part else 200)
                if part:
                    self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
                if download:
                    self.send_header(
                        "Content-Disposition",
                        "attachment; filename=" + fallback + "; filename*=UTF-8''" + download,
                    )
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Cross-Origin-Resource-Policy", "same-origin")
                self.send_header("Cache-Control", "no-cache")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header(
                    "Content-Security-Policy",
                    "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
                )
                self.send_header(
                    "Content-Type",
                    mimetypes.guess_type(path.name)[0] or "application/octet-stream",
                )
                self.send_header("Content-Length", str(end - start + 1))
                self.end_headers()
                f.seek(start)
                remaining = end - start + 1
                while remaining:
                    data = f.read(min(remaining, 262144))
                    if not data:
                        break
                    self.wfile.write(data)
                    remaining -= len(data)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            self.send_error(404)

    def do_POST(self):
        try:
            folder, route, query = self.route()
            length = int(self.headers["Content-Length"])
            if route in (
                "/create",
                "/stage-video",
                "/stage-audio",
                "/stage-reference",
                "/staged-references",
                "/rough-upload",
                "/rough-sequence",
                "/rough-confirm",
                "/rough-package",
                "/rough-compatible",
                "/rough-approve",
                "/rough-jianying",
                "/collect",
                "/template-draft",
                "/template",
                "/cover",
                "/preview",
                "/forget",
                "/staged",
                "/study",
            ):
                require(
                    self.headers.get("Origin")
                    == f"http://127.0.0.1:{self.server.server_port}",
                    "请从工作台操作",
                )
                require(
                    folder or route not in ("/preview", "/template", "/template-draft", "/cover"), "请先打开项目"
                )
                with project_at(folder):
                    return self.reply(studio.post(self, route, length, query))
            require(folder, "请先打开项目")
            with project_at(folder):
                self.mutate(route, query, length)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except subprocess.CalledProcessError:
            self.reply(
                {"error": "媒体处理失败，请检查文件或转为 H.264 MP4 后重试"}, 409
            )
        except Exception as e:
            self.reply({"error": str(e) or "请求异常"}, 409)

    def mutate(self, route, query, length):
        require(length >= 0, "请求长度异常")
        rev = int(self.headers["X-Revision"])
        if route == "/action":
            require(0 < length <= 65536, "请求过长")
            action = json.loads(self.rfile.read(length))
            retry = action["op"] == "retryRelay"
            dispatch = retry or action["op"] in relay.ACTIONS
            if dispatch:
                require(action.get("notify") is True, "请刷新工作台后点击发送按钮")
            if dispatch or action["op"] in ("rollback", "undoRollback"):
                require(
                    self.headers.get("Origin")
                    == f"http://127.0.0.1:{self.server.server_port}",
                    "请从工作台确认",
                )
            if retry:
                p = read()
                require(rev == p["revision"] and relay.task(p) == action.get("task")
                        and type(action.get("attempt")) is int, "当前任务已更新")
            elif action["op"] in ("rollback", "undoRollback"):
                # Serialize with retryRelay, which can change the receipt without
                # changing the project revision.
                with (root() / ".request.lock").open("a") as guard:
                    fcntl.flock(guard, fcntl.LOCK_EX)
                    with edit(rev) as p:
                        event(p, action)
            elif action["op"] in ("note", "attach"):
                p = studio.feedback(rev, action, self.server.staging)
            else:
                with edit(rev) as p:
                    event(p, action)
            if dispatch:
                relay.notify(p, relay.destination(self.server), action["attempt"] if retry else 0)
                # Return the submitted revision. The page follows newer work via polling.
        elif route == "/upload":
            q = parse_qs(query)
            sid = q["sid"][0]
            name = Path(q["name"][0]).name
            ext = Path(name).suffix.lower()
            require(
                0 < length <= 1024**3
                and ext in (".jpeg", ".jpg", ".png", ".webp", ".mov", ".webm", ".mp4"),
                "请选择 1 GB 以内的图片或视频",
            )
            dest = root() / "uploads" / (uuid.uuid4().hex + ext)
            try:
                with dest.open("xb") as out:
                    while length:
                        buf = self.rfile.read(min(length, 262144))
                        require(buf, "上传中断")
                        out.write(buf)
                        length -= len(buf)
                require(
                    any(x["codec_type"] == "video" for x in probe(dest)["streams"]),
                    "无法读取画面",
                )
                with edit(rev) as p:
                    s = scene(p, sid)
                    require(
                        p["stage"] == "board"
                        and not p.get("boardSubmission")
                        and not s["locked"],
                        "请先重新编辑分镜并解锁后补充素材",
                    )
                    s["assets"].append(
                        {"name": name, "file": str(dest.relative_to(root()))}
                    )
            except Exception:
                dest.unlink(missing_ok=True)
                raise
        elif route == "/detach":
            require(length <= 1024, "请求异常")
            q = json.loads(self.rfile.read(length))
            with edit(rev) as p:
                s = scene(p, q["sid"])
                require(
                    p["stage"] == "board"
                    and not p.get("boardSubmission")
                    and not s["locked"],
                    "请先重新编辑分镜并解锁",
                )
                s["assets"] = [v for v in s["assets"] if v["file"] != q["file"]]
        else:
            raise ValueError("未知地址")
        self.reply(relay.public(p, self.server.dest))


def serve(port, projects=None, *, desktop=None, handler=Handler):
    default = None
    if projects is None:
        read()
        default = Path.cwd()
        projects = default.parent
    with StudioServer(("127.0.0.1", port), handler) as server:
        server.default = default
        server.projects = projects
        server.staging = projects / ".sixultra-uploads"
        server.library = (
            Path(os.environ.get("SIXULTRA_LIBRARY", projects / ".inspiration"))
            .expanduser()
            .resolve()
        )
        for path in (server.staging, server.library):
            path.mkdir(parents=True, exist_ok=True, mode=0o700)
        for tmp in server.staging.iterdir():
            if (
                re.fullmatch(studio.TOKEN, tmp.name)
                and not tmp.is_symlink()
                and time.time() - tmp.stat().st_mtime > 7 * 86400
            ):
                shutil.rmtree(tmp, ignore_errors=True)
        if desktop is not None:
            server.dest = server.desktop = desktop
            relay.status.desktop_lookup = desktop.lookup
        else:
            from inbox import Inbox
            server.dest = (None if os.getenv("SIXULTRA_RELAY") == "local" else relay.target()) or Inbox()
        print(f"http://127.0.0.1:{server.server_port}/", flush=True)
        server.serve_forever()
