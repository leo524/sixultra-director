"""Editorial direction is separate from the optional visual treatment."""
# Keep existing portrait, tutorial and product validation on their original paths.
CATEGORIES = {
    "智能导演": "智能导演",
    "人物主导": "口播",
    "视觉叙事": "视觉叙事",
    "演示主导": "实操",
    "商业宣传": "产品展示",
}

SLOTS = {
    "智能导演": "开场钩子 内容引入 核心信息 关键细节 节奏转折 收束回应",
    "视觉叙事": "场景开场 主体登场 动作展开 关键特写 视觉转折 结果落幅",
}

DIRECTION = {
    "智能导演": "依据原片与字幕判断主线，按段选择真人、场景或真实演示。两案尝试不同的讲述重心。",
    "人物主导": "优先真人讲述与对视，用同屏动作和贴片解释重点，保留自然停顿。",
    "视觉叙事": "重点交给能看懂的场景与动作，设计因果、空间和镜头交接，避免文字卡片连播。",
    "演示主导": "真实操作占主要画面，按意图、操作、反馈安排特写和停留，保证细节清晰。",
    "商业宣传": "先见产品差异，再用真实操作和结果验证卖点，按产品宣传片规则执行。",
}


def choice(options):
    value = options.get("strategy")
    if value is not None and (not isinstance(value, str) or value not in CATEGORIES):
        raise ValueError("未知包装策略，请重新选择")
    return value


def instruction(project):
    name = project.get("strategy")
    if not isinstance(name, str) or name not in DIRECTION:
        return ""
    text = DIRECTION[name]
    if project.get("audioOnly") and name in ("人物主导", "智能导演"):
        text = "按旁白叙述节奏组织全幅画面，使用真实素材和图解，不生成虚构人物。"
    return f"本期包装策略为「{name}」。{text}遵循 references/strategy.md，示意图不作为本片素材。"
