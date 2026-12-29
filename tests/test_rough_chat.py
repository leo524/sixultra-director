"""Exercise the workbench handoff without queueing messages or writing real drafts."""

import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import relay
import rough_chat
import rough_studio
import speech
from director import read, save


class RoughChat(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name).resolve()
        staging = root / ".sixultra-uploads"
        upload = staging / "upload"
        upload.mkdir(parents=True)
        self.server = SimpleNamespace(
            projects=root, staging=staging, dest=("stub", "bound-thread")
        )
        self.send = self.enterContext(
            patch.object(relay, "send", return_value="queued")
        )
        src = upload / "clip.mp4"
        src.write_bytes(b"sample")
        self.media = {
            "duration": 6,
            "height": 720,
            "width": 1280,
            "fps": "30",
            "audio": True,
        }
        item = rough_studio.prepare(
            self.server, src, "untrusted-filename.mp4", self.media
        )
        self.body = {
            "id": item["id"],
            "confirmed": True,
            "title": "untrusted-title",
            "thread": "client-thread",
        }
        self.folder = root / ("rough-" + item["id"])

    def confirm(self, **kwargs):
        return rough_studio.confirm(self.server, dict(self.body, **kwargs))

    def test_confirm_once_even_on_double_click(self):
        self.send.assert_not_called()
        with self.assertRaises(ValueError):
            self.confirm(confirmed=False)
        self.assertFalse(self.folder.exists())
        with ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(lambda i: self.confirm(), range(3)))
        public = self.confirm()
        self.assertEqual(public["relayStatus"], "queued")
        self.assertNotIn("request", public)
        self.assertNotIn("source", public)
        self.send.assert_called_once()
        dest, text = self.send.call_args.args
        self.assertEqual(dest, self.server.dest)
        self.assertNotIn("untrusted", text)
        self.assertNotIn("client-thread", text)
        self.assertIn(str(self.folder), text)
        self.assertIn(read(self.folder / "job.json")["request"], text)
        with self.assertRaises(ValueError):
            rough_studio.process(self.folder)

    def test_only_retry_definitive_failures_once_per_attempt(self):
        with patch.object(relay, "destination", return_value=None):
            self.assertEqual(self.confirm()["relayStatus"], "offline")
        self.confirm()
        self.send.assert_not_called()
        self.send.side_effect = ["failed", "unknown"]
        self.assertEqual(self.confirm(retryAttempt=1)["relayStatus"], "failed")
        self.confirm(retryAttempt=1)
        self.assertEqual(self.send.call_count, 1)
        self.assertEqual(self.confirm(retryAttempt=2)["relayStatus"], "unknown")
        self.confirm(retryAttempt=3)
        self.assertEqual(self.send.call_count, 2)

    def test_brief_follows_confirmed_job_and_retry_without_prompt_interpolation(self):
        brief = "保留切菜声。\n最后一段留两秒。"
        self.send.side_effect = ["failed", "queued"]
        self.confirm(roughBrief="  " + brief + "  ")
        self.confirm(retryAttempt=1, roughBrief="不能覆盖原要求")
        token = read(self.folder / "job.json")["request"]
        self.assertEqual(rough_chat.execute(self.folder, token, "status")["roughBrief"], brief)
        for call in self.send.call_args_list:
            self.assertIn("roughBrief", call.args[1])
            self.assertNotIn(brief, call.args[1])

    def test_optional_brief_checked_before_consuming_upload(self):
        for invalid in ([], "字" * 2001):
            with self.assertRaises(ValueError):
                self.confirm(roughBrief=invalid)
            self.assertFalse(self.folder.exists())
        self.confirm(roughBrief="   ")
        self.assertNotIn("roughBrief", self.send.call_args.args[1])

    def test_no_processing_wrong_source_or_token(self):
        self.confirm()
        job = read(self.folder / "job.json")
        with self.assertRaises(ValueError):
            rough_chat.execute(self.folder, "bad", "analyze")
        (self.folder / "clip.mp4").write_bytes(b"changed")
        with self.assertRaises(ValueError):
            rough_chat.execute(self.folder, job["request"], "analyze")
        self.assertFalse((self.folder / "analysis").exists())

    def test_preview_required_and_invalidated_by_edits(self):
        self.confirm()
        token = read(self.folder / "job.json")["request"]

        def run(op, *args):
            return rough_chat.execute(self.folder, token, op, *args)

        phrase = "我们再来看第二个案例"
        words = [
            [i * 0.2 + 0.1, i * 0.2 + 0.25, c]
            for i, c in enumerate(phrase * 2 + "的具体操作")
        ]
        result = ([[0.1, 5.1]], words, np.zeros(96000, dtype=np.float32))
        with (
            patch.object(speech, "recognize", return_value=result),
            patch.object(speech, "video_info", return_value=self.media),
            patch.object(speech, "analyze", side_effect=AssertionError),
        ):
            self.assertEqual(run("analyze")["stage"], "editing")
            with self.assertRaises(ValueError):
                run("analyze")
        work = self.folder / "analysis"
        decisions = {
            "cuts": [[0, len(phrase), "重复起句"]],
            "fixes": [],
            "breakBefore": [2 * len(phrase)],
        }
        save(decisions, work / "decisions.json")
        preview = run("preview")
        self.assertEqual(preview["editorial"]["mode"], "chat")
        self.assertEqual((work / "preview.srt").read_text().count(phrase), 1)
        self.assertTrue((work / "listen.wav").is_file())
        with patch.object(rough_studio, "publish") as publish:
            with self.assertRaises(ValueError):
                run("finish", preview["preview"], "")
            save(dict(decisions, cuts=[]), work / "decisions.json")
            with self.assertRaises(ValueError):
                run("finish", preview["preview"], "检查")
            publish.assert_not_called()
        self.assertFalse((self.folder / "draft.zip").exists())

    def test_desktop_listens_again_after_adjustment(self):
        from macos import ear
        key="a"*32
        self.server.desktop=SimpleNamespace(submit=lambda *_:dict(status="queued",desktopJob=key), busy="")
        self.enterContext(patch.object(relay.status, "desktop_lookup", lambda _: "queued", create=True))
        self.confirm()
        token=read(self.folder/"job.json")["request"]
        owner=SimpleNamespace(cancelled=False,append=lambda _:None)
        heard=[]
        class Listener:
            model="test"
            p=None
            def __init__(self, owner, path, env, temp):
                self.temp=temp
            def start(self):
                pass
            def ask(self, prompt, files):
                data=files[0][0].read_bytes()
                assert data.startswith(b"RIFF")
                heard.append(data)
                if len(heard)==3:
                    return dict(heard=True,note="复核新接缝",approved=True)
                cuts=[] if len(heard)==1 else [[0,2,"重启"]]
                return dict(heard=True,note="听到重启",decisions=dict(cuts=cuts,fixes=[]))
        words=[[i*.2+.1,i*.2+.25,c] for i,c in enumerate("今天今天我们来介绍一个简单的剪辑方法")]
        signal=np.sin(np.arange(96000)*.13).astype(np.float32)
        with patch.object(ear,"Listener",Listener), patch.object(speech,"recognize",return_value=([[.1,3.65]],words,signal)), patch.object(speech,"video_info",return_value=self.media), patch.object(rough_studio,"publish") as publish:
            ear.run(owner,"unused",{},self.folder,key,token)
            publish.assert_called_once()
            self.assertEqual(publish.call_args.args[3]["audioReview"]["round"],2)
        self.assertEqual(len(heard),3)
        self.assertNotEqual(heard[1],heard[2])
        self.assertEqual(heard[2],(self.folder/"analysis/listen.wav").read_bytes())

    def test_desktop_resume_requires_audio_proof(self):
        sent = []
        def submit(folder, message):
            sent.append(message)
            return dict(status="queued",desktopJob=str(len(sent)))
        self.server.desktop = SimpleNamespace(submit=submit, busy="")
        receipts = {"1":"queued", "2":"queued"}
        self.enterContext(patch.object(relay.status, "desktop_lookup", receipts.get, create=True))
        self.confirm()
        token = read(self.folder/"job.json")["request"]
        words = [[i*.2+.1, i*.2+.25, c] for i,c in enumerate("今天我们来介绍一个简单的剪辑方法")]
        with patch.object(speech, "recognize", return_value=([[.1,3.5]],words,np.zeros(96000,dtype=np.float32))) as transcribe, patch.object(speech, "video_info",return_value=self.media):
            rough_chat.execute(self.folder,token,"analyze")
            receipts["1"]="failed"
            self.assertTrue(rough_studio.status(self.folder)["canResume"])
            self.confirm(retryAttempt=1,resumeStage="checking")
            self.confirm(retryAttempt=0,resumeStage="editing")
            self.assertEqual(len(sent),1)
            with ThreadPoolExecutor(max_workers=2) as pool:
                list(pool.map(lambda _:self.confirm(retryAttempt=1,resumeStage="editing"),range(2)))
            self.assertEqual(len(sent),2)
            self.assertIn("禁止 analyze",sent[-1])
            self.assertIn("relayAttempt 为 2",sent[-1])
            transcribe.assert_called_once()
        preview=rough_chat.execute(self.folder,token,"preview")["preview"]
        with patch.object(rough_studio,"publish") as publish:
            with self.assertRaises(ValueError):
                rough_chat.execute(self.folder,token,"finish",preview,"无报告")
            audit=dict(job="1",model="test",original=["听首尾"],after=["核对接缝"],sourceParts=1,previewParts=1,round=1,preview=preview)
            report=self.folder/"analysis/audio-review.json"
            save(audit,report)
            with self.assertRaises(ValueError):
                rough_chat.execute(self.folder,token,"finish",preview,"其他任务")
            save(dict(audit,job="2",preview="stale"),report)
            with self.assertRaises(ValueError):
                rough_chat.execute(self.folder,token,"finish",preview,"旧预览")
            save(dict(audit,job="2",after=["  "]),report)
            with self.assertRaises(ValueError):
                rough_chat.execute(self.folder,token,"finish",preview,"无复听记录")
            publish.assert_not_called()
            save(dict(audit,job="2"),report)
            rough_chat.execute(self.folder,token,"finish",preview,"通过")
            publish.assert_called_once()
            self.assertEqual(publish.call_args.args[3]["audioReview"]["model"],"test")
