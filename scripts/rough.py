#!/usr/bin/env python3
"""Optional non-destructive rough cut before director.py init. Times in seconds unless suffixed."""

import argparse
import hashlib
import json
import re
import subprocess
import sys
import tempfile
import time
import uuid
import wave
from array import array
from fractions import Fraction
from pathlib import Path

sys.dont_write_bytecode = True
from director import SLOTS, info, parse_srt, probe, read, require, run, save, stamp


def identify(src):
    stat = src.stat()
    return {"path": str(src), "size": stat.st_size, "modified": stat.st_mtime_ns}


def transcript(src, model):
    import numpy as np
    from faster_whisper import WhisperModel

    voice = WhisperModel(
        model, device="cpu", compute_type="int8", local_files_only=True, cpu_threads=4
    )
    # Decode on the same clock as silence analysis and the actual edit.
    pcm = run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-i",
            src,
            "-map",
            "0:a:0",
            "-af",
            "aresample=16000:async=1:first_pts=0",
            "-ac",
            1,
            "-f",
            "f32le",
            "-",
        ]
    )
    parts, _ = voice.transcribe(
        np.frombuffer(pcm, dtype="<f4"), word_timestamps=True, beam_size=3
    )
    for p in parts:
        if not p.words:
            if p.text.strip():
                yield p.start, p.end, p.text.strip()
            continue
        group = []
        for word in p.words:
            if group and word.start - group[-1].end >= 0.55:
                yield (
                    group[0].start,
                    group[-1].end,
                    "".join(w.word for w in group).strip(),
                )
                group = []
            group.append(word)
        yield group[0].start, group[-1].end, "".join(w.word for w in group).strip()


def srt(path, cues):
    path.write_text(
        "".join(
            f"{i}\n{stamp(c['start'])} --> {stamp(c['end'])}\n{c['text']}\n\n"
            for i, c in enumerate(cues, 1)
        ),
        encoding="utf8",
    )


def silences(src, duration):
    result = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-nostats",
            "-i",
            str(src),
            "-map",
            "0:a:0",
            "-af",
            "aresample=48000:async=1:first_pts=0,silencedetect=n=-36dB:d=0.52",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        check=True,
    )
    start = None
    for kind, value in re.findall(
        r"silence_(start|end): ([-+\deE.]+)", result.stderr.decode(errors="replace")
    ):
        if kind == "start":
            start = max(0, float(value))
        elif start is not None:
            yield start, min(float(value), duration)
            start = None
    if start is not None:
        yield start, duration


def validate(cues, duration):
    prev = 0
    require(cues, "没有可用字幕，请提供同版 SRT 或校对识别结果")
    for i, c in enumerate(cues, 1):
        require(
            prev <= c["start"] < c["end"] <= duration + 0.001
            and c["text"].strip()
            and not re.search(r"\n\s*\n", c["text"]),
            f"字幕 {i} 为空、重叠或超出原片",
        )
        prev = c["end"]


def suggest(cues, duration, quiet, category):
    auto = category in ("口播", "资讯")
    cuts = []

    def add(a, b, reason, enabled=False):
        cuts.append(
            {
                "start": round(a, 6),
                "end": round(b, 6),
                "reason": reason,
                "enabled": enabled,
            }
        )

    prev = 0
    for i, cue in enumerate(cues + [{"start": duration, "end": duration}]):
        end = cue["start"]
        if end - prev >= 0.52:
            found = False
            for a, b in quiet:
                left = max(a, prev) + (0.17 if i else 0)
                right = min(b, end) - (0.17 if i < len(cues) else 0)
                if right - left >= 0.17:
                    add(left, right, "低音量停顿", auto)
                    found = True
            if not found:
                add(prev + 0.17, end - 0.17, "疑似换气或漏识别，需试听")
        prev = cue["end"]
    norm = lambda text: re.sub(r"[\W_]+", "", text).casefold()
    for i, c in enumerate(cues):
        text = norm(c["text"])
        if re.fullmatch(r"[嗯呃额唔啊]{1,4}|那个|然后|就是说|就是|这个", text):
            add(c["start"], c["end"], "疑似水词 · " + c["text"])
        elif (
            i
            and len(text) >= 3
            and text == norm(cues[i - 1]["text"])
            and c["start"] - cues[i - 1]["end"] < 1.2
        ):
            add(
                cues[i - 1]["start"],
                cues[i - 1]["end"],
                "重复前一句 · " + cues[i - 1]["text"],
            )
    return sorted(cuts, key=lambda c: c["start"])


def analyze(args, *, progress=None):
    root, src = args.project, args.source.resolve(strict=True)
    root.mkdir(parents=True, exist_ok=True)
    require(not any(root.iterdir()), "初剪需要独立空目录，不覆盖已有项目")
    media = info(src)
    require(media["audio"], "未找到口播音轨，请核对原片")
    video = next(
        s
        for s in probe(src)["streams"]
        if s["codec_type"] == "video" and not s["disposition"].get("attached_pic")
    )
    # A variable-rate phone clip may report a nonstandard average (e.g. 6016800/200591).
    # Sample its presentation timestamps at the nominal rate, without retiming audio.
    if Fraction(media["fps"]).denominator > 1001 and video["r_frame_rate"] != "0/0":
        nominal = Fraction(video["r_frame_rate"])
        if 1 <= nominal <= 120 and abs(nominal / Fraction(media["fps"]) - 1) < 0.02:
            media["fps"] = str(nominal)
    duration = media["duration"]
    rows = parse_srt(args.srt) if args.srt else transcript(src, args.model)
    cues = []
    for a, b, text in rows:
        # Whisper can return numpy scalars whose comparisons are not JSON booleans.
        a, b = float(a), float(b)
        if progress is not None:
            progress(b)
        require(b <= duration + 0.08, "字幕晚于片尾，请核对 SRT 版本")
        cues.append(
            {"start": round(a, 3), "end": round(min(duration, b), 3), "text": text}
        )
    validate(cues, duration)
    quiet = list(silences(src, duration))
    cuts = suggest(cues, duration, quiet, args.category)
    data = {
        "source": identify(src),
        "media": media,
        "category": args.category,
        "cuts": cuts,
        "cues": cues,
    }
    save(data, root / "original.json")
    save(data, root / "plan.json")
    srt(root / "original.srt", cues)
    print(
        f"{len(cues)} 条字幕，{len(cuts)} 处候选，默认剪去 {sum(c['enabled'] for c in cuts)} 处。校对 {root / 'plan.json'}"
    )


def timeline(plan):
    media = plan["media"]
    length = media["duration"]
    validate(plan["cues"], length)
    fps = Fraction(media["fps"])
    require(1 <= fps <= 120, "原片帧率异常")
    count = round(length * fps)
    require(count > 0, "原片不足一帧")
    us = lambda f: round(f * 1000000 / fps)
    frame = lambda t: min(count, round(t * fps))
    deleted = []
    for c in sorted(plan["cuts"], key=lambda x: x["start"]):
        require(type(c["enabled"]) is bool, "enabled 只能填 true 或 false")
        if not c["enabled"]:
            continue
        require(0 <= c["start"] < c["end"] <= length + 0.001, "剪点超出原片")
        a, b = frame(c["start"]), frame(c["end"])
        require(a < b, "剪点不足一帧")
        if deleted and deleted[-1][1] >= a:
            deleted[-1][1] = max(b, deleted[-1][1])
        else:
            deleted.append([a, b])
    clips, pos, dst = [], 0, 0
    for a, b in deleted + [[count, count]]:
        if a > pos:
            clips.append(
                {
                    "first": pos,
                    "stop": a,
                    "sourceUs": us(pos),
                    "targetUs": us(dst),
                    "durationUs": us(dst + a - pos) - us(dst),
                }
            )
            dst += a - pos
        pos = b
    require(clips, "不能剪掉整条视频")
    cues = []
    for i, c in enumerate(plan["cues"], 1):
        a, b = frame(c["start"]), frame(c["end"])
        require(a < b, f"字幕 {i} 不足一帧")
        if any(x <= a and b <= y for x, y in deleted):
            continue
        clip = next((k for k in clips if k["first"] <= a and b <= k["stop"]), None)
        require(clip, f"剪点穿过第 {i} 条字幕，请按原声拆句或校正字幕时码")
        offset = clip["targetUs"] - clip["sourceUs"]

        # Keep microseconds here. Rounding 5.366667 to 5.367 makes the
        # final text segment longer than the video in a Jianying draft.
        def for_time(t):
            if frame(t) == clip["first"]:
                return clip["targetUs"] / 1e6
            if frame(t) == clip["stop"]:
                return (clip["targetUs"] + clip["durationUs"]) / 1e6
            return (
                min(
                    clip["targetUs"] + clip["durationUs"],
                    max(clip["targetUs"], round(t * 1e6) + offset),
                )
                / 1e6
            )

        cues.append(
            {
                "start": for_time(c["start"]),
                "end": for_time(c["end"]),
                "text": c["text"].strip(),
                "original": i,
            }
        )
    validate(cues, us(dst) / 1e6)
    return {
        "fps": str(fps),
        "frames": dst,
        "durationUs": us(dst),
        "clips": clips,
        "cues": cues,
        "removedFrames": deleted,
        "source": plan["source"],
        "category": plan["category"],
    }


def cut_sound(src, tmp, tl):
    # Round absolute clip endpoints to samples to avoid cumulative drift.
    raw, audio = tmp / "source.pcm", tmp / "edit.wav"
    run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-i",
            src,
            "-map",
            "0:a:0",
            "-af",
            "aresample=48000:async=1:first_pts=0",
            "-ac",
            2,
            "-f",
            "s16le",
            raw,
        ]
    )
    with raw.open("rb") as source, wave.open(str(audio), "wb") as out:
        out.setparams((2, 2, 48000, 0, "NONE", "NONE"))
        for clip in tl["clips"]:
            start = clip["targetUs"]
            n = round((start + clip["durationUs"]) * 0.048) - round(start * 0.048)
            source.seek(round(clip["sourceUs"] * 0.048) * 4)
            fade = min(240, n // 2)
            for k in range(0, n, 48000):
                size = min(48000, n - k)
                buf = source.read(size * 4).ljust(size * 4, b"\0")
                if k < fade or k + size > n - fade:
                    samples = array("h", buf)
                    for j in list(range(max(0, fade - k))) + list(
                        range(max(0, n - fade - k), size)
                    ):
                        gain = min(j + k, n - 1 - j - k) / fade
                        for idx in (2 * j, 2 * j + 1):
                            samples[idx] = round(samples[idx] * gain)
                    buf = samples.tobytes()
                out.writeframesraw(buf)
    raw.unlink()
    return audio


def render(src, tmp, tl):
    sound = cut_sound(src, tmp, tl)
    expr = "+".join(f"between(n,{a},{b - 1})" for a, b in tl["removedFrames"]) or "0"
    graph = (
        f"fps={tl['fps']}:start_time=0,tpad=stop_mode=clone:stop_duration=1,"
        f"select='not({expr})',trim=end_frame={tl['frames']},setpts=N/FRAME_RATE/TB,"
        "scale=trunc(iw/2)*2:trunc(ih/2)*2"
    )
    file = tmp / "rough.mp4"
    run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-i",
            src,
            "-i",
            sound,
            "-map",
            "0:V:0",
            "-map",
            "1:a:0",
            "-vf",
            graph,
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "16",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            file,
        ]
    )
    sound.unlink()
    streams = probe(file)["streams"]
    require(int(streams[0]["nb_frames"]) == tl["frames"], "初剪画面帧数异常")
    require(
        all(
            abs(float(s["duration"]) - tl["durationUs"] / 1e6) < 0.045 for s in streams
        ),
        "音画时长不一致，请核查源片时间戳",
    )


def draft(src, out, tl, *, name=None):
    import pyJianYingDraft as jy

    media = info(src)
    material = jy.VideoMaterial(str(src))
    folder = jy.DraftFolder(str(out))
    name = name or "初剪-" + out.name
    script = folder.create_draft(
        name, media["width"], media["height"], fps=float(Fraction(tl["fps"]))
    )
    script.append_track(jy.TrackSpec(jy.TrackType.video, "原片切段"))
    script.append_track(jy.TrackSpec(jy.TrackType.text, "校对字幕"))
    for c in tl["clips"]:
        start, duration = c["sourceUs"], c["durationUs"]
        # MediaInfo rounds to milliseconds. Clamp only at the last source frame.
        length = min(duration, material.duration - start)
        require(
            length > 0 and duration - length <= 1e6 / float(Fraction(tl["fps"])) + 1000,
            "剪映读取的素材长度与原片不符",
        )
        script.add_segment(
            jy.VideoSegment(
                material,
                jy.Timerange(c["targetUs"], duration),
                source_timerange=jy.Timerange(start, length),
            )
        )
    for cue in tl["cues"]:
        a, b = [round(cue[key] * 1e6) for key in ("start", "end")]
        script.add_segment(
            jy.TextSegment(
                cue["text"],
                jy.Timerange(a, b - a),
                style=jy.TextStyle(
                    size=min(
                        5.6,
                        (70 if media["width"] < media["height"] else 94)
                        / max(
                            1, sum(0.59 if ord(ch) < 128 else 1 for ch in cue["text"])
                        ),
                    ),
                    align=1,
                    auto_wrapping=True,
                    max_line_width=0.92,
                ),
                clip_settings=jy.ClipSettings(transform_y=-0.75),
                border=jy.TextBorder(color=(0, 0, 0)),
            )
        )
    script.save()
    # Upstream ships constant template IDs. A second cut must be a new draft.
    path = out / name
    content = read(path / "draft_content.json")
    meta = read(path / "draft_meta_info.json")
    now = time.time_ns() // 1000
    content["id"] = str(uuid.uuid4()).upper()
    meta.update(
        draft_id=str(uuid.uuid4()).upper(),
        draft_name=name,
        tm_duration=tl["durationUs"],
        tm_draft_create=now,
        tm_draft_modified=now,
    )
    save(content, path / "draft_content.json")
    save(meta, path / "draft_meta_info.json")
    content = read(path / "draft_content.json")
    require(
        content["duration"] == tl["durationUs"]
        and any(v["path"] == str(src) for v in content["materials"]["videos"]),
        "草稿时长或原片引用校验失败",
    )
    tracks = {t["type"]: t["segments"] for t in content["tracks"]}
    require(
        len(tracks["video"]) == len(tl["clips"])
        and len(tracks["text"]) == len(tl["cues"]),
        "草稿轨道数量与时间轴不一致",
    )
    for s, c in zip(tracks["video"], tl["clips"]):
        require(
            s["source_timerange"]["start"] == c["sourceUs"]
            and s["target_timerange"]
            == {"start": c["targetUs"], "duration": c["durationUs"]},
            "草稿视频切点校验失败",
        )
    texts = {
        v["id"]: json.loads(v["content"])["text"] for v in content["materials"]["texts"]
    }
    for s, c in zip(tracks["text"], tl["cues"]):
        a, b = [round(c[key] * 1e6) for key in ("start", "end")]
        require(
            texts[s["material_id"]] == c["text"]
            and s["target_timerange"] == {"start": a, "duration": b - a},
            "草稿字幕校验失败",
        )
    return name


def review(out, tl):
    # Portable local review, without burning captions into the edits.
    data = json.dumps(tl["cues"], ensure_ascii=False).replace("<", "\\u003c")
    edits = json.dumps([c["targetUs"] / 1e6 for c in tl["clips"][1:]])
    page = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>初剪复核</title>
<style>body{background:#141617;color:#fbf9f2;margin:4vw;font:16px system-ui}
main{display:grid;grid-template-columns:3fr 2fr;gap:3vw}video{width:100%;max-height:65vh;background:#000}
aside{max-height:76vh;overflow:auto}button{background:#26292b;color:inherit;border:none;
padding:.7rem;margin:3px;text-align:left;font:inherit;border-radius:6px;cursor:pointer}
button:hover,button.active{color:#c0f386;background:#343d31}aside button{display:block;width:98%}
small{font:14px monospace;color:#99aca5;margin-right:1rem}p{color:#c0f386;font-size:1.3em}
@media(max-width:760px){main{display:block}aside{max-height:38vh}}</style>
<h2>初剪复核</h2><main><section><video id="v" controls playsinline src="rough.mp4"></video>
<p id="line"></p><div id="cuts">听接缝　</div></section><aside id="subs"></aside></main>
<script>const cues=DATA, edits=EDITS, video=document.querySelector('video');
function btn(parent,t,label,mark=''){let b=document.createElement('button'),m=document.createElement('small');
m.textContent=mark;b.append(m,label);b.onclick=()=>{video.currentTime=Math.max(0,t);video.play()};
document.getElementById(parent).append(b);return b}
edits.forEach(t=>btn('cuts',t-.8,t.toFixed(2)+' s'));
const rows=cues.map(c=>btn('subs',c.start,c.text,c.start.toFixed(2)));
let last=-2; video.ontimeupdate=()=>{const t=video.currentTime,i=cues.findIndex(c=>c.start<=t&&t<c.end);
if(i===last)return;rows[last]?.classList.remove('active');last=i;
document.getElementById('line').textContent=cues[i]?.text||'　';rows[i]?.classList.add('active');
if(i>=0&&!video.paused)document.getElementById('subs').scrollTop=rows[i].offsetTop-rows[0].offsetTop-65};
</script></html>"""
    (out / "review.html").write_text(
        page.replace("EDITS", edits).replace("DATA", data), encoding="utf8"
    )


def build(args):
    root = args.project.resolve()
    plan, original = read(root / "plan.json"), read(root / "original.json")
    src = Path(original["source"]["path"])
    require(
        identify(src) == original["source"] == plan["source"]
        and original["media"] == plan["media"],
        "原片已变化，请重新分析",
    )
    tl = timeline(plan)
    key = hashlib.sha256(
        json.dumps([1, plan], ensure_ascii=False, sort_keys=True).encode()
    ).hexdigest()[:12]
    out = root / ("cut-" + key)
    if not out.exists():
        with tempfile.TemporaryDirectory(dir=root) as workspace:
            tmp = Path(workspace)
            save(plan, tmp / "plan.json")
            save(tl, tmp / "timeline.json")
            srt(tmp / "rough.srt", tl["cues"])
            render(src, tmp, tl)
            review(tmp, tl)
            tmp.rename(out)
    require(
        read(out / "timeline.json") == tl
        and (out / "rough.mp4").is_file()
        and (out / "rough.srt").is_file(),
        "已有结果不完整，请保留并移走该版本后重新构建",
    )
    save(
        {
            "stage": "rough",
            "version": out.name,
            "category": tl["category"],
            "seconds": tl["durationUs"] / 1e6,
        },
        root / "rough.json",
    )
    print(
        f"{out}/review.html\n{len(tl['clips'])} 段视频 · {len(tl['cues'])} 条字幕 · "
        f"{tl['durationUs'] / 1e6:.3f} 秒，缩短 {plan['media']['duration'] - tl['durationUs'] / 1e6:.2f} 秒"
    )
    if args.draft:
        name = "初剪-" + out.name
        if not (out / name).exists():
            with tempfile.TemporaryDirectory(dir=root) as workspace:
                tmp = Path(workspace) / out.name
                tmp.mkdir()
                draft(src, tmp, tl)
                (tmp / name).rename(out / name)
        print("剪映草稿", out / name)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    commands = cli.add_subparsers(dest="action", required=True)
    scan = commands.add_parser("analyze")
    scan.add_argument("project", type=Path)
    scan.add_argument("source", type=Path)
    scan.add_argument("--srt", type=Path)
    scan.add_argument("--category", required=True, choices=SLOTS)
    scan.add_argument("--model", default="small")
    export = commands.add_parser("build")
    export.add_argument("project", type=Path)
    export.add_argument("--draft", action="store_true")
    args = cli.parse_args()
    (analyze if args.action == "analyze" else build)(args)


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as e:
        sys.exit((e.stderr or b"").decode(errors="replace")[-1500:] or str(e))
    except (ImportError, OSError, ValueError, KeyError) as e:
        sys.exit(str(e))
