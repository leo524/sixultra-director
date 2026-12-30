"""Cache isolated transparent shots. Revisions reuse locked renders; publish only after QA."""

import sys

sys.dont_write_bytecode = True
import array
import hashlib
import json
import os
import re
import shutil
import subprocess
import uuid
import wave
from fractions import Fraction
from pathlib import Path

import camera
import audit
import product
import subtitles
import work_progress
import soundtrack
from director import active, digest, edit, file, info, pending, read, require, review_scope, run, save


def ff(*args):
    return run(["ffmpeg", "-nostdin", "-v", "error", "-y", *args])


def peak(path):
    with wave.open(str(path), "rb") as w:
        require(w.getsampwidth() == 2 and w.getnframes() > 0, "请使用非静音 PCM16 WAV")
        a = array.array("h", w.readframes(w.getnframes()))
        i = max(range(len(a)), key=lambda i: abs(a[i]))
        require(a[i] != 0, "音效静音")
        return (
            i // w.getnchannels() / w.getframerate(),
            w.getnframes() / w.getframerate(),
        )


# Layers stay reusable when only the soundtrack changes. A single project bed
# spans every scene. Its identity is included in the proof and published version.
def music_bed(p):
    if not p.get("generateBgm"):
        return None
    name = "audio/bgm.wav"
    require(Path(name).is_file(), "已开启背景音乐，请先用 Sound 生成原创配乐并放入 audio/bgm.wav")
    wav = file(name)
    with wave.open(str(wav), "rb") as stream:
        require(stream.getsampwidth() == 2 and stream.getnchannels() in (1, 2)
                and stream.getnframes() > 0, "配乐需为非静音单声道或立体声 PCM16 WAV")
        length = stream.getnframes() / stream.getframerate()
        audible = False
        while chunk := stream.readframes(65536):
            if any(chunk):
                audible = True
                break
        require(audible, "背景音乐静音")
    return dict(file=name, digest=digest([wav]), duration=length)


def plan(p, batch=None):
    require(p["stage"] in ("production", "review") or (p["stage"]=="board" and p.get("trial")), "请在工作台确认分镜")
    fps = float(Fraction(p["fps"]))
    music = None if batch else music_bed(p)
    density = p.get("sfxDensity", "normal")
    jobs = []
    timeline = []
    sounds = []
    authored = []
    old = active(p)
    scope = review_scope(p)
    changes = set().union(*scope["targets"].values())
    if batch is not None:
        require(p["stage"]=="production" and not old and isinstance(batch,list) and 1<=len(batch)<=6
                and all(isinstance(i,str) and re.fullmatch("[a-zA-Z0-9_-]{1,40}",i) for i in batch)
                and len(set(batch))==len(batch)
                and set(batch)<={s["id"] for s in p["scenes"] if s["kind"]!="纯口播"}, "预渲染镜头无效")
    for idx,s in enumerate(p["scenes"]):
        sid = s["id"]
        if batch and sid not in batch:
            continue
        d = Path("shots") / sid
        n = round(s["end"] * fps) - round(s["start"] * fps)
        require(n > 0, "分镜时长不足一帧")
        if old and (s["locked"] or (changes and sid not in changes)):
            part = next(x for x in old["timeline"] if x["sid"] == sid)
            timeline.append(part)
            sounds.extend(part["sounds"])
            continue
        html = d / "index.html"
        mov = d / "layer.mov"
        audio = d / "sounds.json"
        kind = s["kind"]
        # An explicit review overlay preserves the approved board and older versions.
        sticker = d / "sticker.html"
        if sticker.is_file():
            require(kind == "纯口播" and not html.exists() and not mov.exists(),
                    "sticker.html 只用于给原纯口播补贴片，不可与其他图层混用 " + sid)
            kind, html = "口播贴片", sticker
        if kind != "纯口播":
            require(
                html.is_file() != mov.is_file(),
                f"{sid} 需要 index.html 或 layer.mov 二选一",
            )
        files = [
            f
            for f in d.rglob("*")
            if f.is_file() and not f.name.startswith(".") and f != d / "camera.json"
        ]
        source = (
            "original"
            if kind == "纯口播"
            else ("html" if html.is_file() else "movie")
        )
        override = d / "camera.json"
        framing = read(override) if override.is_file() else s.get("camera")
        require(not p.get("audioOnly") or not framing, "纯音频项目没有原片可供运镜")
        win = camera.aperture(framing, n, fps) if framing else None
        stencil = ""
        if win:
            require(source == "html", "窗口须用独立 HTML Canvas 图层")
            previous_scene = (p["scenes"][idx-1] if batch and idx else
                              timeline[-1] if timeline else {})
            continuation = (kind == "口播贴片" and previous_scene
                            and camera.continues(previous_scene.get("camera",{}).get("window"),framing["window"]))
            if not timeline and p.get("trial",{}).get("first") and kind=="口播贴片":
                previous=read()["scenes"][p["trial"]["first"]-1]
                continuation=camera.continues(previous.get("camera",{}).get("window"),framing["window"])
            require(continuation or (win["mode"] in ("feather", "surround")) == (kind == "口播贴片"),
                    "贴片须用羽化或沿用上一镜的同屏窗口")
            stencil = json.dumps(win,sort_keys=True) + digest([Path(__file__).with_name('window.cjs')])
        # Equal basenames under different asset subfolders can change which
        # resource the HTML loads. Keep flat legacy keys for existing projects.
        paths = sorted(str(f.relative_to(d)) for f in files)
        tree = json.dumps(paths) if any("/" in name for name in paths) else ""
        key = hashlib.sha256(
            (str((n, p["width"], p["height"], fps, source)) + digest(files) + tree + stencil).encode()
        ).hexdigest()
        layer = "cache/" + key + ".mov"
        if batch:
            # Only transparent frames, in a private snapshot. Full planning
            # will check continuity, audio, captions and scope on the live project.
            require(source=="html","预渲染只支持 HTML 镜头")
            cache = os.environ.get("SIXULTRA_BATCH_CACHE")
            if not cache or not (Path(cache)/Path(layer).name).is_file():
                jobs.append(dict(html=str(html), key=key, frames=n, aperture=win))
            continue
        items = []
        for cue in read(audio) if audio.exists() else []:
            # Untagged cues in existing shots remain essential. Never drop
            # a product result, opening accent or other required sync point.
            tier = cue.get("tier", "key")
            require(tier in ("key", "main", "detail"), "未知音效层级 " + sid)
            if (tier == "detail" and density != "high") or (tier == "main" and density == "low"):
                continue
            wav = d / cue["file"]
            require(wav.resolve().is_relative_to(d.resolve()), "音效路径无效")
            offset, length = peak(wav)
            with wave.open(str(wav), "rb") as stream:
                mono = stream.getnchannels() == 1
            space = cue.get("space", tier != "detail" and length >= .07)
            require(type(space) is bool, "空间感须为布尔值 " + sid)
            at = float(cue["at"])
            gain = float(cue.get("gain", 0.18))
            pan = cue.get("pan", 0)
            require(type(pan) in (int, float) and -.85 <= pan <= .85, "声像应在 -0.85 到 0.85 之间 " + sid)
            require(type(cue.get("autoLevel", True)) is bool, "自动电平须为布尔值 " + sid)
            require(
                0 <= gain <= 1
                and offset <= at < s["end"] - s["start"]
                and at - offset + length <= s["end"] - s["start"] + 0.001,
                "音效超出场景或增益越界 " + sid,
            )
            cache = "cache/" + digest([wav]) + ".wav"
            if not Path(cache).exists():
                shutil.copyfile(wav, cache)
            items.append(
                dict(
                    file=cache,
                    time=s["start"] + at - offset,
                    peak=s["start"] + at,
                    offset=offset,
                    gain=gain, tier=tier, pan=pan, space=mono and space, autoLevel=cue.get("autoLevel", True),
                    sid=sid,
                )
            )
        sounds.extend(items)
        authored.extend(items)
        if not Path(layer).exists():
            if source == "html":
                jobs.append(dict(html=str(html), key=key, frames=n, aperture=win))
            else:
                tmp = layer + ".tmp.mov"
                if source == "movie":
                    meta = info(mov)
                    require(
                        (meta["width"], meta["height"]) == (p["width"], p["height"])
                        and abs(meta["duration"] - n / fps) < 1.1 / fps,
                        "图层尺寸或时长不匹配",
                    )
                    opts = [
                        "-i",
                        mov,
                        "-vf",
                        f"fps={p['fps']},tpad=stop_mode=clone:stop_duration=0.15",
                    ]
                else:
                    opts = [
                        "-f",
                        "lavfi",
                        "-i",
                        f"color=c=black@0:s={p['width']}x{p['height']}:r={p['fps']},format=rgba",
                    ]
                ff(
                    *opts,
                    "-frames:v",
                    n,
                    "-an",
                    "-c:v",
                    "qtrle",
                    "-pix_fmt",
                    "argb",
                    tmp,
                )
                os.replace(tmp, layer)
        part = dict(sid=sid, key=key, file=layer, frames=n, sounds=items)
        if kind != s["kind"]:
            part["kind"] = kind
        if framing is not None:
            camera.curve(framing, n, fps)
            part["camera"] = framing
            part["key"] = hashlib.sha256(
                (key + json.dumps(framing, sort_keys=True)).encode()
            ).hexdigest()
        timeline.append(part)
    if batch:
        return dict(jobs=jobs, production=False, **{k:p[k] for k in ("revision","width","height","fps")})
    changed = [v["sid"] for v in timeline if not old or old["hashes"][v["sid"]] != v["key"]]
    if old and pending(p):
        require(set(changed) <= changes, "发现范围外变更")
    # Keep an approved music mix during unrelated revisions, including legacy projects.
    previous = (old or {}).get("music")
    reuse = music and previous and previous.get("digest") == music["digest"]
    if reuse:
        music = previous
    balance = soundtrack.balance(p, authored, None if reuse else music)
    signature_data = [timeline, scope] if scope["batch"] else timeline
    if product.enabled(p):
        signature_data = [signature_data, p["promoVersion"], [s.get("demo") for s in p["scenes"]]]
    if p.get("burnSubtitles"):
        signature_data = [signature_data, subtitles.signature(p)]
    if sounds or music:
        signature_data = [signature_data, soundtrack.STAMP]
    if music or density != "normal":
        signature_data = [signature_data, music, density]
    sig = hashlib.sha256(json.dumps(signature_data, sort_keys=True).encode()).hexdigest()
    return dict(
        jobs=jobs, production=p["stage"] == "production",
        timeline=timeline,
        sounds=sounds, music=music, balance=balance,
        signature=sig, scope=scope, changed=changed,
        **{k: p[k] for k in ["revision", "width", "height", "fps"]},
    )


def concat(p, plan, playlist="cache/all.txt"):
    lines = []
    for part in plan["timeline"]:
        f = file(part["file"])
        lines.append("file '" + f.name + "'")
        require(
            abs(info(f)["duration"] * float(Fraction(p["fps"])) - part["frames"]) < 1,
            "缓存帧数异常 " + part["sid"],
        )
    Path(playlist).write_text("\n".join(lines) + "\n")


def check_layers(p, pl):
    # Low-resolution alpha sweep catches accidentally opaque stickers and invisible layers.
    report = []
    for s, part in zip(p["scenes"], pl["timeline"]):
        kind = part.get("kind", s["kind"])
        if kind == "纯口播":
            continue
        raw = ff(
            "-i",
            part["file"],
            "-vf",
            "alphaextract,scale=80:45",
            "-pix_fmt",
            "gray",
            "-f",
            "rawvideo",
            "-",
        )
        sizes = [sum(raw[i : i + 3600]) / 918000 for i in range(0, len(raw), 3600)]
        require(sizes and max(sizes) > 0.0005, "整段没有可见像素 " + s["id"])
        if p.get("audioOnly"):
            require(min(sizes) >= .985, "纯音频项目须覆盖整幅画面，请检查透明区域 " + s["id"])
        if kind == "口播贴片":
            require(max(sizes) < 0.985, "贴片出现整屏不透明底色 " + s["id"])
        longest=empty=0
        for alpha in sizes:
            empty=empty+1 if alpha<.0005 else 0
            longest=max(longest,empty)
        report.append(dict(id=s["id"], sampled=len(sizes), maxAlphaCoverage=max(sizes),longestEmpty=longest))
    save(report, "proof/layers.json")


def check_movie(path, audio):
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-nostats",
        "-i",
        path,
        "-vf",
        "blackdetect=d=0.30:pix_th=0.035:pic_th=0.99",
    ]
    if audio:
        cmd += ["-af", "ebur128"]
    log = subprocess.run(
        cmd + ["-f", "null", "-"], capture_output=True, check=True
    ).stderr.decode(errors="replace")
    levels = re.findall(r"I:\s*(-?[\d.]+) LUFS", log)
    black = [v for v in log.splitlines() if "black_start:" in v]
    save(
        dict(black=black, lufs=float(levels[-1]) if levels else None),
        "proof/output.json",
    )
    require(not black, "发现持续黑屏，检查 proof/output.json")


def opening_pixels(playlist="cache/all.txt"):
    # Use the actual layers across cuts, including review overrides and locked shots.
    try:
        return ff(
            "-f", "concat", "-safe", "1", "-t", "5", "-i", playlist,
            "-vf", "fps=4,scale=64:36:flags=area,format=gbrap,premultiply=inplace=1",
            "-pix_fmt", "rgba", "-f", "rawvideo", "-",
        )
    except subprocess.CalledProcessError as exc:
        if b"premultiply" not in (exc.stderr or b""):
            raise
        print("本机 FFmpeg 不支持透明层变化检测，按分镜和连续画面人工复核前五秒。")
        return None


def proof(p, pl):
    save(dict(**pl["scope"], changed=pl["changed"], signature=pl["signature"]), "proof/changes.json")
    check_layers(p, pl)
    if p.get("category") == "口播" and not p.get("audioOnly"):
        save(camera.rhythm(p, pl["timeline"]), "proof/camera.json")
    # Source contact sheets include each spoken onset, action, measured SFX peak and a reading pose.
    times = set(c["start"] for c in p["cues"])
    times.update(t / 2 for t in range(11) if t / 2 <= p["duration"])
    for s, part in zip(p["scenes"], pl["timeline"]):
        times.update(
            [
                s["start"] + 0.06,
                (s["start"] + s["end"]) / 2,
                max(s["start"], s["end"] - 0.25),
            ]
        )
        times.update(s["start"] + v[0] for v in s.get("beats", []))
        times.update(s["start"] + v[0] for v in part.get("camera", {}).get("keys", []))
        for name in ("enter","leave"):
            span = part.get("camera",{}).get("window",{}).get(name)
            if span:
                times.update(s["start"]+t for t in (*span,sum(span)/2))
    times.update(i["peak"] for i in pl["sounds"])
    fps = float(Fraction(p["fps"]))
    # Include both sides of a cut and the exact aperture motion frames.
    boundaries = set()
    for s, part in zip(p["scenes"], pl["timeline"]):
        start = round(s["start"]*fps)
        boundaries.update([start,start+part["frames"]-1])
        camera_spec = part.get("camera")
        if camera_spec:
            curve = camera.curve(camera_spec,part["frames"],fps)
            for a,b in zip(curve,curve[1:]):
                if a[1:] != b[1:]:
                    boundaries.update(start+i for i in (a[0],(a[0]+b[0])//2,b[0]))
    if product.enabled(p):
        boundaries.update(product.frames(p))
    frames = sorted(boundaries |
        {min(round(p["duration"] * fps) - 1, round(t * fps)) for t in times}
    )
    save(
        {
            "fps": p["fps"],
            "frames": frames,
            "sfx": pl["sounds"],
            "sfxDensity": p.get("sfxDensity", "normal"),
            "music": pl.get("music"),
            "balance": pl.get("balance"),
            "signature": pl["signature"],
        },
        "proof/beats.json",
    )
    report = audit.audit(p, pl, frames, read("proof/layers.json"), opening_pixels(),
                         opening_sound(p, pl))
    for cue, message in soundtrack.warnings(pl):
        report["flags"].append(dict(dimension=audit.DIMENSIONS[5], sid=cue["sid"],
                                    at=cue["peak"], message=message))
    if p["audio"] and pl.get("music"):
        args, filters, _ = mix(p, dict(sounds=[], music=pl["music"]), 1, monitor=True)
        raw = ff("-i", p["video"], *args, "-filter_complex", ";".join(filters),
                 "-map", "[a]", "-ar", 8000, "-f", "f32le", "-")
        check = report["musicCheck"] = soundtrack.compare_music(raw)
        for limit, label in ((-22, "过轻"), (-9, "可能遮盖原声")):
            for row in check.get("windows", []):
                delta, t = row["deltaDb"], row["at"]
                if (delta < limit if limit == -22 else delta > limit):
                    scene = next((s for s in p["scenes"] if s["end"] > t), p["scenes"][-1])
                    report["flags"].append(dict(dimension=audit.DIMENSIONS[5], sid=scene["id"], at=t,
                        message=f"配乐相对原声 {delta:g} dB，{label}，复听此段并核对留白意图。"))
                    break
    # Limit expression depth for long timelines without dropping cue points.
    terms = [f"eq(n\\,{v})" for v in frames]
    selected = "+".join("("+ "+".join(terms[i:i+20]) +")" for i in range(0,len(terms),20))
    pulse = composite(
        p, pl, "cache/all.txt",
        f"select={selected},scale=360:-2,tile=4x5:padding=3:color=0x252525",
        ["-fps_mode", "vfr", "-q:v", "2", "proof/" + pl["signature"][:10] + "-%03d.jpg"],
        sheet=True,
    )
    # Refresh the actual preview soundtrack at the same gain and timing as the final mix.
    if p["audio"] or pl["sounds"] or pl.get("music"):
        master = desktop_master(p,pl,create=True)
        if master:
            ff("-i",master,"-map","0:a:0","-c:a","pcm_s16le","proof/listen.wav")
        else:
            args, filters, _ = mix(p, pl, 1)
            ff("-i",p["video"],*args,"-filter_complex",";".join(filters),
               "-map","[a]","-c:a","pcm_s16le","proof/listen.wav")
    if product.enabled(p):
        study = product.measure(p, pl, pulse)
        study["direction"] = p["ideas"][p["selected"]]["promo"]
        study["audioDb"] = product.levels("proof/listen.wav") if p["audio"] or pl["sounds"] or pl.get("music") else []
        save(study, "proof/product.json")
        report["flags"].extend(study["flags"])
        report["product"] = {k: study[k] for k in ("motionBySecond", "audioDb", "demos")}
    save(report, "proof/audit.json")
    print("抽帧完成，复核录音与图像后填写 proof/qa.json", pl["signature"])


def opening_sound(p, pl, destination=Path("proof/opening-ab.wav")):
    """Compare mono stems before mastering. Use the same timing and gain as the edit."""
    end = min(5, p["duration"])
    cues = [e for e in pl["sounds"] if e["gain"] > 0 and e["time"] < end]
    if not p["audio"] or not cues:
        destination.unlink(missing_ok=True)
        return []

    import numpy as np

    rate = 48000
    n = round(end * rate)
    def mono(*args):
        raw = ff(*args, "-t", end, "-ac", 1, "-ar", rate, "-f", "f32le", "-")
        data = np.frombuffer(raw, dtype="<f4")[:n]
        return np.pad(data, (0, n - len(data)))

    dry = mono("-i", p["video"], "-map", "0:a:0")
    args, filters, _ = mix(dict(duration=end, audio=False), dict(sounds=cues), 0, master=False)
    fx = mono(*args, "-filter_complex", ";".join(filters), "-map", "[a]")
    ab = np.concatenate((dry, np.zeros(rate // 2), dry + fx))
    ab *= 0.95 / max(1, np.max(np.abs(ab)))
    with wave.open(str(destination), "wb") as out:
        out.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        out.writeframes((ab * 32767).round().astype("<i2").tobytes())

    levels = []
    for t in sorted(e["peak"] for e in cues if 0 <= e["peak"] < end):
        window = slice(max(0, round((t - .04) * rate)), round((t + .08) * rate))
        base, hit = (np.mean(track[window] ** 2) for track in (dry, fx))
        # A pause in the source has no meaningful masking level.
        db = None if base < 1e-5 else round(float(10 * np.log10(max(hit, 1e-12) / base)), 1)
        levels.append(dict(at=t, deltaDb=db))
    return levels


def mix(p, pl, offset, *, master=True, start=0, monitor=False):
    args = []
    filters = []
    tracks = []
    if p["audio"]:
        filters.append("[0:a:0]aformat=sample_fmts=fltp:channel_layouts=stereo[source]")
        tracks.append("[source]")
    for j, e in enumerate(pl["sounds"]):
        args += ["-i", e["file"]]
        filters.append(f"[{j + offset}:a]{soundtrack.effect_filter(e)}[s{j}]")
        tracks.append(f"[s{j}]")

    music = pl.get("music") if p.get("generateBgm") else None
    if music:
        # Trim before mixing, including non-zero trial offsets. Keep fades
        # on the film boundaries, not at each scene or preview boundary.
        length = p["duration"]
        full = p.get("durationFull", start + length)
        fade = min(1.2, full / 4)
        args += ["-stream_loop", "-1", "-ss", start % music["duration"], "-t", length, "-i", music["file"]]
        idx = offset + len(pl["sounds"])
        filters.append(f"[{idx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,"
                       f"volume={music.get('trimDb', 0)}dB,asetpts=PTS-STARTPTS+{start}/TB,"
                       f"afade=t=in:d={min(.25,fade)},afade=t=out:st={full-fade}:d={fade},"
                       "asetpts=PTS-STARTPTS[bed]")
        if p["audio"] and music.get("threshold", .025) is not None:
            # The dialogue key is scaled to this recording. Keep legacy review settings.
            key = (f"threshold={music['threshold']}:ratio=1.4:attack=22:release=380"
                   if "threshold" in music else "threshold=0.025:ratio=4:attack=15:release=300")
            filters.extend(["[source]asplit=2[original][dry]",
                            f"[dry]apad,atrim=duration={length}[voice]",
                            f"[bed][voice]sidechaincompress={key}[bgm]"])
            tracks[0] = "[original]"
            tracks.append("[bgm]")
        else:
            tracks.append("[bed]")
    if monitor:
        # Same graph as the mix, before the shared mastering gain. Each channel
        # contains one mono stem for a small, phone-oriented diagnostic.
        filters.extend([tracks[0]+"pan=mono|c0=0.5*c0+0.5*c1[dialogue]",
                        tracks[1]+"pan=mono|c0=0.5*c0+0.5*c1[music]",
                        "[dialogue][music]join=inputs=2:channel_layout=stereo:map=0.0-FL|1.0-FR[a]"])
    elif tracks:
        processing = ",loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000" if master else ""
        filters.append(
            "".join(tracks)
            + f"amix=inputs={len(tracks)}:normalize=0,apad,atrim=duration={p['duration']}{processing}[a]"
        )

    return args, filters, tracks


def desktop_master(p, pl, *, create=False):
    """Use one lossless master for audition and review. Never re-mix on publication."""
    record = os.environ.get("SIXULTRA_MIX_RECORD")
    if not record or not os.environ.get("SIXULTRA_RENDER_PROJECT"):
        return None
    args, filters, tracks = mix(p,pl,1)
    if not tracks:
        return None
    inputs = (["-i",p["video"]] if p["audio"] else [])
    if not p["audio"]:
        args,filters,_ = mix(p,pl,0)
    inputs.extend(args)
    files = [file(inputs[i+1]) for i,arg in enumerate(inputs) if arg=="-i"]
    # Hash the actual files and the ordered gain, timing, ducking and mix graph.
    # A project revision or a visual-only change cannot invalidate identical audio.
    def identity():
        hashes={f:digest([f]) for f in set(files)}
        return hashlib.sha256(json.dumps([1,inputs,filters,[hashes[f] for f in files]]).encode()).hexdigest()
    key=identity()
    master=Path("cache/desktop-master.wav")
    require(not master.is_symlink(),"无效混音缓存路径")
    try:
        saved=read(record)
        if (isinstance(saved,dict) and saved.get("source")==key and master.is_file()
                and digest([master])==saved.get("master")):
            return master
    except (OSError,ValueError):
        pass
    require(create,"混音来源或母带已变化，请重新运行 proof 并试听")
    tmp=master.with_name("mix-"+uuid.uuid4().hex+".wav")
    try:
        ff(*inputs,"-filter_complex",";".join(filters),"-map","[a]","-c:a","pcm_f64le","-rf64","auto",tmp)
        require(key==identity(),"混音过程中源文件已变化，请重新运行 proof")
        os.replace(tmp,master)
        save(dict(source=key,master=digest([master])),record)
    finally:
        tmp.unlink(missing_ok=True)
    return master


def composite(p, pl, playlist, tail, output, *, sheet=False, start=0, duration=None, sounds=None):
    """Apply subtitles after the speaker camera and effects, before any output scaling."""
    seek = [] if duration is None else ["-ss", start, "-t", duration]
    overlay = "overlay=format=auto" if sheet else "overlay=eof_action=pass"
    with subtitles.track(p, start, duration) as captions:
        if p.get("audioOnly"):
            # The full-frame shot playlist supplies every pixel. Input 0 has only sound.
            chain = "[1:v]format=yuv420p"
        else:
            chain = f"[0:v]{camera.filters(p, pl['timeline'])}[base];[base][1:v]{overlay}"
        if captions:
            margin = 0.15 if p["height"] > p["width"] else 0.10
            chain += f"[scene];[scene][2:v]overlay=y=H-h-H*{margin}:eof_action=pass"
        # Reuse the same composite pass as the sheet, before select/tile discard frames.
        if sheet and product.enabled(p):
            chain += f",split[stills][scan];[scan]{product.SAMPLE}[pulse];[stills]null"
            output = [*output, "-map", "[pulse]", "-t", p["duration"], "-f", "rawvideo", "pipe:1"]
        filters = [chain + "," + tail + "[v]"]
        extra, audio = [], []
        if not sheet:
            src = p if duration is None else dict(p, duration=duration, durationFull=p["duration"])
            offset=3 if captions else 2
            master = desktop_master(p,pl) if duration is None and sounds is None and not start else None
            if master:
                extra=["-i",master]
                audio=["-map",f"{offset}:a:0","-c:a","aac","-b:a","192k"]
            else:
                extra, af, tracks = mix(src, pl if sounds is None else dict(pl, sounds=sounds), offset, start=start)
                filters.extend(af)
                if tracks:
                    audio = ["-map", "[a]", "-c:a", "aac", "-b:a", "192k"]
        raw = ff(*seek, "-i", p["video"], "-f", "concat", "-safe", "1", "-i", playlist,
           *captions, *extra, "-filter_complex", ";".join(filters), "-map", "[v]", *audio, *output)
        return raw if sheet else bool(audio)


def check_desktop_revision(p):
    expected = os.environ.get("SIXULTRA_RENDER_PROJECT")
    if expected:
        require(hashlib.sha256(json.dumps(p, sort_keys=True).encode()).hexdigest()==expected,
                "当前项目与本次桌面任务不一致，停止渲染")


def render(p, pl):
    camera.check_portrait(p, pl["timeline"])
    qa = read("proof/qa.json")
    report=read("proof/audit.json")
    require(qa["signature"]==pl["signature"]==read("proof/beats.json")["signature"],"自审版本不匹配")
    audit.verify(qa,report)
    old = active(p)
    if old:
        require(pending(p), "没有待处理的审片意见，请勿重复发布")
        for nid, targets in pl["scope"]["targets"].items():
            updated = set(targets).intersection(pl["changed"])
            require(updated, "未处理审片意见 " + nid)
            if nid in pl["scope"]["ranges"]:
                require(len(updated) == len(targets),
                        "跨镜范围内还有未修改的镜头 " + str(sorted(set(targets)-updated)))
    version = uuid.uuid4().hex[:10]
    path = "reviews/" + version + ".mp4"
    with work_progress.encode_meter(p) as meter:
        has_audio = composite(
            p, pl, "cache/all.txt", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
            [*meter, "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
             "-crf", "16", "-movflags", "+faststart", "-t", p["duration"], path],
        )
    v = info(path)
    require(
        abs(v["duration"] - p["duration"]) < 0.1 and v["audio"] == has_audio,
        "输出时长或声音异常",
    )
    check_movie(path, has_audio)
    if old and p["active"] != p["versions"][0]["id"] and not pending(p):
        raise ValueError("已恢复上一版。先提交修改意见，或直接下载当前版本。")
    with edit(p["revision"]) as q:
        check_desktop_revision(q)
        require(q["active"] == p["active"] and q["stage"] == p["stage"]
                and pending(q) == pending(p) and review_scope(q) == pl["scope"],
                "本轮意见或范围已变化，停止发布")
        v = dict(
            changes=dict(**pl["scope"], changed=pl["changed"]),
            id=version,
            burnSubtitles=p.get("burnSubtitles", False),
            generateBgm=bool(pl.get("music")), music=pl.get("music"),
            sfxDensity=p.get("sfxDensity", "normal"),
            file=path,
            hashes={i["sid"]: i["key"] for i in pl["timeline"]},
            timeline=pl["timeline"],
            qa=qa, audit=report, output=read("proof/output.json"),
        )
        q.update(
            stage="review",
            versions=[v] + ([old] if old else []),
            active=version,
        )
        batch = q.pop("reviewSubmission", None)
        if batch:
            v["reviewSubmission"] = batch
        for n in q["notes"]:
            if not batch or n["id"] in batch["noteIds"]:
                n["handled"] = True
    print(path)


def deliver(expected=None, *, alpha=False):
    """Report existing files. Only an explicit CLI --alpha creates an extra file."""
    p = read()
    v = active(p)
    require(p["stage"] == "review" and v, "没有可下载的审阅版")
    require(expected is None or expected == p["revision"], "审阅版本已变化")
    print(file(v["file"]))
    print(file("input/captions.srt"))
    if not alpha:
        return
    import fcntl
    import tempfile

    require(expected is not None, "请指定当前版本 --revision")
    target = Path("delivery") / v["id"]
    with Path(".delivery.lock").open("a") as guard:
        try:
            fcntl.flock(guard, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ValueError("已有透明动效层正在生成")
        playlist = Path("cache") / ("export-" + uuid.uuid4().hex + ".txt")
        with tempfile.TemporaryDirectory(dir="delivery") as tmp:
            mov = Path(tmp) / "effects.mov"
            try:
                concat(p, v, playlist)
                ff("-f", "concat", "-safe", "1", "-i", playlist,
                   "-c:v", "prores_ks", "-profile:v", "4", "-pix_fmt",
                   "yuva444p10le", "-an", mov)
                require(abs(info(mov)["duration"] - p["duration"]) < 0.1, "MOV 时长异常")
            finally:
                playlist.unlink(missing_ok=True)
            with Path(".update.lock").open("a") as lock:
                fcntl.flock(lock, fcntl.LOCK_EX)
                current = read()
                require(current["revision"] == expected and current["active"] == v["id"],
                        "审阅版本已变化，停止发布")
                target.mkdir(exist_ok=True)
                require(not target.is_symlink(), "无效导出路径")
                os.replace(mov, target / mov.name)
    print((target / mov.name).resolve())


if __name__ == "__main__":
    try:
        p = read()
        check_desktop_revision(p)
        if p["stage"] == "review":
            require(pending(p), "没有待处理的意见，停止重复制作")
        trial=sys.argv[1]=="trial" or sys.argv[1:3]==["plan","trial"]
        if trial:
            import preview
            p=preview.prepare(p,sys.argv[3])
        require(sys.argv[1] in ("plan","proof","review","trial"),"无效制作操作")
        batch = None
        if sys.argv[1:3]==["plan","batch"]:
            require(os.environ.get("SIXULTRA_RENDER_PROJECT"), "需要客户端预渲染任务")
            batch = json.loads(os.environ["SIXULTRA_RENDER_BATCH"])
            require(batch,"缺少预渲染镜头")
        pl = plan(p,batch)
        if sys.argv[1] == "plan":
            print(json.dumps(pl))
        else:
            require(
                not pl["jobs"] and p["revision"] == int(sys.argv[2]),
                "项目已更新，请重新渲染",
            )
            if trial:
                preview.produce(p,pl,sys.argv[3])
                sys.exit(0)
            concat(p, pl)
            (proof if sys.argv[1] == "proof" else render)(p, pl)
    except subprocess.CalledProcessError as e:
        sys.exit(e.stderr.decode(errors="replace")[-1600:])
