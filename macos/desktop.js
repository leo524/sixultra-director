// The desktop shell alone loads this file. Keep its dialog independent of the editor.
(() => {
  const q=(s,r=document)=>r.querySelector(s);
  const api=async body=>{
    // Only time out status reads. A submitted action must never be replayed.
    const controller=new AbortController();
    const timer=body?null:setTimeout(()=>controller.abort(),8000);
    try {
      const res=await fetch('/desktop',body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store',signal:controller.signal});
      const data=await res.json();
      if(!res.ok)throw Object.assign(Error(data.error),{rejected:res.status===409});
      return data;
    }finally{clearTimeout(timer)}
  };
  const escape=v=>String(v||'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
  const docs={codex:'https://developers.openai.com/codex/cli/',buddy:'https://www.codebuddy.cn/docs/cli/installation'};
  const glyphs={
    codex:'<path d="m6 8 5 4-5 4m7 0h5"/><rect x="2" y="3.5" width="20" height="17" rx="5"/>',
    buddy:'<path d="M5 18.5H3V9a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-7l-5 3zM9 10v2m6-2v2M12 5V2"/>',
    refresh:'<path d="M3 11a9 9 0 0 1 15-6l3 3m0-6v6h-6m6 5A9 9 0 0 1 6 19l-3-3m0 6v-6h6"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    arrow:'<path d="M6 9l6 6 6-6"/>',
    cross:'<path d="m6 6 12 12M6 18 18 6"/>',
  };
  const svg=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+glyphs[k]+'</svg>';
  const entry=document.createElement('button');
  entry.id='agentEntry';entry.type='button';entry.title='管理 AI 助手  ⌘,';
  q('.workspaceLinks').replaceChildren(entry);
  const panel=document.createElement('dialog');
  panel.id='agentDialog';
  panel.setAttribute('aria-labelledby','agentTitle');
  document.body.append(panel);
  let state, last, failure='', selected='', confirmOp='', busy=false, auto=true, asked='';
  const feedback=document.createElement('button');
  feedback.id='agentNotice';feedback.hidden=true;document.body.append(feedback);
  function show(){
    if(!panel.open)panel.showModal();
    auto=false;feedback.hidden=true;render();
  }
  window.sixAgents=show; entry.onclick=feedback.onclick=show;
  function needsConnection(e){
    if(!failure && state?.active && !state.busy)return;
    e.preventDefault();
    e.stopImmediatePropagation();
    show();
  }
  document.addEventListener('click',e=>{
    if(e.target.closest('#generate,#confirmCut,#retryCut,#packageCut,#makeCover,#sample,[data-study],[data-act=retryRelay],[data-act=choose],[data-act=approve],[data-act=submitIdeas],[data-act=submitReview],[data-act=submitBoard]'))needsConnection(e);
  },true);
  document.addEventListener('submit',e=>{if(e.target.id==='coverForm')needsConnection(e)},true);
  const close=()=>{panel.close();confirmOp='';selected='';};
  panel.addEventListener('close',()=>{confirmOp='';selected='';});
  panel.addEventListener('cancel',e=>{if(state?.ask)e.preventDefault()});
  const btn=(op,title,cls='',key='')=>'<button type="button" class="'+cls+'" data-op="'+op+'" data-key="'+key+'">'+title+'</button>';
  function render(){
    if(failure){
      entry.dataset.kind='idle';
      entry.textContent='正在重连…';
      if(panel.open)panel.innerHTML='<section class="agentBody"><h2 id="agentTitle">正在恢复工作台连接</h2><p>'+escape(failure)+'</p><div class="agentFoot">'+btn('close','返回')+btn('retry','立即重试','primary')+'</div></section>';
      return;
    }
    if(!state){panel.innerHTML='<section class="agentBody"><h2 id="agentTitle">正在检测 AI 助手…</h2></section>';return}
    const {active,tools,notice,ask,result,message}=state;
    const running=state.busy.startsWith('task:');
    const pending=!!state.busy&&!running;
    const pct = state.progress?.percent;
    const amount = pct == null ? "已暂停" : (state.progress.estimated ? "预估 " : "")+pct+"%";
    const meter = running && state.progress ? " · "+amount : "";
    entry.dataset.kind=running?'working':active?'ready':'idle';
    entry.innerHTML='<i></i>'+escape(ask?'等待授权':running?'处理中'+meter:active?.name||'连接 AI 助手')+svg('arrow');
    if(!panel.open)return;
    let content;
    if(ask){
      content='<h2 id="agentTitle">允许这次操作？</h2><p>WorkBuddy 请求执行以下操作，确认内容和路径后再继续。</p><b>'+escape(ask.title)+'</b><pre>'+escape(ask.detail)+'</pre><div class="agentFoot">'+btn('deny','拒绝')+btn('allow','仅允许本次','primary')+'</div>';
    }else if(running){
      content='<h2 id="agentTitle">'+escape(active?.name)+' 正在处理'+escape(meter)+'</h2><p>'+escape(state.progress?.label)+'</p><p>进度会同步到项目页。关闭此面板不会中断任务。</p>'+(message?'<pre>'+escape(message)+'</pre>':'')+'<div class="agentFoot">'+btn('cancel','停止任务','agentLink')+btn('close','返回工作台','primary')+'</div>';
    }else if(confirmOp){
      const t=tools.find(x=>x.id===selected);
      const install=confirmOp==='install';
      content='<h2 id="agentTitle">'+(install?'安装连接组件':'连接 ' +t.name)+'</h2>'+
        (install?'<p>将通过 npm 下载官方 '+(selected==='buddy'?'WorkBuddy Code':'Codex')+' 命令行组件，仅安装到 SixUltra 的本机目录。不修改全局安装。</p>':
        '<p>SixUltra 将调用本机 '+t.name+'，让助手读取项目素材、编写动效并执行剪辑命令。助手可以按其权限访问本机文件。</p><p>验证连接不使用模型。提交任务时，必要的内容可能发送给该服务商，使用你在官方组件登录的账号和额度。</p><code>'+escape(t.path)+'</code>')+
        (!install?'<p>'+(selected==='codex'?'粗剪优先使用本机 ChatGPT 应用内的 Codex 听音，需用 ChatGPT 账号登录。':'粗剪需要 WorkBuddy 的音频输入支持。')+'无法听音时会暂停。</p>':'')+
        '<div class="agentFoot">'+btn('back','返回')+btn('confirm',install?'确认安装':'授权并验证','primary')+'</div>';
    }else{
      const none=!tools.some(t=>t.path);
      content='<div class="agentHead"><img src="/wordmark.svg" alt="SixUltra">'+btn('scan',svg('refresh')+'重新检测','agentLink')+'</div>'+
        '<h2 id="agentTitle">'+(active?'管理 AI 助手':'连接本机 AI 助手')+'</h2>'+
        '<p>'+(active?'后续任务将交给 '+active.name+'。可以随时切换或断开。':none?'安装下方任意一个命令行组件，在官方页面登录后，回到这里验证连接。':'用自己的账号处理粗剪和特效包装。连接时只检查登录状态。')+'</p>'+
        '<div class="agentList">'+tools.map(t=>{
          const on=active?.id===t.id, working=state.busy.endsWith(':'+t.id), wb=t.id==='buddy';
          const desc=working?(state.busy.startsWith('install')?'正在安装连接组件…':'正在验证登录状态…'):on?active.mode:
            t.path?'已找到命令行组件':t.app?'已安装桌面版，还需命令行组件':'未检测到命令行组件';
          return '<div class="agentRow '+(on?'on':'')+'"><i>'+svg(t.id)+'</i><div><b>'+t.name+'</b><span>'+desc+'</span></div><div class="agentButtons">'+
            (working?'<em></em>':on?btn('disconnect','断开','agentLink'):t.path?
            btn('login','登录','agentLink',t.id)+btn('connect',selected===t.id?'重新验证':'连接','agentConnect',t.id):
            '<a href="'+docs[t.id]+'" target="_blank">指南 ↗</a>'+(state.npm?btn('install','安装组件','agentInstall',t.id):''))+
            '</div></div>';
        }).join('')+'</div>'+
        (!state.npm&&tools.some(t=>!t.path)?'<p>没有 npm？可按官方指南安装，或先<a href="https://nodejs.org/zh-cn/download" target="_blank">安装 Node.js</a>。</p>':'')+
        (!state.media?'<p>处理视频还需要 <a href="https://ffmpeg.org/download.html" target="_blank">FFmpeg 和 FFprobe</a>，请安装后重新打开应用。</p>':'')+
        (!state.node?'<p>生成动效还需要 <a href="https://nodejs.org/zh-cn/download" target="_blank">Node.js</a>。</p>':'')+
        (notice?'<div class="agentInfo" role="status">'+escape(notice)+'</div>':'')+
        (result?'<details class="agentResult" open><summary>'+escape(result)+'</summary>'+(message?'<pre>'+escape(message)+'</pre>':'')+'</details>':'')+
        '<div class="agentFoot"><small>账号登录由官方组件处理</small>'+btn('close',active?'进入工作台':'暂不连接，先浏览',active?'primary':'agentLink')+'</div>';
    }
    panel.innerHTML='<section class="agentBody">'+(!ask?btn('close',svg('cross'),'agentX'):'')+content+'</section>';
    q('.agentX',panel)?.setAttribute('aria-label','关闭');
    if(pending)panel.querySelectorAll('button:not([data-op=close])').forEach(b=>b.disabled=true);
  }
  async function update(body){
    if(busy)return;
    busy=true;
    try{
      const before=state?.busy;
      state=await api(body);
      failure='';
      window.webkit?.messageHandlers?.activity?.postMessage(!!state.busy || !!q('#packageCut[aria-busy]'));
      if(body?.op==='disconnect')selected='';
      if(state.busy?.startsWith('task:'))feedback.hidden=true;
      if(before?.startsWith('task:') && !state.busy && !panel.open) {
        feedback.hidden=false;feedback.textContent=state.result||'本轮任务已结束，查看详情';
      }
      if(state.ask && asked!==state.ask.id){asked=state.ask.id;show()}
      if(auto&&!state.busy){auto=false;if(!state.active&&!sessionStorage.getItem('assistantSeen')){sessionStorage.setItem('assistantSeen','1');show()}}
      const next=JSON.stringify(state);
      if(body||next!==last)render(); last=next;
    }catch(e){
      if(e.rejected){
        feedback.hidden=false;
        feedback.textContent=e.message;
        if(panel.open)render();
        return;
      }
      // The recovered state can be byte-identical to the previous receipt.
      last=undefined;
      failure=e.name==='AbortError'?'本地服务响应超时，正在自动重试。':e.message || '暂时无法同步助手状态。';
      render();
    }finally{busy=false}
  }
  panel.onclick=e=>{
    const target=e.target.closest('[data-op]');
    if(!target)return;
    const {op,key}=target.dataset;
    if(op==='close')return close();
    if(op==='retry')return update();
    if(op==='back'){confirmOp='';return render()}
    if(busy)return;
    if(key)selected=key;
    if(op==='install'||op==='connect'){confirmOp=op;return render()}
    if(op==='confirm'){const action=confirmOp;confirmOp='';return update({op:action,key:selected})}
    if(op==='cancel'){
      if(confirm('停止本轮处理？已生成的文件会保留。'))update({op,job:state.busy.split(':')[1]});
    }else if(['allow','deny'].includes(op))update({op:'permission',id:state.ask.id,allow:op==='allow'});
    else update({op,key});
  };
  update();setInterval(()=>update(),1500);
})();
