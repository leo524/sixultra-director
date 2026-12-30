"""Read-only status for a single film. No clocks or animation cycles advance it."""
import os
import re
import tempfile
from contextlib import contextmanager
from fractions import Fraction

from director import read, root, save


def marker(p):
    return root() / f".production-{int(p['revision'])}.json"


@contextmanager
def encode_meter(p):
    """One optional, local FFmpeg log. The browser only receives a frame count."""
    log = None
    try:
        if p["stage"] == "production":
            log = tempfile.NamedTemporaryFile(dir=root(), prefix=".encoding-", delete=False)
            log.close()
            save(dict(project=root().name, revision=p["revision"], phase="encode",
                      pid=os.getpid(), log=os.path.basename(log.name)), marker(p))
    except OSError:
        if log:
            try:
                os.unlink(log.name)
            except OSError:
                pass
        log = None
    phase = "failed"
    try:
        yield ["-progress", log.name] if log else []
        phase = "check"
    finally:
        if log:
            try:
                save(dict(project=root().name, revision=p["revision"],
                          phase=phase, pid=os.getpid()), marker(p))
            except OSError:
                pass
            try:
                os.unlink(log.name)
            except OSError:
                pass


def encoded(name):
    if not re.fullmatch(r"\.encoding-[a-zA-Z0-9_-]+", name):
        return 0
    path = root() / name
    if path.is_symlink() or not path.is_file():
        return 0
    with path.open("rb") as f:
        f.seek(max(0, os.fstat(f.fileno()).st_size - 2048))
        counts = re.findall(rb"^frame=\s*(\d+)\r?\n", f.read(), re.M)
    return int(counts[-1]) if counts else 0


def progress(p, receipt=None, phase_hint=None):
    # Four equal milestones: source layers, rendered frames, checks, encoded movie.
    # A checked preview is still not a published file.
    def result(percent, label, sid=None):
        return dict(percent=percent, label=label, sid=sid)

    since = (receipt or {}).get("started") or 0
    if phase_hint=="checking":
        return dict(result(1,"正在检查本机渲染环境"), estimated=True)
    path = marker(p)
    try:
        if path.is_file() and not path.is_symlink() and path.stat().st_size < 4096 and path.stat().st_mtime >= since:
            rec = read(path)
            if rec["revision"] == p["revision"] and rec["project"] == root().name:
                phase = rec["phase"]
                if phase == "proofed":
                    return result(63, "小样已生成 · 等待画面与声音复核")
                if phase == "failed":
                    return result(None, "本轮制作中断 · 等待重试")
                if type(rec["pid"]) is not int or rec["pid"] <= 0:
                    raise ValueError()
                os.kill(rec["pid"], 0)
                if phase == "proof":
                    return result(50, "镜头已渲染 · 正在核对画面和声音")
                if phase == "check":
                    return result(99, "正在验证审阅版")
                if phase == "layers":
                    total, done = rec["total"], rec["done"]
                    sid = rec["sid"]
                    if (type(done) is int and type(total) is int and 0 <= done <= total and total
                            and any(s["id"] == sid for s in p["scenes"])):
                        return result(25 + 25 * done // total,
                                      f"渲染镜头 {sid} · 本轮动效 {done:,} / {total:,} 帧", sid)
                if phase == "encode":
                    total = max(1, round(p["duration"] * Fraction(p["fps"])))
                    done = min(total, encoded(rec["log"]))
                    sid = next((s["id"] for s in p["scenes"]
                                if done < round(s["end"] * Fraction(p["fps"]))), None)
                    return result(min(99, 75 + 25 * done // total),
                                  f"合成审阅版 · {done:,} / {total:,} 帧", sid)
    except ProcessLookupError:
        return result(None, "制作进程已停止 · 等待重新检查")
    except (TypeError, KeyError, ValueError, OSError):
        pass

    # Before plan() there is no frame counter. Count only the actual layer
    # sources for approved scenes. A plain talking-head shot needs no layer.
    shots = root() / "shots"
    targets = [s["id"] for s in p["scenes"] if s["kind"] != "纯口播"]
    if not targets:
        if phase_hint:
            return dict(result(5,"渲染环境已就绪 · 准备合成"), estimated=True)
        return result(0, "分镜已确认 · 等待合成")
    available = []
    for sid in targets:
        if not re.fullmatch(r"[\w-]+", sid) or shots.is_symlink():
            continue
        folder = shots / sid
        if folder.is_symlink():
            continue
        try:
            if any(not f.is_symlink() and f.is_file() and f.stat().st_size
                   for f in (folder / "index.html", folder / "layer.mov")):
                available.append(sid)
        except OSError:
            continue
    if phase_hint:
        if not available:
            label = "准备动效与声音" if since and any(recent(root()/"work", since)) else "核对分镜与素材"
            return dict(result(5 if label=="准备动效与声音" else 3,
                               f"本机渲染已就绪 · {label} · 共 {len(targets)} 镜动效"), estimated=True)
        return result(5 + 20 * len(available) // len(targets),
                      f"动效源文件就绪 · {len(available)} / {len(targets)} 镜")
    return result(25 * len(available) // len(targets),
                  f"动效源文件就绪 · {len(available)} / {len(targets)} 镜")


# Stage estimates are based on current-attempt milestones only. Elapsed time is
# displayed separately. Never read draft pictures, execute code, or mutate a job.
def recent(directory, since, nested=False):
    if directory.is_symlink():
        return
    try:
        with os.scandir(directory) as entries:
            for item in entries:
                try:
                    if nested and item.is_dir(follow_symlinks=False):
                        yield from recent(directory / item.name, since)
                    elif item.is_file(follow_symlinks=False) and not item.name.startswith("."):
                        stat = item.stat(follow_symlinks=False)
                        if stat.st_size and stat.st_mtime >= since:
                            yield item.name
                except OSError:
                    continue
    except OSError:
        return


def task(p, receipt):
    stage = p["stage"]
    since = receipt.get("started")
    def step(value, label):
        return dict(percent=value, label=label, estimated=True, started=since)
    if not isinstance(since, (float, int)) or since <= 0:
        return step(0, "等待任务回执")
    if receipt.get("status") in ("sending", "waiting"):
        return step(0, "等待助手接手")
    base = root()
    def changed(name):
        f = base / name
        try:
            return not f.is_symlink() and f.is_file() and f.stat().st_mtime >= since and f.stat().st_size > 0
        except OSError:
            return False
    def pictures(name):
        return [x for x in recent(base / name, since)
                if x.lower().endswith((".jpg",".jpeg",".png",".webp"))]
    draft = list(recent(base / "work", since))
    if stage in ("analysis","ideas"):
        count = len(pictures("ideas"))
        if changed("ideas.json"):
            return step(95, "提案清单已写入 · 待校验")
        if count:
            if stage == "ideas":
                return step(75, f"本轮更新 {count} 张提案图")
            return step(20 + 68*min(count,12)//12, f"本轮写入 {count} 张图 · 目标 12 张")
        label = "核对素材与字幕" if stage == "analysis" else "核对创意修改意见"
        return step(18, "准备提案画面") if draft else step(5, label)
    if stage in ("directed","board"):
        frames = pictures("boards")
        ids = {m[1] for x in frames if (m := re.fullmatch(r"ar-(.+)-[0-9a-f]{12}-\d+\.jpg",x))}
        art = sum(not x.startswith("ar-") for x in frames)
        if changed("board.json") or (art and any(x.lower().endswith(("manifest.json","board.json")) for x in draft)):
            return step(95, "分镜清单已写入 · 待校验")
        if art:
            return step(min(88, 60 + 28*art//max(art,len(ids),1)), f"本轮写入 {art} 张分镜图")
        if ids:
            label = f"已取景 {len(ids)} 镜"
            if any(x.endswith((".py",".js",".json")) and "plan" in x.lower() for x in draft):
                return step(55, label + " · 整理分镜方案")
            return step(45, label + " · 已更新设计说明") if changed("DESIGN.md") else step(35, label)
        if changed("DESIGN.md") or draft:
            return step(18, "准备分镜与构图")
        return step(5, "核对分镜意见" if stage == "board" else "核对已选创意与时间线")
    if stage == "review":
        if any(x.endswith(".mp4") for x in recent(base/"reviews",since)):
            return step(90, "已检测到审阅文件 · 等待校验")
        if any(recent(base/"proof",since)):
            return step(70, "复核画面与声音")
        if any(recent(base/"shots",since,True)):
            return step(45, "已更新镜头素材")
        return step(20,"准备修订") if draft else step(5,"核对审阅意见")
    return step(0, "等待处理")


def cut_percent(v):
    if v["stage"] == "ready":
        return 100
    phases = (["transcribing","editing","checking","drafting"] if v.get("engine")=="chat"
              else ["transcribing","reading","reviewing","cutting","drafting"])
    if v.get("autoInstall") or v["stage"] == "installing":
        phases.append("installing")
    if v["stage"] not in phases:
        return 0
    part = min(99, max(0, v.get("percent") or 0)) if v["stage"]=="transcribing" else 0
    return int((phases.index(v["stage"])*100+part)//len(phases))


def cover_percent(stage):
    return {"queued":0,"sampling":15,"choosing":35,"designing":60,"ready":100}.get(stage,0)


def trial_progress(p, spec, since):
    shots = p["scenes"][spec["first"]:spec["last"]+1]
    ids = [s["id"] for s in shots if s["kind"] != "纯口播"]
    folders = root()/"shots"
    done = 0
    if since and not folders.is_symlink():
        for sid in ids:
            if re.fullmatch(r"[\w-]+",sid) and any(
                    name in ("index.html","layer.mov","sticker.html","sounds.json")
                    for name in recent(folders/sid, since)):
                done += 1
    return dict(percent=10 + 60*done//max(len(ids),1), estimated=True,
                label=f"本轮更新 {done} / {len(ids)} 个动效镜头" if done else "等待试制片段",
                started=since)
