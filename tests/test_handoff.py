"""Exercise delivery to a fake chat without touching the studio or a real queue."""
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import director as d
import relay


class Handoff(unittest.TestCase):
    dest = ("fake", "thread")

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        context = d.project_at(Path(tmp.name).resolve())
        context.__enter__()
        self.addCleanup(context.__exit__, None, None, None)
        fake = patch.object(relay, "send", return_value="queued")
        self.send = fake.start()
        self.addCleanup(fake.stop)

    def action(self, op, **data):
        with d.edit(d.read()["revision"]) as project:
            d.event(project, dict(op=op, **data))
        return d.read()

    def test_submit_and_withdraw_each_kind_of_feedback(self):
        for stage in ("ideas", "board", "review"):
            with self.subTest(stage=stage):
                self.send.reset_mock()
                note = dict(id="n", handled=False, stage=stage, choice=0, scope="global",
                            version="v1", text="private feedback")
                d.save(dict(stage=stage, revision=5, ideas=[{}, {}], scenes=[{}], notes=[note],
                            active="v1" if stage == "review" else None, versions=[dict(id="v1")]))
                self.assertIsNone(relay.task(d.read()))
                submitted = self.action("submit" + stage.title())
                for _ in range(2):
                    relay.notify(submitted, self.dest)
                self.send.assert_called_once()
                message = self.send.call_args.args[1]
                self.assertNotIn(note["text"], message)
                self.assertIn(relay.BATCH[stage], message)
                self.assertIn("版本 6", message)
                self.action("reopen" + stage.title())
                with self.assertRaises(ValueError):
                    relay.notify(submitted, self.dest)
                self.send.assert_called_once()

    def test_retry_only_once_per_failed_attempt(self):
        p = dict(stage="analysis", revision=0)
        d.save(p)
        self.send.side_effect = ["failed", "queued"]
        relay.notify(p, None)
        self.assertEqual(relay.public(p, None)["relayStatus"], "offline")
        for attempt in (1, 1, 2, 2, 3):
            relay.notify(p, self.dest, attempt)
        self.assertEqual(self.send.call_count, 2)
        self.assertEqual(relay.public(p, self.dest)["relayStatus"], "queued")
        self.assertEqual(d.read(), p)

    def test_no_blind_retry(self):
        for revision, status in enumerate(("waiting", "unknown", "sending")):
            p = dict(stage="production", revision=revision)
            d.save(p)
            self.send.return_value = status
            relay.notify(p, self.dest)
            relay.notify(p, self.dest, 1)
            self.assertEqual(self.send.call_count, revision + 1)

    def test_old_requests_never_lock_review_or_send(self):
        state = dict(stage="review", revision=7, notes=[], scenes=[dict(id="01", locked=False)],
                     active="v1", versions=[dict(id="v1")], exportRequest=dict(id="v1", alpha=False))
        d.save(state)
        self.assertIsNone(relay.task(state))
        self.assertNotIn("exportRequest", relay.public(state, self.dest))
        self.assertNotIn("export", relay.ACTIONS)
        with self.assertRaises(ValueError):
            relay.notify(state, self.dest)
        for op in ("export", "cancelExport"):
            with self.assertRaisesRegex(ValueError, "直接下载"):
                self.action(op)
        self.assertEqual(d.read(), state)
        annotated = self.action("note", scope="global", text="调整节奏")
        self.assertNotIn("exportRequest", annotated)
        self.assertIsNone(relay.task(annotated))
        self.send.assert_not_called()
        submitted = self.action("submitReview")
        self.assertEqual(relay.task(submitted), "review")
        relay.notify(submitted, self.dest)
        self.send.assert_called_once()
        self.assertIn("reviewSubmission", self.send.call_args.args[1])

    def test_file_lookup_never_creates_a_delivery_or_updates_notes(self):
        from compose import deliver

        p = dict(stage="review", revision=10, active="v1", versions=[dict(id="v1", file="reviews/v1.mp4")],
                 notes=[dict(handled=False)])
        d.save(p)
        for name in ("reviews/v1.mp4", "input/captions.srt"):
            f = d.root()/name
            f.parent.mkdir()
            f.write_bytes(b"ok")
        with patch("builtins.print") as printed, patch("compose.ff") as render:
            deliver(10)
            self.assertEqual([c.args[0].name for c in printed.call_args_list], ["v1.mp4", "captions.srt"])
            with self.assertRaises(ValueError):
                deliver(9)
            render.assert_not_called()
        self.assertEqual(d.read(), p)
        self.assertFalse((d.root()/"delivery").exists())
        self.send.assert_not_called()


if __name__ == "__main__":
    unittest.main()
