"""A local narration track, distinct from proposal attachments and generated music."""
import math
import subprocess

from director import info, probe, require, run

RATIOS = {"9:16": (1080, 1920), "3:4": (1080, 1440), "16:9": (1920, 1080),
          "4:3": (1440, 1080), "1:1": (1080, 1080)}
FF = ["ffmpeg", "-nostdin", "-v", "error", "-xerror"]


def duration(path):
    meta = probe(path)
    track = next((s for s in meta["streams"] if s["codec_type"] == "audio"), None)
    require(track, "未找到声音轨道")
    length = float(track.get("duration") or meta["format"].get("duration") or 0)
    require(math.isfinite(length) and length >= .12, "请上传可播放的音频")
    return length


def prepare(src, streams):
    # Decode once to reject corrupt files and give every browser a seekable preview.
    require(not any(s["codec_type"] == "video" and not s.get("disposition", {}).get("attached_pic")
                    for s in streams), "请上传纯音频文件")
    out = src.parent / "voice.m4a"
    run([*FF, "-i", src, "-map", "0:a:0", "-map_metadata", "-1", "-ar", 48000,
         "-ac", 2, "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out])
    return duration(out)


def audio_info(src, ratio):
    require(isinstance(ratio, str) and ratio in RATIOS and src.suffix == ".m4a", "请选择音频项目画幅")
    w, h = RATIOS[ratio]
    return dict(audioOnly=True, audio=True, width=w, height=h, fps="30/1", duration=duration(src))


def dub(video, voice, mix, folder):
    meta = info(video)
    length = meta["duration"]
    require(duration(voice) <= length + .05, "配音超过视频总时长，请调整录音或追加视频，未截断配音")
    out = folder / "dub.mp4"
    graph = "[1:a:0]aresample=48000,asetpts=PTS-STARTPTS,apad[voice]"
    sound = "[voice]"
    if mix and meta["audio"]:
        graph += (";[0:a:0]aresample=48000:async=1:first_pts=0,volume=0.2[room];"
                  "[voice][room]amix=inputs=2:duration=first:normalize=0[combined]")
        sound = "[combined]"
    cmd = [*FF, "-y", "-i", video, "-i", voice, "-filter_complex", graph,
           "-map", "0:V:0", "-map", sound, "-t", length, "-c:a", "aac", "-b:a", "192k"]
    for codec in (["-c:v", "copy"], ["-c:v", "libx264", "-preset", "fast", "-crf", 16,
                                    "-pix_fmt", "yuv420p", "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2"]):
        try:
            run([*cmd, *codec, "-movflags", "+faststart", out])
            result = info(out)
            if result["audio"] and abs(result["duration"] - length) < .1:
                return out
        except subprocess.CalledProcessError:
            continue
    raise ValueError("音频与视频合并失败，请检查编码和时长")
