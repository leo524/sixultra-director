# SIXULTRA Director · 六叔视频导演

在 Codex 对话中启动本机视频工作台。可从口播原片开始初剪，也可直接上传剪好的视频和字幕做包装。

| 入口 | 功能 |
| --- | --- |
| 视频初剪 | 确认后送回原对话，核对重录、停顿和字幕，生成可编辑剪映草稿与 ZIP |
| 创意提案 | 上传建议和素材文件夹，查看两套各六张静态图 |
| 分镜设计 | 逐镜确认、批注、锁定和预演。可开启「生成字幕」，默认关闭，独立 SRT 始终保留 |
| 成片审阅 | 统一提交修改、切换版本、下载 MP4、保存灵感模板 |
| 生成封面 | 选择「人物占比大」或「素材占比大」，支持 3:4、9:16 和 4:3 |

做产品宣传片时选「产品展示」。两案以不同动作呈现产品差异，确认后按真实演示设计取景、声音与停留。导演自审会提示节奏过平、结果过短和音效错位。详见[产品宣传片](references/product.md)，无需另装 huashu-motion。

## 安装

在有此私有仓库访问权的设备上，从 [最新发布](https://github.com/leo524/sixultra-director/releases/latest) 下载 `sixultra-director.zip`，解压到 `~/.codex/skills/`。`.skill` 与 ZIP 内容相同，任选一份。更新前保留旧目录备份，项目文件始终放在技能目录之外。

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

初剪和无 SRT 转录需预先下载多语言语音模型。仅给已有字幕的视频做包装时可跳过。

```sh
.venv-director/bin/python -c 'from faster_whisper import download_model; download_model("small")'
```

## 启动与更新

在 Codex 的视频工作区新开对话，发送以下内容。

> 用 $sixultra-director 启动工作台。使用工作区的 .venv-director 和 .director-browser/node_modules，项目放在 output/sixultra-director。返回本机链接。

自动回传依赖启动对话的 `CODEX_THREAD_ID` 和支持 `codex queue --resume` 的 CLI。工作台只监听本机地址。更新技能后，在没有制作任务运行时重启服务并刷新页面。

- 叠加中文字幕需本机中文字体，可用 `SIXULTRA_SUBTITLE_FONT` 指定字体文件。原片已有字幕时建议关闭叠加。
- 自动导入使用 Mac 剪映的本地草稿目录。自定义目录可设置 `SIXULTRA_JIANYING_DIR`，草稿 ZIP 另外保留。
- 发布包只含技能、界面、操作说明和依赖清单。模型、浏览器、视频、草稿、历史项目和个人灵感库均不随包分发。

## 从源码验证与打包

使用已安装依赖的 Python，在仓库根目录运行以下命令。先提交准备发布的内容，打包命令仅使用该次提交中的文件。

```sh
python -m unittest discover -s tests
git archive --format=zip --prefix=sixultra-director/ -o sixultra-director.skill HEAD SKILL.md README.md requirements.txt assets/review-ui references scripts
cp sixultra-director.skill sixultra-director.zip
```
