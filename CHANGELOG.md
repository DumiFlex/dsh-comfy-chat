# Changelog

## Unreleased

## 0.1.1 — 2026-12-25

- When ComfyUI is closed, your pictures no longer claim to be deleted. They say that ComfyUI is not reachable, and come back by themselves once it runs again.
- "More like this" makes as many images as you set at the message box for this chat.
- Messages on the Images page can be closed.

## 0.1.0 — 2026-12-25

- The first version: ask for images in the chat, pick the good ones, then upscale, vary or edit them with your own ComfyUI.
- Choose which models fit each workflow, with a note for each. The chat uses the usual one unless you ask for another, and can show several models side by side.
- Workflows with their own prompt, such as ones that fill in wildcards, can run with it: ask to use the workflow's own prompt.
- Edits use an edit model by themselves when your ComfyUI has one: FLUX 3 Klein or Qwen Image Edit 2511. You can also choose it in the settings.
- With an edit workflow, a marked area is edited from close up, so small things get more detail.
- Mark an area with a brush that shows its size, an eraser, a box or a lasso. You can undo and redo, invert the marks, zoom in, and work in a large view.
- For a marked area you choose between "Change or remove" and "Add something". Edited pictures keep their exact size.
- The chat model reads your notes for a workflow before it writes the first prompt. It also writes the way the model wants to be asked, in tags or in sentences.
- Under "Set up a workflow" you can set words that every image starts with or avoids. What you ask to avoid is now added to them instead of taking their place.
- Ask for several different pictures at once, such as a fox, a cat and an owl. They appear side by side.
- Open an image in DSH's own image viewer or in the sidebar, with a button for each. Labels, buttons and marks on images follow the colour theme.
- A button in the message box sets the shape, number and model of new images for each chat.
- Drafts first: new images start small and quick, and **Finish** redraws the good ones at full size without changing the picture. Off unless you turn it on.
- Read and change the prompt before anything runs, for one chat or always. Also off unless you turn it on.
- While images are being made, the chat says about how long it still takes, or how many other jobs ComfyUI does first.
- Get a notice from your browser or computer when images are ready. Off unless you turn it on.
- Combine several picked images into one new picture, with an edit model.
- Ready-made fixes in the sidebar: more room around a picture, no background, and repairing a marked face or hand. Each needs a fitting model in ComfyUI.
- Mark a thing by clicking on it or naming it, when ComfyUI has the SAM 3 model.
- Open a picture from your computer in the settings button of the message box. If ComfyUI made it, make more like it with its own workflow.
- When the chat model looks at an image, it gets a smaller copy that costs about a quarter. For small details it can still ask for the whole image.
- Save styles and characters: words and a LoRA under a name, or an image you want to see more of. Use them by name in the chat, or set them for the whole chat.
- Every image has a menu: more like this, compare, copy the image or its prompt, download, hide.
- Put two images on top of each other and move the edge between them. Pick two and press the compare button.
- Change the prompt of an image in the sidebar and run it again, with the same seed if you like.
- Downloads are named after what the image shows, such as `red-fox-snow-3-edited.png`. Several picked images come as one zip file.
- Arrow keys go from image to image, and the space bar picks.
- Comfy Chat speaks all eight languages of DeepSeek Harness and follows its language setting: the images and their buttons, the edit panel, the settings page, its page under Plugins and the README.
- **Images** in the left sidebar shows the finished images of all chats, day by day: search them, go back to their chat, download or delete them. Select single ones, a whole day, everything in between with Shift, or all.
- The pictures on this page and in the chat appear quickly, also in DSH's desktop app.
- A short wish such as "make it evening" changes the newest image instead of making a new one.
- The images of old chats are kept. Until now only the last 200 chats were.
- With [Pixel Mascots](https://www.npmjs.com/package/dsh-pixel-mascots) installed, your mascots stand on the bar with the picked images instead of in front of it, and one of them paints a picture when yours are ready. They also get a beret, a camera and a palette cookie from this plugin. Needs a version of Pixel Mascots newer than 1.2.1, and changes nothing without it.
