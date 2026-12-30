"""Proposal inputs belong to one project. Never send their contents to the queue."""

from pathlib import Path
import io
import json
import shutil
import sys
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import director
import relay
import studio


class ProposalInputs(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.draft = Path(tmp.name) / "draft"
        self.asset = self.draft / ("b" * 32)
        self.asset.mkdir(parents=True)
        self.dest = Path(tmp.name) / "project"
        (self.dest / "input").mkdir(parents=True)
        self.src = self.asset / "reference.png"
        self.src.write_bytes(b"original")
        self.item = dict(
            name="图表.png", token=self.asset.name, kind="image", ext=".png", size=8
        )
        director.save(self.item, self.asset / "asset.json")

    def take(self, **fields):
        return studio.proposal_inputs({"proposal": fields}, self.draft, self.dest)

    def test_auto_director_optional_brief_and_references(self):
        opts = dict(category="智能导演")
        self.assertEqual(studio.recipes(opts, self.draft), (None, []))
        opts.update(brief="开场参考 @演示", ids=["demo"])
        with patch.object(studio.library, "lookup", return_value={"id": "demo"}):
            creative, cases = studio.recipes(opts, self.draft)
        self.assertEqual(creative["brief"], opts["brief"])
        self.assertEqual(cases, [{"id": "demo"}])
        prompt = relay.prompt(dict(opts, creative=creative, revision=0, stage="analysis"))
        self.assertIn("status.creative", prompt)
        self.assertNotIn(opts["brief"], prompt)

    def test_empty_and_text_only(self):
        self.assertIsNone(self.take(text="  "))
        self.assertEqual(
            self.take(text="  参考开场  "), dict(text="参考开场", assets=[])
        )
        with self.assertRaises(ValueError):
            self.take(text="超" * 6001)

    def test_attachments_only_and_no_hidden_custom_draft(self):
        proposal = self.take(tokens=[self.asset.name])
        opts = dict(category="自定义", brief="")
        self.assertEqual(studio.recipes(opts, self.draft, proposal)[0]["brief"], "")
        opts.update(category="口播", brief="隐藏的自定义", ids=["unrelated"])
        self.assertEqual(studio.recipes(opts, self.draft, proposal), (None, []))
        self.assertNotIn(self.asset.name, json.dumps(proposal))
        shutil.rmtree(self.asset)
        self.assertEqual(
            (self.dest / proposal["assets"][0]["file"]).read_bytes(), b"original"
        )

    def test_bad_token_never_imports_a_file(self):
        for keys in (
            [".."],
            ["c" * 32],
            [self.asset.name] * 2,
            [str(i).zfill(32) for i in range(21)],
        ):
            with self.subTest(keys=keys), self.assertRaises(ValueError):
                self.take(tokens=keys)
        self.assertFalse(list((self.dest / "input").iterdir()))

    def test_prompt_references_project_data_only(self):
        proposal = self.take(tokens=[self.asset.name], text="不要把这句话放进队列")
        with director.project_at(self.dest):
            message = relay.prompt(
                dict(stage="analysis", revision=0, proposal=proposal)
            )
        self.assertIn("proposal.assets", message)
        for value in (self.asset.name, self.item["name"], proposal["text"]):
            self.assertNotIn(value, message)

    def test_folder_paths_are_metadata_only(self):
        for relative in ("../a.jpg", "/etc/a.jpg", "目录/.cache/a.jpg", "目录/b.jpg"):
            with self.assertRaises(ValueError):
                studio.stage_reference(None, 8, "a.jpg", relative)
        names = ["参考/开头/图表.png", "参考/演示/图表.png"]
        director.save(dict(self.item, relativePath=names[0]), self.asset / "asset.json")
        other = self.draft / ("c" * 32)
        other.mkdir()
        director.save(
            dict(self.item, relativePath=names[1], token=other.name),
            other / "asset.json",
        )
        (other / "reference.png").write_bytes(b"version2")
        assets = self.take(tokens=[self.asset.name, other.name])["assets"]
        self.assertEqual([m["relativePath"] for m in assets], names)
        self.assertEqual(
            [(self.dest / m["file"]).read_bytes() for m in assets],
            [b"original", b"version2"],
        )
        with self.assertRaises(ValueError):
            studio.reference_tokens([f"{i:032x}" for i in range(201)])

    def test_proposal_and_custom_share_resolved_mentions(self):
        label = "@【图表.png】"
        opts = dict(category="自定义", brief="开场用" + label, proposal={
            "tokens": [self.asset.name], "mentions": {label: self.asset.name}
        })
        result = studio.proposal_inputs(opts, self.draft, self.dest)
        self.assertEqual(result["mentions"], {label: result["assets"][0]["file"]})
        self.assertNotIn(self.asset.name, json.dumps(result))

    def setup_feedback(self, stage="board"):
        (self.dest / "uploads").mkdir()
        director.save(dict(stage=stage, revision=2, active=None, notes=[],
                           ideas=[{}, {}], scenes=[dict(id="A", assets=[], locked=False)]),
                      self.dest / "project.json")
        return director.project_at(self.dest.resolve())

    def test_folder_note_and_reuse_after_withdrawal(self):
        name = "图表/图表.png"
        director.save(dict(self.item, relativePath=name), self.asset / "asset.json")
        with self.setup_feedback():
            first = studio.feedback(2, dict(op="note", scope="global", text="参考 @【图表/】",
                tokens=[self.asset.name], mentions={"@【图表/】": [self.asset.name]}), self.draft)
            n = first["notes"][0]
            rel = n["assets"][0]["file"]
            self.assertEqual(n["mentions"], {"@【图表/】": [rel]})
            shutil.rmtree(self.asset)
            studio.feedback(3, dict(op="note", sid="A", text="开头用 @【图表.png】",
                mentions={"@【图表.png】": rel}), self.draft)
            with director.edit(4) as project:
                director.event(project, dict(op="discard", id=n["id"]))
            with director.edit(5) as project:
                director.event(project, dict(op="submitBoard"))
            project = director.read()
            message = relay.prompt(project)
            self.assertIn("mentions", message)
            self.assertNotIn(name, message)
            self.assertNotIn(rel, message)
            self.assertEqual(director.pending(project)[0]["assets"], n["assets"])
            self.assertEqual(director.file(rel).read_bytes(), b"original")

    def test_bad_binding_expired_token_and_lock_rollback(self):
        with self.setup_feedback():
            for fields in [
                dict(tokens=[self.asset.name], mentions={"@【图】": "project.json"}),
                dict(tokens=[self.asset.name, "f" * 32]),
                dict(tokens=[self.asset.name], mentions={"@【错】": self.asset.name}),
            ]:
                with self.subTest(fields=fields), self.assertRaises(ValueError):
                    studio.feedback(2, dict(op="note", sid="A", text="@【图】", **fields), self.draft)
            self.assertEqual(director.read()["revision"], 2)
            with director.edit(2) as p:
                director.event(p, dict(op="lock", sid="A"))
            for op in ("attach", "note"):
                with self.assertRaises(ValueError):
                    studio.feedback(3, dict(op=op, sid="A", text="改", tokens=[self.asset.name]), self.draft)
            self.assertFalse(list((self.dest / "uploads").iterdir()))
            self.assertEqual(director.read()["notes"], [])

    def test_idea_choice_and_stale_revision(self):
        with self.setup_feedback("ideas"):
            action = dict(op="note", choice=1, text="调整开场", tokens=[self.asset.name])
            p = studio.feedback(2, action, self.draft)
            self.assertEqual(p["notes"][0]["choice"], 1)
            with self.assertRaises(ValueError):
                studio.feedback(2, action, self.draft)
            with director.edit(3) as p:
                director.event(p, dict(op="submitIdeas"))
            with self.assertRaises(ValueError):
                studio.feedback(4, action, self.draft)
            self.assertEqual(len(list((self.dest / "uploads").iterdir())), 1)

    def test_invalid_image_leaves_no_staged_file(self):
        handler = SimpleNamespace(
            server=SimpleNamespace(staging=self.draft), rfile=io.BytesIO(b"document")
        )
        with patch.object(studio, "probe") as probe, self.assertRaises(ValueError):
            studio.stage_reference(handler, 8, "bad.jpg")
        probe.assert_not_called()
        self.assertEqual(list(self.draft.iterdir()), [self.asset])


if __name__ == "__main__":
    unittest.main()
