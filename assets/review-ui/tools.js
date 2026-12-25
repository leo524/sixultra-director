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
    `<a href="${m.file.split("/").map(encodeURIComponent).join("/")}" target="_blank" rel="noopener">${i + 1}. ${esc(m.relativePath || m.name)} ↗</a>`,
  ).join("");
  return (suggestion.text ? showMethod("提案建议", suggestion.text) : "") +
    (files ? '<div class="method"><b>提案素材</b><div class="stack">' + files + '</div></div>' : "");
}
function projectIntro() {
  return (
    '<section class="startPanel"><h1>' +
    esc(p.title) +
    '</h1><p class="muted">' +
    esc(p.category) +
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
    '</p><div class="sampleGrid">' +
    Array.from({ length: 6 }, (_, i) =>
      img("input/sample-" + (i + 1) + ".jpg"),
    ).join("") +
    '</div><h2>视频和字幕已就绪</h2><p class="tip">' +
    esc(notice()) + "</p>" + retryButton() + proposalDetails() +
    "</section>"
  );
}
function templateBlocked() {
  return Boolean(submitting || p.reviewSubmission || pending().length);
}
function reviewTools(v) {
  // Link directly to the edition in the player. Downloading never posts an action.
  const film = v.file.split("/").map(encodeURIComponent).join("/");
  return (
    '<div class="row split reviewTools"><div class="reviewVersion"><span class="muted">审阅版　' +
    esc(v.id) + (v.burnSubtitles ? " · 含字幕" : "") +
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
    '<a class="getFilm" href="' + esc(film) + '?download=1" download="成片.mp4" title="下载正在播放的版本 ' +
    esc(v.id) + '（MP4）">' + ic("download") + '下载成片</a></div></div>'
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
 <button class="outline" id="blocking">看走位</button><button class="primary" id="sample">试制动效与声音</button></div>
 <div id="screening"></div><p class="tip" id="trialMsg">走位预览对照原片与分镜，按时间显示动作。试制会单独生成所选范围的动效和声音，停在分镜确认。</p></div>`);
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
    try {
      const r = await postTool("preview", opts);
      if (current !== serial) return;
      if (layout) {
        box.innerHTML =
          '<div class="monitor"><div><canvas></canvas><small>原片走位 · 原声</small></div><div><img alt="分镜参考图"><small>分镜参考图</small></div></div><video hidden playsinline></video><div class="row"><button class="outline" id="toggle">播放</button><input aria-label="走位时间" type="range" step="0.01"><time></time></div>';
        const video = box.querySelector("video"),
          canvas = box.querySelector("canvas"),
          img = box.querySelector("img"),
          slider = box.querySelector("input"),
          toggle = $("#toggle"),
          clock = box.querySelector("time");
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
          ctx.drawImage(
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
        message.textContent = "试制片段已就绪。项目仍在分镜确认阶段。";
        $("#sample").disabled = false;
      };
      if (r.url) return show(r.url);
      message.textContent = relayMessage(r.status, "试制完成后在这里播放。");
      if (canSend(r.status)) {
        $("#sample").disabled = false;
        $("#sample").textContent = "重试发送";
        return;
      }
      poll = setInterval(async () => {
        try {
          const res = await fetch("sample?key=" + r.key);
          if (current !== serial) return;
          if (!res.ok) {
            clean();
            message.textContent = "分镜已更新，刷新后重新选择。";
            return;
          }
          const next = await res.json();
          if (next.url && current === serial) show(next.url);
        } catch {}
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
  modal('<div class="projectDetails" id="preparingTemplate"><h2>存为灵感模板</h2><p class="tip">正在从本版分镜、构图和音效中提取组件…</p></div>');
  const loader = $("#preparingTemplate");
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
function coverDialog(version) {
  const ratios = ["3:4", "9:16", "4:3"];
  const focuses = {person:"人物占比大", materials:"素材占比大"};
  const scenes = p.scenes.filter(s => ["原创动画", "素材包装"].includes(s.kind) && s.image);
  const samples = scenes.length ? scenes.map(s => s.image) : p.scenes.map(s => s.image).filter(Boolean);
  const examples = samples.length ? [0.22, 0.72].map(f => samples[Math.floor(samples.length * f)]) :
    ["input/sample-2.jpg", "input/sample-5.jpg"];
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
            <label><input type="radio" name="focus" value="materials">
              <span><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M2 3h12v18H2zm14 0h6v8h-6zm0 10h6v8h-6z"/></svg>素材占比大</span></label>
          </div>
        </fieldset>
        <label>主标题<textarea class="formfield" name="title" required maxlength="120" rows="2" placeholder="输入主标题，可换行"></textarea></label>
        <label>副标题 <small>选填</small><input class="formfield" name="subtitle" maxlength="120" placeholder="补充一句关键信息"></label>
        <label>标签 <small>选填，用顿号分隔</small><input class="formfield" name="tags" maxlength="240" placeholder="人工智能、效率、实测"></label>
      </form>
      <div class="coverSide">
        <div class="coverWell"><div class="coverArt">
          <img class="coverPhoto" alt="视频取景示意" src="input/sample-3.jpg">
          <div class="coverExamples" aria-hidden="true"></div>
          <div class="coverInk"><div></div><b></b><span></span></div>
        </div></div>
        <div id="coverCaption"></div>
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
  let history = [], selectedId, initialized = false, touched = false, posting = false, timer, sequence = 0;
  const brief = () => ({
    ratio: controls.ratio.value, focus: controls.namedItem("focus").value,
    title: controls.namedItem("title").value.trim(),
    subtitle: controls.subtitle.value.trim(),
    tags: [...new Set(controls.tags.value.split(/[、，,]/).map(v=>v.trim()).filter(Boolean))],
  });
  const match = b => history.find(({brief:x}) => (x.focus || "person")===b.focus && x.ratio===b.ratio && x.title===b.title &&
    x.subtitle===b.subtitle && JSON.stringify(x.tags)===JSON.stringify(b.tags));
  const failed = h => h?.stage==="queued" && canSend(h.status);
  const running = h => h && !failed(h) && !["ready","failed"].includes(h.stage);
  function restore(b) {
    controls.ratio.value = b.ratio;
    controls.namedItem("focus").value = b.focus || "person";
    controls.namedItem("title").value = b.title;
    controls.subtitle.value = b.subtitle;
    controls.tags.value = b.tags.join("、");
  }
  function paintCover() {
    const b = brief(), latest = match(b), job = history.find(h=>h.id===selectedId) ||
      (latest?.brief.focus || running(latest) || failed(latest) ? latest : null),
      ready = job?.stage==="ready", material = b.focus==="materials";
    art.dataset.ratio = b.ratio;
    art.dataset.focus = b.focus;
    const strip = $(".coverExamples");
    if (material && !ready && !strip.childElementCount)
      strip.innerHTML = examples.map(path => img(path)).join("");
    art.classList.toggle("finished", ready);
    const src = ready ? job.url : job?.still || "input/sample-3.jpg";
    if (picture.getAttribute("src") !== src) picture.src = src;
    picture.alt = ready ? b.title : "视频取景示意";
    $(".coverInk b").textContent = b.title || "主标题";
    $(".coverInk span").textContent = b.subtitle;
    $(".coverInk div").textContent = b.tags.map(t => "#" + t).join("  ");
    $(".coverInk b").style.fontSize = (b.title.length>28 ? 6 : b.title.length>13 ? 8 : 10)+"cqw";
    caption.innerHTML = ready ?
      `<a href="${job.url}?download=1" download>${ic("download")} 下载封面 · ${job.size.join(" × ")}</a>` :
      job?.still ? "已选视频帧 · 排版示意" : material ? "构图示意 · 用分镜图预览素材位置" : "构图示意 · 生成时自动挑选视频帧";
    const progress = {sampling:"正在提取候选画面…", choosing:material ? "正在挑选案例和演示画面…" : "正在对比人像清晰度、表情和构图…",
      designing:"已选中 "+tm(job?.selection?.at || 0)+" 处的画面，正在设计封面…",
      ready:job?.brief.focus ? "封面已生成，可下载原图。" : "旧版封面未记录构图。重新生成时会使用上方选择。", failed:job?.error,
      queued:relayMessage(job?.status, "等待智能选帧。")};
    status.textContent = posting ? "正在发送到原对话…" : !initialized ? "正在读取封面记录…" :
      p.reviewSubmission ? "成片正在修订，新版就绪后可生成封面。" :
      progress[job?.stage] || (material ? "突出片中的案例和演示细节，人物缩小辅助。" : "突出人物表情和手势，保留原片中的真实形象。");
    make.textContent = failed(latest) ? "重新发送到对话" : running(latest) ? "等待生成" :
      ready ? "再生成一张" : latest?.stage==="failed" ? "重试生成" : "发送到对话生成";
    make.disabled = !initialized || posting || !!p.reviewSubmission || !b.title || running(latest);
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
      `<div><button type="button" data-brief="${i}"><span>${item.brief.ratio} · ${focuses[item.brief.focus] || "旧版"}</span>
        <b>${esc(item.brief.title)}</b></button>${item.url ?
          `<a href="${item.url}" target="_blank" rel="noopener">查看</a><a href="${item.url}?download=1" download>下载</a>` :
          `<small>${running(item) ? "处理中" : "待重试"}</small>`}</div>`).join("") : "";
    clearTimeout(timer);
    if (items.some(running)) timer = setTimeout(refresh, 2500);
  }
  async function refresh() {
    if (!panel.isConnected || posting) return;
    const seq = ++sequence;
    try {
      const response = await fetch("cover-status?version="+encodeURIComponent(version.id), {cache:"no-store"});
      if (!response.ok) throw Error("无法读取本版封面，请刷新后再试。");
      const items = await response.json();
      if (panel.isConnected && seq===sequence) display(items);
    } catch(e) {
      if (panel.isConnected && seq===sequence) {
        status.textContent = e.message;
        make.disabled = true;
        timer = setTimeout(refresh,5000);
      }
    }
  }
  past.onclick = e => {
    const btn=e.target.closest("button[data-brief]");
    if (!btn || posting) return;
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
      if (panel.isConnected) display([item,...history.filter(h=>h.id!==item.id)]);
      else toast(relayMessage(item.status, "可在「生成封面」查看进度。"));
    } catch(err) {
      posting=false;
      if (!panel.isConnected) return;
      paintCover();
      status.textContent=err.message;
      timer=setTimeout(refresh,4000);
    }
  };
  $("dialog").addEventListener("close",()=>clearTimeout(timer),{once:true});
  paintCover();
  refresh();
}
