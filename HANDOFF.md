# Chroma Likeness server development handoff

Updated December 16, 2026 · Client **4.5.1-server.22** · Native worker **0.3.3**

**Start with shared scheduling on the installed Marinara revision.** The queue bridge, ComfyUI adapter and character wardrobe learning are implemented and tested offline. The next milestone is to verify that they work together with the browser closed. Production deployment and live provider results remain unverified.

## Where to resume

| Branch | Role | Checkpoint before this documentation update |
| --- | --- | --- |
| [server-side](https://github.com/RyuNinja00/chroma-likeness/tree/server-side) | Develop and run CI here | [6dd30b3](https://github.com/RyuNinja00/chroma-likeness/commit/6dd30b341f36054c883fe3dbe4b52cd791aa4db1) |
| [feature/picture-test](https://github.com/RyuNinja00/chroma-likeness/tree/feature/picture-test) | Integration testing after CI passes | Same code as `server-side` at `6dd30b3` |
| [main](https://github.com/RyuNinja00/chroma-likeness/tree/main) | Requires owner approval before changes | `3050c63` |

Check the latest remote heads and [worker workflow](.github/workflows/server-worker-check.yml) before editing. [Run #173](https://github.com/RyuNinja00/chroma-likeness/actions/runs/49819209628) passed on the code checkpoint. All 188 offline tests passed. CI checked Node 22 syntax, verified the reproducible source package, built the default Docker image and ran container smoke checks. Artifact publication is optional.

The later draft changes to prompt filtering in `extension/Chroma Likeness/extension.js` and `server/providers.mjs` were interrupted and never pushed. Start from the committed files. This handoff changes documentation only. The published native path remains scoped to ordinary non-sexual photos.

## Runtime and data ownership

The [worker guide](server/README.md) covers installation and upgrades. The approved extension provides settings, manual actions and review. A single unprivileged Node.js worker polls Marinara through authenticated REST and shared extension storage. It needs no browser, exposed worker port or Docker socket. Browser automation for photos pauses while server monitoring owns the work.

- Keep the original Compose project name, persistent data volume, extension configuration and card data. Back up Marinara and the worker volume before upgrades. Use an isolated copy for staging. Keep credentials out of Git and the shared media volume.
- Pause monitoring and drain active jobs before changing ownership or deployment settings. Start the worker with Compose or `npm start` so the exclusive lock is held. Never clear the ledger, lock or recovery files to force a restart.
- [worker.mjs](server/worker.mjs) handles chat cursors, scheduling and delivery. [ledger.mjs](server/ledger.mjs) records job claims and allowances. [recovery.mjs](server/recovery.mjs) retains output for review. Inspect ambiguous submissions and partial deliveries before retrying. Replaying a request can duplicate a charge or a post.
- Automatic monitoring covers selected chats, an explicit list or all eligible chats. Conversation photos post separately. Roleplay and Game photos attach to the intended reply. Native sets support two or three independent frames in Conversation only. Full scene continuity, broader set support and native video remain open.

## Provider routing

| Worker configuration | What happens | Scope |
| --- | --- | --- |
| Default direct mode | Venice, Runware or opt-in SpicyAPI runs from the worker | Serializes Chroma jobs only |
| Shared Venice or Runware | A derived Engine image consumes the shared volume and enters Marinara's provider lane, background permit and connection admission | Requires queueing enabled and competing jobs in the same Engine process with a matching account and endpoint |
| Shared ComfyUI | Marinara's native image service uses a saved connection, credentials, proxy headers and workflow | Marinara takes its own lane and GPU turn once. ComfyUI must be reachable from the Engine container. |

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

A new vision comparison sends full photos to Venice and uses one job and one text attempt. Plain wardrobe ratings do not call a provider. Review [likeness-learning.mjs](server/likeness-learning.mjs), [clothing-learning.mjs](server/clothing-learning.mjs) and [clothing-memory.mjs](server/clothing-memory.mjs) before extending feedback. Card transfer and retry coverage lives in [card-learning.test.mjs](server/test/card-learning.test.mjs) and [portrait-retry.test.mjs](server/test/portrait-retry.test.mjs).

## SpicyAPI editing

[Native SpicyAPI](server/README.md#spicyapi-image-editing) requires direct mode, explicitly saved models and a separate `CHROMA_SPICYAPI_KEY` in the worker environment. It rejects shared mode. Seedream 5.0 Pro anchors identity to the first reference. Seedream 5.5 leads with the intended result and assigns numbered roles. Qwen Image Edit Spicy uses one source and text guidance for clothing. Pair edits require a compatible Seedream model.

Edit [spicy-prompts.mjs](server/spicy-prompts.mjs) and run `node scripts/sync-spicy-prompts.mjs` to refresh the embedded client copy. [spicy-api.mjs](server/spicy-api.mjs) handles uploads and task polling. Mock tests cover prompt routing, trimming, reference order and transport. No paid provider calls were made for this checkpoint. Output quality, latency and signed download hosts still need live verification.

## Next work in priority order

Use a staging copy and obtain authorization before any billable tests. Record the Engine revision, workflow, job IDs and observed result without credentials or private images. Fix failures in the corresponding implementation and add a regression test before moving on.

1. **Shared scheduling.** Compare the installed Engine with the tested revision. Build the derived image and check the shared mount and connection IDs. Run a Chroma job alongside foreground generation and a matching Slurp media job. Verify foreground priority, no provider overlap on the same lane and release after cancellation. With all browsers closed, check two monitored chats for exactly one delivery per eligible request.
2. **ComfyUI.** Test a basic graph, then an authenticated reference graph with likeness first and approved clothing last. Verify missing slots fail before submission. Cancel a queued job and interrupt the worker during another render. Confirm completed output is recoverable without a second submission. Inspect upstream history if the Engine loses a prompt ID.
3. **Character learning.** Rate positive and poor ordinary clothing examples. Repeat a comparison and check that cached evidence costs no extra text allowance. Dismiss a proposal, approve another, verify the worn selection and next prompt, then restore and revoke reuse. Reverse a likeness vote and change the heart during a pending comparison to check stale results are discarded.
4. **Card lifecycle.** Test both transfer sources with an edited card under a new ID. Check destination conflicts, retained ratings, gallery links and large card limits. Try a primary character and a recurring friend for retry. Verify preview, acceptance and one-step restore without a chat post.
5. **Editor fidelity.** Compare the same ordinary portrait and requested edit across the three editors. Check identity, clothing and framing against the source. Record any provider response or storage-host mismatch before changing the adapter.

## Reproduce the checks

Run from the repository root in a clean checkout. The worker packaging test reads committed files from `HEAD`. The client ZIP uses the working tree.

```sh
node --input-type=module --check < "extension/Chroma Likeness/extension.js"
node --test server/test/*.test.mjs
bash scripts/test-native-worker-package.sh
mkdir -p releases
sh scripts/package.sh
```

For the optional upstream check, use Node 24 with a trusted Engine checkout.

```sh
node scripts/test-marinara-media.mjs /path/to/Marinara-Engine
```

The check against [Marinara 743be3a](https://github.com/Pasta-Devs/Marinara-Engine/tree/743be3a04298f1286cf2120dda72fd12ec5badc5) serialized a same-account Venice competitor and exercised ComfyUI upload, submission, history polling and output download with a mocked network. It loads selected upstream modules. Full Engine startup, the derived image, installed Slurp interoperability and real provider behavior remain unverified.

Group related changes into one commit on `server-side`, verify GitHub Actions and fast-forward `feature/picture-test` only for a verified integration milestone. Leave `main` unchanged pending explicit approval.
