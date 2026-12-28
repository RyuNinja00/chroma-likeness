# What carries over from main

## Native model checks and narrated groups

Worker **0.17.1** and client **server.45** · [Settings](README.md#live-model-checks) · [Upgrade](UNRAID.md#upgrade-worker-0171)

| Area | Implemented | Remaining differences |
| --- | --- | --- |
| Model negotiation | Optional live SpicyAPI and Venice metadata, reference capacity, prompt length, closest ratio and schema-based inputs. Manual checks use Docker credentials and generate nothing. | New SpicyAPI models use generic prompts. Complex required fields and automatic selection of a replacement for an unavailable saved model remain outside this release. |
| Video | Confirmed single-still, five-second animation using selected compatible SpicyAPI models. The worker checks duration and source before upload and verifies the saved character video before posting. | No long clips, multiple shots, required second frames or custom audio. |
| Group cards | Repeated named actions and attributed dialogue can establish members without speaker labels. | English heuristics miss some phrasing. Ambiguous cards can be marked manually. Newly saved members enter the following plan. |

See [catalogue tests](test/live-models.test.mjs), [provider tests](test/spicy-prompts.test.mjs), [motion tests](test/moving-photo.test.mjs) and [context tests](test/context.test.mjs). The earlier rows below apply to their respective builds.

## Group cards and editor fallbacks in 0.16.0

[Worker settings and limitations](README.md#group-cards-and-editor-fallbacks) · [Unraid update](UNRAID.md#upgrade-worker-0171)

| Area | Restored | Remaining difference |
| --- | --- | --- |
| Group cards | The writer sees per-card speaker counts. Docker saves confirmed members and the group flag. The client supports a persistent solo override and a reset. | Unlabeled casts need manual classification. Discovery needs two distinct replies per member. New members enter the next plan. |
| Repaint editors | Both Z-Image LoRA editors use schema-checked strength and the saved handoff order. Manual sets retain each shot’s change type. | Only known candidate IDs are considered. A live provider test is still needed. |
| Reference limits | Optional same-provider pair selection, written looks without reference uploads and missing SDXL adapter handling. Activity distinguishes editor changes from retries. | Shared Engine workflows keep their explicit reference slots. Written descriptions cannot guarantee a face match. |
| Feedback and recovery | Actual submitted angles and editor guide solo feedback. Numeric prompt limits reach the existing reserved retry. | Selection can consume local allowance before an image is submitted. |

## December 26 follow-up

Worker **0.15.0** and client **server.42** extend the comparison against browser 4.5.0, standalone 4.6.0 and the prior Docker build at `7dc58de`. The earlier rows below describe their respective versions.

| Area | Current behavior | Remaining differences |
| --- | --- | --- |
| Photo recognition | Up to 16 filtered turns. The panel can request writer review of every eligible reply and shows the effective setting. Preview and automatic planning agree. | The default inherits the operator’s setting. Existing refusal, timing and multi-frame limits remain. |
| Recurring friends | A writer proposal can match repeated names in narration. The panel can undo an unused discovery after a browser-free session. | User-only mentions are excluded. The worker leaves group card classification to the owner. |
| Clothing | Both wardrobe controls use the same undo history across edits, approvals and quick rating rewrites. An old single previous description remains readable. | Simple votes and reviewed reference evidence retain separate consent and scoring. |
| Editors | Reference slots prioritize identity, a selected follow-up and approved clothing over extra angles. Direct ComfyUI uses the original checkpoint and Klein workflow builders. OpenUncensored supports generation and editing. | The worker uses known limits, accepts inline OpenUncensored output only and does not negotiate every live model or follow arbitrary asset URLs. Direct SDXL has no garment-image adapter. |
| Moving photos | Confirmed Wan clips can finish with the browser closed. Source and delivery checks, accounting and recovery apply. | Native clips require a posted Chroma source in recent history. Other video models retain browser handling. |
| Legacy features | Locked photos were excluded. The original 4.5.0 and 4.6.0 clients already hid the Illustrator watcher. | No new automatic paid watcher was enabled. |

See [direct providers](README.md#direct-providers-and-moving-photos), [photo checks](README.md#automatic-photo-checks), [mock provider tests](test/direct-providers.test.mjs), [clip tests](test/moving-photo.test.mjs) and [context tests](test/context.test.mjs). These are offline checks. They cannot confirm live API responses, appearance fidelity or an Unraid upgrade.

## Docker controls and wardrobe review

December 26, 2026 · Compared the previous migration audit with the code at `d4f5626` and the pre-migration client. The audit mixes past defects, intentional scope changes and items that need live testing. The following results apply to [client server.41 with worker 0.14.0](README.md#docker-writer-controls).

| Audit area | Current result |
| --- | --- |
| Draft, Preview and Surprise me (19, 20, 32) | Added native text-only jobs with editable results or explicit acceptance. Docker-only provider keys work with these controls. The original browser route remains available in browser mode. |
| Automatic wardrobe and commands (29–31) | Added optional temporary collection, promotion in place and polite requests. The existing typed-outfit handler already clears stale keys. The collector avoids eviction because temporary outfits can contain user ratings. |
| Sets and follow-ups (1–8) | The manual set already shared the first frame. Automatic sets and explicit follow-ups can also reuse a verified solo image before the first heart. Multi-frame spending stays opt-in. |
| Morning and night (27) | The worker previously sent the slot code with generic picture rules. It now tells the writer which greeting to prepare and prefers a hearted primary. The scope remains monitored Conversation chats in worker local time. |
| Paid actions, scope and posting (9–18, 21–24, 51–53) | Previous fixes already cover explicit sets and dares, scope prompts, retry accounting, marker feedback and manual replacements. New writer jobs share the manual queue and pause checks. Preview does not make an automatic retry or promise the same result on a later run. |
| Clothing and likeness (33–42) | Picture her in it, native vision for hearts and outfit votes, updated appearance caches and character memory already exist. Preferred thumbnails do not grant conditioning approval. Learning histories, friend discovery and browser undo still differ. |
| Provider routing and other client features (25, 26, 28, 43–50, 54) | The current worker includes SpicyAPI writing, negative prompts, selected recovery paths, linked scenes and tracker state. Browser animation, legacy unlock, direct ComfyUI, OpenUncensored and some editor fallback behavior still lack native equivalents. The worker uses ten filtered turns. |

[Writer and panel tests](test/writer-tools.test.mjs), [context and continuity tests](test/context.test.mjs) and [writer rules](test/writer-parity.test.mjs) use local fixtures. Live provider behavior, the installed Marinara UI and Unraid remain staging checks.

## Automatic photo review

December 26, 2026 · Compared browser 4.5.0 at [3050c63](https://github.com/RyuNinja00/chroma-likeness/commit/3050c63f4b017b226dd7acce362cb23a7d403262), the standalone 4.6.0 ZIP and the server.40 client's browser mode with native workers 0.13.4 and 0.13.5.

The three clients share the same automatic decision flow. After the duplicate and Handy checks, the client asks the writer about each eligible reply. It then applies the unsolicited-photo rules. Docker 0.13.4 applied a keyword and cadence check first. A missed cue could advance the cursor with no photo job. With memory enabled, that reply could only update state. Even when the writer ran, its instructions omitted the selected initiative and story guidance.

### Offline replay

The replay ran the original JavaScript through the call to the planner with fake storage, a stub writer and the same turns used for native eligibility. The table counts exchanges reaching photo planning, with Conversation set to Only when asked and story mode set to photos only. It measures routing. The live writer still chooses the subject and whether to send anything.

| Cases | Browser 4.5.0 and 4.6.0 | Docker 0.13.4 | Docker 0.13.5 default |
| --- | ---: | ---: | ---: |
| Direct three-picture request and shutter click | 2/2 | 2/2 | 2/2 |
| Show an outfit or friend, see what someone is wearing | 3/3 | 0/3 | 3/3 |
| Camera emoji, image attachment text, sending a snap | 3/3 | 0/3 | 3/3 |
| Accept an offer or ask for one of the photos just mentioned | 2/2 | 0/2 | 2/2 |
| Pose for a camera, repeated shutter sounds in narration | 2/2 | 0/2 | 2/2 |
| Ordinary chat, refusal, record, espresso shot, compliment, postponed send, fulfilled request | 7/7 | 5/7 | 0/7 |

### Behavior and remaining differences

| Area | Worker 0.13.5 |
| --- | --- |
| Meaning of a reply | [Optional every-reply checks](README.md#automatic-photo-checks) cover cues outside the default English patterns. Extra checks require a confirmed photo event when unsolicited pictures are unavailable. This can increase cost and consume the rolling job allowance. |
| Timing | The writer sees the selected opportunity when due. Conversation Sometimes/Often require 6/3 replies. Story key moments/vivid beats require 3/2. Requests and current camera actions can still qualify during the gap. Docker keeps story Off fully off for automatic work. |
| Sender and subject | The writer gets guidance for short replies, friends and pairs. A prior Chroma delivery becomes an image marker with known unlocked cast IDs only. Its caption, prompt and file location stay out of that marker. Native context remains bounded to ten turns, compared with sixteen in the older client. |
| Continuations and cost | The older client could interpret reactions as requests for more and expand a narrative or dare into several pictures. Docker keeps existing explicit follow-ups, opt-in Conversation sets of two to four and one automatic picture per story reply. A casual reaction alone never starts a set. Manual sets and dares remain available. |
| Controls and delivery | Existing duplicate, hidden-turn, Handy, settle-time, persistent job and provider checks still run. The writer can decline and the age and cast checks still apply. A planning error means the detector already handed off the exchange. |
| Broader regression coverage | The matching releases' eight browser-free JavaScript checks cover people, prompts, model selection, writing, picture metadata, Handy, Venice and ComfyUI. Native tests also exercise memory, references, wardrobe, sets, recovery, scheduling, delivery and the optional Engine adapter's imports. |

See [routing tests](test/photo-detection.test.mjs) and [mock HTTP tests](test/http-integration.test.mjs). No paid providers, live chat, real device or Unraid deployment were used in the replay. This does not establish full parity for every client action or predict how often a particular model will choose a photo.

## Earlier comparison

Compared the browser release at `3050c63` with the Docker branch at `6a67017` and the 0.6.0 changes. All 344 named functions found in the baseline still have definitions in the client. The stylesheet is identical and the requested extension capability remains full-page access. A name match alone cannot establish equivalent behavior.

| Area | Result |
| --- | --- |
| Manual versus automatic | Main's forced contextual action bypassed the automatic duplicate check. Native manual actions now support adding another image, with a unique request ID. Existing automatic exclusions remain. |
| Chat feedback | Main calls markerStart, markerUpdate and markerEnd around browser rendering. Docker now feeds these same controls and the existing toast from shared worker status. Closed tabs receive no live visual alerts. |
| Original and edited images | Main's redo keeps the Gallery file. Native actions allow keeping both or replacing one attachment. An unsuccessful replacement never intentionally posts a fallback copy. Locked, missing and ambiguous sources are excluded. |
| Writer context | Manual append includes the requested story reply even when previously marked as pictured. Hidden messages and unrelated Chroma photo messages remain excluded. Latest state, style and point of view guide the writer. The writer can decline a scene. |
| Writer refusals | Worker 0.6.1 and 0.6.2 use main's picture rules: main's request words, photo cues, temperature 0.3, no Venice system prompt, Heat level and mood, the adult anchor, one insisting retry for requested or taken photos and Venice safe mode off. Only prompts or outfits that mention a minor are rejected. |
| Monitoring | Browser watch controls are hidden while Docker owns automatic work. A separate confirmation permits one manual picture in another eligible chat. |
| Tools that still need the client | Inline controls, favourites, metadata editing, the original browser redo, animation, unlocking and the original Another action retain browser code. They do not all run as unattended Docker jobs. |
| Photo sets and dares (0.7.0) | Main’s set (one plan, escalating frames, first photo as reference, posted together, 3–4 photos, any chat type) now runs on the worker: 2–4 photos, shot list or premise or the recent chat, every chat type, grouped delivery. Send dare queues a 3-photo set. |
| Spending (0.7.0) | The insisting writer retry is counted. Browser-side paid calls are refused while server jobs are paused and confirmed otherwise. Server writer and picture tests use the worker’s keys. |
| Parity part 2 (0.8.0) | Shared appearance memory, automatic likeness rating route and auto-share, main’s wardrobe phrases, Picture her in it and Another on the worker, negative prompt, length and refusal recovery, per-job and per-set costs, changed-chats-first scheduling. |
| Limits | Docker has distinct writer and image adapters. Browser-specific prompt settings, model fallbacks, locked photos, dares and provider choices do not have complete server parity. |

Regression coverage includes mock HTTP delivery in Conversation, Roleplay and Game, planner inputs, duplicate suppression, stale and failed replacements, confirmation, preview selection, marker cleanup and toast deduplication. Live rendering and provider responses still need testing on the installed Marinara version.
