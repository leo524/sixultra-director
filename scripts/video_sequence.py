"""Ordered local video sources. Never pass browser filenames to FFmpeg."""
import fcntl
import json
import os
import re
import shutil
import subprocess
import tempfile
import uuid
from contextlib import contextmanager
from fractions import Fraction
from pathlib import Path

from director import info, read, require, save
from inspiration import lock

TOKEN = r"[a-f0-9]{32}"


def order(tokens):
    require(isinstance(tokens, list) and tokens and all(
        isinstance(t, str) and re.fullmatch(TOKEN, t) for t in tokens
    ) and len(set(tokens)) == len(tokens), "视频列表无效，请重新选择")
    return tokens


def clip(folder):
    require(folder.is_dir() and not folder.is_symlink(), "视频暂存已过期，请重新选择")
    src = next(folder.glob("clip.*"), None)
    require(src and src.is_file() and not src.is_symlink(), "暂存视频不可用")
    return src


def staged(folder):
    require(not (folder / "pending.json").exists() and not (folder / "asset.json").exists(),
            "请选择主视频")
    return clip(folder)


def can_copy(paths):
    # Concat demuxer requires the same stream order, time bases and decoder configuration.
    first = None
    for path in paths:
        if path.suffix not in (".mp4", ".mov", ".m4v"):
            return False
        streams = json.loads(subprocess.check_output([
            "ffprobe", "-v", "error", "-show_streams", "-show_data_hash", "sha256",
            "-of", "json", path]))["streams"]
        # iPhone MOV metadata tracks (mebx) may omit codec_name. Normalize
        # unfamiliar stream layouts using only the primary picture and audio.
        if [s.get("codec_name") for s in streams] not in (["h264"], ["h264", "aac"]):
            return False
        if any(s.get("side_data_list") or not s.get("extradata_hash") for s in streams):
            return False
        signature = [[s.get(k) for k in ("extradata_hash", "time_base", "r_frame_rate",
                      "width", "height", "sample_rate", "channel_layout")] for s in streams]
        if first is not None and first != signature:
            return False
        first = signature
    return True


def join(paths, dest):
    """Build a single timeline only after confirmation. All scratch files are disposable."""
    if len(paths) == 1:
        out = dest / ("clip" + paths[0].suffix)
        os.link(paths[0], out)
        return out
    metas = [info(p) for p in paths]
    base = metas[0]
    width, height = (base[k] + base[k] % 2 for k in ("width", "height"))
    fps = Fraction(base["fps"]).limit_denominator(1001)
    audio = any(m["audio"] for m in metas)
    total = sum(m["duration"] for m in metas)
    out = dest / "clip.mp4"
    ff = ["ffmpeg", "-v", "error", "-nostdin", "-y", "-xerror"]
    with tempfile.TemporaryDirectory(dir=dest) as tmp:
        root = Path(tmp)
        manifest = root / "list.txt"

        def concat(files):
            manifest.write_text("".join(f"file '{p.name}'\n" for p in files))
            # AAC priming yields overlapping DTS at joins. Keep video packets intact,
            # but rebuild one continuous audio track aligned to the video clock.
            sound = ["-af", "aresample=async=1:first_pts=0:min_hard_comp=0.005,apad",
                     "-c:a", "aac", "-b:a", "192k", "-t", str(total)] if audio else ["-an"]
            subprocess.run(ff + ["-copyts", "-f", "concat", "-safe", "1", "-i", manifest,
                "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "copy", *sound,
                "-movflags", "+faststart", out], check=True, capture_output=True)
            result = info(out)
            require(abs(result["duration"] - total) <= max(.12, len(paths) / float(fps))
                    and result["audio"] == audio, "拼接后音画时长异常，请核对视频")

        if can_copy(paths):
            links = [root / f"{i}{p.suffix}" for i, p in enumerate(paths)]
            for link, src in zip(links, paths):
                os.link(src, link)
            try:
                concat(links)
                return out
            except (ValueError, subprocess.CalledProcessError):
                out.unlink(missing_ok=True)
        # Encode one segment at a time to bound decoder memory even for long lists.
        # PCM avoids adding AAC priming gaps at every join.
        files = []
        for i, (path, meta) in enumerate(zip(paths, metas)):
            segment = root / f"norm{i}.mov"
            end = sum(m["duration"] for m in metas[:i+1])
            frames = round(end * fps) - round((end - meta["duration"]) * fps)
            duration = frames / float(fps)
            require(duration > 0, f"第 {i+1} 段视频过短")
            cmd = ff + ["-i", path]
            if audio and not meta["audio"]:
                cmd += ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]
            cmd += ["-map", "0:V:0", "-vf",
                    f"fps={fps},scale={width}:{height}:force_original_aspect_ratio=decrease:"
                    f"force_divisible_by=2,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1,"
                    "tpad=stop_mode=clone:stop_duration=1",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p"]
            if audio:
                cmd += ["-map", "0:a:0" if meta["audio"] else "1:a:0", "-af",
                        "aresample=48000:async=1:first_pts=0,apad", "-ac", "2", "-c:a", "pcm_s16le"]
            cmd += ["-t", str(duration), segment]
            try:
                subprocess.run(cmd, check=True, capture_output=True)
            except subprocess.CalledProcessError as exc:
                raise ValueError(f"第 {i+1} 段视频合并失败，请检查编码或磁盘空间") from exc
            files.append(segment)
        concat(files)
    return out


@contextmanager
def exclusive(folder):
    """Serialize changes to a pending cut without locking the studio during transcoding."""
    with (folder / ".sequence.lock").open("a") as fd:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ValueError("视频正在合并，请稍后刷新")
        yield


def pending(server, body, safe_title):
    tokens = order(body["tokens"])
    key = body.get("id", uuid.uuid4().hex)
    require(re.fullmatch(TOKEN, key), "无效原片")
    folder = server.staging / key
    with lock(server.staging), tempfile.TemporaryDirectory(dir=server.staging) as tmp:
        work = Path(tmp)
        previous = {}
        if "id" in body:
            require(folder.is_dir() and not folder.is_symlink(), "原片已提交或过期")
            work = folder
            item = read(folder / "pending.json")
            require(item.get("revision") and item["revision"] == body.get("revision"),
                    "视频列表已更新，请刷新后重试")
            previous = {v["token"]: v for v in item["parts"]}
        with exclusive(work):
            items, added = [], []
            try:
                for token in tokens:
                    if token in previous:
                        items.append(previous[token])
                        continue
                    upload = server.staging / token
                    src = staged(upload)
                    part = read(upload / "video.json")
                    require(part["audio"], f'{part["filename"]} 没有音轨，请选择带人声的原片')
                    target = work / token
                    target.mkdir()
                    added.append(target)
                    os.link(src, target / src.name)
                    items.append(dict(token=token, **part))
                first = items[0]
                value = dict(id=key, stage="pending", title=safe_title(Path(first["filename"]).stem),
                             filename=first["filename"], parts=items, revision=uuid.uuid4().hex,
                             duration=sum(p["duration"] for p in items),
                             **{k: first[k] for k in ("width", "height", "fps", "audio")})
                save(value, work / "pending.json")
                if work != folder:
                    work.rename(folder)
            except Exception:
                for path in added:
                    shutil.rmtree(path, ignore_errors=True)
                raise
            for token in previous.keys() - set(tokens):
                shutil.rmtree(folder / token, ignore_errors=True)
            for token in set(tokens) - previous.keys():
                shutil.rmtree(server.staging / token, ignore_errors=True)
            return value
