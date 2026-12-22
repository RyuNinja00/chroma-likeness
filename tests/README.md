# Tests

Headless-Chrome checks (Playwright for Python) that load `extension.js` into a page with a fake `marinara` runtime and mock Marinara, SpicyAPI and NanoGPT. Nothing real is called, and the keys are fake (`spicy-test-key`, `nano-test-key`).

```sh
pip install playwright pillow && python -m playwright install chromium
python tests/test_character_memory.py "extension/Chroma Likeness" out-character.png
python tests/test_scene_memory.py "extension/Chroma Likeness" out-scene.png
python tests/test_jobs.py "extension/Chroma Likeness" out-jobs.png
python tests/test_gallery.py "extension/Chroma Likeness" out-gallery.png
python tests/test_video.py "extension/Chroma Likeness" out-video.png
python tests/test_full_flow.py "extension/Chroma Likeness" out-full.png
python tests/test_arena.py     "extension/Chroma Likeness" out-arena.png
python tests/test_roleplay.py  "extension/Chroma Likeness" out-rp.png
python tests/test_continuity.py "extension/Chroma Likeness" out-cont.png
node tests/test_prompts.js "extension/Chroma Likeness/extension.js"
node tests/test_people.js "extension/Chroma Likeness/extension.js"
node tests/test_venice.js "extension/Chroma Likeness/extension.js"
node tests/test_models.js  "extension/Chroma Likeness/extension.js"
node tests/test_comfy.js   "extension/Chroma Likeness/extension.js"
node tests/test_picinfo.js "extension/Chroma Likeness/extension.js"
node tests/test_writer.js  "extension/Chroma Likeness/extension.js"
node tests/test_handy.js "extension/Chroma Likeness/extension.js"
python tests/test_comfyui.py "extension/Chroma Likeness" out-comfy.png
```

The JavaScript suites require Node.js. The browser scripts print `ERRORS: []` when the page threw nothing. The second argument is where it saves a screenshot.

| Test | Covers |
|---|---|
| `test_character_memory.py` | At 375 px, edit and restore notes, change and undo the main reference, open the photo folder, restore and clear recent outfits, switch targets, pin a friend’s look and check old-worker behavior. |
| `test_scene_memory.py` | At 375 px, edit, clear and reload scene details while the worker changes shared storage. Check conflicts, wardrobe keys, mood reset and switching targets. |
| `test_jobs.py` | Phone view of Docker job filters, failure details, pause acknowledgement, saved photo requests, cancellation, confirmation, chat-specific links and older workers. |
| `test_video.py` | A generated MP4 in Conversation, a saved WebM in Roleplay, and recovery on decode failure, wrong owner or missing route. The short solid-color fixtures require a Chromium build with H.264 and VP9 support. |
| `test_gallery.py` | At 375 px, 84 items across two chats, duplicate and unrelated rows, search beyond item 80, ratings, hearts, video, favourites, edits and resetting on reopen. Server mode also checks portrait review and protects the worker’s filed photos when editing captions. |
| `test_full_flow.py` | Settings, test generation and editing, Generate and post, photo sets, Another, Animate, locked photos and Unlock, dares, the reaction loop, closet, album and morning photo (clock pinned to 08:15) |
| `test_arena.py` | Conversation vs Roleplay detection, Auto-configure, the video switch |
| `test_continuity.py` | Venice as picture provider (key, live lists, Seedream 5.5 Edit with the heart, safe mode off), Wardrobe thumbnails, the outfit folder, 👎 on an outfit photo (description rewritten, correction learned and used in the next picture, Undo), photos taken by side characters, keys saved in Marinara and restored in a fresh browser, Reload from Marinara, contextual photos starting on their own, wardrobe save and wear, a scene linked to its Chat (outfit and mood carried, first reply pictured, outfit photo as image 2), End scene (outfit back, scene photo posted in the Chat), status line, OpenUncensored (key pairing, a browser block explained, live model list, an edit request with references) |
| `test_people.js` | No browser: finding other characters (speaker labels, which names are accepted, group cards never pictured).; who the writer pictured (`whoIsPictured()`: ids, names, first names, “Name (id)”, objects, group cards refused, the only character when a photo is taken and nobody was named). |
| `test_handy.js` | No browser: living next to Handy Adaptive: its `<handy …/>` tags removed before the writer reads a turn; a reply whose picture Handy is drawing or has drawn is left alone, a reply asking Handy for a picture is waited for (25 s), a failed or forgotten (10 min) picture does not hold anything back. |
| `test_picinfo.js` | No browser: picture info (tag parsing and suggestions, the details list, every detail editable), uploads recognised as AI-made from details in the file (A1111, ComfyUI, NovelAI, InvokeAI, the AI-generated label; plain and look-alike files refused) and writing title, caption, tags and details into PNG and JPEG files (valid checksums, old data kept, saving twice replaces, bad files refused). The editor itself is in `test_continuity.py` (5e); hearting a plain upload (refused) and an AI-made one (accepted) is 5f. |
| `test_writer.js` | No browser: the picture model brief for every prompt style (first in every writer request, negatives, format, length), changes from the newest message added to the scene, clothes changes stopping the saved outfit picture, and long messages keeping their start. |
| `test_venice.js` | No browser: Venice picture requests (generate and multi-edit bodies, safe mode off, sizes, 1.5K, picture cap), refusal headers, size retry, live model lists, hand-off and fallback, default-provider fallback to SpicyAPI, Venice chat body. |
| `test_prompts.js` | No browser: model reference limits (stated, single, unstated, not loaded), what is sent in what order, two-person refusals, hair accessories kept, prompt style per model (Seedream, Qwen, repaint, Z-Image), poses that mention hair kept, leave-out line only without a negative prompt, shortened prompts keep their style and POV note, repaint strength from the writer's change, My point of view, newest Seedream, shortening order, outfit reference choice |
| `test_models.js` | No browser: recognising new SpicyAPI models (image-to-image ids, schema-only models, unclear kinds), closest-id suggestions, direct lookup of a model missing from the list |
| `test_comfyui.py` | ComfyUI as the picture provider against a mock ComfyUI that checks every node's inputs (SDXL and FLUX.2 Klein nodes): address guessed from Marinara's host, Lustify listed first, Check connection (GPU, IPAdapter files), both test steps, text-only and hearted pictures, extra hearts batched, uploads not offered as hearts, DMD2 sampling, detail pass, face strength, an out-of-memory error, pictures without IPAdapter; then FLUX.2 Klein: adopted once for both roles, Check connection, hearts sent as references with the edit settings, Detailed quality, both test steps, a missing text encoder |
| `test_comfy.js` | No browser: the ComfyUI graphs (SDXL: sampler by checkpoint name, batched hearts, two-person masks, detail pass; Klein: text-to-image, 4 chained references, KV cache, speeds), the 1,500-character prompt, and which gallery pictures can be hearted |
| `test_roleplay.py` | Marinara’s trackers (asked once, Turn on PATCHes metadata without Illustrator, the writer gets the game-state snapshot), The user's own character taking a photo in Roleplay, following whichever chat is open, 📷 Picture the last reply, attaching to the reply via PATCH `/extra`, several photos in one reply (counted from the text, or listed by the writer) each pictured and attached together, chat-view reload, retry when the writer answers in prose |

Docker install end to end (real installer, real Docker, mock Marinara, the extension in Chrome): `bash scripts/docker-e2e/run.sh` (add `--standin` without Docker Hub access).

The tests use a mocked version of Marinara's page, not the real app. Check anything that depends on Marinara's chat view in the real app.
