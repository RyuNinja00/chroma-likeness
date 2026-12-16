# Chroma Likeness server development handoff

## Current milestone

Client 4.5.1-server.22 and native worker 0.3.3. Develop on `server-side` and fast-forward `feature/picture-test` only after verifying CI. Leave `main` unchanged pending approval. Check the remote heads and the [worker workflow](.github/workflows/server-worker-check.yml) at the start of the next session. The Git commit containing this document identifies the milestone.

The [worker guide](server/README.md) covers setup, ownership, data protection, and the new controls. Keep the original Compose project and persistent ledger volume. Preserve client approval and card data. No browser runtime, extra HTTP port, or privileged container is required.

## Implemented

- Opt-in shared Docker exchange with a build-time registration in Marinara's connections plugin. Venice multi-edit and Runware use the Engine's in-process provider lanes, background permits and connection admission. ComfyUI goes through the Engine's native image service once. Active queue settings, a matching Engine endpoint/account and the same server process matter. This cannot serialize external processes. Text and vision calls remain independent.
- Saved ComfyUI connections support basic text-to-image, custom API graphs, reference slots, proxy credentials, cancellation and output retrieval. Worker restart can recover output bytes for review. Ambiguous generation and delivery are never automatically replayed. Engine loss during an upstream render may require manual history inspection.
- Native solo shots record the saved outfit key. A confirmed rating can file and analyze the latest shot, or compare linked photos. Venice vision returns a bounded garment vocabulary. Positive targets, negative comparisons, approval, dismissal, description history, selected outfit synchronization and optional provider-bound clothing photo reuse are implemented. Existing legacy votes and photos are retained. Analysis uses full images and one text allowance per attempt.

## SpicyAPI editing in 0.3.3

- [Model-specific editing](server/README.md#spicyapi-image-editing) now covers Seedream 5.0 Pro, Seedream 5.5 and Qwen Image Edit Spicy. Client and worker share the prompt code. Regenerate the embedded copy with `node scripts/sync-spicy-prompts.mjs` after changes.
- The native direct path requires `CHROMA_SPICYAPI_KEY` on the server and explicit saved models. It supports one Qwen source, numbered Seedream references, approved outfit guidance and text-to-image for initial portraits. It does not use the shared Marinara exchange. The existing shared providers are unchanged.
- The new tests exercise prompt routing, trimming, upload order, cancellation and task handling using mocks. Live model output and signed storage hosts need verification on an authorized test account. Compare the same portrait and request with all three editors before judging visual gains.

## Card versions and first portraits in 0.3.2

- [Transfer learning](server/README.md#transfer-learning-to-a-new-card) uses an explicit earlier card ID or character JSON export and the new main card in the selected chat. The client checks paused ownership, previews the copy, rereads both cards and verifies the nested patch. Only current likeness and missing wardrobe items travel. Existing conflicting learning, provider authorizations and worker memory stay separate.
- [Retry first appearance](server/README.md#retry-first-appearance) uses a confirmed native solo job. The worker ignores old references, outfit state and shared Chroma appearance, then uploads a gallery candidate without posting. The latest candidate per chat is stored as IDs and a local path. Accepting starts a new heart revision with a one-level restore on the card. The scene field also accepts /retry.
- Offline coverage in server/test/card-learning.test.mjs and server/test/portrait-retry.test.mjs exercises the actual client handlers with mock storage, nested card updates and the native worker with mock providers. Test both controls on an installed Marinara instance before treating them as live verified.

## Feedback learning in 0.3.1

- Server likeness ratings are opt-in per session. New solo photos up to 4 MiB record a job ID, reference revision and image hashes. The worker verifies the gallery bytes, character, heart, chat, previous vote and active ownership before applying a rating. It stores only a bounded set of labels per comparison. A repeated comparison with the same model can reuse the result. Existing ratings without revision markers remain available.
- Clothing learning combines observations across rated photos for one chat, character and saved outfit. Compare up to four photos per confirmed action. The worker retains structured clothing observations and hashes in the local ledger. Newly analyzed observations can affect a proposal. Only approval changes the description or generation guidance. Photo reuse needs its own explicit approval.
- Review conflicting attributes, restore previous descriptions, or clear saved observations. A worn outfit stays in planner context even with a large wardrobe. Approved clothing text reaches solo and pair prompts. Reference photo reuse remains solo only.
- Check `server/likeness-learning.mjs`, `server/clothing-memory.mjs`, `server/clothing-learning.mjs` and the associated tests first when extending this work. The client request builders are exercised with Node and mock storage. No browser or paid model was used for verification.

## Verification

From the repository root run the following commands.

```sh
node --test server/test/*.test.mjs
node --input-type=module --check < "extension/Chroma Likeness/extension.js"
bash scripts/test-native-worker-package.sh
sh scripts/package.sh
```

The milestone has 188 offline tests. GitHub Actions runs the Node 22 suite, source package checks and the default worker Docker build. Artifact publication stays optional. The optional host compatibility check uses Node 24 and a trusted Marinara checkout.

```sh
node scripts/test-marinara-media.mjs /path/to/Marinara-Engine
```

Checked against [Marinara 743be3a](https://github.com/Pasta-Devs/Marinara-Engine/tree/743be3a04298f1286cf2120dda72fd12ec5badc5). The script exercises the upstream queue with a same-account competitor and the upstream ComfyUI adapter with mocked upload, prompt, history and view responses. It substitutes the network and selected surrounding dependencies. This does not start a full Engine.

## Next integration work

1. Test the derived Engine Docker build against the installed Engine revision. Stage with a separate test copy of user data. Verify the volume ownership, connection IDs and shared queue switch. Check a Chroma request alongside foreground generation and a Slurp media job using the same account.
2. Run a basic ComfyUI workflow, then a reference workflow. Check authenticated proxy access, cancellation while queued, worker interruption and collection of completed output without duplicate submission. The current bridge aborts the Engine request. It cannot guarantee cancellation of an already running external render.
3. Check one positive and one poor ordinary character photo through the UI. Review, dismiss, approve and revoke. Confirm card merge behavior for a primary character and a friend. Run a solo image only with explicit operator consent for provider charges. Verify the resulting clothes and retained likeness.
4. With an approved test account, verify an eligible solo thumbs-down, reversal, cancellation and heart change. Compare several rated photos twice. Check that a repeat with unchanged inputs uses no new text allowance. Verify the new controls and prompt quality with a real model.
5. On test copies of an edited card, compare direct copy and JSON import. Verify existing destination fields, copied ratings, the gallery preview, acceptance and restore. Check actual card size limits when previous references are large.
6. Live provider fidelity, the optional derived Engine container and Slurp coexistence remain unverified. Do not claim production readiness or deploy to the user's server on the basis of mocked tests.
