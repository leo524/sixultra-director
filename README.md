# SixUltra Director · 六叔视频导演

[下载 Web Skill v0.4.1](https://github.com/leo524/sixultra-director/releases/tag/v0.4.1) · [更新日志](CHANGELOG.md)

本仓库维护 SixUltra Director Skill 和本地 Web 工作台。可以从口播原片开始粗剪，也可以直接上传剪好的视频做包装。Mac 客户端从本版起单独维护，旧版源码保留在 [v0.3.0](https://github.com/leo524/sixultra-director/tree/v0.3.0/macos)。

特效包装可批量添加项目视频，拖动或用箭头调整顺序。「提案建议」中输入 @ 可引用任一项目视频或补充素材。图片、参考视频、音频、文件夹和全片 SRT 都从这里添加。普通音频用作参考，需替换原声时选择「添加全片配音」。未提供 SRT 时自动识别字幕。

| 入口 | 功能 |
| --- | --- |
| 视频粗剪 | 按顺序合并多段视频，补充剪辑要求，确认后交给助手复核，生成可编辑剪映草稿与 ZIP。完成后可直接进入包装 |
| 创意提案 | 上传建议和素材文件夹，查看两套各六张静态图 |
| 分镜设计 | 逐镜确认、批注、锁定和预演。可设置背景音乐、音效节奏及字幕。画面字幕默认关闭，独立 SRT 始终保留 |
| 成片审阅 | 统一提交修改、切换版本、下载 MP4、保存灵感模板 |
| 生成封面 | 支持 3:4、9:16 和 4:3，可选人物或素材为主，填写创意想法，分别上传多张植入素材和参考图片，用 @ 指定用途 |

提案建议、创意修改、分镜及审片的全片和逐镜意见可多选文件、拖入多个文件夹或粘贴素材。输入 `@` 按文件名或路径查找，选单份文件或整个文件夹，按上下键选择、回车插入。智能导演可引用灵感库。意见附件随「保存」关联到当前方案或镜头，最后统一提交。分镜的「补充素材」可单独添加图片或视频。

新建项目默认「智能导演」，可悬停查看示例，点击「看图对比」并确认选用策略。内容类型依次为智能导演、口播、资讯、实操、产品展示。智能导演可选填建议或引用灵感，标题菜单可切换包装策略。粗剪完成后也可看图选择。插图仅用于理解镜头安排，[包装策略](references/strategy.md)随项目保存。

新建或粗剪完成后，可将「包装风格」从默认的「图形动效」切换到[微缩景观](references/miniature.md)。点击示意图可放大，点击名称或卡片空白处切换。选项与内容类型独立，创建后随项目保留。静态示意图仅供选择，制作按本期文案和素材重新建场。离线 Three.js r180（MIT，许可见 assets/miniature/three.js）按镜使用。

做产品宣传片时选「产品展示」。两案以不同动作呈现产品差异，确认后按真实演示设计取景、声音与停留。导演自审会提示节奏过平、结果过短和音效错位。详见[产品宣传片](references/product.md)，无需另装 huashu-motion。

## 豆包工作等本地助手

将 ZIP 交给有本机终端权限的助手，可直接说下面这句话。

> 请在你实际使用的技能目录安装或更新这个 Web Skill，复用已有环境与工作区，保留原项目。按 SKILL.md 启动本机工作台，发给我链接，然后在本对话中等待领取一次确认任务。

工作台显示「本机接力」时不需要手动绑定，也不需要安装 Codex。只有助手仍在等待时，点击确认才会直接被领取。等待结束后，在同一助手说「继续工作台」。不支持本地命令或不能访问同一工作目录的宿主无法使用接力。详见[工作台接力](references/studio.md)。

若助手不能实际听音，会在 Web 粗剪页交给你试听。可对比原声、剪后音频，点选接缝及待核词，确认后才出草稿。改动后须重新确认。

## 安装 Codex Skill

从 [最新发布](https://github.com/leo524/sixultra-director/releases/latest) 下载 `sixultra-director.zip`，解压到 `~/.codex/skills/`。`.skill` 与 ZIP 内容相同，任选一份。更新前保留旧目录备份，项目文件始终放在技能目录之外。

也可以首次使用 GitHub CLI 克隆，之后在该目录运行 `git pull --ff-only` 更新。

```sh
gh repo clone leo524/sixultra-director "$HOME/.codex/skills/sixultra-director"
```

## 准备本机环境

推荐 macOS、Python 3.12、Node.js 22 或更新版、可用的 FFmpeg 和 ffprobe。在视频工作区执行以下命令。若已经有相应环境，可直接复用。

```sh
D="$HOME/.codex/skills/sixultra-director"
python3.12 -m venv .venv-director
.venv-director/bin/python -m pip install -r "$D/requirements.txt"
npm install --prefix .director-browser --no-save playwright
.director-browser/node_modules/.bin/playwright install chromium
export NODE_PATH="$PWD/.director-browser/node_modules${NODE_PATH:+:$NODE_PATH}"
```

粗剪和无 SRT 转录需预先下载多语言语音模型。仅给已有字幕的视频做包装时可跳过。

```sh
.venv-director/bin/python -c 'from faster_whisper import download_model; download_model("small")'
```

## 启动与更新

在 Codex 的视频工作区新开对话，发送以下内容。

> 用 $sixultra-director 启动工作台。使用工作区的 .venv-director 和 .director-browser/node_modules，项目放在 output/sixultra-director。返回本机链接。

Codex 原生自动回传依赖启动对话的 `CODEX_THREAD_ID` 和支持 `codex queue --resume` 的 CLI。工作台只监听本机地址。更新技能后，在没有制作任务运行时重启服务并刷新页面。

- 叠加中文字幕需本机中文字体，可用 `SIXULTRA_SUBTITLE_FONT` 指定字体文件。原片已有字幕时建议关闭叠加。
- 自动写入使用 Mac 剪映的本地草稿目录。可设置 `SIXULTRA_JIANYING_DIR`。只抽查草稿文件头，不改已有工程，格式不同会暂停自动写入。ZIP 仍保留可编辑时间轴，引用本机原片副本。
- [pyJianYingDraft 上游说明](https://github.com/GuanYixuan/pyJianYingDraft#跨平台兼容性)支持 Mac 生成草稿，未提供 Mac 剪映版本的开稿保证。写入目录后请在剪映核实。无法打开时，在粗剪结果页展开「兼容下载」，用无硬字幕 MP4 和 SRT 新建工程。视频已合并，字幕可单独编辑。
- 发布包包含技能、界面、两张包装风格示意图、离线三维组件、操作说明和依赖清单。模型、浏览器、用户视频、草稿、历史项目和个人灵感库均不随包分发。

## 从源码验证与打包

使用已安装依赖的 Python，在仓库根目录运行以下命令。先提交准备发布的内容，打包命令仅使用该次提交中的文件。

```sh
python -m unittest discover -s tests
node --test tests/*.test.cjs
git archive --format=zip --prefix=sixultra-director/ -o sixultra-director.skill HEAD SKILL.md README.md CHANGELOG.md requirements.txt assets/review-ui assets/miniature references scripts
cp sixultra-director.skill sixultra-director.zip
shasum -a 256 sixultra-director.skill sixultra-director.zip > SHA256SUMS
```
