"""One transparent text strip per subtitle change, shared by proof, trial and review."""

import os
import re
import tempfile
from contextlib import contextmanager
from fractions import Fraction
from pathlib import Path

from director import digest, require


def font_path():
    for candidate in (
        os.environ.get("SIXULTRA_SUBTITLE_FONT"),
        "~/Library/Fonts/msyhbd.ttc",
        "/System/Library/Fonts/PingFang.ttc",
        "/System/Library/Fonts/Hiragino Sans GB.ttc",
        "/System/Library/Fonts/STHeiti Medium.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
        "/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf",
    ):
        if candidate and Path(candidate).expanduser().is_file():
            return Path(candidate).expanduser()
    raise ValueError("未找到中文字幕字体，请用 SIXULTRA_SUBTITLE_FONT 指定本地字体文件")


def signature(p):
    require(p.get("cues"), "没有可用字幕，请核对校对稿")
    return [p["cues"], p["width"], p["height"], p["fps"], digest([Path(__file__), font_path()])]


def lines_for(text, font, limit):
    # Preserve English words, decimal numbers and sentence punctuation when wrapping.
    text = " ".join(text.split())
    lines = []
    line = ""
    for token in re.findall(r"[a-zA-Z0-9]+(?:[.\-'][a-zA-Z0-9]+)*|.", text):
        for part in (token if font.getlength(token) > limit else [token]):
            if font.getlength(line + part) > limit and line.strip():
                tail = ""
                if part in "，。！？、：；…）》」,.!?:;)" and len(line) > 1:
                    line, tail = line[:-1], line[-1]
                lines.append(line.rstrip())
                line = tail
            line = (line + part).lstrip()
    if line:
        lines.append(line.rstrip())
    return lines


def events(cues, fps, first, last, font, limit):
    """Clip only after paginating. Starting a trial inside a cue must match the film."""
    changes = {0: ()}
    for i, cue in enumerate(cues):
        a, b = (round(cue[k] * fps) for k in ("start", "end"))
        if i + 1 < len(cues):
            b = min(b, round(cues[i + 1]["start"] * fps))
        if b <= first or a >= last or b <= a:
            continue
        lines = lines_for(cue["text"], font, limit)
        count = (len(lines) + 1) // 2
        for j in range(count):
            start = max(first, a + round((b - a) * j / count))
            end = min(last, a + round((b - a) * (j + 1) / count))
            if start < end:
                changes[start-first] = tuple(lines[2*j:2*j+2])
                changes[end-first] = ()
    return sorted(changes.items())


@contextmanager
def track(p, start=0, duration=None):
    if not p.get("burnSubtitles"):
        yield []
        return
    from PIL import Image, ImageDraw, ImageFont

    w, h = p["width"], p["height"]
    size = max(10, round(min(w * .055, h * .061)))
    line_height = round(1.38 * size)
    stroke = max(1, round(size * .065))
    path = font_path()
    index = 2 if path.name.startswith("NotoSansCJK") and path.suffix == ".ttc" else 0
    font = ImageFont.truetype(str(path), size, index=index)
    rate = Fraction(p["fps"])
    first = round(start * rate)
    last = round((start + duration if duration is not None else p["duration"]) * rate)
    entries = events(p["cues"], float(rate), first, last, font, w * .81)
    # Concat uses only local numbered files. No user text or paths enter a filter.
    with tempfile.TemporaryDirectory(prefix="captions-", dir="cache") as folder:
        manifest = ["ffconcat version 1.0"]
        end = last - first
        seen = {}
        entries = [(frame, lines) for frame, lines in entries if frame < end] + [(end, ())]
        for i, (frame, lines) in enumerate(entries):
            if lines not in seen:
                name = f"{len(seen)}.png"
                seen[lines] = name
                image = Image.new("RGBA", (w, 2 * line_height))
                draw = ImageDraw.Draw(image)
                for row, line in enumerate(reversed(lines)):
                    y = (1.5 - row) * line_height
                    x0, y0, x1, y1 = font.getbbox(line)
                    draw.text(((w-x1-x0)/2, y-(y0+y1)/2), line, font=font,
                              fill="white", stroke_width=stroke, stroke_fill=(8, 10, 14, 235))
                image.save(Path(folder) / name)
            manifest.extend([f"file {seen[lines]}", f"option framerate {rate}"])
            if frame < end:
                next_frame = entries[i+1][0]
                manifest.append(f"duration {float((next_frame-frame)/rate):.9f}")
        path = Path(folder) / "track.ffconcat"
        path.write_text("\n".join(manifest)+"\n", encoding="ascii")
        yield ["-f", "concat", "-safe", "0", "-i", path]
