"""Model-directed rough cuts for confirmed workbench jobs. No inference or UI automation here."""

import argparse
import json
import os
import re
import sys
import wave
from fractions import Fraction
from pathlib import Path

sys.dont_write_bytecode = True
import relay
import retakes
import rough
import rough_studio
import speech
from director import digest, read, require, save, stamp
from inspiration import lock


def transcript(words):
    """Keep IDs stable even if recognition split the same name differently across takes."""
    lines = []
    start = 0
    for i, (_, end, text) in enumerate(words):
        if (
            i + 1 == len(words)
            or words[i + 1][0] - end > 0.36
            or i - start >= 23
            or text.endswith(("。", "？", "！"))
        ):
            lines.append(
                f"[{start},{i + 1}) {words[start][0]:.3f}–{end:.3f} "
                + retakes.text(words[start : i + 1])
            )
            start = i + 1
    return "\n".join(lines) + "\n"


def analyze(src, work, seconds, update):
    work.mkdir(exist_ok=True)
    update("transcribing", percent=0)
    last = 0

    def progress(pos):
        nonlocal last
        pct = min(99, int(pos * 100 / seconds))
        if pct > last:
            update("transcribing", percent=pct)
            last = pct

    spans, words, audio = speech.recognize(
        src, work, os.environ.get("SIXULTRA_MODEL", "small"), progress
    )
    save(spans, work / "voice.json")
    save(words, work / "words.json")
    save(speech.video_info(src), work / "media.json")
    audio.astype("<f4", copy=False).tofile(work / "audio.f32")
    (work / "transcript.txt").write_text(transcript(words), encoding="utf-8")
    save(
        [
            {"ids": [i, j], "context": retakes.describe(words, i, j)}
            for i, j in retakes.candidates(words)
        ],
        work / "hints.json",
    )
    if not (work / "decisions.json").exists():
        save(
            {
                "cuts": [],
                "fixes": [],
                "timeCuts": [],
                "keepPauses": [],
                "breakBefore": [],
                "flags": [],
            },
            work / "decisions.json",
        )
    update("editing", percent=100)


def interval(a, b, duration):
    require(
        type(a) in (int, float) and type(b) in (int, float) and 0 <= a < b <= duration,
        f"原片时间范围无效 {a}–{b}",
    )


def assemble(src, work, decisions):
    """The model chooses wording/takes. Only validate boundaries and find quiet frames."""
    import numpy as np

    words = read(work / "words.json")
    spans = read(work / "voice.json")
    media = read(work / "media.json")
    audio = np.memmap(work / "audio.f32", dtype="<f4", mode="r")
    fps = Fraction(media["fps"])
    duration = media["duration"]
    allowed = {"cuts", "timeCuts", "fixes", "keepPauses", "breakBefore", "flags"}
    require(
        isinstance(decisions, dict)
        and {"cuts", "fixes"} <= decisions.keys() <= allowed
        and all(type(v) is list for v in decisions.values()),
        "请按工作台粗剪格式填写 decisions.json",
    )
    edits, fixes, used = [], {}, set()
    for key in ("cuts", "fixes"):
        for i, j, text in decisions[key]:
            require(
                type(i) is int
                and type(j) is int
                and 0 <= i < j <= len(words)
                and isinstance(text, str)
                and text.strip()
                and len(text.splitlines()) == 1
                and used.isdisjoint(range(i, j)),
                f"{key} 词号、文字或范围冲突 [{i},{j})",
            )
            used.update(range(i, j))
            if key == "fixes":
                fixes[i] = (j, text)
            else:
                point = speech.quiet_edges(words, i, j, fps, audio)
                require(point, f"词段 [{i},{j}) 边界不安全，试听后改用 timeCuts")
                edits.append((*point, text))
    for a, b, reason in decisions.get("timeCuts", []):
        interval(a, b, duration)
        require(
            isinstance(reason, str)
            and reason.strip()
            and round(a * fps) < round(b * fps),
            "手动剪点缺少理由或不足一帧",
        )
        edits.append((a, b, reason))
    pauses = decisions.get("keepPauses", [])
    for a, b in pauses:
        interval(a, b, duration)
    splits = decisions.get("breakBefore", [])
    corrected, breaks = [], set()
    i = 0
    while i < len(words):
        if i in splits:
            breaks.add(len(corrected))
        if i in fixes:
            j, text = fixes[i]
            corrected.append([words[i][0], words[j - 1][1], text])
            i = j
        else:
            corrected.append(words[i])
            i += 1
    require(len(breaks) == len(splits), "请在有效词号前断句，不要在替换词内部断句")
    plan = speech.make_plan(
        src, spans, corrected, media, edits, keep_pauses=pauses, breaks=breaks
    )
    tl = rough.timeline(plan)
    flags = []
    for at, note in decisions.get("flags", []):
        require(
            type(at) in (int, float)
            and 0 <= at < duration
            and isinstance(note, str)
            and note.strip(),
            "待核位置或说明无效",
        )
        flags.append({"at": at, "text": note})
    summary = speech.review_points(
        {"mode": "chat", "flagged": flags, "edits": len(edits), "fixes": len(fixes)}, tl
    )
    return plan, tl, summary, audio


def audition(work, tl, audio):
    """Use draft clip endpoints, with no extra crossfades that could hide a rough join."""
    import numpy as np

    lines = []
    with wave.open(str(work / "listen.wav"), "wb") as out:
        out.setparams((1, 2, 16000, 0, "NONE", "NONE"))
        for clip in tl["clips"]:
            start = round(clip["sourceUs"] * 0.016)
            target = clip["targetUs"]
            count = round((target + clip["durationUs"]) * 0.016) - round(target * 0.016)
            data = np.clip(audio[start : start + count] * 32767, -32768, 32767).astype(
                "<i2"
            )
            out.writeframesraw(data.tobytes().ljust(count * 2, b"\0"))
            lines.append(f"{stamp(target / 1e6)} ← {clip['sourceUs'] / 1e6:.3f} 秒")
    (work / "joins.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    rough.srt(work / "preview.srt", tl["cues"])


def fingerprint(work):
    return digest(
        work / name
        for name in (
            "words.json",
            "voice.json",
            "media.json",
            "decisions.json",
            "plan.json",
            "timeline.json",
            "preview.srt",
            "listen.wav",
            "editorial.json",
        )
    )


def checked(folder, request):
    require(
        re.fullmatch("rough-" + rough_studio.ID, folder.name)
        and folder.is_dir()
        and not folder.is_symlink(),
        "粗剪工作目录无效",
    )
    rough_studio.status(folder, details=False)
    state = read(folder / "job.json")
    require(
        state.get("engine") == "chat" and state["request"] == request,
        "非对话粗剪或请求不匹配，请停止",
    )
    src = Path(state["source"]["path"])
    require(
        src.parent == folder
        and src.stem == "clip"
        and not src.is_symlink()
        and src.is_file()
        and rough.identify(src) == state["source"],
        "原片与确认时不一致",
    )
    return state, src


def manual_audio(work, audio):
    import numpy as np
    with wave.open(str(work / "original.wav"), "wb") as out:
        out.setparams((1, 2, 16000, 0, "NONE", "NONE"))
        for offset in range(0, len(audio), 160000):
            chunk = audio[offset:offset + 160000]
            out.writeframesraw(np.clip(chunk * 32767, -32768, 32767).astype("<i2").tobytes())
    return digest([work / "original.wav"])


def approve(server, body):
    key = body.get("id")
    require(isinstance(key, str) and re.fullmatch(rough_studio.ID, key)
            and body.get("confirmed") is True, "请先试听并确认")
    folder = server.projects / ("rough-" + key)
    state = rough_studio.status(folder, details=False)
    require(state["stage"] == "checking" and state.get("manualReview")
            and state["manualReview"] == body.get("token"), "试听已换版，请刷新复核")
    return execute(folder, read(folder / "job.json")["request"], "finish", body.get("preview"),
                   "用户在工作台确认已复核原声、剪后音频和待核点。助手仅做文本复核。",
                   approval=body["token"])


def execute(folder, request, op, preview=None, review=None, *, manual=False, approval=None):
    state, src = checked(folder, request)
    if op == "status":
        return rough_studio.status(folder)
    work = folder / "analysis"
    require(not work.is_symlink(), "分析目录无效")
    with lock(folder):
        state, src = checked(folder, request)
        stage = state["stage"]
        allowed = {
            "analyze": ("chat",),
            "preview": ("editing", "checking"),
            "finish": ("checking",),
        }
        require(stage in allowed[op], f"当前阶段 {stage}，请勿重复执行 {op}")
        require(
            relay.status(state["dispatch"]) in ("queued", "waiting", "unknown"),
            "未发送到对话，请从工作台重试",
        )

        def update(stage, **fields):
            state.pop("error", None)
            state.update(stage=stage, **fields)
            if stage in ("transcribing", "drafting", "installing"):
                state["pid"] = os.getpid()
            else:
                state.pop("pid", None)
            save(state, folder / "job.json")

        if manual or approval:
            require(not state["dispatch"].get("requireAudio") and not state["dispatch"].get("desktopJob"),
                    "此任务要求助手实际试听")
        if op == "analyze":
            try:
                analyze(src, work, state["seconds"], update)
            except Exception:
                update("chat", error="原片分析中断，请在原对话中继续处理。")
                raise
        elif op == "preview":
            require(manual or not state.get("manualReview"), "已交由用户试听，修订请继续使用 --manual")
            before = digest([work / "decisions.json"])
            decisions = read(work / "decisions.json")
            plan, tl, summary, audio = assemble(src, work, decisions)
            audition(work, tl, audio)
            save(plan, work / "plan.json")
            save(tl, work / "timeline.json")
            save(decisions, work / "editorial.json")
            signature = fingerprint(work)
            require(
                before == digest([work / "decisions.json"]),
                "决定已变化，请重新 preview",
            )
            if manual:
                import uuid
                state.update(manualReview=uuid.uuid4().hex, originalDigest=manual_audio(work, audio),
                             joins=[dict(source=c["sourceUs"] / 1e6, target=c["targetUs"] / 1e6)
                                    for c in tl["clips"][1:]])
            update("checking", preview=signature, editorial=summary)
        else:
            require(
                preview and state.get("preview") == preview == fingerprint(work),
                "预览与剪辑决定不一致，请重新 preview 并试听",
            )
            require(review and review.strip(), "请记录实际复核情况")
            require(state.get("manualReview") == approval, "等待工作台用户确认本次试听")
            if approval:
                require(not (work / "original.wav").is_symlink() and
                        digest([work / "original.wav"]) == state["originalDigest"], "原声已变化，请重新复核")
                state["reviewMode"] = "user"
            tl = read(work / "timeline.json")
            require(
                tl["source"] == state["source"]
                and tl == rough.timeline(read(work / "plan.json")),
                "剪辑时间轴有变，请重新复核",
            )
            if state["dispatch"].get("requireAudio"):
                report = work/"audio-review.json"
                require(report.is_file() and not report.is_symlink(), "还未完成原声与剪后试听")
                audit = read(report)
                require(isinstance(audit, dict) and audit.get("preview")==preview and audit.get("job")
                        and audit["job"]==state["dispatch"].get("desktopJob") and audit.get("model")
                        and all(isinstance(audit.get(k),list) and audit[k]
                                and all(isinstance(n,str) and n.strip() for n in audit[k])
                                for k in ("original","after"))
                        and all(type(audit.get(k)) is int and audit[k]>0 for k in ("sourceParts","previewParts","round")),
                        "听音报告与本次预览不一致")
                state["audioReview"] = {k:audit[k] for k in ("sourceParts","previewParts","round","model")}
            state["review"] = review.strip()
            try:
                rough_studio.publish(folder, src, tl, state, update)
            except Exception:
                update(stage, error="草稿生成中断，请复查后重试。")
                raise
    return rough_studio.status(folder)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("status", "analyze", "preview", "finish"))
    parser.add_argument("folder", type=Path)
    parser.add_argument("--request", required=True)
    parser.add_argument("--preview")
    parser.add_argument("--review")
    parser.add_argument("--manual", action="store_true", help="仅 Web preview，交由用户试听")
    args = parser.parse_args()
    if args.manual and args.operation != "preview":
        parser.error("--manual 仅用于 preview")
    try:
        result = execute(
            args.folder.absolute(),
            args.request,
            args.operation,
            args.preview,
            args.review,
            manual=args.manual,
        )
        print(json.dumps(result, ensure_ascii=False, indent=2))
    except (ValueError, OSError, KeyError, TypeError) as exc:
        sys.exit(str(exc))
