// node render.mjs PROJECT proof|review|trial [KEY]. Per-shot renderer consumes trusted local HTML only.
import {launch} from "./browser.mjs";
import { spawn, spawnSync } from "node:child_process";
import { realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { basename, dirname, resolve, sep } from "node:path";
import { once } from "node:events";
const [dir, step, keyArg] = process.argv.slice(2);
const batch = step==="batch" && !!process.env.SIXULTRA_RENDER_BATCH;
if (!dir || (!batch && !["proof", "review", "trial"].includes(step)))
  throw Error("node render.mjs PROJECT proof|review|trial [KEY]");
process.chdir(dir);
const py = (...cmd) => {
  const r = spawnSync(
    process.env.PYTHON || "python3",
    [fileURLToPath(new URL("compose.py", import.meta.url)), ...cmd],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  if (r.status !== 0) throw Error("制作检查未通过");
  return r.stdout;
};
const { jobs, production, revision, width, height, fps } = JSON.parse(py("plan", step, keyArg || ""));
const aperture = createRequire(import.meta.url)("./window.cjs");
// Optional telemetry. Never infer progress from playback time or trial renders.
const total = jobs.reduce((sum, job) => sum + job.frames, 0);
const project = basename(process.cwd());
let lastReport = 0, done = 0;
function report(phase, fields = {}) {
  if (!production || batch || step === "trial") return;
  const file = ".production-" + revision + ".json";
  const tmp = file + "." + process.pid;
  try {
    writeFileSync(tmp, JSON.stringify({project, revision, pid:process.pid, phase, ...fields}), {flag:"wx"});
    renameSync(tmp, file);
    lastReport = Date.now();
  } catch { /* A missing meter must not block production. */ }
}
process.on("exit", code => { if (code) report("failed"); });
let browser;
try {
  for (const { html, key, frames, aperture: spec } of jobs) {
    const sid = basename(dirname(html));
    report("layers", {sid, done, total});
    if (!browser) browser = await launch();
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 1, serviceWorkers:"block",
    });
    if (page.routeWebSocket) await page.routeWebSocket("**/*", ws => ws.close());
    let problem;
    page.on("pageerror", (e) => (problem = e));
    page.on("requestfailed", (r) => (problem = Error(r.url())));
    // One offline origin per isolated shot so local frames stay readable by Canvas.
    const origin = "https://shot.invalid";
    const root = realpathSync(dirname(html));
    if (!root.startsWith(realpathSync("shots")+sep)) throw Error("镜头路径超出项目");
    await page.route("**/*", async route => {
      try {
        const url = new URL(route.request().url());
        if (url.origin !== origin || route.request().method() !== "GET") return route.abort();
        const path = realpathSync(resolve(root, "."+decodeURIComponent(url.pathname)));
        if (!path.startsWith(root+sep)) return route.abort();
        await route.fulfill({path});
      } catch {
        await route.abort();
      }
    });
    await page.addInitScript(() => {
      window.__overflow = new Set();
      const proto = CanvasRenderingContext2D.prototype;
      const paint = proto.fillText;
      proto.fillText = function (str, x, y, ...rest) {
        if (this.canvas.hasAttribute("data-output")) {
          const m = this.measureText(str),
            matrix = this.getTransform();
          for (const px of [
            x - m.actualBoundingBoxLeft,
            x + m.actualBoundingBoxRight,
          ])
            for (const py of [
              y - m.actualBoundingBoxAscent,
              y + m.actualBoundingBoxDescent,
            ]) {
              const v = matrix.transformPoint(new DOMPoint(px, py));
              if (
                v.x < -2 ||
                v.x > this.canvas.width + 2 ||
                v.y < -2 ||
                v.y > this.canvas.height + 2
              )
                window.__overflow.add(String(str).slice(0, 60));
            }
        }
        return paint.call(this, str, x, y, ...rest);
      };
    });
    await page.goto(origin + "/" + basename(html));
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((i) => i.decode()));
    });
    if (spec) await page.addScriptTag({content: "window.__applyAperture=" + aperture.toString()});
    const tmp = "cache/" + key + "." + process.pid + ".mov";
    const ff = spawn(
      "ffmpeg",
      [
        "-v",
        "error",
        "-y",
        "-f",
        "image2pipe",
        "-framerate",
        fps,
        "-vcodec",
        "png",
        "-i",
        "pipe:0",
        "-c:v",
        "qtrle",
        "-pix_fmt",
        "argb",
        tmp,
      ],
      { stdio: ["pipe", "ignore", "inherit"] },
    );
    const exit = once(ff, "close");
    ff.stdin.on("error", (e) => (problem = e));
    const frame = async (i) => {
      const url = await page.evaluate(
        async ([t, spec, frameNumber]) => {
          await window.seek(t);
          const el = document.querySelector("canvas[data-output]");
          if (!el && spec) throw Error("人物窗口需要 canvas[data-output]");
          if (!el) return null;
          if (el.width !== innerWidth || el.height !== innerHeight)
            throw Error("Canvas 与项目尺寸不一致");
          if (spec) {
            const layer = document.createElement("canvas");
            layer.width=el.width; layer.height=el.height;
            layer.getContext("2d").drawImage(el,0,0);
            window.__applyAperture(layer,spec,frameNumber);
            return layer.toDataURL("image/png");
          }
          return el.toDataURL("image/png");
        },
        [(i * Number(fps.split("/")[1] || 1)) / Number(fps.split("/")[0]), spec, i],
      );
      if (problem) throw problem;
      return url
        ? Buffer.from(url.split(",")[1], "base64")
        : page.screenshot({ omitBackground: true, animations: "disabled" });
    };
    try {
      const sample = await frame(Math.floor(frames / 2));
      await frame(0);
      if (!sample.equals(await frame(Math.floor(frames / 2))))
        throw Error(html + " 随机回拖不一致");
      for (let i = 0; i < frames; i++) {
        const bytes = await frame(i);
        if (problem || ff.stdin.destroyed) throw problem || Error("编码中断");
        if (!ff.stdin.write(bytes)) await once(ff.stdin, "drain");
        done++;
        if (Date.now() - lastReport >= 1000) report("layers", {sid, done, total});
      }
      const outside = await page.evaluate(() => [...window.__overflow]);
      if (outside.length)
        console.warn(html, "请检查文字越界或有意离场", outside);
      ff.stdin.end();
      if ((await exit)[0] !== 0) throw Error("编码失败");
      renameSync(tmp, "cache/" + key + ".mov");
    } finally {
      ff.stdin.destroy();
      ff.kill();
      rmSync(tmp, { force: true });
      await page.close();
    }
  }
} finally {
  await browser?.close();
}
if (step === "proof") report("proof");
if (!batch) console.log(py(step, String(revision), keyArg || ""));
if (step === "proof") report("proofed");
