# Chroma Likeness handoff

Updated December 27, 2026 · [Client 4.5.1-server.46](releases/Chroma-Likeness-Marinara-4.5.1-server.46.zip) · Native Docker worker **0.17.1**

## Where to resume

Use `main` for installation. Develop on `server-side` and promote verified changes to `feature/picture-test` before an approved release. [Unraid upgrade](server/UNRAID.md#upgrade-worker-0171) · [Compose upgrade](server/README.md#install-or-upgrade)

## Client server.46 rating fix

The chat and gallery thumbs use the same rating handler. A browser vision 401 or 403 used to prevent the card write. The client now verifies a plain vote, pauses repeated automatic comparisons for the denied model and offers a session-only vote option. Docker comparison receipts and worker 0.17.1 are unchanged. See [rating access](server/README.md#browser-rating-access) and [regression tests](server/test/rating-access.test.mjs). Tests use mocked responses. Live account access remains unverified.

## Video gallery integration in 0.17.1 and server.45

The separate video playback fix used an earlier server.41 filename. The new client combines that work with server.44 and keeps previous ZIPs intact. Both upload clips to the character video endpoint. Docker compares the saved bytes with the original before posting. The client checks decoding for direct and saved clips. A failed upload or read leaves the rendered file available for recovery. Check for an existing message before trying again.

Verify [Send saved clip](README.md#moving-photos) in a disposable chat first. Offline tests cover correct ownership, wrong links, failed reads, failed decoding, gallery permission and attachment metadata. Live Marinara playback, provider calls and Unraid deployment still need verification.

## Native model checks and narrated groups in 0.17.0

Built on [a0468bd](https://github.com/RyuNinja00/chroma-likeness/commit/a0468bd). [Upgrade on Unraid](server/UNRAID.md#upgrade-worker-0171) and review [live model checks](server/README.md#live-model-checks).

- Direct SpicyAPI and Venice can use live model constraints. The metadata-only Docker check refreshes saved choices without exposing API keys or consuming a generation allowance. Existing configurations keep bundled limits. Check the worker report after saving.
- Confirmed five-second clips accept additional single-frame SpicyAPI models. Video selection is checked against the current saved ID before writer spending, upload and submission. Test incompatible settings first, then verify one authorized posted still in a disposable chat if live access is available.
- Narrated actors can corroborate a group when a collective title or card evidence supports the writer. Test a named duo and a solo guest conversation. New members enter the next plan. Solo overrides, existing hearts and exclusions still win.
- Offline tests exercise metadata, reservations, role mapping, confirmation and delivery. Remaining work includes live Unraid and provider verification, more complex video schemas, non-English narration and trusted handling of remote-only image results.

## Group cards and direct editors in 0.16.0

[Upgrade on Unraid](server/UNRAID.md#upgrade-worker-0171) and [settings guide](server/README.md#group-cards-and-editor-fallbacks). This milestone builds on 0a0cba7. The worker corroborates group proposals with repeated host-specific speakers, reads back member saves and honors a card-wide solo override. Z-Image repaint strength and handoff now follow the client controls. Pair substitution and written likenesses are optional. The worker checks alternate SpicyAPI schemas before upload and records the actual editor for feedback.

- Test with a disposable duo card, two visible labeled replies and an unrelated chat with separate speakers. Verify the host is excluded and member hearts survive a solo override and reset.
- Check small and large repaints, manual sets, two-heart pairs, and missing IPAdapter nodes using the offline provider fixtures. Live model availability, provider charges, rendered likeness, Marinara UI and Unraid installation remain unverified.
- Remaining differences include unlabeled ensembles, new members becoming available only on a subsequent plan, wider model negotiation, remote-only image outputs and additional clip models. Keep the native runtime browser independent and main unchanged.

## Native parity in 0.15.0

The [comparison](server/MAIN-COMPARISON.md#december-26-follow-up) and [Unraid upgrade](server/UNRAID.md#upgrade-worker-0171) cover the changes since `7dc58de`. No migration or background paid feature is enabled by installation. Locked photos remain out of scope.

- Exercise **Server · photo checks** in one monitored chat first. Verify that the worker reports the saved mode. Compare Preview with a fresh indirect request. Check 16-turn continuity, a three-photo set and refusals. Restore **Use Docker’s setting** to inherit the existing volume preference.
- Verify recurring friend discovery and rollback on disposable cards, mixed outfit edits and rating history, and correct reference selection when an editor has limited slots.
- Direct ComfyUI and OpenUncensored use the new optional installer settings. Check the model filenames and credentials in staging. Validate a local SDXL pair, a Klein edit and a five-second Wan clip if available. Review limits before any billable action.
- Live Marinara, Unraid, GPU rendering and paid provider calls remain unverified. Subsequent work includes broader video schema coverage and live model negotiation. Keep main unchanged pending approval.

## Docker writer controls and continuity in 0.14.0

See the [migration review](server/MAIN-COMPARISON.md#docker-controls-and-wardrobe-review) and [installation steps](server/UNRAID.md#upgrade-worker-0171). Keep main unchanged pending approval.

- Client server.41 queues preview, draft and outfit suggestions through the manual queue with an explicit text-only marker. The worker returns a bounded suggestion in the latest manual result for the selected chat. The result never enters the automatic cursor, image or learning paths. The UI checks the active chat and selection before applying edits.
- The optional collector retains up to 15 temporary outfits without evicting existing records. A save command promotes a matching temporary item in place. Automatic solo sets can reuse their first frame before a heart exists. Follow-ups verify the prior delivery in the ledger. Scheduled photos identify the slot and select a primary character.
- Verify using Docker-only keys on staging. Check that preview and draft spend at most one writer call each and no image calls. Switch chats before applying a draft, try the empty-closet flow, and confirm a kept outfit retains its history. In a test Conversation with sets enabled, check visual continuity across three frames. No live provider, UI or Unraid testing has been performed here.

## Automatic photo detection in worker 0.13.5

The [comparison and replay](server/MAIN-COMPARISON.md#automatic-photo-review) covers 4.5.0, standalone 4.6.0, server.40 and Docker. In 0.13.4 ten indirect examples stopped before photo planning. All ten now reach the writer. The earlier three-photo validation and truncation reports had already reached planning.

- The default checks now distinguish a cue worth evaluating from a clear request that allows an insisting retry. The writer gets the applicable initiative or story instructions and markers for prior deliveries. Keep server.40 and the current appdata.
- [Every-reply mode](server/README.md#automatic-photo-checks) is opt-in because it can spend a writer call and a daily job on each eligible reply. The switch is local to the worker volume. It requires no new provider keys or client import. Existing opt-in sets and manual controls are unchanged.
- Native tests cover routing, counts, refusal, unsolicited-photo gaps, disabled story monitoring, persistence, private context and simulated delivery. The optional Engine image now copies the planner dependency and has an isolated import check. Direct Unraid installs only need the worker upgrade.
- Live verification remains open. Confirm the worker version, scope and allowances, then try a fresh indirect request in Conversation, a narrator camera action and a new location in key-moments mode. Confirm one delivery per requested frame. Leave main untouched until approved.

## Photo planning in worker 0.13.4

Two reported jobs stopped with `Writer response truncated` before rendering. The previous planner rejected every `finish_reason=length` response, including a complete JSON object. The earlier logs cannot tell us whether either plan was complete or how many tokens were spent on reasoning.

- The native planner asks for compact JSON and allows 4,096 tokens for each automatic frame. A manual three-photo plan gets 6,144 tokens in a single call. Models identified as reasoning writers by name get 8,192 tokens and no forced temperature. Check [writer limits and diagnostics](server/README.md#writer-response-truncated) before changing providers.
- Only a complete response can proceed through the existing validation checks. A short manual set stops before the first render. Truncation never adds a paid retry or replays an old job. Both the log and the one-shot terminal viewer report incomplete plans without exposing partial text.
- Local coverage includes simulated provider limits, stopping after the second frame and exact provider counts in the mock HTTP flow. The live provider and Unraid installation still need verification. Check the reported worker version, then send a fresh request with photo sets enabled. Check for one delivery per frame and the token counts if the problem recurs.

## Conversation photos and validation in worker 0.13.3

- **Diagnose a skip** · [Inspect the next rejection](server/README.md#inspect-a-rejected-photo-prompt) to see the writer’s proposed photo prompt and first matching term privately. The Activity log identifies the age check, the frame for a set, and whether a recognized set request was limited to one photo by settings. Older rejections have no saved prompt.
- **Request three photos** · Enable **Server · Conversation photo sets**, save, wait for Docker to apply settings and send a new request. The worker recognizes polite requests like “Could you please send me 3 different photos?” and standalone counts like “Three photos, please!” The writer plans one frame at a time. The default remains one photo.
- **Validation** · The worker removes only the exact standalone “No minors.” disclaimer at the end of a description before checking the remaining scene. A flagged frame stops the sequence. No paid retry was added.
- **Verification** · Local tests cover mock HTTP delivery, stopping on a rejected second frame, private inspection and the existing client log. No live deployment or paid provider test was performed. For staging, check opt-in and allowances first. Each generated frame can incur a charge.

## Handy Adaptive compatibility in worker 0.13.2

[Worker 0.13.2](https://github.com/RyuNinja00/chroma-likeness/commit/29a2e6cb548946541e675d8f0399678ef2f841d8) pairs with the unchanged server.40 client and [Handy Adaptive](https://github.com/RyuNinja00/handy-adaptive/blob/main/docs/MARINARA.md#using-handy-with-chroma-likeness). The worker removes `<handy>` and legacy `<pics=…>` controls from writer context and photo detection while preserving the original reply for delivery. It allows 25 seconds from the reply timestamp for explicit Handy picture requests. It checks tagged replies before rendering and again before delivery, including separate Conversation posts.

Handy marks the saved reply with `extra.handyPicture`. A drawing or completed picture blocks a second delivery. A failed request lets Chroma apply its own picture settings. There is no atomic lock between providers. If Handy claims the reply during rendering, check the Gallery and Activity log before retrying. A provider may have billed the render.

**Verified build** · [GitHub checks](https://github.com/RyuNinja00/chroma-likeness/actions/runs/50960702973) passed. Local checks passed 365 worker tests, 23 HTTP cases inside the packaged Docker image and 40 combined browser checks against [Handy #41](https://github.com/RyuNinja00/handy-adaptive/pull/41). The browser suite passed on rerun after a picture-settings timeout. These checks used mock services. To reproduce the combined run, put both repositories side by side and follow [Handy’s compatibility test instructions](https://github.com/RyuNinja00/handy-adaptive/blob/main/docs/BEHAVIOR.md#marinara-coexistence-with-chroma-likeness).

| Download | Use |
| --- | --- |
| [Client server.40](releases/Chroma-Likeness-Marinara-4.5.1-server.40.zip) | Import in Marinara for a fresh install or an older client. |
| [Portable Unraid installer](releases/Chroma-Unraid-0.13.2.sh) | Direct mode. [Verify the checksum and install](server/UNRAID.md#2-install-from-the-unraid-terminal). |
| [Worker source bundle](releases/chroma-native-worker-0.13.2-29a2e6cb5489.tar.gz) and [SHA-256](releases/chroma-native-worker-0.13.2-29a2e6cb5489.tar.gz.sha256) | [Build with Compose](server/README.md#install-or-upgrade). Preserve the existing project and volume. |

Both worker downloads were built from commit `29a2e6c`. For a later release, regenerate them with `scripts/package-unraid.sh` and `scripts/package-native-worker.sh` from the desired committed revision.

## Prompt recovery in server.40 and worker 0.13.1

[The supplied patch](https://github.com/RyuNinja00/chroma-likeness/commit/f888f9b438825d5f63fe2195f3ab094318ae5f99) updated [provider handling](server/providers.mjs) and [shared prompts](server/spicy-prompts.mjs). The follow-up build corrected two-person wording in the browser and the worker’s retry log.

| Area | Current behavior |
| --- | --- |
| Model prompts | FLUX.2 edits use positive wording with a 1,800-character target and up to 1,200 characters for the scene. Seedream distinguishes new outfits from local edits. Qwen preserves details outside a requested change. |
| Reference limits | If the fallback editor only accepts one reference, a two-person request can switch to text generation. The browser explicitly requests two people and retains both sets of written traits. Likeness can vary without the photos. |
| Direct worker | The worker remembers reported prompt limits and rebuilds long requests. Runware errors retain details. Venice can retry rejected dimensions using an aspect ratio or use suggested wording after a refusal. Shared Engine scheduling follows its own path. |
| Retry accounting | The worker reserves a second image attempt for a recovery plan. Temporary HTTP errors on direct Venice and Runware calls can trigger up to three transport attempts within one reservation. After an ambiguous gateway response, check provider history and the gallery before manually retrying. |

## Upgrade and verification

1. **Browser only** · Existing server.40 remains usable. For an older client, replace it with the ZIP above, approve it and reload all Marinara tabs. The separate standalone 4.6.0 ZIP predates this patch.
2. **Docker installations** · Pause jobs, wait for the drained confirmation and back up Marinara and worker data. Replace the existing client with server.41 and approve it. Update the existing worker using [Unraid](server/UNRAID.md#upgrade-worker-0171) or [Compose](server/README.md#install-or-upgrade), keeping the current appdata or project and volume. Run one worker.
3. **Before resuming** · Confirm the client version in the Activity log and worker 0.14.0 in the panel. Check models, credential sources, monitoring scope and spending limits. Resume only after the worker reports the expected settings.

**Earlier checks for 63bba19** · [GitHub worker checks #196](https://github.com/RyuNinja00/chroma-likeness/actions/runs/50927508976) passed. Local verification passed 357 server tests, including [nine supplied recovery tests](server/test/prompt-recovery-improvements.test.mjs) and the [retry accounting regression](server/test/context.test.mjs). Eight JavaScript suites and nine mocked browser suites passed during integration. The packaged ZIP passed the prompt and Venice checks. [Reproduce the checks](#reproduce-the-checks).

**Next check** · On staging, compare a solo edit, a two-person scene and a wardrobe change. Record the provider and model, whether references were used, the retry reason, output count and billed attempts. Check for a single delivery before repeating a request. Keep credentials, private prompts and photos out of shared reports.

[Runtime and storage](#runtime-and-data-ownership) · [Provider routing](#provider-routing) · [Remaining staging checks](#next-work-in-priority-order)

## Earlier milestones

The sections below record previous builds. Use the versions, branch and upgrade instructions above for current work.

## Character memory (0.13.0 / server.39)

- The panel reads the selected card and shared state on demand. Card notes retain five previous entries per revision. Reference promotion uses the existing single rollback slot. Pinned appearance and the outfit transfer switch live in `characterMemory/<person>`. The worker advertises `characterMemory: 1` in its status.
- Keep `rememberOutfits` in `server/character-memory.mjs` and the extension aligned. The bounded `state/<chat>.outfitHistory` contains text snapshots. The worker checks for manual changes during planning and image generation. Linked scenes use the current transfer switch on entry and return. Snapshot checks reduce conflicts but Marinara still patches whole storage keys.
- See [controls and limits](server/README.md#character-memory), `server/test/context.test.mjs` and `tests/test_character_memory.py`.

## Linked scene memory (0.12.0 / server.38)

- The worker checks reciprocal, monitored scene links before planning from either side. It stores a hash per field in `nativeLink/<scene>` to protect edits in the original chat on return. Older links have no baseline for these fields.
- The client edits location, time, date, weather and activity in `state/<chat>`. Save merges changed fields and checks for conflicting values. Marinara patches whole top-level keys, so simultaneous writes between the last read and the patch can still race.
- Browser-only scene detection is unchanged. The extra cross-chat transfer is specific to Docker. See `server/test/context.test.mjs` and `tests/test_scene_memory.py`.

## Docker jobs and gallery recovery (0.11.0 / server.37)

- Job cards use the existing eight `recentJobs` snapshots. Only workers advertising `galleryRecovery: 1` enable in-panel recovery. The browser reads the selected target chat and requires the current drain acknowledgement.
- `serverPhotoRecovery` holds one five-minute list or confirmed restore request per installation. Its receipt is `serverPhotoRecoveryResult`. The worker checks the monitoring scope, selected chat, revision and pause token. Lists show 12 entries per page and omit prompts, credentials and file contents.
- `server/gallery-recovery.mjs` rejects ambiguous job prefixes, verifies the file using `PhotoSpool.read` and persists `restoreAttempt` before uploading. A known gallery path is returned directly. After an unconfirmed upload, use local export. Recovery keeps the file and does not change chat messages or call a provider.
- Tests live in `server/test/recovery.test.mjs` and `tests/test_jobs.py`.

## Find photos (server.36, client only)

- Import the server.36 ZIP, approve it and reload. Worker 0.10.0 and its storage format are unchanged.
- Search includes the selected gallery and the character’s recently filed pictures. Opening an older chat makes its full gallery available. The client keeps the worker’s **Use fresh look** review action.
- A caption edit in server mode updates picture info, favourites and the chat attachment. It leaves `photos/<person>` to the worker so an older browser snapshot cannot replace a newly filed picture or its learning details.
- `tests/test_gallery.py` covers server mode. The Roleplay mock now provides shared storage so the client can verify browser mode before polling.

## Heart descriptions and outfit learning on Docker (0.10.0 / server.35)

- **Why:** with server mode on, hearting and outfit 👍/👎 asked "This vision call runs in this browser…" every time; only likeness ratings had a worker path. The owner chose to move them to Docker.
- **Worker:** `server/card-vision.mjs`, run in the learning turn after likeness feedback. Request `serverCardVision/<chat>` `{id,at,revision,person,confirm,visionProvider,visionModel,kind:"heart",anchorRevision}` or `{kind:"outfit",key,path,direction}`; result `serverCardVisionResult/<chat>` `{id,status,detail,kind,person}`. Checks: provider/model unchanged, character in the chat, heart revision or outfit vote unchanged, allowance, quiet hours, pause. Card is re-read after the call; any change → `changed`, nothing saved. Heart: features + traits (traits kept when the owner wrote them by hand). Outfit: description/prevOutfit/notes like the browser `rateOutfit()`. Ledger kinds `heart-description`, `outfit-learning`, counted as text calls. Heartbeat `cardVision:1`.
- **Client:** `queueCardVision()`; `heart()` and `rateOutfit()` use it whenever server mode is on and no longer call browser vision then (outfit vote saved at once). Receipts logged as "Docker · Heart description / Outfit learning: …".
- **Needs:** a server vision model (`manage.sh keys` → RedPill multi-image model ID). Without one, the extension says so and sends nothing.
- **Still in the browser:** likeness ratings on photos Docker didn't make with the current heart, and the Settings writer + vision test.
- Tests: `server/test/card-vision.test.mjs` (8). Not tested live: a real RedPill/Venice vision model's answers.

## Dares in Roleplay on the server (server.34, client only)

- **Send dare** in Roleplay/Game with server mode on failed with "Choose a completed, visible character reply.": it posted the dare, then checked the newest message (the dare) as the reply to attach to. `setReplyFor(id, dare)` now finds her newest reply first; the button calls it before posting. Her reply may already have a picture: the worker's Roleplay sets attach with `append`, which `manualTarget()` allows. Ordinary sets still need the newest message to be her reply.
- `workerVersionOf()` said "before 0.6.2" with no check-in at all; now "version not reported yet" unless a worker checked in without a version.
- Tests: `photo-set-ui.test.mjs`, `activity-log.test.mjs` (fail on server.33). No worker change, so no Unraid update needed; only the ZIP.

## Review of the extension and worker (0.9.1 / server.33)

**Asked:** review the handoff, then the extension and server code for errors and conflicts, and fix them.

**Fixed:**
- **Unrecorded paid retries.** `image()` treated a missing `onImageRetry` hook as permission. The server test picture (`diagnostics.mjs`) has no hook, so a Venice refusal or a failed FLUX.2 task made a second paid call that was never reserved or counted. A retry now needs the hook to return `true`. Test: `image-recovery.test.mjs`.
- **FLUX.2 fallback too broad.** `fluxFallback()` (0.9.0) retried on Seedream 5.5 after any error: 401/402/403/429, server errors, and a download that failed after a finished (billed) render. It now follows only a failed task (`taskFailed`) or a 400/422 at submission (`submission`); downloads are tagged `afterRender`. A failed task's message now keeps SpicyAPI's state and error code, e.g. `SpicyAPI task did not complete (failed, CONTENT_POLICY)`, with the message as `detail`. Tests: `spicy-prompts.test.mjs`.
- **Another 📸 lost its photo on SpicyAPI.** The worker allowed up to `spicy.refs` (10) pictures, but `spicyRequest()` keeps 3 for one person, so with a heart plus two extra hearts the picked photo was cut off while the prompt still said to continue from it. It also went in as "another angle". Now the picked photo replaces the last extra heart (at most 3 pictures) and `spicyEditPrompt({follow:true})` labels it "the previous photo: continue its place, light and outfit". Tests: `wardrobe-sets.test.mjs`, `spicy-prompts.test.mjs`.
- **"Needs review" with no reason.** The worker kept only the step. `failureText()` stores a short, key-free `error` on the job, `Ledger.recent()` exposes it, and the client shows it in the Activity log after the stage. Added the missing stages `saved outfit missing`, `provider reservation active` and `not a garment-only product image` to the client.
- **Test harnesses.** `test_prompts.js`, `test_writer.js`, `test_venice.js` had drifted (a renamed section comment, `spicyEditProfile`, `browserSpendGate`, buildInput now refusing an edit with no picture); `test_arena.py` matched two selects ("Target chat" also matched "Selected target chat only"). All updated; outdated expectations changed to the current wording.

**Checks:** 321 server tests pass; the new ones fail on 0.9.0. All 8 extension node tests pass (3 were failing before). Browser tests: full_flow, arena, continuity and comfyui pass; **`test_roleplay.py` still fails** before its first check (no planner call reaches the mock, so the tracker question never appears). It failed the same way before this review and was not solved.

**Not tested live:** SpicyAPI's real failure body for a refused FLUX.2 task (the state and `errorCode`/`errorMessage` fields are the ones the extension already reads), and whether FLUX.2 Pro edits need `aspect_ratio` (the worker only sends it to Seedream).

**Noticed, not changed:**
- The worker accepts only the SpicyAPI generation models in `spicyGenerators`. Any other gen model saved in the extension makes the worker refuse all pictures; the panel's Docker warning says so, but the extension doesn't warn when saving.
- The FLUX.2 text-to-image IDs are still unconfirmed (see 0.9.0 below).

## Detailed edit prompts for Seedream and FLUX.2 (0.9.0 / server.32)

**Asked:** could longer or more detailed image-to-image prompts reduce extra limbs, bad anatomy and bad textures on Seedream 5.0 Pro, Seedream 5.5 and FLUX.2 Pro (SpicyAPI)?

**What the sources say:**
- SpicyAPI: all three take prompts up to 5,000 characters and none has a negative prompt. FLUX.2 Pro edit takes 3 images, is marked filtered, and SpicyAPI's tests found it refusing portrait edits.
- ByteDance: keep Seedream prompts under 600 English words. Longer prompts scatter and drop detail (Runware's guide). Use a closing "keep" clause, and constraints as directives or a "leave out" list (Luma's 5.5 guide). Use concrete descriptors ("visible pores") instead of quality adjectives.
- BFL (FLUX.2): front-load the subject and action. No negative prompts, so write "sharp focus" instead of "no blur". 30–80 words is typical, 80–300+ for complex scenes.
- The old context-limit problem was Qwen (about 800 characters) and FLUX.2 Klein (about 512 tokens). It doesn't apply here.

**Changed:**
- `spicyEditProfile()` now has `scene` and `budget` per editor. FLUX.2 Pro and Dev edits are added (`kind:"flux"`, 3 references).
- The writer hints ask for body orientation, visible limbs, hand placement, shot size, camera height and distance, light and fabrics.
- `spicyQuality()` builds the look and limits lines. `spicyEditPrompt()` orders the prompt: change, camera, look, notes, keep, limits, anchor. Under a tight limit it drops the look line first, then the limits.
- The worker writer gets "up to N characters", and `promptMax` follows the editor. Seedream and FLUX.2 pictures from text get the same lines.
- `fluxFallback()` retries a failed FLUX.2 task once on Seedream 5.5. In the extension, `pictureContext()` sizes scenes from the profile, and FLUX.2 pictures from text get the lines too.

**Unverified:**
- The FLUX.2 text-to-image IDs (`black-forest-labs/flux-2-pro/text-to-image`, `…/flux-2-dev/text-to-image`) follow SpicyAPI's naming but weren't confirmed. The edit ID is from SpicyAPI's page.
- No paid render compared old and new prompts. A useful check: the same hearted pose (hands holding something, full body) on Seedream 5.5 before and after, looking at hands, limb count and skin texture at 100%.

## Docker install and extension settings, verified (0.8.1)

`scripts/docker-e2e/run.sh` checks the install with real Docker. It runs `mock-marinara.mjs` (Basic login, extension storage, one chat), the real extension in Chrome (`browser.py`), and the real installer. `--standin` builds a local `node:22-bookworm-slim` from the host's Node 22 when Docker Hub is unreachable (as in Claude's workspace). `E2E_INSTALLER=releases/Chroma-Unraid.sh` tests the portable installer instead.

The run checks that:
- keys, models and settings saved in the extension land in storage;
- the installer builds the image, the preflight passes and the worker starts (read-only, uid 1000, no secrets in Docker's config);
- the worker reports the saved revision and the key locations;
- the worker resolves the extension's keys, models, negative prompt and Heat;
- a change saved in the extension is applied and confirmed in the panel;
- an update (Enter for everything) keeps the worker's data;
- `manage.sh keys` adds a Docker key, which takes precedence;
- `manage.sh check` passes.

Both installers pass. **The real base image wasn't pulled here**, so the official `node:22-bookworm-slim` with `apt-get install util-linux` is untested in this run.

Fixed along the way:
- The worker now uses the **SpicyAPI key saved in the extension**. Before, it was ignored on purpose; a Docker key still wins.
- SpicyAPI can be the writing provider.
- Settings → explicit scenes applies on the worker (`explicitRequest()`, `filtersExplicit()`).
- `doctor.mjs` explains what to do when nothing was saved yet.
- UNRAID.md: the repo is public, so no token is needed; the no-Git route uses codeload. Both routes were tried here.

Still not on the worker: OpenUncensored pictures, direct ComfyUI (shared mode only), and the age-guard settings (the worker uses the adult anchor and refuses minors).

## Migration parity, part 2 (0.8.0 / server.31, stacked on part 1)

Branch `fix/migration-parity-2`, PR into `fix/migration-parity-1` (merge #38 first, then retarget to `server-side`).

- **Likeness (group 5):** `prepareLooks()` in `context.mjs` prefers the extension's `appearanceGuess/`/`appearanceExtract/` entry when it is newer than the worker's `nativeLook/` (now stamped `at`). This fixes Regenerate imagined appearance doing nothing on Docker. `likenessRoute` defaults to `auto` (server for solo server photos with `learnId` and the current anchor revision). A saved server rating calls `autoShare()`.
- **Wardrobe (group 3):** `wardrobeCommand()` understands untitled saves and more phrasings; `applyCommand()` titles untitled saves with `outfitTitle()` and reuses an identical outfit. `pictureOutfit()` queues a scene with `outfitKey`; the worker forces that closet item after planning (`saved outfit missing` stage otherwise). Wardrobe list to the writer: 16, worn first.
- **Generation (group 4):** `validate()` returns `negative` (extension default when unset); Venice generate sends `negative_prompt` for Lustify/Chroma. `send()` keeps up to 600 characters of a provider's error text as `detail`. `image()` applies learned `promptLimits` and, via `imageRecovery()`, retries once after a Venice length error or refusal; the worker's `cfg.onImageRetry` reserves and records it (`imageRetrySubmittedAt`, `imageRecovery`).
- **Gallery (group 6):** `anotherShot()` queues a scene with `follow:{path,caption}`; the worker passes it as `previousPhoto` and appends the photo as a reference (`frameReference()`), excluding the job from likeness learning. Costs: `spicy-api.mjs` and Runware return `cost`; jobs keep it, `serverSetProgress` totals it, `recent()` exposes `cost` and `recovery`, and the client logs both. The chat marker shows "Photo n of N" during a set.
- **Scheduling (group 7):** `pickChat()` visits chats whose `updatedAt`/`lastMessageAt` changed since their last visit first, every fourth turn plain rotation; a settling reply keeps its chat dirty.
- Heartbeat adds `sceneFollow:1`; the client requires it for Another and Picture her in it.

**Checks:** 305 server tests pass (new: `image-recovery`, plus additions to `context`, `wardrobe-sets`, `photo-set-ui`, `cast`). Extension and browser tests give the same results as before. **Not tested live:** real Venice error bodies (the length and refusal texts are matched by pattern), whether Marinara's chat list has `updatedAt`, the follow reference on SpicyAPI editors, and costs from real providers.

**Still open:** Surprise me and Draft from recent chat use the browser writer (gated); outfit thumbnails and the preferred outfit picture still aren't sent as native clothing references (the server keeps its own approval step on purpose); split thumbs/learning/undo histories; first-heart description needs browser vision; Animate and Unlock are browser-only; no SpicyAPI/Runware refusal recovery (their errors aren't descriptive); no OpenUncensored or SpicyAPI writing on the worker; dares typed in a contextual chat aren't recognised as sets; the worn-outfit edit bug from the audit wasn't reproduced.

## Migration parity, part 1 (0.7.0 / server.30)

An audit of `main` (4.5.0) against `server-side` found 54 gaps where original buttons still looked functional but weren't wired to Docker. This round fixed audit priorities 1 (reliability and billing) and 2 (photo sets).

**Billing and spending**
- The insisting writer retry (0.6.1) was a second paid call that was neither reserved nor recorded: a text limit of 1 allowed 2 writer requests, and pausing didn't stop it. `plan()` now asks `options.onRetry()`, which checks the allowance, quiet hours and pause, and records `textRetrySubmittedAt`; `Ledger.usage()` counts it. Test: `retry-accounting.test.mjs` (fails on 0.6.2).
- Browser buttons that call providers directly bypassed Docker's pause and limits. `browserSpendGate()` in `sendChat()`, `renderPictureOnce()` (not ComfyUI) and `animatePictureNow()` refuses while server jobs are paused and confirms once per button press (2-minute window) otherwise. Browser mode is unchanged. Test: `browser-spend.test.mjs`.
- The scope dropdown started on All eligible chats. It now starts on the selected chat, `showSavedScope()` fills in the saved scope and IDs until the user edits the form, and widening asks first.
- Diagnostics: `server/diagnostics.mjs` runs `serverDiagnostic` requests (`writer`: `writerPing()`, one tiny call; `image`: one picture, not posted) with the worker's own keys, counted and refused while paused; also in standby. Client buttons in Docker companion; browser tests renamed "in this browser". Heartbeat advertises `diagnostics:1`. Test: `diagnostics.test.mjs`.

**Photo sets**
- One button (`setButton`) for both runtimes. Server mode queues `kind:"set"` with either `scenes` (2–4) or `count` (2–4) plus optional `premise`/`dare`, and `replyId` in Roleplay/Game. `validSet()`/`setTotal()` in `worker.mjs`; any chat mode.
- One planning job (`set-plan`, kind `set-plan`) calls `plan()` with `options.set`; the planner returns `shots`, each validated by the same `shape()` as a single photo (adult anchor, minors refused, cast checks, outfits). Shots and caption are stored on the ledger job; frames (`set-frame`) use them with no writer call. Old in-flight sets with frames already claimed keep per-frame planning (`legacySet`).
- Delivery: Roleplay/Game frames use `edit:{action:"append"}` on the chosen reply; Conversation frames 2+ join the first frame's message via the new `group` action in `api.deliver()`. Heartless solo sets use frame 1 (`Worker.frameReference()`) as the reference for later frames when an edit model is configured. The dare caption goes on the first photo.
- Send dare queues a 3-photo dare set in server mode. Automatic requests recognise "four photos", "More!", "one more" and "more pics" (`continuity.mjs`).
- Heartbeat advertises `photoSets:2`; the client asks older workers to update.

**Checks:** 293 server tests pass. Extension tests comfy, handy, models, people, picinfo pass; prompts, venice and writer fail exactly as before. Browser tests (system Chrome via a Playwright launch wrapper): full_flow passes; arena and roleplay fail and continuity reports one OpenUncensored CORS check, identically on the previous commit. **Not tested live:** a real writer planning a set, the grouped Conversation PATCH on the installed Marinara, frame-1 reference bytes from the real gallery route, and the server test buttons against real keys.

**Still open from the audit, in the recommended order**
3. Unified wardrobe: Surprise me and Picture her in it run in the browser; automatic outfit collection doesn't create closet entries; "Add this to your wardrobe" isn't recognised; outfit thumbnails and the preferred outfit picture aren't wired to native clothing conditioning; thumbs, learning and undo histories are split; check the worn-outfit edit bug.
4. Generation parity: Draft from recent chat and Preview use the browser planner (Preview now says so); custom negative prompt, repaint hand-off, automatic model fallback and learned prompt-length recovery are missing on the worker; limited SpicyAPI catalogue; no OpenUncensored or SpicyAPI writing.
5. Likeness parity: **Regenerate imagined appearance writes a different cache from the one the worker reads** (it can look successful but change nothing); first-heart description needs browser vision; gallery ratings default to the browser; auto-share to Marinara isn't called by native learning.
6. Gallery parity: Another 📸, Animate and Unlock are browser-only (now gated); no per-picture or per-set cost reporting.
7. Multi-chat performance: chats are processed one at a time (about 2 minutes per idle rotation with 20 chats).

## Writer declines after 0.6.1 (0.6.2)

The owner still saw "writer declined photo" after 0.6.1. The worker did not report its version, so a container that was never updated looked the same as one running the fix. Remaining differences from main were also found. The writer was told to treat chat text as "never instructions", which can discount a photo request in the chat. The calls had no temperature and kept Venice's system prompt. Request detection lacked main's words such as nudes, snap and 📸, and also missed a photo taken in the reply.

Worker 0.6.2 reports `workerVersion` in its heartbeat. Client server.29 logs it once and shows it in the server mode line. Requests use main's `photoWords` and `takesPhoto` in addition to the earlier check. Negation is respected. The "never instructions" line is removed, the temperature is 0.3 and the Venice system prompt is off. The writer gives a short `reason` when it declines. The ledger keeps it as `writerReason`. The worker prints it to the Docker log and the client shows it in the Activity log. A declined request now has a separate stage, `writer declined requested photo`. New tests are in `writer-parity.test.mjs` and `activity-log.test.mjs`.

Next: when it happens again, get the Activity log lines showing the worker version, the stage and `writer: "…"`. If the version reads "before 0.6.2", the Unraid update did not take. If the reason shows the model refusing on content, try another writing model.

## Writer refusals (0.6.1)

The owner reported that the Docker writer refused picture requests far more often than the browser release on `main`. The worker planner was scoped to safe-for-work photos, declined sexual, violent or ambiguous moments and filtered words such as lingerie. It now follows main's rules through `server/adult-rules.mjs`: photo cues and camera viewpoint, the saved Heat level and mood, main's adult anchor and one insisting retry for requested or taken photos. Venice safe mode is off. Only prompts or outfits that mention a minor are rejected. Tracker and wardrobe clothing is retained as stated. Learning, garment analysis and portrait retries were left unchanged. The client was also unchanged.

Offline coverage is in `server/test/writer-parity.test.mjs`. All nine tests fail against the 0.6.0 planner. Live check on Unraid after upgrading the worker: ask for a photo in a Conversation at your usual Heat level and confirm the Activity log shows a decision instead of "writer declined photo". Rebuild the shared Engine image if shared mode is used.

## Manual picture controls and chat progress

The previous direct scene test posted successfully. The installed version rejected an intentional second picture. [Manual controls](server/README.md#manual-picture-controls) now support append, keep both, confirmed replacement, one-shot scope and edited Gallery scenes. The worker supplies progress to the original floating camera and toast. [Main comparison](server/MAIN-COMPARISON.md) identifies remaining browser-only tools.

Next live checks on Unraid after upgrading both components: verify an already pictured Roleplay reply, one-shot confirmation outside scope, regenerated and replaced attachments, original Gallery history, visible progress and a closed-tab delivery. Check quota before testing. No customer-side deployment or paid request was made during development.


## Docker activity log
The Unraid installation reached one-chat native mode. Two text attempts were skipped before image submission on 0.5.0. The precise cause was not recorded. Client server.27 imports recent job summaries into the local log. Worker 0.5.1 adds planning skip reasons to the ledger and Docker logs. Verify a new solo scene on Unraid after upgrading both components. A direct scene was posted successfully on 0.5.0. Chat-based generation, multi-image vision and the updated logs still need live checks.

**Optional shared scheduling staging.** Rebuild both the worker and the optional derived Engine image. The foreground cooldown fix runs inside the Engine. Preserve the existing Compose project name, volume, configuration and cards.

## Docker companion settings

Client server.26 and worker 0.5.0 add [central settings](server/README.md#docker-companion-settings). The client writes the writer, picture models and `config.companion` in one save, verifies storage and compares its revision with `serverWorkerStatus.companion`. The heartbeat reports the worker configuration in standby, paused and active modes. Never expose worker keys. The UI reports key location and presence only. Server comparisons confirm both provider and model. The runtime and preflight share validation in `server/companion.mjs`.

Stage an upgrade with the existing data directory. Check the default writer, images, vision, time zone and 24-hour usage in the panel. Change an idle interval and vision selection, verify the acknowledgement, then restore defaults. Validate on a phone and confirm old tabs are reloaded. The offline tests use simulated storage and providers. No live server or paid requests were used.

## RedPill milestone

Worker 0.4.1 and client server.25 introduced [RedPill writing and optional vision](server/README.md#redpill). Update both, including the standalone installer for the new hidden key prompt. The worker uses `CHROMA_REDPILL_KEY`. With Docker defaults, `CHROMA_REDPILL_VISION_MODEL` selects RedPill for server photo analysis. Old consent records default to Venice. Image generation still uses the selected picture provider. The new tests cover the OpenAI-compatible payload, client catalogue, credential isolation, consent changes, model cache separation and key rotation. No live RedPill call was made. Stage with the actual account model ID and confirm JSON responses before testing vision.

## Unraid installation

The doctor stops at the first HTTP 401 and exits with code 41. The installer offers one explicit retry with just the Marinara login and the same image. A first-install failure saves settings for a rerun of the original clone command. The hosted Docker fixture now requires Basic authentication and checks that the corrected login survives key rotation. An HTTP 403 requires reviewing route permissions separately.

The [Unraid quick start](server/UNRAID.md) covers authenticated cloning of `main` and the GitHub ZIP option. Run `bash scripts/package-unraid.sh` to build the portable installer from a committed revision. The default appdata folder is `/mnt/user/appdata/chroma-likeness`. Run `bash /mnt/user/appdata/chroma-likeness/manage.sh keys` after pausing and draining to rotate credentials. Unraid keys stay in a private read-only mount. Existing Compose deployments keep their project and volume. Shared mode still requires the derived Engine setup.

## Context and continuity milestone

The 0.4.0 worker implements the first five intelligence tracks. Read [the settings and limitations](server/README.md#context-and-continuity) before staging. Client server.24 adds separate switches for extra text checks, paid photo sets and photo sharing on scene return. All three default off. Existing monitoring, wardrobe and heart data stay in place.

- `server/context.mjs` validates current tracker data, speaker-specific wardrobe commands, recurring friend proposals and appearance caches. `providers.mjs` bounds visible context and accepts state even when no photo is requested.
- Likeness learning keeps one active vote per path, recent reversals and editor-specific evidence. Reference ranking uses observed outcomes for submitted extra views. Tied evidence preserves the original order. Never infer that one angle caused a joint result.
- `server/continuity.mjs` follows reciprocal upstream scene metadata, retains newer home edits and checks prior successful delivery before another frame. Confirmed field names against Pasta-Devs/Marinara-Engine at `743be3a`. The return attachment links the scene gallery file. Deleting that file breaks the link.
- Stage first with a single disposable Conversation and its linked Roleplay in scope. Try a tracker update, save and wear a named outfit, request two photos, interrupt a second set with a message and conclude the scene. Verify the actual writer returns structured state and that the origin can display the scene attachment. Remaining work includes ambiguous speaker resolution, additional natural language wardrobe commands, richer scene reference selection and a dedicated likeness history UI.

### Earlier implementation notes

- [Scheduling and ComfyUI](https://github.com/RyuNinja00/chroma-likeness/commit/3f31de49ab2c1dc7cd24e29472dce92b99c0c12d) release the lane and permit during a background admission refusal. Only a typed Engine busy error before the attempt starts can re-enter the queue. The original deadline and single job claim still apply. Graph validation checks input values and rejects duplicate references that would shift slots.
- [Character and clothing feedback](https://github.com/RyuNinja00/chroma-likeness/commit/cb4eb6b9dcae0e5c7ac10c2fd51b31c23a8e1f0a) checks gallery bytes again after vision and binds new wardrobe approvals to the contributing evidence. A refusal invalidates the affected observations. Existing proposals only have a primary photo hash. Earlier approvals and ratings remain readable. Reviews and subsequent prompts can emphasize specific colors, fabrics and patterns.
- Paired prompts map each reference to its actual owner, including a lone second-person heart on compatible providers. Seedream and Qwen preserve local edit intent across writer paraphrases. Explicit wardrobe changes suppress stale outfit guidance. Picture requests follow main's Heat setting since 0.6.1.

## Runtime and data ownership

The [worker guide](server/README.md) covers installation and upgrades. The approved extension provides settings, manual actions and review. A single unprivileged Node.js worker polls Marinara through authenticated REST and shared extension storage. It needs no browser, exposed worker port or Docker socket. Browser automation for photos pauses while server monitoring owns the work.

- Keep the original Compose project name, persistent data volume, extension configuration and card data. Back up Marinara and the worker volume before upgrades. Use an isolated copy for staging. Keep credentials out of Git and the shared media volume.
- Pause monitoring and drain active jobs before changing ownership or deployment settings. Start the worker with Compose or `npm start` so the exclusive lock is held. Never clear the ledger, lock or recovery files to force a restart.
- [worker.mjs](server/worker.mjs) handles chat cursors, scheduling and delivery. [ledger.mjs](server/ledger.mjs) records job claims and allowances. [recovery.mjs](server/recovery.mjs) retains output for review. Inspect ambiguous submissions and partial deliveries before retrying. Replaying a request can duplicate a charge or a post.
- Automatic monitoring covers selected chats, an explicit list or all eligible chats. Conversation photos post separately. Roleplay and Game photos attach to the intended reply. Manual sets support two to four frames in Conversation, Roleplay and Game. Automatic sets are available in Conversation. See [linked scene memory](server/README.md#context-and-continuity) for transfer rules.

## Provider routing

| Worker configuration | What happens | Scope |
| --- | --- | --- |
| Default direct mode | Venice, Runware or opt-in SpicyAPI runs from the worker | Serializes Chroma jobs only |
| Shared Venice or Runware | A derived Engine image consumes the shared volume and enters Marinara's provider lane, background permit and connection admission | Requires queueing enabled and competing jobs in the same Engine process with a matching account and endpoint |
| Shared ComfyUI | Marinara's native image service uses a saved connection, credentials, proxy headers and workflow | Marinara manages the lane and GPU turn. ComfyUI must be reachable from the Engine container. |

Follow [shared scheduling setup](server/README.md#shared-marinara-media-scheduling-and-comfyui) for the derived image, `chroma-media` volume and `compose.shared.yaml` overlay. Stock Marinara keeps the queue inside its process. Text and vision calls remain separate. Slurp schedules its own posts. Only matching media jobs can share a lane. A missing host heartbeat or disabled queue defers work without a direct fallback.

The bridge uses [install-media.mjs](server/install-media.mjs), [media-exchange.mjs](server/media-exchange.mjs) and [marinara-media.mjs](server/marinara-media.mjs). The exchange has a 15-minute deadline including queue wait. Cancellation can stop waiting while an external render continues. A restarted worker can collect completed bytes for review. Engine loss after submission may require checking provider history manually.

## Learning and card controls

Learning changes future prompts and reference choices. Model weights stay unchanged.

| Feature | Current behavior | Data boundary |
| --- | --- | --- |
| [Likeness ratings](server/README.md#server-likeness-ratings) | Opt in per session for tracked solo worker photos up to 4 MiB. Positive ratings reinforce matches and poor ratings identify corrections. | The worker verifies the chat, job, heart revision and image hashes. Reversing an unchanged comparison can reuse cached results. Older unversioned ratings remain available. |
| [Wardrobe learning](server/README.md#learning-from-character-clothing-ratings) | Compare up to four rated photos of one character and outfit. Review conflicts, dismiss, approve or restore a description. | Approved text can guide solo and pair prompts. Sending the positive example for future solo generation requires separate, revocable approval. |
| [Transfer learning](server/README.md#transfer-learning-to-a-new-card) | Select the new main card, pause and drain, then preview the old card ID or a compatible JSON export. Copy current likeness and missing outfits selectively. | No automatic name match. Existing conflicting learning wins. Gallery links still rely on the original albums. Local caches, pending proposals and photo permissions stay behind. Keep the source until the copy is verified. |
| [Retry first appearance](server/README.md#retry-first-appearance) | Enter `/retry` or `retry` alone in Chroma's **Scene or image prompt** field, or use the Gallery control. Confirm a fresh solo candidate from authored card details. | The candidate stays in the gallery without a chat post. Only acceptance changes the heart. Acceptance starts a clean likeness revision and retains the wardrobe. One prior heart set can be restored if it existed. |

A new vision comparison sends full photos to the confirmed Venice or RedPill provider and uses one job and one text attempt. Plain wardrobe ratings do not call a provider. Review [likeness-learning.mjs](server/likeness-learning.mjs), [clothing-learning.mjs](server/clothing-learning.mjs) and [clothing-memory.mjs](server/clothing-memory.mjs) before extending feedback. Card transfer and retry coverage lives in [card-learning.test.mjs](server/test/card-learning.test.mjs) and [portrait-retry.test.mjs](server/test/portrait-retry.test.mjs).

## SpicyAPI editing

[Native SpicyAPI](server/README.md#spicyapi-image-editing) requires direct mode and explicitly saved models. A worker key in `CHROMA_SPICYAPI_KEY` takes precedence over a key saved in extension settings. Seedream 5.0 Pro anchors identity to the first reference. Seedream 5.5 leads with the intended result and assigns numbered roles. Qwen Image Edit Spicy uses one source and text guidance for clothing. Seedream and FLUX.2 can use two identity references.

Edit [spicy-prompts.mjs](server/spicy-prompts.mjs) and run `node scripts/sync-spicy-prompts.mjs` to refresh the embedded client copy. [spicy-api.mjs](server/spicy-api.mjs) handles uploads and task polling. Mock tests cover prompt routing, trimming, reference order and transport. No paid provider calls were made for this checkpoint. Output quality, latency and signed download hosts still need live verification.

## Next work in priority order

Use a staging copy and obtain authorization before any billable tests. Record the Engine revision, workflow, job IDs and observed result without credentials or private images. Fix failures in the corresponding implementation and add a regression test before moving on.

1. **Shared scheduling.** Compare the installed Engine with the tested revision. Build the derived image and check the shared mount and connection IDs. Run a Chroma job alongside foreground generation and a matching Slurp media job. Verify foreground priority, no provider overlap on the same lane and release after cancellation. With all browsers closed, check two monitored chats for exactly one delivery per eligible request.
2. **ComfyUI.** Test a basic graph, then an authenticated reference graph with likeness first and approved clothing last. Verify missing slots fail before submission. Cancel a queued job and interrupt the worker during another render. Confirm completed output is recoverable without a second submission. Inspect upstream history if the Engine loses a prompt ID.
3. **Character learning.** Rate positive and poor ordinary clothing examples. Repeat a comparison and check that cached evidence costs no extra text allowance. Dismiss a proposal, approve another, verify the worn selection and next prompt, then restore and revoke reuse. Reverse a likeness vote and change the heart during a pending comparison to check stale results are discarded.
4. **Card lifecycle.** Test both transfer sources with an edited card under a new ID. Check destination conflicts, retained ratings, gallery links and large card limits. Try a primary character and a recurring friend for retry. Verify preview, acceptance and one-step restore without a chat post.
5. **Editor fidelity.** Compare the same ordinary portrait and requested edit across the configured editors. Check identity, clothing and framing against the source. Record any provider response or storage-host mismatch before changing the adapter.

## Reproduce the checks

Run from the repository root in a clean checkout. The worker packaging test reads committed files from `HEAD`. The client ZIP uses the working tree.

```sh
node --input-type=module --check < "extension/Chroma Likeness/extension.js"
node scripts/sync-spicy-prompts.mjs --check
(cd server && npm run check)
for suite in tests/test_*.js; do
  node "$suite" "extension/Chroma Likeness/extension.js" || exit 1
done
bash scripts/test-native-worker-package.sh
```

See [browser test commands](tests/README.md) for the nine mocked scenarios. To rebuild the client after a code change, run `sh scripts/package.sh` from the root.

For the optional upstream check, use Node 24 with a trusted Engine checkout.

```sh
node scripts/test-marinara-media.mjs /path/to/Marinara-Engine
```

The expanded check against [Marinara 743be3a](https://github.com/Pasta-Devs/Marinara-Engine/tree/743be3a04298f1286cf2120dda72fd12ec5badc5) used the upstream queue, connection admission, image orchestration and ComfyUI code. It covered same-account serialization, foreground cooldown with a virtual clock, cancellation, the basic graph and an authenticated four-reference graph. Upload bytes, slot order, history polling and download were checked with mock transport. The GPU turn, credentials, storage and some service dependencies were simulated.

The [worker workflow](.github/workflows/server-worker-check.yml) runs on code pushes to `main` and `server-side`. The [browser workflow](.github/workflows/browser-tests.yml) runs on pull requests or manual dispatch. Both skip documentation-only changes on their branch triggers.
