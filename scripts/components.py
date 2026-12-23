"""Reusable style parameters from the approved cut, without its script or media."""

import hashlib
import json
import re

from director import active, file, require, root

WINDOWS = {
    "inset": "人物窗",
    "stack": "真人分屏",
    "feather": "柔边人像",
    "surround": "四边羽化",
}
GESTURES = (
    ("翻页", r"翻页|翻开|翻到|折页|揭开|揭纸"),
    ("划线", r"划线|下划|划去"),
    ("圈注", r"圈住|圈出|画圈"),
    ("套印", r"套印|盖章|落印"),
    ("叠放", r"叠起|叠放|堆叠|叠成"),
    ("展开", r"展开|摊开|拉开"),
    ("移入", r"飞进|飞入|滑入|驶入|入场|弹入|带入"),
    ("落位", r"落下|落定|落位|到位"),
    ("聚焦", r"放大|推近|拉近|聚焦|高亮"),
    ("并列", r"并排|并列|左右两|并置"),
    ("保留", r"保留|保持|停留|稳住"),
    ("收起", r"收起|撤掉|退出|退场|离场|收回|消失|清空"),
)


def matches(pattern, text, limit=6):
    return list(dict.fromkeys(re.findall(pattern, text, re.I)))[:limit]


def progress(value, length):
    return round(max(0, min(1, value / length)), 5)


def rows_for(p):
    parts = {part["sid"]: part for part in active(p)["timeline"]}
    rows = []
    for scene in p["scenes"]:
        part = parts.get(scene["id"])
        require(part and scene["end"] > scene["start"], "审阅版与分镜不匹配")
        begin, end = scene["start"], scene["end"]
        duration = end - begin
        beats = scene.get("beats", [])
        # Never use a working shot's camera override in place of the active edition.
        camera = part.get("camera") or {}
        rows.append(
            dict(
                start=begin,
                end=end,
                kind=part.get("kind", scene["kind"]),
                camera=camera,
                window=camera.get("window") or {},
                description=scene.get("description", "")
                + " "
                + " ".join(str(b[1]) for b in beats),
                cues=[
                    dict(
                        at=progress(t, duration),
                        action=next(
                            (
                                a
                                for a, pattern in GESTURES
                                if re.search(pattern, str(desc))
                            ),
                            "揭示",
                        ),
                    )
                    for t, desc in beats
                ],
                sounds=[
                    dict(
                        at=progress(c["peak"] - begin, duration),
                        gain=round(c.get("gain", 0.18), 4),
                    )
                    for c in part.get("sounds", [])
                    if c.get("peak") is not None
                ],
            )
        )
    require(rows, "没有可供提取的已审阅镜头")
    return rows


def style_spec(p, rows):
    text = p["ideas"][p["selected"]]["design"]
    design = root() / "DESIGN.md"
    if (
        design.is_file()
        and not design.is_symlink()
        and design.stat().st_size <= 128_000
    ):
        text += "\n" + design.read_text(encoding="utf8", errors="replace")
    swatches = " ".join(r["window"].get("paper", "") for r in rows)
    return dict(
        palette=matches(r"#[0-9a-f]{6}\b", (swatches + " " + text).lower()),
        fonts=matches(
            r"宋体|黑体|苹方|Arial Black|思源宋体|思源黑体|圆体|楷体|无衬线|衬线|等宽|PingFang SC|Songti SC",
            text,
        ),
        motifs=matches(
            r"纸飞机|剪报|报纸|纸边|胶带|半调|套印|纸张|卡纸|纸片|手绘|线稿|颗粒|点阵|剪影|拼贴|网格|波形|光标|指针|小人|实体书册|书页|日历|墨迹|玻璃|金属",
            text,
        ),
        tones=matches(
            r"奶油纸|暖白|米白|深蓝|浅蓝|朱红|橙红|灰黑|蓝红|蓝色|橙色|黑白|金色|冷白|淡黄",
            text,
        ),
    )


def components(p):
    rows = rows_for(p)
    result = []

    def add(key, name, rule, slots, group, spec=None, pick=None):
        if not group:
            return
        row = pick or group[0]
        if spec is not None:
            params = spec
        else:
            params = dict(layer=row["kind"], cues=row["cues"])
            # Capture visual primitives without inheriting literal names, quotes or numbers.
            symbols = matches(
                "纸飞机|日历|卡片|纸条|纸签|便签|书页|清单|折线|柱状图|曲线|时间轴|箭头|齿轮|进度条|波形|光标|指针|放大镜|刻度|印章|投影|对话框|图标|勾号|报纸|剪报",
                row["description"],
                3,
            )
            if symbols:
                params["motifs"] = symbols
        result.append(
            dict(
                id=key,
                name=name,
                rule=rule,
                slots=slots.split("、"),
                spec=params,
                example=dict(start=row["start"], end=row["end"], count=len(group)),
            )
        )

    def selected(kind):
        return [r for r in rows if r["kind"] == kind]

    def rich(group):
        return max(group, key=lambda r: len(r["cues"]), default=None)

    style = style_spec(p, rows)
    if any(style.values()):
        words = style["motifs"][:3] + style["tones"][:2]
        fonts = "、".join(style["fonts"][:3])
        add(
            "style",
            "画面风格",
            ("保留" + "、".join(words) + "的视觉特征。" if words else "")
            + ("分层使用" + fonts + "。" if fonts else "")
            + "按新片背景对比度重新校对字重和强调色。",
            "主标题、强调信息、背景",
            rows[:1],
            style,
        )
    first = rows[0]
    gestures = [c["action"] for c in first["cues"] if c["action"] != "揭示"]
    add(
        "opening",
        first["kind"] + "开场",
        (
            "按“" + " → ".join(gestures[:4]) + "”推进。"
            if gestures
            else "首句给出关键动作。"
        )
        + "让主信息在第一处重音落定，按新句长调整入场。",
        "主体、主标题、强调词",
        rows[:1],
    )
    stickers = selected("口播贴片")
    add(
        "sticker",
        "分层强调贴片",
        "先给关键词，再按说话节奏补充信息。同组内容一起保留到句末，避开眼口和字幕。",
        "关键词、补充说明",
        stickers,
        pick=rich(stickers),
    )
    media = selected("素材包装")
    add(
        "evidence",
        "原件与细节",
        "先让观众看清原件，再定位关键区域，最后保持结果。屏幕操作按新素材坐标重标。",
        "图片或录屏、焦点区域、说明",
        media,
        pick=rich(media),
    )
    animated = selected("原创动画")
    compare = [
        r
        for r in animated
        if re.search("对比|对照|前后|差距|左右|两组|两侧|并排", r["description"])
    ]
    add(
        "compare",
        "同尺度对照",
        "用同一基准呈现两组对象，依次揭示差异，最后并置供比较。",
        "对照项、参照项、差异",
        compare,
        pick=rich(compare),
    )
    rest = [r for r in animated if r not in compare]
    add(
        "diagram",
        "分步图解",
        "以一个主体承接各次动作，每次只新增一层关系，保留最终状态供读完。",
        "主体、过程、结果",
        rest,
        pick=rich(rest),
    )
    # Keep different anchors selectable without creating a component for each shot.
    windows = {}
    for row in rows:
        mode = row["window"].get("mode")
        if mode not in WINDOWS:
            continue
        x, y, width, height = row["window"]["box"]
        horizontal = (
            "左" if x + width / 2 < 0.38 else "右" if x + width / 2 > 0.62 else "中"
        )
        vertical = (
            "上" if y + height / 2 < 0.38 else "下" if y + height / 2 > 0.62 else "部"
        )
        where = {
            "中部": "居中",
            "中上": "上方",
            "中下": "下方",
            "左部": "左侧",
            "右部": "右侧",
        }.get(horizontal + vertical, horizontal + vertical)
        windows.setdefault((mode, where), []).append(row)
    for (mode, where), group in windows.items():
        # Prefer an actual entrance, not a continuation without the transition.
        row = max(group, key=lambda r: ("enter" in r["window"], "leave" in r["window"]))
        w = row["window"]
        window = {
            k: w[k]
            for k in ("mode", "box", "soft", "radius", "scale", "paper")
            if k in w
        }
        for k in ("enter", "leave"):
            if k in w:
                window[k] = [progress(t, row["end"] - row["start"]) for t in w[k]]
        a, b = w["box"][2:]
        name = where + WINDOWS[mode]
        add(
            "camera-" + mode + "-" + where,
            name,
            f"人物在{where}，窗宽 {a:.0%}、高 {b:.0%}。按新素材的人脸位置调整焦点，连续讲解时保持窗位。",
            "人物、同屏内容、人脸焦点",
            group,
            dict(window=window),
            row,
        )
    moves = [
        r for r in rows if not r["window"] and len(r["camera"].get("keys", [])) > 1
    ]
    if moves:
        r = moves[0]
        keys = [
            [progress(k[0], r["end"] - r["start"]), *k[1:4]]
            for k in r["camera"]["keys"]
        ]
        add(
            "move",
            "人物运镜",
            "保留原来的推拉和停顿顺序，按新构图校准位移与缩放，检查画面边缘。",
            "主体、取景中心",
            moves,
            dict(keys=keys),
        )
    turns = [
        r
        for r in rows
        if re.search("翻页|折页|揭开|遮挡|擦除|转场|翻到|过渡", r["description"])
    ]
    if turns:
        turns.sort(
            key=lambda r: (
                not re.search("翻页|折页|揭开|遮挡|擦除|翻到", r["description"])
            )
        )
        action = matches("翻页|折页|揭开|遮挡|擦除|翻到", turns[0]["description"], 1)
        add(
            "transition",
            (action or ["动作"])[0].replace("翻到", "翻页") + "转场",
            "用前景运动遮住换景点，让下一镜沿同一方向接续，避免重复进场。",
            "前景物、上一画面、下一画面",
            turns,
        )
    audio = [r for r in rows if r["sounds"]]
    if audio:
        r = min(audio, key=lambda row: abs(len(row["sounds"]) - 3))
        add(
            "sound",
            "动作音点位",
            "让声音峰值贴合动作落点。替换音色后重新校准峰值和增益，给原声留出空间。",
            "动作音、音量",
            audio,
            dict(accents=r["sounds"]),
            r,
        )
    if len(rows) > 1:
        last = rows[-1]
        add(
            "closing",
            "原景收尾" if last["kind"] == "纯口播" else "结尾落点",
            "收回信息层，让人物说完最后一句。"
            if last["kind"] == "纯口播"
            else "让最后一个动作带出结论，保持到口播结束。",
            "结论、收尾动作",
            rows[-1:],
        )
    return result


def retime(component, seconds):
    """Instantiate normalized trigger points on a new shot, leaving the template untouched."""
    require(0 < seconds < 10800, "新镜头时长无效")
    spec = json.loads(json.dumps(component["spec"]))

    def t(v):
        return round(v * seconds, 5)

    for field in ("cues", "accents"):
        for cue in spec.get(field, []):
            cue["at"] = t(cue["at"])
    for key in spec.get("keys", []):
        key[0] = t(key[0])
    window = spec.get("window", {})
    for field in ("enter", "leave"):
        if field in window:
            window[field] = [t(x) for x in window[field]]
    return spec


def draft(p):
    v = active(p)
    src = file(v["file"]).stat()
    items = components(p)
    title = p["ideas"][p["selected"]]["name"].strip()[:48]
    data = dict(name=title, revision=p["revision"], version=v["id"], components=items)
    signature = [str(root()), src.st_size, src.st_mtime_ns, data]
    data["draftId"] = hashlib.sha256(
        json.dumps(signature, sort_keys=True).encode()
    ).hexdigest()
    return data


def approved(p, body):
    require(body.get("confirm") is True, "请先审核组件，再点击确定")
    preview = draft(p)
    require(body.get("draftId") == preview["draftId"], "模板草稿已变化，请重新审核")

    def field(value, limit, title):
        require(
            isinstance(value, str) and 0 < len(value.strip()) <= limit,
            f"请填写{title}，最多 {limit} 字",
        )
        return value.strip()

    name = field(body.get("name"), 48, "模板名称")
    note = body.get("note", "")
    require(isinstance(note, str) and len(note) <= 1600, "模板说明过长")
    choices = body.get("components")
    allowed = {c["id"]: c for c in preview["components"]}
    require(
        isinstance(choices, list) and 1 <= len(choices) <= len(allowed),
        "请至少保留一个组件",
    )
    items = []
    examples = {}
    for value in choices:
        require(
            isinstance(value, dict) and isinstance(value.get("id"), str), "组件格式无效"
        )
        c = allowed.pop(value["id"], None)
        require(c, "组件重复或已失效，请重新审核")
        c["name"] = field(value.get("name"), 32, "组件名称")
        c["rule"] = field(value.get("rule"), 360, "复用说明")
        examples[c["id"]] = c.pop("example")
        items.append(c)
    require(
        len(set(c["name"] for c in items)) == len(items), "同一模板里的组件名称不能重复"
    )
    return (
        name,
        note.strip(),
        dict(version=p["active"], schema=2, components=items, examples=examples),
    )
