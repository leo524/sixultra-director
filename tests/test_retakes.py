"""Offline regression cases. Never uses the user's projects or Jianying directory."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from fractions import Fraction
from pathlib import Path
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import retakes as rt
import rough_studio
import speech


def tokens(s):
    return [[0.2 * i + 0.1, 0.2 * i + 0.26, c] for i, c in enumerate(s)]


def accept(batch):
    return [
        {"判断": [[r[0], "重录", "删"] for r in b["核对"]], "补删": [], "校字": []}
        for b in batch
    ]


def run(w, reader=accept):
    pcm = np.zeros(16000 * 60, dtype=np.float32)
    return rt.review(
        w,
        lambda i, j: speech.quiet_edges(w, i, j, Fraction(30), pcm),
        lambda _: None,
        reader,
    )


class Retakes(unittest.TestCase):
    def test_restarts_in_unpunctuated_asr(self):
        for left, right in [
            ("前端开发评估前端开发", "前后端开发评估工作量排期"),
            (
                "但是不仁因为一件事情短期内看不到这儿",
                "但是不能因为一件事情短期内看不到价值",
            ),
            ("对一个行业的理解", "对一个行业加深的理解"),
            (
                "说到成本，我们再来说说个人注意力的成本。",
                "说到成本，多说几句个人注意力的成本，尤其重要。",
            ),
            ("这个方向这个方向", "这个方向值得考虑"),
        ]:
            with self.subTest(left=left):
                w = tokens("都是你的成本。" + left + right)
                _, edits, report = run(w)
                self.assertEqual([x["removed"] for x in report["accepted"]], [left])
                self.assertEqual(len(edits), 1)
                self.assertEqual(len(report["rounds"]), 2)

    def test_do_not_trust_an_overeager_model(self):
        for a, b in [
            ("放弃一个方向", "放弃一个项目"),
            ("缺乏项目经验", "缺乏管理经验"),
            ("今天能做10次", "今天能做15次"),
            ("今天不能去", "今天能去"),
            ("非常重要", "非常重要"),
            ("投资要看收益、", "投资要看风险"),
            ("我们第一步准备数据", "我们第二步整理数据"),
        ]:
            with self.subTest(a=a):
                w = tokens(a + b)
                self.assertIsNone(rt.proof(w, 0, len(a)))
                self.assertFalse(run(w)[1])

    def test_post_read_can_veto(self):
        seen = []

        def veto(batch):
            seen.append(batch[0]["文稿"])
            ans = accept(batch)
            if len(seen) == 2:
                ans[0]["判断"][0][2] = "留"
            return ans

        w = tokens("今天讲讲今天讲讲管理")
        _, cuts, report = run(w, veto)
        self.assertFalse(cuts)
        self.assertEqual(
            seen, ["今天讲讲今天讲讲管理", "今天讲讲管理", "今天讲讲今天讲讲管理"]
        )
        self.assertTrue(report["flagged"])

    def test_missed_take_is_checked_again(self):
        def late(batch):
            result = accept(batch)
            if batch[0]["阶段"] == "初审":
                result[0]["判断"][0][2] = "留"
            return result

        _, edits, report = run(tokens("今天讲讲今天讲讲管理"), late)
        self.assertEqual(len(report["rounds"]), 3)
        self.assertEqual(len(edits), 1)

    def test_failure_on_second_read_rolls_back(self):
        def fail(batch):
            if batch[0]["阶段"] != "初审":
                raise TimeoutError
            return accept(batch)

        _, cuts, report = run(tokens("今天讲讲今天讲讲管理"), fail)
        self.assertFalse(cuts)
        self.assertEqual(report["mode"], "basic")

    def test_guard_overlap_and_ambiguous_anchors(self):
        w = tokens("开场今天讲讲今天讲讲管理")
        w[1][1] = w[2][0] + 0.2
        self.assertIsNone(speech.quiet_edges(w, 2, 6, Fraction(30), np.zeros(160000)))
        self.assertIsNone(rt.locate(w + w, ["今天讲讲", "今天讲讲管理"]))
        self.assertIsNone(rt.locate(w, ["未说过的话", "今天讲讲"]))
        self.assertEqual(rt.locate(w, ["今天讲讲", "今天讲讲管理"]), (2, 6))

    def test_an_invalid_reply_does_not_authorize_deletion(self):
        def invalid(batch):
            answer = accept(batch)
            answer[0]["判断"][0][0] = 99
            return answer

        _, cuts, report = run(tokens("准备资料准备资料再开始"), invalid)
        self.assertFalse(cuts)
        self.assertEqual(report["mode"], "basic")

    def test_shifted_windows_do_not_double_cut(self):
        draft = tokens("好" * 1596 + "前端开发评估前端开发前后端开发评估工作量排期")
        # No audio decode for a long timeline test.
        _, edits, report = rt.review(
            draft, lambda i, j: (draft[i][0], draft[j][0]), lambda _: None, accept
        )
        self.assertEqual(len(edits), 1)
        self.assertEqual(report["accepted"][0]["removed"], "前端开发评估前端开发")

    def test_review_uses_draft_clock(self):
        points = speech.review_points(
            dict(
                flagged=[dict(at=14.1, text="前段待核"), dict(at=26.4, text="后段待核")]
            ),
            dict(
                clips=[
                    dict(sourceUs=10_000_000, targetUs=0, durationUs=3_000_000),
                    dict(sourceUs=20_000_000, targetUs=3_000_000, durationUs=9_000_000),
                ]
            ),
        )
        self.assertEqual(points["points"], [dict(time="00:09", text="后段待核")])

    def test_extra_cannot_invent_words_or_change_numbers(self):
        w = tokens("练习三次练习五次")

        def hostile(batch):
            answer = accept(batch)
            answer[0]["补删"] = [["编造的字", "完全没有"], ["练习三次", "练习五次"]]
            answer[0]["校字"] = [["三次", "五次"]]
            return answer

        result, cuts, report = run(w, hostile)
        self.assertEqual(w, result)
        self.assertEqual([], cuts)
        self.assertEqual([], report["fixes"])

    def test_long_pause_and_short_kept_word(self):
        w = [
            [0.04, 0.5, "说完"],
            [11.55, 12.26, "接着讲"],
            [12.31, 12.4, "不"],
            [12.42, 12.8, "着急"],
        ]
        plan = speech.make_plan(
            Path(__file__),
            [(0, 0.6), (11.5, 13)],
            w,
            dict(duration=13, fps="30", width=1280, height=720),
            [(12, 12.3, "第一处"), (12.41, 12.8, "第二处")],
        )
        self.assertGreater(plan["cuts"][0]["end"] - plan["cuts"][0]["start"], 10)
        self.assertIn("不", [c["text"] for c in plan["cues"]])

    def test_unique_caption_fix_does_not_change_source(self):
        w = tokens("我们先试措")
        corrected, applied = rt.caption_fixes(w, set(range(len(w))), [["试措", "试错"]])
        self.assertEqual(rt.text(corrected), "我们先试错")
        self.assertEqual(rt.text(w), "我们先试措")
        self.assertEqual(len(applied), 1)

    def test_workbench_to_disposable_draft(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            folder = root / ("rough-" + "a" * 32)
            folder.mkdir()
            drafts = root / "drafts"
            drafts.mkdir()
            state = dict(
                title="隔离验收",
                id="a" * 32,
                seconds=9,
                autoInstall=True,
                importName="隔离验收",
            )
            path = folder / "job.json"
            path.write_text(json.dumps(state))
            src = folder / "clip.mp4"
            subprocess.run(
                [
                    "ffmpeg",
                    "-loglevel",
                    "error",
                    "-f",
                    "lavfi",
                    "-i",
                    "color=blue:s=320x240:r=30:d=9",
                    "-f",
                    "lavfi",
                    "-i",
                    "sine=frequency=400:duration=9",
                    "-c:v",
                    "libx264",
                    "-c:a",
                    "aac",
                    str(src),
                ],
                check=True,
            )
            w = tokens("来看前端开发评估前端开发前后端开发评估工作量排期")
            w.extend([[s + 8, e + 8, t] for s, e, t in tokens("讲完了")])
            fake = ([(0, 5.1), (8, 8.9)], w, np.zeros(16000 * 9))
            with (
                patch.dict(os.environ, SIXULTRA_JIANYING_DIR=str(drafts)),
                patch.object(speech, "recognize", return_value=fake),
                patch.object(
                    rt,
                    "review",
                    side_effect=lambda *a: original_review(*a, reader=accept),
                ),
            ):
                rough_studio.process(folder)
                state = rough_studio.status(folder)
                self.assertEqual(state["stage"], "ready", state)
                self.assertEqual(state["installedName"], "隔离验收")
                self.assertEqual(state["editorial"]["retakes"], 1)
                self.assertTrue((drafts / "隔离验收/draft_info.json").is_file())
                self.assertTrue((folder / "draft.zip").is_file())
                self.assertTrue((folder / "analysis/editorial.json").is_file())
                timeline = json.loads((folder / "analysis/timeline.json").read_text())
                subs = "".join(c["text"] for c in timeline["cues"])
                self.assertEqual(subs, "来看前后端开发评估工作量排期讲完了")
                self.assertEqual(len(timeline["removedFrames"]), 2)


original_review = rt.review
