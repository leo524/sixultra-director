"""A-roll framing. Key times are local seconds; x/y move the subject in screen percent."""

import hashlib
import json
import math
import os
import subprocess
import uuid
from fractions import Fraction
from pathlib import Path


def aperture(cam, count, fps):
    """Window coordinates are normalized in the output, focus in the original."""
    if 'window' not in cam:
        return None
    import re
    win = cam['window']
    if not isinstance(win, dict) or cam.get('keys') or not str(cam.get('label') or '').strip():
        raise ValueError("窗口需要取景说明，不能同时设置 keys")
    def vec(name, n, default=None):
        v = win.get(name, default)
        if not isinstance(v, list) or len(v) != n or not all(
            type(x) in (float,int) and 0 <= x <= 1 for x in v
        ):
            raise ValueError("窗口参数非法 " + name)
        return v
    mode = win.get('mode')
    box = vec('box', 4)
    x,y,w,h = box
    if min(w,h) < .08 or x+w > 1.000001 or y+h > 1.000001:
        raise ValueError("窗口过小或越界")
    a,b = vec('focus', 2, [.5,.5])
    z = win.get('scale',1)
    if type(z) not in (float,int) or not .1 <= z <= 3 or min(
        z*min(a,1-a)-w/2, z*min(b,1-b)-h/2
    ) < -1e-6:
        raise ValueError("取景区域超出原片，调整窗口位置、焦点或倍率")
    target = [z,100*(x+w/2-.5+z*(.5-a)),100*(y+h/2-.5+z*(.5-b))]
    soft = vec('soft',4,[0]*4)
    radius = win.get('radius',.16)
    paper = win.get('paper','#fff5db')
    if not re.fullmatch(r'#[0-9a-fA-F]{6}',paper) or type(radius) not in (float,int) or not 0 <= radius <= .5:
        raise ValueError("底色或圆角超出范围")
    if mode == 'stack' and not (
        w >= .5 and .26 <= h <= .55 and z < 1 and (y+h <= .56 or y >= .44)
    ):
        raise ValueError("上下分屏须将缩小的真人宽窗放在上方或下方，另一半留给图解")
    if mode in ('feather','surround'):
        if mode == 'surround' and (not all(soft) or z >= 1):
            raise ValueError("四周羽化须缩小人物，并在四边留出过渡")
        if any(gap>1e-6 and not feather for gap,feather in zip([x,y,1-x-w,1-y-h],soft)) or soft[0]+soft[2] >= w or soft[1]+soft[3] >= h or not any(soft):
            raise ValueError("收边方向须设置羽化并保留清晰区")
    elif mode not in ('inset','stack') or any(soft):
        raise ValueError("小窗与上下分屏不支持柔边参数")
    origin = vec("originBox", 4, [0,0,1,1])
    if "originBox" in win:
        l,t,ow,oh = origin
        if (mode not in ("stack","inset") or min(ow,oh)<=0 or l+ow>1 or t+oh>1
                or min(a-l, l+ow-a) < w/(2*z)-1e-6 or min(b-t,t+oh-b) < h/(2*z)-1e-6):
            raise ValueError("人物目标取景越出有效素材范围")
    envelope = [[0,1]]
    for tag, val in [('enter',1),('leave',0)]:
        if tag not in win:
            continue
        times = win[tag]
        if not isinstance(times,list) or len(times)!=2 or not all(type(t) in (float,int) and 0<=t<=count/fps for t in times):
            raise ValueError("请指定窗口动作起止秒")
        start,end = [min(count-1,round(t*fps)) for t in times]
        if start < envelope[-1][0] or end <= start:
            raise ValueError("窗口时序重叠或过短")
        if tag=='enter':
            envelope[0][1]=0
        if start > envelope[-1][0]:
            envelope.append([start,1-val])
        envelope.append([end,val])
    spec = dict(box=box, mode=mode, target=target, soft=soft, radius=radius, paper=paper, envelope=envelope)
    if mode in ("inset","stack") and len(envelope)>1:
        spec["originBox"] = origin
    return spec


def continues(previous, current):
    if not previous or "leave" in previous or "enter" in current:
        return False
    # Timing belongs to one shot. A steady follower inherits only the final geometry.
    def geometry(w):
        return {k:v for k,v in w.items() if k not in ("enter","leave","originBox")}
    return geometry(previous) == geometry(current)


def curve(cam, count, fps):
    win = aperture(cam, count, fps)
    if win:
        return [(i, *(win["target"] if u else [1,0,0])) for i,u in win["envelope"]]
    keys = cam.get("keys", [])
    if not (1 <= len(keys) <= 12 and str(cam.get("label") or "").strip()):
        raise ValueError("运镜需要名称和 1 至 12 个关键帧")
    result = []
    for t, zoom, x, y in keys:
        if not all(
            type(v) in (int, float) and math.isfinite(v) for v in (t, zoom, x, y)
        ):
            raise ValueError("运镜参数必须为有限数值")
        frame = min(count - 1, round(t * fps))
        if (
            (not result and t != 0)
            or (result and frame <= result[-1][0])
            or t * fps > count + 1
        ):
            raise ValueError("运镜从 0 秒开始，关键帧须按时间递增且不超过镜长")
        if not 1 <= zoom <= 3 or max(abs(x), abs(y)) > 50 * (zoom - 1) + 1e-6:
            raise ValueError("人物位移超出放大后的可裁切范围")
        result.append((frame, zoom, x, y))
    # Older project-local masks supply their own per-frame cosine path.
    if "framedMotion" in cam:
        track = cam["framedMotion"]
        if len(result)!=1 or not isinstance(track,list) or len(track)<2:
            raise ValueError("收窗轨迹无效")
        for i, row in enumerate(track):
            if (len(row)!=4 or type(row[0]) is not int or not 0<=row[0]<count
                    or row[0]!=track[0][0]+i or not all(type(x) in (int,float) and math.isfinite(x) for x in row)
                    or not .1<=row[1]<=3 or max(abs(row[2]),abs(row[3]))>100):
                raise ValueError("收窗轨迹越界")
        if any(abs(a-b)>1e-4 for a,b in zip(track[0][1:],result[0][1:])) or any(
             abs(a-b)>1e-4 for row in track for a,b in zip(row[1:],pose([track[0],track[-1]],row[0]))):
            raise ValueError("收窗轨迹与蒙版不匹配")
        return ([result[0]] if track[0][0] else []) + [track[0],track[-1]]
    return result


def pose(keys, frame):
    a = keys[0]
    for b in keys[1:]:
        if frame < b[0]:
            u = (frame - a[0]) / (b[0] - a[0])
            w = (1 - math.cos(math.pi * u)) / 2
            return [x + (y - x) * w for x, y in zip(a[1:], b[1:])]
        a = b
    return list(a[1:])


def corners(z, x, y):
    return (
        0.5 - z / 2 + x / 100,
        0.5 - z / 2 + y / 100,
        0.5 + z / 2 + x / 100,
        0.5 + z / 2 + y / 100,
    )


def transform(keys, first=0, count=None):
    # FFmpeg perspective's "in" starts at 1. Timeline enable uses zero-based n.
    xy = [corners(*k[1:]) for k in keys]
    params = []
    for j in range(4):
        expr = f"{xy[0][j]:.10f}"
        for i in range(1, len(xy)):
            delta = (xy[i][j] - xy[i - 1][j]) / 2
            if abs(delta) < 1e-10:
                continue
            offset = first + keys[i - 1][0] + 1
            span = keys[i][0] - keys[i - 1][0]
            expr += f"+({delta:.10f})*(1-cos(PI*clip((in-{offset})/{span},0,1)))"
        params.append("WH"[j % 2] + "*(" + expr + ")")
    xs = [0, 2, 0, 2]
    ys = [1, 1, 3, 3]
    args = ":".join(
        f"x{i}='{params[x]}':y{i}='{params[y]}'" for i, (x, y) in enumerate(zip(xs, ys))
    )
    gate = f":enable='between(n,{first},{first + count - 1})'" if count else ""
    return "perspective=sense=destination:interpolation=cubic:eval=frame:" + args + gate


def filters(p, timeline):
    fps = float(Fraction(p["fps"]))
    result = [f"fps={p['fps']}", "setpts=PTS-STARTPTS"]
    start = 0
    for part in timeline:
        count = part["frames"]
        if part.get("camera"):
            keys = curve(part["camera"], count, fps)
            if any(tuple(k[1:]) != (1,0,0) for k in keys):
                result.append(transform(keys, start, count))
        start += count
    return ",".join(result)


def capture(p, frame, position, output, size=None, mask=None):
    chain = [] if tuple(position) == (1,0,0) else [transform([[0, *position]])]
    if mask:
        chain.append("format=yuv444p[plate];[plate][1:v]overlay=format=auto")
    if size:
        chain.append(f"scale={size}:-2")
    tmp = output.with_name(uuid.uuid4().hex + ".jpg")
    try:
        subprocess.run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-nostdin",
                "-ss",
                f"{frame / float(Fraction(p['fps'])):.8f}",
                "-i",
                p["video"],
                *(["-i", str(mask)] if mask else []),
                "-frames:v",
                "1",
                "-filter_complex" if mask else "-vf",
                ",".join(chain) or "null",
                "-q:v",
                "2",
                tmp,
            ],
            check=True,
        )
        os.replace(tmp, output)
    finally:
        tmp.unlink(missing_ok=True)


def window_mask(spec, width, height, frame):
    """Static equivalent of window.cjs. No web renderer is needed for a board."""
    import numpy as np
    from PIL import Image

    amount = pose(spec["envelope"], frame)[0]
    origin = spec.get("originBox", [0, 0, 1, 1])
    x, y, w, h = [(a + (b-a)*amount)*size for a,b,size in
                  zip(origin, spec["box"], (width, height, width, height))]
    # Pixel centers match the canvas gradients. Use one axis per edge, not
    # a full-resolution coordinate mesh per side.
    xx = np.arange(width, dtype=np.float32) + .5
    yy = np.arange(height, dtype=np.float32) + .5
    if spec["mode"] in ("inset", "stack"):
        # Signed distance to a rounded rectangle, antialiased over one pixel.
        r = amount * spec["radius"] * min(w, h)
        dx = np.abs(xx - (x+w/2)) - (w/2-r)
        dy = np.abs(yy - (y+h/2)) - (h/2-r)
        alpha = np.hypot(np.maximum(dx, 0), np.maximum(dy, 0)[:,None])
        alpha += np.minimum(np.maximum(dx, dy[:,None]), 0)
        alpha += .5 - r
        np.clip(alpha, 0, 1, out=alpha)
    else:
        # Canvas interpolates 13 rounded opacity stops and composites the
        # four paper layers destination-over. Transmittances multiply.
        stops = np.arange(13)/12
        opacity = np.floor(127.5*(1+np.cos(np.pi*stops))+.5)/255
        def visible(distance, size, edge):
            span = amount * spec["soft"][edge] * size
            return 1 - np.interp(distance/span, stops, opacity) if span else 1.
        vx = visible(xx-x, width, 0) * visible(x+w-xx, width, 2)
        vy = visible(yy-y, height, 1) * visible(y+h-yy, height, 3)
        alpha = 1 - np.broadcast_to(vx * np.asarray(vy).reshape(-1, 1), (height, width))
    mask = Image.new("RGBA", (width, height), spec["paper"])
    mask.putalpha(Image.fromarray(np.rint(alpha*255).astype("uint8")))
    return mask


def storyboard(p, s):
    cam = s["camera"]
    fps = float(Fraction(p["fps"]))
    first = round(s["start"] * fps)
    count = round(s["end"] * fps) - first
    keys = curve(cam, count, fps)
    win = aperture(cam, count, fps)
    stamp = hashlib.sha256(
        json.dumps([first, count, keys, fps]+([win] if win else []), sort_keys=True).encode()
    ).hexdigest()[:12]
    previews = []
    center = keys[1][0] if len(keys) == 3 else count // 2
    points = {0, center, count - 1}
    if win:
        for (a,u),(b,v) in zip(win["envelope"],win["envelope"][1:]):
            if u != v:
                points.update([a,(a+b)//2,b])
    for i in sorted(points):
        frame = Path("boards") / f"ar-{s['id']}-{stamp}-{i}.jpg"
        state = pose(keys, i)
        if not frame.exists():
            if win:
                import tempfile
                with tempfile.TemporaryDirectory() as folder:
                    mask = Path(folder) / "window.png"
                    window_mask(win, p["width"], p["height"], i).save(mask, compress_level=1)
                    capture(p, first + i, state, frame, 432, mask=mask)
            else:
                capture(p, first + i, state, frame, 432)
        previews.append(
            {
                "at": round(i / fps, 3),
                "image": str(frame),
                "pose": [round(v, 4) for v in state],
            }
        )
    s["cameraFrames"] = previews


def board_timeline(p):
    fps = float(Fraction(p["fps"]))
    return [dict(frames=round(s["end"] * fps) - round(s["start"] * fps),
                 camera=s.get("camera")) for s in p["scenes"]]


def rhythm(p, timeline):
    """Count speaker-led, shared and fully covered shots on the output frame grid."""
    if len(timeline) != len(p["scenes"]):
        raise ValueError("分镜和输出时间轴不一致")
    fps = float(Fraction(p["fps"]))
    rows, warnings, starts = [], [], []
    previous_window = None
    cursor = full_run = longest_full = ar_run = longest_ar = 0
    for scene, part in zip(p["scenes"], timeline):
        cam, count = part.get("camera"), part["frames"]
        sid, at = scene["id"], cursor / fps
        cursor += count
        win = (cam or {}).get("window")
        kind = part.get("kind", scene["kind"])
        main = kind in ("纯口播", "口播贴片")
        keys = curve(cam, count, fps) if cam else [(0, 1, 0, 0)]
        if win and ((win["mode"] in ("feather","surround") and kind != "口播贴片")
                    or (win["mode"] in ("inset","stack") and main
                        and not (kind == "口播贴片" and continues(previous_window,win)))):
            raise ValueError(f"{sid} 请匹配人物窗口与画面类型")
        role = "primary" if main else ("shared" if win else "full")
        full_run = full_run + count if role == "full" else 0
        longest_full = max(longest_full, full_run)
        # Ordinary stickers still leave the original speaker full-bleed.
        layout = ("solo" if kind == "纯口播" else
                  "framed" if main and win else "overlay" if main else role)
        ar_run = ar_run + count if layout in ("solo", "overlay") else 0
        longest_ar = max(longest_ar, ar_run)
        mode, moves = "off", []
        if win:
            mode = win["mode"]
            carried = (continues(previous_window,win))
            if not carried:
                moves = [at + win.get("enter", [0])[0]]
                if previous_window:
                    warnings.append(f"{sid} 相邻窗口改变构图，检查能否保持原位")
            active = win.get("leave", [count/fps])[0] - win.get("enter", [0,0])[1]
            if active < 3 and not carried:
                warnings.append(f"{sid} 窗口稳定不足 3 秒，检查是否来得及读")
        elif main:
            moves = [at+a[0]/fps for a,b in zip(keys,keys[1:]) if a[1:] != b[1:]]
            mode = "move" if moves else "hold"
            if len(moves)>1:
                warnings.append(f"{sid} 同一口播多次移动，检查是否只是来回推拉")
            if rows and rows[-1]["mode"] in ("move","hold"):
                prev = rows[-1]["end_pose"]
                if max(abs(u-v) for u,v in zip(prev, keys[0][1:])) > .001:
                    warnings.append(f"{sid} 相邻口播取景跳变，检查是否是有意的硬切")
                    if not moves or moves[0] != at:
                        moves.insert(0, at)
        previous_window = win
        for start in moves:
            if starts and start - starts[-1] < 7 - 1e-6:
                warnings.append(f"{sid} 距上一次变化不足 7 秒，复查必要性")
            starts.append(start)
        rows.append(dict(id=sid,at=round(at,4),frames=count,role=role,layout=layout,mode=mode,events=moves,
                         end_pose=keys[-1][1:] if role!="full" else None))
    counts = {k:sum(r["mode"]==k for r in rows)
              for k in ("hold","move","inset","stack","feather","surround","off")}
    def total(*roles, field="role"):
        parts = [r["frames"] for r in rows if r[field] in roles]
        return dict(shots=len(parts), frames=sum(parts), seconds=round(sum(parts)/fps,3),
                    percent=round(100*sum(parts)/max(cursor,1),1))
    primary, shared, full = (total(k) for k in ("primary","shared","full"))
    broll = total("shared","full")
    solo = total("solo", field="layout")
    overlay = total("overlay", field="layout")
    framed = total("framed", field="layout")
    full_ar = total("solo","overlay",field="layout")
    # Judge presenter participation within the animation sections alone.
    # A long A-roll segment or sticker can never offset presenter-free animation.
    mix = dict(shots=broll["shots"], seconds=broll["seconds"],
               sharedShotPercent=round(100*shared["shots"]/broll["shots"],1) if broll["shots"] else None,
               sharedTimePercent=round(100*shared["frames"]/broll["frames"],1) if broll["frames"] else None)
    if broll["shots"] and any(shared[k] <= full[k] for k in ("shots","frames")):
        warnings.append("B-roll 中同屏未占多数，优先让真人参与图解，逐段复核独占画面的理由")
    if full_ar["frames"] > cursor/2 or longest_ar > 15*fps:
        warnings.append("满幅 A-roll 偏多，检查能否把完整讲解段改成人物与图解同屏，避免只加文字贴片")
    if longest_full > fps*10:
        warnings.append("连续全屏超过 10 秒，检查是否需要回到真人回应")
    if counts["hold"] < 2*counts["move"]:
        warnings.append("普通口播中主动运镜超过三分之一，建议减少")
    return dict(counts=counts,coverage=dict(primary=primary,shared=shared,full=full,
                visible=total("primary","shared"),solo=solo,overlay=overlay,framed=framed,
                fullARoll=full_ar,broll=mix),
                events=len(starts),minGap=round(min((b-a for a,b in zip(starts,starts[1:])),default=0),3)
                if len(starts)>1 else None,longestFull=round(longest_full/fps,3),
                longestFullARoll=round(longest_ar/fps,3),shots=rows,warnings=warnings)


def check_portrait(p, timeline):
    if p.get("audioOnly") or p.get("category") != "口播":
        return
    import sys
    report = rhythm(p, timeline)
    c = report["coverage"]
    print(f'口播构图 · B-roll 同屏 {c["shared"]["shots"]}/{c["broll"]["shots"]} 镜，'
          f'{c["shared"]["seconds"]}/{c["broll"]["seconds"]} 秒，'
          f'满幅真人含贴片 {c["fullARoll"]["percent"]}%', file=sys.stderr)
    for warning in report["warnings"]:
        print("构图复查 · " + warning, file=sys.stderr)
