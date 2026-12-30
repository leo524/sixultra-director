"""Level the music bed and spot effects against this take, before mastering."""
from collections import Counter
import math
import wave

from director import run, require

RATE = 12000
STAMP = "dialogue-stereo-1"


def db(samples):
    import numpy as np
    return 10 * math.log10(max(float(np.mean(samples**2)) if samples.size else 0, 1e-11))


def decode(path):
    import numpy as np
    return np.frombuffer(run(["ffmpeg", "-nostdin", "-v", "error", "-i", path, "-map", "0:a:0",
                              "-ar", RATE, "-ac", 2, "-f", "f32le", "-"]), dtype="<f4").reshape(-1, 2)


def active_level(data, percentile):
    import numpy as np
    size = min(len(data), RATE * 2 // 5)
    if not size:
        return None
    blocks = data[:len(data)//size*size].reshape(-1, size, 2)
    levels = 10 * np.log10(np.maximum(1e-11, (blocks**2).mean(axis=(1, 2))))
    active = levels[levels > max(-65, float(levels.max()) - 27)]
    return round(float(np.percentile(active, percentile)), 2) if active.size else None


def spot_level(cue):
    """Use the same 120 ms as opening_sound, including silence around short hits."""
    import numpy as np
    with wave.open(str(cue["file"]), "rb") as f:
        rate = f.getframerate()
        start = max(0, round((cue["offset"] - .04) * rate))
        end = round((cue["offset"] + .08) * rate)
        f.setpos(start)
        pcm = np.frombuffer(f.readframes(end-start), "<i2").astype(float) / 32768
        channels = f.getnchannels()
        # FFmpeg places a mono input in stereo at -3 dB per side.
        power = float(pcm @ pcm) / (rate * .12 * max(channels, 2))
        return 10 * math.log10(max(1e-11, power))


def bounded(value, low, high):
    return round(max(low, min(value, high)), 2)


def balance(p, sounds, music):
    """Mutate newly authored cues only. Keep their original gain for reproducibility."""
    if not sounds and not music:
        return {}
    dry = decode(p["video"]) if p["audio"] else None
    voice = active_level(dry, 70) if dry is not None else None
    result = dict(version=STAMP, sourceDb=voice)
    if music:
        bed = active_level(decode(music["file"]), 50)
        require(bed is not None, "配乐电平过低，请复核 audio/bgm.wav")
        target = voice - 12 if voice is not None else -20
        music["trimDb"] = bounded(target-bed, -36, 18)
        music["threshold"] = round(max(.001, min(.4, 10 ** ((voice-9)/20))), 6) if voice is not None else None
        result.update(bedDb=bed, bedTrimDb=music["trimDb"])
    levels = {}
    for e in sounds:
        if voice is None or e["gain"] < .025 or e.get("autoLevel") is False or "trimDb" in e:
            continue
        name = e["file"]
        if name not in levels:
            levels[name] = spot_level(e)
        t = e["peak"]
        local = db(dry[max(0, round((t-.04)*RATE)):round((t+.08)*RATE)])
        reference = max(voice-6, min(voice+3, local))
        margin = dict(key=6 if t < 5 else 8, main=11, detail=16)[e.get("tier", "key")]
        raw = levels[name] + 20 * math.log10(e["gain"])
        # Soft correction leaves authored accents, breaths and quieter details distinct.
        e["trimDb"] = bounded(.8 * (reference-margin-raw), -16, 10)
    return result


def effect_filter(cue):
    # Quiet lateral reflections, without splitting the audio graph per effect.
    # The coherent centre preserves the attack on mono speakers.
    space = ("haas=left_delay=11:right_delay=19:side_gain=0.13,"
             if cue.get("space") else "")
    pan = cue.get("pan", 0)
    gain = cue["gain"] * 10**(cue.get("trimDb", 0)/20)
    return ("aformat=sample_fmts=fltp:channel_layouts=stereo,"
            f"{space}pan=stereo|c0={math.sqrt(1-pan):.7f}*c0|c1={math.sqrt(1+pan):.7f}*c1,"
            f"volume={gain:.9g},adelay={round(cue['time']*1000)}:all=1")


def warnings(pl):
    cues = sorted((s for s in pl["sounds"] if s["gain"]), key=lambda s:s["peak"])
    if len(cues) >= 5:
        counts = Counter(s["file"] for s in cues)
        if max(counts.values()) >= len(cues) * .5:
            yield cues[0], "同一音效占至少一半。复听材质与层次，确认是否有意重复。"
        if all(not s.get("pan") for s in cues):
            def mono(path):
                with wave.open(str(path), "rb") as f:
                    return f.getnchannels() == 1
            if all(mono(path) for path in counts):
                yield cues[0], "独立音效全为居中单声道。检查能否按画面位置安排声像。"
    for left, mid, right in zip(cues, cues[1:], cues[2:]):
        if left["file"] == mid["file"] == right["file"] and right["peak"] - left["peak"] < 8:
            yield left, "短时间连续三次相同音效。复核是否符合连续操作或主题动机。"
            break


def compare_music(raw):
    """Compare post-duck music with active dialogue, in five-second intervals."""
    import numpy as np
    samples = np.frombuffer(raw, dtype="<f4").reshape(-1, 2)
    blocks = samples[:len(samples)//3200*3200].reshape(-1, 3200, 2)
    levels = 10 * np.log10(np.maximum(1e-11, (blocks**2).mean(axis=1)))
    if not len(levels):
        return {}
    gate = max(-55, np.percentile(levels[:, 0], 70) - 7)
    active = levels[:, 0] > gate
    if not active.any():
        return {}
    gap = levels[:, 1] - levels[:, 0]
    windows = []
    for start in range(0, len(gap), 12):
        chunk = slice(start, start + 12)
        if active[chunk].sum() >= 4:
            windows.append(dict(at=round(start*.4, 1), deltaDb=round(float(np.median(gap[chunk][active[chunk]])), 1)))
    return dict(medianDb=round(float(np.median(gap[active])), 1), windows=windows)
