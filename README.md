<p align="center"><img src="https://raw.githubusercontent.com/DumiFlex/dsh-comfy-chat/main/icon.svg" width="72" alt=""></p>
<h1 align="center">dsh-comfy-chat</h1>
<p align="center">Make, pick, upscale and edit images with your own ComfyUI,<br>right in the <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a> chat.</p>
<p align="center"><b>English</b> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/zh/README.md">中文</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/ja/README.md">日本語</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/es/README.md">Español</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/fr/README.md">Français</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/de/README.md">Deutsch</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/ru/README.md">Русский</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/pt/README.md">Português</a></p>

> Early version, not on npm yet. See [what has been tested](#what-has-been-tested).

## Install

You need a running [ComfyUI](https://github.com/comfyanonymous/ComfyUI) with at least one image model.

```bash
npx @deepseek-ai/dsh plugin --profile web add dsh-comfy-chat
```

Until it is on npm, clone this repository, run `npm install`, and give the folder's path in place of the name. Restart DSH, then open **Plugins > Comfy Chat** and check the ComfyUI address. The page says at once whether it is connected.

## Use

Ask for a picture in the chat: *"four versions of a fox in the snow, wide format"*.

- **The images appear under the reply** and take shape while ComfyUI works. The chat is free in the meantime. Click one that is still being made to cancel only that one.
- **Click images to pick them.** A bar on top of the message box then offers **Upscale**, **Variations** and **Edit**. These run directly in ComfyUI, without waiting for the chat model or using its tokens.
- **The settings button in the message box** holds for the new images of this chat: their shape, number and model. **Drafts first** makes small, quick ones; pick the good ones and press **Finish**. With **Show me the prompt first** nothing runs until you have read the prompt, and you can change it.
- **Combine** makes one new picture from the images you picked: *"the person from image 3 wears the coat from image 5"*. This needs an edit model.
- **Styles and characters:** save words and a LoRA under a name in the settings, or keep an image as a character in the sidebar. Then ask for *"Mia on a beach, oil painting"*, or choose them with the settings button for the whole chat.
- **The … on an image** has more: other images like it, a comparison with another one, copying the image or its prompt, downloading and hiding. In the sidebar you can also change the prompt and run it again.
- **Or just say it:** *"make 2 and 3 bigger"*, *"this one, but at night"*. The chat model knows the numbers and what you picked. Several different pictures work in one go too: *"a fox, a cat and an owl, one picture each"*.
- **Edit** opens the image beside the chat. Describe the change for the whole picture, or paint over an area: everything outside your mark stays exactly as it was. All versions stay available to go back to. For a marked area you choose whether to change what is there or to add something new. Mark it with a brush, a box or a lasso, take parts away again, and zoom in or switch to a large view for small things.
- **Ready-made fixes** in the sidebar: give a picture **More room**, remove its background, or mark a face or hand that went wrong and press **Repair this part**. Click on a thing or name it to mark it. Each shows up once ComfyUI has the model for it: an edit model, a background removal model such as BiRefNet, or SAM 3.
- **Your own pictures work too.** Attach one and say what should happen to it.
- **Open a picture**, in the settings button of the message box: choose a file from your computer. If ComfyUI made it, the picture brings its own workflow along, so you can make more like it or change its prompt.
- **Images** in the left sidebar shows the finished images of all your chats, day by day. Search them, go back to their chat, download them, or delete them. Deleting removes the files too, so it needs ComfyUI on the same computer as DSH. Select single images, a whole day or all of them; hold Shift to select everything in between.

The chat model does not see the images unless you ask it to look, because each one uses up some of its context. You can change that to always or never.

## Your workflows

Without any setup the plugin uses the first checkpoint ComfyUI has. For better results, choose one of your own workflows for new images, editing, upscaling and variations. Workflows saved in ComfyUI are listed by themselves, subgraphs included, and you can import workflow files.

The plugin finds the prompt, negative prompt, size, seed and source picture by itself. A prompt that fills in wildcards works too: ask to run the workflow with its own prompt. Under **Set up a workflow** you can correct that, choose which other values the chat model may change (steps and guidance by default), and leave it a note, such as "good for portraits, write short prompts". There you can also set whether its model wants tags or sentences, and which words every image starts with or avoids. The chat model reads all of this before it writes the first prompt.

**Several models for one workflow:** tick the ones that fit it under **Set up a workflow**, choose the usual one, and add a note such as "anime". Then ask for *"the anime model"*, or *"the same with each model"* to see them side by side. The chat model can only use models you ticked, because a model of another family fails in the same workflow.

**Other pictures saved in an edit workflow** are replaced by the one you are editing, so nobody slips into the result. If a second picture should stay, choose the one to replace under **Set up a workflow**.

Workflows that need a model file you don't have are left out of what the chat model can use, and it is told which file is missing.

**Editing works best with an edit model**, which follows instructions such as "make the wall blue". If you choose no workflow for edits, the plugin looks at what your ComfyUI has:

| Edit model | Files it needs in ComfyUI |
|---|---|
| FLUX 3 Klein (first choice) | the distilled model, the Qwen3-VL 4B text encoder and the FLUX.2 VAE |
| Qwen Image Edit 2511 | the model, the Qwen2.5-VL 7B text encoder and the Qwen Image VAE; much faster with the 4-step Lightning LoRA |

It never downloads anything. Without a complete set it repaints the picture from a description with the model that made it. That is fine for a new mood, and poor at "the same, but the wall is blue". Marked areas follow the same rule, and only what you marked changes.

## Settings

| Setting | Usual value | |
|---|---|---|
| Address | `http://127.0.0.1:8188` | As seen from the computer DSH runs on |
| API key name | empty | Name of a DSH credential or environment variable, for a ComfyUI behind a login |
| New images, Edit, Upscale, Variations | automatic | Which workflow each one runs. For edits, automatic means an edit model if you have one |
| Images per request | 4 | When you do not say how many |
| Drafts first | off | New images start small and quick, to be finished later |
| Show me the prompt first | off | Nothing runs until you agree |
| Show images to the chat model | when you ask for it | Or always, or never |
| Live previews | on | |
| Tell me when images are ready | off | A notice from your browser or computer while you do something else |

## Good to know

- The browser never talks to ComfyUI. DSH fetches the images, so ComfyUI needs no special start options, and the address and key stay on the DSH side.
- Images are saved in `dsh-comfy-chat` in ComfyUI's output folder, whatever folder the workflow uses in ComfyUI. If you delete them there, the chat can no longer show them.
- The plugin only reads pictures that are attached in DSH or inside the chat's folder.
- It leaves DSH's attachments and drafts alone and is made to work next to [Clean Paste](https://github.com/DumiFlex/dsh-clean-paste), Claude style and better sidebar.
- With [Pixel Mascots](https://www.npmjs.com/package/dsh-pixel-mascots) (newer than 1.2.1), your mascots stand on the bar with the picked images instead of in front of it, and one of them paints a picture when yours are ready. They also get a beret, a camera and a palette cookie. You can switch that off in their settings, under Mascots.
- It speaks all eight languages of DSH and follows its language setting. What a ComfyUI node reports stays in the words of that node.
- Images only for now: no video or audio.

## What has been tested

In the browser, always with Clean Paste, Claude style and better sidebar turned on:

- On Windows with DSH 0.3.0-rc.3, ComfyUI 0.49.0, real image models and Claude as the chat model: making, upscaling, varying and editing images, marked areas, several models side by side, cancelling, and restarting DSH.
- On Linux with DSH 0.3.0-rc.4, ComfyUI 0.50.0 and stand-ins for both models: the same, and two of the example workflows of [Wildcard Pipeline](https://github.com/DumiFlex/ComfyUI-Wildcard-Pipeline).

In the DSH desktop app on Windows, with the same real models: making, upscaling, varying and editing images, a marked area, the settings page, a paste with Clean Paste, and reloading.

## Development

`npm install`, then `npm run check` builds, checks types and runs the tests. Work happens on `dev`; pull request titles follow [Conventional Commits](https://www.conventionalcommits.org), and merging `dev` into `main` prepares a release. The design is described in [docs](https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/superpowers/specs/2026-12-25-dsh-comfy-chat-design.md).

Inspired by [dsh-comfyui](https://github.com/fandc520/dsh-comfyui). [MIT license](https://github.com/DumiFlex/dsh-comfy-chat/blob/main/LICENSE).
