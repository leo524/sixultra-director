"""Shared local studio entry point. Only UUID uploads, no browser-supplied disk paths."""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import uuid
from pathlib import Path
from urllib.parse import parse_qs, quote

import inspiration as library
import relay
import rough_studio
import jianying
from director import SKILL, SLOTS, info, probe, project_at, read, require, run, save

SLUG = r"[\w][\w. -]{0,119}"
TOKEN = r"[a-f0-9]{32}"
VIDEO = (".mp4", ".mov", ".webm", ".mkv", ".m4v")
REFERENCE_TYPES = {
    "image": (".jpg", ".jpeg", ".png", ".webp", ".gif"),
    "video": VIDEO,
    "audio": (".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg"),
}
MAX_REFERENCES = 200


def valid(path):
    j = path / "project.json"
    if (
        path.is_symlink()
        or not j.is_file()
        or j.is_symlink()
        or not re.fullmatch(SLUG, path.name)
    ):
        return False
    try:
        p = read(j)
        return (
            p["category"] in SLOTS
            and "revision" in p
            and "cues" in p
            and "versions" in p
        )
    except (ValueError, KeyError, OSError, TypeError):
        return False


def home(server):
    items = list(rough_studio.history(server.projects))
    for d in server.projects.iterdir():
        if not valid(d):
            continue
        j = d / "project.json"
        p = read(j)
        items.append(
            dict(
                title=p["title"],
                category=p["category"],
                stage=p["stage"],
                url="/p/" + quote(d.name) + "/",
                updated=j.stat().st_mtime,
            )
        )
    items.sort(key=lambda x: x["updated"], reverse=True)
    return dict(
        projects=items,
        rough=True,
        confirmCut=True,
        roughChat=True,
        canInstall=bool(jianying.destination()),
        cases=library.catalog(server.library),
        canRelay=bool(server.dest),
    )


def data(handler, length):
    require(0 < length <= 8 * 1024 * 1024, "创意说明或字幕过长")
    return json.loads(handler.rfile.read(length))


def stream_upload(handler, length, path):
    with path.open("xb") as out:
        while length:
            buf = handler.rfile.read(min(1048576, length))
            require(buf, "上传中断")
            out.write(buf)
            length -= len(buf)


def media(handler, length, folder, ext):
    require(ext in VIDEO and 0 < length <= 32 * 1024**3, "请选择 32 GB 以内的有效视频")
    path = folder / ("clip" + ext)
    stream_upload(handler, length, path)
    try:
        with path.open("rb") as f:
            lead = f.read(4096)
        require(
            lead.startswith(b"\x1aE\xdf\xa3")
            or any(
                k in lead[:128] for k in (b"ftyp", b"moov", b"mdat", b"wide", b"free")
            ),
            "请选择 MOV、MP4、M4V、MKV 或 WebM 视频",
        )
        meta = info(path)
        require(meta["duration"] > 0, "空视频")
        return path, meta
    except subprocess.CalledProcessError:
        raise ValueError("无法读取视频，请检查文件和编码")


def stage_reference(handler, length, name, relative=""):
    """Store proposal inputs separately so they can precede or outlive a video swap."""
    name = Path(name).name
    # Relative names are display metadata only. Never read a path supplied by the browser.
    if relative:
        parts = relative.split("/")
        require(
            2 <= len(parts) <= 64 and len(relative) <= 2048
            and parts[-1] == name and not re.search(r"[\\\x00-\x1f]", relative)
            and all(part and not part.startswith(".") for part in parts),
            "文件夹中的素材路径无效",
        )
    ext = Path(name).suffix.lower()
    kind = next((k for k, values in REFERENCE_TYPES.items() if ext in values), None)
    require(kind and 0 < length <= 1024**3, "请选择 1 GB 以内的图片、视频或音频")
    folder = handler.server.staging
    token = uuid.uuid4().hex
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        src = Path(tmp) / ("reference" + ext)
        stream_upload(handler, length, src)
        # Reject playlists and documents before invoking a media decoder.
        with src.open("rb") as f:
            head = f.read(128)
        image = (
            head.startswith(
                (b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n", b"GIF87a", b"GIF89a")
            )
            or head[8:12] == b"WEBP"
        )
        require(
            image
            if kind == "image"
            else not image
            and (
                head.startswith(
                    (b"\x1aE\xdf\xa3", b"RIFF", b"ID3", b"\xff", b"fLaC", b"OggS")
                )
                or head[4:8] in (b"ftyp", b"moov", b"mdat", b"wide", b"free")
            ),
            "文件内容与素材格式不符",
        )
        try:
            streams = probe(src)["streams"]
            require(
                any(
                    s.get("codec_type") == ("audio" if kind == "audio" else "video")
                    and not s.get("disposition", {}).get("attached_pic")
                    for s in streams
                ),
                "无法读取素材，请检查文件类型",
            )
            if kind != "audio":
                # A still may not have a seekable timeline. Decode its first frame directly.
                thumb = Path(tmp) / "thumb.jpg"
                run(
                    [
                        "ffmpeg",
                        "-v",
                        "error",
                        "-i",
                        src,
                        "-frames:v",
                        "1",
                        "-vf",
                        "scale=240:240:force_original_aspect_ratio=decrease",
                        "-q:v",
                        "3",
                        thumb,
                    ]
                )
                require(thumb.is_file(), "无法生成素材预览")
        except subprocess.CalledProcessError:
            raise ValueError("素材无法解码，请检查格式或文件是否损坏")
        item = dict(token=token, name=name, kind=kind, size=length, ext=ext)
        if relative:
            item["relativePath"] = relative
        save(item, Path(tmp) / "asset.json")
        Path(tmp).rename(folder / token)
    return item


def reference(folder, token):
    require(isinstance(token, str) and re.fullmatch(TOKEN, token), "无效素材编号")
    parent = folder / token
    meta = parent / "asset.json"
    require(
        not parent.is_symlink() and not meta.is_symlink() and meta.is_file(),
        "提案素材已过期，请重新上传或移除",
    )
    item = read(meta)
    require(
        item["token"] == token and item["ext"] in REFERENCE_TYPES.get(item["kind"], ()),
        "素材信息异常",
    )
    src = parent / ("reference" + item["ext"])
    require(
        src.is_file() and not src.is_symlink() and src.stat().st_size == item["size"],
        "提案素材不可用，请重新上传或移除",
    )
    return item, src


def reference_tokens(tokens):
    require(
        isinstance(tokens, list)
        and len(tokens) <= MAX_REFERENCES
        and all(isinstance(t, str) and re.fullmatch(TOKEN, t) for t in tokens)
        and len(set(tokens)) == len(tokens),
        f"最多可上传 {MAX_REFERENCES} 份不重复的提案素材",
    )
    return tokens


def proposal_inputs(opts, staging, dest):
    suggestion = opts.get("proposal", {})
    require(isinstance(suggestion, dict), "提案建议格式错误")
    text = suggestion.get("text", "")
    require(isinstance(text, str) and len(text) <= 6000, "提案建议限 6000 字")
    tokens = reference_tokens(suggestion.get("tokens", []))
    assets = []
    for i, token in enumerate(tokens, 1):
        item, src = reference(staging, token)
        rel = f"input/proposal-{i:02d}{item['ext']}"
        # The project and staging area share a volume. A failed init keeps the draft intact.
        os.link(src, dest / rel)
        assets.append(
            dict(name=item["name"], kind=item["kind"], size=item["size"], file=rel)
        )
        if item.get("relativePath"):
            assets[-1]["relativePath"] = item["relativePath"]
    return dict(text=text.strip(), assets=assets) if text.strip() or assets else None


def recipes(opts, folder, proposal=None):
    typ = opts["category"]
    require(typ in SLOTS, "请选择内容类型")
    # Presets ignore any hidden custom fields. Proposal inputs are independent.
    if typ != "自定义":
        return None, []
    text = opts.get("brief", "").strip()
    ids = list(dict.fromkeys(opts.get("ids", [])))
    require(text or proposal, "请填写创意说明或提供提案建议")
    require(len(text) <= 6000 and len(ids) <= 12, "说明限 6000 字，最多引用 12 项")
    return dict(brief=text, ids=ids, references=[]), [
        library.lookup(folder, key) for key in ids
    ]


def start(server, opts):
    token = opts["token"]
    require(re.fullmatch(TOKEN, token), "请重新选择视频")
    folder = server.staging / token
    dest = server.projects / ("film-" + token[:16])
    with library.lock(server.staging):
        if valid(dest):
            return {"url": "/p/" + dest.name + "/"}
        require(
            folder.is_dir() and not folder.is_symlink(), "视频暂存已过期，请重新选择"
        )
        require(not (folder / "pending.json").exists(), "请从视频初剪确认原片")
        require(not (folder / "asset.json").exists(), "请选择主视频")
        work = server.staging / (".busy-" + token)
        require(not work.exists(), "项目正在创建")
        folder.rename(work)
    try:
        video = next(work.glob("clip.*"))
        opts.update(info(video))
        title = opts["title"].strip()[:96]
        require(title, "请填写项目名称")
        with tempfile.TemporaryDirectory(dir=server.staging) as tmp:
            new = Path(tmp) / "new"
            # Snapshot references before starting transcription. No lengthy work under the lock.
            (Path(tmp) / "input").mkdir()
            with library.lock(server.staging):
                proposal = proposal_inputs(opts, server.staging, Path(tmp))
            creative, refs = recipes(opts, server.library, proposal)
            cmd = [
                sys.executable,
                SKILL / "scripts/director.py",
                "init",
                new,
                video,
                "--category",
                opts["category"],
                "--title=" + title,
            ]
            srt = opts.get("srt", "").strip()
            if srt:
                cap = Path(tmp) / "input.srt"
                cap.write_text(srt, encoding="utf8")
                cmd.extend(["--srt", cap])
            else:
                require(opts["audio"], "视频没有声音，请上传 SRT 字幕")
                cmd.extend(["--model", os.getenv("SIXULTRA_MODEL", "small")])
            proc = subprocess.run(cmd, capture_output=True, text=True)
            if proc.returncode:
                err = proc.stderr.strip()[-420:]
                if not srt and any(
                    t in err for t in ("cache", "Hub", "whisper", "offline", "model")
                ):
                    err = "本机识别模型不可用，请补充 SRT，或配置 SIXULTRA_MODEL 后重试"
                raise ValueError(err or "视频处理未完成")
            p = read(new / "project.json")
            if proposal:
                for item in proposal["assets"]:
                    rel = item["file"]
                    (Path(tmp) / rel).rename(new / rel)
                p["proposal"] = proposal
            snapshot = []
            for item in refs:
                key = item["id"]
                creative["references"].append(
                    dict(id=key, name=item["name"], revision=item["revision"])
                )
                brief = {
                    k: item[k]
                    for k in (
                        "id",
                        "revision",
                        "name",
                        "status",
                        "tags",
                        "note",
                        "methods",
                        "category",
                    )
                }
                brief["stills"] = []
                recipe = item.get("recipe") or {}
                if recipe.get("schema") == 2:
                    # Only approved parameters travel. Examples stay with the library's proxy.
                    brief["components"] = recipe["components"]
                else:
                    for n in [0, 3, 6]:
                        rel = f"input/{key}-{n}.jpg"
                        shutil.copyfile(server.library / key / f"{n}.jpg", new / rel)
                        brief["stills"].append(rel)
                    seq = recipe.get("sequence")
                    if seq:
                        brief["rhythm"] = [
                            seq[i] for i in sorted(set(round(j * (len(seq) - 1) / 11) for j in range(12)))
                        ]
                snapshot.append(brief)
            if creative is not None:
                p.update(creative=creative)
            save(snapshot, new / "input/inspiration.json")
            save(p, new / "project.json")
            new.rename(dest)
    except Exception:
        work.rename(folder)
        raise
    shutil.rmtree(work, ignore_errors=True)
    for ref in opts.get("proposal", {}).get("tokens", []):
        shutil.rmtree(server.staging / ref, ignore_errors=True)
    if opts.get("notify") is True:
        with project_at(dest):
            relay.notify(p, relay.destination(server))
    return dict(url="/p/" + dest.name + "/")


def public(server):
    return relay.public(read(), server.dest)


def post(h, route, length, query):
    server = h.server
    lib = server.library
    if route == "/stage-reference":
        q = parse_qs(query)
        return stage_reference(h, length, q["file"][0], q.get("relative", [""])[0])
    if route in ("/stage-video", "/collect", "/rough-upload"):
        q = parse_qs(query)
        ext = Path(q["file"][0]).suffix.lower()
        with tempfile.TemporaryDirectory(dir=server.staging) as tmp:
            path, meta = media(h, length, Path(tmp), ext)
            if route == "/rough-upload":
                return rough_studio.prepare(server, path, q["file"][0], meta)
            if route == "/collect":
                cat = q.get("category", [""])[0]
                require(not cat or cat in SLOTS, "未知类型")
                return library.collect(
                    lib, path, q.get("name", [""])[0], q.get("note", [""])[0], cat
                )
            token = uuid.uuid4().hex
            Path(tmp).rename(server.staging / token)
            return dict(token=token, **meta)
    body = data(h, length)
    if route == "/staged-references":
        items = []
        for token in reference_tokens(body["tokens"]):
            try:
                items.append(reference(server.staging, token)[0])
            except (OSError, ValueError):
                items.append(None)
        return items
    if route == "/rough-confirm":
        return rough_studio.confirm(server, body)
    if route == "/rough-jianying":
        return jianying.action(server, body)
    if route in ("/staged", "/forget"):
        token = body["token"]
        require(re.fullmatch(TOKEN, token), "无效草稿")
        d = server.staging / token
        with library.lock(server.staging):
            if route == "/forget":
                if d.is_dir() and not d.is_symlink():
                    shutil.rmtree(d)
                return dict(ok=True)
            require(d.is_dir() and not d.is_symlink(), "请重新上传视频")
            return dict(token=token, **info(next(d.glob("clip.*"))))
    if route == "/create":
        return start(server, body)
    if route == "/cover":
        import cover

        return cover.request(body, relay.destination(server))
    if route == "/template-draft":
        return library.template_draft(lib, body)
    if route == "/template":
        return library.collect(lib, None, binding=(body["revision"], body["version"]), approval=body)
    if route == "/preview":
        import preview

        return preview.request(
            body, relay.destination(server) if not body.get("layout") else None
        )
    if route == "/study":
        item = library.lookup(lib, body["id"])
        require(item["revision"] == body.get("revision"), "案例已变化，请重新打开")
        require((item.get("recipe") or {}).get("schema") != 2, "成片模板已审核")
        msg = (
            f"请用 $sixultra-director 精读本机灵感库 {json.dumps(str(lib), ensure_ascii=False)} 中的案例 "
            f"{item['id']}，先核对 revision 为 {item['revision']}，查看关键帧和视频，试听音轨，"
            "只用 inspiration.py refine 更新本条名称和六项方法，不改视频项目。"
        )
        return relay.explicit(
            relay.destination(server),
            msg,
            lib / item["id"],
            "study-" + str(item["revision"]),
        )
    raise ValueError("未知操作")
