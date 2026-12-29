// Read-only companion to the status poll. Nothing here schedules an edit.
const rate = 16000;
const rose = "#ff78a8",
  mint = "#68e8c3",
  amber = "#ffc67c",
  blue = "#83c9ff";
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (v) => ((v = clamp(v)), v * v * (3 - 2 * v));
const pad = (n) => String(n).padStart(2, "0");
const clock = (t) => {
  const n = Math.round(t * 100);
  return (
    pad(Math.floor(n / 6000)) +
    ":" +
    pad(Math.floor(n / 100) % 60) +
    "." +
    pad(n % 100)
  );
};
const phrase = (words) =>
  words
    .map((w) => w[2])
    .join("")
    .trim();
const boundary = (words, i) =>
  !i ||
  i >= words.length ||
  words[i][0] - words[i - 1][1] > 0.36 ||
  /[。？！!?]$/.test(words[i - 1][2]);

// Candidate pairs are only hints. Don't infer an edit from repeated words.
function candidates({ pairs, words, seconds }) {
  const groups = pairs.map(([i, j]) => {
    let a = i,
      b = j + 1;
    while (a > 0 && i - a < 12 && !boundary(words, a)) a--;
    if (!boundary(words, a)) a = i;
    while (b < words.length && b - j < 25 && !boundary(words, b)) b++;
    return [words[a][0], words[b - 1][1]];
  });
  if (!groups.length) {
    for (const [start] of words) {
      const s = Math.floor(start / 10) * 10;
      if (s < seconds && s !== groups.at(-1)?.[0])
        groups.push([s, Math.min(s + 10, seconds)]);
    }
    if (!groups.length) groups.push([0, Math.min(seconds, 10)]);
  }
  return groups.map(([s, e]) => ({
    s,
    e: Math.min(e, s + 36, seconds),
    title: pairs.length ? "疑似重录" : "原片文稿",
    note: pairs.length
      ? "相似语句仅供比对，尚未决定删减"
      : "语音识别原稿，尚未校对",
  }));
}

function cuts({ cuts, seconds }) {
  if (!cuts.length)
    return [
      {
        s: 0,
        e: Math.min(seconds, 12),
        title: "保留全段",
        note: "未移除原片区间",
      },
    ];
  let saved = 0;
  return cuts.map(([a, b, note], i) => {
    const s = Math.max(cuts[i - 1]?.[1] ?? 0, a - 2.1);
    const e = Math.min(cuts[i + 1]?.[0] ?? seconds, b + 3.5);
    const join = a - saved;
    saved += b - a;
    return {
      s,
      e: Math.max(e, b),
      a,
      b,
      join,
      note: note || "按已生成的时间轴移除",
      title: "精简 " + (b - a).toFixed(2) + " 秒",
      long: e - s > 46,
    };
  });
}

function lines(data, item) {
  const { s, e, a, b } = item,
    result = [];
  const add = (start, end, tag, color) => {
    if (end - start < 0.001) return;
    const inside = data.words.filter(
      ([x, y]) => (x + y) / 2 >= start && (x + y) / 2 < end,
    );
    result.push({
      start,
      end,
      tag,
      color,
      text: phrase(inside) || "无转写文字",
    });
  };
  if (a != null) {
    add(s, a, "保留", blue);
    add(a, b, "移除", rose);
    add(b, e, "保留", mint);
  } else {
    const parts = [];
    for (let i = 0; i < data.words.length; i++) {
      const w = data.words[i];
      if (w[0] < s || w[0] >= e) continue;
      if (!parts.length || boundary(data.words, i)) parts.push([]);
      parts.at(-1).push(w);
    }
    parts.slice(0, 3).forEach((part, i) => {
      const end = i === 2 && parts.length > 3 ? e : Math.min(e, part.at(-1)[1]);
      add(part[0][0], end, "原文", [blue, amber, mint][i]);
    });
    if (!result.length) add(s, e, "原文", blue);
  }
  return result;
}

// The only moving parts are the canvas layers. Decode a few stills in the
// browser and release the source. Never start a media player or an audio graph.
const W = 1080,
  H = 616,
  L = 95,
  R = 1060,
  period = 5.6;
const violet = "#c5a2ff",
  aqua = "#4ce6ee",
  lime = "#b6f271",
  orange = "#ff9864";
const ink = "#101116",
  paper = "#f4f5fa",
  muted = "#a9afbf",
  surface = "#202128";
const palette = [aqua, rose, amber, violet, mint, blue, lime, orange];
const mix = (a, b, p) => a + (b - a) * p;
const progress = (t, a, d) => smooth((t - a) / d);
const tile = (i) => [76 + 121 * (i % 3), 108 + 138 * Math.floor(i / 3)];
const rect = (c, x, y, w, h, color, r = 0) => {
  if (w <= 0 || h <= 0) return;
  c.fillStyle = color;
  if (r) {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fill();
  } else c.fillRect(x, y, w, h);
};
function label(
  c,
  s,
  x,
  y,
  size,
  color = paper,
  weight = 550,
  align = "left",
  max = W,
) {
  c.textBaseline = "middle";
  c.textAlign = align;
  c.fillStyle = color;
  c.font =
    weight +
    " " +
    size +
    'px "PingFang SC", "Microsoft YaHei",system-ui,sans-serif';
  if (c.measureText(s).width > max) {
    let end = Math.min(s.length, Math.ceil((max / size) * 2));
    while (end > 0 && c.measureText(s.slice(0, end) + "…").width > max) end--;
    s = s.slice(0, end) + "…";
  }
  c.fillText(s, x, y);
}
function clip(c, x, y, w, h, r = 0) {
  c.save();
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.clip();
}
function edge(c, x, y, w, h, color, r = 3) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.lineWidth = 2;
  c.strokeStyle = color;
  c.stroke();
}
function photo(c, still, x, y, w, h, contain = false) {
  if (!still) {
    rect(c, x, y, w, h, "#363943");
    return;
  }
  const { img } = still;
  const scale = contain
    ? Math.min(w / img.width, h / img.height)
    : Math.max(w / img.width, h / img.height);
  const sw = Math.min(img.width, w / scale),
    sh = Math.min(img.height, h / scale);
  c.drawImage(
    img,
    (img.width - sw) * 0.5,
    (img.height - sh) * 0.31,
    sw,
    sh,
    x + (w - sw * scale) / 2,
    y + (h - sh * scale) / 2,
    sw * scale,
    sh * scale,
  );
}
function upper(c, v, t, lights) {
  const { item, stills, rows, busy } = v,
    cut = item.a != null;
  rect(c, 0, 0, 394, 328, surface);
  label(c, "原片切片", 22, 27, 19, paper, 650);
  label(c, clock(v.duration), 371, 27, 16, muted, 500, "right");
  for (let i = 0; i < 6; i++) {
    const [x, y] = tile(i),
      thumb = stills[i],
      accent = lights[i];
    clip(c, x - 55, y - 57, 110, 108, 6);
    photo(c, thumb, x - 55, y - 57, 110, 108);
    if (!thumb) label(c, pad(i + 1), x, y - 5, 20, muted, 600, "center");
    c.restore();
    label(
      c,
      thumb ? clock(thumb.time) : v.unavailable ? "原片" : "取帧中",
      x,
      y + 64,
      14,
      accent || muted,
      550,
      "center",
    );
    if (accent) edge(c, x - 55, y - 57, 110, 108, accent, 6);
  }
  rect(c, 397, 0, 273, 328, "#0f1015");
  const hero = v.busy
    ? v.nearest[Math.min(11, Math.floor(v.percent * .12))]
    : v.nearest[5];
  if (hero) photo(c, hero, 397, 0, 273, 328, true);
  else
    label(
      c,
      v.unavailable ? "原片文稿" : "读取原片",
      534,
      164,
      18,
      muted,
      550,
      "center",
    );
  if (hero) {
    rect(c, 411, 284, 132, 29, "#080910c7", 6);
    label(c, "静帧  " + clock(hero.time), 477, 299, 15, paper, 550, "center");
  }
  rect(c, 673, 0, 407, 328, surface);
  const queued = v.stage === "chat";
  label(c, queued ? "原片已就绪" : item.title, 694, 32, 23, paper, 700, "left", 228);
  label(
    c,
    v.stage === "ready" ? "剪点回放" : queued ? "等待接手" : busy ? "识别进度" : cut ? "预览剪点" : "文稿抽样",
    1055,
    32,
    16,
    cut ? mint : blue,
    550,
    "right",
  );
  const note = cut ? item.note.split(" / ")[0].split(/[，。]/)[0] : item.note;
  if (queued) {
    label(c, "本次素材时长", 694, 85, 17, muted);
    label(c, clock(v.duration), 694, 150, 44, paper, 650);
    label(c, "原片取帧预览 · 尚未开始识别", 694, 250, 18, muted);
    return;
  }
  label(c, note, 694, 70, 16, muted, 500, "left", 360);
  if (busy) {
    label(c, clock(v.duration * v.percent / 100).split(".")[0], 694, 147, 49, paper, 650);
    rect(c, 694, 203, 351, 6, "#454651", 3);
    rect(c, 694, 203, (351 * v.percent) / 100, 6, rose, 3);
    label(c, "已识别时长 · 共 " + clock(v.duration).split(".")[0], 694, 258, 18, muted);
  }
  rows.forEach((r, i) => {
    const y = 96 + i * 75,
      deleted = r.tag === "移除";
    rect(c, 694, y, 362, 66, "#2c2e37", 6);
    rect(c, 694, y + 4, 3, 58, r.color, 2);
    label(c, r.tag, 709, y + 17, 15, r.color, 650);
    label(c, clock(r.start), 1040, y + 17, 14, muted, 520, "right");
    c.font = '550 15px "PingFang SC",system-ui,sans-serif';
    const words = r.text.replace(/,/, "，");
    let split = words.length;
    if (c.measureText(words).width > 327) {
      split = Math.min(words.length, 26);
      while (split > 1 && c.measureText(words.slice(0, split)).width > 327)
        split--;
      const stop = Math.max(
        words.lastIndexOf("。", split - 1),
        words.lastIndexOf("，", split - 1),
      );
      if (stop >= 10) split = stop + 1;
    }
    const parts =
      split === words.length
        ? [words]
        : [words.slice(0, split), words.slice(split)];
    parts.forEach((str, k) => {
      const yy = y + (parts.length === 1 ? 44 : 35 + k * 19);
      label(c, str, 709, yy, 15, paper, 550, "left", 327);
      if (deleted)
        rect(
          c,
          709,
          yy,
          Math.min(327, c.measureText(str).width) *
            progress(t, 2.22 + k * 0.12, 0.42),
          2,
          rose,
        );
    });
  });
}
function geometry(v, t) {
  const { s, e, a, b } = v.item;
  const fold = a == null ? 0 : progress(t, 3.54, 0.78);
  const x = (stamp) =>
    L +
    (R - L) *
      clamp(
        (stamp - s - (fold ? fold * clamp(stamp - a, 0, b - a) : 0)) /
          Math.max(0.001, e - s - (fold ? fold * (b - a) : 0)),
      );
  return { fold, x };
}
function rail(c, v, t, geo) {
  const { s, e, a, b, join } = v.item,
    { fold, x } = geo;
  const confirmed = fold === 1;
  const from = confirmed ? join - (a - s) : s,
    to = confirmed ? join + e - b : e;
  rect(c, 0, 331, W, H - 331, "#17181e");
  label(
    c,
    confirmed ? "剪后" : "原片",
    21,
    353,
    16,
    confirmed ? mint : muted,
    620,
  );
  for (let i = 0; i <= 32; i++) {
    const px = mix(L, R, i / 32);
    if (i % 4 === 0)
      label(
        c,
        clock(mix(from, to, i / 32)),
        px,
        349,
        13,
        muted,
        520,
        i === 0 ? "left" : i === 32 ? "right" : "center",
      );
    rect(c, px, i % 4 ? 367 : 361, 1, i % 4 ? 5 : 11, "#5f626e");
  }
  for (const [y, h, name] of [
    [377, 37, v.busy ? "时码" : "文稿"],
    [420, 35, v.busy ? "定位" : "标记"],
    [461, 76, "画面"],
    [543, 59, v.stage === "chat" ? "待机" : v.busy ? "识别" : "人声"],
  ]) {
    rect(c, L, y, R - L, h, "#252730", 4);
    label(c, name, 21, y + h / 2, 16, muted, 550);
  }
  // Segments are samples of the actual source window, never imported B-roll.
  for (let j = 0; j < 12; j++) {
    const stamp = mix(s, e, (j + 0.5) / 12);
    const px = x(mix(s, e, j / 12)),
      w = x(mix(s, e, (j + 1) / 12)) - px;
    if (w < 1) continue;
    const p = progress(t, 0.12 + ((j * 7) % 12) * 0.085, 0.29);
    const removed = stamp >= a && stamp < b;
    const lift = removed ? progress(t, 2.71 + (j % 4) * 0.1, 0.42) : 0;
    const fill = Math.max(0.1, (0.38 + 0.62 * p) * (1 - lift));
    c.save();
    c.globalAlpha = fill;
    clip(c, px, 461, w - 1, 76, 2);
    const thumb = v.nearest[j];
    if (thumb) {
      const n = Math.max(1, Math.round(w / 78));
      for (let k = 0; k < n; k++)
        photo(c, thumb, px + (k * w) / n, 466, w / n, 66);
    } else rect(c, px, 466, w, 66, "#374550");
    rect(c, px, 461, w, 5, "#3ead99");
    rect(c, px, 532, w, 5, "#3ead99");
    c.restore();
    c.restore();
  }
  if (v.busy) {
    for (let j = 0; j < 12; j++) {
      const u = mix(L, R, j / 12);
      rect(c, u, 377, 77, 37, "#51426a", 4);
      label(
        c,
        clock((v.duration * j) / 12),
        u + 38,
        396,
        13,
        paper,
        520,
        "center",
      );
      rect(c, u, 420, 77, 35, j % 2 ? "#32465a" : "#345453", 4);
      rect(c, u, 543, 77 * clamp(v.percent * 0.12 - j), 59, "#337792", 3);
    }
  } else {
    const blocks = confirmed && v.cleaned.length ? v.cleaned : v.tokens;
    for (let k = 0; k < blocks.length; k++) {
      const [start, end, word] = blocks[k],
        u =
          confirmed && blocks === v.cleaned
            ? mix(L, R, (start - from) / (to - from))
            : x(start),
        w =
          (confirmed && blocks === v.cleaned
            ? mix(L, R, (end - from) / (to - from))
            : x(end)) - u;
      if (w < 2) continue;
      const q = progress(t, 0.2 + ((k * 5) % 9) * 0.125, 0.27);
      rect(
        c,
        u,
        377 + 10 * (1 - q),
        w - 1,
        37 * q,
        k % 2 ? "#7052aa" : "#8463bc",
        4,
      );
      if (w > 21 && q > 0.8) {
        const part = word.trim();
        c.font = '550 14px "PingFang SC",system-ui,sans-serif';
        if (c.measureText(part).width < w - 3)
          label(c, part, u + w / 2, 396, 14, paper, 550, "center");
      }
    }
    for (const row of v.rows) {
      const u = x(row.start),
        w = x(row.end) - u;
      if (w < 2) continue;
      rect(c, u, 420, w - 1, 35, row.color + "4a", 4);
      rect(c, u, 420, w - 1, 3, row.color);
      if (w > 40)
        label(c, row.tag, u + w / 2, 440, 15, row.color, 660, "center");
    }
    if (v.peaks) {
      const len = v.peaks.length;
      for (let i = 0; i < len; i++) {
        const ts = mix(s, e, i / len),
          px = x(ts),
          w = x(mix(s, e, (i + 1) / len)) - px;
        if (w < 0.12) continue;
        const amp = v.peaks[i];
        rect(
          c,
          px,
          572 - amp / 2,
          w * 0.83,
          amp,
          ts >= a && ts < b ? "#f67d9c" : "#6ab9ff",
        );
      }
    } else {
      label(c, "原片音轨", 574, 572, 15, muted, 500, "center");
    }
  }
  if (a != null && fold < 1) {
    const px = x(a),
      w = x(b) - px;
    c.save();
    c.globalAlpha = progress(t, 1.78, 0.55) * (1 - fold);
    rect(c, px, 377, w, 225, "#ff497331");
    edge(c, px, 377, w, 225, rose);
    clip(c, px, 461, w, 76);
    for (let i = 0; i < w + 76; i += 12) {
      c.beginPath();
      c.moveTo(px + i, 461);
      c.lineTo(px + i - 56, 537);
      c.strokeStyle = "#ffb7ca88";
      c.lineWidth = 1.4;
      c.stroke();
    }
    c.restore();
    c.restore();
  }
  const pos = confirmed
    ? x(a)
    : v.busy
      ? mix(L, R, v.percent / 100)
      : mix(L, R, progress(t, 0, 3.8));
  rect(c, pos - 1, 367, 2, 239, confirmed ? mint : paper);
  rect(c, pos - 6, 365, 12, 9, confirmed ? mint : paper, 2);
}
// The flight schedule is illustrative. Endpoints come from the selected
// window and its timestamps. Only a published cut can trigger an ejection.
function flights(v, t, geo) {
  const active = [],
    { a, b } = v.item;
  const launch = (
    time,
    duration,
    i,
    from,
    to,
    tag,
    kind,
    mode = "in",
    col = palette[i % 8],
    slot = i % 6,
  ) => {
    const p = (t - time) / duration;
    if (p < -0.01 || p > 1.26) return;
    const side = i % 2 ? 1 : -1;
    active.push({
      p,
      from,
      to,
      col,
      kind,
      mode,
      tag,
      slot,
      bend: side * (55 + (i % 4) * 26),
    });
  };
  const point = (j) => mix(L + 30, R - 42, j / 11);
  const lanes = [496, 396, 570, 439];
  // Incoming bursts and staggered returns to the bin.
  for (let i = 0; i < 12; i++) {
    const slot = (i * 5 + v.cycle) % 6,
      u = point((i * 7 + 3) % 12),
      y = lanes[i % 4];
    const at = tile(slot),
      tar = [u, y];
    launch(
      -0.41 + i * 0.106,
      0.71 + (i % 3) * 0.065,
      i,
      at,
      tar,
      (v.busy
        ? ["取帧", "时码", v.stage === "chat" ? "原片" : "识别", "定位"]
        : ["画面", "文稿", "人声", "定位"])[i % 4],
      i % 4,
      "in",
      palette[i % 8],
      slot,
    );
    if (i < 9)
      launch(
        1.04 + i * 0.128,
        0.65 + (i % 3) * 0.06,
        i + 3,
        tar,
        tile((slot + 1) % 6),
        v.busy ? "扫描" : "比对",
        i % 4,
        "return",
        palette[(i + 3) % 8],
        (slot + 1) % 6,
      );
  }
  if (a != null) {
    for (let i = 0; i < v.rows.length; i++) {
      const r = v.rows[i];
      launch(
        1.72 + i * 0.145,
        0.62,
        i,
        [942, 134 + 75 * i],
        [geo.x((r.start + r.end) / 2), 439],
        r.tag,
        3,
        "in",
        r.color,
      );
    }
    // Lift the discarded region in pieces. Each piece leaves the canvas.
    for (let i = 0; i < 9; i++) {
      const start = [geo.x(mix(a, b, (i + 0.5) / 9)), [495, 394, 568][i % 3]];
      const end = [
        [-160, 80],
        [100, -110],
        [1240, 140],
        [880, -125],
        [-135, 410],
        [1240, 380],
        [285, -140],
        [1200, -60],
        [180, -110],
      ][i];
      launch(
        2.54 + 0.082 * ((i * 5) % 9),
        0.69 + (i % 3) * 0.087,
        i,
        start,
        end,
        "移除",
        [0, 1, 2][i % 3],
        "out",
        [rose, orange, "#f5a4e1"][i % 3],
        i % 6,
      );
    }
    for (let i = 0; i < 5; i++) {
      const left = i % 2 === 0 ? 0 : 1;
      const u = geo.x(left ? b : a),
        tx = clamp(u + (left ? 1 : -1) * (38 + i * 15), L + 28, R - 44);
      launch(
        3.55 + i * 0.112,
        0.65,
        i + 2,
        [left ? 1130 : -90, 212 + 50 * i],
        [tx, lanes[i % 4]],
        "拼接",
        i % 4,
        "in",
        [mint, aqua, blue][i % 3],
      );
    }
  } else {
    for (let i = 0; i < 13; i++) {
      const slot = (i + v.cycle) % 6,
        j = (5 * i + 1) % 12;
      const from = i % 2 ? [i % 3 ? 1170 : -100, 370 + i * 14] : tile(slot);
      launch(
        2.02 + i * 0.133,
        0.8,
        i + 1,
        from,
        [point(j), lanes[(i + 1) % 4]],
        v.busy
          ? [v.stage === "chat" ? "原片" : "识别", "取帧", "时码"][i % 3]
          : ["比对", "原文", "定位"][i % 3],
        (i + 1) % 4,
        "in",
        palette[(i + 3) % 8],
        slot,
      );
    }
  }
  for (let i = 0; i < 9; i++) {
    const from = [point((i * 5 + 1) % 12), lanes[i % 4]];
    launch(
      4.12 + i * 0.102,
      0.65,
      i,
      from,
      i % 2 ? [1190, 50 + 65 * i] : [-125, 85 + 58 * i],
      v.busy ? "取帧" : a != null ? "复核" : "比对",
      i % 4,
      "return",
      palette[(i + 2) % 8],
    );
  }
  return active;
}
function drawCursor(c, v, m, taken) {
  const { from, to, bend, p, col, mode, tag, kind, slot } = m;
  const path = (z) => {
    const u = smooth(z),
      off = u * (1 - u) * 4;
    const px = mix(from[0], to[0], u) + off * bend * 0.56;
    const py = mix(from[1], to[1], u) + off * bend * 0.68;
    // Keep incoming cards below the face in the central still.
    const avoid = progress(px, 312, 116) * (1 - progress(px, 659, 117));
    return [px, py + Math.max(0, 242 - py) * avoid];
  };
  const [x, y] = path(p),
    alpha = progress(p, 0, 0.08) * (1 - progress(p, 1.03, 0.2));
  c.save();
  c.lineCap = "round";
  c.lineJoin = "round";
  for (let j = 0; j < 14; j++) {
    const k = (j + 1) / 14,
      A = path(p - 0.38 + (0.38 * j) / 14),
      B = path(p - 0.38 + 0.38 * k);
    c.beginPath();
    c.moveTo(...A);
    c.lineTo(...B);
    c.strokeStyle = col;
    c.lineWidth = 10 * k;
    c.globalAlpha = alpha * 0.14 * k;
    c.stroke();
    c.lineWidth = 2.7 * k;
    c.globalAlpha = alpha * 0.95 * k;
    c.stroke();
  }
  c.globalAlpha = alpha;
  const exit = mode === "out",
    enter = mode === "in";
  if (p > 1 && enter) {
    const u = progress(p, 1, 0.25);
    c.globalAlpha = alpha * (1 - u);
    edge(c, x - 20 - u * 11, y - 13 - u * 7, 40 + u * 22, 26 + u * 14, col, 4);
  }
  c.globalAlpha = alpha;
  if (p < 1.03 && (enter || exit || kind === 0)) {
    const q = exit
      ? 1 + 0.28 * Math.sin(clamp(p) * Math.PI)
      : 0.92 * progress(p, 0, 0.145) * (1 - progress(p, 0.79, 0.24));
    if (q > 0.02) {
      c.save();
      c.translate(x - 22, y - 20);
      c.rotate(bend * 0.0018 * Math.sin(p * Math.PI));
      c.scale(q, q);
      rect(c, -29, -19, 58, 38, ink, 5);
      const still = m.card
        ? m.card.still
        : exit
          ? v.nearest[clamp(Math.floor(((from[0] - L) / (R - L)) * 12), 0, 11)]
          : v.stills[slot % v.stills.length];
      if (kind === 0 && still) photo(c, still, -27, -17, 54, 34);
      else if (kind === 2 && v.peaks) {
        for (let j = 0; j < 25; j++) {
          const h = v.peaks[(slot * 25 + j) % v.peaks.length] * 0.55;
          rect(c, -24 + j * 2, -h / 2, 1.5, h, col);
        }
      } else {
        const list = exit ? v.discarded : v.tokens;
        const word = m.card
          ? m.card.text
          : list[slot % list.length]?.[2]?.trim();
        label(
          c,
          m.card ? word : v.busy ? pad(slot + 1) : word?.slice(0, 3) || tag,
          0,
          0,
          14,
          col,
          650,
          "center",
          52,
        );
      }
      edge(c, -29, -19, 58, 38, col, 5);
      c.restore();
    }
  }
  let X = x + 12,
    Y = y + 17;
  for (const offset of [
    [12, 17],
    [14, -22],
    [-52, 18],
    [-53, -24],
    [17, 40],
  ]) {
    X = x + offset[0];
    Y = y + offset[1];
    if (Y < 0 || Y > H - 24 || X < 0 || X > W - 47) continue;
    if (!taken.some((a) => Math.abs(X - a[0]) < 49 && Math.abs(Y - a[1]) < 27))
      break;
  }
  if (alpha > 0.2) taken.push([X, Y]);
  rect(c, X + 1, Y + 2, 46, 23, "#0005", 5);
  rect(c, X, Y, 46, 23, col, 4);
  label(c, tag, X + 23, Y + 12, 15, ink, 740, "center");
  c.translate(x, y);
  c.rotate(-0.23);
  const arrow = new Path2D("M0 0L1 19L6 14L11 23L15 21L10 12L18 12Z");
  c.lineWidth = 3.5;
  c.strokeStyle = "#0c1118bc";
  c.stroke(arrow);
  c.fillStyle = col;
  c.fill(arrow);
  c.strokeStyle = "#fff";
  c.lineWidth = 1;
  c.stroke(arrow);
  c.restore();
}
function draw(c, v, t, still = false) {
  const geo = geometry(v, t),
    active = still ? [] : flights(v, t, geo),
    lights = [],
    taken = [];
  for (const m of active)
    if (m.p < 0.28 && m.mode === "in") lights[m.slot] = m.col;
  rect(c, 0, 0, W, H, ink);
  upper(c, v, t, lights);
  rail(c, v, t, geo);
  for (const m of active) drawCursor(c, v, m, taken);
}
function prepare(data, item) {
  const rows = lines(data, item),
    tokens = [];
  for (const [a, b, text] of data.words) {
    if (b <= item.s || a >= item.e) continue;
    const prev = tokens.at(-1);
    if (
      prev &&
      a - prev[1] < 0.28 &&
      prev[2].length < 4 &&
      !/[。！？]$/.test(prev[2])
    ) {
      prev[1] = Math.min(item.e, b);
      prev[2] += text;
    } else tokens.push([Math.max(a, item.s), Math.min(b, item.e), text]);
  }
  const cleaned = [];
  if (item.a != null) {
    const start = item.join - (item.a - item.s),
      end = item.join + (item.e - item.b);
    for (const [a, b, text] of data.cues) {
      if (b > start && a < end)
        cleaned.push([Math.max(start, a), Math.min(end, b), text]);
    }
  }
  const discarded = tokens.filter(
    ([x, y]) => (x + y) * 0.5 >= item.a && (x + y) * 0.5 < item.b,
  );
  return { item, rows, tokens, cleaned, discarded };
}
async function waveform(base, segment, signal) {
  const { s, e } = segment.item;
  const a = Math.round(s * rate),
    b = Math.round(e * rate);
  if (b <= a || e - s > 47) return;
  const res = await fetch(base + "samples", {
    signal,
    headers: { Range: "bytes=" + a * 4 + "-" + (b * 4 - 1) },
  });
  if (res.status !== 206) return;
  const samples = new Float32Array(await res.arrayBuffer()),
    step = Math.ceil(samples.length / 540);
  const peaks = [];
  for (let i = 0; i < samples.length; i += step) {
    let peak = 0;
    for (let k = i; k < Math.min(i + step, samples.length); k++)
      peak = Math.max(peak, Math.abs(samples[k]));
    peaks.push(Math.max(1, Math.min(46, Math.sqrt(peak) * 54)));
  }
  if (peaks.length) segment.peaks = peaks;
}
// One contact sheet per visible snapshot, discarded on stage or project changes.
export function mount(host, state) {
  const root = document.createElement("section"),
    canvas = document.createElement("canvas");
  root.className = "roughView";
  root.setAttribute("aria-label", "粗剪过程演示");
  root.setAttribute("aria-live", "off");
  canvas.width = W;
  canvas.height = H;
  canvas.setAttribute("aria-hidden", "true");
  root.append(canvas);
  host.append(root);
  const c = canvas.getContext("2d", { alpha: false }),
    base = "/rough/" + state.id + "/";
  const controller = new AbortController(),
    { signal } = controller;
  const stills = [];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const busy = ["chat", "transcribing"].includes(state.stage);
  let segments = [],
    visible = false,
    loaded = false,
    raf = 0,
    last = 0,
    elapsed = 0,
    decoder,
    wait,
    unavailable = false;
  let cycle = -1,
    view;
  const duration = state.seconds;
  const initial = {
    s: 0,
    e: duration,
    title: "识别口播",
    note: "按原片时间定位语音",
  };
  const advance = () => {
    const n = Math.floor(elapsed / period);
    if (n !== cycle) {
      cycle = n;
      const segment = segments[n % segments.length];
      view = {
        ...segment,
        busy,
        cycle,
        stills,
        duration,
        stage: state.stage,
        percent: state.stage === "chat" ? 0 : state.percent ?? 0,
        unavailable,
      };
      // At most three short PCM windows. Repeated loops only redraw memory.
      if (!busy && !segment.requested) {
        segment.requested = true;
        waveform(base, segment, signal)
          .then(() => {
            if (!signal.aborted && segment.item === view.item) {
              view.peaks = segment.peaks;
              if (reduced.matches) paint();
            }
          })
          .catch(() => {});
      }
    }
  };
  function paint() {
    if (signal.aborted || !visible || document.hidden || !segments.length)
      return;
    advance();
    if (view.count !== stills.length) {
      view.count = stills.length;
      view.nearest = Array.from({ length: 12 }, (_, i) => {
        const time = mix(view.item.s, view.item.e, (i + 0.5) / 12);
        return stills.reduce(
          (a, b) =>
            !a || Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a,
          null,
        );
      });
    }
    view.unavailable = unavailable;
    draw(c, view, reduced.matches ? 1.85 : elapsed % period, reduced.matches);
  }
  function tick(now) {
    if (signal.aborted || !visible || document.hidden || reduced.matches)
      return;
    if (!last || now - last >= 1000 / 24 - 1) {
      if (last) elapsed += Math.min(0.1, (now - last) / 1000);
      last = now;
      paint();
    }
    raf = requestAnimationFrame(tick);
  }
  function release() {
    clearTimeout(wait);
    if (!decoder) return;
    decoder.onloadedmetadata = decoder.onseeked = decoder.onerror = null;
    decoder.removeAttribute("src");
    decoder.load();
    decoder = null;
  }
  function capture() {
    if (
      decoder ||
      unavailable ||
      stills.length >= 6 ||
      document.hidden ||
      !visible ||
      signal.aborted ||
      !segments.length
    )
      return;
    const video = (decoder = document.createElement("video"));
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    // Span the full source (including joined uploads), then sample only
    // the current transcript windows or either side of a committed join.
    const times = segments.flatMap(({item: {s, e, a, b}}, i) => {
      const count = Math.floor(6 / segments.length) + Number(i < 6 % segments.length);
      return Array.from({length: count}, (_, j) => {
        if (a != null && j === 0 && a > s) return Math.max(s, a - .18);
        if (b != null && j === count - 1 && b < e) return Math.min(e, b + .18);
        return mix(s, e, count > 2 ? .03 + .94 * j / (count - 1) : (j + .5) / count);
      });
    }).sort((a, b) => a - b);
    const read = () => {
      if (
        signal.aborted ||
        video !== decoder ||
        document.hidden ||
        !visible ||
        stills.length >= 6
      )
        return release();
      const next = clamp(
        times[stills.length],
        0.001,
        Math.max(0.001, video.duration - 0.04),
      );
      video.currentTime = next;
    };
    video.onloadedmetadata = read;
    video.onseeked = () => {
      if (video !== decoder || !video.videoWidth) return;
      const img = document.createElement("canvas"),
        k = Math.min(1, 400 / Math.max(video.videoWidth, video.videoHeight));
      img.width = Math.round(video.videoWidth * k);
      img.height = Math.round(video.videoHeight * k);
      img
        .getContext("2d", { alpha: false })
        .drawImage(video, 0, 0, img.width, img.height);
      stills.push({ time: video.currentTime, img });
      paint();
      if (stills.length === 6) release();
      else wait = setTimeout(read, 340);
    };
    video.onerror = () => {
      if (decoder !== video || signal.aborted) return;
      unavailable = true;
      release();
      paint();
    };
    video.src = base + "media#t=" + Math.max(0.001, times[stills.length]);
  }
  async function load() {
    loaded = true;
    if (busy) segments = [{ item: initial, rows: [], tokens: [] }];
    else {
      const response = await fetch(base + "visual", { signal });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (signal.aborted) return;
      if (data.id !== state.id || data.preview !== (state.preview || null)) throw Error();
      const items = data.cuts ? cuts(data) : candidates(data);
      const usable = items.filter((o) => !o.long && o.e > o.s);
      const chosen = usable.filter(
        (o) => o.a == null || (o.a > o.s && o.b < o.e),
      );
      const pool = chosen.length ? chosen : usable.length ? usable : items;
      // One bounded sample each from the start, middle and end of this job.
      const sample = pool.length <= 3 ? pool : [pool[0], pool[Math.floor(pool.length / 2)], pool.at(-1)];
      if (data.cuts && !sample.some(x => x.note === "无人声停顿")) {
        const pause = pool.find(x => x.note === "无人声停顿");
        if (pause) sample[1] = pause;
      }
      segments = sample.map(o => prepare(data, o));
    }
    if (!segments.length) throw Error();
    if (!signal.aborted) sync();
  }
  function sync() {
    cancelAnimationFrame(raf);
    last = 0;
    if (signal.aborted || !visible || document.hidden) {
      release();
      return;
    }
    if (!loaded) {
      load().catch(() => {
        if (!signal.aborted) {
          root.hidden = true;
          release();
        }
      });
      return;
    }
    if (!segments.length) return;
    paint();
    capture();
    if (!reduced.matches) raf = requestAnimationFrame(tick);
  }
  const observer = new IntersectionObserver((entries) => {
    visible = entries.at(-1).isIntersecting;
    sync();
  });
  observer.observe(root);
  document.addEventListener("visibilitychange", sync);
  reduced.addEventListener("change", sync);
  return {
    update(v) {
      if (v.id !== state.id || signal.aborted) return;
      state = v;
      if (view && (view.stage !== v.stage || (busy && v.percent !== view.percent))) {
        view.stage = v.stage;
        view.percent = v.stage === "chat" ? 0 : v.percent ?? 0;
        paint();
      }
    },
    destroy() {
      controller.abort();
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      reduced.removeEventListener("change", sync);
      cancelAnimationFrame(raf);
      release();
      root.remove();
    },
  };
}

// Packaging runs entirely from the confirmed shot list. No player, extra
// requests, synthetic edits, or render progress inferred from wall time.
const packPeriod = 6.6;
function packKey(text) {
  const phrase = text?.match(/[「“]([^」”]{1,12})[」”]/)?.[1];
  return phrase || "";
}
function packGroup(shots, project, cycle, current) {
  const focus = shots.findIndex(({scene}) => scene.id === current);
  const offset = focus >= 0 ? focus : 3 * (cycle % Math.ceil(shots.length / 3));
  const bin = shots.slice(offset, offset + 6);
  const group = bin.slice(0, focus >= 0 ? 1 : 3);
  const start = group[0].scene.start,
    end = group.at(-1).scene.end;
  const x = (time) =>
    L + (R - L) * clamp((time - start) / Math.max(0.001, end - start));
  const rows = group.map(({ scene }, i) => {
    const a = x(scene.start),
      b = x(scene.end);
    const beats = (scene.beats || [])
      .map(([dt, text]) => ({ time: scene.start + Number(dt), text }))
      .filter((k) => k.time >= scene.start && k.time < scene.end);
    const camera = scene.camera?.label;
    const tracks = [
      {
        tag: "画面",
        y: 419,
        h: 82,
        col: [aqua, rose, violet][i],
        text: scene.kind,
      },
      { tag: "调度", y: 490, h: 44, col: blue, text: camera },
      {
        tag: "节拍",
        y: 540,
        h: 44,
        col: amber,
        text: beats[0]?.text,
        keys: beats,
      },
      {
        tag: project.burnSubtitles ? "字幕" : "原文",
        y: 590,
        h: 42,
        col: mint,
        text: scene.text,
      },
    ];
    return { scene, a, b, beats, tracks };
  });
  const captions =
    project.burnSubtitles && Array.isArray(project.cues)
      ? project.cues.filter((k) => k.end > start && k.start < end)
      : [];
  // Send sampled, time-aligned beat markers back to the track during the
  // scan. Dense runs only need one motion per beat cluster.
  const markers = [];
  for (const row of rows) {
    for (const key of row.beats) {
      const when = 1.05 + (4.4 * (key.time - start)) / (end - start);
      if (
        when < 2.38 ||
        when > 5.05 ||
        when - (markers.at(-1)?.when || 0) < 0.38
      )
        continue;
      markers.push({ when, key });
    }
  }
  return { bin, rows, start, end, x, captions, markers, pinned: focus >= 0 };
}
function packStill(shot) {
  const src = shot.img;
  if (!src.complete || !src.naturalWidth) return;
  const img = document.createElement("canvas");
  const k = Math.min(1, 420 / Math.max(src.naturalWidth, src.naturalHeight));
  img.width = Math.round(src.naturalWidth * k);
  img.height = Math.round(src.naturalHeight * k);
  img.getContext("2d").drawImage(src, 0, 0, img.width, img.height);
  return { img };
}
function packHeader(c, v, focus, at, t) {
  const { bin, rows, stills } = v;
  const { scene, beats } = rows[focus];
  rect(c, 0, 0, 394, 328, surface);
  label(c, "确认分镜", 21, 27, 19, paper, 650);
  label(c, v.pinned ? "当前镜头示意" : "分镜演示", 372, 27, 16, mint, 600, "right");
  const cols = Math.min(bin.length, 3),
    lines = bin.length > 3 ? 2 : 1;
  const w = 360 / cols - 10,
    h = 276 / lines - 30;
  bin.forEach(({ scene: s }, j) => {
    const x = 21 + w / 2 + (j % cols) * (w + 10);
    const y = 51 + Math.floor(j / cols) * (h + 30);
    const col = j === focus ? rows[j].tracks[0].col : muted;
    clip(c, x - w / 2, y, w, h, 6);
    rect(c, x - w / 2, y, w, h, ink);
    if (stills[j]) photo(c, stills[j], x - w / 2, y, w, h, true);
    else label(c, s.kind, x, y + h / 2, 16, col, 650, "center", w);
    c.restore();
    if (j === focus) edge(c, x - w / 2, y, w, h, col, 6);
    label(c, "镜 " + s.id, x, y + h + 15, 14, col, 600, "center", w);
  });
  const hero = stills[focus];
  if (hero) {
    const u = progress(t, 0.08, 0.42);
    photo(c, hero, 399, 6 + (1 - u) * 6, 270, 316, true);
  } else label(c, scene.kind, 534, 164, 22, paper, 650, "center", 255);
  rect(c, 673, 0, 407, 328, surface);
  label(
    c,
    "镜 " + scene.id + "  ·  " + scene.kind,
    694,
    30,
    21,
    paper,
    700,
    "left",
    255,
  );
  label(c, clock(scene.start), 1057, 30, 16, muted, 550, "right");
  label(
    c,
    scene.text || scene.description,
    694,
    66,
    17,
    paper,
    550,
    "left",
    362,
  );
  const active = Math.max(
    0,
    beats.findLastIndex((k) => k.time <= at),
  );
  const cues = beats.length
    ? beats
    : [{ time: scene.start, text: scene.description }];
  cues
    .slice(clamp(active - 1, 0, Math.max(0, cues.length - 3)))
    .slice(0, 3)
    .forEach((k, i) => {
      const y = 94 + 76 * i,
        lit = k === cues[active],
        col = lit ? amber : muted;
      rect(c, 694, y, 364, 67, lit ? "#39332d" : "#2a2c35", 6);
      rect(c, 694, y + 6, 3, 55, col, 2);
      label(c, clock(k.time), 708, y + 18, 14, col, 650);
      label(
        c,
        k.text || scene.kind,
        708,
        y + 45,
        16,
        lit ? paper : muted,
        550,
        "left",
        337,
      );
    });
}
function paintPack(c, v, t, still) {
  const { bin, rows, start, end, x, captions, stills } = v;
  const at = mix(start, end, clamp((t - 1.05) / 4.4));
  const focus = Math.max(
    0,
    rows.findLastIndex((r) => r.scene.start <= at),
  );
  rect(c, 0, 0, W, H, ink);
  packHeader(c, v, focus, at, t);
  rect(c, 0, 331, W, H - 331, "#18191f");
  label(c, "时码", 20, 352, 16, muted, 600);
  for (let j = 0; j <= 6; j++) {
    const sec = mix(start, end, j / 6),
      px = x(sec);
    label(
      c,
      clock(sec),
      px,
      352,
      14,
      muted,
      540,
      j === 6 ? "right" : j ? "center" : "left",
    );
    rect(c, px, 366, 1, 242, "#41424c");
    if (j < 6)
      for (let k = 1; k < 6; k++)
        rect(c, px + ((R - L) * k) / 36, 369, 1, 5, "#53545d");
  }
  const flights = [];
  for (const lane of rows[0].tracks) {
    label(c, lane.tag, 20, lane.y, 17, muted, 600);
    rect(c, L, lane.y - lane.h / 2, R - L, lane.h, "#25262e", 5);
  }
  rows.forEach(({ scene, a, b, tracks }, j) => {
    const w = b - a - 4;
    if (w < 2) return;
    tracks.forEach(({ tag, y, h, col, text, keys }, k) => {
      if (!text) return;
      const pos = [(a + b) / 2, y];
      const card = {
        still: k === 0 ? stills[j] : null,
        text: k === 2 ? clock(scene.start).slice(0, 5) : "镜 " + scene.id,
      };
      const launch = (begin, d, from, to, mode, n) => {
        const p = (t - begin) / d;
        if (!still && p >= 0 && p < 1.26)
          flights.push({
            from,
            to,
            p,
            mode,
            col,
            kind: k === 0 ? 0 : 1,
            tag,
            slot: j,
            card,
            bend: (n % 2 ? 1 : -1) * (72 + (n % 4) * 23),
          });
      };
      const order = 3 * k + j;
      const center =
        bin.length > 3 ? tile(j) : [16 + ((j + 0.5) * 360) / bin.length, 173];
      const from = [
        center,
        [1185, 52 + j * 68],
        [950, 128 + j * 76],
        [-115, 222 + j * 68],
      ][k];
      const enter = 0.04 + order * 0.105,
        leave = 5.15 + ((order * 5) % 12) * 0.06;
      launch(enter, 0.77, from, pos, "in", order);
      launch(
        leave,
        0.69,
        pos,
        [(j + k) % 2 ? 1220 : -140, 45 + ((order * 7) % 12) * 47],
        "out",
        order + 1,
      );
      const settled = still
        ? 1
        : progress(t, enter + 0.58, 0.21) * (1 - progress(t, leave, 0.22));
      const top = y - h / 2;
      clip(c, a, top, w, h, 5);
      c.globalAlpha = 0.2 + 0.8 * settled;
      rect(c, a, top, w, h, col + "36");
      rect(c, a, top, w, 3, col);
      if (k === 0) {
        const n = Math.max(1, Math.floor(w / 74));
        for (let i = 0; i < n; i++)
          photo(c, stills[j], a + (i * w) / n, top + 4, w / n - 2, h - 4);
        rect(c, a + 6, top + 10, Math.min(w - 12, 132), 27, "#090a10dc", 4);
        if (w > 52)
          label(
            c,
            scene.id + " · " + scene.kind,
            a + 13,
            top + 24,
            15,
            paper,
            650,
            "left",
            Math.min(w - 22, 118),
          );
      } else if (keys) {
        keys.forEach((beat, i) => {
          const xx = x(beat.time),
            next = i + 1 < keys.length ? x(keys[i + 1].time) : b;
          rect(c, xx, top, 2, h, col + "99");
          c.save();
          c.translate(xx + 6, y);
          c.rotate(Math.PI / 4);
          rect(c, -4, -4, 8, 8, col);
          c.restore();
          const key = packKey(beat.text);
          const stamp =
            "+" + Number((beat.time - scene.start).toFixed(2)) + "s";
          if (next - xx > 60)
            label(
              c,
              key && key.length * 15 < next - xx - 23 ? key : stamp,
              xx + 17,
              y + 1,
              14,
              paper,
              560,
              "left",
              next - xx - 21,
            );
        });
      } else if (k === 3 && captions.length) {
        for (const cue of captions) {
          if (cue.start >= scene.end || cue.end <= scene.start) continue;
          const xx = x(Math.max(cue.start, scene.start)),
            cw = x(Math.min(cue.end, scene.end)) - xx;
          rect(c, xx, top, 2, h, col);
          if (cw > 51)
            label(c, cue.text, xx + 9, y + 1, 15, paper, 550, "left", cw - 18);
        }
      } else if (w > 45)
        label(c, text, a + 11, y + 1, 16, paper, 550, "left", w - 21);
      c.restore();
    });
  });
  if (!still) {
    // A board lifts into the monitor as its slot approaches the playhead.
    rows.forEach(({ a, b, scene }, slot) => {
      const reach = 1.05 + 4.4 * ((a - L) / (R - L));
      const p = (t - Math.max(1.65, reach - 0.35)) / 0.78;
      if (p >= 0 && p < 1.26)
        flights.push({
          from: [(a + b) / 2, 419],
          to: [540, 291],
          p,
          mode: "in",
          kind: 0,
          tag: "合成",
          col: violet,
          slot,
          bend: slot % 2 ? 90 : -110,
          card: { still: stills[slot], text: "镜 " + scene.id },
        });
    });
    v.markers.forEach(({ when, key }, i) => {
      const p = (t - when + 0.62) / 0.62;
      if (p >= 0 && p < 1.26)
        flights.push({
          from: [i % 2 ? 1115 : 854, i % 2 ? 322 : 278],
          to: [x(key.time), 540],
          p,
          mode: "in",
          kind: 1,
          tag: "打点",
          col: amber,
          slot: i,
          bend: i % 2 ? -89 : 63,
          card: { text: clock(key.time).slice(0, 5) },
        });
    });
  }
  const playhead = x(at);
  rect(c, playhead - 1, 371, 2, 239, "#fff");
  rect(c, playhead - 6, 365, 12, 10, paper, 3);
  const taken = [];
  for (const m of flights) drawCursor(c, v, m, taken);
}

export function mountPackaging(canvas, shots, project) {
  const c = canvas.getContext("2d", { alpha: false });
  let current = project.productionProgress?.sid;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let visible = false,
    last = 0,
    elapsed = 0,
    raf = 0,
    cycle = -1,
    view;
  function paint() {
    if (!visible || document.hidden) return;
    const n = Math.floor(elapsed / packPeriod);
    if (cycle !== n) {
      cycle = n;
      view = packGroup(shots, project, n, current);
      view.stills = view.bin.map(packStill);
    }
    paintPack(
      c,
      view,
      reduced.matches ? 2.55 : elapsed % packPeriod,
      reduced.matches,
    );
  }
  function loaded(e) {
    if (!view) return;
    const j = view.bin.findIndex((shot) => shot.img === e.target);
    if (j < 0) return;
    view.stills[j] = packStill(view.bin[j]);
    if (reduced.matches) paint();
  }
  function tick(now) {
    if (!canvas.isConnected || !visible || document.hidden || reduced.matches)
      return;
    if (!last || now - last >= 1000 / 24 - 1) {
      if (last) elapsed += Math.min(0.1, (now - last) / 1000);
      last = now;
      paint();
    }
    raf = requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(raf);
    last = 0;
    if (!visible || document.hidden) return;
    paint();
    if (!reduced.matches) raf = requestAnimationFrame(tick);
  }
  const observer = new IntersectionObserver((entries) => {
    if (!canvas.isConnected) return;
    visible = entries.at(-1).isIntersecting;
    sync();
  });
  observer.observe(canvas);
  shots.forEach(({ img }) => img.addEventListener("load", loaded));
  document.addEventListener("visibilitychange", sync);
  reduced.addEventListener("change", sync);
  return {
    update(sid) {
      if (current === sid) return;
      current = sid;
      cycle = -1;
      elapsed = 0;
      paint();
    },
    destroy() {
      visible = false;
      observer.disconnect();
      shots.forEach(({ img }) => img.removeEventListener("load", loaded));
      document.removeEventListener("visibilitychange", sync);
      reduced.removeEventListener("change", sync);
      cancelAnimationFrame(raf);
    },
  };
}
