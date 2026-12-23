"""Local word timing and speech-based cuts for the one-click talking-head path."""

import json
import re
import subprocess
from fractions import Fraction

import retakes
import rough
from director import info, probe, require, run, save


def detect(src):
    import numpy as np
    from faster_whisper.vad import VadOptions, get_speech_timestamps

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
            "1",
            "-f",
            "f32le",
            "-",
        ]
    )
    audio = np.frombuffer(pcm, dtype="<f4")
    spans = get_speech_timestamps(
        audio,
        VadOptions(
            threshold=0.44,
            min_speech_duration_ms=180,
            min_silence_duration_ms=280,
            speech_pad_ms=25,
        ),
    )
    require(spans, "没有找到足够清晰的人声，请检查原片音轨。")
    return audio, [(v["start"] / 16000, v["end"] / 16000) for v in spans]


def recognize(src, work, model="small", progress=None):
    from faster_whisper import WhisperModel

    audio, spans = detect(src)
    save(spans, work / "voice.json")
    voice = WhisperModel(
        model, device="cpu", compute_type="int8", local_files_only=True, cpu_threads=4
    )
    # Keep the original clock. Never let a long silence anchor the next word.
    groups = []
    for a, b in spans:
        if groups and a - groups[-1][1] < 0.9 and b - groups[-1][0] < 20:
            groups[-1][1] = b
        else:
            groups.append([a, b])
    words = []
    language = None
    for a, b in groups:
        lo = max(0, int((a - 0.20) * 16000))
        hi = int((b + 0.20) * 16000)
        rows, meta = voice.transcribe(
            audio[lo:hi],
            language=language,
            word_timestamps=True,
            beam_size=3,
            condition_on_previous_text=False,
            temperature=0.0,
            initial_prompt="以下是简体中文的正常口播。"
            if language in (None, "zh")
            else None,
        )
        if not language and meta.language_probability > 0.72:
            language = meta.language
        for row in rows:
            for w in row.words or []:
                if not w.word.strip():
                    continue
                start = round(max(0.0, float(w.start) + lo / 16000), 3)
                end = round(float(w.end) + lo / 16000, 3)
                words.append([start, end, w.word])
        if progress:
            progress(b)
        save(words, work / "words.json")
    require(words, "未识别到字幕，请检查原片音轨。")
    return spans, words, audio


PUNCT = "。，、：；？！.,!?;: "


def width(text):
    return sum(0.59 if ord(ch) < 128 else 1 for ch in text)


def quiet_edges(words, i, j, fps, audio):
    """Pick the quietest legal frame in each gap, without trimming retained words."""
    import numpy as np

    def edge(low, high):
        lo, hi = round(low * fps), round(high * fps)
        if hi < lo:
            return None

        def energy(frame):
            sample = round(frame * 16000 / fps)
            block = audio[max(0, sample - 80) : sample + 80]
            return float(np.mean(block**2)) if block.size else float("inf")

        return float(min(range(lo, hi + 1), key=energy) / fps)

    start, end = words[i][0], words[j - 1][1]
    prev = words[i - 1][1] if i else 0
    following = words[j][0] if j < len(words) else len(audio) / 16000
    a = edge(max(prev, start - 0.105), start)
    b = edge(max(end, following - 0.10), following)
    if a is None or b is None or b - a < 0.12:
        return None
    if (i and a <= words[i - 1][0]) or (j < len(words) and b >= words[j][1]):
        return None
    return a, b


def basic_cuts(words, align, offline):
    for i, (a, b, t) in enumerate(words):
        if i + 1 >= len(words):
            break
        if (
            re.fullmatch("[嗯呃额唔]{1,3}", retakes.clean(t))
            and b - a < 0.78
            and (not i or a - words[i - 1][1] > 0.16)
            and words[i + 1][0] - b > 0.08
        ):
            if point := align(i, i + 1):
                yield (*point, "独立语气词")
    if offline:
        for i, j in retakes.candidates(words):
            left = retakes.clean(retakes.text(words[i:j]))
            if (
                len(left) >= 5
                and words[j][0] - words[j - 1][1] > 0.15
                and retakes.proof(words, i, j)
                and retakes.clean(
                    retakes.text(words[j : j + len(left) + 1])
                ).startswith(left)
            ):
                if point := align(i, j):
                    yield (*point, "完整重录 · " + left[:42])


def inside_words(words):
    """Optional local ICU dictionary. Prefer a split between words to a split inside one."""
    js = """
const parts = JSON.parse(require("fs").readFileSync(0,"utf8"));
const s = new Intl.Segmenter("zh", {granularity: "word"});
const ends = new Set(Array.from(s.segment(parts.join("")), x=>x.index+x.segment.length));
let pos=0;
console.log(JSON.stringify(parts.flatMap((t,i)=>ends.has(pos+=t.length)?[]:[i])));
"""
    try:
        result = subprocess.run(
            ["node", "-e", js],
            input=json.dumps([t for _, _, t in words]),
            text=True,
            capture_output=True,
            timeout=6,
            check=True,
        )
        return set(json.loads(result.stdout))
    except (OSError, subprocess.SubprocessError, ValueError):
        return set()


def pack(words, start, end, limit, internal=()):
    # Global line breaking across the utterance with real token anchors. Reward
    # punctuation, normal reading duration and intact phrases / decimal numbers.
    n = len(words)
    best = [(float("inf"), None)] * n + [(0, None)]
    for i in reversed(range(n)):
        text = ""
        for j in range(i, n):
            a, b, t = words[j]
            text += t
            clean = text.strip(PUNCT)
            size = width(clean)
            if size > limit + 0.001:
                break
            if not clean:
                continue
            next_word = words[j + 1] if j + 1 < n else None
            finish = min(end, next_word[0] if next_word else end, b + 0.24)
            dur = finish - words[i][0]
            if dur < 0.05:
                continue
            cost = (
                2.5
                + ((size - limit * 0.76) / 3.5) ** 2
                + max(0, dur - 2.45) ** 2 * 4
                + max(0, 0.75 - dur) ** 2 * 32
            )
            if next_word:
                right = next_word[2].lstrip()
                gap = next_word[0] - b
                if text[-1] in PUNCT or gap > 0.16:
                    cost -= 3.5
                if gap > 0.08:
                    cost -= 1.1
                if re.search(r"\d多?$", clean) and right.startswith(
                    ("多", "亿", "万", "千", "百", "年", "月", "日", "天")
                ):
                    cost += 12
                if gap <= 0.08 and len(clean) > 1 and clean[-2] in "与和及":
                    cost += 3.5
                if j in internal:
                    cost += 8.5
                if re.search(r"[A-Za-z0-9]$|\d\.$", text) and re.match(
                    r"[0-9A-Za-z.%％]", right
                ):
                    cost += 60
                if re.search("[的和了或从对把让在与也就能而比都及被于个]", clean[-1]):
                    cost += 2.5
                if right.startswith(
                    ("的", "了", "、", "，", "。", "吗", "呢", "啊", "%", "％")
                ):
                    cost += 3
                if right.startswith(
                    (
                        "所以",
                        "但是",
                        "而且",
                        "我们",
                        "你们",
                        "如果",
                        "就是",
                        "因为",
                        "比如",
                        "现在",
                        "这个",
                        "怎么",
                        "这就",
                        "还有",
                    )
                ):
                    cost -= 1.8
            total = cost + best[j + 1][0]
            if total < best[i][0]:
                best[i] = (total, (j + 1, finish, clean))
    i = 0
    while i < n:
        choice = best[i][1]
        if choice:
            j, b, t = choice
        else:
            # Very long indivisible Latin tokens stay intact, with a smaller font.
            j = i + 1
            b = min(end, words[i][1] + 0.1, words[j][0] if j < n else end)
            t = words[i][2].strip(PUNCT)
        a = max(start, words[i][0])
        if t and b - a > 0.04:
            yield dict(start=round(a, 3), end=round(b, 3), text=t)
        i = j


def video_info(src):
    media = info(src)
    fps = Fraction(media["fps"])
    if fps.denominator > 1001:
        video = next(
            z
            for z in probe(src)["streams"]
            if z["codec_type"] == "video" and not z["disposition"].get("attached_pic")
        )
        if video["r_frame_rate"] != "0/0":
            rate = Fraction(video["r_frame_rate"])
            if 1 <= rate <= 120 and abs(rate / fps - 1) < 0.02:
                fps = rate
                media["fps"] = str(fps)
    return media


def make_plan(src, spans, words, media, edits, *, keep_pauses=(), breaks=()):
    length = media["duration"]
    fps = Fraction(media["fps"])
    cuts = []
    for (_, left), (right, _) in zip([(0, 0)] + spans, spans + [(length, length)]):
        if right - left >= 0.55 and not any(left < b and a < right for a, b in keep_pauses):
            cuts.append(
                (
                    left + 0.14 if left else 0,
                    right - 0.12 if right < length else length,
                    "无人声停顿",
                )
            )
    cuts.extend(edits)
    # Resolve touching or overlapping suggestions before mapping captions.
    merged = []
    for a, b, reason in sorted(cuts):
        x = max(0, round(a * fps))
        y = min(round(length * fps), round(b * fps))
        if y <= x:
            continue
        if merged and (
            x <= merged[-1][1]
            or (
                x - merged[-1][1] <= round(0.12 * fps)
                and not any(
                    merged[-1][1] <= (s + (e - s) * 0.45) * fps < x for s, e, _ in words
                )
            )
        ):
            merged[-1][1] = max(y, merged[-1][1])
            if reason not in merged[-1][2]:
                merged[-1][2] += " / " + reason
        else:
            merged.append([x, y, reason])
    intervals = [
        dict(
            start=round(float(x / fps), 6),
            end=min(length, round(float(y / fps), 6)),
            reason=r,
            enabled=True,
        )
        for x, y, r in merged
    ]
    cues = []
    internal = inside_words(words)
    start = 0
    ratio = media["width"] / media["height"]
    limit = 10 if ratio < 0.65 else 12 if ratio < 1 else 16
    for cut in intervals + [dict(start=length, end=length)]:
        end = cut["start"]
        chunk = []
        no_break = set()
        for index, (a, b, t) in enumerate(words):
            if not start <= a + (b - a) * 0.45 < end:
                continue
            a = max(start, a)
            b = min(end, b)
            if chunk and index in breaks:
                cues.extend(pack(chunk, start, a, limit, no_break))
                chunk, no_break = [], set()
            if chunk and a - chunk[-1][0] < 0.04:
                chunk[-1][1] = max(chunk[-1][1], b)
                chunk[-1][2] += t
            else:
                chunk.append([a, b, t])
            if index in internal:
                no_break.add(len(chunk) - 1)
            else:
                no_break.discard(len(chunk) - 1)
        if chunk:
            for cue in pack(chunk, start, end, limit, no_break):
                if round(cue["end"] * fps) > round(cue["start"] * fps):
                    cues.append(cue)
        start = cut["end"]
    return dict(
        source=rough.identify(src),
        media=media,
        category="口播",
        cuts=intervals,
        cues=cues,
    )


def analyze(src, work, model, progress, notify):
    work.mkdir()
    spans, words, audio = recognize(src, work, model, progress)
    media = video_info(src)
    fps = Fraction(media["fps"])

    def align(i, j):
        return quiet_edges(words, i, j, fps, audio)

    corrected, edits, report = retakes.review(words, align, notify)
    edits.extend(basic_cuts(words, align, report["mode"] == "basic"))
    notify("cutting")
    plan = make_plan(src, spans, corrected, media, edits)
    save(report, work / "editorial.json")
    summary = dict(
        mode=report["mode"],
        retakes=sum("重录" in r for _, _, r in edits),
        fixes=len(report["fixes"]),
        rounds=max(0, len(report["rounds"]) - 1),
        flagged=report["flagged"],
    )
    return plan, summary


def review_points(summary, timeline):
    """Display times in the generated draft, keeping analysis on the source clock."""
    points = []
    for flag in summary["flagged"]:
        t = round(flag["at"] * 1e6)
        for clip in timeline["clips"]:
            delta = t - clip["sourceUs"]
            if 0 <= delta < clip["durationUs"]:
                seconds = (clip["targetUs"] + delta) // 1000000
                points.append(
                    dict(
                        time=f"{seconds // 60:02d}:{seconds % 60:02d}",
                        text=flag["text"][:36],
                    )
                )
                break
    return dict(summary, flagged=len(points), points=points)
