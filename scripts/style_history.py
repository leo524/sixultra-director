"""Small local counts for the next pitch. No project text or media leaves the history scan."""
from collections import Counter
import json
import re

# Cues for recognising past treatments only. Never a list of permitted styles.
MOTIFS = {
    "纸张批注": r"红笔|改稿纸|便签|手账|稿纸|批注纸|纸片|铅笔",
    "信号与声波": r"信号|波形|声纹|声波|示波器|频谱",
    "深色荧光": r"(?:深蓝|藏蓝|靛蓝|墨蓝|暗色|深色|黑底|夜蓝).{0,45}(?:荧光|青柠|亮绿|酸绿|电光|霓虹)",
    "卡片飞入排列": r"(?:卡片|纸条|卡牌|卡墙|卡组).{0,24}(?:飞入|飞齐|依次|排列|抛出|铺开|弹出|展开|飞出)",
    "人物小窗配图板": r"真人小窗|人物小窗|人像小窗|(?:人物|真人).{0,8}(?:缩至|缩到|收至|退到|退至)",
    "轨道节点": r"轨道|节点|时间轴|刻度线|路径点",
    "拟物操作界面": r"控制台|仪表盘|键帽|机械键|仪表板|操作台",
    "剪贴拼贴": r"撕边|拼贴|剪贴|胶带|贴纸",
    "分屏对照": r"左右对比|左右分屏|双屏|分栏对照|双栏",
}


def frequent(root, category):
    files = []
    for folder in root.glob("film-*"):
        if folder.is_symlink() or not re.fullmatch(r"film-[0-9a-f]{16}", folder.name):
            continue
        path = folder / "project.json"
        try:
            if path.is_file() and not path.is_symlink():
                files.append((path.stat().st_mtime_ns, path))
        except OSError:
            continue
    counts, seen = Counter(), set()
    for _, path in sorted(files, reverse=True)[:32]:
        try:
            if path.stat().st_size > 8_000_000:
                continue
            p = json.loads(path.read_text(encoding="utf8"))
            if p["category"] != category or len(p["ideas"]) != 2:
                continue
            directions = tuple(sorted(x["name"]+" "+x["design"] for x in p["ideas"]))
            if directions in seen:
                continue
            seen.add(directions)
            counts.update(label for label, rule in MOTIFS.items()
                          if any(re.search(rule, text) for text in directions))
            if len(seen) == 5:
                break
        except (OSError, ValueError, KeyError, TypeError, RecursionError):
            continue
    return {label: n for label, n in counts.most_common(5) if n >= 2}
