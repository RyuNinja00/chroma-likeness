# Chroma server-hosted compatibility worker (experimental)

This first milestone moves the existing approved client runtime onto the Docker host using a persistent headless Chromium profile. It is **not** yet a browser-free Node port. It preserves the existing extension pipeline rather than duplicating provider code or bypassing Marinara approvals. Manual controls remain in the normal UI. No privileged container, published sidecar port, Docker socket, or Marinara core changes are required. Chromium runs as a non-root user but Playwright's default launch does not enable the Chromium OS sandbox; only use a trusted private Marinara instance with trusted approved extensions.

## Setup

1. Back up Marinara data and your existing Chroma extension; stop any existing automatic photo jobs. On the Docker host, clone this branch:
   `git clone --branch server-side https://github.com/RyuNinja00/chroma-likeness.git`
2. From the repository root, run `sh scripts/package.sh`. Import the newly generated ZIP using Marinara's personal extensions UI; replace the old extension (do not leave two approved copies). Approve the change and reload all open Marinara tabs. Save existing provider settings to shared Marinara storage.
3. Find the existing Compose network and service address: `docker network ls`, `docker compose ps` (in your Marinara stack). Use the internal service name and port, not localhost. From this repository's `server/` directory copy `.env.example` to `.env` and edit the values. Keep credentials private; `chmod 600 .env`. The example URL and network are placeholders.
4. `docker compose build`
5. `docker compose run --rm chroma-worker node probe.mjs` (read-only API verification; does not print chat records).
6. `docker compose up -d` and `docker compose logs -f chroma-worker`. The worker must report a standby heartbeat, not a missing extension. Do not approve unrelated extensions merely to make the worker run.
7. In the Chroma panel, choose Server-side automatic photos. Choose All eligible chats, Selected target chat only, or Selected chat IDs, then Enable / update server monitoring. All mode includes future eligible chats. Existing messages are baselined, so there is no retroactive mass generation. The worker checks one chat at a time and serializes its automatic work. Existing opt-in daily tasks use the server timezone.
8. Test with a harmless new message in two separate chats, then close your phone browser and verify a new autonomous message is processed. Verify the gallery and chat attachment, and check provider usage for unexpected duplication. If Slurp is installed, check its native settings separately; the sidecar does not create or submit Slurp posts.

## Controls and limitations

- One worker replica only. Persistent named volume stores its browser profile and IndexedDB job claims. Never delete the volume during an active job. A crash after a paid request may require manual review; no automatic resubmission of ambiguous work.
- Manual generation remains in the user's browser, and keys still live in the existing Marinara extension storage. True backend-only credentials, a durable retry queue, provider-level global throttling, and full UI/data migration are future work.
- Every normal browser must run the new version, or an older tab may still make duplicate requests. Other approved browser extensions may also start in the worker; inspect and disable unnecessary ones before enabling it. Do not run multiple worker containers.
- Scope changes rebaseline selected chats; wait for the worker to finish before switching. To return to browser mode, stop the worker after it is idle (`docker compose stop chroma-worker`), disable server monitoring in the panel, and reload the browser.
- There is no automatic browser fallback on storage errors. All mode can use more model quota because each new eligible reply is checked; list mode limits scope.
- This worker only observes latest eligible replies; it is not a guaranteed event stream or a full replay of missed turns. Background work may lag on a long image request. Browser notification refresh is best effort.
- Slurp is a separate first-party package with its own settings and backend; do not create a second posting scheduler. Its actual offline posting behavior depends on your installed package and Engine version. No Slurp API calls are added by Chroma.
- Native server-extension sandbox has no network access; the headless compatibility approach is a deliberate interim decision. Real Docker deployment, actual API authentication and end-to-end feature parity still need testing on your instance.

## Checks

`node --test server/test/*.test.mjs` from the root. The GitHub workflow also syntax-checks the existing client script as an ES module. No live provider requests are made in these checks.
