"""Propose retakes on original ASR token boundaries, never on subtitle lines."""

import json
import os
import re
import subprocess
import sys
from difflib import SequenceMatcher
from pathlib import Path


def clean(text):
    return re.sub(r"[\W_]+", "", text.casefold())


def text(words):
    return "".join(t for _, _, t in words)


def offsets(words):
    pos, out = 0, {}
    for i, (_, _, t) in enumerate(words):
        if value := clean(t):
            out[pos] = i
            pos += len(value)
    out[pos] = len(words)
    return out


def candidates(words):
    """Recall only. A repeated subject is not evidence that a clause may be cut."""
    raw = clean(text(words))
    starts = offsets(words)
    recent = {}
    hits = []
    for b, j in starts.items():
        if b + 2 > len(raw):
            break
        key = raw[b]
        prev = recent.setdefault(key, [])
        for a in reversed(prev):
            i = starts[a]
            if b - a > 64 or words[j][0] - words[i][0] > 25:
                break
            left = raw[a:b]
            n = len(left)
            if n < 3 or len(set(left)) < 2 or left[1] not in raw[b + 1 : b + 3]:
                continue
            right = raw[b : b + n + min(12, n // 2 + 2)]
            if right.startswith(left):
                matched, aligned, ratio = n, n, 1.0
            else:
                blocks = SequenceMatcher(
                    None, left, right, autojunk=False
                ).get_matching_blocks()[:-1]
                matched = sum(block.size for block in blocks)
                aligned = blocks[-1].b + blocks[-1].size
                ratio = 2 * matched / (n + aligned)
            if matched < 3 or ratio < 0.60 or (matched == 3 and n > 5):
                continue
            # Prefer the actual start, not a shifted match crossing the previous sentence.
            edge = (
                i == 0
                or words[i][0] - words[i - 1][1] > 0.18
                or words[i - 1][2].endswith(tuple("，。！？；,.?!"))
            )
            score = matched + 5 * ratio + 4 * edge - (left.count(key) - 1)
            if any(c in text(words[i : j - 1]) for c in "。？！"):
                score -= 5
            hits.append((score, i, j))
        prev.append(b)
    good = []
    for _, i, j in sorted(hits, key=lambda row: -row[0]):
        if not any(min(y, j) > max(i, x) for x, y in good):
            good.append((i, j))
    groups = []
    for i, j in sorted(good):
        if (
            groups
            and groups[-1][1] == i
            and clean(text(words[groups[-1][0] : i]))[:2] == clean(text(words[i:j]))[:2]
        ):
            i = groups.pop()[0]
        groups.append((i, j))
    return groups


def describe(words, i, j):
    return [
        text(words[max(i - 18, 0) : i]),
        text(words[i:j]),
        text(words[j : j + max(28, j - i + 8)]),
    ]


def join_context(words, span, dropped):
    """A veto examines the actual proposed join, excluding nearby failed takes."""
    i, j = span
    prior = [words[k] for k in range(max(0, i - 120), i) if k not in dropped]
    after = [words[k] for k in range(j, min(len(words), j + 160)) if k not in dropped]
    replacement = proof(words, i, j)
    if replacement:
        # A restarted clause may only add a modifier. In that case compare these
        # two clauses rather than attributing the next list item to the speaker.
        left = clean(text(words[i:j]))
        right = clean(text(words[j:replacement]))
        stream = iter(right)
        if left != right and all(ch in stream for ch in left):
            return [
                text(prior[-18:]),
                text(words[i:j]),
                text(words[j:replacement]),
                "expanded",
            ]
    return [text(prior[-18:]), text(words[i:j]), text(after[: max(28, j - i + 8)])]


def proposals(words, dropped, final=False):
    """Use permanent ASR ids internally. Window overlap is context only."""
    kept = [k for k in range(len(words)) if k not in dropped]
    rows = [words[k] for k in kept]
    options = {}
    if not final:
        for i, j in candidates(rows):
            # Never bridge an already cut gap and guess its source duration.
            if kept[j] - kept[i] == j - i:
                options[kept[i], kept[j]] = describe(rows, i, j)
    return kept, options


def locate(words, pair):
    if (
        not isinstance(pair, list)
        or len(pair) != 2
        or not all(isinstance(x, str) for x in pair)
    ):
        return None
    drop, right = map(clean, pair)
    if not (3 <= len(drop) <= 80 and 3 <= len(right) <= 40):
        return None
    full = clean(text(words))
    index = full.find(drop + right)
    if index < 0 or full.find(drop + right, index + 1) >= 0:
        return None
    mapping = offsets(words)
    if index in mapping and index + len(drop) in mapping:
        return mapping[index], mapping[index + len(drop)]


# A fluent answer from the model does not authorize rewriting timecodes or facts.
FACT = re.compile(
    r"[a-z]+|\d+|[零〇两一二三四五六七八九十百千万亿]+|不|没|无|非|从未|禁止"
)


def proof(words, i, j):
    if not (0 <= i < j < len(words) and 0.28 <= words[j - 1][1] - words[i][0] <= 20):
        return None
    phrase = text(words[i:j])
    left = clean(phrase)
    if len(left) < 3 or len(left) > 80 or len(set(left)) < 3 or "、" in phrase:
        return None
    if re.search(
        r"(一方面|首先|其次|一边|一是|二是|第[一二三四五六七八九]|相比之下|反过来|不仅|而是|与其|虽然|即使|千万|非常|务必|真的|一定要|再强调)",
        left,
    ):
        return None
    repeated = re.fullmatch(r"(.{4,}?)\1+", left)
    if repeated:
        left = repeated[1]
    right = ""
    best = None
    for k in range(j, min(len(words), j + len(left) + 15)):
        if words[k][0] - words[j][0] > 23:
            break
        right += clean(words[k][2])
        if len(right) > len(left) * 1.55 + 6:
            break
        if len(right) < 3 or FACT.findall(left) != FACT.findall(right):
            continue
        m = SequenceMatcher(None, left, right, autojunk=False)
        matches = sum(b.size for b in m.get_matching_blocks())
        if matches < 3 or m.ratio() < 0.60:
            continue
        # Do not confuse a shared subject with an equivalent statement.
        if not (
            right.startswith(left)
            or (right.endswith(left[-2:]) and (matches == len(left) or matches >= 8))
            or (
                matches >= 8
                and matches / len(left) >= 0.78
                and len(m.get_matching_blocks()) >= 3
            )
            or (
                matches >= 5
                and left.count(left[:3]) >= 2
                and left.startswith(right[:1])
                and matches / len(right) >= 0.8
            )
        ):
            continue
        # Similar sentence frames with different objects/actions are not retakes.
        if any(
            tag == "replace" and 0 < a < b < len(left) and b - a == d - c and b - a >= 2
            for tag, a, b, c, d in m.get_opcodes()
        ):
            continue
        if best is None or m.ratio() > best[0]:
            best = (m.ratio(), k + 1)
    return best[1] if best else None


def infer(batch):
    env_path = Path(os.getenv("SIXULTRA_EDITOR_HOME", Path(sys.prefix) / "rough-llm"))
    if not (env_path / "model/model.safetensors").is_file():
        raise FileNotFoundError("本机未安装语义模型")
    worker = Path(__file__).with_name("local_editor.py")
    p = subprocess.run(
        [env_path / "bin/python", "-I", worker, env_path / "model"],
        env=dict(
            os.environ,
            HF_HUB_OFFLINE="1",
            TRANSFORMERS_OFFLINE="1",
            HF_HUB_DISABLE_TELEMETRY="1",
        ),
        input=json.dumps(batch, ensure_ascii=False),
        text=True,
        capture_output=True,
        check=True,
        timeout=90 + 90 * len(batch) + 12 * sum(len(item["核对"]) for item in batch),
    )
    items = [json.loads(row) for row in p.stdout.splitlines() if row.strip()]
    if len(items) != len(batch) or any(
        not isinstance(v, dict)
        or not all(isinstance(v.get(key), list) for key in ("判断", "补删", "校字"))
        for v in items
    ):
        raise ValueError("审稿结果格式不符")
    return items


def read_pass(words, previous, number, reader=infer, log=None):
    dropped = {k for i, j in previous for k in range(i, j)}
    kept, options = proposals(words, dropped, final=number == 2)
    batch = []
    windows = []
    for start in range(0, len(words), 1600):
        end = start + 1600
        ids = [k for k in kept if start - 120 <= k < end + 120]
        rows = [words[k] for k in ids]
        choices = [span for span in options if start <= span[0] < end]
        before = [span for span in previous if start <= span[0] < end]
        batch.append(
            {
                "阶段": ("初审", "剪后复审", "最终复审")[number],
                "复核数": len(before),
                "文稿": "".join(
                    (
                        "｜"
                        if k and (a - rows[k - 1][1] > 0.24 or ids[k] != ids[k - 1] + 1)
                        else ""
                    )
                    + t
                    for k, (a, b, t) in enumerate(rows)
                ),
                "核对": [
                    [i, *row]
                    for i, row in enumerate(
                        [join_context(words, span, dropped) for span in before]
                        + [options[span] for span in choices],
                        1,
                    )
                ],
            }
        )
        windows.append((start, end, ids, rows, choices, before))
    new, restore, fixes = set(), set(), []
    for reply, (start, end, ids, rows, choices, before) in zip(
        reader(batch), windows, strict=True
    ):
        listed = before + choices
        if len(listed) != len(reply["判断"]):
            raise ValueError("待核对项目数量不一致")
        for num, (span, row) in enumerate(zip(listed, reply["判断"]), 1):
            if (
                not isinstance(row, list)
                or len(row) != 3
                or row[0] != num
                or row[2] not in ("删", "留", "待核")
            ):
                raise ValueError("审稿编号无效")
            if log is not None:
                log["judgments"].append(
                    dict(ids=span, decision=row[2], reason=str(row[1])[:120])
                )
            if row[2] == "删" and span not in previous:
                new.add(span)
            elif row[2] != "删" and span in previous:
                restore.add(span)
        if log is not None and not reply.get("全文", True):
            log["complete"] = False
        if number != 2:
            for pair in reply["补删"]:
                found = locate(rows, pair)
                if found:
                    i, j = found
                    if (
                        start <= ids[i] < end
                        and ids[j] - ids[i] == j - i
                        and (ids[i], ids[j]) not in listed
                        and proof(words, ids[i], ids[j])
                    ):
                        new.add((ids[i], ids[j]))
        if number:
            fixes.extend(reply["校字"])
    return new, restore, fixes


def caption_fixes(words, kept, pairs):
    """Only unique homophones prechecked by the local reader. Never retime audio."""
    result = [list(row) for row in words]
    transcript = text(words)
    indices = [k for k, (_, _, s) in enumerate(words) for _ in s]
    applied = []
    used = set()
    for old, new in pairs:
        if (
            not 2 <= len(old) == len(new) <= 6
            or old == new
            or transcript.count(old) != 1
            or FACT.search(old + new)
            or re.search("[了地的得他她它]", old + new)
        ):
            continue
        a = transcript.index(old)
        slots = indices[a : a + len(old)]
        if used.intersection(slots) or not set(slots) <= kept:
            continue
        for offset, char in enumerate(new, a):
            k = indices[offset]
            pos = offset - indices.index(k)
            s = result[k][2]
            result[k][2] = s[:pos] + char + s[pos + 1 :]
        used.update(slots)
        applied.append([old, new])
    return result, applied


def review(words, align, notify, reader=infer):
    """One edit, one veto pass and at most one recheck of new decisions."""
    active = {}
    log = dict(mode="semantic", rounds=[], flagged=[], accepted=[], fixes=[])
    blocked = set()
    try:
        for number in range(3):
            notify("reading" if not number else "reviewing")
            entry = dict(complete=True, judgments=[], added=[], restored=[])
            log["rounds"].append(entry)
            new, restore, fixes = read_pass(
                words, sorted(active), number, reader, entry
            )
            if not entry["complete"] or any(
                q["decision"] == "待核" for q in entry["judgments"]
            ):
                log["mode"] = "partial"
            blocked.update(
                q["ids"] for q in entry["judgments"] if q["decision"] == "待核"
            )
            for span in sorted(restore):
                active.pop(span)
                blocked.add(span)
                entry["restored"].append(span)
            for i, j in sorted(new):
                end = proof(words, i, j)
                if (
                    (i, j) in blocked
                    or not end
                    or any(i < k and a < end for (a, b), (k, _) in active.items())
                ):
                    blocked.add((i, j))
                    continue
                edge = align(i, j)
                if edge is None:
                    blocked.add((i, j))
                    continue
                active[i, j] = (end, edge)
                entry["added"].append((i, j))
            if number and not entry["added"] and not restore:
                break
    except (
        OSError,
        subprocess.SubprocessError,
        ValueError,
        TypeError,
        KeyError,
    ) as exc:
        # Never ship a speculative edit if its review did not complete.
        log.update(mode="basic", failure=type(exc).__name__)
        return words, [], log
    cuts = []
    kept = set(range(len(words)))
    for (i, j), (end, (a, b)) in sorted(active.items()):
        kept.difference_update(range(i, j))
        label = text(words[i:j])
        cuts.append((a, b, "语义重录 · " + label[:42]))
        log["accepted"].append(
            dict(ids=[i, j], start=a, end=b, removed=label, retained=text(words[j:end]))
        )
    for i, j in sorted(blocked):
        if (
            kept.issuperset(range(i, j))
            and "、" not in text(words[i:j])
            and (
                clean(text(words[i:j]))[:2] == clean(text(words[j : j + 3]))[:2]
                or proof(words, i, j)
            )
        ):
            log["flagged"].append(dict(at=words[i][0], text=text(words[i:j])))
    edited, log["fixes"] = caption_fixes(words, kept, fixes)
    return edited, cuts, log
