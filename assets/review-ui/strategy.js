// Illustrations are local UI samples. Only a validated name goes into the project.
window.StrategyPicker = (() => {
  "use strict";
  const bars = (heights, step = 7) =>
    heights.map((v,i) => '<path d="M'+i*step+' '+(-v)+'v'+v*2+'"/>').join("");
  const defs = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<linearGradient id="su-plot-human" x2=".8" y2=".8"><stop stop-color="#fcffff"/><stop offset="1" stop-color="#aebfdf"/></linearGradient>
<linearGradient id="su-plot-dusk" x2=".65" y2="1"><stop stop-color="#241838"/><stop offset=".6" stop-color="#b44837"/><stop offset="1" stop-color="#ffae54"/></linearGradient>
<linearGradient id="su-plot-foil" x2=".8" y2=".85"><stop stop-color="#fff"/><stop offset=".28" stop-color="#d9e3ff"/><stop offset=".5" stop-color="#839acc"/><stop offset=".52" stop-color="white"/><stop offset="1" stop-color="#bde4ff"/></linearGradient>
<radialGradient id="su-plot-light"><stop stop-color="#fffbe3"/><stop offset=".31" stop-color="#ffc968"/><stop offset="1" stop-color="#f9962a" stop-opacity="0"/></radialGradient>
<g id="su-plot-pointer" stroke-linejoin="round"><path d="M0 0 38 20 20 24 13 41Z" fill="#0b1531" stroke="white" stroke-width="3"/></g>
<path id="su-plot-spark" d="M0-20Q2-2 20 0Q2 2 0 20Q-3 2-20 0Q-3-2 0-20" fill="currentColor"/>
<g id="su-plot-wave" stroke="currentColor" stroke-width="4.5" stroke-linecap="round">${bars([3,8,16,7,13,21,15,5,9,4,13,19,7,3,6])}</g>
<linearGradient id="suCut-warm" x2=".32" y2="1"><stop stop-color="#ffed9a"/><stop offset="1" stop-color="#f8a528"/></linearGradient>
<linearGradient id="suCut-slate" x2="1" y2="1"><stop stop-color="#41404b"/><stop offset=".6" stop-color="#151526"/><stop offset="1" stop-color="#0e0d18"/></linearGradient>
<linearGradient id="suCut-studio" x2="1" y2=".15"><stop stop-color="#063593"/><stop offset="1" stop-color="#478afe"/></linearGradient>
<linearGradient id="suCut-shirt" x2=".95" y2=".3"><stop stop-color="#fd9654"/><stop offset=".5" stop-color="#f14829"/><stop offset="1" stop-color="#be291e"/></linearGradient>
<linearGradient id="suCut-chrome"><stop stop-color="#474861"/><stop offset=".06" stop-color="#f0f6ff"/><stop offset=".13" stop-color="#8886a0"/><stop offset=".68" stop-color="#efeaff"/><stop offset=".95" stop-color="#8783b2"/><stop offset="1" stop-color="#e4daff"/></linearGradient>
<radialGradient id="suCut-world" cx=".3" cy=".25" r=".8"><stop stop-color="#48b7f9"/><stop offset=".58" stop-color="#0c5bbd"/><stop offset="1" stop-color="#061450"/></radialGradient>
<radialGradient id="suCut-stage" cy=".65" r=".78"><stop stop-color="#fff3fd"/><stop offset=".34" stop-color="#a575fa"/><stop offset=".7" stop-color="#473192"/><stop offset="1" stop-color="#110b33"/></radialGradient>
<linearGradient id="suCut-silk" x2=".82" y2=".62"><stop stop-color="#3b14a6"/><stop offset=".5" stop-color="#d38bff"/><stop offset=".64" stop-color="#f0ecff"/><stop offset="1" stop-color="#6f2bf8"/></linearGradient>
<linearGradient id="suCut-floor" x2="0" y2="1"><stop stop-color="#b68aff"/><stop offset="1" stop-color="#2b1c61"/></linearGradient>
<pattern id="suCut-dots" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="2" fill="#f8fcff"/></pattern>
<pattern id="suCut-keys" width="14" height="6" patternUnits="userSpaceOnUse"><rect width="12" height="4.5" rx="1" fill="#161524"/></pattern>
<clipPath id="suCut-crop"><circle r="103"/></clipPath>
<g id="suCut-globe">
  <circle r="103" fill="url(#suCut-world)" stroke="#96dcff" stroke-width="3"/>
  <g fill="none" opacity=".47" stroke="#a6ddff" stroke-width="1.4">
    <ellipse rx="79" ry="103"/><ellipse rx="39" ry="103"/><path d="M0-103V103M-103 0H103M-94-43Q0-24 94-43M-94 43Q0 24 94 43M-65-80Q0-65 65-80M-65 80Q0 65 65 80"/>
  </g>
  <g clip-path="url(#suCut-crop)" fill="url(#suCut-dots)">
    <path d="M-100-57l32-25 18 12 24-16 19 5-8 16 12 9-9 14-15-7-2 16-12 11 5 13-19 7-29-21-7 9-16-13Z M-93-10l31-1 16 21 13 8-8 17-9 33-14 16-12-17 3-29-16-14-5-18Z"/>
    <path d="M-20-24l17-12 4-18 33-15 3-15 14-1 6 9 33-11 2 19 21 13-22 21-6 20-13 5 2 21-12 10-15-13-3 15-8 1-9-34-9 4-2 20-14-16-5-22-14 1ZM60 44l24-13 11 12-13 25-16-5-20 4-3-12ZM2 29l10 1 10 7-11 1Z"/>
  </g>
</g>
<g id="suCut-head">
  <path fill="#191a31" d="M-48 5Q-68-24-57-47L-66-46Q-60-64-32-68L-39-76Q-14-94 13-75Q42-82 52-53Q67-49 57-13L47 9Z"/>
  <path fill="#ffbc89" d="M-44-32Q-22-32 9-57Q17-39 43-34L45-10C64-23 65 8 45 12Q38 41 8 50Q-20 55-41 18C-59 17-64-11-45-7Z"/>
  <path d="M38-32Q42 28 4 49Q44 44 45 12Q60 11 60-5L45-8L43-34Z" fill="#e78a5f"/>
  <g fill="#ffddb3" stroke="#1f2034" stroke-width="4.5"><rect x="-43" y="-20" width="37" height="29" rx="11"/><rect x="4" y="-20" width="37" height="29" rx="11"/><path d="M-6-10H4"/></g>
  <path d="M-38-28l21-4m30 0 20 3" stroke="#262139" stroke-width="5" stroke-linecap="round"/>
  <g fill="#241a2a"><ellipse cx="-23" cy="-6" rx="3.8" ry="6"/><ellipse cx="19" cy="-6" rx="3.8" ry="6"/></g>
  <path d="M-2 1l-5 13 8 1" stroke="#ce6945" stroke-width="3" fill="none"/>
  <path d="M-14 23Q-4 42 15 21Q4 25-14 23" fill="#8e3032"/><path d="M-11 24Q3 30 11 23" stroke="white" stroke-width="3" fill="none"/>
</g>
<g id="suCut-still"><rect width="66" height="46" rx="3" fill="#3052b0"/><path fill="#6689e9" d="M0 0h30L13 46H0Z"/><path d="M9 46q24-27 48 0" fill="#fd6135"/><use href="#suCut-head" transform="translate(34 25) scale(.26)"/></g>
<g id="su-plot-film"><rect width="248" height="96" fill="#21162a" stroke="#ffdc8e" stroke-width="2"/>
<path d="M0 8h248M0 88h248" stroke="#ffc982" stroke-width="7" stroke-dasharray="9 7"/>
<rect x="7" y="17" width="232" height="62" fill="#502036"/>
<use href="#su-plot-wave" color="#ffd085" transform="translate(14 48) scale(1.25)"/><use href="#su-plot-wave" color="#ffa563" transform="translate(143 48) scale(.9)"/></g>
<symbol id="su-plot-filmcut" viewBox="0 0 360 244">
<rect width="360" height="244" fill="url(#su-plot-dusk)"/>
<path d="M-40 178L380 8M-55 157L343 -4M10 259L397 103" stroke="#ffa46d" stroke-width="3" opacity=".47"/>
<use href="#su-plot-film" transform="translate(-88 141) rotate(-15)"/><use href="#su-plot-film" transform="translate(193 74) rotate(-17)"/>
<circle cx="182" cy="123" r="91" fill="url(#su-plot-light)"/>
<g transform="translate(185 123) rotate(19) scale(.89)">
<path d="M-48 57L25-108Q35-97 29-74L-20 57ZM45 57L-29-106Q-38-94-31-74L17 57Z" fill="url(#su-plot-foil)" stroke="#28304b" stroke-width="3"/>
<circle r="9" fill="#20324b" stroke="#fff" stroke-width="2"/>
<g fill="none" stroke-width="16"><path d="M-23 48C-74 31-97 119-44 98Q-17 87-23 48ZM22 48C69 25 98 114 46 98Q18 89 22 48Z" stroke="#391729" stroke-width="23"/><path d="M-23 48C-74 31-97 119-44 98Q-17 87-23 48ZM22 48C69 25 98 114 46 98Q18 89 22 48Z" stroke="#fa4f3d"/></g></g>
<use href="#su-plot-spark" transform="translate(201 81) scale(1.45)" color="white"/>
<path d="M143 96l-30-16m47-15-17-22m84 98 36 24m-43 0 8 15M116 115l-37-1" stroke="#fff6bd" stroke-width="5" stroke-linecap="round"/></symbol>
</defs></svg>`;
  // Keep the resting frame legible at thumbnail size. Motion is opt-in by hover or focus.
  const repeat = (n, render) => Array.from({ length: n }, (_, i) => render(i)).join("");
  const frame = (x, y, w, h, content) =>
    `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 360 244">${content}</svg>`;
  const host = `
    <rect width="360" height="244" fill="url(#suCut-studio)"/>
    <circle cx="244" cy="121" r="134" fill="#80c8ff" opacity=".39"/>
    <path d="M12 45V14h33M12 199v31h33m270 0h31v-31" stroke="#c7e6ff" fill="none" stroke-width="3"/>
    <g data-part="speaker">
      <path d="M132 248L140 195Q146 169 198 161H260Q325 160 334 204L346 250" fill="url(#suCut-shirt)"/>
      <path d="M179 175Q207 204 246 192L272 170L261 158H199Z" fill="#b63325"/>
      <path d="M205 123L201 164Q219 192 251 164L249 119Z" fill="#f9b984"/>
      <path d="M204 139L248 126L246 147L203 160Z" fill="#d3734f"/>
      <use href="#suCut-head" transform="translate(224 98) rotate(4)"/>
      <path d="M293 205l-8 41m-106-44 7 46" stroke="#a91d24" stroke-width="4" opacity=".46"/>
    </g>
    <g transform="translate(26 54) rotate(-5)"><g data-part="quote">
      <text x="17" y="37" fill="white" font-weight="900" font-size="42">保留</text>
      <path d="M-5 49H142V105H-5Z" fill="#fff057"/>
      <text x="4" y="92" fill="#121935" font-weight="900" font-size="43">呼吸感</text>
      <path d="M0 116Q52 108 119 114" fill="none" stroke="white" stroke-linecap="round" stroke-width="5"/>
    </g></g>
    <g transform="translate(259 148) rotate(-29)">
      <path d="M19 52L30 99 120 126" fill="none" stroke="#101328" stroke-width="12"/>
      <rect x="-5" width="48" height="88" rx="20" fill="#121228" stroke="#787f99" stroke-width="2"/>
      <rect x="-7" y="-7" width="52" height="50" rx="18" fill="#323548"/>
      <path d="M-1 40H39" stroke="#ff6954" stroke-width="5"/>
      <path d="M-14 40v19a33 30 0 0 0 66 0V40" fill="none" stroke="#131428" stroke-width="6"/>
      <path d="M4 50v17" stroke="#9fa8bb" stroke-width="4"/>
    </g>
    <circle cx="35" cy="34" r="8" fill="#ff493c" stroke="#fff" stroke-width="2"/>`;
  const broadcast = `
    <rect width="360" height="244" fill="#081834"/>
    <path d="M0 160L334 0H360V150L0 230Z" fill="#184679"/><path d="M0 105L350 0M0 115L360 7" stroke="#348ab6" stroke-width="2"/>
    <g transform="translate(99 109) rotate(-18)"><g data-part="world"><use href="#suCut-globe"/></g>
      <ellipse rx="143" ry="35" fill="none" stroke="#fff" stroke-width="3" opacity=".7"/></g>
    <g transform="translate(173 29) rotate(4)"><g data-part="source">
      <rect x="7" width="165" height="175" fill="#072346" opacity=".55"/>
      <rect width="166" height="171" fill="#f7f7f2"/>
      <text x="13" y="30" fill="#122139" font-size="23" font-weight="900">更新公告</text>
      <path d="M14 40H151" stroke="#1a2230" stroke-width="3"/>
      <path d="M14 53h131M14 63h99M14 113h136M14 123h127" stroke="#b2bac3" stroke-width="5"/>
      <path data-part="highlight" d="M11 88H151" stroke="#ffe04f" stroke-width="29"/>
      <text x="15" y="96" font-size="22" font-weight="850" fill="#0f1829">自动识别停顿</text>
    </g></g>
    <g data-part="headline">
      <path d="M0 133H114L97 169H0Z" fill="#e10122"/><text x="18" y="161" font-size="27" font-weight="950" fill="white" letter-spacing="4">快讯</text>
      <path d="M0 169H360V224H0Z" fill="white"/><text x="180" text-anchor="middle" y="210" font-weight="900" font-size="40" fill="#10182c">AI 剪辑功能更新</text>
      <path d="M0 224h360v20H0Z" fill="#d60726"/><path d="M0 236h360" stroke="#ff7c7c" stroke-width="2"/>
    </g>`;
  const editClip = `
    <rect width="178" height="72" rx="5" fill="#3c97ff"/>
    ${repeat(3,i => `<use href="#suCut-still" transform="translate(${3 + 58*i} 4) scale(.85 1.35)"/>`)}
    <rect y="78" width="178" height="60" rx="5" fill="#134d4d"/>
    <use href="#su-plot-wave" color="#66f7c4" transform="translate(8 107) scale(1.65 1.09)"/>`;
  const tutorial = `
    <rect width="360" height="244" fill="#101925"/>
    <path d="M0 43H360" stroke="#344252" stroke-width="2"/>
    <rect x="11" y="7" width="42" height="30" rx="5" fill="#66f7c4"/>
    <g font-size="24" font-weight="800">
      <g data-part="step1"><text x="17" y="31" fill="#0b2329">01</text><text x="65" y="31" fill="#f9fcff">框选停顿</text></g>
      <g data-part="step2" opacity="0"><text x="17" y="31" fill="#0b2329">02</text><text x="65" y="31" fill="#f9fcff">删除空白</text></g>
      <g data-part="step3" opacity="0"><text x="17" y="31" fill="#0b2329">03</text><text x="65" y="31" fill="#f9fcff">回放接缝</text></g>
    </g>
    <path d="M0 58H360" stroke="#7e96ab" stroke-width="10" stroke-dasharray="2 10"/><path d="M0 57H360" stroke="#a6b4c5" stroke-width="17" stroke-dasharray="2 58"/>
    <g transform="translate(-47 73)">${editClip}</g>
    <g data-part="cutRight"><g transform="translate(234 73)">${editClip}</g><g transform="translate(416 73)">${editClip}</g></g>
    <g data-part="selection">
      <rect x="134" y="71" width="97" height="142" rx="5" stroke="#ffc71f" stroke-width="6" fill="#ffbe17" fill-opacity=".13"/>
      <path d="M134 117v46m97-46v46" stroke="#ffca10" stroke-width="14" stroke-linecap="round"/>
      <path d="M145 180h74" stroke="#ffe499" stroke-width="4" stroke-dasharray="4 3"/>
      <g fill="none" stroke="#ffd530" stroke-width="6" stroke-linecap="round"><circle cx="165" cy="113" r="9"/><circle cx="165" cy="145" r="9"/><path d="M172 119l33 25m-33-4 33-26"/></g>
    </g>
    <g data-part="playhead" opacity="0"><path d="M129 53v174" stroke="#ff4c55" stroke-width="4"/><path d="M118 46h22v14l-11 9-11-9Z" fill="#ff4c55"/></g>
    <g data-part="mouse"><use href="#su-plot-pointer" transform="translate(212 154) scale(1.84)"/></g>`;
  const product = `
    <rect width="360" height="244" fill="url(#suCut-stage)"/>
    <path d="M0 200Q180 172 360 198V244H0Z" fill="url(#suCut-floor)"/>
    <path d="M-25 174Q104 130 381 74M-46 193Q155 128 375 84" stroke="#eee1ff" stroke-width="2" opacity=".6" fill="none"/>
    <ellipse cx="183" cy="212" rx="148" ry="15" fill="#210d52" opacity=".56"/>
    <g data-part="device">
      <g transform="matrix(.96 -.069 .03 .97 50 52)">
        <rect width="269" height="153" rx="9" fill="#0a0714" stroke="url(#suCut-chrome)" stroke-width="4"/>
        <rect x="7" y="7" width="255" height="138" rx="3" fill="#171828"/>
        <path d="M7 16H262M7 95H262" stroke="#444059" stroke-width="2"/>
        <circle cx="13" cy="12" r="2" fill="#ff777e"/><circle cx="20" cy="12" r="2" fill="#ffd759"/><circle cx="27" cy="12" r="2" fill="#54d07f"/>
        <rect x="14" y="23" width="239" height="66" rx="3" fill="url(#suCut-silk)"/>
        <path d="M14 28Q82 116 253 31V89H14Z" fill="#6430dc"/>
        <path d="M14 59Q117 8 253 71V89H14Z" fill="#2c0e8f"/>
        <path d="M14 77Q201 105 253 39V89H14Z" fill="url(#suCut-silk)"/>
        <g data-part="benefit">
          <text x="133" y="71" text-anchor="middle" font-weight="900" font-size="42" fill="#240a69">一键粗剪</text>
          <text x="133" y="68" text-anchor="middle" font-weight="900" font-size="42" fill="white">一键粗剪</text>
        </g>
        <g data-part="rail">
          ${repeat(7,i=>`<rect x="${14+i*35}" y="100" width="32" height="23" fill="${["#ed5e9a","#9158ff","#6389ff"][i%3]}" rx="2"/><path d="M${25+i*35} 105l11 6-11 6Z" fill="#fff" opacity=".76"/>`)}
          <path d="M14 133h237" stroke="#00c8ce" stroke-width="10"/>
          <use href="#su-plot-wave" color="white" transform="translate(18 133) scale(2.3 .2)"/>
          <path d="M110 93v49" stroke="white" stroke-width="2"/>
        </g>
      </g>
      <path d="M55 200L313 182 352 204 22 230Z" fill="url(#suCut-chrome)"/>
      <path d="M52 207L312 188 331 202 41 224Z" fill="url(#suCut-keys)"/>
      <path d="M21 228L352 202Q352 211 340 213L33 238Q20 237 21 228" fill="url(#suCut-chrome)"/>
      <path d="M152 218L222 212" stroke="#494661" stroke-width="5"/>
    </g>
    <use href="#su-plot-spark" transform="translate(51 55) scale(1.26)" color="white"/>
    <use href="#su-plot-spark" transform="translate(324 175) scale(.77)" color="white"/>`;
  const stripes = repeat(5,i=>`<path d="M${i*41} 0h21l18 25h-21Z" fill="#fffcf4"/>`);
  const director = `
    <rect width="360" height="244" fill="url(#suCut-warm)"/>
    <path d="M-8 53L192 244H104L-15 122M-12 19L291 244H256Z" fill="#fff2c6" opacity=".5"/>
    <g data-part="slate"><g transform="translate(64 73) rotate(-7)">
      <rect x="7" y="8" width="205" height="129" rx="9" fill="#81411c" opacity=".35"/>
      <rect width="205" height="127" rx="7" fill="url(#suCut-slate)"/>
      <g transform="translate(205 0) scale(-1 1)">${stripes}</g>
      <g data-part="clap"><g transform="translate(0 -26)"><rect width="205" height="26" rx="4" fill="#161627"/>${stripes}</g></g>
      <path d="M-4-15h18l21 42H-5Z" fill="#171725"/><circle cx="6" cy="-7" r="4" fill="white"/><circle cx="6" cy="16" r="4" fill="#ddd"/>
      <path d="M16 39H188M16 106H188" stroke="#77737e" stroke-width="2"/>
      <text x="61" y="96" font-size="66" fill="white" font-weight="950">AI</text>
      <use href="#su-plot-spark" transform="translate(151 76) scale(.94)" color="#ffd23c"/>
      <use href="#su-plot-spark" transform="translate(173 57) scale(.48)" color="#ffd23c"/>
    </g></g>
    <g data-part="filmstrip" transform="translate(0 0)">
      <path d="M0 168H360V244H0Z" fill="#202131"/>
      <path d="M0 173H360M0 239H360" stroke="#ffecbe" stroke-width="5" stroke-dasharray="9 7"/>
      <g data-part="shot1">${frame(10,179,83,55,host)}</g>
      <g data-part="shot2"><use href="#su-plot-filmcut" x="96" y="179" width="83" height="55"/></g>
      <g data-part="shot3">${frame(182,179,83,55,tutorial)}</g>
      <g data-part="shot4">${frame(268,179,83,55,product)}</g>
    </g>`;
  const images = {
    mix: director, host, news: broadcast, screenShot: tutorial, hero: product,
    filmcut: '<use href="#su-plot-filmcut" width="360" height="244"/>',
  };
  const picture = (key, label) =>
    `<svg viewBox="0 0 360 244" class="strategyArt" data-scene="${key}" role="img" aria-label="${label}">${images[key]}</svg>`;

  // Play a single silent example. Never touch project assets or the renderer.
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  function play(svg) {
    if (reduced.matches || !svg?.animate) return;
    const animate = (part, frames, duration, delay = 0, origin = "0 0") => {
      const el = svg.querySelector('[data-part="' + part + '"]');
      if (!el) return;
      el.getAnimations().forEach(animation => animation.cancel());
      el.style.transformOrigin = origin;
      el.animate(frames, {duration, delay, fill: "backwards", easing: "ease-in-out"});
    };
    const move = (part, transforms, ...args) =>
      animate(part, transforms.map(transform => ({transform})), ...args);
    const show = (part, start, end) =>
      animate(part, [{opacity: 0},{opacity: 1, offset:.05},{opacity:1,offset:.95},{opacity:0}], end-start, start);
    switch (svg.dataset.scene) {
      case "mix":
        move("clap", ["rotate(-12deg)", "rotate(-15deg)", "rotate(0deg)", "rotate(-12deg)"], 820, 0, "6px -7px");
        for (let i = 0; i < 4; i++)
          animate("shot" + (i+1), [{transform:"translate(100px,25px)",opacity:0}, {transform:"none",opacity:1}], 480, 490 + i*285);
        break;
      case "host":
        move("speaker", ["none","scale(1.08)","scale(1.08)","none"], 2620, 0, "223px 95px");
        move("quote", ["scale(.01)","scale(1.1)","scale(1)"], 480, 370, "69px 70px");
        break;
      case "news":
        move("world", ["rotate(-24deg)", "rotate(0deg)"], 1900);
        move("source", ["translateY(-194px)","translateY(0)"], 520, 50);
        move("highlight", ["scaleX(0)","scaleX(1)"], 420, 680);
        move("headline", ["translateX(-360px)","none"], 410, 1120);
        break;
      case "screenShot":
        move("mouse", ["translate(87px,39px)","translate(-65px,-49px)","none","scale(.84)","none"], 1520, 0, "212px 154px");
        animate("selection", [
          {transform:"scaleX(0)"}, {transform:"none",offset:.14}, {opacity:1,offset:.31},
          {opacity:0,offset:.34},{opacity:0,offset:.94},{opacity:1}
        ], 2660, 435, "134px 71px");
        animate("step1", [{opacity:1},{opacity:0,offset:.04},{opacity:0,offset:.96},{opacity:1}],2200,880);
        show("step2", 950, 1910);
        show("step3", 1920, 3020);
        animate("cutRight", [{transform:"none"}, {transform:"translateX(-100px)",offset:.18},
          {transform:"translateX(-100px)",offset:.93}, {transform:"none"}],1750,1320);
        animate("playhead", [{opacity:0,transform:"translateX(-97px)"},{opacity:1,offset:.1},
          {opacity:1,offset:.9},{opacity:0,transform:"translateX(140px)"}], 1080,1860);
        break;
      case "filmcut":
        svg.querySelector("use").style.transformOrigin = "center";
        svg.querySelector("use").animate([{transform:"scale(1)"},{transform:"scale(1.16)"},{transform:"scale(1)"}], {duration:1750, easing:"ease-in-out"});
        break;
      case "hero":
        move("device", ["translateY(70px) scale(.52) rotate(-10deg)", "scale(.97)", "scale(1.08)", "scale(1.08)", "none"], 2890, 0, "180px 140px");
        move("rail", ["translateY(35px) scaleX(.3)","none"], 490,520,"133px 120px");
        move("benefit", ["scale(.1)", "scale(1.18)", "none"], 550, 995, "132px 52px");
        break;
    }
  }


  const ai = {
    name: "智能导演", key: "mix", focus: "AI 自主设计全片",
    direction: "AI 根据视频内容自主设计镜头，灵活组合真人出镜、动画演绎、素材展示和操作演示，安排全片节奏。",
  };
  const speaker = {
    name: "口播", key: "host", focus: "突出人物与观点",
    direction: "以人物为视觉核心，通过镜头调度、重点花字、动态贴片和辅助动画强化表达，保留人物的感染力。",
  };
  const news = {
    name: "资讯", key: "news", focus: "突出信息与事实",
    direction: "以信息和事实为核心，通过原文引用、素材穿插、数据可视化和事件脉络演绎，帮助观众快速理解信息。",
  };
  const story = {
    name: "视觉叙事", key: "filmcut", focus: "突出场景与变化",
    direction: "让观众跟着镜头看一件事如何发生。用场景切换、动作衔接和细节特写，把抽象的原理变成看得见的过程。",
  };
  const operate = {
    name: "实操", key: "screenShot", focus: "突出步骤与过程",
    direction: "以操作过程为视觉核心，通过局部放大、操作指引、步骤标注和结果对比，让观众看得清、跟得上、学得会。",
  };
  const promo = {
    name: "产品展示", key: "hero", focus: "突出产品与卖点",
    direction: "以产品为视觉核心，通过电影感运镜、空间动效、功能特写和节奏化转场，突出产品价值与视觉吸引力。",
  };
  const contentTypes = [ai, speaker, news, operate, promo];
  const strategies = [
    ai, { ...speaker, name: "人物主导" }, story,
    { ...operate, name: "演示主导" }, { ...promo, name: "商业宣传" },
  ];
  const icon = (d) =>
    `<svg class="strategyIcon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="${d}"/></svg>`;
  const tick =
    '<span class="strategyTick">' + icon("M5 12l5 5L20 7") + "</span>";
  const compare = icon("M3 4h7v16H3zM14 4h7v16h-7z");
  const tip = document.createElement("div");
  tip.className = "strategyFloat";
  tip.hidden = true;
  tip.setAttribute("aria-hidden", "true");
  document.body.insertAdjacentHTML("beforeend", defs);
  document.body.append(tip);
  let delay;
  function hide() {
    clearTimeout(delay);
    tip.hidden = true;
  }
  function reveal(button, { name, key, focus, direction }) {
    clearTimeout(delay);
    delay = setTimeout(
      () => {
        if (
          !button.isConnected ||
          button.disabled ||
          document.querySelector("dialog[open]")
        )
          return;
        tip.innerHTML =
          picture(key, name) +
          `<h3>${name}　<small>${focus}</small></h3><p>${direction}</p>`;
        tip.hidden = false;
        play(tip.querySelector(".strategyArt"));
        const r = button.getBoundingClientRect(),
          w = tip.offsetWidth,
          h = tip.offsetHeight;
        const center = r.left + r.width / 2,
          left = Math.max(14, Math.min(innerWidth - w - 18, center - w / 2));
        const above = r.bottom + h + 20 > innerHeight && r.top > h + 20;
        if (!above && r.bottom + h + 20 > innerHeight) {
          hide();
          play(button.querySelector(".strategyArt"));
          return;
        }
        tip.classList.toggle("above", above);
        tip.style.setProperty("--pin", center - left + "px");
        tip.style.left = left + "px";
        tip.style.top = (above ? r.top - h - 12 : r.bottom + 12) + "px";
      },
      tip.hidden ? 370 : 55,
    );
  }
  window.addEventListener("resize", hide);
  window.addEventListener("scroll", hide, true);
  window.addEventListener("blur", hide);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide();
  });

  function cards(grid, rows, selected, detail, change) {
    grid.innerHTML = rows
      .map(({ name, key, focus, direction }) =>
        `<button type="button" class="strategyCard" role="radio" aria-label="${name}，${focus}，${direction}">
          ${picture(key, name)}${tick}
          ${detail
            ? `<span class="strategyCopy"><strong>${name}</strong><small>${focus}</small><span>${direction}</span></span>`
            : `<span class="strategyName">${name}</span><span class="strategyFocus">${focus}</span>`}
        </button>`,
      )
      .join("");
    const buttons = Array.from(grid.children);
    const mark = (i) =>
      buttons.forEach((b, j) => {
        b.setAttribute("aria-checked", i === j);
        b.tabIndex = i === j ? 0 : -1;
      });
    mark(selected);
    buttons.forEach((b, i) => {
      b.onclick = () => {
        hide();
        mark(i);
        change(i);
      };
      b.onkeydown = (e) => {
        const step = {
          ArrowRight: 1,
          ArrowLeft: -1,
          ArrowDown: 1,
          ArrowUp: -1,
        }[e.key];
        if (!step) return;
        e.preventDefault();
        const target = buttons[(i + step + buttons.length) % buttons.length];
        target.focus();
        target.click();
      };
      if (detail) {
        const preview = () => play(b.querySelector(".strategyArt"));
        b.onpointerenter = e => { if (e.pointerType === "mouse") preview(); };
        b.onfocus = () => { if (b.matches(":focus-visible")) preview(); };
      } else {
        b.onpointerenter = (e) => {
          if (e.pointerType === "mouse") reveal(b, rows[i]);
        };
        b.onfocus = () => {
          if (b.matches(":focus-visible")) reveal(b, rows[i]);
        };
        b.onblur = hide;
      }
    });
    if (!detail) grid.onpointerleave = hide;
    return mark;
  }

  function mount(
    container,
    { legacy = false, value, onChange, onMode, modal, close, solo = false },
  ) {
    hide();
    const rows = (legacy ? contentTypes : strategies).map(row => ({ ...row }));
    if (solo) {
      const host = rows.find(row => row.key === "host");
      host.focus = "突出声音与观点";
      host.direction = "跟随旁白节奏，用动效文字、图解和素材突出观点。只有音频时不添加虚构人物。";
      rows[0].direction = "AI 根据旁白内容和语气安排全片节奏，在素材展示、动画演绎和操作演示之间切换。";
    }
    let current = Math.max(
      0,
      rows.findIndex(row => row.name === value),
    );
    const title = legacy ? "内容类型" : "包装策略";
    container.className = "strategyPicker";
    container.innerHTML = `<div class="strategyHeading"><h2>${title}${onMode ? icon("M6 9l6 6 6-6") + `<select aria-label="选择按包装策略或内容类型编排"><option value="strategy">包装策略</option><option value="category">内容类型</option></select>` : ""}</h2>
 <button class="strategyCompare" type="button" aria-haspopup="dialog">${compare}看图对比</button></div>
 <div class="strategyGrid" role="radiogroup" aria-label="${title}"></div>`;
    if (onMode) {
      const mode = container.querySelector("select");
      mode.value = legacy ? "category" : "strategy";
      mode.onchange = () => {
        onMode(mode.value === "category");
        container.querySelector("select")?.focus({ preventScroll: true });
      };
    }
    const apply = (i) => {
      current = i;
      onChange(rows[i].name);
    };
    const mark = cards(
      container.querySelector(".strategyGrid"),
      rows,
      current,
      false,
      apply,
    );
    container.querySelector(".strategyCompare").onclick = () => {
      hide();
      let draft = current;
      modal(`<section class="strategyDialog">
     <h2 id="strategyTitle">${legacy ? "五种内容类型怎么选？" : "同一个选题，五种剪法"}</h2>
     <p>用 AI 剪掉口播中的长停顿，看看五种包装方向各自突出什么。</p>
     <div class="strategyGrid" role="radiogroup" aria-labelledby="strategyTitle"></div>
     <div class="strategyFoot"><small>${reduced.matches ? "示例仅说明镜头安排，实际画面会根据你的素材设计。" : "悬停看镜头变化。实际画面会根据你的素材设计。"}</small><button type="button" class="outline">取消</button><button type="button" class="primary"></button></div></section>`);
      const panel = document.querySelector("#modal .strategyDialog"),
        dialog = panel.closest("dialog");
      const use = panel.querySelector(".primary");
      const pick = (i) => {
        draft = i;
        use.textContent = "选用「" + rows[i].name + "」";
      };
      cards(panel.querySelector(".strategyGrid"), rows, current, true, pick);
      pick(current);
      dialog.setAttribute("aria-labelledby", "strategyTitle");
      const outside = (e) => {
        if (e.target === dialog) {
          const r = dialog.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            close();
        }
      };
      dialog.addEventListener("click", outside);
      dialog.addEventListener(
        "close",
        () => {
          dialog.removeEventListener("click", outside);
          dialog.removeAttribute("aria-labelledby");
        },
        { once: true },
      );
      panel.querySelector(".outline").onclick = close;
      use.onclick = () => {
        if (container.isConnected) {
          mark(draft);
          apply(draft);
        }
        close();
      };
      panel
        .querySelector('[aria-checked="true"]')
        .focus({ preventScroll: true });
    };
  }
  return { mount };
})();
