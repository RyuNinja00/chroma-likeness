# Briefing for Claude

You are picking up **Chroma Likeness**, a Marinara Engine personal extension. Read `README.md` for what it does, `docs/PROJECT-HISTORY.md` for why things are the way they are, and `docs/MARINARA-API-NOTES.md` before touching any API call.

## The user

- Uses Marinara Engine, mostly on a phone. Chats in both Conversation and Roleplay modes, including scene chats that Marinara creates from an invite in a Conversation.
- Uses NanoGPT as their main text model provider. Pictures come from SpicyAPI, Runware, OpenUncensored or ComfyUI on their own PC (the "Picture provider" setting; RTX 4070 Ti 12 GB, 32 GB RAM, FLUX.2 Klein 9B (PornMaster) for new and hearted pictures, Lustify optional); video stays on SpicyAPI. Sogni was tried and dropped because the browser blocked it (CORS). Remove other providers rather than adding them back.
- Adult, uncensored use. Keep the adults-only anchor in every picture prompt. Hearts are only pictures an image model made (`madeByImageModel()`), never uploaded photos: likenesses are of invented characters, not real people.
- Has turned Marinara's Illustrator off in Chat and Roleplay: Likeness must make every picture itself. Don't rely on Illustrator, selfies or Marinara image connections.
- Wants things to work automatically: settings worked out from context, prompting that adapts to the model and chat type. Tests the extension live and reports what they see, often briefly ("no picture was produced"). Diagnose the cause from the code before changing it.

## Architecture (all in `extension.js`)

- Client runtime with `full_page_access`. The file is the body of an async function that receives `marinara` (`fetch`, `onCleanup`, `setInterval`, `setTimeout`, `clearTimeout`). Use those timers so Marinara can clean up.
- Storage, three layers:
  - `marinara.storage` (Marinara's per-extension storage) holds `config` (keys too), `lockedIndex`, `links`, and `state/`, `album/`, `lastScene/`, `link/` and `photos/` (each person's filed photos) entries. `store()` writes these through to it (debounced `patch`) and reads them from it first.
  - IndexedDB `marinara-chroma-likeness-v1` is a local cache, plus per-browser things: `jobs`, `watch`, references.
  - Card extensions on the character (`chromaLikeness…` keys) hold what should travel with the card: the heart, its traits, the closet.
- Picture providers: `imageProvider()` (`config.imageProvider`), `imageKey()`, `runwareKey()`, `ouKey()`, `comfyAddress()` (ComfyUI's "key" is its address). ComfyUI: `comfyCatalog`/`loadComfyCatalog()`, `config.comfyModels`, `config.comfy` (speed, likeness, detail); `renderPicture()` hands off to `comfyRender()` → `comfyImage()`, which builds the SDXL graph with `comfyGraph()` (hearts as IPAdapter Plus Face references, outfit pictures not sent). FLUX.2 Klein models (`meta.klein`) skip that: they go through the normal reference-edit prompt and `kleinImage()` → `kleinGraph()` (references as ReferenceLatent). Both run through `comfyRun()`. `adoptKlein()` switches to Klein once when it first appears. `scripts/export-comfy-workflow.js` writes both graphs to `docs/comfyui/`; re-run it after changing a graph. Handy Adaptive (RyuNinja00/handy-adaptive, `marinara/st-compat.js`, `comfy`) has a copy of the Klein graph and the same address guess: keep them in step. `setup/Setup-ComfyUI-for-Likeness.bat` is the Windows setup (models, shortcut, firewall, self-check); `setup/Test-Likeness-Pictures.bat` makes test pictures with a PowerShell copy of the Klein graph and speed rules, and installs the editor workflows from `docs/comfyui/ui/` (built by `scripts/build-ui-workflows.js`). Keep all copies of the graph in step. Gen and edit roles route through `providerOf()`/`catFor()` to `catalog` (SpicyAPI, schema-driven) or `runwareCatalog` (built-in `runwareKnown` list with reference limits). `render()` calls `runwareImage()` or `spicyImage()`. Runware models are saved in `config.runwareModels`; SpicyAPI's in `config.models`.
- SpicyAPI restyle (img2img) editors such as Z-Image LoRA editing have a `strength` input (`restyleField()`). They get strength 0.75 and a descriptive prompt instead of `referenceEditPrompt()`. Every model with an integer `seed` gets a random one.
- Model catalogues: SpicyAPI `/api/v1/models?includeSchema=1` (inputs are built from each model's schema, because unknown fields return a 400) and NanoGPT `/api/v1/models?detailed=true` (vision, structured output and reasoning flags).
- Main flows:
  - `render()`: wraps `renderPicture()` (which calls `runwareImage()` or `spicyImage()`) with the in-chat marker (`markerStart/markerUpdate/markerEnd`); `deliver()` ends the marker after posting.
  - `deliver()` → `postMedia()`: puts the picture in the gallery, then into the chat. In Roleplay the picture is attached to the latest message via PATCH `/extra`; in Conversation it's posted as a separate message. Then `refreshChatView()`.
  - `poll()` → `linkChats()` (scene ↔ Chat links, `checkReturns()` after End scene) → `pollContext()` → `planPicture()`: the writer decides who to picture and how, and returns JSON read by `replyJson()`. That JSON includes outfits, mood, `wardrobeAdd` and `wear`, which `absorbState()` applies.
  - Picture rules: a photo taken in the story (`takesPhoto()` on the user's last message and the latest reply) is always pictured unless story pictures are off, with one insisting retry. Conversation uses `config.initiative`; Roleplay and Game use `config.story` (moments/often/photos/off). `setStatus()` records why each reply did or didn't get a picture, for the status line in `paintArena()`.
  - Closet items: `{outfit, title?, auto, picture?, pictures?, votes?, notes?, prevOutfit?, at}`. Saved (`auto:false`) items are never pruned. `picture` is the outfit's reference and thumbnail, passed to `render()` as `outfitRef` (image 2, clothes only) with `notes`. Chat state `outfitKeys` says which saved outfit each person wears (`wornItem()`), and `sceneState()` substitutes that item's current description. `deliver()` files solo pictures with the worn outfit. `rateOutfit()` learns from 👍/👎. `outfitReference()` picks the reference (♡ choice kept; otherwise likeness-👍 first, never likeness- or outfit-👎). Two-person pictures add both outfit pictures as images 3–4 when the model allows. Over-limit prompts keep learned likeness details and outfit notes, and shorten the scene first. The Wardrobe section and the outfit folder dialog (`#chroma-likeness-wardrobe`) are built by `paintWardrobe()` and `paintOutfit()`.
  - Reference pictures: the main heart plus up to 2 extra hearts (`profile.extras`, `toggleExtraHeart()`, `ref.extras` with blobs). `refCapacity(model)` is the single source for how many pictures a model takes: a stated list maximum, else 2 for lists, 1 for a single picture field, and 1 when the rules aren't loaded. `render(…, outfitRef, heartExtras)` fills that room in a fixed order (solo: main, extra 1, outfit, extra 2; pair: both mains, then outfits) and never exceeds it. `capacityText()` is shown under the editing model and in the folder.
  - Redo (`openRedo()`/`redoPicture()`): ✎ on photo cards and the chat hover toolbar; the new picture replaces the old attachment in its message via PATCH `/extra`. Photo notes: the planner returns `caption`, `why` and (Conversation) `text`; attachment `prompt` = caption + why; in Conversation the photo message's content is her `text` (`config.photoText`). Character Galleries: `addToCharacterGalleries()` uploads to `/characters/:id/gallery/upload`, falling back to `/gallery` (`config.charGallery`, `copied/<id>`), and reports refusals once.
  - `animatePicture()`, `makeSet()`, `maybeDaily()`, the closet, the album and dares. Locked photos were retired in 2.8.0: `shouldLock()` always returns false and the setting is hidden; old teasers can still be unlocked.
  - Panel layout: Settings, Chat and character, Contextual chat photos, Generate a picture, Recurring friends, Characters. The Characters section shows a thumbnail per character (`paintCharacters()`). `openPerson()` selects that character and shows `personPane` in the folder dialog. That pane holds the controls that used to be in the Gallery, Album and Wardrobe sections, which no longer exist. The outfit folder uses the same dialog, with a ← back button. `note()` also writes into the open folder (`mirrorOut`). Photo cards in `paint()` show this person's pictures in the selected chat plus their filed photos (`photos/<id>`) from other chats, with buttons in one icon row. Tests open folders via `.person-tile` and use `#chroma-likeness-wardrobe` locators.
- Chat type comes from `chatArena(id)` (`conversation` | `roleplay` | `game`) and controls style through `styleFor()`, `styleGuide()` and `composeScene()`.

- OpenUncensored: `ouKnown`/`ouCatalog` (live list from `/v1/images/models` via `loadOuCatalog()`), `config.ouModels`, `ouImage()` (OpenAI-style generations/edits, b64_json). `ouSend()` falls back to the relay when the browser can't reach it (their CORS allow-list) and otherwise explains how to start the relay.

## Conventions

- Bump `manifest.json`'s version (and `manifestVersion` in extension.js, shown in the Activity log) for every user-visible change, and add a row to `docs/PROJECT-HISTORY.md` (problem, cause, fix) and update its version line.
- Keep a full copy of the previous `extension.js` before a big edit. Check it still parses: `node -e "new (Object.getPrototypeOf(async function(){}).constructor)('marinara', require('fs').readFileSync('extension/Chroma Likeness/extension.js','utf8'))"`.
- Avoid straight apostrophes inside single-quoted JS strings; the code uses ’. Write messages the user sees in plain words.
- Run all tests (see `tests/README.md`: four browser tests, `test_prompts.js` and `test_models.js`) before packaging. Package with `scripts/package.sh`, which builds `releases/Chroma-Likeness-Marinara-<version>.zip` with the `Chroma Likeness/` folder at the root.
- After installing a new ZIP, the user must re-approve the extension and reload the tab.

## Debugging with the user

- The panel's **Activity log** (`logStep()`) records each step: reply noticed, writer decision, SpicyAPI job states, gallery save, attach/post, chat-view reload, and failed requests. Ask the user to tap Copy log and paste it. Add `logStep()` calls for any new step.

## Known gotchas

- The user reaches Marinara over a Tailscale IP from a phone. Phones sleep and connections drop: polling pauses while the page is hidden, network failures are logged once per outage (`netDown`), SpicyAPI status checks and downloads retry, and a late picture is attached to the reply it was made for (`forMessage`), never dropped.
- Provider result links on Cloudflare R2 can't be downloaded by a web page (no CORS). `downloadPicture()` falls back to the relay, which allows R2 hosts, and otherwise explains how to start the relay.
- The writer over-reports `wardrobeAdd`; it is only applied when the chat actually asks to save an outfit.

- `crypto.randomUUID` is missing on plain-HTTP LAN origins, so use `uid()`.
- A CSS `display:grid` rule beat `[hidden]`, so there's a `!important` rule in the CSS.
- Marinara's chat view caches its messages and won't show messages added through the API until it reloads. `refreshChatView()` finds the React Query client through the React fiber tree and invalidates that chat's queries. If it can't, it fires visibilitychange/focus.
- In Roleplay, a separate message holding only a picture can get lost if Marinara is still finishing the reply (agents, trackers), so the picture is attached to the reply instead.
- Contextual mode skips replies that Marinara has already pictured, to avoid double pictures.
- Contextual photos start by themselves (`autoWatch()`) once keys exist, unless `config.contextOff`. Tests must press the contextual-photos button only when it reads "Enable".
- Writer models tuned for roleplay sometimes reply in character instead of JSON. `replyJson()` is lenient, and `planPicture()` retries once.
