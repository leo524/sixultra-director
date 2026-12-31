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
import narration
import miniature
import strategy
import relay
import rough_studio
import video_sequence
import jianying
from director import (SKILL, SLOTS, edit, event, file, info, probe, project_at, read,
                      require, root, run, save, scene)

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
            and isinstance(p.get("title"), str) and "stage" in p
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
                category=p.get("strategy") or p["category"],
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
        packaging=miniature.STYLES,
        strategies=strategy.CATEGORIES,
        roughChat=True,
        canInstall=bool(jianying.destination()),
        cases=library.catalog(server.library),
        canRelay=bool(server.dest), localRelay=bool(getattr(server.dest, "local", False)),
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


def stage_reference(handler, length, name, relative="", *, voice=False, cover_image=False):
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
    heic = cover_image and ext in (".heic", ".heif")
    if heic:
        require(shutil.which("sips"), "本机无法读取 HEIC，请转为 JPG 或 PNG 后上传")
        ext = ".png"
    kind = next((k for k, values in REFERENCE_TYPES.items() if ext in values), None)
    require(not cover_image or kind == "image", "封面仅支持图片")
    require(not voice or kind == "audio", "请选择 MP3、WAV、M4A、AAC、FLAC 或 OGG")
    require(kind and 0 < length <= 1024**3, "请选择 1 GB 以内的图片、视频或音频")
    folder = handler.server.staging
    token = uuid.uuid4().hex
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        src = Path(tmp) / ("reference" + ext)
        if heic:
            original = Path(tmp) / "original.heic"
            stream_upload(handler, length, original)
            with original.open("rb") as fp:
                require(fp.read(12)[4:] in (b"ftypheic", b"ftypheix", b"ftypmif1", b"ftyphevc"),
                        "请检查 HEIC 图片格式")
            try:
                run(["sips", "-s", "format", "png", original, "--out", src])
            except subprocess.CalledProcessError:
                raise ValueError("HEIC 解码失败，请转为 JPG 或 PNG 后上传")
            length = src.stat().st_size
            original.unlink()
        else:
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
            if voice:
                duration = narration.prepare(src, streams)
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
        if voice:
            item.update(duration=duration, narration=True)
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
        "素材已过期，请重新上传或移除",
    )
    item = read(meta)
    require(
        item["token"] == token and item["ext"] in REFERENCE_TYPES.get(item["kind"], ()),
        "素材信息异常",
    )
    src = parent / ("reference" + item["ext"])
    require(
        src.is_file() and not src.is_symlink() and src.stat().st_size == item["size"],
        "素材不可用，请重新上传或移除",
    )
    if item.get("narration"):
        voice = parent / "voice.m4a"
        require(voice.is_file() and not voice.is_symlink(), "录音已失效，请重新上传")
    return item, src


def reference_tokens(tokens):
    require(
        isinstance(tokens, list)
        and len(tokens) <= MAX_REFERENCES
        and all(isinstance(t, str) and re.fullmatch(TOKEN, t) for t in tokens)
        and len(set(tokens)) == len(tokens),
        f"最多可上传 {MAX_REFERENCES} 份不重复的素材",
    )
    return tokens


def snapshot(item, rel):
    return dict(file=rel, **{k: item[k] for k in ("name", "kind", "size", "relativePath") if k in item})


def bind_mentions(target, request, text, pool):
    """Resolve only known tokens or this project's asset keys, never user paths."""
    refs = request.get("mentions", {})
    require(isinstance(refs, dict) and len(refs) <= MAX_REFERENCES, "素材引用格式错误或超过上限")
    bound = {}
    for label, value in refs.items():
        group = isinstance(value, list)
        keys = value if group else [value]
        require(0 < len(keys) <= MAX_REFERENCES and label in text
                and label.startswith("@【") and label.endswith("】")
                and all(isinstance(k, str) and k in pool for k in keys),
                "引用的素材已变更，请重新 @ 选择")
        bound.update((k, pool[k]) for k in keys)
        paths = [pool[k]["file"] for k in keys]
        target.setdefault("mentions", {})[label] = paths if group else paths[0]
    return bound


def feedback(rev, action, staging):
    """Commit the whole upload batch and its note in a single project revision."""
    tokens = reference_tokens(action.get("tokens", []))
    linked = []
    try:
        with edit(rev) as p:
            direct = action["op"] == "attach"
            if direct:
                shot = scene(p, action["sid"])
                require(tokens and p["stage"] == "board" and not p.get("boardSubmission")
                        and not shot["locked"], "请先重新编辑分镜并解锁后补充素材")
            else:
                require(action["op"] == "note", "无效意见")
            pool = {a["file"]: a for group in [(p.get("proposal") or {}), *p.get("scenes", []), *p["notes"]]
                    for a in group.get("assets", [])}
            assets = []
            if tokens:
                dest = root() / "uploads"
                require(dest.is_dir() and not dest.is_symlink(), "项目上传目录不可用")
                with library.lock(staging):
                    for token in tokens:
                        item, src = reference(staging, token)
                        require(not direct or item["kind"] != "audio", "分镜画面请选择图片或视频")
                        path = dest / (uuid.uuid4().hex + item["ext"])
                        os.link(src, path)
                        linked.append(path)
                        pool[token] = snapshot(item, "uploads/" + path.name)
                        assets.append(pool[token])
            if direct:
                shot["assets"].extend(assets)
            else:
                extra = {}
                bound = bind_mentions(extra, action, action["text"], pool)
                # Keep referenced assets accessible even after the original note is withdrawn.
                for key in bound:
                    if key not in tokens:
                        file(pool[key]["file"])
                        assets.append(pool[key])
                event(p, action)
                if assets:
                    p["notes"][-1].update(assets=assets, **extra)
    except Exception:
        for path in linked:
            path.unlink(missing_ok=True)
        raise
    return p


def proposal_inputs(opts, staging, dest, project_videos=()):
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
        assets.append(snapshot(item, rel))
    # Project clips have already passed the ordered-video checks in start().
    # Resolve labels against that exact sequence, never client filenames or indices.
    pool = dict(zip(tokens, assets))
    for index, (key, source) in enumerate(project_videos, 1):
        require(key not in pool, "项目视频与提案附件不能重复提交")
        direct = len(project_videos) == 1 and not opts.get("voiceToken")
        rel = "input/source" + source.suffix if direct else f"input/project-{index:03d}{source.suffix}"
        pool[key] = dict(file=rel, kind="video", sourceIndex=index)
    proposal = dict(text=text.strip(), assets=assets)
    brief = opts.get("brief", "") if opts.get("category") in ("智能导演", "自定义") else ""
    used = bind_mentions(proposal, suggestion, text + "\n" + brief, pool)
    for key, source in project_videos:
        if key not in used:
            continue
        item = pool[key]
        metadata = source.parent / "video.json"
        name = read(metadata).get("filename") if metadata.is_file() else None
        item.update(name=name or f"视频 {item['sourceIndex']}", size=source.stat().st_size)
        # Keep only referenced originals after concatenation or dubbing.
        if not item["file"].startswith("input/source."):
            os.link(source, dest / item["file"])
        assets.append(item)
    return proposal if text.strip() or assets else None


def recipes(opts, folder, proposal=None):
    typ = opts["category"]
    require(typ in SLOTS, "请选择内容类型")
    # Presets ignore any hidden custom fields. Proposal inputs are independent.
    if typ not in ("智能导演", "自定义"):
        return None, []
    text = opts.get("brief", "").strip()
    ids = list(dict.fromkeys(opts.get("ids", [])))
    if typ == "智能导演" and not (text or ids):
        return None, []
    require(text or proposal or (typ == "智能导演" and ids), "请填写创意说明或提供提案建议")
    require(len(text) <= 6000 and len(ids) <= 12, "说明限 6000 字，最多引用 12 项")
    return dict(brief=text, ids=ids, references=[]), [
        library.lookup(folder, key) for key in ids
    ]


def cut_destination(server, key):
    # Same path on both clients, including after a restart or a lost HTTP response.
    slug = uuid.uuid5(uuid.NAMESPACE_URL, "sixultra:rough:" + key).hex[:16]
    return server.projects / ("film-" + slug)


def cut_project(server, state):
    dest = cut_destination(server, state["id"])
    if valid(dest) and read(dest / "project.json").get("roughOrigin") == {
        "id": state["id"], "preview": state.get("preview")
    }:
        return "/p/" + dest.name + "/"


def verified_cut(folder, state):
    import rough
    import rough_chat
    source = video_sequence.clip(folder)
    analysis = folder / "analysis"
    require(not analysis.is_symlink() and all(
        (analysis / name).is_file() and not (analysis / name).is_symlink()
        for name in ("plan.json", "timeline.json")), "缺少粗剪时间轴，请检查项目文件")
    timeline = read(analysis / "timeline.json")
    require(rough.identify(source) == timeline["source"] == state.get("source", timeline["source"]),
            "粗剪原片已变化，无法沿用原剪点")
    plan = rough.timeline(read(analysis / "plan.json"))
    # Older local drafts rounded subtitle times to milliseconds.
    require(all(timeline[k] == plan[k] for k in ("fps", "frames", "durationUs", "clips", "removedFrames", "source"))
            and timeline["durationUs"] == round(state["duration"] * 1e6)
            and len(timeline["cues"]) == state["captions"] > 0, "粗剪画面与字幕时间轴不一致")
    if state.get("preview"):
        require(timeline == plan and state["preview"] == rough_chat.fingerprint(analysis),
                "粗剪时间轴已修改，请先重新复核")
    return source, timeline


def compatible_cut(server, body):
    """Render only on demand, without starting packaging or changing the project."""
    import rough
    key = body.get("id")
    require(isinstance(key, str) and re.fullmatch(TOKEN, key), "粗剪编号无效")
    folder = server.projects / ("rough-" + key)
    require(folder.is_dir() and not folder.is_symlink(), "粗剪目录无效")
    with library.lock(folder):
        state = rough_studio.status(folder, details=False)
        require(state["stage"] == "ready" and state.get("preview") == body.get("preview"),
                "粗剪未完成或已换版")
        source, timeline = verified_cut(folder, state)
        video = folder / "rough.mp4"
        require(not video.is_symlink(), "无效输出路径")
        receipt = folder / ".compatible.json"
        def signature():
            st = video.stat()
            return dict(preview=state.get("preview"), size=st.st_size, modified=st.st_mtime_ns)
        if not (video.is_file() and receipt.is_file() and not receipt.is_symlink()
                and read(receipt) == signature()):
            with tempfile.TemporaryDirectory(dir=folder) as tmp:
                rough.render(source, Path(tmp), timeline)
                require(verified_cut(folder, state)[1] == timeline, "生成期间剪辑发生变化")
                (Path(tmp) / "rough.mp4").replace(video)
                save(signature(), receipt)
        return dict(ready=True)


def package_cut(server, body):
    """Only a deliberate click on a finished cut can start creative proposals."""
    import rough

    key = body.get("id")
    desktop = getattr(server, "desktop", None)
    selected = desktop.chosen if desktop is not None else None
    require(isinstance(key, str) and re.fullmatch(TOKEN, key), "粗剪编号无效")
    folder = server.projects / ("rough-" + key)
    require(folder.is_dir() and not folder.is_symlink(), "粗剪项目不存在")
    with library.lock(folder):
        state = rough_studio.status(folder, details=False)
        require(state["stage"] == "ready" and state.get("preview") == body.get("preview"),
                "粗剪尚未完成或版本已变化，请刷新后重试")
        existing = cut_project(server, state)
        if existing:
            return dict(url=existing)
        dest = cut_destination(server, key)
        require(not dest.exists() and not dest.is_symlink(), "关联项目不匹配，已保留原项目")
        packaging = miniature.choice(body)
        direction = strategy.choice(body)
        source, timeline = verified_cut(folder, state)
        title = re.sub(r"[ ·_-]*(?:初剪|粗剪)$", "", state["title"]).strip() or "口播"
        category = timeline.get("category")
        if category not in SLOTS or category == "自定义":
            category = "口播"
        # Build from the actual edit, never from the uncut upload or an external draft.
        token = uuid.uuid4().hex
        staged = server.staging / token
        with tempfile.TemporaryDirectory(dir=server.staging) as tmp:
            work = Path(tmp)
            rough.srt(work / "cut.srt", timeline["cues"])
            srt = (work / "cut.srt").read_text(encoding="utf8")
            rough.render(source, work, timeline)
            require(rough.identify(source) == timeline["source"], "生成期间原片已变化，请检查原片")
            staged.mkdir()
            try:
                (work / "rough.mp4").rename(staged / "clip.mp4")
                result = start(server, dict(token=token, title=title + " · 特效包装",
                                            category=category, strategy=direction, srt=srt, packaging=packaging),
                               rough_origin=dict(id=key, preview=state.get("preview")))
            finally:
                shutil.rmtree(staged, ignore_errors=True)
        # Do not send a long render to a different account selected in the meantime.
        with project_at(dest):
            if desktop is not None:
                with desktop.lock:
                    relay.notify(read(), desktop if selected is desktop.chosen else None)
            else:
                relay.notify(read(), relay.destination(server))
        return result


def start(server, opts, *, rough_origin=None):
    direction = strategy.choice(opts)
    if direction:
        opts = dict(opts, category=strategy.CATEGORIES[direction])
    packaging = miniature.choice(opts)
    token = opts["token"]
    voice = opts.get("voiceToken")
    require(isinstance(token, str) and re.fullmatch(TOKEN, token), "请重新选择视频或音频")
    solo = token == voice
    if solo:
        require(opts.get("tokens", []) == [], "请核对音频与视频列表")
        tokens = []
    else:
        tokens = video_sequence.order(opts.get("tokens", [token]))
        require(tokens[0] == token and voice not in tokens, "视频顺序已变化，请重新确认")
    if voice is not None:
        require(isinstance(voice, str) and re.fullmatch(TOKEN, voice), "请重新选择录音")
        require(voice not in opts.get("proposal", {}).get("tokens", []), "请将配音和提案素材分开上传")
    folder = server.staging / token
    dest = (cut_destination(server, rough_origin["id"]) if rough_origin
            else server.projects / ("film-" + token[:16]))
    with library.lock(server.staging):
        if valid(dest):
            return {"url": "/p/" + dest.name + "/"}
        require(
            folder.is_dir() and not folder.is_symlink(), "视频暂存已过期，请重新选择"
        )
        require(not (folder / "pending.json").exists(), "请从视频粗剪确认原片")
        if voice:
            track, original = reference(server.staging, voice)
            require(track.get("narration") and track["kind"] == "audio", "请选择已上传的主音频")
        require(solo or not (folder / "asset.json").exists(), "请选择主视频")
        work = server.staging / (".busy-" + token)
        require(not work.exists(), "项目正在创建")
        folder.rename(work)
    try:
        video = None if solo else video_sequence.clip(work)
        title = opts["title"].strip()[:96]
        require(title, "请填写项目名称")
        with tempfile.TemporaryDirectory(dir=server.staging) as tmp:
            new = Path(tmp) / "new"
            # Snapshot references before starting transcription. No lengthy work under the lock.
            (Path(tmp) / "input").mkdir()
            with library.lock(server.staging):
                if voice:
                    parent = work if solo else original.parent
                    recording = Path(tmp) / "voice.m4a"
                    raw = Path(tmp) / original.name
                    os.link(parent / "voice.m4a", recording)
                    os.link(parent / original.name, raw)
                parts = [video] if video else []
                originals = list(parts)
                for i, key in enumerate(tokens[1:], 1):
                    src = video_sequence.staged(server.staging / key)
                    originals.append(src)
                    link = Path(tmp) / f"source{i}{src.suffix}"
                    os.link(src, link)
                    parts.append(link)
                proposal = proposal_inputs(opts, server.staging, Path(tmp), list(zip(tokens, originals)))
            if len(parts) > 1:
                video = video_sequence.join(parts, Path(tmp))
            if solo:
                video = recording
                opts.update(narration.audio_info(video, opts.get("ratio", "9:16")))
            else:
                if voice:
                    keep = opts.get("keepOriginal") is True and info(video)["audio"]
                    video = narration.dub(video, recording, keep, Path(tmp))
                opts.update(info(video))
            creative, refs = recipes(opts, server.library, proposal)
            cmd = [
                sys.executable,
                "-B",
                SKILL / "scripts/director.py",
                "init",
                new,
                video,
                "--category",
                opts["category"],
                "--packaging", packaging,
                "--title=" + title,
            ]
            if solo:
                cmd.extend(["--audio-ratio", opts.get("ratio", "9:16")])
            elif voice:
                cmd.extend(["--speech", recording])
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
            if direction:
                p["strategy"] = direction
            if p["category"] != "自定义":
                from style_history import frequent
                styles = frequent(server.projects, p["category"])
                if styles:
                    p["recentStyles"] = styles
            if rough_origin:
                p["roughOrigin"] = rough_origin
            if voice:
                rel = "input/recording" + track["ext"]
                raw.rename(new / rel)
                p["narration"] = dict(**snapshot(track, rel), duration=track["duration"],
                                      keepOriginal=not solo and keep)
            if proposal:
                for item in proposal["assets"]:
                    rel = item["file"]
                    if rel != p["video"]:
                        (Path(tmp) / rel).rename(new / rel)
                p["proposal"] = proposal
            recipes_snapshot = []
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
                recipes_snapshot.append(brief)
            if creative is not None:
                p.update(creative=creative)
            save(recipes_snapshot, new / "input/inspiration.json")
            save(p, new / "project.json")
            new.rename(dest)
    except Exception:
        work.rename(folder)
        raise
    shutil.rmtree(work, ignore_errors=True)
    for ref in tokens[1:] + ([voice] if voice and not solo else []) + opts.get("proposal", {}).get("tokens", []):
        shutil.rmtree(server.staging / ref, ignore_errors=True)
    if opts.get("notify") is True:
        with project_at(dest):
            relay.notify(p, relay.destination(server))
    return dict(url="/p/" + dest.name + "/")


def public(server):
    state = relay.public(read(), server.dest)
    import work_progress
    if state["stage"] == "production":
        state["productionProgress"] = (server.dest.production_progress(state)
            if hasattr(server.dest,"production_progress") else work_progress.progress(state,relay.receipt_for(state)))
    elif state["relayTask"] and state["relayStatus"] in ("sending","waiting","queued"):
        state["taskProgress"] = work_progress.task(state, relay.receipt_for(state))
    return state


def post(h, route, length, query):
    server = h.server
    lib = server.library
    if route in ("/stage-reference", "/stage-audio"):
        q = parse_qs(query)
        return stage_reference(h, length, q["file"][0], q.get("relative", [""])[0],
                               voice=route == "/stage-audio",
                               cover_image=route == "/stage-reference" and q.get("cover") == ["1"])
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
            save(dict(filename=Path(q["file"][0]).name, **meta), Path(tmp) / "video.json")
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
    if route == "/rough-sequence":
        return video_sequence.pending(server, body, rough_studio.safe_title)
    if route == "/rough-confirm":
        return rough_studio.confirm(server, body)
    if route == "/rough-compatible":
        return compatible_cut(server, body)
    if route == "/rough-approve":
        import rough_chat
        return rough_chat.approve(server, body)
    if route == "/rough-package":
        return package_cut(server, body)
    if route == "/rough-jianying":
        return jianying.action(server, body)
    if route in ("/staged", "/forget"):
        token = body["token"]
        require(re.fullmatch(TOKEN, token), "无效草稿")
        d = server.staging / token
        with library.lock(server.staging):
            if route == "/forget":
                if d.is_dir() and not d.is_symlink():
                    if (d / "pending.json").is_file():
                        require(read(d / "pending.json").get("revision") == body.get("revision"),
                                "视频列表已更改，请刷新后再操作")
                    with video_sequence.exclusive(d):
                        shutil.rmtree(d)
                return dict(ok=True)
            require(d.is_dir() and not d.is_symlink(), "请重新上传视频")
            return dict(token=token, **info(next(d.glob("clip.*"))))
    if route == "/create":
        return start(server, body)
    if route == "/cover":
        import cover

        return cover.request(body, relay.destination(server), server.staging)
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
        msg = study_prompt(lib, item)
        return relay.explicit(
            relay.destination(server),
            msg,
            lib / item["id"],
            "study-" + str(item["revision"]),
        )
    raise ValueError("未知操作")


def study_prompt(lib, item):
    msg = (
        f"请用 $sixultra-director 精读本机灵感库 {json.dumps(str(lib), ensure_ascii=False)} 中的案例 "
        f"{item['id']}，先核对 revision 为 {item['revision']}，查看关键帧和视频，试听音轨，"
        "只用 inspiration.py refine 更新本条名称和六项方法，不改视频项目。"
    )
    return msg
