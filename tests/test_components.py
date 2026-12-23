"""Template drafts and review-bound confirmation, independent of ffmpeg."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import components
import director
import inspiration


class ReviewTemplates(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        base = Path(temp.name).resolve()
        self.library = base / "library"
        ctx = director.project_at(base)
        ctx.__enter__()
        self.addCleanup(ctx.__exit__, None, None, None)
        self.clip = base / "cut.mp4"
        self.clip.write_bytes(b"version one")
        parts = [
            dict(
                sid=i,
                camera=dict(
                    window=dict(mode="inset", box=[x, 0.05, 0.2, 0.2], enter=[0, 0.5])
                ),
                sounds=[dict(peak=4 * i + 1)],
            )
            for i, x in enumerate([0.05, 0.75])
        ]
        self.project = dict(
            stage="review",
            revision=8,
            active="v",
            notes=[],
            category="口播",
            ideas=[dict(name="剪报", design="纸张 #234567")],
            selected=0,
            versions=[dict(id="v", file=self.clip.name, timeline=parts)],
            scenes=[
                dict(
                    id=i,
                    kind="口播贴片",
                    start=i * 4,
                    end=i * 4 + 4,
                    beats=[[1, "仅限原片的文案飞入"]],
                )
                for i in range(2)
            ],
        )
        director.save(self.project)
        self.binding = dict(revision=8, version="v")

    def preview(self):
        return inspiration.template_draft(self.library, self.binding)

    def approval(self):
        draft = self.preview()
        return dict(
            confirm=True,
            name="新模板",
            draftId=draft["draftId"],
            components=[
                dict(id="opening", name="起势", rule="推进入画", spec={"x": 1})
            ],
        )

    def test_preview_is_read_only_and_separates_anchors(self):
        draft = self.preview()
        self.assertEqual(draft["name"], "剪报")
        self.assertFalse(self.library.exists())
        self.assertEqual(director.read(), self.project)
        windows = [c for c in draft["components"] if "window" in c["spec"]]
        self.assertEqual(len(windows), 2)
        self.assertEqual(components.retime(windows[0], 8)["window"]["enter"], [0, 1])
        sound = next(c for c in draft["components"] if c["id"] == "sound")
        self.assertEqual(components.retime(sound, 8)["accents"][0]["at"], 2)

    def test_only_user_approved_fields_survive(self):
        name, _, recipe = components.approved(self.project, self.approval())
        self.assertEqual(name, "新模板")
        (item,) = recipe["components"]
        self.assertEqual(item["name"], "起势")
        self.assertEqual(item["rule"], "推进入画")
        self.assertNotIn("example", item)
        self.assertNotIn("仅限原片", json.dumps(item, ensure_ascii=False))
        self.assertEqual(
            components.retime(item, 8)["cues"], [dict(at=2, action="移入")]
        )
        self.assertEqual(item["spec"]["cues"][0]["at"], 0.25)

    def test_cannot_save_unapproved_or_stale_draft(self):
        body = self.approval()
        for invalid in [
            dict(confirm=False),
            dict(name=" "),
            dict(components=[]),
            dict(components=[dict(id="invented")]),
            dict(components=body["components"] * 2),
        ]:
            with self.assertRaises(ValueError):
                components.approved(self.project, dict(body, **invalid))
        self.clip.write_bytes(b"changed edition")
        with self.assertRaisesRegex(ValueError, "重新审核"):
            inspiration.collect(self.library, None, binding=(8, "v"), approval=body)
        self.assertFalse(inspiration.catalog(self.library))
        for changes in [
            dict(notes=[dict(handled=False)]),
            dict(revision=9),
            dict(active="v2"),
            dict(stage="board"),
        ]:
            director.save(dict(self.project, **changes))
            with self.assertRaises(ValueError):
                self.preview()
