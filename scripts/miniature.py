"""Optional B-roll direction, independent of the content category."""
STYLES = ("auto", "miniature")
METHODS = ("微缩世界", "机械交互", "连续运镜")


def choice(options):
    value = options.get("packaging", "auto")
    if value not in STYLES:
        raise ValueError("未知包装风格，请重新选择")
    return value


def enabled(project):
    return project.get("packaging") == "miniature"


def instruction(project, task):
    if not enabled(project):
        return ""
    steps = {
        "analysis": "两套提案各写 miniature，分别定格不同的内容动作。",
        "ideas": "按意见同步受影响的 miniature，未涉及方案不动。",
        "directed": "沿用选中方案，重点 B-roll 写 miniature 和 beats。",
        "board": "同步修订受影响镜头的 miniature 和 beats，保留锁定镜。",
        "trial": "仅预演选区内已确认的动作、运镜和声音。",
        "production": "按确认的动作、运镜和声音逐镜实现，核验起幅、接触与落幅。",
        "review": "只修订本轮涉及内容，复核动作和声音，保留锁定镜。",
    }
    return ("已选微缩景观包装，读 references/miniature.md。"
            + steps.get(task, "") + "围绕本期内容设计立体场景，不套示例道具。")


def check_event(event):
    if not isinstance(event, dict) or event.get("method") not in METHODS:
        raise ValueError("请在 miniature.method 指定微缩世界、机械交互或连续运镜")
    for key in ("subject", "action", "result", "camera"):
        value = event.get(key)
        if not isinstance(value, str) or not value.strip():
            raise ValueError("微缩景观缺少 miniature." + key)


def check_ideas(ideas):
    for idea in ideas:
        event = idea.get("miniature")
        check_event(event)
        if type(event.get("slot")) is not int or not 1 <= event["slot"] <= 6:
            raise ValueError("miniature.slot 应对应第 1 至 6 张提案图")
    a, b = [idea["miniature"] for idea in ideas]
    if all(a[k].strip() == b[k].strip() for k in ("subject", "action", "result")):
        raise ValueError("请为两案设计不同的主体动作，不能只变机位")


def check_board(items):
    found = False
    for shot in items:
        if "miniature" not in shot:
            continue
        check_event(shot["miniature"])
        if shot["kind"] not in ("原创动画", "素材包装"):
            raise ValueError("微缩景观请标在 B-roll 镜头：" + shot["id"])
        beats = shot.get("beats", [])
        if len(beats) < 2 or any(a[0] >= b[0] for a, b in zip(beats, beats[1:])):
            raise ValueError("请按时间先后标出主动作和结果的 beats：" + shot["id"])
        found = True
    if not found:
        raise ValueError("微缩景观需在重点 B-roll 标出 miniature 主体动作与结果")
