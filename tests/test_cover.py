"""Local-only workbench regression checks. No real chat, projects or messages."""

import shutil
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import cover
import director
import relay


class CoverTests(unittest.TestCase):
    def setUp(self):
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        self.dir = Path(tmp).resolve()
        self.enterContext(director.project_at(self.dir))
        self.send = self.enterContext(
            patch.object(relay, "send", return_value="queued")
        )
        self.payload = {
            "confirm": True,
            "version": "v1",
            "ratio": "3:4",
            "title": "仅测试标题",
            "tags": " A、B、 A 、、",
        }
        self.p = {
            "stage": "review",
            "revision": 8,
            "active": "v1",
            "versions": [{"id": "v1", "file": "film.mp4"}],
            "duration": 4,
            "video": "film.mp4",
        }
        (self.dir / "film.mp4").write_bytes(b"clip")
        director.save(self.p)

    def request(self, **extra):
        with director.project_at(self.dir):
            return cover.request(dict(self.payload, **extra), ("test", "bound-thread"),
                                 self.dir / "stage")

    def stage(self, n, video=False):
        token = f"{n:032x}"
        folder = self.dir / "stage" / token
        folder.mkdir(parents=True)
        ext = ".mov" if video else ".png"
        src = folder / ("reference" + ext)
        if video:
            src.write_bytes(b"video")
        else:
            Image.new("RGB", (12, 12), (n, 0, 0)).save(src)
        Image.new("RGB", (6, 6)).save(folder / "thumb.jpg")
        director.save(dict(token=token, name="素材" + ext, ext=ext,
                           kind="video" if video else "image", size=src.stat().st_size),
                      folder / "asset.json")
        return token

    def test_cover_image_roles_mentions_and_reuse(self):
        a, b, c, d = [self.stage(n) for n in range(4)]
        data = dict(idea="放大 @【人物】 ，借鉴 @【排版】", materials=[a,b], references=[c,d],
                    mentions={"@【人物】": b, "@【排版】": [c,d]})
        self.send.side_effect = ["failed", "queued", "queued", "queued"]
        first = self.request(**data)
        brief = first["brief"]
        self.assertEqual(brief["mentions"]["@【人物】"], brief["materials"][1]["file"])
        self.assertEqual(brief["mentions"]["@【排版】"], [i["file"] for i in brief["references"]])
        prompt = self.send.call_args.args[1]
        self.assertNotIn(data["idea"], prompt)
        for field in ("idea", "materials", "references"):
            self.assertIn("brief." + field, prompt)
        shutil.rmtree(self.dir / "stage")
        self.assertEqual(self.request(**data)["id"], first["id"])
        self.send.assert_called_once()
        retry = self.request(**data, previous=first["id"], retryAttempt=1)
        self.assertEqual(retry["id"], first["id"])
        self.assertEqual(retry["brief"], brief)
        changed = self.request(**dict(data, idea=data["idea"] + " 的色调"))
        swapped = self.request(**dict(data, materials=[c,d], references=[a,b]))
        self.assertEqual(len({h["id"] for h in (first, changed, swapped)}), 3)
        for h in (first, changed, swapped):
            for group in cover.GROUPS:
                for img in h["brief"][group]:
                    for key in ("file", "thumb"):
                        self.assertEqual((self.dir / img[key]).parent, cover.directory(h["id"]))
                        self.assertTrue((self.dir / img[key]).is_file())
        self.assertEqual(director.read(), self.p)

    def test_reject_bad_cover_images_without_partial_snapshot(self):
        image, video = self.stage(1), self.stage(2, video=True)
        for args in [dict(references=[video]), dict(materials=[image], references=[image]),
                     dict(materials=[image, "a"*32]), dict(materials=["../bad"]),
                     dict(idea="x"*6001), dict(idea="@【图】", mentions={"@【图】": image})]:
            with self.subTest(args=list(args)), self.assertRaises(ValueError):
                self.request(**args)
        self.assertEqual(list((self.dir / "covers").glob("*")), [])
        self.send.assert_not_called()

    def test_confirmation_and_validation(self):
        for invalid in [
            {"confirm": False},
            {"title": " "},
            {"version": "v0"},
            {"ratio": "1:1"},
            {"focus": "both"},
            {"focus": None},
        ]:
            with self.assertRaises(ValueError):
                self.request(**invalid)
        director.save(dict(self.p, reviewSubmission={"version": "v1"}))
        with self.assertRaises(ValueError):
            self.request()
        self.send.assert_not_called()
        for ratio in ("3:4", "4:3", "9:16"):
            brief = cover.fields({"title": "标题", "ratio": ratio})
            self.assertEqual((brief["tags"], brief["subtitle"]), ([], ""))

    def test_duplicate_submit_and_prompt_data(self):
        with ThreadPoolExecutor(3) as pool:
            jobs = list(
                pool.map(lambda _: self.request(thread="client-supplied"), range(3))
            )
        self.assertEqual(len({j["id"] for j in jobs}), 1)
        self.send.assert_called_once()
        dest, message = self.send.call_args.args
        self.assertEqual(dest, ("test", "bound-thread"))
        self.assertNotIn(self.payload["title"], message)
        self.assertIn(jobs[0]["id"], message)
        self.assertEqual(cover.history("v1")[0]["brief"]["tags"], ["A", "B"])
        self.assertEqual(director.read(), self.p)

    def test_retry_failed_only(self):
        self.send.side_effect = ["failed", "unknown"]
        h = self.request()
        self.request()
        self.assertEqual(self.send.call_count, 1)
        h2 = self.request(previous=h["id"], retryAttempt=h["attempt"])
        self.request(previous=h["id"], retryAttempt=h2["attempt"])
        self.assertEqual(h2["id"], h["id"])
        self.assertEqual(self.send.call_count, 2)

    def test_focus_is_a_separate_design_and_survives_retry(self):
        self.send.side_effect = ["queued", "failed", "queued"]
        person = self.request()
        self.assertEqual(person["brief"]["focus"], "person")
        self.assertIn("人物占比大", self.send.call_args.args[1])
        material = self.request(focus="materials")
        self.assertNotEqual(person["id"], material["id"])
        self.assertEqual(self.request(focus="materials")["id"], material["id"])
        retried = self.request(focus="materials", previous=material["id"], retryAttempt=1)
        self.assertEqual(retried["id"], material["id"])
        self.assertIn("素材占比大", self.send.call_args.args[1])
        self.assertNotIn(self.payload["title"], self.send.call_args.args[1])
        self.assertEqual([h["brief"]["focus"] for h in cover.history("v1")],
                         ["materials", "person"])

    def test_balanced_is_distinct_and_restorable(self):
        ids = {self.request(focus=f)["id"] for f in ("materials", "person")}
        job = self.request(focus="balanced")
        self.assertNotIn(job["id"], ids)
        self.assertIn("人物与素材平衡", self.send.call_args.args[1])
        self.assertEqual(self.request(focus="balanced")["id"], job["id"])
        self.assertEqual(cover.history("v1")[0]["brief"]["focus"], "balanced")
        self.assertEqual(self.send.call_count, 3)

    def test_legacy_request_is_not_queued_twice(self):
        first = self.request()
        path = cover.directory(first["id"]) / "request.json"
        previous = director.read(path)
        for key in ("focus", "idea", "materials", "references"):
            previous["brief"].pop(key, None)
        director.save(previous, path)
        self.assertEqual(self.request(focus="person")["id"], first["id"])
        self.send.assert_called_once()
        self.assertNotEqual(self.request(focus="materials")["id"], first["id"])
        self.assertEqual(director.read(path), previous)

    def test_edition_change_and_invalid_keys(self):
        key = self.request()["id"]
        for k in (key + "/../x", "/tmp", "a" * 32):
            with self.assertRaises(ValueError):
                cover.execute("status", k)
        director.save(
            dict(self.p, active="v2", versions=[{"id": "v2", "file": "film.mp4"}])
        )
        with self.assertRaises(ValueError):
            cover.execute("prepare", key)
        self.assertEqual(cover.history("v2"), [])

    def test_publish_separate_versions_and_sizes(self):
        for ratio, size in cover.RATIOS.items():
            key = self.request(ratio=ratio)["id"]
            with patch.object(
                cover, "candidates", return_value={"sheets": {"source": "sheet"}}
            ):
                cover.execute("prepare", key)
                with self.assertRaises(ValueError):
                    cover.execute("prepare", key)
            with patch.object(
                cover,
                "run",
                side_effect=lambda cmd: Path(cmd[-1]).write_bytes(b"frame"),
            ):
                cover.execute("select", key, at=1.5, source="source")
            art = self.dir / "test.png"
            Image.new("RGB", (200, 200)).save(art)
            with self.assertRaises(ValueError):
                cover.execute("finish", key, image=art)
            Image.new("RGB", size).save(art)
            cover.execute("finish", key, image=art)
            h = cover.history("v1")[0]
            self.assertEqual((self.dir / h["url"]).read_bytes(), art.read_bytes())
            self.assertEqual(h["size"], list(size))
            with self.assertRaises(ValueError):
                cover.execute("finish", key, image=art)
            self.assertEqual(self.request(ratio=ratio)["id"], key)
            self.assertNotEqual(
                self.request(ratio=ratio, previous=key, regenerate=True)["id"], key
            )
        self.assertEqual(director.read(), self.p)
