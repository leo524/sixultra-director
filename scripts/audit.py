"""Measured warning signals + director evidence, with no machine-invented quality scores."""

import math
from collections import Counter
from fractions import Fraction
from director import require
import camera

DIMENSIONS = [
    "前五秒吸引力",
    "手机可读性",
    "动效质量",
    "视觉丰富度",
    "设计还原度",
    "声音同步",
    "内容匹配",
    "剪辑节奏",
]


def opening_motion(raw):
    """4 Hz, 64×36 premultiplied RGBA. Ignore tiny codec changes and hidden RGB."""
    stride = 64 * 36 * 4
    frames = [raw[i:i + stride] for i in range(0, len(raw), stride)]

    def area(samples):
        if len(samples) < 2:
            return None
        spans = [max(channel) - min(channel) for channel in zip(*samples)]
        changed = sum(max(spans[i:i + 4]) >= 32 for i in range(0, stride, 4))
        return round(changed / (stride // 4), 4)

    return [area(frames[:8]), area(frames[8:20])]


def audit(p, pl, frames, layers, opening_pixels=None, opening_sound=()):
    fps = float(Fraction(p["fps"]))
    flags = []
    stats = Counter()

    def note(k, s, text, at=None):
        flags.append(
            dict(dimension=DIMENSIONS[k], sid=s["id"], at=s["start"] if at is None else at, message=text)
        )

    first = p["scenes"][0]
    end = min(5, p["duration"])
    peaks = sorted(
        e["peak"] for e in pl["sounds"] if e["gain"] > 0 and 0 <= e["peak"] < end
    )
    motion = opening_motion(opening_pixels or b"")
    # Below 5% changed area, prompt a human check. Source action may carry the shot.
    for start, stop, ratio, task in (
        (0, min(2, end), motion[0], "能否引出看点"),
        (2, end, motion[1], "是否有新的动作或信息"),
    ):
        if stop - start >= 1 and ratio is not None and ratio < 0.05:
            scene = next(s for s in p["scenes"] if s["end"] > start)
            note(0, scene, f"{start}–{stop:g} 秒包装层变化较小，连看原片核对{task}。", at=start)
    if opening_pixels is None and not any(
        s["start"] < 2 and (part.get("kind", s["kind"]) != "纯口播" or s.get("beats"))
        for s, part in zip(p["scenes"], pl["timeline"])
    ):
        note(0, first, "首两秒没有图解或标记动作，核对口播本身能否引出主题。")
    if not peaks:
        note(5, first, f"前 {end:g} 秒没有独立音效落点，试听原声能否突出主动作且不压口播。")
    elif peaks[0] >= 2:
        note(5, first, "首两秒没有独立音效落点，复听现场声或核对留白意图。")
    else:
        early = [v["deltaDb"] for v in opening_sound if v["at"] < 2]
        if early and all(db is not None and db <= -14 for db in early):
            note(5, first, f"首两秒各落点的音效均比原声低至少 {-max(early):g} dB，"
                           "小音量对比试听 opening-ab.wav，主动作听不清须重混。")
    run = 0
    prev = None
    coverage = {row["id"]: row for row in layers}
    for scene, part in zip(p["scenes"], pl["timeline"]):
        sid = scene["id"]
        kind = part.get("kind", scene["kind"])
        stats[kind] += 1
        win = (part.get("camera") or {}).get("window", {})
        layout = (kind, win.get("mode"))
        run = run + 1 if layout == prev else 1
        prev = layout
        if run == 4:
            note(3, scene, "连续四镜使用同类构图，检查主体和动作是否重复。")
        length = part["frames"] / fps
        times = sorted(
            {0, length, *[min(length, b[0]) for b in scene.get("beats", [])]}
        )
        if (
            max((b - a for a, b in zip(times, times[1:])), default=0) > 4.2
            and kind != "纯口播"
        ):
            note(7, scene, "分镜动作点之间超过 4 秒，检查是否存在静止空档。")
        if kind != "纯口播" and length < 1.15:
            note(1, scene, "停留不足 1.15 秒，核对文字是否读得完。")
        if scene.get("need") and not scene["assets"]:
            note(6, scene, "待补素材仍为空，核对演示是否真实完整。")
        if (
            p["category"] == "实操"
            and any(
                k in scene.get("text", "") for k in ("点击", "拖动", "选择", "打开")
            )
            and kind == "纯口播"
        ):
            note(6, scene, "口播提到了操作，检查对应画面。")
        cov = coverage.get(sid, {})
        if cov.get("longestEmpty", 0) / fps > 0.55:
            note(2, scene, "特效层连续透明超过半秒，确认是刻意让出画面。")
        if not scene.get("proof"):
            note(4, scene, "没有分镜指纹，需对照原设计。")
    rhythm = camera.rhythm(p, pl["timeline"]) if p["category"] == "口播" and not p.get("audioOnly") else None
    return dict(
        dimensions=DIMENSIONS,
        signature=pl["signature"],
        shots=len(p["scenes"]),
        sampled=len(frames),
        types=dict(stats),
        sounds=len(pl["sounds"]),
        opening=dict(end=end, first2Change=motion[0], next3Change=motion[1], sfxPeaks=peaks,
                     sfxVsSource=list(opening_sound)),
        cameraWarnings=rhythm["warnings"] if rhythm else [],
        flags=flags,
    )


def verify(qa, report):
    values = qa.get("scores", [])
    require(
        qa["signature"] == report["signature"]
        and len(values) == len(DIMENSIONS)
        and all(
            type(x) in (int, float) and math.isfinite(x) and 8 <= x <= 10
            for x in values
        )
        and isinstance(qa.get("notes"), str)
        and qa["notes"].strip(),
        "请按最新抽帧完成八项自审，每项至少 8 分",
    )
    evidence = qa.get("evidence", [])
    require(
        isinstance(evidence, list)
        and len(evidence) == len(DIMENSIONS)
        and all(isinstance(s, str) and s.strip() for s in evidence),
        "请按八项顺序填写逐项的实际复核依据 evidence",
    )
    if report["flags"] or report["cameraWarnings"]:
        require(
            isinstance(qa.get("resolution"), str) and qa["resolution"].strip(),
            "请记录预警修正或保留原因 resolution",
        )
