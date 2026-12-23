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
