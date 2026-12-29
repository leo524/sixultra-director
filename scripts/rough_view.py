"""Read existing workbench artifacts on demand. Never invoke a worker or a model."""
from fractions import Fraction
import re

from director import read, require
from rough import identify

REVIEW = {"checking", "drafting", "installing", "ready"}


def source(folder, state):
    queued = (state["stage"] == "chat" and state.get("relayStatus") in ("queued", "waiting")
              and not state.get("error"))
    require(state.get("engine") == "chat" and
            (queued or state["stage"] in REVIEW | {"editing", "transcribing"}), "当前阶段没有预览")
    clip = next(folder.glob("clip.*"))
    require(re.fullmatch(r"clip\.(mov|mp4|m4v|mkv|webm)", clip.name, re.I)
            and not clip.is_symlink() and clip.is_file()
            and identify(clip) == read(folder / "job.json")["source"], "原片已变更")
    return clip


def artifact(folder, name):
    work = folder / "analysis"
    path = work / name
    require(not work.is_symlink() and not path.is_symlink() and path.is_file(), "预览数据不可用")
    return path


def samples(folder, state, byte_range):
    require(state["stage"] in REVIEW | {"editing"}, "尚无波形")
    match = re.fullmatch(r"bytes=(\d+)-(\d+)", byte_range or "")
    require(match and 0 < int(match[2]) - int(match[1]) + 1 <= 64000 * 48, "无效试听范围")
    return artifact(folder, "audio.f32")


def snapshot(folder, state):
    require(state["stage"] in REVIEW | {"editing"}, "尚无文稿")
    def data(name):
        return read(artifact(folder, name + ".json"))

    words = data("words")
    result = {"id": state.get("id"), "words": words, "seconds": state["seconds"], "preview": None}
    if state["stage"] == "editing":
        result["pairs"] = [row["ids"] for row in data("hints")]
        return result

    # Only use the last published preview. A new preview may be replacing files
    # while the previous phase is still visible to the status poller.
    require(state["stage"] in REVIEW and state.get("preview"), "等待预览")
    stamp = (folder / "job.json").stat().st_mtime_ns
    plan, timeline = data("plan"), data("timeline")
    current = read(folder / "job.json")
    require(current.get("preview") == state["preview"] and
            current["source"] == timeline["source"] == plan["source"] and
            all(artifact(folder, name).stat().st_mtime_ns <= stamp
                for name in ("plan.json", "timeline.json")), "预览正在更新")
    fps = Fraction(timeline["fps"])
    cuts = []
    decisions = iter(c for c in sorted(plan["cuts"], key=lambda c: c["start"]) if c["enabled"])
    item = next(decisions, None)
    for start, end in timeline["removedFrames"]:
        reasons = []
        while item and round(item["start"] * fps) < end:
            reason = item.get("reason", "")
            if reason and reason not in reasons:
                reasons.append(reason)
            item = next(decisions, None)
        cuts.append([float(start / fps), float(end / fps), " / ".join(reasons)])
    result.update(
        preview=state["preview"], cuts=cuts,
        cues=[[c["start"], c["end"], c["text"]] for c in timeline["cues"]],
    )
    return result
