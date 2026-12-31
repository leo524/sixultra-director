// Only user actions can queue a trial or save a reviewed edition.
const showMethod = (key, val) =>
  '<div class="method"><b>' + esc(key) + "</b><p>" + esc(val) + "</p></div>";
function productRhythm(study) {
  if (!study?.motionBySecond?.length) return "";
  const { motionBySecond, audioDb, demos } = study;
  const bars = (values, ratio, fill, y, label) => values.slice(0, motionBySecond.length)
    .map((v, i) => {
      const h = Math.max(0.6, Math.min(1, ratio(v)) * 30);
      return `<rect x="${i}" y="${y-h}" width=".9" height="${h}" fill="${fill}"><title>${esc(tm(i))} · ${esc(label(v))}</title></rect>`;
    }).join("");
  return '<details><summary style="color:var(--accent-text)">产品演示与声画节奏 · ' + demos.length + ' 处落点</summary>' +
    '<p class="muted">每格一秒，粉色为画面变化面积' + (audioDb.length ? '，灰色为混音强度' : '，无音轨') + '。</p>' +
    `<svg role="img" aria-label="全片声画变化" style="display:block;width:100%;height:${audioDb.length ? 88 : 44}px" viewBox="0 0 ${motionBySecond.length} ${audioDb.length ? 70 : 35}" preserveAspectRatio="none">` +
    bars(motionBySecond, v => v, "#d90054", 32, v => Math.round(v*100)+"%") +
    bars(audioDb, v => (v+50)/50, "#727781", 67, v => v+" dBFS") +
    '</svg><div class="row split muted"><small>00:00</small><small>' + tm(motionBySecond.length/2) +
    '</small><small>' + tm(motionBySecond.length) + '</small></div>' +
    demos.map(d => showMethod(d.land.toFixed(2) + " 秒",
      d.sid + " 镜 · 结果停留 " + (d.until-d.land).toFixed(2) + " 秒 · " + d.sound +
      (d.sound !== "音效" ? "" : d.nearestPeakMs == null ? " · 未检出独立音效" :
        " · 最近峰值 " + (d.nearestPeakMs > 0 ? "+" : "") + d.nearestPeakMs + " ms"))).join("") + "</details>";
}
function proposalDetails() {
  const suggestion = p.proposal;
  if (!suggestion) return "";
  const files = suggestion.assets.map((m, i) =>
    `<a href="${m.file.split("/").map(encodeURIComponent).join("/")}" target="_blank" rel="noopener">${m.sourceIndex ? "项目视频 " + m.sourceIndex + " · " : (i + 1) + ". "}${esc(m.relativePath || m.name)} ↗</a>`,
  ).join("");
  return (suggestion.text ? showMethod("提案建议", suggestion.text) : "") +
    (files ? '<div class="method"><b>提案素材</b><div class="stack">' + files + '</div></div>' : "");
}
function projectIntro() {
  return (
    '<section class="startPanel"><h1>' +
    esc(displayProjectTitle(p.title)) +
    '</h1><p class="muted">' +
    esc(p.strategy || p.category) + (p.packaging === "miniature" ? " · 微缩景观" : "") +
    "　·　" +
    p.width +
    " × " +
    p.height +
    "　·　" +
    tm(p.duration) +
    "　·　" +
    p.cues.length +
    " 条字幕" +
    (p.autoSrt ? "（自动识别，待校对）" : "") +
    '</p>' + (proofPending() ? taskNotice() : p.audioOnly ? '<h2>音频和字幕已就绪</h2>' :
      '<div class="sampleGrid">' + Array.from({length:6}, (_,i)=>img("input/sample-"+(i+1)+".jpg")).join("") +
      '</div><h2>' + (p.narration ? '视频、配音和字幕已就绪' : '视频和字幕已就绪') + '</h2>') +
    (p.narration || p.audioOnly ? '<audio controls preload="metadata" src="'+esc(p.video)+'"></audio>' : '') +
    (proofPending() ? "" : '<p class="tip">' + esc(notice()) + "</p>") + retryButton() + proposalDetails() +
    "</section>"
  );
}
function templateBlocked() {
  return Boolean(submitting || p.reviewSubmission || pending().length);
}
function downloadFilm(v,secondary=false) {
  // Link directly to the edition in the player. Downloading never posts an action.
  const film = v.file.split("/").map(encodeURIComponent).join("/");
  return `<a class="${secondary?"getCaptions extraDownload":"getFilm"}" ${secondary&&!templateBlocked()?"hidden":""} href="${esc(film)}?download=1" download="成片.mp4"
    title="下载正在播放的版本 ${esc(v.id)}（MP4）">${ic("download")}下载成片</a>`;
}
function reviewTools(v) {
  return (
    '<div class="row split reviewTools"><div class="reviewVersion"><span class="muted">审阅版　' +
    esc(v.id) + (v.burnSubtitles ? " · 含字幕" : "") +
    (v.generateBgm ? " · 含配乐" : "") + (rhythms[v.sfxDensity] ? " · " + rhythms[v.sfxDensity] + "音效" : "") +
    '</span><button type="button" class="auditLink" data-act="audit" aria-haspopup="dialog" title="查看本版的导演自审记录">' +
    '<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="3" y="2" width="14" height="16" rx="2"/><path d="M7 6h6M7 11l2 2 4-4"/></svg>' +
    '自审记录</button></div><div class="row">' +
    '<button class="textAction coverAction" data-act="cover" aria-haspopup="dialog">' + ic("cover") + '生成封面</button>' +
    '<button class="textAction" data-act="template" ' +
    (templateBlocked()
      ? 'disabled title="请先处理审片意见"'
      : "") +
    ">存为灵感模板</button>" +
    '<a class="getCaptions" href="input/captions.srt?download=1" download="字幕.srt">下载字幕</a>' +
    downloadFilm(v,true) + '</div></div>'
  );
}
async function postTool(endpoint, params) {
  const r = await fetch(endpoint, {
    method: "POST",
    body: JSON.stringify(params),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error);
  return data;
}
async function toolsAction(k) {
  const v = p.versions.find((x) => x.id === p.active);
  vid()?.pause();
  if (k === "audit") {
    const qa = v.qa || {},
      a = v.audit,
      names = a?.dimensions || [
        "前两秒吸引力",
        "手机可读性",
        "动效质量",
        "视觉丰富度",
        "设计还原度",
        "声音同步",
      ];
    const facts = a
      ? [
          a.shots + " 镜",
          a.sampled + " 个抽帧点",
          a.sounds + " 个动作音",
          v.output?.lufs != null ? v.output.lufs + "\u00a0LUFS" : "",
          v.output?.black?.length === 0 ? "未检出持续黑场" : "",
        ]
          .filter(Boolean)
          .join(" · ")
      : "历史版本，仅展示当时保存的复核结果。";
    const flags = a?.flags || [], warnings = a?.cameraWarnings || [];
    const dialog = $("dialog");
    dialog.setAttribute("aria-labelledby", "auditTitle");
    dialog.addEventListener("close", () => dialog.removeAttribute("aria-labelledby"), {once: true});
    return modal(
      '<section class="auditReport"><div class="auditHead"><h2 id="auditTitle">导演自审记录</h2>' +
        '<small>审阅版 ' + esc(v.id) + '</small></div>' +
        '<div class="auditBody" tabindex="0" autofocus role="region" aria-label="自审记录正文">' +
        '<p class="muted">制作时保存的检查结果和评分依据，无需确认。</p>' +
        '<p class="tip">' + esc(facts) + "</p>" +
        productRhythm(a?.product) +
        (qa.scores || [])
          .map((n, i) => '<div class="method auditScore"><b>' +
            esc(names[i] || "第 " + (i + 1) + " 项") + '</b><span>' + esc(n) +
            ' / 10</span><p>' + esc(qa.evidence?.[i]) + '</p></div>')
          .join("") +
        showMethod("复核记录", qa.notes || "暂无记录") +
        (flags.length || warnings.length
          ? "<details><summary>检查时的提醒 · " + (flags.length + warnings.length) + "</summary>" +
            flags
              .map((x) => showMethod(tm(x.at) + " · " + x.sid, x.message))
              .join("") +
            warnings.map((x) => showMethod("人物调度", x)).join("") +
            "</details>" +
            showMethod("处理结果", qa.resolution || "暂无记录")
          : "") +
        "</div></section>",
    );
  }
  if (k === "cover") return coverDialog(v);
  if (k === "template") return templateReview(v);
  if (k === "trial") return trialDialog();
}
let stopSample = () => {};
$("dialog").addEventListener("close", () => {
  stopSample();
  $("#modal").innerHTML = "";
});
function poseAt(keys, n) {
  let a = keys[0];
  for (const b of keys.slice(1)) {
    if (n < b[0]) {
      const u = (1 - Math.cos((Math.PI * (n - a[0])) / (b[0] - a[0]))) / 2;
      return a.slice(1).map((v, i) => v + (b[i + 1] - v) * u);
    }
    a = b;
  }
  return a.slice(1);
}
function trialDialog() {
  const first = idx,
    rev = p.revision,
    shots = p.scenes,
    source = p.video;
  modal(`<div class="trial"><h2>动态分镜预演</h2><div class="row">
 <select id="range" aria-label="试映范围"><option value="opening">开场 ${Math.min(12, p.duration).toFixed(1)} 秒</option>
 ${shots
   .slice(first, first + 6)
   .map(
     (s, i) =>
       `<option value="${first + i}" ${i ? "" : "selected"}>${i ? "连续 " + (i + 1) + " 镜" : "当前单镜"} · ${shots[first].id}${i ? " – " + s.id : ""}</option>`,
   )
   .join("")}</select>
 <button class="outline" id="blocking">${p.audioOnly?"听旁白看分镜":"看走位"}</button><button class="primary" id="sample">试制动效与声音</button></div>
 <div id="screening"></div><p class="tip" id="trialMsg">${p.audioOnly?"跟随旁白切换分镜。":"走位预览对照原片与分镜，按时间显示动作。"}试制会单独生成所选范围的动效和声音，停在分镜确认。</p></div>`);
  const box = $("#screening"),
    message = $("#trialMsg"),
    selector = $("#range");
  let serial = 0,
    poll,
    raf;
  function clean() {
    serial++;
    cancelAnimationFrame(raf);
    clearInterval(poll);
    box.querySelector("video")?.pause();
    box.innerHTML = "";
    if ($("#sample")) {
      $("#sample").disabled = false;
      $("#sample").textContent = "试制动效与声音";
    }
  }
  stopSample = clean;
  selector.onchange = () => {
    clean();
    message.textContent = "选择看走位，或试制这段的动效与声音。";
  };
  async function run(layout) {
    clean();
    const current = serial;
    const opts = {
      mode: selector.value === "opening" ? "opening" : "range",
      first,
      last: +selector.value,
      revision: rev,
      layout,
    };
    if (!layout) $("#sample").disabled = true;
    message.textContent = layout ? "正在读取原片…" : "正在检查预演版本…";
    WorkUI.meter(message,"准备预演");
    try {
      const r = await postTool("preview", opts);
      if (current !== serial) return;
      if (layout) {
        message.querySelector(".taskMeter")?.remove();
        box.innerHTML =
          '<div class="monitor"><div><canvas></canvas><small>原片走位 · 原声</small></div><div><img alt="分镜参考图"><small>分镜参考图</small></div></div><video hidden playsinline></video><div class="row"><button class="outline" id="toggle">播放</button><input aria-label="走位时间" type="range" step="0.01"><time></time></div>';
        const video = box.querySelector("video"),
          canvas = box.querySelector("canvas"),
          img = box.querySelector("img"),
          slider = box.querySelector("input"),
          toggle = $("#toggle"),
          clock = box.querySelector("time");
        if (p.audioOnly) {
          canvas.parentElement.hidden=true;
          img.parentElement.style.gridColumn="1 / -1";
        }
        const layer = document.createElement("canvas"),
          w = (canvas.width = layer.width = Math.min(760, p.width)),
          h =
            (canvas.height =
            layer.height =
              Math.round((w * p.height) / p.width)),
          ctx = canvas.getContext("2d"),
          g = layer.getContext("2d");
        let old = -1;
        slider.min = r.start;
        slider.max = r.end;
        slider.value = r.start;
        const render = () => {
          if (current !== serial || video.readyState < 2) return;
          const t = Math.min(
            r.end - 0.0001,
            Math.max(r.start, video.currentTime),
          );
          let i = r.first;
          while (i < r.last && shots[i].end <= t) i++;
          const s = shots[i],
            curve = r.curves[i - r.first],
            n = Math.max(
              0,
              Math.floor(t * r.fps) - Math.round(s.start * r.fps),
            );
          const [z, x, y] = poseAt(curve.keys, n),
            spec = curve.aperture;
          ctx.fillStyle = "#101217";
          ctx.fillRect(0, 0, w, h);
          if (!p.audioOnly) ctx.drawImage(
            video,
            ((1 - z) / 2 + x / 100) * w,
            ((1 - z) / 2 + y / 100) * h,
            w * z,
            h * z,
          );
          if (spec) {
            g.clearRect(0, 0, w, h);
            if (["inset", "stack"].includes(spec.mode)) {
              g.fillStyle = spec.paper;
              g.fillRect(0, 0, w, h);
            }
            aperture(layer, spec, n);
            ctx.drawImage(layer, 0, 0);
          }
          if (old !== i) {
            img.src = s.image;
            old = i;
          }
          slider.value = t;
          clock.textContent = tm(t) + " / " + tm(r.end);
          const beat = (s.beats || [])
            .filter((b) => b[0] <= t - s.start)
            .at(-1);
          message.textContent =
            "镜头 " + s.id + "　" + (beat?.[1] || s.description);
          if (video.currentTime >= r.end) video.pause();
        };
        function tick() {
          render();
          if (!video.paused) raf = requestAnimationFrame(tick);
        }
        video.onloadedmetadata = () => (video.currentTime = r.start);
        video.onseeked = video.onloadeddata = render;
        video.onplay = () => {
          toggle.textContent = "暂停";
          tick();
        };
        video.onpause = () => {
          cancelAnimationFrame(raf);
          toggle.textContent = "播放";
        };
        video.onerror = () =>
          (message.textContent = "此编码无法实时预览，可使用试制生成的 MP4。");
        slider.oninput = () => (video.currentTime = +slider.value);
        toggle.onclick = () => {
          if (!video.paused) return video.pause();
          if (video.currentTime >= r.end - 0.04) video.currentTime = r.start;
          video.play().catch((e) => (message.textContent = e.message));
        };
        video.src = source;
        return;
      }
      const show = (url) => {
        clearInterval(poll);
        box.innerHTML =
          '<video controls playsinline src="' + esc(url) + '"></video>';
        message.textContent = "试制片段 100% · 已就绪。项目仍在分镜确认阶段。";
        $("#sample").disabled = false;
      };
      if (r.url) return show(r.url);
      message.textContent = relayMessage(r.status, "试制完成后在这里播放。");
      if (canSend(r.status)) {
        $("#sample").disabled = false;
        $("#sample").textContent = "重试发送";
        return;
      }
      if (WorkUI.active(r.status)) {
        const range = opts.mode === "opening" ? shots.filter(s=>s.start < 12) : shots.slice(first,opts.last+1);
        WorkUI.show(box,"准备动效预演",proofPictures(range.map(s=>s.image)),
          "所选分镜 · 校样示意","等待试制片段",p.width/p.height,
          {progress:{percent:10,estimated:true,label:"预演任务已提交"}});
      }
      poll = setInterval(async () => {
        try {
          const res = await fetch("sample?key=" + r.key);
          if (current !== serial) return;
          if (!res.ok) {
            clean();
            box.replaceChildren();
            message.textContent = "分镜已更新，刷新后重新选择。";
            return;
          }
          const next = await res.json();
          if (current !== serial) return;
          if (next.url) return show(next.url);
          if (["failed","offline","unknown"].includes(next.status)) {
            clearInterval(poll);
            box.replaceChildren();
            message.textContent = relayMessage(next.status,"");
            $("#sample").disabled = next.status==="unknown";
            return;
          }
          WorkUI.update(box,next.progress);
        } catch {
          if (current === serial) message.textContent="暂时无法读取预演进度，正在重新连接。";
        }
      }, 3500);
    } catch (e) {
      if (current === serial) {
        message.textContent = e.message;
        $("#sample").disabled = false;
      }
    }
  }
  $("#blocking").onclick = () => run(true);
  $("#sample").onclick = () => run(false);
}

// The draft is read-only on the server. Only the final button can commit its selected IDs.
function parameterSummary(spec) {
  const pct = x => Math.round(x * 100) + "%";
  if (spec.window) {
    const w = spec.window;
    return ["左、上、宽、高 " + w.box.map(pct).join(" / "),
      w.enter && "进入 " + w.enter.map(pct).join("–"),
      w.leave && "退出 " + w.leave.map(pct).join("–"),
      w.soft && "羽化 " + w.soft.map(pct).join(" / "),
      w.radius != null && "圆角 " + pct(w.radius),
      w.scale && "缩放 " + pct(w.scale), w.paper].filter(Boolean).join(" · ");
  }
  if (spec.keys) return spec.keys.map(([at, scale]) => pct(at) + " 处 ×" + scale).join(" → ");
  if (spec.accents) return spec.accents.map(c => pct(c.at) + " 处增益 " + c.gain).join(" · ");
  if (spec.layer) return [spec.layer,...(spec.motifs || []),...spec.cues.map(c => pct(c.at) + " " + c.action)].join(" · ");
  return [...spec.fonts,...spec.tones,...spec.motifs,...spec.palette].join(" · ");
}
async function templateReview(version) {
  if (templateBlocked()) return toast("请先处理本轮审片意见。");
  const binding = {revision:p.revision, version:version.id};
  modal('<div class="projectDetails" id="preparingTemplate"><h2>存为灵感模板</h2><div class="tip">正在从本版分镜、构图和音效中提取组件…</div></div>');
  const loader = $("#preparingTemplate");
  WorkUI.show(loader.querySelector(".tip"),"提取公共组件",proofPictures(p.scenes.map(s=>s.image)),
    "本版分镜 · 校样示意","正在整理构图、动效与声音",p.width/p.height);
  let draft;
  try {
    draft = await postTool("template-draft", binding);
  } catch (e) {
    if (loader.isConnected) loader.querySelector(".tip").textContent = e.message;
    return;
  }
  if (!loader.isConnected) return;
  const items = draft.components;
  modal(`<section class="templateReview" aria-label="审核灵感模板">
    <div class="templateHead"><h2>存为灵感模板</h2><span class="muted">审阅版 ${esc(version.id)}</span></div>
    <div class="templateBody">
      <div class="templateFields">
        <label>模板名称<input class="formfield" id="templateName" required maxlength="48" value="${esc(draft.name)}"></label>
        <label>模板说明 <small>选填</small><input class="formfield" id="templateNote" maxlength="1600" placeholder="适合哪类视频，想保留什么特点"></label>
      </div>
      <div class="componentGrid">
        <div class="componentPicker">
          <div class="row split"><h3>公共组件</h3><button class="textAction" id="toggleAll">全不选</button></div>
          <div id="componentList">${items.map((c,i) => `
            <div class="componentRow">
              <input type="checkbox" checked aria-label="收录${esc(c.name)}" value="${esc(c.id)}">
              <button data-component="${i}"><span>${esc(c.name)}</span><time>${tm(c.example.start)}</time></button>
            </div>`).join("")}</div>
        </div>
        <div class="componentEditor">
          <div class="row split"><h3>原片对照</h3><span class="muted" id="clipRange"></span></div>
          <video playsinline controls preload="metadata" id="templateVideo" src="${esc(version.file)}"></video>
          <div class="row split"><span id="componentSlots"></span><button class="textAction" id="playExample">播放片段</button></div>
          <label>组件名称<input class="formfield" id="componentName" maxlength="32"></label>
          <label>复用说明<textarea class="formfield" id="componentRule" rows="2" maxlength="360"></textarea></label>
          <details id="componentParams"><summary>查看复用参数</summary><p></p></details>
        </div>
      </div>
      <p class="templateHelp">完整带声预览留在本机灵感库。新项目只引用勾选组件的规则和参数，不带入原片、原声或字幕。</p>
    </div>
    <div class="templateActions"><span role="status" id="templateResult"></span><button id="cancelTemplate">取消</button>
      <button id="storeTemplate" class="primary">确定存入灵感库</button></div>
  </section>`);
  const panel = $(".templateReview"), video = $("#templateVideo"),
    submit = $("#storeTemplate"), result = $("#templateResult"),
    rows = $$(".componentRow"), name = $("#componentName"), rule = $("#componentRule");
  let index = 0, saving = false;
  const selected = () => items.filter((_,i) => rows[i].querySelector("input").checked);
  function update() {
    const keep = selected(), bad = keep.find(c=>!c.name.trim() || !c.rule.trim());
    const duplicate = new Set(keep.map(c=>c.name.trim())).size !== keep.length;
    const error = !$("#templateName").value.trim() ? "请填写模板名称" :
      !keep.length ? "请至少保留一个组件" : bad ? "请补全第 " + (items.indexOf(bad)+1) + " 项" : duplicate ? "组件名称重复" : "";
    submit.disabled = saving || !!error;
    result.classList.toggle("error",!!error);
    result.textContent = error || `已选 ${keep.length} / ${items.length} 项`;
    $("#toggleAll").textContent = keep.length === items.length ? "全不选" : "全选";
  }
  function showComponent(i) {
    if(saving) return;
    index = i;
    const c=items[i], x=c.example;
    rows.forEach((row,j)=>row.querySelector("button").setAttribute("aria-pressed", i===j));
    name.value=c.name;
    rule.value=c.rule;
    $("#componentSlots").textContent = "可替换 · " + c.slots.join("、");
    $("#componentParams p").textContent = parameterSummary(c.spec);
    const stamp = t => tm(t)+"."+Math.floor(t*10)%10;
    $("#clipRange").textContent = stamp(x.start)+" – "+stamp(x.end);
    video.pause();
    video.currentTime = x.start + (x.end-x.start)*0.70;
  }
  $("dialog").addEventListener("close",()=>{video.pause();video.onerror=null;video.removeAttribute("src");video.load()},{once:true});
  video.onplay=()=>{const x=items[index].example;
    if(video.currentTime<x.start || video.currentTime>=x.end) video.currentTime=x.start;
  };
  video.ontimeupdate=()=>{
    if(!video.paused && video.currentTime>=items[index].example.end) video.pause();
  };
  video.onerror=()=>{if(panel.isConnected) result.textContent="无法预览本版视频，请检查文件";};
  $("#playExample").onclick=()=>{
    video.currentTime=items[index].example.start;
    video.play().catch(()=>{result.textContent="无法播放片段";});
  };
  rows.forEach((row,i)=>{
    row.querySelector("button").onclick=()=>showComponent(i);
    row.querySelector("input").onchange=update;
  });
  name.oninput=()=>{
    items[index].name=name.value;
    rows[index].querySelector("span").textContent=name.value.trim() || "未命名";
    update();
  };
  rule.oninput=()=>{items[index].rule=rule.value;update();};
  $("#templateName").oninput=update;
  $("#toggleAll").onclick=()=>{
    const enabled = selected().length !== items.length;
    rows.forEach(row=>row.querySelector("input").checked=enabled);
    update();
  };
  $("#cancelTemplate").onclick=()=>$("dialog").close();
  showComponent(0);
  update();
  submit.onclick = async () => {
    if(saving || submit.disabled) return;
    const body={...binding,draftId:draft.draftId,confirm:true,name:$("#templateName").value.trim(),
      note:$("#templateNote").value.trim(),components:selected().map(({id,name,rule})=>({id,name,rule}))};
    video.pause();
    saving=true;
    panel.querySelectorAll("button,input,textarea").forEach(el=>el.disabled=true);
    result.textContent="正在保存模板和本机预览…";
    WorkUI.meter(result,"保存模板");
    try {
      const r=await postTool("template",body);
      const title=r.duplicate ? "该版本已收录" : "模板已保存";
      if(!panel.isConnected) return toast(title+" · "+r.item.name);
      modal(`<div class="projectDetails"><h2>${title}</h2><p class="tip">${esc(r.item.name)} · ${r.item.recipe.components ? r.item.recipe.components.length+" 个公共组件" : "历史模板"}</p><a class="textAction" href="/library?id=${esc(r.item.id)}" target="_blank" rel="noopener">查看灵感模板 ↗</a></div>`);
    } catch(e) {
      if(!panel.isConnected) return toast(e.message);
      saving=false;
      panel.querySelectorAll("button,input,textarea").forEach(el=>el.disabled=false);
      update();
      result.textContent=e.message;
      result.classList.add("error");
    }
  };
}

// Cover requests live outside project revisions. Poll only this dialog, never the review editor.
const coverGroups = {materials:"植入素材", references:"参考图片"};
const coverImages = ".jpg,.jpeg,.png,.webp,.gif,.heic,.heif";
const coverCite = Resources.install("#coverIdea", area => area.form.coverResources());
function coverPicker(group) {
  const label = coverGroups[group];
  return `<section class="coverPicker" data-group="${group}" aria-label="${label}" tabindex="0">
    <div class="coverPickerHead"><b>${label}</b><small></small>
      <button type="button" data-pick="images" aria-label="添加${label}" title="可多选，也可拖入或粘贴图片">＋ 添加图片</button>
      <button type="button" data-pick="directory" aria-label="添加${label}文件夹">文件夹</button>
    </div>
    <p>${group==="materials" ? "放进封面的图片，如人物、产品或截图" : "仅参考风格、构图或字体，不直接入画"}</p>
    <input type="file" hidden multiple accept="${coverImages}" data-kind="images">
    <input type="file" hidden multiple webkitdirectory data-kind="directory">
    <div class="coverThumbs"></div><div class="coverHint" role="status"></div>
  </section>`;
}

// Both new uploads and saved snapshots use a stable id. File paths are resolved by the server.
function coverBindings(b) {
  const keys = Object.fromEntries(Object.keys(coverGroups).flatMap(g =>
    (b[g] || []).map(a=>[a.file,a.id])));
  return Object.fromEntries(Object.entries(b.mentions || {}).map(([label,value]) =>
    [label, Array.isArray(value) ? value.map(k=>keys[k]) : keys[value]]));
}

function coverDialog(version) {
  const ratios = ["3:4", "9:16", "4:3"];
  const focuses = {person:"人物占比大", balanced:"人物与素材平衡", materials:"素材占比大"};
  const scenes = p.scenes.filter(s => ["原创动画", "素材包装"].includes(s.kind) && s.image);
  const samples = scenes.length ? scenes.map(s => s.image) : p.scenes.map(s => s.image).filter(Boolean);
  const examples = samples.length ? [0.22, 0.72].map(f => samples[Math.floor(samples.length * f)]) :
    ["input/sample-2.jpg", "input/sample-5.jpg"];
  const backdrop=p.audioOnly ? esc(examples[0]) : "input/sample-3.jpg";
  modal(`<section class="coverPanel" aria-labelledby="coverHeading">
    <h2 id="coverHeading">生成封面</h2>
    <div class="coverLayout">
      <form id="coverForm">
        <fieldset><legend>封面比例</legend>
          <div class="ratioPick">${ratios.map((r,i) => `<label>
            <input type="radio" name="ratio" value="${r}" ${i ? "" : "checked"}>
            <span><i style="aspect-ratio:${r.replace(":", "/")}"></i>${r}</span></label>`).join("")}</div>
        </fieldset>
        <fieldset><legend>封面构图</legend>
          <div class="ratioPick focusPick">
            <label><input type="radio" name="focus" value="person" checked>
              <span><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="8" r="5"/><path d="M3 22a9 8 0 0 1 18 0Z"/></svg>人物占比大</span></label>
            <label><input type="radio" name="focus" value="balanced" aria-label="人物与素材平衡">
              <span><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><circle cx="6" cy="8" r="3.8"/><path d="M0 20a6 6 0 0 1 12 0Z M14 4h10v7H14zm0 9h10v7H14z"/></svg>人物与素材平衡</span></label>
            <label><input type="radio" name="focus" value="materials">
              <span><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M2 3h12v18H2zm14 0h6v8h-6zm0 10h6v8h-6z"/></svg>素材占比大</span></label>
          </div>
        </fieldset>
        <label>主标题<textarea class="formfield" name="title" required maxlength="120" rows="2" placeholder="输入主标题，可换行"></textarea></label>
        <label>副标题 <small>选填</small><input class="formfield" name="subtitle" maxlength="120" placeholder="补充一句关键信息"></label>
        <label>标签 <small>选填，用顿号分隔</small><input class="formfield" name="tags" maxlength="240" placeholder="人工智能、效率、实测"></label>
        <div class="coverIdeaTitle"><label for="coverIdea">创意想法 <small>选填</small></label>
          <button type="button" id="coverCite">@ 引用图片</button></div>
        <textarea id="coverIdea" class="formfield" name="idea" rows="3" maxlength="6000"
          placeholder="例如，人物抠图放右边，左边放产品，参考图只借鉴标题排版。输入 @ 选择图片。"></textarea>
      </form>
      <div class="coverSide">
        <div class="coverWell"><div class="coverProof proofMini"></div><div class="coverArt">
          <img class="coverPhoto" alt="视频取景示意" src="${backdrop}">
          <div class="coverExamples" aria-hidden="true"></div>
          <div class="coverInk"><div></div><b></b><span></span></div>
        </div></div>
        <div id="coverCaption"></div>
        ${Object.keys(coverGroups).map(coverPicker).join("")}
      </div>
    </div>
    <div class="coverFoot"><p role="status" id="coverStatus"></p>
      <button type="submit" form="coverForm" class="primary" id="makeCover"></button>
    </div>
    <div id="pastCovers"></div>
  </section>`);
  const panel = $(".coverPanel"), form = $("#coverForm"), controls = form.elements,
    art = $(".coverArt"), picture = $(".coverPhoto"), caption = $("#coverCaption"),
    status = $("#coverStatus"), make = $("#makeCover"), past = $("#pastCovers");
  if (p.audioOnly) controls.namedItem("focus").value="materials";
  let history = [], selectedId, initialized = false, touched = false, posting = false, timer, sequence = 0;
  const groups = Object.keys(coverGroups), uploads = new Set();
  let reserved = 0;
  let images = {materials:[],references:[]}, refs = {}, closed = false;
  form.coverResources = () => ({refs, items:groups.flatMap(g =>
    images[g].map(a=>({...a,source:coverGroups[g]})))});
  $("#coverCite").onclick = () => coverCite(controls.idea);
  const preview = a => a.thumb || "/staged-reference/"+a.token+"/thumb";
  function drawGroup(g) {
    const section = panel.querySelector('[data-group="'+g+'"]');
    section.querySelector("small").textContent = images[g].length || "";
    section.querySelector(".coverThumbs").innerHTML = images[g].map((a,i)=>{
      const name = esc(Resources.path(a));
      return `<div><a href="${esc(a.file || "/staged-reference/"+a.token)}" target="_blank" rel="noopener" title="${name}">
        <img src="${esc(preview(a))}" alt="${name}"></a>
        <button type="button" data-remove="${i}" aria-label="移除${name}">×</button></div>`;
    }).join("");
  }
  function forget(a) { if (!a.file) Resources.forget(a.token); }
  for (const g of groups) {
    const box = panel.querySelector('[data-group="'+g+'"]'), hint = box.querySelector(".coverHint");
    async function add(files,entries) {
      if (posting || uploads.has(g) || closed) return;
      touched = true;
      uploads.add(g);
      hint.textContent = "正在读取图片…";
      WorkUI.meter(hint,"读取图片");
      paintCover();
      let remaining = 0;
      try {
        const {chosen,skipped} = await Resources.collect(files,entries,images[g],coverImages);
        if (closed) return;
        if (images.materials.length + images.references.length + reserved + chosen.length > 200)
          throw Error("植入素材和参考图片合计最多 200 张。");
        remaining = chosen.length;
        reserved += remaining;
        let done = 0;
        for (const {file,relative} of chosen) {
          hint.textContent = "正在上传 "+(++done)+" / "+chosen.length;
          WorkUI.meter(hint,"上传图片",done-1,chosen.length);
          const item = await Resources.stage(file,relative,{cover:true});
          if (closed) return forget(item);
          images[g].push(item);
          remaining--;
          reserved--;
          selectedId = null;
          drawGroup(g);
        }
        hint.textContent = skipped ? "已跳过 "+skipped+" 个重复或不支持的文件" : "";
      } catch(e) { hint.textContent = e.message; }
      finally { reserved -= remaining; uploads.delete(g); if (!closed) paintCover(); }
    }
    box.onchange = e => {
      if (e.target.files?.length) add(Array.from(e.target.files));
      e.target.value = "";
    };
    box.onclick = e => {
      const {pick,remove} = e.target.dataset;
      if (posting || uploads.has(g)) return;
      if (pick) box.querySelector('[data-kind="'+pick+'"]').click();
      if (remove !== undefined) {
        const [a] = images[g].splice(Number(remove),1);
        Resources.remove(refs,[a],[controls.idea]);
        forget(a);
        hint.textContent = "";
        touched = true;
        selectedId = null;
        drawGroup(g);
        paintCover();
      }
    };
    for (const type of ["dragover","dragleave","drop","paste"]) box.addEventListener(type, e=>{
      if (type==="dragleave") {
        if (!box.contains(e.relatedTarget)) box.classList.remove("dragging");
        return;
      }
      const data = e.dataTransfer || e.clipboardData;
      if (!data.types.includes("Files")) return;
      e.preventDefault();
      box.classList.toggle("dragging",type==="dragover");
      if (type!=="dragover") add(Array.from(data.files),Resources.entriesOf(data));
    });
  }
  const brief = () => ({
    ratio: controls.ratio.value, focus: controls.namedItem("focus").value,
    title: controls.namedItem("title").value.trim(),
    subtitle: controls.subtitle.value.trim(),
    idea: controls.idea.value.trim(),
    mentions: Resources.used(refs,controls.idea.value),
    materials: images.materials.map(a=>a.token),
    references: images.references.map(a=>a.token),
    tags: [...new Set(controls.tags.value.split(/[、，,]/).map(v=>v.trim()).filter(Boolean))],
  });
  const match = b => history.find(({brief:x}) => (x.focus || "person")===b.focus && x.ratio===b.ratio && x.title===b.title &&
    x.subtitle===b.subtitle && JSON.stringify(x.tags)===JSON.stringify(b.tags) &&
    (x.idea || "")===b.idea && groups.every(g=>JSON.stringify((x[g]||[]).map(a=>a.id))===JSON.stringify(b[g])) &&
    JSON.stringify(coverBindings(x))===JSON.stringify(b.mentions));
  const failed = h => h?.stage==="queued" && canSend(h.status);
  const running = h => h && !failed(h) && !["ready","failed"].includes(h.stage);
  function restore(b) {
    controls.ratio.value = b.ratio;
    controls.namedItem("focus").value = b.focus || "person";
    controls.namedItem("title").value = b.title;
    controls.subtitle.value = b.subtitle;
    controls.tags.value = b.tags.join("、");
    controls.idea.value = b.idea || "";
    refs = coverBindings(b);
    for (const g of groups) {
      images[g].forEach(forget);
      images[g] = (b[g] || []).map(a=>({...a,token:a.id}));
      drawGroup(g);
      panel.querySelector('[data-group="'+g+'"] .coverHint').textContent = "";
    }
  }
  function paintCover() {
    const b = brief(), latest = match(b), job = history.find(h=>h.id===selectedId) ||
      (latest?.brief.focus || running(latest) || failed(latest) ? latest : null),
      ready = job?.stage==="ready", material = b.focus==="materials", balanced = b.focus==="balanced";
    art.dataset.ratio = b.ratio;
    art.dataset.focus = b.focus;
    const strip = $(".coverExamples");
    // If the brief explicitly names a portrait, don't also show it as an example.
    const portrait = balanced && images.materials.find(a => Object.entries(b.mentions).some(([label,id]) =>
      id===a.token && /(?:人物|本人|人像|博主|肖像|头像)\s*$/.test(b.idea.split(label)[0])));
    const assets = images.materials.filter(a => a!==portrait);
    const candidates = assets.length ? assets.slice(0,2).map(preview) : examples;
    if ((material || balanced) && !ready && strip.dataset.photos!==JSON.stringify(candidates)) {
      strip.dataset.photos = JSON.stringify(candidates);
      strip.innerHTML = candidates.map(path => '<img alt="" src="'+esc(path)+'">').join("");
    }
    art.classList.toggle("finished", ready);
    const src = ready ? job.url : balanced ? (portrait ? preview(portrait) : backdrop) : images.materials.length ? candidates[0] : job?.still || backdrop;
    if (picture.getAttribute("src") !== src) picture.src = src;
    picture.alt = ready ? b.title : "视频取景示意";
    $(".coverInk b").textContent = b.title || "主标题";
    $(".coverInk span").textContent = b.subtitle;
    $(".coverInk div").textContent = b.tags.map(t => "#" + t).join("  ");
    $(".coverInk b").style.fontSize = (b.title.length>28 ? 6 : b.title.length>13 ? 8 : 10)+"cqw";
    caption.innerHTML = ready ?
      `<a href="${job.url}?download=1" download>${ic("download")} 下载封面 · ${job.size.join(" × ")}</a>` :
      images.materials.length ? "植入素材 · 排版示意" : job?.still ? "已选视频帧 · 排版示意" : material ? "构图示意 · 用分镜图预览素材位置" : "构图示意 · 生成时自动挑选视频帧";
    const progress = {sampling:"正在提取候选画面…", choosing:balanced ? "正在匹配人物和素材画面…" : material ? "正在挑选案例和演示画面…" : "正在对比人像清晰度、表情和构图…",
      designing:"已选中 "+tm(job?.selection?.at || 0)+" 处的画面，正在设计封面…",
      ready:job?.brief.focus ? "封面生成 100% · 可下载原图。" : "旧版封面未记录构图。重新生成时会使用上方选择。", failed:job?.error,
      queued:relayMessage(job?.status, "等待智能选帧。")};
    status.textContent = posting ? "正在提交给助手…" : !initialized ? "正在读取封面记录…" :
      p.reviewSubmission ? "成片正在修订，新版就绪后可生成封面。" :
      progress[job?.stage] || (balanced ? "人物和素材同样醒目，保留自然场景，避免小窗和遮脸。" : material ? "突出片中的案例和演示细节，人物缩小辅助。" : "突出人物表情和手势，保留原片中的真实形象。");
    const proof = panel.querySelector(".coverProof");
    const working = running(job) && (job.stage !== "queued" || WorkUI.active(job.status));
    if (working) {
      const sources = job.still ? [job.still] : images.materials.length ?
        images.materials.slice(0,6).map(preview) : p.audioOnly ? samples : [backdrop,...examples];
      WorkUI.show(proof,"生成封面",sources.map(src=>({src})),
        job.still ? "已选帧 · 校样示意" : "素材校样示意",
        ({queued:"等待选帧",sampling:"提取候选画面",choosing:"对比构图",designing:"设计封面"})[job.stage],
        b.ratio==="4:3" ? 4/3 : b.ratio==="9:16" ? 9/16 : 3/4,
        {mode:"cover",title:b.title,subtitle:b.subtitle,progress:job.progress || {percent:0,estimated:true}});
    } else proof.replaceChildren();
    if (posting || !initialized) WorkUI.meter(status,"准备封面");
    make.textContent = failed(latest) ? "重新提交给助手" : running(latest) ? "等待生成" :
      ready ? "再生成一张" : latest?.stage==="failed" ? "重试生成" : "提交助手生成";
    make.disabled = !initialized || posting || !!uploads.size || !!p.reviewSubmission || !b.title || running(latest);
    form.inert = posting;
    for (const box of panel.querySelectorAll(".coverPicker"))
      for (const button of box.querySelectorAll("button")) button.disabled = posting || uploads.has(box.dataset.group);
  }
  function display(items) {
    history = items;
    if (!initialized && !touched && items.length) {
      selectedId = items[0].id;
      restore(items[0].brief);
    }
    initialized = true;
    paintCover();
    past.innerHTML = items.length ? '<h3>本版封面</h3>'+items.map((item,i)=>
      `<div><button type="button" data-brief="${i}" title="${esc(item.brief.idea || item.brief.title)}"><span>${item.brief.ratio} · ${focuses[item.brief.focus] || "旧版"}</span>
        <b>${esc(item.brief.title)}</b></button>${item.url ?
          `<a href="${item.url}" target="_blank" rel="noopener">查看</a><a href="${item.url}?download=1" download>下载</a>` :
          `<small>${item.stage==="queued" && item.status==="unknown" ? "待核实" : item.status==="local" ? "等待领取" : running(item) ? "处理中" : "待重试"}</small>`}</div>`).join("") : "";
    clearTimeout(timer);
    if (items.some(running)) timer = setTimeout(refresh, 2500);
  }
  async function refresh() {
    if (closed || !panel.isConnected || posting) return;
    const seq = ++sequence;
    try {
      const items = await WorkUI.readStatus("cover-status?version="+encodeURIComponent(version.id));
      if (!closed && panel.isConnected && seq===sequence) display(items);
    } catch(e) {
      if (!closed && panel.isConnected && seq===sequence) {
        panel.querySelector(".coverProof").replaceChildren();
        status.textContent = "暂时无法同步封面，5 秒后重试。";
        make.disabled = true;
        timer = setTimeout(refresh,5000);
      }
    }
  }
  past.onclick = e => {
    const btn=e.target.closest("button[data-brief]");
    if (!btn || posting || uploads.size) return;
    touched=true;
    const item = history[Number(btn.dataset.brief)];
    selectedId = item.id;
    restore(item.brief);
    paintCover();
  };
  form.oninput = () => { touched = true; selectedId = null; paintCover(); };
  form.onsubmit = async e => {
    e.preventDefault();
    e.stopPropagation();
    if (make.disabled || posting) return;
    const b = brief(), last = match(b);
    const body = {...b, tags:b.tags.join("、"), version:version.id, confirm:true};
    if (last) {
      body.previous=last.id;
      if (failed(last)) body.retryAttempt=last.attempt;
      else body.regenerate=true;
    }
    selectedId=null;
    posting=true;
    sequence++;
    clearTimeout(timer);
    paintCover();
    try {
      const item = await postTool("cover",body);
      posting=false;
      if (panel.isConnected && !closed) {
        restore(item.brief);
        selectedId=item.id;
        display([item,...history.filter(h=>h.id!==item.id)]);
      }
      else toast(relayMessage(item.status, "可在「生成封面」查看进度。"));
    } catch(err) {
      posting=false;
      if (closed || !panel.isConnected) return;
      paintCover();
      status.textContent=err.message;
      timer=setTimeout(refresh,4000);
    }
  };
  $("dialog").addEventListener("close",()=>{
    closed=true;
    clearTimeout(timer);
    if (!posting) groups.forEach(g=>images[g].forEach(forget));
  },{once:true});
  paintCover();
  refresh();
}
