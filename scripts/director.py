#!/usr/bin/env python3
"""Portable project CLI. Editor decisions live in project.json, not in browser storage."""

import argparse
import contextlib
from contextvars import ContextVar
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import uuid
from fractions import Fraction
from pathlib import Path

sys.dont_write_bytecode = True
import product
import miniature
import strategy
SKILL = Path(__file__).resolve().parent.parent
# Request-local roots isolate concurrent browser tabs. CLI tools continue to use cwd.
_REQUEST_ROOT = ContextVar("director_project", default=None)


def root():
    return _REQUEST_ROOT.get() or Path.cwd()


@contextlib.contextmanager
def project_at(folder):
    token = _REQUEST_ROOT.set(folder)
    try:
        yield
    finally:
        _REQUEST_ROOT.reset(token)


SLOTS = {
    **strategy.SLOTS,
    "自定义": "开场引入 信息展开 关键细节 重点表达 节奏转折 收束回应",
    "口播": "创意开场 轻量贴片 组合贴片 概念动画 信息动画 特色场景",
    "资讯": "新闻开场 人物贴片 新闻原文 素材包装 数据对比 事件解读",
    "实操": "成果展示 人物贴片 界面包装 操作引导 流程讲解 结果对比",
    product.CATEGORY: product.SLOTS,
}
KINDS = ("纯口播", "口播贴片", "原创动画", "素材包装")


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def run(cmd):
    return subprocess.run(list(map(str, cmd)), capture_output=True, check=True).stdout


def probe(path):
    return json.loads(
        run(
            [
                "ffprobe",
                "-v",
                "error",
                "-print_format",
                "json",
                "-show_format",
                "-show_streams",
                path,
            ]
        )
    )


def info(path):
    meta = probe(path)
    v = next(
        (
            x
            for x in meta["streams"]
            if x["codec_type"] == "video" and not x["disposition"].get("attached_pic")
        ),
        None,
    )
    require(v, "视频没有可用画面")
    w, h = v["width"], v["height"]
    if any(
        abs(item.get("rotation", 0)) % 180 == 90 for item in v.get("side_data_list", [])
    ):
        w, h = h, w
    fps = v["avg_frame_rate"]
    if fps == "0/0" or not 1 <= float(Fraction(fps)) <= 120:
        fps = v["r_frame_rate"]
    return dict(
        width=w,
        height=h,
        fps=fps,
        duration=float(v.get("duration") or meta["format"]["duration"]),
        audio=any(x["codec_type"] == "audio" for x in meta["streams"]),
    )


def stamp(t):
    ms = round(t * 1000)
    s, ms = divmod(ms, 1000)
    m, s = divmod(s, 60)
    h, m = divmod(m, 60)
    return f"{h:02}:{m:02}:{s:02},{ms:03}"


def parse_srt(path):
    def to_sec(t):
        h, m, s = t.replace(",", ".").split(":")
        return round(3600 * int(h) + 60 * int(m) + float(s), 3)

    blocks = re.split(r"\n\s*\n", path.read_text(encoding="utf-8-sig").strip())
    for i, block in enumerate(blocks):
        m = re.fullmatch(
            r"(?:\d+\s*\n)?\s*([0-9:.,]+)\s*-->\s*([0-9:.,]+)[^\n]*\n(.+)", block, re.S
        )
        require(m, f"字幕第 {i + 1} 段格式异常")
        yield to_sec(m[1]), to_sec(m[2]), m[3].strip()


def transcribe(path, model):
    # Local recognition. No uploads and no network model downloads by default.
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        raise ValueError("缺少 faster-whisper，请使用安装了该包的 Python 或提供 SRT")
    voice = WhisperModel(
        model, device="cpu", compute_type="int8", local_files_only=True, cpu_threads=4
    )
    segments, _ = voice.transcribe(str(path), word_timestamps=True, beam_size=3)
    for s in segments:
        yield round(s.start, 3), round(s.end, 3), s.text.strip()


def read(path="project.json"):
    return json.loads((root() / path).read_text(encoding="utf8"))


def save(data, path="project.json"):
    dst = root() / path
    with tempfile.NamedTemporaryFile(
        "w", encoding="utf8", dir=dst.parent, delete=False
    ) as f:
        json.dump(data, f, ensure_ascii=False, indent=2, allow_nan=False)
    os.replace(f.name, dst)


@contextlib.contextmanager
def edit(expected=None):
    import fcntl

    with open(root() / ".update.lock", "a") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        p = read()
        require(
            expected is None or expected == p["revision"],
            "项目已更新，请刷新页面后重试",
        )
        yield p
        # Retire legacy delivery locks only when a normal project edit succeeds.
        p.pop("exportRequest", None)
        p["revision"] += 1
        if p.get("stageReturn", {}).get("revision") != p["revision"]:
            p.pop("stageReturn", None)
        save(p)


def file(rel):
    path = (root() / rel).resolve()
    require(
        not Path(rel).is_absolute()
        and path.is_relative_to(root())
        and path.is_file(),
        "项目文件不存在或路径无效 " + str(rel),
    )
    return path


def digest(files):
    h = hashlib.sha256()
    for path in sorted(map(Path, files)):
        h.update(path.name.encode())
        with path.open("rb") as f:
            for piece in iter(lambda: f.read(1048576), b""):
                h.update(piece)
    return h.hexdigest()


def frame(media, t, dest, width=960):
    run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-y",
            "-ss",
            str(t),
            "-i",
            media,
            "-frames:v",
            "1",
            "-vf",
            f"scale={width}:-2",
            "-q:v",
            "2",
            dest,
        ]
    )
    require(Path(dest).is_file(), "截帧失败")


def init(a):
    src = Path(a.video).resolve()
    ratio = getattr(a, "audio_ratio", None)
    if ratio:
        from narration import audio_info
        data = audio_info(src, ratio)
    else:
        data = info(src)
    dur = data["duration"]
    require(
        dur > 0 and (ratio or src.suffix.lower() in [".mp4", ".mov", ".mkv", ".webm", ".m4v"]),
        "需要有效视频文件",
    )
    srt = Path(a.srt).resolve() if a.srt else None
    rows = list(parse_srt(srt) if srt else transcribe(getattr(a, "speech", None) or src, a.model))
    cues = []
    for start, end, text in rows:
        require(
            text
            and 0 <= start < end <= dur + 0.35
            and start < dur
            and (not cues or start >= cues[-1]["start"]),
            "请核对字幕顺序和视频时间轴",
        )
        cues.append(dict(id=len(cues) + 1, start=start, end=min(end, dur), text=text))
    require(cues, "未识别到有效字幕")
    dest = Path(a.project).resolve()
    require(
        not dest.exists() or not any(dest.iterdir()),
        "项目目录非空，请换新目录或改用 status",
    )
    dest.mkdir(parents=True, exist_ok=True)
    os.chdir(dest)
    for d in [
        "input",
        "ideas",
        "boards",
        "shots",
        "uploads",
        "reviews",
        "delivery",
        "proof",
        "cache",
    ]:
        Path(d).mkdir()
    vid = "input/source" + src.suffix.lower()
    shutil.copy2(src, vid)
    Path("input/captions.srt").write_text(
        "".join(
            f"{c['id']}\n{stamp(c['start'])} --> {stamp(c['end'])}\n{c['text']}\n\n"
            for c in cues
        ),
        encoding="utf8",
    )
    for i in range(0 if ratio else 6):
        frame(vid, min(max(0, dur - 2 / float(Fraction(data["fps"]))), dur * (i + 0.5) / 6), f"input/sample-{i + 1}.jpg", 640)
    save(
        dict(
            title=a.title or src.stem,
            category=a.category,
            **({"strategy": a.category} if a.category in strategy.SLOTS else {}),
            packaging=getattr(a, "packaging", "auto"),
            **({"promoVersion": 1} if a.category == product.CATEGORY else {}),
            slots=(SLOTS[a.category].replace("人物贴片", "信息图解").replace("轻量贴片 组合贴片", "重点提炼 图文组合")
                   if ratio else SLOTS[a.category]).split(),
            video=vid,
            **data,
            cues=cues,
            burnSubtitles=False,
            generateBgm=False,
            sfxDensity="normal",
            autoSrt=not srt,
            revision=0,
            stage="analysis",
            ideas=[],
            selected=None,
            scenes=[],
            versions=[],
            active=None,
            notes=[],
        )
    )
    print(dest, len(cues), "条字幕", data)


def ideas(raw, expected=None):
    items = read(raw)
    with edit(expected) as p:
        require(p["stage"] in ("analysis", "ideas"), "已确认过创意，禁止覆盖")
        batch = p.get("ideaSubmission")
        if batch:
            require(p["stage"] == "ideas" and expected == batch["revision"]
                    and batch["noteIds"] == [n["id"] for n in pending(p)],
                    "创意意见批次已变化，请核对 status 并用 --revision 指定提交版本")
        require(
            len(items) == 2 and items[0]["name"] != items[1]["name"], "需要两个不同方向"
        )
        used = set()
        for k, it in enumerate(items):
            require(
                it["name"].strip() and it["design"].strip() and len(it["images"]) == 6,
                "每套提供名称、设计说明和六张图",
            )
            for im in it["images"]:
                require(
                    im.startswith("ideas/")
                    and im.lower().endswith((".jpg", ".jpeg", ".webp", ".png")),
                    "请使用 ideas 内的图片",
                )
                meta = probe(file(im))["streams"][0]
                require(
                    abs(meta["width"] / meta["height"] / (p["width"] / p["height"]) - 1)
                    < 0.04,
                    "提案画幅与原片不一致 " + im,
                )
                used.add(digest([im]))
        require(len(used) == 12, "需要 12 个不同的画面")
        if product.enabled(p):
            product.check_ideas(items)
        if miniature.enabled(p):
            miniature.check_ideas(items)
        for n in pending(p):
            require(
                items[n["choice"]] != p["ideas"][n["choice"]],
                "请用新文件名发布修改过的提案，或更新设计说明",
            )
        p.update(ideas=items, stage="ideas")
        p.pop("ideaSubmission", None)
        for n in p["notes"]:
            n["handled"] = True


def board_proof(s):
    paths = [file(s["image"])] + [file(v["image"]) for v in s.get("cameraFrames", [])]
    stamp = digest(paths)
    if s.get("camera"):
        data = json.dumps(s["camera"], sort_keys=True, ensure_ascii=False)
        return hashlib.sha256((stamp + data).encode()).hexdigest()
    return stamp


def board(raw, expected=None):
    import camera

    items = read(raw)
    with edit(expected) as p:
        batch = p.get("boardSubmission")
        if batch:
            require(p["stage"] == "board" and expected == batch["revision"]
                    and batch["noteIds"] == [n["id"] for n in pending(p)],
                    "分镜意见批次已变化，请核对 status 并用 --revision 指定提交版本")
        require(
            p["stage"] in ("directed", "board"),
            "请先确认创意，已进入制作时请逐镜修订源码",
        )
        require(items, "分镜为空")
        previous = {s["id"]: s for s in p["scenes"]}
        seen = set()
        last = 0
        for i, s in enumerate(items):
            sid = s["id"]
            require(
                re.fullmatch(r"[a-zA-Z0-9_-]{1,40}", sid) and sid not in seen,
                "镜号非法或重复",
            )
            seen.add(sid)
            old = previous.get(sid, {})
            require(
                s["kind"] in KINDS and s["description"].strip(), "画面形式或说明缺失"
            )
            if p.get("audioOnly"):
                require(s["kind"] in ("原创动画", "素材包装") and "camera" not in s,
                        "纯音频项目请设计完整画面，不能使用真人底片或人物窗口 " + sid)
            start = s["start"] = float(s["start"])
            end = s["end"] = float(s["end"])
            require(
                abs(start - last) < 0.001
                and end - start >= 0.12
                and end <= p["duration"] + 0.001,
                "分镜时间轴有缺口、重叠或越界 " + sid,
            )
            last = end
            for t, label in s.get("beats", []):
                require(0 <= t < end - start and label.strip(), "镜内动作越界 " + sid)
            s.pop("cameraFrames", None)
            if "camera" in s:
                camera.storyboard(p, s)
                if not s.get("image") and s["kind"] == "纯口播":
                    s["image"] = s["cameraFrames"][len(s["cameraFrames"]) // 2]["image"]
            if not s.get("image") and s["kind"] == "纯口播":
                s["image"] = "boards/" + sid + ".jpg"
                if not old.get("locked"):
                    frame(p["video"], (start + end) / 2, s["image"])
            require(
                s["image"].startswith("boards/")
                and s["image"].lower().endswith((".jpg", ".png", ".webp", ".jpeg")),
                "请提供 boards 中的分镜图",
            )
            s["proof"] = board_proof(s)
            s["text"] = " ".join(
                c["text"]
                for c in p["cues"]
                if c["end"] > start + 0.001 and c["start"] < end - 0.001
            )
            s.update(locked=old.get("locked", False), assets=old.get("assets", []))
            require(not s["locked"] or old == s, "已锁定的场景不可覆盖 " + sid)
        require(abs(last - p["duration"]) < 0.001, "需覆盖到视频末尾")
        require(
            all(
                k in seen or not (s["locked"] or s["assets"])
                for k, s in previous.items()
            ),
            "不能删除已锁定或已补素材的场景",
        )
        revised = {v["id"]: v for v in items}
        for n in pending(p):
            if n.get("scope") == "global":
                require(previous != revised, "全片意见尚未落实")
                continue
            require(
                previous.get(n["sid"]) != revised.get(n["sid"]),
                "尚未处理 " + n["sid"] + " 的意见",
            )
        p.pop("boardSubmission", None)
        p.update(stage="board", scenes=items)
        if product.enabled(p):
            product.check_board(p, file)
        if miniature.enabled(p):
            miniature.check_board(items)
        if p.get("category") == "口播":
            camera.check_portrait(p, camera.board_timeline(p))
        for n in p["notes"]:
            n["handled"] = True


def scene(p, sid):
    s = next((v for v in p["scenes"] if v["id"] == sid), None)
    require(s, "场景不存在")
    return s


def active(p):
    return next((v for v in p["versions"] if v["id"] == p["active"]), None)


def event(p, a):
    op = a["op"]
    stage = p["stage"]
    require(op not in ("export", "cancelExport"), "审阅页已改为直接下载成片，请刷新页面")
    if op in ("rollback", "undoRollback"):
        import rewind
        return rewind.change(p, a)
    if op == "reopenIdeas":
        require(stage == "ideas" and p.get("ideaSubmission"), "没有已提交的创意意见")
        p.pop("ideaSubmission")
        return
    require(not p.get("ideaSubmission"), "创意修改已提交，请等待更新或先重新编辑")
    if op == "submitIdeas":
        notes = pending(p)
        require(stage == "ideas" and notes and len(p["ideas"]) == 2
                and all(n["stage"] == "ideas" and n["choice"] in (0, 1) for n in notes),
                "请先保存当前创意提案的修改意见")
        p["ideaSubmission"] = dict(revision=p["revision"] + 1,
                                   noteIds=[n["id"] for n in notes])
        return
    if op == "reopenBoard":
        require(stage == "board" and p.get("boardSubmission"), "没有已提交的分镜意见")
        p.pop("boardSubmission")
        return
    require(not p.get("boardSubmission"), "分镜修改已提交，请等待更新或先重新编辑")
    if op == "submitBoard":
        notes = pending(p)
        require(stage == "board" and notes and p["scenes"] and not p["active"], "请先保存分镜修改意见")
        require(all(n["stage"] == stage and
                    (n.get("scope") == "global" or not scene(p,n["sid"])["locked"])
                    for n in notes), "请核对意见所属分镜和锁定状态")
        p["boardSubmission"] = dict(revision=p["revision"] + 1,
                                   noteIds=[n["id"] for n in notes])
        return
    if op == "reopenReview":
        require(stage == "review" and p.get("reviewSubmission"), "没有已提交的修改")
        p.pop("reviewSubmission")
        return
    require(not p.get("reviewSubmission"), "本轮意见已提交，请等待更新或先重新编辑")
    if op == "submitReview":
        notes = pending(p)
        require(stage == "review" and active(p) and notes, "请先保存本版审片意见")
        require(all(n["stage"] == stage and n["version"] == p["active"] for n in notes),
                "意见与当前审阅版本不一致")
        require(all(not scene(p,n["sid"])["locked"] for n in notes if n.get("sid")),
                "本轮有已锁定的批注镜头，请先解锁")
        p["reviewSubmission"] = dict(version=p["active"], revision=p["revision"] + 1,
                                     noteIds=[n["id"] for n in notes])
    elif op == "choose":
        require(stage == "ideas" and a["choice"] in (0, 1), "请先导入提案")
        require(not pending(p), "请先处理修改意见")
        if p.get("replanFrom"):
            import rewind
            rewind.start_direction(p)
        p.update(selected=a["choice"], stage="directed")
        for d in ["shots", "proof"]:
            (root() / d).mkdir(exist_ok=True)
    elif op in ("setBgm", "setSfxDensity"):
        require(stage == "board" and p["scenes"] and not p["active"],
                "只能在分镜确认前设置声音")
        if op == "setBgm":
            require(type(a.get("enabled")) is bool, "请明确选择是否生成背景音乐")
            p["generateBgm"] = a["enabled"]
        else:
            require(a.get("density") in ("low", "normal", "high"), "请选择音效节奏")
            p["sfxDensity"] = a["density"]
    elif op == "setSubtitles":
        require(stage == "board" and p["scenes"] and not p["active"],
                "只能在分镜确认前设置字幕")
        require(type(a.get("enabled")) is bool, "请明确选择是否生成字幕")
        p["burnSubtitles"] = a["enabled"]
    elif op == "approve":
        require(stage == "board" and not pending(p), "请先处理分镜意见")
        if product.enabled(p):
            product.check_board(p, file, approving=True)
        for s in p["scenes"]:
            require(
                not s.get("need") or s["assets"], "请给场景 " + s["id"] + " 补充素材"
            )
            require(s["proof"] == board_proof(s), "分镜图已修改，请重新提交")
        p["stage"] = "production"
    elif op == "lock":
        require(stage in ("board", "review"), "当前无法锁定")
        s = scene(p, a["sid"])
        if not s["locked"] and any(n.get("scope") == "global" for n in pending(p)):
            require(
                any(not v["locked"] and v != s for v in p["scenes"]),
                "全片意见待处理，请至少保留一镜可修改",
            )
        require(
            not any(n["sid"] == s["id"] for n in pending(p)), "请先处理该镜头的意见"
        )
        s["locked"] = not s["locked"]
    elif op == "note":
        require(
            stage in ("ideas", "board", "review")
            and 0 < len(a["text"].strip()) <= 3000,
            "意见不能为空或当前不可编辑",
        )
        whole = a.get("scope") == "global"
        if whole:
            require(
                stage in ("board", "review")
                and any(not s["locked"] for s in p["scenes"]),
                "至少要有一镜可修改",
            )
        sid = None if stage == "ideas" or whole else a["sid"]
        if stage != "ideas" and not whole:
            require(not scene(p, sid)["locked"], "请先解锁")
        note = dict(
            id=uuid.uuid4().hex[:12],
            stage=stage,
            scope="global" if whole else ("idea" if stage == "ideas" else "scene"),
            sid=sid,
            text=a["text"].strip(),
            handled=False,
            version=p["active"],
        )
        if stage == "ideas":
            require(a["choice"] in (0, 1), "选择方案")
            note["choice"] = a["choice"]
        if stage == "review" and not whole:
            t = float(a["time"])
            s = scene(p, sid)
            require(s["start"] <= t < s["end"], "批注时间不在当前场景")
            box = a.get("box")
            if box is not None:
                require(
                    len(box) == 4
                    and all(0 <= x <= 1 for x in box)
                    and box[0] < box[2]
                    and box[1] < box[3],
                    "圈选坐标异常",
                )
            snap = "reviews/" + note["id"] + ".jpg"
            frame(file(active(p)["file"]), min(t, max(0, p["duration"] - 0.08)), root() / snap)
            note.update(time=t, box=box, snapshot=snap)
        p["notes"].append(note)
    elif op == "discard":
        n = next((n for n in pending(p) if n["id"] == a["id"]), None)
        require(n, "批注不存在")
        p["notes"].remove(n)
    elif op == "restore":
        require(
            stage == "review" and len(p["versions"]) > 1 and not pending(p),
            "当前不可恢复",
        )
        target = next(v for v in p["versions"] if v["id"] != p["active"])
        for s in p["scenes"]:
            require(
                not s["locked"]
                or target["hashes"][s["id"]] == active(p)["hashes"][s["id"]],
                "请先解锁发生变化的场景",
            )
        p["active"] = target["id"]
    else:
        raise ValueError("未知操作")


def pending(p):
    return [n for n in p["notes"] if not n["handled"]]


def review_scope(p, ranges=None):
    """Resolve an explicit half-open range on the same frame grid as the renderer."""
    batch, notes = p.get("reviewSubmission"), pending(p)
    if batch:
        require(p["stage"] == "review" and active(p) and batch["version"] == p["active"]
                and batch["revision"] == p["revision"]
                and batch["noteIds"] == [n["id"] for n in notes]
                and all(n["stage"] == "review" and n["version"] == p["active"] for n in notes),
                "审阅批次已改变，请重新检查提交")
    path = Path("proof") / f"scope-{p['revision']}.json"
    if ranges is None:
        ranges = {}
        if batch and path.exists():
            scope = read(path)
            require(scope["batch"] == batch, "跨镜范围与提交不匹配")
            ranges = scope["ranges"]
    require(isinstance(ranges, dict) and set(ranges) <= {
        n["id"] for n in notes if n.get("scope") == "scene"
    }, "只能为当前批次的逐镜批注指定范围")
    fps = float(Fraction(p["fps"]))
    targets, skipped = {}, {}
    for note in notes:
        nid = note["id"]
        if nid in ranges:
            a, b = map(float, ranges[nid])
            require(0 <= a < b <= p["duration"] and round(a*fps) < round(b*fps),
                    "批注范围须在片内且至少一帧")
            group = [v for v in p["scenes"] if round(v["start"]*fps) < round(b*fps)
                     and round(v["end"]*fps) > round(a*fps)]
        elif note.get("scope") == "global":
            group = p["scenes"]
        else:
            group = [scene(p, note["sid"])]
        targets[nid] = [v["id"] for v in group if not v["locked"]]
        skipped[nid] = [v["id"] for v in group if v["locked"]]
        require(targets[nid], "意见范围没有可修改的镜头 " + nid)
    return dict(batch=batch, ranges=ranges, targets=targets, skipped=skipped)


def main():
    cli = argparse.ArgumentParser()
    subs = cli.add_subparsers(dest="op", required=True)
    for name in ["init", "status", "captions", "ideas", "board", "serve", "studio", "export", "scope"]:
        s = subs.add_parser(name)
        s.add_argument("project")
        if name == "init":
            s.add_argument("video")
            s.add_argument("--category", required=True, choices=SLOTS)
            s.add_argument("--packaging", choices=miniature.STYLES, default="auto")
            s.add_argument("--srt")
            s.add_argument("--audio-ratio")
            s.add_argument("--speech")
            s.add_argument("--model", default="small")
            s.add_argument("--title")
        if name in ("captions", "ideas", "board"):
            s.add_argument("manifest")
        if name == "scope":
            s.add_argument("--version", required=True)
            s.add_argument("--revision", type=int, required=True)
            s.add_argument("--range", dest="ranges", nargs=3, action="append", required=True,
                           metavar=("NOTE_ID", "START", "END"))
        if name == "export":
            s.add_argument("--alpha", action="store_true", help="单独生成透明动效层")
        if name in ("ideas", "board", "export"):
            s.add_argument("--revision", type=int)
        if name in ("serve", "studio"):
            s.add_argument("--port", type=int, default=0)
    a = cli.parse_args()
    if a.op == "init":
        return init(a)
    if a.op == "studio":
        from server import serve

        projects = Path(a.project).expanduser().resolve()
        projects.mkdir(parents=True, exist_ok=True)
        return serve(a.port, projects)
    os.chdir(a.project)
    if a.op == "scope":
        p = read()
        require(p.get("reviewSubmission") and p["revision"] == a.revision and p["active"] == a.version,
                "本轮已撤回、已处理或版本不一致")
        spans = {k:[float(t),float(u)] for k,t,u in a.ranges}
        require(len(spans) == len(a.ranges), "同一意见只指定一次范围")
        scope = review_scope(p, spans)
        # No revision bump. A concurrent withdrawal makes this file inert.
        save(scope, f"proof/scope-{a.revision}.json")
        print(json.dumps(scope, ensure_ascii=False, indent=2))
        return
    if a.op == "captions":
        with edit() as p:
            require(p["stage"] == "analysis", "请在导入提案前校正")
            rows = list(parse_srt(Path(a.manifest)))
            require(
                rows
                and all(
                    text
                    and 0 <= start < end <= p["duration"] + 0.05
                    and (not i or rows[i - 1][0] <= start)
                    for i, (start, end, text) in enumerate(rows)
                ),
                "字幕时间异常",
            )
            p["cues"] = [
                dict(id=i + 1, start=start, end=min(end, p["duration"]), text=text)
                for i, (start, end, text) in enumerate(rows)
            ]
            if not Path("input/original.srt").exists():
                shutil.copyfile("input/captions.srt", "input/original.srt")
            Path("input/captions.srt").write_text(
                Path(a.manifest).read_text(encoding="utf-8-sig"), encoding="utf8"
            )
            p["autoSrt"] = False
    if a.op == "serve":
        from server import serve

        return serve(a.port)
    if a.op == "export":
        from compose import deliver

        return deliver(a.revision, alpha=a.alpha)
    if a.op == "ideas":
        ideas(a.manifest, a.revision)
    if a.op == "board":
        board(a.manifest, a.revision)
    p = read()
    print(
        json.dumps(
            {
                **{
                    k: p[k]
                    for k in (
                        "title",
                        "stage",
                        "selected",
                        "active",
                        "revision",
                    )
                },
                "category": p.get("category"),
                **({"strategy": p["strategy"], "slots": p["slots"]} if p.get("strategy") else {}),
                "packaging": p.get("packaging", "auto"),
                **({"recentStyles": p["recentStyles"]} if p.get("recentStyles") and p["stage"] == "analysis" else {}),
                **({"promoVersion": 1, "slots": p["slots"]} if product.enabled(p) else {}),
                "creative": p.get("creative"),
                "burnSubtitles": p.get("burnSubtitles", False),
                "generateBgm": p.get("generateBgm", False),
                "sfxDensity": p.get("sfxDensity", "normal"),
                "proposal": p.get("proposal"),
                "audioOnly": p.get("audioOnly", False),
                "narration": p.get("narration"),
                "ideaSubmission": p.get("ideaSubmission"),
                "lastDelivery": p.get("lastDelivery"),
                "boardSubmission": p.get("boardSubmission"),
                "reviewSubmission": p.get("reviewSubmission"),
                "pending": pending(p),
                "locked": [s["id"] for s in p["scenes"] if s["locked"]],
            },
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as e:
        sys.exit(str(e) + " " + e.stderr.decode(errors="replace")[-800:])
    except (Exception, KeyboardInterrupt) as e:
        sys.exit(str(e) or "停止")
