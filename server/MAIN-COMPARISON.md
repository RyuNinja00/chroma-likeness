# What carries over from main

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
