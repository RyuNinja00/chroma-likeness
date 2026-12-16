# Native Chroma worker (experimental)

The service now runs directly in Node.js 22. No Chromium, Playwright, browser profile, DOM emulator, or browser session is required for automatic processing. The ordinary personal extension remains the settings/manual UI. The worker uses Marinara's authenticated REST APIs and the approved extension's shared storage. It does not modify Marinara core, bypass extension approval, or use a privileged container.

## Install or upgrade

1. Back up Marinara and the current extension. Stop the previous compatibility worker and wait for existing jobs to finish. Do not run both workers.
2. Clone the private repository on the Docker host (authenticated GitHub access required), or pull the branch if already cloned:
   `git clone --branch server-side https://github.com/RyuNinja00/chroma-likeness.git`
3. From the root run `sh scripts/package.sh`. Import the generated 4.5.1-server.3 ZIP, replace the previous copy, approve it, and reload all open Marinara tabs. Save your existing provider settings. The native worker supports NanoGPT or Venice writing, Venice image generation/reference editing, explicit saved models, and ordinary non-sexual photos. Locked photo mode must be off.
4. Find the actual Marinara network and internal service origin using `docker network ls` and `docker compose ps` in the Marinara stack. In this repository's server/ directory copy .env.example to .env and fill the actual values, including any required Marinara access credentials. The example origin is a placeholder. Keep .env private (chmod 600).
5. In server/ run `docker compose build`, then `docker compose run --rm chroma-worker node probe.mjs`. This verifies read-only API connectivity.
6. Run `docker compose up -d` and `docker compose logs -f chroma-worker`. Verify a native worker standby status in the Chroma panel.
7. In Chroma's Server-side automatic photos section choose All eligible chats (includes future chats), selected target chat, or explicit chat IDs. Enable / update server monitoring, even if the old compatibility mode was enabled (native-v1 protocol required). Old replies are not replayed. Conversation initiative and story settings apply in the limited ways described below.
8. Verify ordinary contextual photos in at least two chats, then close all user browsers and trigger/observe a new eligible autonomous reply. Confirm gallery and message delivery, no duplicate provider calls, and opt-in morning/night scheduling.

## Runtime details and limits

- One worker replica; persistent named volume holds a JSON job ledger, per-chat timestamp/ID cursors and exclusive process lock. Atomic file replacement and fsync reduce the risk of a partial ledger. Interrupted jobs are marked needs-review at startup, never silently charged again. On an unclean exit the lock remains: first confirm the old container is stopped, then remove worker.lock from the volume using a one-off maintenance container. Do not remove ledger.json or the lock during active work.
- The service discovers the exact approved Chroma extension via /runtime/client and reads /:id/storage; it never approves extensions automatically. It rechecks user mode/revision before paid calls and delivery. Browser automatic work pauses when server mode is enabled. Before switching scope or disabling, let any in-flight job finish and stop the worker to avoid races. No fallback if shared storage is unavailable.
- A conservative default of 24 automatic job claims per rolling 24 hours applies across all chats (including skipped or failed attempts); adjust MAX_JOBS_PER_24H in .env. This limits provider exposure but is not a monetary budget.
- Sequential polling, at most one job at a time; skips old messages, already pictured replies, native/other extension image attachments, and known in-progress Handy image markers. A failure after claiming a job is marked needs-review; it is not automatically replayed. On 429/503 the worker pauses for 60 seconds. The persistent ledger is intentionally not pruned yet.
- Uses chronological catch-up across paginated message history, with a 15-second settling delay for native agents. Up to five pages of 64 messages are fetched per check; if history is incomplete, that chat pauses rather than advancing past an unseen reply. Long requests may still delay other chats. It is not a real-time event stream. Daily tasks are opt-in and use the server timezone. The native planner applies the off/photos gates, but does not yet reproduce every original initiative cadence.
- Gallery uploads are MIME-checked, confirmed and attached to the intended roleplay/game reply or posted in a Conversation. Changed target replies are not overwritten. Shared per-character photo indexes and character-gallery copies are updated; failures in optional mirroring are marked in the ledger. Per-chat UI refresh is best effort. Native hearted reference editing reads version-1 card profiles and extra hearts; legacy IndexedDB-only hearts must first be migrated by the existing client.
- Provider parity is incomplete: no ComfyUI, Runware, SpicyAPI, OpenUncensored, animation, full wardrobe/scene continuity, locked photo processing or advanced model negotiation in the new native path. Manual UI functions are unchanged and still run in the user's browser. Two-person composition, basic outfit continuity and framing are implemented; visual identity fidelity still requires live testing. Native prompts are restricted to ordinary non-sexual pictures and provider safety mode stays enabled. No automatic safety-filter handoff.
- Optional CHROMA_NANOGPT_KEY and CHROMA_VENICE_KEY environment variables take precedence over saved client keys. Delete unused client key copies only after verifying the native setup; existing manual features still need browser-accessible keys. Docker env values are accessible to Docker administrators; do not commit .env. No sidecar HTTP port is exposed. The worker uses Marinara admin/basic credentials only for Marinara; provider requests never receive those credentials.
- Slurp is a separate Marinara feature package. This service does not schedule or submit Slurp posts. Upstream describes Slurp as a feature package with local routes, generation/media flows and background schedulers; Marinara also has an image-account queue for its own jobs. See [built-in agents](https://github.com/Pasta-Devs/Marinara-Engine/blob/main/docs/agents/built-in-agents.md) and [image providers](https://github.com/Pasta-Devs/Marinara-Engine/blob/main/docs/media/image-providers.md). The native Chroma direct-provider queue is separate from Marinara's queue; use conservative quotas. Actual Slurp offline operation still needs verification on the installed Engine/package version.
- This is a functional prototype, not feature parity with v4.5.0. Do not merge to main before live deployment tests.

## Checks

Run from repo root: `node --test server/test/*.test.mjs`. The GitHub workflow checks module syntax and mocked integration. No real provider requests are made. Live API and Docker tests on your instance are still required.

## Reliability revision .3

- Fixed JPEG/WebP uploads incorrectly named PNG, validated actual image file signatures, and added strict planner response validation.
- Restored ordinary photo framing, bounded two-person composition, basic outfit state and per-character gallery indexing.
- Added restart recovery and review counts, paginated history catch-up, private-context filtering, and browser completion notifications per chat.
- Current provider coverage remains NanoGPT/Venice writing and Venice images. A full rewrite of the remaining provider adapters and manual/wardrobe tools is not included in this revision.
- No live installation or production provider request is performed by CI. Review pending jobs in ledger.json and the Chroma panel before changing modes.
