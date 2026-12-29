# SixUltra · Mac 本地预览版

这版使用 macOS 原生窗口和 WebKit，启动时自动运行仅限本机的工作台服务。无需先启动网页或打开聊天窗口。适用于 Apple Silicon，构建目标为 macOS 13 及以上。本地签名，未公证。

## 从源码构建 0.1.10

请使用 v0.3.0 仓库完整源码。`.skill` 和同名 ZIP 供 Web 工作台使用，均不含 Mac 构建目录。准备好 Xcode 命令行工具、uv、Node.js、npm 和 FFmpeg。在独立工作目录中解压或克隆仓库，再从仓库根目录执行以下命令。依赖会放在仓库的上一级目录。

```sh
uv python install 3.12
uv venv --managed-python --python 3.12 ../.venv-director
uv pip install --python ../.venv-director/bin/python -r requirements.txt
npm install --prefix ../sixultra-studio --no-save playwright
../sixultra-studio/node_modules/.bin/playwright install chromium
bash macos/build.sh "$HOME/Applications/SixUltra.app"
```

若同级目录已有符合条件的环境，请复用。构建脚本要求输出路径尚不存在，更新时请指定新路径。构建会复制上述 Python 环境的依赖，请使用专用环境，避免混入无关文件。

## 第一次打开

1. 执行 `open ~/Applications/SixUltra.app` 或在访达中双击应用。可以先浏览，无需授权。
2. 在「连接本机 AI 助手」中选择 Codex 或 WorkBuddy。点「连接」，核对命令行路径和授权说明，点「授权并验证」。
3. 未登录时点「登录」，在官方命令行或浏览器完成登录，返回后点「重新验证」。没有检测到命令行时，可查看官方指南，或在有 npm 的电脑上点「安装组件」。安装只写入应用支持目录及 npm 自身的缓存。
4. 在右上角或按 ⌘, 切换、断开助手或查看当前任务。断开会清除工作台的选择，保留官方账号的登录状态。工作台只记录所选组件及路径，下次打开会复核。
5. 选择素材并确认当前环节后才发送任务。每次执行一个任务。WorkBuddy 请求权限时，请核对命令和路径，再决定是否只允许这一次。任务进行中保持应用开启。

Codex 使用本机 codex exec，可以在 Codex 官方组件中选择 ChatGPT 登录。WorkBuddy 使用腾讯提供的 codebuddy 命令行和 ACP，只有桌面版时可能还需要安装命令行并登录。连接检测不会提交推理任务。实际项目内容可能发送给所选服务，消耗或费用由该账号的登录方式、套餐和服务商规则决定。没有独立计费和自动切换。第三方工具、生图、音乐、听音和剪映写入等能力取决于组件、权限和本机环境。草稿自动写入受限时使用草稿 ZIP 或导入按钮。

## 文件与环境

- 如果已有 `~/unclesix/output/sixultra-director`，使用原项目目录。否则使用 `~/Library/Application Support/SixUltra/Projects`。请避免同时在两个窗口提交同一项目。
- 选择记录和任务状态在 `~/Library/Application Support/SixUltra`。端口和会话随启动更新，不用复制地址。未提交的页面表单不会跨重启保存。
- 已随包提供 Python、粗剪依赖、Playwright、工作台和规则。视频处理依赖本机 FFmpeg、FFprobe、Node.js 和可用的 Playwright Chromium 或 Chrome。语音识别还需本机模型缓存或首次下载。首次在其他电脑使用请先检查依赖。
- 在该目录运行 `../.venv-director/bin/python -B -m unittest discover -s tests`。助手任务测试用临时的模拟命令行，不调用模型。

## 中断后的粗剪

粗剪结果页可点「进入特效包装」。自动带入工作台粗剪后的画面、原声和独立字幕，新建项目并提交创意提案。再次打开会沿用原项目。若已在剪映中改剪，请从特效包装页上传改剪后的视频与字幕。

若助手在转写后退出，打开该项目，点「从上次进度继续」。原文件和请求必须匹配，已生成的转写不会重复执行。客户端要求助手实际听取原声和剪后音频，复核通过才生成草稿。Codex 粗剪优先使用 ChatGPT.app 随附的 Codex App Server 和 ChatGPT 登录，WorkBuddy 需要支持音频输入的 ACP。无法听音时保留进度。确认粗剪后会将音频分段发给所选助手，使用该账号额度。

### 分镜与成片的取景
桌面端的静态分镜在本地用 FFmpeg、NumPy 和 Pillow 预览真人窗口。无需给助手额外的浏览器权限。小窗、上下分屏、羽化和出入窗过渡沿用同一套窗口参数、帧序号和余弦曲线。HTML 成片继续由原渲染引擎制作，静态预览图不作为成片图层。若实际渲染受限，请保留分镜并报告原因，禁止用分镜图代替动画。
