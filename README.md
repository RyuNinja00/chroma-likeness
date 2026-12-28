# Chroma Likeness

**[Download client 4.5.1-server.46](releases/Chroma-Likeness-Marinara-4.5.1-server.46.zip)** · Browser mode or optional Docker worker **0.17.1** · [Release notes and handoff](HANDOFF.md#where-to-resume)

**[Update the Unraid worker](server/UNRAID.md#upgrade-worker-0171)** · **[Update with Compose](server/README.md#install-or-upgrade)**

## Photo ratings

Client server.46 fixes thumbs-up and thumbs-down when the browser vision provider returns HTTP 401 or 403. Install the ZIP over your current extension and reload Marinara. No Docker rebuild is needed for this fix.

To save a vote without sending images to a vision provider, open **Server-side automatic photos → Gallery likeness ratings for this session → Save rating only**. [Troubleshoot a denied comparison](server/README.md#browser-rating-access).

## Moving photos

Replace the extension in place and update Docker if you use it. Moving photos now save to the character’s video gallery before posting. Docker checks that the saved bytes match. The extension checks playback for clips it sends directly.

In a character folder, choose **Send saved clip** to post an existing MP4 or WebM without a generation charge. Check the character and chat before confirming. If the extension cannot play the saved file or post the message, download the clip before reloading. Check the character gallery and chat before sending it again.

**[Docker 0.17.1 changes](server/README.md#live-model-checks)** · Docker can now read model limits from SpicyAPI and Venice, animate posted stills with additional five-second models and recognize group cards from narration. Use **Check saved models on Docker** to verify your selections without generating media. Live image limits are opt-in.

**[Docker writer controls](server/README.md#docker-writer-controls)** · Preview, Draft and Surprise me can use the Docker writer. This build adds optional closet collection and improves continuity before the first heart. [Review the migration audit](server/MAIN-COMPARISON.md#docker-controls-and-wardrobe-review).

**Conversation photos** · [Inspect a rejected photo prompt](server/README.md#inspect-a-rejected-photo-prompt) or [enable automatic sets of two to four photos](server/README.md#context-and-continuity). Worker 0.17.1 [recognizes indirect requests and offers optional checks on every eligible reply](server/README.md#automatic-photo-checks), [handles writer output limits](server/README.md#writer-response-truncated) and pairs with server.46. The [Unraid integration instructions](server/UNRAID.md#test-worker-0170) keep the current appdata.

**Using Handy Adaptive?** Use server.46 for the new writer controls. For Docker, [upgrade your existing worker](server/README.md#install-or-upgrade) to 0.13.2 or later. It filters Handy controls out of writer prompts and checks for competing pictures before rendering and delivery. [Compatibility and verification](HANDOFF.md#handy-adaptive-compatibility-in-worker-0132)

This build adapts image prompts to the selected model and recovers from more prompt-length and image-size errors. When a fallback editor only accepts one photo, two-person requests can continue with written descriptions. [Review retry behavior and billing considerations](HANDOFF.md#prompt-recovery-in-server40-and-worker-0131).

- **Install or update** · [Browser extension](#install) · [Unraid](server/UNRAID.md) · [Docker Compose](server/README.md#install-or-upgrade) · [Shared scheduling and ComfyUI](server/README.md#shared-marinara-media-scheduling-and-comfyui)
- **Manage photos** · [Manual controls](server/README.md#manual-picture-controls) · [Character memory](server/README.md#character-memory) · [Linked scenes](server/README.md#context-and-continuity) · [Docker jobs and recovery](server/README.md#recover-saved-photos)
- **Configure Docker** · [Models and limits](server/README.md#docker-companion-settings) · [SpicyAPI edits](server/README.md#spicyapi-image-editing) · [Transfer learning](server/README.md#transfer-learning-to-a-new-card) · [First portrait retry](server/README.md#retry-first-appearance) · [Likeness](server/README.md#server-likeness-ratings) · [Wardrobe feedback](server/README.md#learning-from-character-clothing-ratings)

A personal extension for [Marinara Engine](https://github.com/Pasta-Devs/Marinara-Engine). It keeps a character looking like themselves in every picture. You "heart" a picture that looks right, rate later pictures 👍/👎, and the extension uses the heart as the reference while pose, place, outfit and mood change.

Pictures come from **Venice** (the default), **SpicyAPI**, **Runware**, **OpenUncensored** or **ComfyUI on your own PC** (picked in Settings); moving photos use SpicyAPI. For local pictures with FLUX.2 Klein (one setup script, shared with Handy Adaptive), follow [docs/LOCAL-COMFYUI.md](docs/LOCAL-COMFYUI.md). Text work (deciding when to take a photo, writing the picture prompt, describing the hearted picture) runs on **NanoGPT** (the default), **Venice** or a SpicyAPI text model.

The features below describe browser mode. In server mode, Docker handles automatic photos and the extension provides the controls. See [the earlier browser comparison](server/MAIN-COMPARISON.md) for historical differences. See [docs/PROJECT-HISTORY.md](docs/PROJECT-HISTORY.md) for every change and the reasons behind it.

## What it does

- **Does every picture itself:** Marinara's Illustrator can stay off in Chat and Roleplay. Contextual photos start on their own in whichever chat is open.
- **Likeness:** a main hearted reference per character plus up to 2 extra hearts (other angles), stored on the character card, with a short written description of how they look. Each picture sends only as many reference pictures as the editing model takes; the limit is shown under the editing model in Settings and in each character's folder. 👍/👎 ratings add notes that guide later edits.
- **First picture appearance:** **Character card** uses the card’s Image appearance or an `Appearance(...)` section in its V2 description. If neither is present, the writing model extracts physical traits from the card. **AI-imagined** uses the writing model to create and save a consistent look for the character. Hearted references take priority in both modes.
- **Context photos:** watches the open chat. In Chat (Conversation) it pictures photos you ask for or she sends, and optionally some on her own. In Roleplay and Game it pictures key story moments by default (configurable), including the first reply of a new scene, and always pictures a photo taken in the story, whether you or another character takes it. The style adapts: phone-camera realism in Conversation, scene shots in Roleplay.
- **Continuity:** remembers each character's current outfit and mood for each chat. When Marinara builds a scene from a Chat, the outfit and mood carry into the scene. After End scene they come back, with a photo from the scene posted in the Chat.
- **Wardrobe:** "add this to your wardrobe" saves a named, detailed outfit on the character card. "Put on the red dress" wears it. Each outfit has a reference picture (its thumbnail), a folder of its photos, and 👍/👎 feedback that rewrites its description and keeps corrections for later pictures. Outfits are shown inside each character's folder.
- **Settings in Marinara:** keys and settings are kept in Marinara's storage for the extension, so clearing the browser doesn't lose them, and every device gets them. A status line shows what the extension is doing in each chat.
- **Character folders:** the panel's Characters section shows a thumbnail per character (their hearted reference). Each opens a folder with the reference, editable appearance, sharing, outfits, favourites and their photos (♡ heart, 👍/👎 likeness, ☆ favourite, 📸 another, 🎬 animate).
- **Find photos** opens search in a character folder. Combine words such as `#sunset balcony` to match tags, titles, captions, notes, prompts, models, providers and custom fields. Narrow the results by chat, favourites, hearts, ratings or moving photos. Search covers the selected chat’s gallery and the character’s 80 most recently filed pictures across chats. **Show more** adds 24 matches at a time. Search stays local and makes no provider calls.
- **Picture info:** ⓘ on any photo card or the chat hover toolbar opens every detail Likeness and Marinara hold about a picture (title, caption, tags, notes, prompt, model, size, date and the rest) in one list where every row is editable (id, url, chat and date too), plus fields you add yourself. Edits stay in Likeness, show on its cards, update the chat’s copy (title and caption), and **Save picture with info** downloads a PNG or JPEG with the title, caption, tags and details written into the file.
- **Redo, memory and galleries:** ✎ redoes any picture with an edited prompt and swaps it into the chat. In Chat, each photo comes with a short message from her, and every photo carries what it shows and why, so the character knows what she sent. Every picture is also added to the pictured characters' own Gallery in Marinara.
- **In-chat marker:** "📷 Taking a photo…" shows above the message box while a picture is being made, and disappears once it's posted.
- **Activity log:** a panel section listing every step and error, with Copy log, for reporting stalls.
- **Extras:** photo sets, 📸 "Another" (the next shot in a series), dares, an album of favourites, moving photos (🎬 Animate, can be switched off), and morning and night selfies.
- **Prompt adaptation:** prompts are built from each model's own input schema, use a negative prompt (or an anatomy hint for models that don't take one), and are worded differently for tag-style and sentence-style models.

## Install

Use the current build for character memory, scene memory and Docker controls. The [standalone 4.6.0 ZIP](releases/Chroma-Likeness-Marinara-4.6.0.zip) includes photo search for users who prefer the earlier browser-only client. Choose one ZIP and replace your existing copy.

1. In Marinara, go to Settings → Addons → Personal Extensions and import `releases/Chroma-Likeness-Marinara-4.5.1-server.46.zip`. If you're building from source, run `scripts/package.sh` first and import the ZIP it makes.
2. Approve it. Marinara asks again after every change to the extension.
3. Reload the browser tab. The Marinara server doesn't need restarting.
4. Open the Likeness panel, add your Venice and NanoGPT keys (and SpicyAPI’s for moving photos), and press **Auto-configure**. Turn Illustrator off in your chats; Likeness makes the pictures.

`relay/likeness-relay.mjs` is an optional local relay, needed only if a provider blocks requests sent from the browser (CORS). Run `node relay/likeness-relay.mjs` and put its address in the Relay setting.

## Repository layout

| Path | What it is |
|---|---|
| `extension/Chroma Likeness/` | Source: `manifest.json`, `extension.js` (everything; about 157 KB), `extension.css` |
| `releases/` | Marinara client ZIPs, the [portable Unraid installer](server/UNRAID.md#2-install-from-the-unraid-terminal) and the [Compose source bundle](server/README.md#install-or-upgrade) |
| `server/` | Docker worker, Compose definitions, tests and upgrade instructions |
| `relay/` | Optional CORS relay |
| `tests/` | Headless-Chrome tests against mocked Marinara, SpicyAPI and NanoGPT |
| `docs/PROJECT-HISTORY.md` | Version-by-version history: each problem, its cause and the fix |
| `docs/LOCAL-COMFYUI.md`, `docs/comfyui/`, `setup/` | Setup guide for ComfyUI with FLUX.2 Klein, the Windows setup script, and the exact workflows Likeness sends (made by `scripts/export-comfy-workflow.js`) |
| `docs/MARINARA-API-NOTES.md` | The Marinara, SpicyAPI and NanoGPT details the code depends on |
| `CLAUDE.md` | Briefing for an AI assistant picking up the work |

## Open issues

- 2.6.0 passed the mocked tests but hasn't been confirmed in real Marinara yet. In particular, check that `marinara.storage` is available to this extension (the status line says where settings are stored) and that scene links are detected (the status line in a scene says so).
- Scene links are found by field name patterns because Marinara's exact metadata names aren't documented. If a scene isn't linked, check the scene chat's metadata.
