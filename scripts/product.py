"""Product films: tie creative choices to verifiable shots and measure the actual composite."""
from fractions import Fraction
from statistics import mean
import wave

CATEGORY = "产品展示"
SLOTS = "产品钩子 核心差异 真实操作 关键反馈 场景验证 价值收束"
RATE, WIDTH, HEIGHT = 8, 64, 36
SAMPLE = f"fps={RATE},scale={WIDTH}:{HEIGHT}:flags=area,format=gray"


def enabled(p):
    return p.get("category") == CATEGORY and p.get("promoVersion") == 1


def instruction(p, task):
    if not enabled(p):
        return ""
    hints = {
        "analysis": "两案同源，分别写 promo，首图用不同动作体现产品独有能力。",
        "ideas": "核对 promo 与修订画面，保留未涉及方向。",
        "directed": "沿用选中 promo，给核心演示标 demo，记录动作交接、落定和阅读窗口。",
        "board": "同步核对受影响的 demo、beats 和接缝，保留锁定及无关镜头。",
        "trial": "仅在选区核对焦点交接、结果停留与声音落点。",
        "production": "先验证最难的交接，按 proof/product.json 逐段复核真实演示和声画节奏。",
        "review": "对照 proof/product.json 验证修改区及相邻接缝，不扩大修订范围。",
    }
    return "产品展示按 references/product.md 执行。" + hints[task]


def check_ideas(items):
    for item in items:
        spec = item.get("promo")
        if not isinstance(spec, dict) or spec.get("route") not in ("连续", "蒙太奇", "混合"):
            raise ValueError("产品提案 promo.route 请选择连续、蒙太奇或混合")
        for key in ("promise", "hook", "anchor"):
            if not isinstance(spec.get(key), str) or not spec[key].strip():
                raise ValueError("产品提案缺少 promo." + key)
    if items[0]["promo"]["hook"].strip() == items[1]["promo"]["hook"].strip():
        raise ValueError("请给两套产品提案设计不同的开场动作")


def number(value):
    return type(value) in (float, int) and 0 <= value < float("inf")


def check_board(p, resolve, *, approving=False):
    """Only hero demonstrations carry timing metadata. Other shots remain free-form."""
    sources = set() if p.get("audioOnly") else {p["video"]}
    sources.update(a["file"] for a in (p.get("proposal") or {}).get("assets", [])
                   if a["kind"] in ("image", "video"))
    sources.update(a["file"] for n in p.get("notes", []) for a in n.get("assets", [])
                   if a.get("kind") in ("image", "video"))
    found = False
    fps = float(Fraction(p["fps"]))
    for s in p["scenes"]:
        if "demo" not in s:
            continue
        found = True
        d, sid = s["demo"], s["id"]
        if not isinstance(d, dict) or d.get("sound") not in ("音效", "原声", "留白"):
            raise ValueError(f"{sid} 请指定 demo.sound 为音效、原声或留白")
        if d["sound"] == "原声" and not p["audio"]:
            raise ValueError(f"{sid} 原片没有音轨，请核对落点声音")
        src = d.get("source")
        if src == "待补" and s.get("need"):
            if approving:
                if not s.get("assets"):
                    raise ValueError(f"{sid} 请补充演示素材")
                for asset in s["assets"]:
                    resolve(asset["file"])
        elif isinstance(src, str) and src in sources | {a["file"] for a in s.get("assets", [])}:
            resolve(src)
        else:
            raise ValueError(f"{sid} demo.source 请引用本期原片、图像或视频快照、该镜附件，缺件请写待补和 need")
        land, hold = d.get("land"), d.get("hold")
        if not (number(land) and number(hold) and hold >= 1 / fps
                and land + hold <= s["end"] - s["start"] + 1e-6):
            raise ValueError(f"{sid} 演示结果落点和停留须在镜内，停留至少一帧")
        if not any(abs(t - land) <= .5 / fps for t, _ in s.get("beats", [])):
            raise ValueError(f"{sid} 请在 beats 标注演示结果落定的时刻")
    if not found:
        raise ValueError("产品分镜至少标注一处核心演示 demo，见 references/product.md")


def moments(p):
    for s in p["scenes"]:
        if d := s.get("demo"):
            at = s["start"] + d["land"]
            yield s, d, at, at + d["hold"]


def frames(p):
    fps = float(Fraction(p["fps"]))
    for s, _, at, end in moments(p):
        # Look just before and after landing, then in the middle and at the end of the hold.
        lo, hi = round(s["start"]*fps), round(s["end"]*fps)-1
        for frame in (round(at*fps)-1, round(at*fps), round(at*fps)+1,
                      round((at+end)*fps/2), round(end*fps)-1):
            yield max(lo, min(hi, frame))


def motion(raw):
    """Fraction of pixels with a significant luma change between adjacent samples."""
    stride = WIDTH * HEIGHT
    if not raw or len(raw) % stride:
        raise ValueError("产品片节奏采样不完整")
    prev = raw[:stride]
    out = []
    for i in range(stride, len(raw), stride):
        cur = raw[i:i+stride]
        out.append(round(sum(abs(a-b) >= 20 for a, b in zip(prev, cur)) / stride, 4))
        prev = cur
    return out


def levels(path):
    """Strongest 100 ms RMS per second of the proof mix, in dBFS, bounded memory."""
    import numpy as np
    out = []
    with wave.open(str(path), "rb") as w:
        rate = w.getframerate()
        while data := w.readframes(rate):
            a = np.frombuffer(data, dtype="<i2").reshape(-1, w.getnchannels())
            blocks = np.array_split(a.astype(float) / 32768, max(1, round(10 * len(a) / rate)))
            power = max(np.mean(block**2) for block in blocks)
            out.append(round(float(10*np.log10(max(1e-9, power))), 1))
    return out


def measure(p, pl, raw):
    changes = motion(raw)
    if abs((len(changes)+1)/RATE - p["duration"]) > max(.25, 1/float(Fraction(p["fps"]))):
        raise ValueError("产品片节奏采样与原片时长不符")
    flags, demos = [], []
    def flag(s, at, dim, message):
        flags.append(dict(sid=s["id"], at=round(at, 3), dimension=dim, message=message))

    # Use completed one-second windows for comparisons. A still result can be intentional.
    seconds = [round(mean(changes[i:i+RATE]), 4) for i in range(0, len(changes), RATE)]
    full = seconds[:len(changes)//RATE]
    if len(full) >= 8:
        ordered = sorted(full)
        if ordered[int(.9*len(full))] - ordered[int(.1*len(full))] < .035:
            flag(p["scenes"][0], 0, "剪辑节奏", "全片动静差异偏小，复看推进、停顿和高潮是否可辨。")
    quiet = 0
    for i, score in enumerate(changes):
        quiet = quiet + 1 if score < .005 else 0
        if quiet == 4*RATE:
            start = (i+1-quiet)/RATE
            scene = next(s for s in p["scenes"] if s["end"] > start)
            flag(scene, start, "动效质量", "合成画面连续约 4 秒变化极小，确认是阅读留白还是空等。")
    for s, d, at, end in moments(p):
        peaks = [e["peak"] for e in pl["sounds"] if e["sid"] == s["id"] and e["gain"] > 0]
        peak = min(peaks, key=lambda t: abs(t-at), default=None)
        error = None if peak is None else round((peak-at)*1000)
        # Exclude the cut/landing itself and the first frame after the reading window.
        window = changes[round(at*RATE):max(0, int(end*RATE)-1)]
        change = round(mean(window), 4) if window else None
        demos.append(dict(sid=s["id"], land=round(at, 3), until=round(end, 3),
                          sound=d["sound"], nearestPeakMs=error, holdMotion=change))
        if d["sound"] == "音效" and (error is None or abs(error) > 80):
            flag(s, at, "声音同步", "结果落定前后 80 毫秒内没有独立音效峰值，核对实际听感和动作帧。")
        if d["hold"] < .65 or (change is not None and change > .28):
            flag(s, at, "手机可读性", "结果停留偏短或画面仍在大幅运动，静音确认观众能看清变化。")
    return dict(signature=pl["signature"], sampleHz=RATE, motionBySecond=seconds,
                demos=demos, flags=flags)
