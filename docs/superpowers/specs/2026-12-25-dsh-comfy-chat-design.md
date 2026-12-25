# dsh-comfy-chat: design

## Why

Making images from a chat is mostly choosing: ask for several, keep the good ones, enlarge or change them. The chat model is good at writing the prompt and at understanding "the second one, but at night". It is slow and expensive as a button. So the model starts things, and everything after that also works with a click.

**Goals:** several images for each request, shown where the conversation is; pick, upscale, vary and edit without a model turn; any ComfyUI workflow, without editing JSON; safe next to attachments, Clean Paste, Claude style and better sidebar.

**Not goals for the first version:** video and audio, a gallery of everything ever made, building workflows by chat.

**Would make it a failure:** a chat turn that breaks because of the plugin; stopping work in ComfyUI that the plugin did not start; an "edit" that quietly changes the rest of the picture.

## Approaches

1. **Continue the dsh-comfyui fork.** Fast start, but its code is built around a separate panel, a "load area" and tool results the model must paste as links. The parts to change are most of it.
2. **Let the model write image blocks into its answers.** Little code, but it depends on the model copying addresses correctly, and buttons would need a model turn.
3. **A new plugin that shows images under the turn by itself.** Chosen. DSH offers a place under each finished turn (`conversation.chat.turnTail`) and one on top of the message box (`conversation.input.dock`), and neither needs the model's help.

## Parts

| Part | Does |
|---|---|
| `host/comfy.ts` | HTTP and WebSocket to ComfyUI. Cancels single jobs, never "whatever is running". |
| `host/graph.ts` | Turns a workflow saved in ComfyUI's editor into the form ComfyUI runs, subgraphs included. |
| `host/workflow.ts` | Finds prompt, size, seed and source picture; builds the job for one image; repaints and keeps everything outside a mark. |
| `host/library.ts` | Built-in, saved and imported workflows, and what the user set for each. |
| `host/studio.ts` | The images of each chat: jobs, picks, versions. The only place that changes them; saved in one file. |
| `host/tools.ts` | `comfy_generate`, `comfy_edit`, `comfy_look`, `comfy_workflows`. |
| `host/notice.ts` | Tells the model about picks and clicks with the user's next message. |
| `host/routes.ts` | What the browser may ask for. |
| `client/` | Gallery, bar, image panel, settings page. |

## Decisions

- **One job for each image.** Each has its own seed, preview, cancel and retry.
- **Tools return at once.** The model does not wait and is told that it has not seen the images. Only with "always show images" does it wait.
- **Images have numbers** that are unique in a chat, so people, model and buttons mean the same one.
- **Picks live on the host** and are toggled there. Sending whole lists from the browser lost a fast second click.
- **People say which models fit a workflow.** File names do not show it, and a wrong one fails after a long load. Without any choice, only the workflow's own model is used.
- **The mark is enforced after the model.** Image models never leave the rest alone completely, so the original is put back over the result outside the mark.
- **Errors in the message hook are caught.** An error there would fail the whole chat turn.
- **The plugin never touches the draft, paste or `conversation.input.attachments`.** That place has one owner, and Clean Paste wraps it.
- **Only DSH's own colours** (`--dsw-alias-*`), so themes and dark mode apply.

## Taken over from the fork, as ideas

API key by name, ComfyUI behind an `/api`-only proxy, adjustable values for each workflow with unknown names refused, notes for the model, import, connection test, English and Chinese. No code was copied.

Left for later: video and audio, a gallery and queue view, preset export. Left out: running hand-written JSON from the chat, the load area, settings for polling and timeouts.
