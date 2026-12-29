"""Assemble a separate UI for the Mac build. Browser distribution is unchanged."""
from pathlib import Path
import sys
root=Path(sys.argv[1])
ui=root/"assets/review-ui"
skill=root/"SKILL.md"
skill.write_text(skill.read_text().replace("「确认粗剪」发送到原对话","「确认粗剪」发送给所选助手，强制听原声与剪后音频"))
for name in ['studio.html','index.html','studio.js','app.js','tools.js','handoff.js']:
    f=ui/name
    s=f.read_text()
    if name.endswith('html'):
        s=s.replace('</body>','<script src="/desktop.js"></script></body>').replace('</head>','<link rel="stylesheet" href="/desktop.css"></head>')
        if '/desktop.css' not in s:
            s=s.replace('<body>', '<link rel="stylesheet" href="/desktop.css"><body>')
    for a,b in [
        ('确认后自动发送到原对话，由大模型粗剪并复核。','确认后会将原声、转写和剪后音频分段发送给所选助手，使用该账号额度。'),
        ('无需重新上传或转写。助手将听原声、复听剪后接缝，通过后生成草稿。','沿用已有转写。继续会将原声和剪后音频重新发给所选助手复听，使用该账号额度。'),
        ('视频已保留。重试只发送这次粗剪任务，无需重新上传。','视频已保留。重试会将原声和剪后音频发给所选助手，使用该账号额度。'),
        ('暂未连接到原对话。请检查工作台连接后重试。','助手未连接或正忙。请在顶部检查连接后重试。'),
        ('可以回到启动工作台的对话查看队列，无需复制指令或重复提交。','可在顶部的 AI 助手中查看任务状态。'),
        ('启动工作台的对话','已连接的 AI 助手'),('当前对话的大模型','你选择的 AI 助手'),
        ('等待对话接手','等待助手接手'),('原对话队列','助手状态'),('原对话','助手'),
        ('发送到对话','发送给助手'),('对话模型','AI 助手'),('你选择的 AI 助手通读口播','你选择的 AI 助手听原声、读字幕'),('留在对话中','留在助手记录中'),
        ('发送失败，请重试。已保存的内容不会丢失。','助手未完成任务，可在顶部查看详情后重试。')]:
        s=s.replace(a,b)
    f.write_text(s)
render=root/"scripts/render.mjs"
render.write_text(render.read_text().replace('createRequire(resolve("package.json"))','createRequire(import.meta.url)').replace('browser = await chromium.launch();','browser = await chromium.launch().catch(() => chromium.launch({channel:"chrome"}));'))
