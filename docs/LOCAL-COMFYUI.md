# Lustify in ComfyUI with Chroma Likeness

This guide sets up local, free picture generation on your PC (RTX 4070 Ti 12 GB, 32 GB RAM) and connects it to Chroma Likeness 3.2.0 in Marinara, including on your phone over Tailscale.

**Do you need to build a workflow?** No. Likeness builds the ComfyUI workflow itself for every picture: plain text-to-image for a new character, and the same picture with the hearted face held by IPAdapter once you've hearted one. The JSON files in `docs/comfyui/` are copies of exactly what it sends. They're only for testing or tweaking inside ComfyUI.

## What you'll have at the end

| Step in Likeness | What ComfyUI runs |
|---|---|
| New picture (no heart yet) | Lustify text-to-image |
| Hearted character | Lustify + IPAdapter Plus Face, fed the main heart and up to 2 extra hearts |
| Two people in one picture | One IPAdapter per person, masked to the left and right halves |
| Outfits | Taken from the saved outfit's written description (outfit pictures aren't sent to ComfyUI) |
| Moving photos (🎬) | Still SpicyAPI, if you keep a SpicyAPI key in Settings |

Rough times on a 4070 Ti at 896×1152, measured from when the picture starts to when it's posted:

| Checkpoint | Settings Likeness uses | Time |
|---|---|---|
| Lustify SDXL (standard) | DPM++ 2M SDE Karras, 30 steps, CFG 3.5 | about 6–10 s |
| Lustify DMD2 | LCM Exponential, 8 steps, CFG 1 | about 2–4 s |
| Either, with the detail pass on | plus a 1.4× upscale and refine | about 1.5–2× longer |
| First picture after starting ComfyUI | loads the model into memory | add 15–40 s |

These times are estimates, and the writer model's planning time (NanoGPT) comes on top.

## 1. Install ComfyUI (Windows portable)

1. From ComfyUI's GitHub Releases page (github.com/comfyanonymous/ComfyUI/releases), download the **Windows portable package for NVIDIA GPUs** (a `.7z` file).
2. Extract it with 7-Zip somewhere with plenty of space, for example `C:\AI\ComfyUI_windows_portable`. Expect 10 GB or more once models are added.
3. Double-click `run_nvidia_gpu.bat` once. When the console shows `To see the GUI go to: http://127.0.0.1:8188`, open that address to confirm it works. Then close the console window.

The portable version is the easiest to give launch options to. If you already use ComfyUI Desktop, the same steps apply, but you set the listen address and CORS option in its server settings instead of the `.bat` file.

## 2. Get Lustify (an SDXL version)

1. Open the LUSTIFY model page on Civitai. Adult models now open on **civitai.red**.
2. In the Versions list, choose a version whose **base model is SDXL 1.0**: OLT (V6) or ENDGAME (V5), and/or their **DMD2** build for speed. **Skip v10**: it's built on Krea 2, and IPAdapter Plus Face only works with SDXL.
3. Put each `.safetensors` file in `ComfyUI_windows_portable\ComfyUI\models\checkpoints\`.

Having both the standard and the DMD2 file is a good setup. Likeness picks the right sampler from the file name: names containing "DMD2" get the fast settings automatically.

## 3. Install IPAdapter Plus (keeps the hearted face)

**The nodes.** Use one of these:
- With Git installed: open a terminal in `ComfyUI\custom_nodes\` and run
  `git clone https://github.com/cubiq/ComfyUI_IPAdapter_plus`
- Without Git: download the repository as a ZIP from GitHub, extract it into `custom_nodes`, and rename the folder to `ComfyUI_IPAdapter_plus`.
- Or, if your ComfyUI has the Manager: search for "ComfyUI_IPAdapter_plus" and install it.

**The two model files.** Their names must match exactly, because the loader finds them by name:

| Save as | In folder | Download from (Hugging Face, h94/IP-Adapter) |
|---|---|---|
| `CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors` | `ComfyUI\models\clip_vision\` | `models/image_encoder/model.safetensors` (rename it after downloading) |
| `ip-adapter-plus-face_sdxl_vit-h.safetensors` | `ComfyUI\models\ipadapter\` (create it) | `sdxl_models/ip-adapter-plus-face_sdxl_vit-h.safetensors` |

You don't need insightface or the FaceID models. Likeness uses the Plus Face model, which avoids that install entirely.

## 4. Let your phone reach ComfyUI

1. Right-click `run_nvidia_gpu.bat` → Edit. On the line that starts ComfyUI (it contains `main.py`), add these to the end:
   `--listen --enable-cors-header`
   - `--listen` lets other devices on your network (including Tailscale) connect.
   - `--enable-cors-header` lets the Marinara page in your phone's browser talk to ComfyUI.
2. Start ComfyUI with the `.bat` file. If Windows Firewall asks, allow it on **private networks**.
3. Make sure Tailscale is running on the PC. On your phone, open `http://<PC's Tailscale IP>:8188`. You should see ComfyUI. If you don't, Likeness won't be able to reach it either.

**Keep it private.** `--listen` opens ComfyUI to every network the PC is on, with no password. Tailscale keeps it within your own devices, so never port-forward 8188 on your router. To allow only this PC and Tailscale, use `--listen 127.0.0.1,<PC's Tailscale IP>` instead of a plain `--listen`.

**If you open Marinara through an `https://` address,** the browser will block an `http://` ComfyUI. Either open Marinara over `http://` with the Tailscale IP, as you do now, or serve ComfyUI over https too.

## 5. Optional: test the workflow inside ComfyUI

1. Drag `docs/comfyui/likeness-text-only.json` onto the ComfyUI page and click **Queue**. That makes a plain Lustify picture with Likeness's exact settings.
2. Drag in `likeness-face-standard.json` (or `likeness-face-dmd2.json`). In the **Hearted picture 1** node, choose any picture Lustify made, then click **Queue**. The result should keep that face.

If the checkpoint node shows red, select your Lustify file in it. These files are in ComfyUI's API format. Current ComfyUI opens them directly; if yours doesn't, skip this step, because Likeness doesn't need it.

## 6. Install Likeness 3.2.0 and switch it to ComfyUI

1. In Marinara: **Settings → Addons → Personal Extensions**. Import `releases/Chroma-Likeness-Marinara-3.2.0.zip`, approve it, and reload the tab.
2. Open the **Likeness** panel → **Settings and diagnostics**.
3. **Picture provider:** choose **ComfyUI on your PC (local, free)**. The address box fills in Marinara's own host with `:8188`. If ComfyUI runs on the same PC as Marinara, that's already correct. Otherwise, type the PC's Tailscale address, for example `http://100.101.102.103:8188`.
4. Tap **Refresh model lists**. Both model dropdowns now list your checkpoints, with Lustify first.
   - **New pictures:** your Lustify file.
   - **Hearted pictures:** the same file. IPAdapter holds the face, so no separate editing model is needed.
5. ComfyUI's own settings:
   - **Sampler settings:** leave on Auto. It picks DMD2 or standard from the file name.
   - **How strongly hearted faces are held:** Balanced (0.75) is a good start. Use Strong (0.9) if faces drift, or Light (0.6) if poses look stiff.
   - **Detail pass:** Off for speed. Turn it on if faces in full-body or distant shots look soft.
6. Keep your **NanoGPT key** (writer and vision) and, if you want 🎬 Animate, your **SpicyAPI key**. To enter or check the SpicyAPI key, switch the provider to SpicyAPI, enter it, then switch back. Every provider keeps its own key or address.
7. Tap **Save settings**, then **Check connection (free)**. You should see:
   - `✓ ComfyUI reachable at … · RTX 4070 Ti, 12 GB · N checkpoints`
   - `✓ IPAdapter Plus Face ready: hearted faces are held.`
8. Tap **Test generation + edit**. Step 1 draws a red-haired woman's portrait, and step 2 puts the same face at a beach. If both pass and the faces match, you're done. Nothing is posted to chat during the test.

## 7. Using it

Everything works as before: contextual photos, Generate, sets, Another, dares, wardrobe, and morning and night photos.

- **Start a character:** generate a picture from her description. Heart (♡) the one that looks right. Add one or two **extra hearts** (♡+) from other angles; each one helps IPAdapter keep her face.
- **Only generated pictures can be hearted.** Likeness's own pictures and Marinara's image tools count; photos uploaded into the gallery don't. Likenesses are for invented characters, not real people.
- **Two people:** each person's main heart is placed on one half of the picture, so the writer's "on the left / on the right" placement matters. Two people standing side by side work best.
- **Outfits:** the saved outfit's description goes into the prompt. 👍/👎 on outfit photos still teaches it, as before.
- **Hair and build** come from the written appearance notes that Likeness keeps for each heart. IPAdapter mainly holds the face, so the notes do the rest.

## Troubleshooting

| What you see | Fix |
|---|---|
| "Could not reach ComfyUI at …" | ComfyUI isn't running, the address is wrong, or it was started without `--listen --enable-cors-header`. Test the address in the phone's browser first. |
| No checkpoints in the dropdown | The Lustify file isn't in `models\checkpoints`, or ComfyUI was running when you added it. Restart ComfyUI, then tap Refresh model lists. |
| "Hearted faces: IPAdapter Plus nodes are not installed" | Do step 3, restart ComfyUI, then tap Refresh model lists. Pictures keep working from the written appearance meanwhile. |
| "ComfyUI is missing models/ipadapter/…" | A model file is missing or misnamed. Compare it letter by letter with the table in step 3. |
| "ran out of graphics memory" | Turn the detail pass off and close games or other programs using the GPU. 12 GB is plenty for SDXL at these sizes without the detail pass. |
| Face drifts between pictures | Add extra hearts from other angles, or raise the strength to Strong. Pick hearts where the face is clear and near the top of the picture, because Likeness crops from the top for IPAdapter. |
| Pictures look stiff or copy the heart's pose | Lower the strength to Light. |
| The first picture takes a long time | Normal: ComfyUI loads Lustify on the first job after starting. Later pictures are fast. |
| 🎬 Animate missing | Animate uses SpicyAPI. Enter a SpicyAPI key (step 6.6). |
| Something else | Open the panel's **Activity log**, tap **Copy log**, and send it to me. ComfyUI's console window also shows the error. |
