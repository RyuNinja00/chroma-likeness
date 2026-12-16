# Chroma Likeness server development handoff

## Current milestone

Client 4.5.1-server.19 and native worker 0.3.0. Develop on `server-side` and fast-forward `feature/picture-test` only after verifying CI. Leave `main` unchanged pending approval. Check the remote heads and the [worker workflow](.github/workflows/server-worker-check.yml) at the start of the next session. The Git commit containing this document identifies the milestone.

The [worker guide](server/README.md) covers setup, ownership, data protection, and the new controls. Keep the original Compose project and persistent ledger volume. Preserve client approval and card data. No browser runtime, extra HTTP port, or privileged container is required.

## Implemented

- Opt-in shared Docker exchange with a build-time registration in Marinara's connections plugin. Venice multi-edit and Runware use the Engine's in-process provider lanes, background permits and connection admission. ComfyUI goes through the Engine's native image service once. Active queue settings, a matching Engine endpoint/account and the same server process matter. This cannot serialize external processes. Text and vision calls remain independent.
- Saved ComfyUI connections support basic text-to-image, custom API graphs, reference slots, proxy credentials, cancellation and output retrieval. Worker restart can recover output bytes for review. Ambiguous generation and delivery are never automatically replayed. Engine loss during an upstream render may require manual history inspection.
- Native solo shots record the saved outfit key. A confirmed rating can file and analyze the latest shot, or compare linked photos. Venice vision returns a bounded garment vocabulary. Positive targets, negative comparisons, approval, dismissal, description history, selected outfit synchronization and optional provider-bound clothing photo reuse are implemented. Existing legacy votes and photos are retained. Analysis uses full images and one text allowance per attempt.

## Verification

From the repository root run the following commands.

```sh
node --test server/test/*.test.mjs
node --input-type=module --check < "extension/Chroma Likeness/extension.js"
bash scripts/test-native-worker-package.sh
sh scripts/package.sh
```

The milestone has 138 offline tests. GitHub Actions runs the Node 22 suite, source package checks and the default worker Docker build. Artifact publication stays optional. The optional host compatibility check uses Node 24 and a trusted Marinara checkout.

```sh
node scripts/test-marinara-media.mjs /path/to/Marinara-Engine
```

Checked against [Marinara 743be3a](https://github.com/Pasta-Devs/Marinara-Engine/tree/743be3a04298f1286cf2120dda72fd12ec5badc5). The script exercises the upstream queue with a same-account competitor and the upstream ComfyUI adapter with mocked upload, prompt, history and view responses. It substitutes the network and selected surrounding dependencies. This does not start a full Engine.

## Next integration work

1. Test the derived Engine Docker build against the installed Engine revision. Stage with a separate test copy of user data. Verify the volume ownership, connection IDs and shared queue switch. Check a Chroma request alongside foreground generation and a Slurp media job using the same account.
2. Run a basic ComfyUI workflow, then a reference workflow. Check authenticated proxy access, cancellation while queued, worker interruption and collection of completed output without duplicate submission. The current bridge aborts the Engine request. It cannot guarantee cancellation of an already running external render.
3. Check one positive and one poor ordinary character photo through the UI. Review, dismiss, approve and revoke. Confirm card merge behavior for a primary character and a friend. Run a solo image only with explicit operator consent for provider charges. Verify the resulting clothes and retained likeness.
4. Live provider fidelity, the optional derived Engine container and Slurp coexistence remain unverified. Do not claim production readiness or deploy to the user's server on the basis of mocked tests.
