"""No user CLI, account, network, media or projects are required."""
import json
from pathlib import Path
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
from macos import agents
import relay

STUB = r'''
import json, sys
from pathlib import Path
def finish():
    Path("project.json").write_text(json.dumps({"stage":"ideas","revision":1}))
if sys.argv[1]=="login":
    print("Logged in using ChatGPT")
elif sys.argv[1]=="exec":
    assert "workspace-write" in sys.argv and "--ephemeral" in sys.argv
    text=sys.stdin.read()
    assert "SKILL.md" in text
    if "publish" in text:
        finish()
    print(json.dumps({"type":"item.completed","item":{"type":"agent_message","text":"done"}}))
else:
    assert sys.argv[1]=="--acp"
    def out(**fields):
        print(json.dumps(fields),flush=True)
    for line in sys.stdin:
        m=json.loads(line)
        if m.get("method")=="initialize": out(id=1,result={"protocolVersion":1})
        elif m.get("method")=="session/new": out(id=2,result={"sessionId":"local"})
        elif m.get("method")=="session/prompt":
            out(method="session/request_permission",id=45,params={"toolCall":{"title":"write"},
               "options":[{"kind":"allow_always","optionId":"unsafe"},{"kind":"allow_once","optionId":"yes"}]})
        elif m["id"]==45:
            if m["result"]["outcome"]=={"outcome":"selected","optionId":"yes"}: finish()
            out(id=3,result={"stopReason":"end_turn"})
'''

class MacAgents(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base=Path(tmp.name)
        self.exe=self.base/"testcli"
        self.exe.write_text("#!"+sys.executable+"\n"+STUB)
        self.exe.chmod(0o700)
        self.projects=self.base/"projects"
        self.folder=self.projects/"film-local"
        self.folder.mkdir(parents=True)
        (self.folder/"project.json").write_text('{"stage":"analysis","revision":0}')
        stub=patch.object(agents,"locate",side_effect=lambda k,s:dict(id=k,path=str(self.exe),name=k))
        stub.start()
        self.addCleanup(stub.stop)
        self.router=agents.Agents(self.base,self.projects)
        self.addCleanup(self.router.cancel)

    def wait(self, predicate):
        deadline=time.monotonic()+5
        while not predicate() and time.monotonic()<deadline:
            time.sleep(.02)
        self.assertTrue(predicate(),self.router.view())

    def connect(self, key):
        self.router.action(dict(op="connect",key=key))
        self.wait(lambda:not self.router.busy)
        self.assertEqual(self.router.chosen["id"],key)

    def test_disconnected_no_fallback(self):
        with patch.object(relay,"target",side_effect=AssertionError):
            self.assertIs(relay.destination(type('Server',(),{'desktop':self.router})()),self.router)
            self.assertEqual(relay.dispatch(self.router,"publish",self.folder),dict(status="offline"))
        self.assertFalse(self.router.settings.exists())

    def test_codex_and_restore(self):
        self.connect("codex")
        self.assertEqual(set(json.loads(self.router.settings.read_text())),{"id","real"})
        restored=agents.Agents(self.base,self.projects)
        restored.restore()
        self.wait(lambda:bool(restored))
        restored.action(dict(op="disconnect"))
        self.assertFalse(restored.settings.exists())
        with self.assertRaises(ValueError):
            self.router.submit(self.base,"outside")
        for msg,expected in [("no output","failed"),("publish","queued")]:
            result=relay.dispatch(self.router,msg,self.folder)
            self.wait(lambda:not self.router.busy)
            self.assertEqual(self.router.lookup(result["desktopJob"]),expected)

    def test_global_progress_uses_only_the_active_desktop_job(self):
        key="b"*32
        self.router.job=key
        self.router.busy="task:"+key
        self.router.progress_context=(self.folder,None,None,dict(stage="analysis",revision=0))
        (self.folder/"ideas").mkdir()
        (self.folder/"ideas/a.jpg").write_text("x")
        receipt=dict(revision=0,stage="analysis",status="queued",started=10,desktopJob="c"*32)
        path=self.folder/relay.RECEIPT
        path.write_text(json.dumps(receipt))
        self.assertEqual(self.router.view()["progress"]["percent"],0)
        path.write_text(json.dumps(dict(receipt,desktopJob=key)))
        self.assertIn("1 张图",self.router.view()["progress"]["label"])
        path.write_text(json.dumps(dict(receipt,desktopJob=key,revision=1)))
        self.assertEqual(self.router.view()["progress"]["percent"],0)
        (self.folder/"project.json").write_text('{"stage":"ideas","revision":1}')
        self.assertEqual(self.router.view()["progress"]["percent"],100)
        self.router.job=""
        self.assertIsNone(self.router.view()["progress"])

    def test_board_failure_is_scoped_to_job(self):
        self.connect("codex")
        (self.folder/"project.json").write_text('{"stage":"directed","revision":4}')
        self.exe.write_text(self.exe.read_text().replace('"text":"done"', '"text":"Chromium 被系统沙盒拦截，未生成。私有文稿"'))
        key=self.router.submit(self.folder,"board")["desktopJob"]
        self.wait(lambda:not self.router.busy)
        self.assertEqual(self.router.lookup(key),"failed")
        self.assertIn("人物窗口",self.router.view()["result"])
        self.assertEqual(self.router.failure_hint(key,"directed"),self.router.view()["result"])
        self.assertNotIn("私有文稿",(self.router.jobs/key).read_text())
        self.assertFalse(self.router.failure_hint("../project.json","directed"))
        (self.router.jobs/key).write_text('{"status":"failed"}')
        self.assertIn("保留所选创意",self.router.failure_hint(key,"directed"))

    def test_buddy_permission(self):
        self.connect("buddy")
        for allow in (False,True):
            job=self.router.submit(self.folder,"publish")["desktopJob"]
            self.wait(lambda:self.router.permission_box is not None)
            self.assertEqual(self.router.submit(self.folder,"duplicate")["status"],"offline")
            with self.assertRaises(ValueError):
                self.router.action(dict(op="permission",id="stale",allow=True))
            self.router.action(dict(op="permission",id=self.router.permission_box["id"],allow=allow))
            self.wait(lambda:not self.router.busy)
            self.assertEqual(self.router.lookup(job),"queued" if allow else "failed")

    def test_cancel_pending_permission(self):
        self.connect("buddy")
        job=self.router.submit(self.folder,"publish")["desktopJob"]
        self.wait(lambda:self.router.permission_box is not None)
        self.router.action(dict(op="cancel",job=job))
        self.wait(lambda:not self.router.busy)
        self.assertEqual(self.router.lookup(job),"failed")

    def test_audio_attachment_and_response(self):
        from macos import ear
        import wave
        # One second over the boundary. The second chunk starts 0.5s before the seam.
        self.base.joinpath("audio.f32").write_bytes(bytes((ear.SPLIT+ear.RATE)*4))
        sources=ear.chunks(self.base,self.base,True)
        self.assertEqual(len(sources),2)
        with wave.open(str(sources[1][0]),"rb") as wav:
            self.assertEqual(wav.getnframes(), ear.RATE*1.5)
        for invalid in ['{}','{"heard":false}', 'not JSON']:
            with self.assertRaises(ValueError):
                ear.parse(invalid)
        client=ear.Listener.__new__(ear.Listener)
        client.owner=self.router
        client.thread="test"
        records=[]
        def record(method,**kw):
            records.append(kw)
            return dict(turn=dict(id="one"))
        client.request=record
        client.incoming=lambda:iter([
            dict(method="item/completed",params=dict(threadId="test",turnId="one",
                 item=dict(type="agentMessage",text='{"heard":true,"note":"test"}'))),
            dict(method="turn/completed",params=dict(threadId="test",turn=dict(id="one",status="completed")))])
        ear.audition(client,sources,"test","test")
        self.assertEqual([item["path"] for item in records[0]["input"] if item["type"]=="localAudio"],
                         [str(path) for path,_ in sources])
