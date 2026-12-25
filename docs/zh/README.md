<p align="center"><img src="https://raw.githubusercontent.com/DumiFlex/dsh-comfy-chat/main/icon.svg" width="72" alt=""></p>
<h1 align="center">dsh-comfy-chat</h1>
<p align="center">用你自己的 ComfyUI 生成、挑选、放大和编辑图片，<br>就在 <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a> 的对话里。</p>
<p align="center"><a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/README.md">English</a> · <b>中文</b> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/ja/README.md">日本語</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/es/README.md">Español</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/fr/README.md">Français</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/de/README.md">Deutsch</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/ru/README.md">Русский</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/pt/README.md">Português</a></p>

> 早期版本，尚未发布到 npm。参见[已测试的内容](#已测试的内容)。

## 安装

你需要一个正在运行的 [ComfyUI](https://github.com/comfyanonymous/ComfyUI)，其中至少有一个图片模型。

```bash
npx @deepseek-ai/dsh plugin --profile web add dsh-comfy-chat
```

在发布到 npm 之前，请克隆本仓库，运行 `npm install`，并用文件夹路径代替名称。重启 DSH，然后打开 **插件 > Comfy Chat**，检查 ComfyUI 的地址。页面会立即显示是否已连接。

## 使用

在对话中请求图片：*“雪地里的狐狸，四个版本，宽幅”*。

- **图片显示在回复下方**，并在 ComfyUI 工作时逐渐成形。这期间对话可以照常使用。点击仍在生成的图片，只会取消那一张。
- **点击图片即可选中。** 输入框上方的工具栏会提供 **放大**、**变体** 和 **编辑**。它们直接在 ComfyUI 中运行，不必等待对话模型，也不消耗它的 token。
- **输入框中的设置按钮** 用于此对话中的新图片：比例、数量和模型。**先出草稿** 会快速生成小图；选中满意的，再点 **完成成品**。打开 **先给我看提示词** 后，在你看过提示词之前不会开始，你也可以修改它。
- **合成** 用你选中的图片生成一张新图片：*“图片 3 中的人穿着图片 5 中的外套”*。这需要编辑模型。
- **风格和角色：** 在设置中以一个名称保存提示词和 LoRA，或在侧边栏中把一张图片保存为角色。然后可以说 *“米娅在海滩上，油画”*，或用设置按钮为整个对话选择它们。
- **图片上的“…”** 提供更多操作：生成类似的图片、与另一张对比、复制图片或提示词、下载和隐藏。在侧边栏中还可以修改提示词并重新运行。
- **也可以直接说：** *“把 2 和 3 放大”*、*“这张，但要夜晚”*。对话模型知道编号以及你选中了什么。也可以一次要几张不同的图片：*“狐狸、猫和猫头鹰，各一张”*。
- **编辑** 会在对话旁边打开图片。你可以描述对整张图片的修改，或涂抹一个区域：标记以外的部分保持原样。所有版本都可以随时返回。对于标记的区域，你可以选择修改原有内容，或添加新内容。可以用画笔、矩形或套索标记，也可以去掉一部分；处理细小的地方时，可以放大或切换到大图。
- **现成的修复**位于侧边栏：**扩展画面**、移除背景，或标记画坏的脸或手并点击**修复此处**。点击物体或输入名称即可标记。ComfyUI 装有对应模型时才会显示：编辑模型、BiRefNet 之类的背景移除模型，或 SAM 3。
- **你自己的图片也可以。** 附加一张，说明想怎么处理。
- **打开图片**位于输入框的设置按钮中：选择电脑上的文件。如果图片由 ComfyUI 生成，它会带上自己的工作流，因此可以生成更多类似图片或修改提示词。
- 左侧边栏中的 **图片** 按日期显示所有对话中已完成的图片。你可以搜索、返回对应的对话、下载或删除它们。删除也会移除文件，因此需要 ComfyUI 与 DSH 在同一台电脑上运行。可以选择单张图片、一整天的图片或全部图片；按住 Shift 可选中两张图片之间的所有图片。

除非你要求，否则对话模型不会查看图片，因为每张图片都会占用一部分上下文。你可以改为始终或从不。

## 你的工作流

不做任何设置时，插件使用 ComfyUI 中的第一个 checkpoint。想要更好的效果，可以为新图片、编辑、放大和变体选择你自己的工作流。保存在 ComfyUI 中的工作流会自动列出，包括带子图的，也可以导入工作流文件。

插件会自动找到提示词、负面提示词、尺寸、种子和源图片。会填充通配符的提示词同样可用：请求用工作流自带的提示词运行即可。在 **设置工作流** 中，你可以更正识别结果，选择对话模型还可以修改哪些值（默认为步数和引导强度），并给它留一条说明，例如“适合人像，提示词要短”。你还可以在这里设置其模型需要标签还是句子，以及每张图片都以哪些词开头、避免哪些内容。对话模型在编写第一条提示词之前会先读到这些。

**一个工作流使用多个模型：** 在 **设置工作流** 中勾选适合的模型，选出常用的那个，并加上“动漫”之类的备注。之后就可以说 *“用动漫模型”*，或 *“每个模型各来一张”* 以便并排比较。对话模型只能使用你勾选的模型，因为其他系列的模型在同一个工作流中会出错。

**编辑工作流中保存的其他图片** 会被替换为你正在编辑的那张，以免无关的人出现在结果里。如果要保留第二张图片，请在 **设置工作流** 中选择要替换哪一张。

如果工作流需要你没有的模型文件，对话模型就不能使用它，并会得知缺少哪个文件。

**编辑最好使用编辑模型**，它能遵循“把墙改成蓝色”这样的指令。如果你没有为编辑选择工作流，插件会查看你的 ComfyUI 中有什么：

| 编辑模型 | ComfyUI 中需要的文件 |
|---|---|
| FLUX 3 Klein (首选) | 蒸馏版模型、Qwen3-VL 4B 文本编码器和 FLUX.2 VAE |
| Qwen Image Edit 2511 | 模型、Qwen2.5-VL 7B 文本编码器和 Qwen Image VAE；使用 4 步 Lightning LoRA 会快得多 |

它从不下载任何东西。如果没有完整的一套文件，它会用生成该图的模型按描述重绘图片。这适合换一种氛围，但不擅长“其他不变，只把墙改成蓝色”。标记区域遵循同样的规则，只有你标记的部分会改变。

## 设置

| 设置 | 常用值 | |
|---|---|---|
| 地址 | `http://127.0.0.1:8188` | 从运行 DSH 的电脑访问的地址 |
| API 密钥名称 | 空 | DSH 凭据或环境变量的名称，用于需要登录的 ComfyUI |
| 新图片, 编辑, 放大, 变体 | 自动 | 各自运行哪个工作流。编辑的“自动”指使用编辑模型（如果有） |
| 每次生成的图片数 | 4 | 没有说明数量时使用 |
| 先出草稿 | 关 | 新图片先以小尺寸快速生成，之后再完成 |
| 先给我看提示词 | 关 | 你同意后才会开始 |
| 向对话模型展示图片 | 在你要求时 | 或始终，或从不 |
| 实时预览 | 开 | |
| 图片完成时通知我 | 关 | 当你在做其他事情时，由浏览器或电脑显示通知 |

## 注意事项

- 浏览器从不直接访问 ComfyUI。图片由 DSH 获取，因此 ComfyUI 不需要特殊的启动选项，地址和密钥也只留在 DSH 一侧。
- 图片保存在 ComfyUI 输出文件夹的 `dsh-comfy-chat` 中，与工作流在 ComfyUI 中使用的文件夹无关。如果在那里删除，对话中就无法再显示。
- 插件只读取在 DSH 中附加的图片，或对话所在文件夹内的图片。
- 它不会改动 DSH 的附件和草稿，并可与 [Clean Paste](https://github.com/DumiFlex/dsh-clean-paste)、Claude style 和 better sidebar 一起使用。
- 安装 [Pixel Mascots](https://www.npmjs.com/package/dsh-pixel-mascots)（需高于 1.2.1）后，宠物会站在已选图片栏上，而不是挡在前面；图片做好时，会有一只画一幅画。它们还会得到贝雷帽、相机和调色盘饼干。可以在它们设置的“宠物”中关闭。
- 它支持 DSH 的全部八种语言，并跟随它的语言设置。ComfyUI 节点报告的内容保持节点的原文。
- 目前仅支持图片，不支持视频和音频。

## 已测试的内容

均在浏览器中测试，并始终启用 Clean Paste、Claude style 和 better sidebar：

- Windows，DSH 0.3.0-rc.3，ComfyUI 0.49.0，真实图片模型，对话模型为 Claude：生成、放大、变体和编辑图片，标记区域，多个模型并排比较，取消，以及重启 DSH。
- Linux，DSH 0.3.0-rc.4，ComfyUI 0.50.0，两种模型均用替身：内容相同，另有 [Wildcard Pipeline](https://github.com/DumiFlex/ComfyUI-Wildcard-Pipeline) 的两个示例工作流。

在 Windows 的 DSH 桌面应用中，使用同样的真实模型：生成、放大、变化和编辑图片，标记区域，设置页面，使用 Clean Paste 粘贴，以及重新加载。

## 开发

先运行 `npm install`，再用 `npm run check` 构建、检查类型并运行测试。开发在 `dev` 上进行；拉取请求的标题遵循 [Conventional Commits](https://www.conventionalcommits.org)，将 `dev` 合并到 `main` 会准备发布。设计说明见[文档](https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/superpowers/specs/2026-12-25-dsh-comfy-chat-design.md)（英文）。

受 [dsh-comfyui](https://github.com/fandc520/dsh-comfyui) 启发。[MIT 许可证](https://github.com/DumiFlex/dsh-comfy-chat/blob/main/LICENSE)。
