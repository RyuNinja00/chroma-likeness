# API notes

What the extension relies on. These were worked out from Marinara's source, pull requests and live testing during development. Check them against current Marinara if anything breaks.

## Marinara Engine (same-origin REST)

Send the headers `x-marinara-csrf: 1` and `X-Admin-Secret` (taken from localStorage `marinara_admin_secret`).

| Route | Use |
|---|---|
| `GET /api/chats`, `GET /api/chats/:id` | `mode` (conversation, roleplay or game), `characterIds`, `connectionId`, `metadata` |
| `PATCH /api/chats/:id/metadata` | Chat options |
| `GET /api/chats/:id/messages?limit=N` | Recent messages. `extra` is a JSON string with `attachments`. Roles include assistant, narrator, character and model |
| `POST /api/chats/:id/messages` | `{role, characterId, content, extra:{attachments:[{type:"image"or"video", url, name, prompt, …}]}}` |
| `PATCH /api/chats/:chatId/messages/:messageId/extra` | Adds pictures to an existing message (Roleplay). The extension sends the whole merged `extra` object, then the `{extra}` form if that doesn't work, and reads the message back to confirm |
| `PATCH /api/chats/:chatId/messages/:messageId` | Edits content only |
| `GET /api/connections`, `GET /api/connections/:id/models` | Fills the model dropdowns |
| `GET /api/chats/:id/game-state` | Latest tracker snapshot (null when none): `messageId`, `date`, `time`, `location`, `weather`, `presentCharacters[]` with `name`, `mood`, `appearance`, `outfit`. Written by Character Tracker and World State after each Roleplay reply |
| `GET /api/agents` | Installed agents; `type` is the agent id (`character-tracker`, `world-state`, `illustrator`, …) |
| Chat metadata `enableAgents`, `activeAgentIds` | Agents run in a chat only when `enableAgents` is true and their id is in `activeAgentIds`; set with `PATCH /api/chats/:id/metadata` |
| `POST /api/characters/:id/gallery/upload` (fallback `/gallery`) | Adds a picture to the character's own Gallery (FormData `file`). The route isn't documented; the extension tries both and reports a refusal. Known related routes: `GET /api/characters/:id/gallery/file/:filename`, `POST /api/characters/:id/gallery/bake` (web URLs only, refuses local addresses) |
| `GET/PATCH /api/characters/:id` | Card data. PATCH takes `{data:{extensions}, skipVersionSnapshot, versionSource}`; it deep-merges, and `null` deletes |
| `GET /api/gallery/:chatId`, `POST /api/gallery/:chatId/upload` | Gallery. Upload is FormData with provider, model, prompt and file. The extension's rows have provider `chroma-likeness` |
| `GET /api/gallery/file/:chat/:file` | Image files |
| `POST /api/characters/:id/gallery/videos/upload` | Multipart MP4 or WebM with label, provider, model, prompt and file. The returned clip supplies the attachment URL and videoId. |
| `GET /api/characters/:id/gallery/videos/file/:filename` | Video playback with range support. Check a decoded frame with the native player before posting. |

Checked against Marinara Engine [c917bd8](https://github.com/Pasta-Devs/Marinara-Engine/commit/c917bd8). The chat gallery upload validates image bytes. Video attachments use `type: "video"`, `filename`, `videoId` and the returned URL. Image attachments use `galleryId`.

- Server-side extensions are sandboxed with no network access, which is why this one runs in the client with full page access.
- Extension storage: `await marinara.storage.get()` returns this extension's stored object, and `await marinara.storage.patch(values)` merges top-level keys. The extension sends `null` to delete a key. It's documented for personal extensions; the code checks it exists and falls back to the browser.
- Connection keys are encrypted at rest and masked when sent to the browser, so an extension can't read them.
- Scenes: building a scene from a Conversation creates a Roleplay chat linked to it. Ending it writes a recap into the Conversation and clears the link; abandoning it deletes the scene. The extension finds the link by field-name patterns: `…origin…Id` in the scene's metadata, or `…scene…Id` in the Conversation's.
- Marinara's own pictures (Illustrator, selfies, scene images) are built from the avatar and the card's appearance, and use the chat's image connection. Chat options: Send Avatar References, Attach Card Appearance.
- A scene that a character invites you to in a Conversation becomes a new Roleplay chat.

## SpicyAPI

- Jobs: `POST https://api.spicyapi.ai/api/v1/jobs/createTask` with `{model, input}` and an `Idempotency-Key` header. It returns 202 with `data.taskId`. Then poll `GET /jobs/recordInfo?taskId=` until the state is succeeded, failed or expired. Results are at `data.output.assets[].url` and expire after about 20 minutes.
- Models: `GET /api/v1/models?includeSchema=1` (with the key) returns `inputSchema`. The public catalogue is `/console/v1/catalog/models?locale=en`.
- Uploads: `POST /api/v1/common/upload-url {contentType, bytes}`, then PUT to `uploadUrl` without the Authorization or Content-Length headers, then `POST /api/v1/files/{fileId}/commit`, which returns a `spicy://` URI. Images of 1 MiB or less can go as a data URI instead.
- Chat completions: `https://api.spicyapi.ai/v1/chat/completions`.
- Defaults:
  - Generation: `alibaba/z-image-spicy-pro/text-to-image`.
  - Editing: `bytedance/seedream-5.0-pro/edit` (up to 10 references), with `alibaba/qwen-image-spicy-edit/edit` as an alternative.
  - Video: `alibaba/wan-2.2-spicy/image-to-video`.

## Runware

- POST `https://api.runware.ai/v1` with header `Authorization: Bearer <key>` and a JSON array of tasks. `{taskType:"authentication", apiKey}` checks the key.
- Pictures: `{taskType:"imageInference", taskUUID:<uuid v4>, model:<AIR id>, positivePrompt, width, height, numberResults:1, outputType:"dataURI", outputFormat:"JPG", includeCost:true, inputs:{referenceImages:[data URIs]}}`. The response's `data[]` has `imageDataURI` (or `imageURL`) and `cost`; errors come in `errors[]` with `message` and `parameter`.
- Reference limits are per model (Seedream 5.0 Pro 10, Seedream 4.5 14, Qwen-Image-Edit-Plus 3, Qwen-Image-Edit 1). Some models refuse width/height together with references; the extension then resends without them.
- Partner-hosted models (Seedream, Qwen) may apply their provider's content rules.

## NanoGPT

- Chat: `https://api.nano-gpt.com/api/v1/chat/completions`.
- Models: `GET /api/v1/models?detailed=true` gives `capabilities.vision`, `structured_output` and `reasoning`, and `pricing.prompt`.
- Key check: `POST /api/check-balance` with an `x-api-key` header.
- Models with structured output get `response_format: json_object`; if that's rejected, the request is retried without it. Reasoning models get `max_tokens` of at least 3000 and no temperature.

## ComfyUI (local)

- Address: `config.comfyUrl`, default `http(s)://<Marinara's host>:8188`. ComfyUI must run with `--listen` (reachable from the phone) and `--enable-cors-header` (answers the browser's CORS check with `*`).
- Checkpoints: `GET /object_info/CheckpointLoaderSimple` → `.CheckpointLoaderSimple.input.required.ckpt_name`, either `[list, {...}]` or `["COMBO", {options}]`.
- IPAdapter: `GET /object_info/IPAdapterUnifiedLoader` returns `{}` when ComfyUI_IPAdapter_plus is missing. Face files: `GET /models/ipadapter` must list `ip-adapter-plus-face_sdxl_vit-h.safetensors`, `GET /models/clip_vision` must list `CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors` (the unified loader finds them by these exact names).
- GPU and version: `GET /system_stats` → `system.comfyui_version`, `devices[0].name`, `vram_total`.
- References: `POST /upload/image` (FormData `image`, `subfolder=likeness`, `overwrite=true`) → `{name, subfolder}`; LoadImage takes `subfolder/name`.
- Jobs: `POST /prompt {prompt: <API graph>, client_id}` → `{prompt_id}`, or 400 with `error` and `node_errors`. Poll `GET /history/<id>` (empty `{}` until done); `status.status_str` is `success` or `error` (`messages` has `execution_error` with `exception_message`). The picture is `outputs[node].images[0]`, fetched with `GET /view?filename&subfolder&type`.
- Nodes used: CheckpointLoaderSimple, CLIPTextEncode, EmptyLatentImage, KSampler, VAEDecode, PreviewImage; for hearts LoadImage, PrepImageForClipVision (crop `top`), ImageBatch, IPAdapterUnifiedLoader (`PLUS FACE (portraits)`), IPAdapterAdvanced (`linear`, `average`, `V only`); for two people SolidMask and MaskComposite into `attn_mask`; for the detail pass LatentUpscaleBy (`bislerp`, 1.4) and a second KSampler at 0.4.
- FLUX.2 Klein: models from `GET /object_info/UNETLoader` (`unet_name`, folder `diffusion_models`) whose name matches klein/flux2; text encoder from `CLIPLoader.clip_name` (`qwen_3_8b…`, loaded with `type: flux2`); VAE from `VAELoader.vae_name` (`flux2-vae` or `full_encoder_small_decoder`). Klein needs the core nodes ReferenceLatent, EmptyFlux2LatentImage and Flux2Scheduler (ComfyUI from 2026). Graph per ComfyUI's official template `image_flux2_klein_image_edit_9b_distilled`: each reference is LoadImage → ImageScaleToTotalPixels (`lanczos`, 1 MP, `resolution_steps` 1) → VAEEncode → ReferenceLatent, chained on the prompt and on its ConditioningZeroOut; sampling with RandomNoise, KSamplerSelect `euler`, Flux2Scheduler (steps, width, height), CFGGuider, SamplerCustomAdvanced. `-kv` files add FluxKVCache.

## OpenUncensored (picture provider, 3.5.0)

- Base `https://api.openuncensored.com/v1`, `Authorization: Bearer ou-…`.
- `POST /images/generations` and `POST /images/edits` take JSON: `model`, `prompt`, `n`, `size`, `response_format: "b64_json"`, `images: [data URLs]`, and `negative_prompt` (Civitai models only). The response is `data[0].b64_json`, plus `ou.cost_usd` and `ou.provider`. A request can take up to 4 minutes.
- Sizes: `1024x1024`, `1024x1536`, `1536x1024`, `1024x1792`, `1792x1024`, `512x512`. Prompts can be up to 1500 characters for Venice-served models and 8000 for others.
- `GET /images/models` gives each model's `operations` (`generate`/`edit`) and `max_input_images`.
- Errors look like `{"error":{"message","code"}}`. 429 is `concurrency_limit` or `rate_limit_exceeded`; 402 is `insufficient_quota`.
- CORS: only origins on the router's allow-list are answered (localhost by default). A page on a LAN or Tailscale address may need the relay.
