# Security policy

Only the newest version gets fixes.

## Report a problem

Please don't open a public issue for it. Open the **Security** tab of this repository and press **Report a vulnerability** ([direct link](https://github.com/DumiFlex/dsh-comfy-chat/security/advisories/new)). Say what somebody could do with it, the version, and the steps that show it.

You should hear back within a week. Once the fix is out, the report is published with your name, or without it if you prefer.

## What counts

- The API key for your ComfyUI reaching the chat, the model, a log or another address.
- A picture, a workflow file or an answer of the model that runs code, or that reads, writes or deletes files it should not.
- A web page or somebody else on the network using the plugin to reach your ComfyUI or your pictures.
- A published version on npm that holds something this repository does not.

Not meant: a ComfyUI that is open to the network by itself. It has no login of its own.
