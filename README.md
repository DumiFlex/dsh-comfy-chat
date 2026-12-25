<p align="center"><img src="icon.svg" width="72" alt=""></p>
<h1 align="center">dsh-comfy-chat</h1>
<p align="center">Make, pick, upscale and edit images with your own ComfyUI,<br>right in the <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a> chat.</p>

> [!NOTE]
> Early version, not on npm yet. See [what has been tested](#what-has-been-tested).

## Install

You need a running [ComfyUI](https://github.com/comfyanonymous/ComfyUI) with at least one image model.

```bash
npx @deepseek-ai/dsh plugin --profile web add dsh-comfy-chat
```

Until it is on npm, clone this repository, run `npm install`, and give the folder's path in place of the name. Restart DSH, then open **Plugins > dsh-comfy-chat** and check the ComfyUI address. The page says at once whether it is connected.

## Use

Ask for a picture in the chat: *"four versions of a fox in the snow, wide format"*.

- **The images appear under the reply** and take shape while ComfyUI works. The chat is free in the meantime. Click one that is still being made to cancel only that one.
- **Click images to pick them.** A bar on top of the message box then offers **Upscale**, **Variations** and **Edit**. These run directly in ComfyUI, without waiting for the chat model or using its tokens.
- **Or just say it:** *"make 2 and 3 bigger"*, *"this one, but at night"*. The chat model knows the numbers and what you picked.
- **Edit** opens the image beside the chat. Describe the change for the whole picture, or paint over an area: everything outside your mark stays exactly as it was. All versions stay available to go back to.
- **Your own pictures work too.** Attach one and say what should happen to it.

The chat model does not see the images unless you ask it to look, because each one uses up some of its context. You can change that to always or never.

## Your workflows

Without any setup the plugin uses the first checkpoint ComfyUI has. For better results, choose one of your own workflows for new images, editing, upscaling and variations. Workflows saved in ComfyUI are listed by themselves, subgraphs included, and you can import workflow files.

The plugin finds the prompt, negative prompt, size, seed and source picture by itself. Under **Set up a workflow** you can correct that, choose which other values the chat model may change (steps and guidance by default), and leave it a note, such as "good for portraits, write short prompts".

**Several models for one workflow:** tick the ones that fit it under **Set up a workflow**, choose the usual one, and add a note such as "anime". Then ask for *"the anime model"*, or *"the same with each model"* to see them side by side. The chat model can only use models you ticked, because a model of another family fails in the same workflow.

An edit model such as Qwen Image Edit or FLUX Kontext follows instructions much better than the automatic way, which repaints the picture with the model that made it.

## Settings

| Setting | Usual value | |
|---|---|---|
| Address | `http://127.0.0.1:8188` | As seen from the computer DSH runs on |
| API key name | empty | Name of a DSH credential or environment variable, for a ComfyUI behind a login |
| New images, Edit, Upscale, Variations | automatic | Which workflow each one runs |
| Images per request | 4 | When you do not say how many |
| Show images to the chat model | when you ask for it | Or always, or never |
| Live previews | on | |

## Good to know

- The browser never talks to ComfyUI. DSH fetches the images, so ComfyUI needs no special start options, and the address and key stay on the DSH side.
- Images stay in ComfyUI's output folder. If you delete them there, the chat can no longer show them.
- The plugin only reads pictures that are attached in DSH or inside the chat's folder.
- It leaves DSH's attachments and drafts alone and is made to work next to [Clean Paste](https://github.com/DumiFlex/dsh-clean-paste), Claude style and better sidebar.
- Images only for now: no video or audio.

## What has been tested

In DSH 0.3.0-rc.4 in the browser with ComfyUI 0.50.0, on Linux, with Clean Paste, Claude style and better sidebar turned on. Those runs used a small stand-in for the image model and a scripted chat model. Real image models, a real chat model and the DSH desktop app have not been tested yet.

## Development

`npm install`, then `npm run check` builds, checks types and runs the tests. Work happens on `dev`; pull request titles follow [Conventional Commits](https://www.conventionalcommits.org), and merging `dev` into `main` prepares a release. The design is described in [docs](docs/superpowers/specs/2026-12-25-dsh-comfy-chat-design.md).

Inspired by [dsh-comfyui](https://github.com/fandc520/dsh-comfyui). [MIT license](LICENSE).
