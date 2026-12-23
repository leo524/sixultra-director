"""Local reference reels. Store a viewing proxy and portable methods, never project code."""

import argparse
import array
import fcntl
import hashlib
import math
import re
import tempfile
import time
import components
from contextlib import contextmanager
from fractions import Fraction
from pathlib import Path

from director import active, file, frame, info, pending, read, require, root, run, save

FIELDS = ("开场", "信息组织", "人物调度", "运动与转场", "声音", "实现方法")
ID = r"(?:ref|cut)-[a-f0-9]{20}"


@contextmanager
def lock(folder):
    with (folder / ".library.lock").open("a") as fd:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield


def lookup(folder, key):
    require(re.fullmatch(ID, key) and not (folder / key).is_symlink(), "无效灵感编号")
    path = folder / key / "case.json"
    require(path.is_file(), "灵感已不存在，请重新选择")
    return read(path)


def catalog(folder):
    rows = []
    for path in folder.glob("*/case.json"):
        if not re.fullmatch(ID, path.parent.name):
            continue
        item = lookup(folder, path.parent.name)
        rows.append(
            {
                k: item[k]
                for k in (
                    "id",
                    "name",
                    "kind",
                    "status",
                    "tags",
                    "duration",
                    "created",
                    "category",
                )
            }
        )
    return sorted(rows, key=lambda x: x["created"], reverse=True)


def checksum(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1048576), b""):
            h.update(chunk)
    return h.hexdigest()


def measure(src, meta):
    """Sample luma at 4 Hz. Measure differences, not a claimed count of editorial cuts."""
    args = ["ffmpeg", "-nostdin", "-v", "error", "-i", src]
    raw = run(
        [*args, "-vf", "fps=4,scale=32:18", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]
    )
    n = 32 * 18 * 3
    imgs = [raw[i : i + n] for i in range(0, len(raw), n)]
    require(imgs, "参考视频过短，无法提取关键画面")
    diffs = [sum(abs(x - y) for x, y in zip(a, b)) / n for a, b in zip(imgs, imgs[1:])]
    peaks = []
    for i, d in enumerate(diffs):
        if d > 29 and d == max(diffs[max(0, i - 1) : i + 2]):
            peaks.append(round((i + 1) / 4, 2))
    luminance = round(sum(raw) / len(raw))
    activity = round(sum(diffs) / max(1, len(diffs)), 1)
    times = [round(meta["duration"] * (i + 0.45) / 8, 3) for i in range(8)]
    if len(times) and meta["duration"] > 6:
        times[0] = 0.35
        times[1] = min(1.9, times[1])
    for i, t in enumerate(times):
        half = meta["duration"] / 18
        nearby = [x for x in peaks if abs(x - t) < half and (i > 1 or x < 2)]
        if nearby and i >= 2:
            times[i] = min(nearby, key=lambda x: abs(x - t))
    audio = []
    if meta["audio"]:
        samples = array.array(
            "h", run([*args, "-vn", "-ac", "1", "-ar", "2000", "-f", "s16le", "-"])
        )
        for j in range(0, len(samples), 500):
            group = samples[j : j + 500]
            audio.append(
                round(
                    10
                    * math.log10(
                        max(1, sum(x * x for x in group) / len(group)) / 32768**2
                    )
                )
            )
    return dict(
        brightness=luminance,
        change=activity,
        peaks=peaks[:60],
        count=len(peaks),
        times=times,
        loudMoments=[
            round(i / 4, 2)
            for i in sorted(range(len(audio)), key=audio.__getitem__, reverse=True)[:5]
            if audio[i] > -60
        ],
    )


def describe(m, meta, recipe):
    tone = (
        "亮调"
        if m["brightness"] >= 155
        else "暗调"
        if m["brightness"] < 100
        else "中间调"
    )
    speed = (
        "快切"
        if m["count"] / meta["duration"] > 0.6
        else "流动"
        if m["change"] > 6
        else "留白"
    )
    aspect = (
        "横版"
        if meta["width"] > meta["height"]
        else "竖版"
        if meta["width"] < meta["height"]
        else "方形"
    )
    name = tone + (
        "快切蒙太奇"
        if speed == "快切"
        else "流动叙事"
        if speed == "流动"
        else "留白长镜"
    )
    first = next(iter(m["peaks"]), None)
    hits = "、".join(f"{x:g}s" for x in sorted(m["loudMoments"][:3]))
    # Empirical cues vs suggested treatments are intentionally distinct.
    methods = {
        "开场": f"首个显著画面变化约在 {first:g} 秒，尝试在此处揭示结果。"
        if first
        else "采样未见大幅切换，先在同一构图中引入重点。",
        "信息组织": (
            "用连续短镜头分别交代动作和结果，关键细节单独停留。"
            if speed == "快切"
            else "保持主画面稳定，分层补充解释，保留前一层信息。"
        ),
        "人物调度": f"以{aspect}构图为参考，按新素材的人脸和操作位置重新取景。",
        "运动与转场": f"每秒取样 4 次，检测到 {m['count']} 处显著画面变化。核对是镜内运动还是切镜，再迁移节奏。",
        "声音": (
            "较强声段约在 " + hits + "，试听后再安排动作落点。"
            if hits
            else "未检测到明显声峰，按新片原声重新打点。"
        ),
        "实现方法": "以关键帧核对明暗和层次，按新片动作重建时间轴。",
    }
    if recipe:
        # Template methods are the reviewed rules, not raw scene notes or other components.
        methods = {}
    return name, [tone, speed, aspect], methods


def verify_review(rev, version):
    p = read()
    require(
        type(rev) is int
        and p["revision"] == rev
        and p["stage"] == "review"
        and p["active"] == version
        and active(p)
        and not pending(p)
        and not p.get("reviewSubmission"),
        "审阅版本已变化或仍有待处理意见，请先复核当前成片",
    )
    return p


def template_draft(folder, body):
    p = verify_review(body["revision"], body["version"])
    draft = components.draft(p)
    taken = {x["name"] for x in catalog(folder)}
    base = draft["name"]
    i = 1
    while draft["name"] in taken:
        i += 1
        draft["name"] = f"{base[:42]} · {i}"
    return draft


def collect(folder, src, name="", note="", category="", binding=None, approval=None):
    folder.mkdir(parents=True, exist_ok=True)
    recipe = None
    if binding:
        p = verify_review(*binding)
        src = file(active(p)["file"])
        require(approval is not None, "请先审核模板")
        name, note, recipe = components.approved(p, approval)
        category = p["category"]
    fp = checksum(src)
    key = ("cut-" if recipe else "ref-") + hashlib.sha256(
        (fp + (recipe or {}).get("version", "")).encode()
    ).hexdigest()[:20]
    if (folder / key).exists():
        if binding:
            verify_review(*binding)
        return dict(item=lookup(folder, key), duplicate=True)
    if binding:
        require(
            all(x["name"] != name for x in catalog(folder)),
            "名称已存在，请修改模板名称",
        )
    meta = info(src)
    require(0.2 <= meta["duration"] <= 10800, "视频需在 0.2 秒至 3 小时之间")
    with tempfile.TemporaryDirectory(dir=folder, prefix=".ingest-") as temp:
        d = Path(temp)
        proxy = d / "preview.mp4"
        run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-nostdin",
                "-i",
                src,
                "-map",
                "0:V:0",
                "-map",
                "0:a:0?",
                "-map_metadata",
                "-1",
                "-vf",
                "scale='min(960,iw)':'min(960,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "23",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-movflags",
                "+faststart",
                proxy,
            ]
        )
        metrics = measure(proxy, meta)
        for i, t in enumerate(metrics["times"]):
            frame(
                proxy,
                max(0, min(t, meta["duration"] - 2 / float(Fraction(meta["fps"])))),
                d / f"{i}.jpg",
                420,
            )
        default, tags, methods = describe(metrics, meta, recipe)
        data = dict(
            id=key,
            name=name.strip()[:48] or default,
            kind="成片模板" if recipe else "参考视频",
            status="已审核" if recipe else "本机初析",
            tags=tags,
            category=category,
            note=note.strip()[:1600],
            created=time.time(),
            duration=meta["duration"],
            methods=methods,
            metrics=metrics,
            recipe=recipe,
            revision=1,
            named=bool(name.strip() or recipe),
        )
        with lock(folder):
            if (folder / key).exists():
                return dict(item=lookup(folder, key), duplicate=True)
            # Avoid ambiguous @names even when two local analyses suggest the same name.
            taken = {x["name"] for x in catalog(folder)}
            require(not binding or name not in taken, "名称已存在，请修改模板名称")
            base = data["name"]
            i = 1
            while data["name"] in taken:
                i += 1
                data["name"] = f"{base} · {i}"
            save(data, d / "case.json")
            if binding:
                with (root() / ".update.lock").open("a") as f:
                    fcntl.flock(f, fcntl.LOCK_EX)
                    current = verify_review(*binding)
                    require(
                        components.approved(current, approval) == (name, note, recipe),
                        "成片或组件已变化，请重新审核",
                    )
                    d.rename(folder / key)
            else:
                d.rename(folder / key)
    return dict(item=data, duplicate=False)


def refine(folder, key, rev, manifest):
    with lock(folder):
        item = lookup(folder, key)
        require(item["revision"] == rev, "该案例已更新")
        require(
            (item.get("recipe") or {}).get("schema") != 2, "已审核模板不能通过精读改写"
        )
        doc = read(manifest)
        require(
            all(
                isinstance(doc["methods"].get(k), str)
                and 0 < len(doc["methods"][k].strip()) <= 800
                for k in FIELDS
            ),
            "缺少六项方法或内容过长",
        )
        name = item["name"] if item.get("named") else doc["name"].strip()
        require(
            0 < len(name) <= 48
            and all(x["id"] == key or x["name"] != name for x in catalog(folder)),
            "名称为空、过长或重复",
        )
        require(
            1 <= len(doc["tags"]) <= 6
            and all(isinstance(t, str) and 0 < len(t) <= 16 for t in doc["tags"]),
            "请提供 1–6 个标签",
        )
        item.update(
            name=name,
            tags=doc["tags"],
            methods={k: doc["methods"][k] for k in FIELDS},
            status="已分析" if not item["recipe"] else "已试制",
            revision=rev + 1,
        )
        save(item, folder / key / "case.json")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    sub = parser.add_subparsers(dest="cmd", required=True)
    add = sub.add_parser("add")
    add.add_argument("video", type=Path)
    edit = sub.add_parser("refine")
    edit.add_argument("id")
    edit.add_argument("revision", type=int)
    edit.add_argument("manifest")
    args = parser.parse_args()
    if args.cmd == "add":
        print(collect(args.folder.resolve(), args.video.resolve())["item"]["id"])
    else:
        refine(args.folder.resolve(), args.id, args.revision, args.manifest)
