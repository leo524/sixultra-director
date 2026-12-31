"""A storyboard trial is a separate, revision-bound output. It never approves a board."""

import fcntl
import hashlib
import json
import os
import re
import uuid
from fractions import Fraction
from pathlib import Path

import camera
import product
import miniature
import strategy
import relay
from director import board_proof, file, info, read, require, root, save


def select(p, body):
    require(
        p["stage"] == "board"
        and p["revision"] == body["revision"]
        and not p.get("boardSubmission"),
        "分镜已变化或已送审，请刷新后重选",
    )
    scenes = p["scenes"]
    if body["mode"] == "opening":
        a = 0
        end = min(12, p["duration"])
        b = max(i for i, s in enumerate(scenes) if s["start"] < end)
    else:
        a, b = body["first"], body["last"]
        require(
            type(a) == type(b) == int and 0 <= a <= b < len(scenes) and b - a <= 5,
            "请选连续 1–6 镜",
        )
        end = scenes[b]["end"]
    start = scenes[a]["start"]
    require(0 < end - start <= 60, "请缩短试映范围至 60 秒以内")
    return dict(
        revision=p["revision"],
        **({"burnSubtitles": True} if p.get("burnSubtitles") else {}),
        **({"generateBgm": True} if p.get("generateBgm") else {}),
        **({"sfxDensity": p["sfxDensity"]} if p.get("sfxDensity", "normal") != "normal" else {}),
        first=a,
        last=b,
        start=start,
        end=end,
        mode=body["mode"],
        ids=[s["id"] for s in scenes[a : b + 1]],
    )


def key_for(spec):
    return hashlib.sha256(json.dumps(spec, sort_keys=True).encode()).hexdigest()[:20]


def validate(p, key):
    require(re.fullmatch("[0-9a-f]{20}", key), "无效预演编号")
    spec = read(file("cache/trial-" + key + ".json"))
    require(spec == select(p, spec) and key == key_for(spec), "预演已过期")
    for s in p["scenes"][spec["first"] : spec["last"] + 1]:
        require(s["proof"] == board_proof(s), "分镜图已变化，请重新发布分镜")
    return spec


def ready(key):
    p = read()
    spec = validate(p, key)
    name = "cache/trial-" + key + ".mp4"
    result = dict(key=key, url=name if (root() / name).is_file() else None)
    receipt = root()/"cache"/(".trial-"+key+".json")
    if not result["url"] and receipt.is_file() and not receipt.is_symlink():
        import work_progress
        result["status"] = relay.status(read(receipt))
        result["progress"] = work_progress.trial_progress(p,spec,receipt.stat().st_mtime)
    return result


def request(body, dest):
    p = read()
    spec = select(p, body)
    key = key_for(spec)
    parts = p["scenes"][spec["first"] : spec["last"] + 1]
    fps = float(Fraction(p["fps"]))
    if body.get("layout"):
        curves = []
        for s in parts:
            n = round(s["end"] * fps) - round(s["start"] * fps)
            cam = s.get("camera")
            curves.append(
                dict(
                    keys=camera.curve(cam, n, fps) if cam else [[0, 1, 0, 0]],
                    aperture=camera.aperture(cam, n, fps) if cam else None,
                )
            )
        return dict(**spec, fps=fps, curves=curves)
    require(
        not any(s.get("need") and not s["assets"] for s in parts),
        "选中分镜仍缺素材，可先看走位",
    )
    cache = root() / "cache"
    save(spec, cache / ("trial-" + key + ".json"))
    result = ready(key)
    if not result["url"]:
        msg = trial_prompt(p, key)
        result.update(relay.explicit(dest, msg, cache, "trial-" + key))
    return result


def prepare(p, key):
    spec = validate(p, key)
    shots = p["scenes"][spec["first"] : spec["last"] + 1]
    return dict(p, scenes=shots, notes=[], trial=spec)


def produce(p, pl, key):
    from compose import composite, concat

    spec = p["trial"]
    fps = float(Fraction(p["fps"]))
    start = round(spec["start"] * fps) / fps
    seconds = round(spec["end"] * fps) / fps - start
    uid = uuid.uuid4().hex
    playlist = Path("cache") / (uid + ".txt")
    out = playlist.with_suffix(".mp4")
    try:
        concat(p, pl, playlist)
        sounds = [
            dict(s, time=max(0, s["time"] - start))
            for s in pl["sounds"]
            if s["time"] < start + seconds
        ]
        has_audio = composite(
            p, pl, playlist,
            "scale='min(iw,960)':'min(ih,960)':force_original_aspect_ratio=decrease:force_divisible_by=2",
            ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "17", "-preset",
             "veryfast", "-t", seconds, "-movflags", "+faststart", out],
            start=start, duration=seconds, sounds=sounds,
        )
        data = info(out)
        require(
            abs(data["duration"] - seconds) < max(0.1, 1.1 / fps)
            and data["audio"] == has_audio,
            "试映时长或音轨异常",
        )
        with Path(".update.lock").open("a") as guard:
            fcntl.flock(guard, fcntl.LOCK_EX)
            validate(read(), key)
            os.replace(out, "cache/trial-" + key + ".mp4")
        print("预演已就绪", key)
    finally:
        playlist.unlink(missing_ok=True)
        out.unlink(missing_ok=True)


def trial_prompt(p, key):
    msg = (
        f"请用 $sixultra-director 只制作项目 {json.dumps(str(root()), ensure_ascii=False)} 的分镜预演 {key}。"
        f"先核对 board 阶段、版本 {p['revision']} 和 cache/trial-{key}.json，过期、已完成或正在制作则停止。"
        "仅为选定范围准备逐镜动画与声音，保留锁定镜头及已有源码，"
        f"用 node render.mjs 项目路径 trial {key}，检查后停在分镜确认，不发布整片。"
    )
    msg += relay.narration_instruction(p) + strategy.instruction(p)
    msg += relay.subtitle_instruction(p) + relay.sound_instruction(p, "trial") + product.instruction(p, "trial")
    msg += miniature.instruction(p, "trial")
    return msg
