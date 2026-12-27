# Chroma Likeness on Unraid

This installs one native Docker worker next to an existing Marinara Engine. It runs without a browser, Compose, a plugin or a new listening port. Use this installer for **direct mode** with RedPill, NanoGPT, SpicyAPI or Venice writing and Venice, SpicyAPI, Runware, OpenUncensored or ComfyUI pictures. Shared scheduling requires the [derived Engine setup](README.md#shared-marinara-media-scheduling-and-comfyui).

**Already running the Compose worker?** Keep that project, network and data volume. The installer stops if it detects the Compose worker. See [existing Compose installations](#existing-compose-installations) below. Never run two workers on the same installation.

## Test worker 0.17.0

For an existing **direct** installation, pause jobs and wait for the drained confirmation. Back up Marinara. In the Unraid terminal, run the following block. It checks for the existing installation, makes a private backup of worker appdata beside the current directory and starts the installer. Press Enter at the prompts to keep saved values. Keep the backup private because it can contain provider keys.

```bash
(
  set -e
  umask 077
  home=$(docker inspect -f '{{index .Config.Labels "chroma.unraid.home"}}' chroma-likeness)
  [[ "$home" == /* && -f "$home/.chroma-unraid" ]] || {
    echo "Existing direct Chroma installation not found."
    exit 1
  }
  work=$(mktemp -d)
  trap 'rm -rf -- "$work"' EXIT
  git clone --depth 1 --branch feature/picture-test https://github.com/RyuNinja00/chroma-likeness.git "$work/chroma"
  tar -czf "${home}-backup-$(date +%Y%m%d-%H%M%S).tar.gz" -C "$home" .
  CHROMA_HOME="$home" bash "$work/chroma/scripts/install-unraid.sh"
  docker exec chroma-likeness node -p "require('./package.json').version"
)
```

Check for **0.17.0**. Under **Marinara → Settings → Addons → Personal Extensions** replace Chroma Likeness with [Chroma-Likeness-Marinara-4.5.1-server.44.zip](../releases/Chroma-Likeness-Marinara-4.5.1-server.44.zip). Approve the replacement and reload each open Marinara tab. Verify monitoring scope, model selections and budgets before resuming. See [Docker writer controls](README.md#docker-writer-controls). The standard installation instructions below still target the main release.

For the new build, review [live model checks](README.md#live-model-checks). Save the exact video model, resume your worker and use **Check saved models on Docker** to test provider metadata without creating a picture or clip. Live image limits are optional.

Review [group cards and editor fallbacks](README.md#group-cards-and-editor-fallbacks). Automatic group detection follows the existing friend setting. Alternate pair editors and written looks require opt-in. Z-Image repaint handoff follows the original setting.

The default [automatic photo checks](README.md#automatic-photo-checks) recognize indirect requests and use your existing initiative and story settings. For broader coverage, choose **Settings → Server · photo checks → Every eligible reply** and save. Each extra check may use a paid writer call and a daily job even without a photo. Confirm **Photo checks** in Docker companion. **Use Docker’s setting** preserves the CLI setting. **Photo cues and initiative** overrides it.

Both new installer prompts are optional. Leave them blank for the existing SpicyAPI setup. If using direct ComfyUI, set its LAN origin here and save the exact model filenames in the extension. See [direct providers and clips](README.md#direct-providers-and-moving-photos).

To [inspect the next rejected prompt](README.md#inspect-a-rejected-photo-prompt) or [diagnose a truncated writer response](README.md#writer-response-truncated), run `docker exec -it chroma-likeness node inspect-prompt.mjs` before trying again. For [automatic photo sets](README.md#context-and-continuity), enable the Conversation photo sets setting and save. The first frame should appear as `auto-frame` in the Activity log.

## Upgrading picture controls

For the Handy compatibility update, keep client **4.5.1-server.40** if installed. Pause jobs and wait for the drained confirmation. Back up the private appdata directory. Update older clients in place, then repeat [step 2](#2-install-from-the-unraid-terminal) using the same URL and network. Press Enter to retain saved credentials. Confirm **0.13.2** in the Docker companion panel before resuming. In **Contextual chat photos**, try **Picture the last reply** on a pictured reply, then **Regenerate or replace a picture**. Confirm a replacement only after selecting the intended preview. Each test may incur provider charges. See [manual picture controls](README.md#manual-picture-controls).

## Recover a photo

Recovery requires worker 0.11.0 or later and client server.37 or later. Keep your existing appdata. Choose the original target chat and pause the worker. Open **Server-side automatic photos → Recover saved photos → Find saved photos**. Check the gallery before confirming a restore. [Recovery instructions](README.md#recover-saved-photos) cover lost confirmations and limits. To list local copies in a direct Unraid installation, run `docker exec chroma-likeness node recover-photo.mjs list`.

## Activity log

Client server.27 and later copy the latest eight job summaries from each worker update into the local Activity log, including jobs seen after reopening Marinara. Fast intermediate steps may be missed. Worker 0.5.1 and later record why a plan was skipped. Older skips without reasons cannot be reconstructed. A writer decline is a photo decision, not a provider authentication error. The new entries omit prompts, replies and credentials.

## 1. Configure the extension

1. Import `Chroma-Likeness-Marinara-4.5.1-server.40.zip` in Marinara under **Settings → Addons → Personal Extensions**. Replace the older Chroma copy if present, approve it and reload. If you already have this version, keep it.
2. Open **Chroma Likeness → Settings**. Under **Writing and vision run on**, choose **RedPill (OpenAI compatible)**, **NanoGPT** or **Venice** and explicitly select **Writing model**. Use the exact provider model ID in the custom field if the list is unavailable.
3. Under **Picture provider**, choose your provider. Explicitly select both **New pictures** and **Hearted pictures**. The worker needs saved choices even if the picker displays defaults. For SpicyAPI, choose a supported generator and Seedream 5.0 Pro, Seedream 5.5 or Qwen Image Edit Spicy for editing.
4. Click **Save settings**. Leave monitoring off until setup passes. **Keys typed here are saved in Marinara and the worker uses them**, so you can press Enter at every key prompt in the installer. A key entered in the installer (or later with `manage.sh keys`) takes precedence over the extension’s copy. Marinara connection credentials are separate. Do this step before the installer: its preflight reads these settings and stops with “No Chroma settings saved yet” otherwise.

Use worker 0.13.2 with client server.40 for [Character memory](README.md#character-memory). Check the reported worker version after the upgrade, then refresh memory. Monitor both the original conversation and its linked scene to carry outfits and scene details between them. See [context and continuity](README.md#context-and-continuity) for the scene editor and optional settings.

**After upgrading** open **Chroma Likeness → Settings and diagnostics → Docker companion**. Check the reported writer and picture models, key locations and server vision model. Adjust the settings and click **Save settings**. Wait for **Docker applied the saved settings**. See [Docker companion settings](README.md#docker-companion-settings) for limits and scheduling. The terminal key manager remains available for rotating private keys.

## 2. Install from the Unraid terminal

Open **Unraid → Terminal** and paste the whole block. Use the same command for updates after pausing and draining the worker and backing up appdata. The temporary clone uses the main branch and requires authenticated access to the private repository. It is removed on exit. Settings, the key manager and worker data stay in appdata.

```bash
(
  set -e
  work=$(mktemp -d)
  trap 'rm -rf -- "$work"' EXIT
  git clone --depth 1 --branch main https://github.com/RyuNinja00/chroma-likeness.git "$work/chroma"
  bash "$work/chroma/scripts/install-unraid.sh"
)
```

**If Git or authenticated access is unavailable on Unraid**, sign in to GitHub on your computer, open the [main branch](https://github.com/RyuNinja00/chroma-likeness/tree/main) and choose **Code → Download ZIP**. Extract the ZIP, copy the project to Unraid and run `bash scripts/install-unraid.sh` from the project root. Keep the `server` and `scripts` directories together.

**Single-file alternative for direct mode** · Download the raw [Chroma-Unraid-0.13.2.sh](../releases/Chroma-Unraid-0.13.2.sh) file from GitHub and copy it to Unraid. Run `sha256sum Chroma-Unraid-0.13.2.sh` in that folder. Check that it matches `1199e5709c89b9aa6b6f29e9e61e2a2ebccab585d93106b28edc49f8154a502e` before running `bash Chroma-Unraid-0.13.2.sh`. Choose one installation method.

From an existing trusted checkout, run `bash scripts/install-unraid.sh` at the repository root. Docker pulls the Node base image and installs the worker dependencies during the build. No GitHub access is required by the running container.

## 3. Answer the prompts and save the keys

Enter the URL you use for Marinara on your LAN, including the HTTP or HTTPS scheme and published port, such as `http://192.168.1.50:7860`. Use your server’s actual IP and port. Omit any path after the port. Accept **bridge** for LAN access. If you already use a custom bridge, you can enter its name and use the Marinara container name and internal port instead. Container localhost points back to the worker. Use a trusted network or a trusted HTTPS endpoint. The default time zone is America/Los_Angeles.

Press **Enter** at each unused prompt. For a secret, paste only the value, without quotes or a Bearer prefix. Typing and pasting are invisible. Press **Enter** to submit each one. Do not put credentials in shell commands, screenshots, issues or chat.

| Prompt | What to supply |
| --- | --- |
| Marinara admin secret | Only if your Engine requires its admin secret |
| HTTP Basic username and password | Use the username and password from the Marinara sign-in page when login is enabled. Leave both blank only when the API permits access without a login. |
| NanoGPT | Your NanoGPT API key if NanoGPT writes the prompts |
| Venice | Your Venice key for Venice writing, pictures or optional server vision |
| SpicyAPI | Optional when the key is saved in the extension. Used for SpicyAPI pictures and for SpicyAPI writing |
| Runware | Only for Runware pictures |
| Venice vision model ID | Optional exact Venice model ID with multi-image vision support for server likeness and wardrobe comparisons. Requires the Venice key |
| RedPill API key | Paste the key at the hidden prompt for RedPill writing or server vision |
| RedPill multi-image model ID | Optional. When set, sends confirmed server likeness and wardrobe comparisons to RedPill in place of Venice. Enter a single `-` to remove the override. |
| OpenUncensored | Optional server key for direct still images |
| Direct ComfyUI origin | Optional trusted HTTP(S) address including port, without credentials, path or query |

**RedPill writing + SpicyAPI pictures**. Use the client ZIP above, choose RedPill and save the exact writing model ID from your RedPill account. Use **Custom model id…** if the catalogue is unavailable. Keep your existing picture models. Run the Git clone command above to upgrade an older key manager. Enter the RedPill and SpicyAPI keys, leaving the RedPill vision model empty for writing alone. The browser can leave its RedPill key blank for native jobs. Browser-only tests require a separate key in extension storage. See [RedPill settings](README.md#redpill).

For **NanoGPT writing + SpicyAPI pictures**, enter the NanoGPT and SpicyAPI keys. For optional server learning, enter a Venice or RedPill key and select the vision provider and model in the extension. For **Venice writing + Venice pictures**, one Venice key covers both.

The installer saves literal values under `/mnt/user/appdata/chroma-likeness/private/settings` with mode 0600. The file is plaintext, mounted read-only, and loaded inside the Node process. It is separate from Docker’s configured environment and build context. Restrict the appdata share and its backups. Host and Docker administrators can still read credentials. Worker-provided keys take priority. Blank RedPill, NanoGPT, Venice, SpicyAPI, OpenUncensored or Runware keys use the key saved in the extension. **Settings → Docker companion** shows where each key comes from (Docker, extension or missing). Clearing a worker key leaves any extension copy intact.

**If preflight reports HTTP 401**, open your Marinara URL in a private browser window on the LAN to verify your login. The worker has its own connection and cannot use a browser session. If necessary, check **Settings → Advanced → Access** in Marinara or the Engine's `BASIC_AUTH_USER` and `BASIC_AUTH_PASS` configuration. The admin secret is separate from this login. Keep credentials out of commands and logs. The installer offers one login-only retry using the existing build. After a failed first setup, rerun the entire Git clone block in step 2. Press Enter to retain each saved provider key. The installed key manager is intended for a running worker.

The preflight checks the Marinara API, approved extension, model selection, key presence and storage. It makes no provider requests and cannot confirm a provider accepts a key. If the first preflight fails, settings are saved for correction. Fix the reported issue and repeat the installation command. On updates a failed preflight keeps the previous settings and container. If changing the server URL or network, reenter any Marinara login details.

## 4. Start monitoring and manage keys

After **Worker started**, choose a chat in **Server-side automatic photos** and select **Enable / update server monitoring**. If upgrading an already enabled worker, resume after verifying its heartbeat. Existing enabled monitoring can start processing jobs immediately. Provider charges can apply to normal jobs.

To change keys, pause and drain the worker in Chroma, then paste the following command. Press **Enter** to keep any existing value or enter a single `-` to clear it. The manager checks the new settings and recreates the container from the same image, keeping its data. Resume monitoring afterward.

```bash
bash /mnt/user/appdata/chroma-likeness/manage.sh keys
```

For a read-only check and recent logs, run the following commands.

```bash
bash /mnt/user/appdata/chroma-likeness/manage.sh check
docker logs --tail 30 chroma-likeness
```

To update the code or change the URL, pause and drain, back up appdata, and repeat step 2 with the new installer. The container is named `chroma-likeness`. The ledger, lock and recovery spool live in `/mnt/user/appdata/chroma-likeness/data`. Keep that directory intact. Never delete it to clear a failed startup. If replacement is interrupted and a container named `chroma-likeness-previous` exists, inspect both containers before starting either one.

## Existing Compose installations

For a worker upgrade, use [the Compose build and verification steps](README.md#install-or-upgrade). The commands below are for changing keys with the existing image.

Pause and drain in the extension. From your original checkout’s `server` folder, keep your original project name and Compose files. Edit the existing `.env` privately with `nano .env`. The writer variables are `CHROMA_REDPILL_KEY`, `CHROMA_NANOGPT_KEY` and `CHROMA_VENICE_KEY`. Direct pictures use `CHROMA_VENICE_KEY`, `CHROMA_RUNWARE_KEY` or `CHROMA_SPICYAPI_KEY`. Optional visual learning uses `CHROMA_VENICE_KEY` and `CHROMA_GARMENT_VISION_MODEL`. In nano press Ctrl+O, Enter, then Ctrl+X. Keep the rest of your settings unchanged.

```bash
chmod 600 .env
docker compose run --rm chroma-worker node doctor.mjs &&
  docker compose up -d chroma-worker
```

For shared mode include `-f compose.yaml -f compose.shared.yaml` after `docker compose` in both commands, and preserve any project or environment flags you originally used. The Compose setup passes credentials as container environment values. Restrict Docker administrative access.

## Build a portable installer

From a trusted checkout at the desired revision, run `bash scripts/package-unraid.sh`. It produces `releases/Chroma-Unraid.sh` from committed worker sources, with a checksummed payload. Run `mkdir -p releases && sh scripts/package.sh` for the matching client ZIP in a clean checkout.
