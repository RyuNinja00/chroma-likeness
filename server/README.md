# Native Chroma worker (experimental)

**Unraid** · [Install the Docker worker and save provider keys](UNRAID.md). The standalone installer uses direct mode and preserves its appdata across upgrades.

The service now runs directly in Node.js 22. No Chromium, Playwright, browser profile, DOM emulator, or browser session is required for automatic processing. The ordinary personal extension remains the settings/manual UI. The worker uses Marinara's authenticated REST APIs and the approved extension's shared storage. The default setup leaves Marinara unchanged. [Optional shared scheduling](#shared-marinara-media-scheduling-and-comfyui) requires a derived Engine image. Both setups use the approved extension and an unprivileged worker.

## Live model checks

In **Settings → Server · image model limits**, choose **Check live SpicyAPI or Venice limits before rendering**, then save. The default keeps the bundled limits. The setting applies to direct Docker image jobs. Shared Engine workflows, Runware, OpenUncensored and direct ComfyUI keep their own model handling.

Use **Docker companion → Check saved models on Docker (no generation)** to refresh the saved generator and editor information and check an enabled video model if a SpicyAPI key is configured. The worker must be running and outside quiet hours. Resume paused jobs first. The check sends model metadata requests using the worker credentials. It sends no chat, prompt or photo, creates no media job and uses no local generation allowance. Results show each role separately. A positive result checks compatibility only. It cannot confirm available credits, render quality or future model access.

- Successful image metadata is cached for five minutes per account and endpoint in worker memory. The check button refreshes it immediately. Failed lookups stop a live render before upload. A normal generation job may already have used a writer call and reserved its image attempt.
- Live limits can reduce the number of inputs, shorten prompts and select a supported aspect ratio closest to the requested framing. Identity and a selected follow-up take priority over approved clothing and optional views. The saved pair fallback setting still controls alternate editors. Live checks do not change the model saved on the card or in Settings.
- SpicyAPI uses the individual model schema. Additional IDs ending in `/text-to-image`, `/t2i`, `/edit`, `/image-to-image` or `/i2i` can use the generic request builder in live mode. Choose the exact model ID. A model needing masks, multiple stages or unrecognized required fields can still fail the check. The custom editor does not gain the prompt tuning of a built-in model.
- Venice uses the image and inpaint lists. An offline, absent or ambiguous model stops processing. For models without aspect ratio options, the worker respects the listed dimension divisor.

## Group cards and editor fallbacks

Use worker **0.17.1** and client **server.46**. Check the active settings under **Docker companion**.

**Groups** · Leave **Other characters in a chat** on automatic to let ordinary writer checks discover groups. No additional check runs just for discovery. Two different members must each have evidence in two distinct visible replies from the same host within the last 16 turns. The worker counts speaker labels and also detects repeated named actions or dialogue attributions in English. For example, “Mia opens the door. Jess waves.” followed by “Mia said hello. Jess smiled.” provides two observations of each. Narration needs a collective title such as *The Twins* or independent evidence of both names in the host appearance. The writer must identify the group or an exact two-name card title must match both attributed members. Both members must be saved first. User messages, hidden turns, duplicate replies, quoted blocks and lists of names alone cannot establish a group. A saved main heart blocks automatic conversion.

The host remains in the roster. Choose its individual members for pictures and first portraits. A newly detected group cannot be rendered as one person. If the writer selected the host, that job skips and the next plan can use the saved members. When a chat has only group cards, scheduled photos prefer a hearted member. To correct a card across all chats, pause and drain Docker, select the host, then use **Recurring friends** to mark the group, keep it solo or reset automatic detection. Hearts, friends and outfits stay saved.

**Direct editors** · For SpicyAPI Z-Image Turbo or Base LoRA, choose the original **Repaint editors** preference. A small adjustment uses strength 0.5, an unspecified change uses 0.6 and a large repaint uses 0.65, within the live schema range. A major pose, setting or outfit change can go to Seedream 5.5, then 5.0 Pro, then Qwen. Choose Qwen first or turn handoff off to keep the repaint editor. Prices can vary. The worker checks candidate schemas before uploading any reference. If no candidate fits, a solo repaint stays on its selected model when available.

**Server · editor fallback** controls direct pair and missing-reference support independently of the repaint setting. It leaves shared Engine workflows and existing paid retry settings alone.

| Setting | Behavior |
| --- | --- |
| Keep the chosen pair editor (default) | Skip an incompatible pair. Stop if SDXL face support is unavailable. |
| Allow a compatible pair editor | Two saved hearts can use Seedream on SpicyAPI or Runware Edit Plus on Runware when the selected editor accepts only one. This can change the price. |
| Also allow written looks | Adds generation from appearance notes when SpicyAPI cannot use both hearts, a direct editor is unset on a supported provider, or a required SDXL IPAdapter node is missing. Each person needs usable saved traits or a dedicated look. Faces can change. |

A model lookup does not submit an image. The worker reserves the attempt before contacting the provider, so even a failed lookup can consume local allowance. It stops on authentication, connection or rate errors during selection. Written generation sends no reference photos and earns no heart match credit. Activity shows a successful handoff separately from a paid retry. A SpicyAPI prompt-length error on submission can trigger a single budgeted retry with a shorter prompt. The worker retains only the numeric limit from that error.

## Direct providers and moving photos

Use [worker 0.17.1 and client server.46](UNRAID.md#upgrade-worker-0171) together. Existing provider choices stay in place. The worker queues one job at a time across all monitored chats. A long clip or local render can delay other chats.

- **ComfyUI** · Set `CHROMA_COMFY_URL` on the Docker host to a trusted HTTP(S) origin reachable from the worker. Choose ComfyUI in Chroma. Pick models from the client catalogue or type exact filenames. The browser address never controls worker requests. Use the separate shared Engine setup for a credentialed connection or a custom graph. That setup keeps its own workflow.
- **SDXL** · Chroma uses the original speed, detail and likeness controls. Hearts require IPAdapter Plus Face. A pair can have zero, one or two hearts. A single heart applies to its own side. Clothing guidance stays textual with this face adapter. Missing dependencies can stop the job before rendering.
- **FLUX.2 Klein** · The worker looks up the chosen diffusion model, Qwen3 8B encoder and VAE, then uses the original reference-latent workflow. Approved references are uploaded to ComfyUI's input directory under content-derived names. Manage those files on the ComfyUI host. Preview output is downloaded only from that host.
- **OpenUncensored** · Choose generation and edit models. Save the key in the worker as `CHROMA_OPENUNCENSORED_KEY` or in Chroma. The worker uses the original size choices, known negative-prompt support and inline image results. External result links are refused. A recognized size or length error can use one additional counted attempt. A failed download or ambiguous response never triggers another generation.
- **Animate** · Enable moving photos, select an image-to-video model and save a SpicyAPI key on the worker or in Chroma. In the original chat select a visible, posted Chroma still and confirm Animate. This sends the description to the writer and the full image and motion instructions to SpicyAPI. Each clip uses one job, one writer attempt and one video attempt counted against the image allowance. A video can cost more than a still. The worker checks the provider's input schema and accepts MP4 or WebM results up to 30 MiB. Conversation gets a new message. Roleplay and Game receive an attachment on the source reply. An unavailable, hidden or changed source can stop the job. Source lookup searches the latest 320 messages. The local recovery spool also retains completed clips if delivery fails. Docker checks the selected model before the motion writer runs. An incompatible model consumes a local job claim but no writer or video attempt.

**Video delivery** · The worker saves clips to the first pictured character’s video gallery and verifies the returned URL and file bytes before posting. Confirmation grants permission for this one gallery upload. A failed read or mismatched file leaves the job for review. Check the gallery and chat before retrying. The browser can also [send a saved MP4 or WebM](../README.md#moving-photos) without starting a paid task.

**Video choices** · The client includes [Wan 2.2](https://spicyapi.ai/models/wan-2-2), [Kling 2.1](https://spicyapi.ai/models/kling-2-1) and [Kling O3](https://spicyapi.ai/models/kling-o3) alongside Wan 2.2 Spicy. Other SpicyAPI IDs ending in `/image-to-video` or `/i2v` are eligible if the current schema accepts one opening still and a five-second duration. Only the two known Wan 2.2 variants can omit the duration field. The worker selects 720p when offered and disables recognized optional audio switches. Unsupported settings, changed model choices and incompatible durations stop the request. Check the model and price before confirming. No automatic video model substitution or paid video retry occurs.

## Docker writer controls

Use **worker 0.17.1** and [client 4.5.1-server.46](../releases/Chroma-Likeness-Marinara-4.5.1-server.46.zip) together. Keep your existing monitoring settings and provider configuration. An active worker with the new controls advertises `writerTools: 1`. In browser mode or with older workers the original client controls still use the browser writer.

| Control | With this worker |
| --- | --- |
| Preview who would be pictured | Checks the latest visible reply against Docker’s eligibility rules. If eligible, the worker uses its own planner once and shows the cast and proposed description. A skipped check can return an explanation without spending a call. Automatic jobs may apply the usual retry, while a preview never does. |
| Draft from recent chat | Select one or two characters. Docker uses visible dialogue, scene state, saved outfits and available matched trackers. Choose **Use draft in scene box** to edit. The panel asks before replacing text. Sending the picture is a separate action with its own costs. |
| Surprise me | An alternative closet entry can still be selected locally. With no alternative, confirm one writer call for a suggestion. **Save and wear outfit** applies it to the selected character. |
| Server · collect outfits from chat | Off by default. Turn it on in Settings and save to add newly observed outfits during automatic writer checks. This uses no additional provider calls. To include ordinary replies, **remember changes between photos** is a separate paid option. |

A queued text tool can spend one job and one writer call. It never calls the image provider, posts to chat or advances the automatic cursor. Automatic monitoring continues independently. Jobs respect pause, quiet hours, cancellation and the rolling allowance. Selecting an unmonitored chat requires one-time confirmation. The latest result is held in that chat's shared extension storage until a later manual result replaces it. Results are snapshots of the chat at processing time. Recheck the cast if the conversation has moved on.

Closet collection stops at 15 temporary entries or 100 total entries per person. No existing clothes are removed. Use **Keep for good** or ask “Could you please save this outfit as Winter?” to keep an entry with its pictures and ratings.

**Continuity** · On a compatible editor, automatic sets of a single person without a heart can now use the first delivered frame as a visual reference. “More!” uses the latest verified worker delivery for that person in the same chat. Missing or incompatible references leave text continuity in place. The worker keeps the existing opt-in for extra frames. Scheduled greetings use the morning or night slot and prefer a primary character with a heart. Their schedule and default off setting are unchanged.

## Automatic photo checks

Available since worker 0.13.5 with client server.40. In **Chat (Conversation) · photos she sends on her own**, use **Only when asked** for requests, offers and photos being sent or taken. Try **Often** for natural opportunities such as an outfit reveal or a new place. **Sometimes** looks for more charged exchanges. An unsolicited picture needs at least three replies since the last picture on Often, six on Sometimes. In Roleplay and Game, key moments need three replies and vivid beats need two. Story **Off** disables automatic story pictures. Manual requests remain available.

The default **cues** mode checks for photo actions, indirect requests like “Show me your outfit”, short replies to a recent offer and sends like “📸 Here I am”. It also asks the writer to evaluate a scene when your initiative or story setting allows a spontaneous photo. The writer can decline. A possible cue alone does not authorize a second writer call. The worker can consider more replies than 0.13.4, so check your rolling limits.

In client server.46, **Server · photo checks** has three choices. **Use Docker’s setting** inherits the volume switch below. **Photo cues and initiative** or **Every eligible reply** overrides the switch. Save changes and look for **Photo checks** in Docker companion. Preview uses the same setting. Each photo plan considers up to 16 visible turns with the existing 21,600-character dialogue ceiling, reserving up to 6,000 characters for each of the two latest turns.

For the earlier client's broader coverage, you can ask the writer to check **every eligible reply** in all monitored chats, including replies during the gap between unsolicited photos. This sends more conversation context to your configured writer. **Each extra check can cost a writer call and one job even if it produces no image.** Review scope and limits before enabling. To set the Docker default on a direct Unraid installation run the following command.

```sh
docker exec chroma-likeness node photo-checks.mjs every-reply
```

Use `docker exec chroma-likeness node photo-checks.mjs status` to check the setting or `docker exec chroma-likeness node photo-checks.mjs cues` to switch back. For Compose use `docker compose exec chroma-worker node photo-checks.mjs` with the same argument. The setting persists in the worker data volume. It applies at the next eligible check and leaves jobs already started alone. No restart or cursor reset is required.

When an extra check finds a photo during a cooldown or with unsolicited photos off, the writer must confirm a current request, acceptance, offer, capture or send. A generic scene suggestion cannot authorize the render. Hidden messages, existing deliveries, paused jobs, disabled story monitoring and provider allowances remain protected. Memory-only checks still cannot render. [Conversation sets](#context-and-continuity) still require their own opt-in.

**Try a new exchange** in a monitored chat after the worker resumes. Allow the reply to settle for at least 15 seconds. In the Activity log, **planning** means the exchange reached the writer. **Writer declined photo** means it chose no picture. **No usable photo plan** can mean it suggested an unsolicited photo too soon or gave no event for an extra check. **Generating** means the job reached the image stage. Previous validation or truncation errors do not replay automatically. See the [comparison with earlier releases](MAIN-COMPARISON.md#automatic-photo-review).

## Recover saved photos

**Server-side automatic photos → Recent Docker jobs** shows the last eight worker updates across chats, including provider errors, timestamps, reported costs and the last step. Filter by **In progress** or **Needs attention**. The Activity log keeps a longer history. Older workers can show their recent jobs. Recovery requires worker 0.11.0 or later and the server.37 client or later.

1. Select the original **Target chat**. It must be in the worker’s monitoring scope. Pause server jobs and wait for Docker to finish the current job and acknowledge the pause.
2. Open **Recover saved photos → Find saved photos**. This also finds older jobs outside the recent eight. Compare the job ID and timestamp. If Docker already knows the gallery location, use **Open gallery photo**.
3. Check the chat gallery first. A failed upload confirmation can mean the original picture is already there. Confirm **Restore to gallery** only if you want a copy. The worker verifies the saved file and uploads it to that chat’s gallery. It leaves the chat messages, cursor, provider budget and local file alone.
4. Open the returned photo link and resume jobs once finished. If a recovery upload is unconfirmed, check the gallery before doing anything else. Docker records the attempt before uploading and never automatically repeats it. [Export the local file](#revision-9--durable-photo-recovery) if needed. The local copy continues to use disk space until you remove it.

The list covers pending review, cancelled after generation and gallery-only jobs with a saved file. A job that never produced a file cannot be recovered. Restoration does not reconstruct the original prompt, metadata or character learning. The worker rejects a request after five minutes, a scope change or a new pause.

## Writer response truncated

**Needs review · Planning** with `Writer response truncated` means the writing provider signaled a length limit. The worker stops that job before sending an image request. The writer call can still be billed. An earlier frame may already be in the gallery. Review the Activity log before requesting a new set. The worker never retries a truncated response automatically.

Since 0.13.4 the worker requests one compact JSON object. The requested output limits are 4,096 tokens per single photo or automatic frame, and 5,120 / 6,144 / 7,168 for a manual set of two / three / four photos. For model names that indicate reasoning, such as R1, o3-mini or a thinking variant, it requests 8,192 tokens and leaves temperature to the writer. These are ceilings. The provider may enforce a smaller limit and longer replies may cost more.

If the complete JSON object arrived at the limit, it still has to pass all normal checks. The worker never invents missing text or renders from an unfinished set. The Activity log and [terminal viewer](#inspect-a-rejected-photo-prompt) report the requested limit and any returned completion and reasoning token counts on truncation. If this keeps happening, compare those counts and the **Writing model** in Docker companion. A shorter-answering writer may help. The image model has not run at this stage.

## Inspect a rejected photo prompt

`skipped (prompt rejected by validation)` means the worker’s age check matched wording in a proposed photo description. The writer ran, but that job made no image request. The match alone cannot establish who was in the scene. In 0.13.3, a standalone “No minors.” sentence at the end of a longer description is removed before validation. All other scene wording is still checked. The Activity log and Recent Docker jobs show the reason and, for a set, the affected frame.

On **worker 0.13.3 or later**, start the viewer in a private terminal **before** sending a fresh request. Use the command for your running container.

| Installation | Command |
| --- | --- |
| Direct Unraid | `docker exec -it chroma-likeness node inspect-prompt.mjs` |
| Compose, from the existing project | `docker compose exec chroma-worker node inspect-prompt.mjs` |

The viewer waits up to five minutes for one event across **all monitored chats**. An age-check rejection shows the short job ID, frame if present, first matching term and proposed photo prompt. From 0.13.4, an incomplete writer plan at the output limit shows the job ID and a diagnostic with token counts. Partial text stays private. The viewer exits after either event. Check the ID against the Activity log. Press Ctrl+C to cancel. Keep the terminal output private. This uses a one-shot local pipe and adds no prompt to the ledger, Docker logs or shared settings. It cannot retrieve past prompts, and it shows neither the conversation history nor the complete writer response. If the photo succeeds or the writer declines, there is no validation event to display. The viewer itself makes no provider calls. A fresh request can incur charges.

A `reply` job covers one photo. An automatic set uses `auto-frame` for each photo. A manually queued set starts with `set-plan`. If an automatic frame fails validation, earlier deliveries remain and the remaining frames stop. A rejected manual plan generates no frames.

## Manual picture controls

Use client **4.5.1-server.46** with worker **0.17.1** or later. The worker advertises support in its heartbeat. Wait for that update before requesting a picture.

| Action | Behavior |
| --- | --- |
| Picture the last reply | Plan from the reply even if it already has an image. Roleplay and Game append to that reply. Conversation posts separately. |
| Regenerate or replace a picture | Choose a Chroma image from the latest reply by preview. Regenerate keeps both. Replace requires confirmation and updates just the selected attachment. Both reuse the saved scene and cast. |
| Gallery pencil or inline pencil | Edit the scene and choose either Docker action on a matching Chroma picture within the latest 100 messages. The original browser redo remains a separate paid option requiring browser credentials. |
| Queue scene on server | Submit a new scene with a chosen cast. An existing image no longer blocks another picture on a completed story reply. |
| Generate a photo set (server mode: Queue photo set on server) | 2–4 photos in Conversation, Roleplay or Game. Leave the shot list empty to plan from the scene field or the recent chat, or type 2–4 shots, one per line. One writer call plans the whole set (same people, place and light, each photo a little bolder), then each frame is one image call. Roleplay and Game frames attach to the latest reply; Conversation frames join the first photo’s message. Without a heart, frames 2+ use the first photo as their reference. **Send dare** queues a 3-photo set that answers the dare, with her caption on the first photo. Needs worker 0.7.0. |

| Picture her in it (outfit folder) | Queues a full-length scene that wears that saved outfit, whatever the writer suggests. Needs worker 0.8.0. |
| Another 📸 (photo card or chat toolbar) | Queues the next shot, one step bolder: the plan continues the picked photo and the photo itself is sent as a reference when the editor has room. It is never used as a likeness view for learning. Needs worker 0.8.0. |

## Parity details (0.8.0)

- **Appearance:** the worker uses the extension’s saved look (`appearanceGuess/` for AI-imagined, `appearanceExtract/` for card extraction) when it is newer than its own, so **Regenerate imagined appearance** now changes server pictures.
- **Likeness ratings:** **Gallery likeness ratings** defaults to Automatic: solo server photos made with the current heart are learned on the server, everything else in the browser. A saved server rating updates Marinara’s shared look when sharing is on.
- **Wardrobe phrases:** “Save this outfit as Winter”, “Save it as Date night please”, “Wear your Winter outfit”, and untitled “Add this to your wardrobe”, “save this outfit” or “keep this look” (titled from the outfit, never saved twice). The writer sees up to 16 saved outfits, the worn one first.
- **Prompt recovery** · The direct worker adapts prompts to the selected model and sends negative prompts to compatible Venice and Runware generators. It remembers prompt limits reported by Venice, Runware and SpicyAPI. If a fallback editor cannot accept both references, a pair may be generated from written traits alone, which can change the likeness. Venice can also suggest revised wording. The worker reserves a second image call for these recovery requests and records it in `imageRetrySubmittedAt`.
- **HTTP retries** · Direct Runware and Venice image requests can make up to three attempts on HTTP 429, 502, 503 or 504. Venice can also retry a rejected size as an aspect ratio. These attempts share the initial reservation. A gateway error can leave the upstream result uncertain, so provider charges may differ from the worker’s attempt count. A local network timeout does not trigger this retry.
- **Costs:** SpicyAPI and Runware costs are recorded per job and totalled per set. The Activity log shows the cost and any retry; the server line shows the set total.
- **Many chats:** chats whose last activity changed are visited first; every fourth turn follows the plain rotation so quiet chats are still checked.

## Spending controls and server tests (0.7.0)

- The insisting writer retry is a second provider call. It is reserved against the text allowance, recorded in the ledger (`textRetrySubmittedAt`) and skipped while server jobs are paused. A skipped retry shows `writer: "no second attempt: text allowance reached or jobs paused"`.
- While server mode is on, buttons that still call a provider from the browser (dare in browser mode, Picture her in it, Another, Animate, Draft, Preview who would be pictured, browser vision and the browser tests) are refused while server jobs are paused, and otherwise ask once per press, because the browser’s keys and calls aren’t counted in Docker’s limits.
- **Server-side automatic photos → Server monitoring scope** shows the saved scope instead of “All eligible chats”. Widening the scope asks first.
- **Settings → Docker companion → Test server writer / Test server picture** ask the worker to make one request with its own keys and models (the picture is not posted). Each is counted against the allowance and refused while paused. They also work in standby. The browser test buttons now say “in this browser”.

Each Docker action can spend one text call and one image call. A request outside the automatic scope needs separate one-time confirmation. It never changes monitoring, and still respects pause, limits, quiet hours and native generation. Sets, portrait retries and learning retain their previous scope. Automatic processing still skips pictured replies.

The original Gallery file is retained. The worker verifies the selected attachment, permissions, visibility, message and attachments before patching. Concurrent changes detected before the write stop delivery. Upstream read and PATCH are separate operations, so avoid simultaneous edits. Ambiguous writes require review. Never retry solely because the UI is slow.

The open chat uses the existing floating camera, spinner and status toast. The worker publishes the phase, short job ID, chat ID, revision, kind and time without photo bytes, text or credentials. A fast job may finish between UI checks. View the Activity log after reopening. See [comparison with main](MAIN-COMPARISON.md).

## Writer picture requests (0.6.1, 0.6.2)

These releases brought the browser photo rules to Docker. See [automatic photo checks](#automatic-photo-checks) for the current request and cadence behavior.

- A photo request, a photo being taken or sent, or a character posing for one is pictured at the **Heat** level saved in Chroma's settings (off, flirty, spicy or explicit; flirty by default), matched to the tracked mood.
- If the writer declines a clear request or camera action, the worker can ask once more within the text allowance. Manual actions ask directly on the first call.
- Every prompt starts with main's anchor, "All people shown are adults.", and girl/boy wording becomes woman/man. Any prompt or outfit that mentions a minor is still rejected. Venice runs with safe mode off.
- Outfits, tracker clothing and recurring friend appearances are kept as the chat states them. Only text that mentions a minor is dropped.
- In 0.13.5 the worker distinguishes a possible cue from a direct request. A passing mention can reach the writer for a decision without triggering an insisting retry.
- When the writer declines, the Activity log shows **writer declined requested photo** if you asked (after the insisting retry) or **writer declined photo** for an ordinary reply, followed by the writer's own few words. The log and the server mode line show the worker version; "before 0.6.2" means the container was not updated.
- Likeness and clothing learning, garment analysis and portrait retries keep their own ordinary-photo scope. Rebuild the shared Engine image after upgrading because it now includes `adult-rules.mjs`.

## Docker companion settings

Upgrade the worker and import client server.28. In **Chroma Likeness → Settings and diagnostics**, choose your writer and picture models as usual. The **Docker companion** controls appear above **Save settings**. They apply to all chats managed by this worker. The existing **Server-side automatic photos** section still controls monitoring, pause, resume and chat scope.

| Setting | Behavior |
| --- | --- |
| Server vision | Inherit Docker defaults, turn learning off, or choose RedPill or Venice independently of the writer. Choose a suggested model, enter a multi-image model ID or copy the browser vision choice. The worker requires its own key. Confirm the model and provider before sending photos. |
| Jobs, text and images | Each limit accepts 1–1000 per rolling 24 hours. Blank fields inherit the host settings. The default is 24 jobs. Blank text and image limits follow the job cap unless explicitly set on the host. Lowering a cap keeps previous usage. Docker environment limits are ceilings. |
| Idle checks | Choose 6–60 seconds. The default is 6 seconds. Busy jobs finish with their original configuration. Connection failures back off up to 120 seconds. |
| Quiet hours | Enter local ranges such as `08:00-09:00,22:00-06:00`. Check the worker time zone shown in the panel. These intervals supplement any host reservations. |
| Restore defaults | Clears the companion overrides in the form. Click **Save settings** to apply. Your existing writing and picture choices remain selected. |

**Save settings** first writes to Marinara. The panel shows a pending save until the worker reports the same revision. The worker also checks changes when paused or in standby. Use **Refresh worker status** to check immediately. A stale heartbeat cannot confirm a save. Invalid companion settings block new work until corrected. If another device saved newer settings, reload from Marinara before editing again.

The panel shows key locations without credentials. A reported key has not been authenticated against its provider. Rotate private keys on the host using the [Unraid key manager](UNRAID.md) or Compose environment. Server URL, network, time zone, mounted storage, host ceilings and direct versus shared deployment remain on the host. Shared ComfyUI uses the Engine connection and workflow. Camera, video and other browser-specific controls only affect supported paths.

## RedPill

1. Open **Chroma Likeness → Settings → Writing and vision run on → RedPill (OpenAI compatible)**. Choose the writing model or use **Custom model id…** with the full model ID from your RedPill account. Keep your existing picture provider and click **Save settings**.
2. In the [Unraid installer](UNRAID.md) enter the RedPill API key at the hidden prompt. For Compose set `CHROMA_REDPILL_KEY` in the existing private `.env` and rebuild the worker. The worker uses [RedPill chat completions](https://docs.redpill.ai/developers/quickstart) directly. A worker key takes precedence over a separately entered extension key. The worker never exposes its key to the client. Browser-based tools can use an optional key saved in extension storage and may depend on browser cross-origin access.
3. For optional server learning, select RedPill and a model ID in Docker companion or set the host default via the installer or `CHROMA_REDPILL_VISION_MODEL` in Compose. Use a model that accepts several images and structured JSON. This requires the worker RedPill key. It overrides Venice for both wardrobe and likeness analysis, independently of the writer. A blank setting leaves Venice learning unchanged. To clear a previously saved override in Unraid, enter a single `-`. The separate garment study CLI still uses Venice.
4. Refresh the extension after changing providers. Confirm the provider shown before sharing photos. Queued requests for a different provider are rejected. Cached observations are separated by provider and model. The worker preflight checks presence of settings only. Real requests may incur charges.

## Character memory

Select **Target chat** and **Character** under **Chat and character**. Open **Character memory** directly below. The header shows the selected person, their main reference, rating count and the current outfit in that chat. Choose **Refresh memory** to read edits from another device. Save any draft before switching characters or closing the panel.

| View | What you can do | Where it applies |
| --- | --- | --- |
| **Appearance** | Edit notes for the main heart. Open **Appearance history and sources** and choose **Use in editor** to review older notes or a cached description. Save to apply it. | Heart notes and up to five previous edits per heart live on the character card. The existing automatic sharing setting still applies. |
| **References** | View the main photo and up to two extras. **Make main** promotes a view, starts fresh notes and ratings, and moves the former main to the extras. **Undo heart change** restores one prior set. **Remove** only detaches the extra. | Card changes affect every chat using this character. Open **Browse character photos** to add another view. Model limits still apply. |
| **Outfits** | Review what the character wears now, choose **Wear again** for a recent description, or choose **Wear here** from the saved wardrobe. | Wearing an outfit updates the selected chat. A recent description is a snapshot. A wardrobe choice stays linked to the saved item. |

**Characters without a heart** can use **Save pinned look** for a consistent appearance across chats. A heart takes precedence. To return to automatic appearance, clear the pinned description and save. The separate first-portrait retry still starts fresh. Pinning applies to individual characters and recurring friends. Cached descriptions are suggestions and can reflect older card text.

**Linked scenes** carry outfits by default. Choose **Keep outfits separate** for one character to stop future transfers in both directions. This leaves existing outfits, other characters, mood and surroundings alone. Both chats must be monitored for Docker scene transfer. Each recurring friend has independent preferences.

**History and storage** · Pinned text, its last five edits and the scene preference live in Marinara extension storage per person when available. Outfit history starts with changes made after upgrade and keeps up to five previous descriptions per person, twelve total per chat, at most 600 characters each. **Clear outfit history** removes that person’s history in the selected chat. **Reset outfits and mood** also clears all outfit history for that chat. The saved wardrobe stays on the card. The worker sends the current outfit and available wardrobe to the writer. Earlier outfit snapshots stay out of the prompt.

These controls make no paid model calls. Use worker 0.13.0 or later with client server.39 or later. In active Docker mode the pin and linked-outfit controls stay disabled until the worker reports support. If another device has changed the same setting, refresh and review before saving again.

## Context and continuity

Select the **Target chat** and open **Generate a picture → Scene memory** in client server.38 or later. Review the location, time of day, story date, weather and activity. Edit a field or clear it, then choose **Save scene details** before switching chats. If another device or Docker changed that field, **Reload scene details** shows the latest values and discards your unsaved edits after confirmation. Resetting outfits and mood leaves these details intact.

Worker 0.12.0 and later fill missing details in a linked scene before planning the first picture, including a manual request. Both chats must be monitored, share a character and point to each other while the scene is active. Sharing a character alone never links two chats. When the scene ends, the worker brings details back one field at a time. If you changed the original location while the scene was open, the new location stays and the scene can still update the weather. Links opened by an older worker keep their original outfit and mood behavior until the next scene.

Reviewing, saving and transferring details make no provider calls. The latest messages and tracker updates can change what the writer remembers. To change the options below, open **Chroma Likeness → Settings** and click **Save settings**. All three switches default off. Each extra writer call uses the worker's job and text allowance. Each generated image also uses image allowance.

| Setting | When enabled |
| --- | --- |
| Server · remember changes between photos | Ask the writer to track clothing, mood, location and activity on otherwise unpictured eligible replies. These checks cannot request an image. Keep it off to limit writing costs. |
| Server · Conversation photo sets | Select **Allow explicit requests for two to four photos (one paid job each)**. Save, wait for Docker to apply settings, then ask “Send me three photos at the pier”. From 0.13.3, “Can you please send me 3 different pictures?” and “Four photos, please!” also work. Each frame has its own writer and image allowance. “More!” and “one more” continue from the last photo. One frame runs per turn of the worker queue. A new message, changed cast, provider failure or declined frame stops the set. Pending frames expire after 15 minutes of inactivity. Roleplay and Game keep one image per reply. |
| Server · when a linked scene ends | Share the last verified worker photo as an attachment in the originating Conversation. Both chats must be monitored and the worker must observe the active link before conclusion. This references the original gallery file. |

**Without additional writer calls** the worker can still read a matching Marinara tracker in Roleplay or Game, save state during normal photo checks and process simple wardrobe commands after a character replies. Try “Save this outfit as Winter” when the character has a known outfit, then “Wear Winter”. Use a unique saved title. A matching title is never overwritten. When a character changes one garment the writer is asked to keep the rest. The complete resulting description is stored. An exact match can restore the saved outfit key.

The worker also carries mood and shared characters’ outfits between linked chats. “Another one please” and “Different angle” use the last worker photo description and cast. These requests still use the normal approved references. The existing photo text setting controls short writer-supplied messages in Conversation.

With automatic friend discovery enabled, a writer proposal needs a known host and two distinct visible non-user replies naming the person. Narration and speaker labels count. The worker accepts at most two new friends per plan and four automatic friends per host. To undo an unused discovery, pause and drain Docker, select the friend marked **found in chat**, then choose **Recurring friends → Undo discovery of selected friend**. This suppresses rediscovery. A profile or wardrobe blocks removal. Newly saved friends become available on the next plan. Marked group cards are excluded as individual subjects. A balanced Appearance(...) block on a card takes priority over backstory. Extracted and AI-imagined looks use separate caches keyed by the visible card input. A heart takes precedence.

**Likeness feedback** weighs recent ratings for the active editor. Older ratings without editor information still contribute. Values are relative evidence scores, not calibrated probabilities. A reversal replaces the current vote and retains up to five previous votes on the card. The main heart always stays first. Extra approved views can change order when they have different feedback histories. Joint results contribute equally to the extras used.

## Install or upgrade

Use [the Unraid update](UNRAID.md#upgrade-worker-0171) for the paired client and worker. Older clients can keep running but do not expose the new Docker controls.

### Update an existing Compose worker to 0.17.1

1. Pause jobs in Chroma and wait for the drained confirmation. Back up Marinara, the worker volume and your private configuration. Keep the original project name, network, volume, Compose files and environment options.
2. In your existing Chroma checkout on `main`, run `git pull --ff-only origin main`. For a source-only installation, download the [0.17.1 worker bundle](https://github.com/RyuNinja00/chroma-likeness/blob/main/releases/chroma-native-worker-0.17.1.tar.gz) and its [checksum](https://github.com/RyuNinja00/chroma-likeness/blob/main/releases/chroma-native-worker-0.17.1.tar.gz.sha256). Run `sha256sum -c chroma-native-worker-0.17.1.tar.gz.sha256` beside the download, extract it into a staging folder and update the worker modules, package.json and Dockerfile in the original build directory. Keep the existing `.env`.
3. From the original `server/` folder, run the commands below. For shared scheduling, add `-f compose.yaml -f compose.shared.yaml` after **each** `docker compose`. Retain any other flags used by the original project.

```sh
docker compose build chroma-worker &&
  docker compose run --rm chroma-worker node doctor.mjs &&
  docker compose up -d --no-deps chroma-worker
```

4. In **Settings and diagnostics → Docker companion**, confirm one worker reporting **0.17.1**, the expected providers and the original chat scope before resuming. If verification fails, keep jobs paused and redeploy the previous worker with the same data volume. Avoid starting a second worker.

### First Compose installation

1. Back up Marinara and the current extension. Stop the previous compatibility worker and wait for existing jobs to finish. Do not run both workers.
2. Clone the private repository on the Docker host (authenticated GitHub access required), or pull the branch if already cloned:
   `git clone --branch main https://github.com/RyuNinja00/chroma-likeness.git`
3. From the root run `sh scripts/package.sh`. Import the generated ZIP for your checked-out branch, replace the previous copy, approve it, and reload all open Marinara tabs. Save your existing provider settings. The native worker supports RedPill, NanoGPT or Venice writing, Venice, Runware and opt-in SpicyAPI image generation/reference editing, explicit saved models, and the Heat level saved in Chroma (main's picture rules since 0.6.1). Legacy locked-photo settings no longer block startup (new locked photos were retired in the original client).
4. Find the actual Marinara network and internal service origin using `docker network ls` and `docker compose ps` in the Marinara stack. In this repository's server/ directory copy .env.example to .env and fill the actual values, including any required Marinara access credentials. The example origin is a placeholder. Keep .env private (chmod 600).
5. In server/ run `docker compose build`, then `docker compose run --rm chroma-worker node probe.mjs`. This verifies read-only API connectivity. Then run `docker compose run --rm chroma-worker node doctor.mjs` to check approval, shared storage, provider configuration, message history and volume readiness without paid requests.
6. Run `docker compose up -d` and `docker compose logs -f chroma-worker`. Verify a native worker standby status in the Chroma panel.
7. In Chroma's Server-side automatic photos section choose All eligible chats (includes future chats), selected target chat, or explicit chat IDs. Enable / update server monitoring, even if the old compatibility mode was enabled (native-v1 protocol required). Old replies are not replayed. Conversation initiative and story settings apply in the limited ways described below.
8. Verify ordinary contextual photos in at least two chats, then close all user browsers and trigger/observe a new eligible autonomous reply. Confirm gallery and message delivery, no duplicate provider calls, and opt-in morning/night scheduling.

## Shared Marinara media scheduling and ComfyUI

Version 0.6.0 supports **optional shared image execution**. Direct mode also supports ComfyUI and OpenUncensored as of 0.15.0. To share lanes, build a derived Marinara image and enable the worker overlay below. Stock Marinara exposes its queue inside the Node process. Its Gallery routes have chat, prompt and reference constraints. The small build-time change registers a consumer in the existing connections plugin. It opens no HTTP route and adds no service to the network.

The integration targets [Marinara Engine 743be3a](https://github.com/Pasta-Devs/Marinara-Engine/tree/743be3a04298f1286cf2120dda72fd12ec5badc5). It uses internal APIs and needs a compatibility check when Engine changes. The build refuses an unrecognized plugin layout. Test on a staging copy first. Never mount the worker ledger or Docker socket into the Engine.

### Set up the two containers

1. Keep your existing Compose project names, data volumes and private environment files. Pause and drain Chroma. Select the exact Marinara base image tag or digest that matches your installation. Build from the Chroma repository root.

   ```sh
   docker volume create chroma-media
   docker build -f server/Dockerfile.marinara --build-arg MARINARA_IMAGE="$MARINARA_IMAGE" -t marinara-chroma:0.7.0 server
   ```

2. In the existing Marinara Compose project, use the derived image for the Engine service and merge the following entries into its existing configuration. Retain the current ports, storage, network, authentication and other settings. Use your actual service name. Run one Engine replica and one worker on the same Docker host, with matching node UID and write access to the private exchange volume. Only these two containers should have access.

   ```yaml
   services:
     marinara:
       image: marinara-chroma:0.7.0
       environment:
         CHROMA_SHARED_MEDIA: "1"
         CHROMA_COMFY_CONNECTION: "${CHROMA_COMFY_CONNECTION:-}"
         CHROMA_COMFY_REFERENCE_CONNECTION: "${CHROMA_COMFY_REFERENCE_CONNECTION:-}"
         CHROMA_VENICE_CONNECTION: "${CHROMA_VENICE_CONNECTION:-}"
         CHROMA_RUNWARE_KEY: "${CHROMA_RUNWARE_KEY:-}"
       volumes:
         - chroma-media:/chroma-media
   volumes:
     chroma-media:
       external: true
       name: chroma-media
   ```

3. Configure the required provider in the **Engine** environment. Connection values are saved image model connection IDs from Marinara's authenticated `GET /api/connections`. Turn on **Queue media generation requests** in Marinara. Recreate the Engine service using the derived image. Keep the writing provider and optional clothing vision settings in the worker.

   | Picture provider in Chroma | Engine configuration | Execution |
   | --- | --- | --- |
   | Venice | `CHROMA_VENICE_CONNECTION` on api.venice.ai | Uses the saved connection key and Chroma's selected generation/edit models, with safe mode off as in the browser release. Use the same base URL and account as competing Engine jobs. |
   | Runware | `CHROMA_RUNWARE_KEY` | Uses Chroma's model and adapter inside the Engine queue. This Engine revision lacks a native Runware adapter. Only callers using the same endpoint and account lane serialize with it. |
   | ComfyUI | `CHROMA_COMFY_CONNECTION` and optionally `CHROMA_COMFY_REFERENCE_CONNECTION` | Uses the Engine model, workflow, key and custom headers. Browser ComfyUI settings are ignored. |

4. In the existing Chroma `server/` directory, always use both Compose files for shared mode, including for upgrades. The overlay adds the exchange mount alongside the original persistent ledger.

   ```sh
   docker compose -f compose.yaml -f compose.shared.yaml up -d --build
   docker compose -f compose.yaml -f compose.shared.yaml logs -f chroma-worker
   ```

5. Save the matching provider in the extension, then resume server monitoring. A missing host heartbeat, disabled queue or absent provider setting defers jobs before planning. A disabled or mismatched connection can still fail when the Engine resolves it. There is no direct retry. For rollback, drain and stop the worker, restore the original Engine image and use the original worker Compose file with a supported direct provider. Keep the original data volumes.

### How scheduling and cancellation work

The worker publishes a single bounded request with the ledger job ID. The Engine takes an exclusive claim before contacting a provider. Venice and Runware enter the live provider lane, global background permit and connection admission in that order. ComfyUI uses `generateImage` with background admission so Marinara takes its own lane, GPU turn and permit. Interactive work retains the Engine's foreground priority. Text writing and vision still use their own limits. Slurp only coordinates when it uses the same Engine process and matching media lane. Direct external callers remain independent.

If Marinara refuses background work during a foreground request or its 30-second idle window, Chroma releases the lane and permit. It waits 2, 4, 8 and then up to 15 seconds between admission attempts within the same exchange deadline. Each attempt uses the original connection. Only the Engine’s specific busy error before admission permits another attempt. Other errors, including uncertain provider responses, go to review. The worker reserves one image attempt for this job, including time waiting. A prolonged Engine quarantine can still exhaust the deadline. Rebuild the derived Engine image to pick up this change.

The exchange may temporarily contain private prompts, references and image bytes. Keys stay outside the exchange. The worker removes collected results after saving its recovery copy. The host sweeps leftover files after 24 hours. A 15-minute deadline covers queue wait and generation. Cancellation, pause or lost ownership signals the host to abort waiting or fetching. A provider may finish or charge for work already submitted. The bridge never sends a global ComfyUI interrupt. Worker restart collects completed output into the existing recovery spool for review, without another submission or automatic delivery. An Engine crash after submission may lose the upstream prompt ID. Inspect ComfyUI history or the provider if there is no result. Ambiguous jobs stay in review.

### ComfyUI workflows

Put ComfyUI on a network reachable from **Marinara**, for example `http://comfyui:8188` on a shared Docker network. Container localhost points to that container. Set any bearer or Basic credential and proxy headers on the saved Marinara connection. Test that connection in Marinara first. See [Marinara's workflow guide](https://github.com/Pasta-Devs/Marinara-Engine/blob/743be3a04298f1286cf2120dda72fd12ec5badc5/docs/media/comfyui.md).

Use the built-in basic workflow for text-only generation or a trusted API-format JSON graph with `%prompt%` in a node input. Use an ordinary still-image workflow with a single intended output. For editing, provide one slot per reference, up to four. Use `%reference_image_name%` for a LoadImage filename or `%reference_image%` for a raw base64 input. Number subsequent inputs with `_02`, `_03` and `_04` before the closing percent sign. Likeness references come first and an approved clothing reference comes last. Missing required slots and duplicate reference data URLs fail before generation because the Engine collapses duplicates. Only input values count as placeholders. A property name or node title cannot fill a slot. Enable Marinara's missing-reference placeholder setting only for graphs designed for it. The Engine handles upload, queue submission, prompt-specific history polling and output download. Model files, custom node dependencies, graph wiring and content controls need verification on your own ComfyUI installation.

## SpicyAPI image editing

Chroma now uses the same edit instructions in its manual extension tools and the optional native direct adapter. An explicitly saved Seedream 5.0 Pro selection stays on that model. An unset editor can still follow the live catalog. Check the selected editor in Settings before comparing runs.

| Selected editor | What goes into the request |
| --- | --- |
| [Seedream 5.0 Pro](https://spicyapi.ai/models/seedream-5-0-pro) | The first reference establishes identity. The prompt identifies other sources, describes the change and preserves details outside a targeted edit. |
| [Seedream 5.5](https://spicyapi.ai/models/seedream-5-5) | The requested result comes first. Numbered source roles distinguish people, alternate angles and clothing. Pair prompts keep names attached to each person's traits and garments. |
| [FLUX.2 Pro](https://spicyapi.ai/models/flux-2-pro) / FLUX.2 Dev | Up to three images. The change comes first, then the source roles, look, notes, keep list and anatomy, all in positive wording (FLUX.2 has no negative prompt). An eligible failed FLUX.2 task can retry once on Seedream 5.5. When a fallback editor accepts only one source, a pair can switch to text generation with written traits. |
| Z-Image Turbo / Base LoRA | Single primary heart, a description of the finished photo and a schema-checked repaint strength. See [editor fallbacks](#group-cards-and-editor-fallbacks). |
| [Qwen Image Edit Spicy](https://spicyapi.ai/models/qwen-image-spicy-edit) | One main heart in `image_url`. The change comes first, followed by what to retain. Clothing and learned corrections use words. No second image or pair edit. The 800-character target is Chroma's brevity setting. |

**Edit prompt budgets** · Seedream targets 3,300 characters overall with up to 1,400 for the scene. FLUX.2 targets 1,800 overall with up to 1,200 for the scene. Both use concrete details about framing, light, pose and garments. The builder reserves space for the requested change and reference roles, then trims optional detail when a provider reports a tighter limit. See [the recovery handoff](../HANDOFF.md#prompt-recovery-in-server40-and-worker-0131) for retries and billing.

For a local change, try **Replace the jacket with a green raincoat. Keep the pose and window light.** For a pair, select Seedream and give both people a heart. Name their positions and actions. Chroma assigns reference numbers in upload order. Avoid adding your own image numbers. A direct clothing replacement takes precedence over the saved outfit. For a lighting change, explicitly ask to keep the coat or other garment. The worker preserves local edit intent even when the writer describes the result in a new sentence. Follow-up shots preserve the prior moment. The builder reserves space for image roles, point of view and likeness feedback before trimming descriptive notes. A manual raw prompt skips this rewriting.

### Native worker opt-in

1. Pause and drain the worker. Select SpicyAPI for pictures and save one of the editors above. Choose Seedream 5.0 Pro, Seedream 5.5, FLUX.2 Pro, FLUX.2 Dev, Z-Image Spicy or Z-Image Spicy Pro for first pictures without a reference. Keep a supported RedPill, NanoGPT or Venice writing model.
2. Enter the SpicyAPI key in Chroma’s Settings and tap **Save settings**; the worker uses it (0.8.1+). Alternatively set `CHROMA_SPICYAPI_KEY` privately in the worker's `.env` (or the Unraid installer), which takes precedence. Use direct mode, not the shared overlay. SpicyAPI can also be the writing provider.
3. Review the monitoring scope and budget before resuming. Native jobs can incur provider charges. The existing worker serializes its own work. SpicyAPI does not participate in Marinara's shared provider queue. The adapter rejects shared mode to avoid silently bypassing scheduling.
4. For an authorized test, use one ordinary fully clothed adult character. Verify a small change against the same heart with each editor. Check the result for identity, outfit and framing. A reference photo for clothing needs separate provider approval and a compatible Seedream editor. Qwen uses the primary heart only.

The worker uses [committed media uploads](https://docs.spicyapi.ai/docs/media) and [asynchronous tasks](https://docs.spicyapi.ai/docs/tasks). It sends a stable job key, polls the original task and downloads the result without the API key. Storage links must use HTTPS on a recognized SpicyAPI, R2 or S3 host. A different storage domain requires review. A pause after submission cannot guarantee cancellation at the provider. Inspect the provider task before repeating an interrupted job.

The prompt source is `server/spicy-prompts.mjs`. Run `node scripts/sync-spicy-prompts.mjs` after editing it. The offline tests check the embedded copy, final client payloads and native transport with mocked responses. Live image fidelity, latency and provider-host compatibility are unverified.

## Transfer learning to a new card

Use this after importing an edited version under a new character ID. If the card already contains the same learning, there is nothing to copy. Keep the old card or a single-character Marinara JSON export containing Chroma data until you have verified the replacement.

1. Select the **new** main character in its chat. If monitoring is enabled, pause server jobs and wait for the drained status.
2. Open **Transfer learning to a new card**. Search for the old character in Marinara, including cards from other chats, or select an earlier native or compatible JSON export up to 24 MiB. For a large native export with a gallery, use the compatible JSON export. The client reads the file locally.
3. Choose likeness, missing outfits or both. Use **Review and copy learning**. Compare names, versions and IDs or the export filename before confirming. A matching name never triggers a transfer.
4. Verify the heart, refresh the wardrobe list and resume monitoring. Avoid simultaneous edits from another tab. Chroma rechecks both cards before submitting one nested update and reads the destination back. Marinara has no conditional card write covering those reads.

The transfer copies the main and extra reference images, current appearance notes, features and applicable likeness ratings. A different existing heart or learning blocks a likeness copy. For an identical heart, the client fills missing learning and ratings without replacing current entries. Wardrobe copies include saved descriptions, history, notes, votes and gallery links. Existing outfit keys and matching descriptions take precedence.

Only the selected main card receives the copy. The source, character text, friends, chat messages, worn selections, shared Marinara appearance and albums stay untouched. Photo links still depend on the original galleries. Pending proposals, local comparison caches, job IDs, approved prompt guidance and permission to send reference photos stay scoped to the original card. Review clothing again on the new card to authorize reuse. A deleted source without an export or retained profile cannot be recovered from the worker ledger.

## Retry first appearance

1. Select one character or recurring friend in a monitored chat. With the native worker running, choose **Gallery and hearted reference → Retry first appearance**, or enter `/retry` or `retry` by itself in Chroma’s **Scene or image prompt** field and queue it. This command belongs to Chroma’s panel. It does not intercept Marinara chat messages.
2. Confirm one writing call and up to one image call. Each confirmed request gets a new variation and uses the normal scheduling, cancellation and budget checks. The browser may close. The worker uses authored card details with no previous hearts, learned traits, clothing references or chat history. A fixed model or workflow can still yield similar results.
3. Return to Gallery to review the latest successful candidate for this chat. The worker neither posts to the conversation nor modifies a roleplay or game reply. Leaving the candidate alone keeps your current look. A new retry replaces the preview and leaves the earlier picture in the gallery.
4. Select **Use this look as the new heart** to start a new revision with blank notes, no extra references and no active ratings. The card keeps its wardrobe. If a previous heart existed, **Restore previous heart** brings back the preceding heart and extras and reactivates its learning. One previous reference set is stored on the card. **Clear heart and learning** also removes this backup. Accepting a portrait does not automatically rewrite Marinara’s shared image appearance.

## Browser rating access

In server.46, the gallery and chat thumbs can save a vote even when a browser vision request returns HTTP 401 or 403. The vote has no learned traits. Chroma checks Marinara’s character card response before reporting success. Clicking the same thumb again removes the vote.

Automatic mode prioritizes eligible Docker comparisons. Otherwise it can use the browser’s writing and vision provider, whose credentials can differ from Docker’s. After a denial it skips further automatic browser comparisons for that provider and model until you save settings or reload the tab. This does not change the server queue. A missing browser key or paused worker also leaves automatic fallback votes without a comparison.

- To skip all comparisons, choose **Server-side automatic photos → Gallery likeness ratings for this session → Save rating only**.
- To troubleshoot, check the provider named in the Activity log. In **Settings**, check access to the selected vision model and browser key. **Test writer + vision in this browser** makes small provider requests that can incur charges. The vision test uses a drawn circle.
- To compare an existing vote after resolving access, save settings, remove that vote, then rate the photo again. Failed comparisons are never replayed automatically.

## Server likeness ratings

Configure [RedPill vision](#redpill) or set `CHROMA_VENICE_KEY` and `CHROMA_GARMENT_VISION_MODEL` in the worker environment. Use a vision model that accepts at least two images and JSON output. This setting is shared with clothing analysis.

1. Enable native monitoring and generate a new solo photo with the character’s current main heart. Choose **Always on the server** under **Gallery likeness ratings for this session** to require server comparisons. Automatic mode can fall back to the browser. Server learning requires the new client and worker, a current heart revision and a solo worker output of at most 4 MiB in the selected chat.
2. Use the gallery thumbs and confirm the comparison. Only use fictional, clearly adult, fully clothed characters in ordinary scenes. A new comparison sends the **full heart and generated photo** to the confirmed vision provider and consumes one job and one text attempt. The queue holds one pending request per chat for up to 30 minutes. Monitoring must be active. You can close the tab once the request is queued.
3. Check the receipt in the server section. A positive rating reinforces matching details. A poor rating emphasizes differences to correct against the heart. The worker accepts only face, eyes, nose, hair, skin and build labels. It preserves manual traits. Up to three weighted features inform planning and new solo and paired image prompts. For Venice, Runware and ComfyUI, a single reference in a pair is assigned to its owner even when that person comes second. Changing the heart excludes ratings tied to its previous revision. Older unversioned votes keep their original behavior.
4. Tap the same thumb again to remove a vote. Reversing the vote can reuse the comparison stored in the local ledger when the model, photo and anchor still match. No new provider allowance is used for a cache hit. **Cancel queued likeness comparison** stops pending work. A submitted call can still be billed. A changed vote or reference during analysis prevents applying its result.

Worker mode checks the original job and current image hashes. After a new comparison the worker reads the gallery photo again before saving a vote or caching the result. It does not use arbitrary uploads, group images, old untracked jobs or another chat’s photos for this comparison. A failed or interrupted paid attempt goes to review without automatic resubmission. Learning adjusts future prompts and references. Model weights stay unchanged.

## Learning from character clothing ratings

Configure [RedPill vision](#redpill) or set `CHROMA_VENICE_KEY` and `CHROMA_GARMENT_VISION_MODEL` in the worker environment to use a Venice model that accepts multiple images and structured JSON. This is optional. The ordinary catalog, ratings and notes still work without a model.

1. Open **Server wardrobe administration**, pause and drain, load the wardrobe and select a saved outfit. Use a photo showing one clearly adult, fully clothed character in an ordinary setting. Check the image in the current chat gallery first.
2. Set the rating and choose **Rate latest solo outfit photo and learn** for a recent server image filed under this outfit. For existing gallery images, link the photo, refresh, select the reference and choose **Save rating and learn**. **Learn from saved rating** uses the rating already stored. The separate plain rating button never calls a provider.
3. Confirm the gallery IDs. **Compare up to four rated photos** includes the positive target, your selection and up to two or three other rated examples from this chat. Each selected image can be up to 4 MiB. The model receives only new or changed **full photos** in one paid call. Use a model supporting the selected count. **Reanalyze selected photos** forces a fresh comparison of the target and selection. Each paid analysis consumes one job and one text attempt. A saved rating survives a failed analysis. Check the receipt before trying again.
4. Refresh after acknowledgement. Review the previous description, the proposed clothing attributes and any differences. **Dismiss proposal** leaves the original description intact. **Approve description only** updates the card and current worn selection. Up to 12 previous descriptions are retained on the outfit. Stale proposals require fresh analysis.
5. **Approve and use positive photo** also permits sending that full target photo to the selected image provider for future solo images of the outfit in this chat. The worker checks the image digest and current rating. **Stop using clothing photo** revokes this use. Removing the link, downgrading the positive rating or manually editing the outfit clears the corresponding permission. A missing or replaced file can stop a render for review.
6. **Restore previous description** rolls back one saved description and synchronizes this chat’s worn selection. It also stops prompt guidance and photo reuse for that outfit. **Forget clothing observations** clears the local observations in this chat and clears the outfit’s pending draft, generation guidance and photo permission. Ratings, descriptions, prior versions and accounting records remain.

The worker remembers bounded garment attributes and hashes per chat, character, outfit and model. The memory holds up to the 24 linked references per outfit. Before proposing a change, the worker checks each contributing file against its saved hash, including earlier observations outside the current selection. This can read up to 24 photos locally. Only confirmed selections can go to vision. Approval checks the same evidence again. A changed file or invalidated observation requires a new review. For proposals made before 0.3.4, only the primary file hash is available. Unrated, unlinked and missing entries are excluded from the next proposal. Repeated clicks and duplicate image bytes never add votes. Cached reviews are free of new provider calls.

A preferred positive controls known details. Otherwise, at least two matching positive photos and a strict majority for the garment can correct a detail. A garment absent from the target needs support from a majority of positive photos and at least two examples. The review highlights disagreements and up to three specific details to keep, such as a coat’s blue color or a scarf’s checked pattern. Poor examples only identify details to reinforce when the same garment visibly differs. Approving text applies the approved description and up to three points of emphasis directly to matching solo and paired prompts in that chat, without sharing the example photos. Only the separate photo approval enables sending an example.

Quick rating corrections, approved learning and manual outfit edits now share one description history with up to 12 entries. Both wardrobe views recognize legacy saved descriptions. Undo restores the worn description in the selected chat and clears stale proposals, photo permissions and guidance. It leaves saved votes and gallery links intact.

This workflow records a structured description and comparison. It does not train model weights. It handles native catalog ratings, separate from legacy browser ratings. The approved card description travels with the card. Photo permission also requires the local ledger. The vision model can misread details and its classification is fallible. Review the proposed replacement carefully, especially when the original includes details outside the clothing vocabulary.

## Runtime details and limits

- One worker replica; persistent named volume holds a JSON job ledger, per-chat timestamp/ID cursors and exclusive process lock. Atomic file replacement and fsync reduce the risk of a partial ledger. Interrupted jobs are marked needs-review at startup, never silently charged again. Revision .8 uses Linux flock on worker.lock, which releases automatically when the process exits, even after SIGKILL. The lock file itself remains and must never be removed while any worker may be running. Before upgrading from a previous revision, stop the old worker completely; old versions use a different locking mechanism. Do not delete ledger.json. Start with Docker Compose or npm start, not node worker.mjs directly.
- The service discovers the exact approved Chroma extension via /runtime/client and reads /:id/storage; it never approves extensions automatically. It rechecks user mode/revision before paid calls and delivery. Browser automatic work pauses when server mode is enabled. Before switching scope or disabling, let any in-flight job finish and stop the worker to avoid races. No fallback if shared storage is unavailable.
- A conservative default of 24 automatic job claims per rolling 24 hours applies across all chats (including manual, skipped or failed attempts); adjust MAX_JOBS_PER_24H in .env. This limits provider exposure but is not a monetary budget.
- Sequential polling, at most one job at a time; skips old messages, already pictured replies, native/other extension image attachments, and known in-progress Handy image markers. A failure after claiming a job is marked needs-review; it is not automatically replayed. On 429/503 the worker pauses for 60 seconds. The persistent ledger is intentionally not pruned yet.
- Uses chronological catch-up across paginated message history, with a 15-second settling delay for native agents. Up to five pages of 64 messages are fetched per check; if history is incomplete, that chat pauses rather than advancing past an unseen reply. Long requests may still delay other chats. It is not a real-time event stream. Daily tasks are opt-in and use the server timezone. The native planner applies off/photos gates and reply-spacing limits for automatic photos when prior pictured turns are in the fetched history. Explicit photo requests bypass the spacing limit, but not a disabled story mode.
- Gallery uploads are MIME-checked, confirmed and attached to the intended roleplay/game reply or posted in a Conversation. Changed target replies are not overwritten. Shared per-character photo indexes and character-gallery copies are updated; failures in optional mirroring are marked in the ledger. Per-chat UI refresh is best effort. Native hearted reference editing reads version-1 card profiles and extra hearts; legacy IndexedDB-only hearts must first be migrated by the existing client.
- [Provider and action differences](MAIN-COMPARISON.md#native-model-checks-and-narrated-groups) include video model coverage, dynamic provider negotiation and visual continuity. Live provider and installed UI testing remain open.
- Optional CHROMA_NANOGPT_KEY, CHROMA_VENICE_KEY and CHROMA_RUNWARE_KEY environment variables take precedence over saved client keys. Delete unused client key copies only after verifying the native setup; existing manual features still need browser-accessible keys. Docker env values are accessible to Docker administrators; do not commit .env. No sidecar HTTP port is exposed. The worker uses Marinara admin/basic credentials only for Marinara; provider requests never receive those credentials.
- Slurp is a separate Marinara feature package. This service does not schedule or submit Slurp posts. Upstream describes Slurp as a feature package with local routes, generation/media flows and background schedulers; Marinara also has an image-account queue for its own jobs. See [built-in agents](https://github.com/Pasta-Devs/Marinara-Engine/blob/main/docs/agents/built-in-agents.md) and [image providers](https://github.com/Pasta-Devs/Marinara-Engine/blob/main/docs/media/image-providers.md). The native Chroma direct-provider queue is separate from Marinara's queue; use conservative quotas. Actual Slurp offline operation still needs verification on the installed Engine/package version.
- This is a functional prototype, not feature parity with v4.5.0. Do not merge to main before live deployment tests.

## Checks

Run from repo root: `node --test server/test/*.test.mjs`. The GitHub workflow checks module syntax and mocked integration. No real provider requests are made. Live API and Docker tests on your instance are still required.

## Reliability revision .3 (historical)

- Fixed JPEG/WebP uploads incorrectly named PNG, validated actual image file signatures, and added strict planner response validation.
- Restored ordinary photo framing, bounded two-person composition, basic outfit state and per-character gallery indexing.
- Added restart recovery and review counts, paginated history catch-up, private-context filtering, and browser completion notifications per chat.
- Native writers include RedPill, NanoGPT and Venice. Choose an image provider independently.
- No live installation or production provider request is performed by CI. Review pending jobs in ledger.json and the Chroma panel before changing modes.

## Revision .4: manual contextual jobs and Runware

- With native monitoring enabled, a manual request survives closing the browser and expires after 30 minutes. Every other scheduling tick is reserved for automatic work when a monitored chat is available. See [manual picture controls](#manual-picture-controls) for current scope and replacement behavior.
- Runware is available using the existing provider/model settings or CHROMA_RUNWARE_KEY. The adapter matches the response task UUID, accepts only bounded inline image data and validates the image format. It does not fall back to alternate providers when a request is declined. Test the selected model's dimensions and reference-image capability before unattended use.
- During long provider calls, the panel distinguishes an in-flight window from a confirmed recent heartbeat. This does not prove a stalled request is alive.
- Shared storage uses upstream shallow read/merge/write patches, not a transactional compare-and-swap. One native worker per installation, one pending manual request per chat, and no simultaneous config changes during switching are recommended. Keep older client revisions closed. No full-feature parity claim: direct manual prompt generation, other providers, complete wardrobe workflows, animation and shared scheduling with Marinara remain to be implemented or verified.

## Revision .5 — operating the native worker

- **Pause server jobs** keeps server ownership of automatic work, so browsers do not take over. An active paid request may finish; resume to accept more jobs. Pausing does not extend manual request expiry.
- **Cancel pending manual request** asks the worker to discard the selected chat's manual request before image generation begins. Cancellation is acknowledged when the worker processes it (including after resume). An already-started image request can still finish, and automatic monitoring remains independent.
- The job panel displays recent job IDs, states, failed stages, HTTP status codes, gallery-copy and post-delivery warnings, and the rolling 24-hour job allowance. It does not display stored prompts or credentials.
- Read-only reconciliation periodically checks interrupted delivery records against existing message attachment markers. It marks confirmed deliveries complete without contacting an image provider or reposting a photo. Unconfirmed jobs remain needs-review; missing gallery references and post-delivery index repair require operator review.
- Run `docker compose exec chroma-worker node status.mjs` from the server directory to inspect the atomically saved ledger snapshot. This is read-only and uses no provider requests. The ledger may not exist before the first job or cursor is saved.
- The native manual contextual request queue and provider support were unchanged in revision .5. Live deployment and Slurp interoperability still require testing on your actual instance.

## Revision .6 — native scene requests and cadence

- In server mode the existing **Generate and post** control becomes **Queue scene on server**. Select one or two chat characters or saved recurring friends and enter a scene (maximum 1800 characters). The worker uses one text planning call and at most one image call, rather than submitting raw scene text directly to the image provider. Ordinary non-sexual scenes are supported. The planner can decline a request; a declined request is recorded as skipped. No image charge is attempted for a declined plan.
- Scene jobs use an independent persistent ID, so acknowledgment loss or browser refresh does not repeat an already claimed job. Requests use the same one-per-chat queue, scope, cancellation, 30-minute expiry, and rolling job allowance as contextual manual jobs. They do not consume daily-photo markers. A scene request does not need chat history, and its requested cast must belong to the selected chat. Sets, video and advanced wardrobe tools remain outside this native route. Recurring friend profiles were added in revision .7.
- Automatic photo eligibility now respects the existing conversation initiative and story modes, with minimum reply gaps after a pictured turn (2/3/6 depending on mode). The worker detects common photo requests and camera/shutter actions, and avoids simple negated requests. This is a conservative heuristic, not a perfect reproduction of the client planner. Large backlogs and cross-extension coordination still need live testing.
- The selected scene is stored in the existing shared extension request record until replaced. Do not queue private information you would not want in the approved extension's shared storage or configured planning provider. No full feature parity or live compatibility is claimed.

## Revision .7 — recurring friends, likeness feedback and wardrobe continuity

- Native automatic and manual scene planning recognizes existing recurring friends stored under the owning character card's chromaLikenessFriends extension. A friend retains its own synthetic ID, reference images, learned likeness traits and photo index. Only owners actually in the selected chat are fetched; unknown or malformed friend IDs are rejected. The actual Marinara message speaker and character gallery use the owning character ID. A paired photo of a character and their friend is mirrored only once to that owner's gallery, with the existing copied/ marker updated after successful mirroring.
- The worker reads existing saved wardrobe entries for the main character and each friend. It refreshes a currently worn saved outfit from the latest card description and accepts only existing wardrobe keys belonging to the pictured character. Named items are prioritized in the bounded planner context. Invalid or stale keys are not assigned; unrelated wardrobe data is left untouched. Creating/editing named outfits and attaching outfit-specific photo references are still client-side; there is no automatic creation of friend profiles or full wardrobe management in this revision.
- Likeness feedback is read from existing per-anchor learning and ratings (face, eyes, nose, hair, skin, build), and the top three rated traits are included in the planner context. This does not retrain an image model. Actual visual fidelity requires provider testing.
- Automatic chat selection uses stable round-robin IDs rather than the changing API activity order; skipped and previously claimed replies now refresh the worker status. Manual requests continue to alternate with automatic scheduling.
- Limits: at most eight root cards in automatic mode, up to twelve valid saved friend slots per card, sixteen people in the automatic planner, forty valid wardrobe entries per profile with eight supplied to the planner. Unsupported friend references are omitted rather than blocking other valid profiles. Main-card reference errors remain explicit. No extra provider calls are needed to read profiles or saved wardrobes. The same native planner and provider restrictions remain in effect.
- Tests cover nested profiles, independent references, learned feedback, saved wardrobe selection, exact ownership, deduplicated gallery mirroring and stable chat scheduling. All are mocked; the actual Marinara Docker instance and paid provider requests are not exercised.

## Revision .8 — unattended restart and deployment diagnostics

- Production startup uses the Linux kernel's exclusive volume lock (util-linux flock), instead of an exclusive-create marker that could strand the worker after a power loss. Docker installs util-linux, and the worker must start through its image command or npm start. Keep exactly one worker per Marinara installation, use a local filesystem Docker volume, and stop older workers before upgrading. Do not unlink worker.lock; the existence of the file no longer indicates that a process owns the lock. A competing process exits with code 75. Existing ledgers and volume names are preserved.
- A persistent job-ledger write error is fatal. The process stops rather than running more jobs with unreliable deduplication. Docker may restart it, but if the volume remains unusable no paid job can be claimed. A failed ledger write is not acknowledged as a successful manual job. Fix disk space/ownership without deleting the ledger.
- Read-only doctor: run `docker compose run --rm chroma-worker node doctor.mjs` from server/. It verifies approval, storage readability and headroom (warning above 850000 of 1000000 bytes), supported provider/model configuration and key presence, chat scope, sample message history, job allowance and disk/ledger state. It does not authenticate against paid providers, mutate Marinara, or prove a live generation works. Exit code 1 means at least one check failed. The report excludes credentials and conversation text.
- Provider responses are now streamed with limits: 1 MiB for planner JSON, 48 MiB for encoded image JSON, and 30 MiB for direct image bytes. Oversized or invalid responses fail without an automatic paid retry. Limits protect memory, not image quality.
- No new image providers or multi-photo workflows were added in this revision. Tests cover the actual Linux kernel lock behavior, mock preflight diagnostics, simulated disk write failure and response size limits. Live Docker and provider testing remain necessary.

## Revision .9 — durable photo recovery

- Before uploading a successfully generated image, the worker writes its bytes into the private Docker data volume under spool/, fsyncs the file and records its SHA-256 digest, MIME type and length in the job ledger. A completed delivery removes the local recovery copy. Failed uploads, cancelled-after-generation jobs and uncertain delivery retain their local copy; provider calls are never automatically repeated. A crash before the image is durably saved can still lose that image.
- The recovery directory has a 512 MiB ceiling, reserves 30 MiB for the next image, and checks free disk space before generating. A full directory blocks new image calls. Files are unencrypted on the Docker volume; restrict access and use normal server disk encryption if needed.
- List recoverable images with `docker compose exec -T chroma-worker node recover-photo.mjs list`. Export a selected image with `docker compose exec -T chroma-worker node recover-photo.mjs export FULL_JOB_ID > recovered.png` (use the extension matching the listed MIME). Export verifies the checksum and never contacts Marinara or a provider. Upload recovered images manually if wanted; there is no automatic replay.
- After verifying the export, stop the worker with `docker compose stop chroma-worker`. To discard a selected local recovery copy and free space while preserving the ledger, use `docker compose run --rm chroma-worker flock --nonblock --no-fork --conflict-exit-code 75 /data/worker.lock node recover-photo.mjs discard FULL_JOB_ID --kernel-locked --confirm`. Then restart with `docker compose up -d`. Do not delete the ledger or lock file. Interrupted spool writes can leave unindexed files; inspect the stopped volume before removing such files.
- The status panel displays whether a local recovery record exists. This is not a guarantee that the image file has survived disk damage; export verifies integrity.
- CI adds a Docker image build and isolated runtime smoke checks (Node, flock, recovery modules). These are not a live Marinara integration test. No new image providers or multi-photo features were added.

## Revision .10 — native coordination and safe ownership handoff

- Chroma queries Marinara's existing GET /api/generate/status/:chatId endpoint before claiming a job and again before starting image generation. It defers when that chat is generating or translating. If native activity resumes during planning, it skips the image call and records the reason; this does not automatically retry paid planning. Roleplay delivery also rejects newly hidden replies and replies with a competing Handy image in progress or completed. The checks are best-effort, not atomic reservations. A missing or malformed status endpoint prevents new provider work; verify it with doctor on your installed Engine version.
- This is per-chat coordination, not integration with the internal per-provider media queue. The upstream implementation of shared media lanes is internal to Marinara; direct external image-provider requests still do not acquire those lanes. Slurp's own background scheduler remains independent. Use conservative limits or separate provider accounts until real-instance testing confirms behavior.
- To return to browser mode or change chat scope, pause server jobs and wait for the worker's drained confirmation. The acknowledgement is tied to the current revision and pause request; it is only written after the current worker tick has finished. Older revisions without this acknowledgement must be upgraded and running before using the new handoff controls. Scope-all activation no longer fetches every chat's history or saves a large ID list; the activation timestamp provides the baseline.
- The worker stops claiming new jobs when extension shared storage reaches 850000 bytes, leaving headroom below Marinara's 1000000-byte storage cap. Completed manual requests are replaced with compact receipts rather than retaining the raw scene. New album captions are limited to 300 characters; existing stored content is not removed. If storage is already near the cap, pause the worker and review/export data before removing unneeded records. No automatic deletion of saved wardrobes, references or gallery images.
- Mock regression tests cover native busy-state deferral, rechecking after planning, pause acknowledgement, storage pressure, compact receipts and status-route validation. The installed Marinara instance, shared provider queue and Slurp scheduling remain unverified. No new photo-set, video or ComfyUI generation adapters are included.

## Revision .11 — backlog recovery and fair manual scheduling

- Manual requests rotate among pending requests rather than always choosing the oldest. A busy or unsettled chat cannot monopolize every manual scheduling turn. Automatic work still has its reserved alternating turns.
- A bounded in-memory list of up to 32 blocked chats reports incomplete history and native generation activity. The status panel shows the number of blocked chats and a reason for the currently open chat. This is recent diagnostic state, not a complete persistent queue inventory.
- If a chat exceeds the bounded history catch-up window, select that chat, pause the worker and wait for its drain acknowledgement. Choose **Skip selected chat's automatic backlog** and confirm. The client captures the latest visible message ID and timestamp. The worker verifies the exact boundary, advances only that chat's cursor, and saves a durable request receipt together with the cursor. It never rewinds a timestamp cursor or deletes messages, photos, manual jobs or deduplication history. Pending automatic photos through the captured boundary are deliberately skipped; newer messages remain eligible. If the boundary cannot be found, no reset occurs. Keep the worker paused until the request is acknowledged, then resume. This is an explicit recovery option, not automatic unlimited catch-up.
- The new controls require matching server and client revisions. Existing paused workers from older versions may need resume and pause again to obtain a pause token. No production deployment or provider calls were performed. Full generation feature parity and Slurp interoperability remain pending.

## Revision .12 — real HTTP integration tests, visible scene delivery and separate provider budgets

- Manual scenes in Roleplay and Game now require an unpictured, completed reply. The client captures the reply ID at submission; the worker checks it again before planning. The direct scene planner still receives no transcript history. Conversation mode continues to post a separate photo message. Roleplay/Game attach to that exact reply instead of posting an empty standalone message that may not be visible. If the target disappears, changes or acquires an image, the worker does not overwrite it. Gallery response URLs must belong to the intended chat. Delivery confirmation searches paginated history before attempting a new write.
- A local HTTP integration fixture exercises the real Marinara REST client, headers, shared storage, multipart image upload and message POST/PATCH routes using synthetic garden scenes and a mock provider. It confirms delivery markers and preservation of existing reply metadata. This tests client/server request wiring, not an actual Marinara installation.
- Optional MAX_TEXT_CALLS_PER_24H and MAX_IMAGE_CALLS_PER_24H in server/.env independently cap provider submissions across all chats. Blank inherits MAX_JOBS_PER_24H (24 by default). Values must be integers from 1 to 1000. New work is blocked if any applicable allowance is exhausted. The existing job-claim cap still applies. The ledger records text and image reservation timestamps before the respective provider calls, counting errors and uncertain attempts conservatively; some reserved attempts may never reach the provider. Recent legacy claims are counted against both limits until they age out. These are attempt limits, not dollar estimates or provider billing records.
- The extension panel and read-only status command show separate rolling attempt totals. The doctor validates the settings. No additional image generation provider, photo set or video feature is introduced in this revision. Live multi-chat, Slurp and provider testing are still required.

## Revision .13 — live compatibility audit and resilient polling

- Run `docker compose run --rm chroma-worker node compatibility.mjs` from server/ after the doctor check. This read-only report samples up to two eligible chats in each mode (Conversation, Roleplay and Game), restricted to the active monitoring scope when enabled. It checks chat identity and character IDs, native generation status, real message cursor pagination, gallery metadata and a sample character card. No image bytes are fetched, no provider requests are made, and no messages or storage records are changed. Report output omits IDs, URLs, message contents, card contents and credentials. It can be shared for troubleshooting. Empty/unsampled modes are shown explicitly; they are not verified. The command exits nonzero if a sampled check fails.
- The API client rejects malformed list/storage/message responses and orders same-time messages by the same ID comparison as the worker. Repeated full history pages no longer waste the entire pagination allowance and are treated as incomplete. The new audit validates the actual installed API's cursor behavior rather than assuming every Marinara release is identical.
- Repeated top-level Engine/API failures now increase the polling delay from six seconds to a maximum of two minutes, resetting to six seconds after a successful tick. SIGTERM interrupts an idle polling delay but does not abort a paid request already underway. Persistent ledger failures still terminate the worker. This is not a provider retry mechanism.
- CI tests exercise redacted compatibility output, chat scope, repeated cursor responses, malformed API responses and retry delays. The actual live audit needs to be run on the Docker host. Provider authentication, real photo delivery, closed-browser behavior, Slurp integration, additional providers and full generation parity remain unverified or pending.

## Revision .14 — wardrobe administration, native everyday photo sets, provider reservation windows

### Wardrobe administration

The existing character-card wardrobe schema is retained, including separate friend closets. The native CLI supports listing, creating, editing, removing, selecting and clearing saved outfit descriptions. List is read-only. For mutations, pause native jobs and wait for the worker's drain acknowledgement; avoid simultaneous browser wardrobe edits. Commands from server/ (substitute actual chat and character IDs; friend IDs use OWNER~friend~SLOT):

```sh
docker compose exec -T chroma-worker node wardrobe.mjs list CHAT PERSON
docker compose exec -T chroma-worker node wardrobe.mjs save CHAT PERSON "Rain jacket" "Yellow rain jacket and jeans"
docker compose exec -T chroma-worker node wardrobe.mjs edit CHAT PERSON OUTFIT_KEY "Rain jacket" "Green rain jacket and jeans"
docker compose exec -T chroma-worker node wardrobe.mjs wear CHAT PERSON OUTFIT_KEY
docker compose exec -T chroma-worker node wardrobe.mjs clear CHAT PERSON
docker compose exec -T chroma-worker node wardrobe.mjs remove CHAT PERSON OUTFIT_KEY --confirm
```

Edits use narrow nested patches and verify the returned card; removal requires explicit confirmation. Worn-outfit text is updated for the selected chat when the selected item is edited or removed. Other chats reconcile stale wardrobe links when next planning. The existing browser wardrobe interface remains available. See [character clothing ratings](#learning-from-character-clothing-ratings) for worker learning, review and photo permissions. CLI arguments can appear in shell history; do not include sensitive information. The API does not offer transactional writes across card and chat state; check the card if a subsequent state update fails.

### Native everyday photo sets

Select **Server photo set** in the existing Create section. Enter two or three independent scenes, one per line, and select one or two existing cast members. This feature is Conversation-only. Each scene uses the same restricted native single-photo planner and supported provider configuration; no transcript history is sent. It is not a port of the original escalating sequence generator. Each frame has a persistent child job ID and independently consumes at most one text and one image attempt. Photos post separately as they finish. A declined or failed frame stops the remainder; a completed frame is not replayed after restart. Cancellation and expiry stop future frames, not an already submitted call. A partial set retains delivered images and any recovery copies. The legacy browser set control is unavailable while native monitoring is active.

### Provider coordination

Optional `CHROMA_QUIET_HOURS=08:00-09:00,23:00-01:00` in server/.env reserves daily local-time windows for other workloads. Set TZ to the relevant timezone. No new provider work starts during these windows; if a window begins during planning the image is skipped. Existing in-flight requests may finish. Pending manual requests retain their normal expiry. Invalid time ranges are rejected. This supplements the per-chat generation status check and persistent usage limits.

The default direct-provider setup retains per-chat checks and quiet hours. See [shared scheduling](#shared-marinara-media-scheduling-and-comfyui) for the in-process integration.

### Wardrobe consistency maintenance

Use `docker compose exec -T chroma-worker node wardrobe.mjs audit CHAT PERSON` to report whether the selected outfit is synchronized, absent, or stale. No writes or model requests are made. To repair a stale selection, pause and drain the worker, then run `docker compose exec -T chroma-worker node wardrobe.mjs repair CHAT PERSON`. If the saved item still exists, the current description is synchronized. If it was removed, only the obsolete selection key is cleared; the existing description is retained. Other characters and unrelated chat state are preserved. Edits check the closet again before submitting a card patch and verify state after a write. These checks reduce conflicts but cannot replace upstream transactional compare-and-swap; avoid simultaneous wardrobe changes.

## Revision .15 — native wardrobe maintenance interface

Open **Server wardrobe administration**, select the intended chat and character, and load the wardrobe. Pause the native worker and wait for its drain acknowledgement. The panel can queue explicit save, edit, select, clear, remove, audit and repair operations. The worker processes one queued operation at a time while paused. Only explicitly confirmed learning operations request vision analysis. Refresh the list after acknowledgement. The request is bound to the chat, character, control revision and pause token. Resume and scope switching are blocked while maintenance is pending. Removal requires confirmation. The worker saves a separate durable maintenance claim before executing; if interrupted or uncertain, it reports needs-review rather than automatically repeating a card write. Maintenance does not use paid job allowance. Completed request text is replaced with a receipt. Avoid simultaneous CLI or browser wardrobe edits; the upstream API still lacks transactional compare-and-swap. If a request reports needs-review, inspect the current wardrobe and audit before submitting another request.

No new image-generation capabilities or true shared provider lane were added. Live UI and Marinara integration testing remain pending.

## Revision .16 — clothing reference catalog

Server wardrobe administration now supports a per-outfit catalog of up to 24 existing still-image references, with preferred selection, positive/negative/unrated feedback, notes (240 characters), and link removal. Use the current chat's gallery image ID, load the outfit, pause/drain, and submit a reference operation. Refresh after acknowledgement. Only image metadata is processed; external URLs, other chats' gallery files, and video are rejected. Removing a link never deletes the gallery image. The catalog uses a distinct `nativeOutfitReferences` field; existing legacy pictures, votes and notes are preserved and are not migrated automatically. Linking alone makes no paid requests. See the learning section for the opt-in analysis and image sharing controls.

CLI commands (pause/drain for writes):

- `node wardrobe.mjs reference-list CHAT PERSON OUTFIT_KEY`
- `node wardrobe.mjs reference-add CHAT PERSON OUTFIT_KEY GALLERY_ID --confirm`
- `node wardrobe.mjs reference-prefer CHAT PERSON OUTFIT_KEY REFERENCE_ID`
- `node wardrobe.mjs reference-clear-preferred CHAT PERSON OUTFIT_KEY`
- `node wardrobe.mjs reference-rate CHAT PERSON OUTFIT_KEY REFERENCE_ID up` (or down/unrated)
- `node wardrobe.mjs reference-note CHAT PERSON OUTFIT_KEY REFERENCE_ID "Clothing detail"`
- `node wardrobe.mjs reference-remove CHAT PERSON OUTFIT_KEY REFERENCE_ID --confirm`

Prepend `docker compose exec -T chroma-worker` for Docker. Reference catalog writes use narrow verified card patches and the existing maintenance ledger. Live UI/card merge behavior is still subject to installation testing. Confirmed learning and image conditioning are available through the server wardrobe UI.

## Revision .17 — clothing reference library completion (metadata management)

The wardrobe panel now offers a gallery metadata selector and ID filter rather than requiring manual copying of IDs. It lists up to 250 matching records at a time, limited to local still images belonging to the selected chat. Inspect the image in the normal gallery before linking. Availability checks report available, missing, invalid metadata and other-chat links without downloading images. The explicitly confirmed cleanup removes only links absent from a successfully fetched current-chat gallery listing; ambiguous or malformed listings fail closed. Other-chat references, invalid-but-present records, existing gallery images and legacy wardrobe fields are preserved. A removed preferred link is cleared. Notes and ratings remain user-controlled.

Additional commands (with the usual Docker prefix):

- `node wardrobe.mjs reference-audit CHAT PERSON OUTFIT_KEY` (read-only).
- `node wardrobe.mjs reference-prune CHAT PERSON OUTFIT_KEY --confirm` (requires paused, drained worker).

Availability refers to gallery records, not on-disk image bytes. The catalog is metadata-only: no automated visual comparison, model conditioning or generation changes. Actual UI and API behavior still require live installation testing.

## Revision .18 — wardrobe reference review and reporting

The wardrobe panel displays ratings and notes together for the selected outfit, can review the catalog across all saved outfits for the selected character, and retains the selected outfit/reference after refresh when it still exists. Switching chats or characters during loading rejects the stale result. The review is metadata-only and does not call a model.

For a more detailed current-chat availability inventory, use `docker compose exec -T chroma-worker node wardrobe.mjs reference-report CHAT PERSON`. It reports per-outfit counts, preferred status, ratings, notes, and gallery metadata availability. Corrupt catalog records are flagged without modification. The report is read-only, requires no pause, and may contain private gallery identifiers and clothing notes; keep exports private. No automatic model conditioning or visual learning is introduced. The native catalog remains separate from legacy generator-facing fields.

## Standalone garment photo analysis and reference-conditioned product rendering

The optional `garment-study.mjs` command analyzes a local garment-only photograph (flat-lay or hanging clothing, no people or mannequins). It outputs a draft description from a fixed clothing taxonomy; it does not modify wardrobe data. The `render` mode uses the original garment image and a fixed retail flat-lay prompt to produce a standalone clothing product image, with provider safety enabled. No character IDs, chat history, gallery images or legacy likeness data are involved. Analysis is a model judgment, not a guaranteed content classifier. Review the input yourself before submitting. The commands are explicit, not background jobs, and do not attach outputs to chats.

Configure `CHROMA_VENICE_KEY`, `CHROMA_GARMENT_VISION_MODEL` (a compatible vision chat model) and, for rendering, `CHROMA_GARMENT_EDIT_MODEL` (a compatible multi-edit model) in server/.env. These commands make paid provider attempts and use the existing rolling usage limits, persistent ledger and quiet hours. Stop the normal worker first to avoid competing for the same volume lock. Use a local PNG/JPEG/WebP no larger than 4 MiB. Replace the MIME argument as appropriate. Commands transmit the input image to Venice; use only images you are authorized to share. No automatic retry or automatic wardrobe application. Review the learned description and use existing wardrobe edit controls if you wish to save it.

```sh
docker compose stop chroma-worker
docker compose run --rm -T chroma-worker flock --nonblock --no-fork --conflict-exit-code 75 /data/worker.lock node garment-study.mjs learn image/png --kernel-locked --confirm-garment-only < clothing.png > clothing-description.json
docker compose run --rm -T chroma-worker flock --nonblock --no-fork --conflict-exit-code 75 /data/worker.lock node garment-study.mjs render image/png --kernel-locked --confirm-garment-only < clothing.png > clothing-product.png
docker compose up -d chroma-worker
```

If a command fails, inspect its exit code before using the output file. The command does not maintain a separate recovery copy for its CLI output. Provider contracts: https://docs.venice.ai/api-reference/endpoint/chat/completions and https://docs.venice.ai/api-reference/endpoint/image/multi-edit . Live provider model compatibility has not been verified. This is a garment-only product workflow, not automatic visual learning from character gallery ratings or outfit conditioning in character photo generation.

## Local volume integrity audit

Run `docker compose exec -T chroma-worker node volume-audit.mjs` to inspect persistent data without reading image contents or contacting Marinara/providers. The report includes ledger validity and size, maintenance counts, free space, recovery directory usage, missing files, size mismatches, orphaned files and temporary files. No file is deleted or repaired. It intentionally omits job identifiers, filenames, chat identifiers and notes. For a stable snapshot stop the worker and use `docker compose run --rm chroma-worker node volume-audit.mjs`; an active worker can change the ledger or files during the audit. A nonzero exit indicates an error finding, while warnings still require review. This checks file sizes only, not checksums or actual image content. Also corrected an escaped-dot filename matching error in the spool quota accounting: existing `.image` and `.image.tmp` files now count toward the quota. The standard status command now reports maintenance counts separately.

## Native worker deployment bundle (0.6.2)

The CI workflow produces and verifies a reproducible, checksummed **native-worker source bundle** on code pushes to main and server-side, then builds Docker from the extracted bundle. The run summary records the checksum. Artifact upload is optional: manually dispatch Server worker checks with publish_bundle enabled if your account has Actions storage available; successful publication provides a native-worker-source artifact (repository access required; 14-day retention). Routine pushes do not upload artifacts. If storage quota prevents publication, use the local packaging command below against the verified commit. This is source, not a prebuilt container image or a replacement extension ZIP. The matching client manifest at this milestone is 4.5.1-server.28. The archive uses only an explicit allowlist from the exact committed Git tree; no local .env, live data, browser files, old ZIPs or untracked files are included.

To build the same bundle from a local clone:

```sh
bash scripts/package-native-worker.sh ./dist/native-worker HEAD
bash scripts/test-native-worker-package.sh
```

Verify the downloaded archive before extracting it: from the directory containing both the archive and its .sha256 file, run `sha256sum -c chroma-native-worker-<version>-<commit>.tar.gz.sha256` (substitute actual filename). SHA-256 detects corruption, not independent publisher authenticity; download from the authenticated repository. Extract into a new staging directory. Do not overwrite an existing .env or copy the archive's server folder over live data. When upgrading an existing deployment, keep the same Compose project name and named data volume; changing the project name can silently create a fresh ledger. Use the existing approved client UI and preserve its configuration. Stop and drain the previous worker, back up the persistent volume and Marinara data, retain your existing private .env, and validate the new build with doctor.mjs, compatibility.mjs and volume-audit.mjs before enabling monitoring. The local source package uses the same Dockerfile and Compose configuration as the branch. No automatic live upgrade or provider requests are performed by CI.

### Acceptance checklist

- [ ] Verified source archive checksum and matching commit; retained previous image/configuration and data backups.
- [ ] Existing Compose project and volume names confirmed; previous worker stopped; no concurrent replica.
- [ ] Docker build from staged worker source completed.
- [ ] Read-only doctor, compatibility and volume audit completed with findings reviewed.
- [ ] Client extension approved, matching configuration present; worker heartbeat visible in standby.
- [ ] Live application behavior checked manually on the installation before promoting changes. CI proves only synthetic tests and packaged runtime build, not real provider or Slurp compatibility.

If a preflight fails, leave monitoring disabled or paused, preserve the ledger and investigate; do not delete the volume to get a clean start. Roll back by rebuilding the prior verified source version against the existing compatible volume after checking its schema compatibility. This milestone adds distribution and acceptance checks, not new generation/provider capabilities.
