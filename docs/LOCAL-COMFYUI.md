# Local pictures with ComfyUI and FLUX.2 Klein

This guide sets up free picture generation on your PC (RTX 4070 Ti 12 GB, 32 GB RAM) for both Marinara extensions: **Chroma Likeness 3.4.1** and **Handy Adaptive 0.17.0**. Both use the same ComfyUI, the same address and the same model files.

**You don't need to build a workflow.** Both extensions build the ComfyUI job themselves for every picture. The JSON files in `docs/comfyui/` are copies of exactly what they send, in case you want to look at one or test it inside ComfyUI.

## What you get

**FLUX.2 Klein 9B** (the PornMaster adult finetune) makes every picture:
- **New characters** are drawn from text.
- **Hearted characters:** Likeness sends the main heart, up to 2 extra hearts and the outfit's picture as reference images 1, 2, 3… That keeps both her face and her clothes. Two people get each person's heart as references.
- **Handy Adaptive** sends the picture you ❤ as reference image 1.
- **Moving photos (🎬)** still use SpicyAPI, if you keep a SpicyAPI key in Likeness's Settings.

No custom nodes are needed: Klein's parts are built into ComfyUI.

Rough times on your 4070 Ti, counted from the start of a picture until it's posted:

| Setting | Time |
|---|---|
| Fast (the default): 4 steps, with the anatomy negative prompt | about 5–10 s |
| Detailed: 8 steps, more realistic skin | about 8–15 s |
| First picture after starting ComfyUI (it loads the model) | add 20–60 s |

These are estimates. The writer model's planning time (NanoGPT) comes on top.

## Setup: 3 steps

### 1. Run the setup on your PC

1. Get `Setup-ComfyUI-for-Likeness.bat` onto the PC: use the copy I sent, or open `setup/Setup-ComfyUI-for-Likeness.bat` on GitHub and click **Download raw file**. Right-click → *Save link as* on the GitHub page saves a web page instead, which won't run. Double-click the file. If Windows says *Windows protected your PC*, click **More info → Run anyway**.
2. It asks two things:
   - **Your Civitai API key**, for the adult Klein model. Get it at civitai.com (or civitai.red): profile picture → **Account settings → API Keys → Add API key**. Paste it with a right-click in the black window (Ctrl+V may not work there). The key is only used for the download and isn't saved. Your Civitai account must be allowed to see adult content (Account settings → content settings), or the download is refused.
   - **Whether to also download Lustify.** You don't need it, because Klein draws new pictures too.
3. Then it works on its own. It:
   - finds your ComfyUI (or installs the Windows portable version if there isn't one) and updates it, because Klein needs a 2026 ComfyUI. If it asks where to install, press **Enter** for your user folder, or type a folder such as `D:\AI` (ComfyUI goes inside it). Pasted paths with quotes, a bare drive like `D:`, or the folder of a ComfyUI you already have all work. It needs about 30 GB free;
   - downloads into the right folders, resuming if interrupted:
     - FLUX.2 Klein 9B (PornMaster V4 turbo, fp8, about 9 GB) into `models/diffusion_models`
     - the Qwen3 8B text encoder (about 8 GB) into `models/text_encoders`
     - the FLUX.2 VAE into `models/vae`
   - makes a desktop shortcut, **Start ComfyUI for Likeness**, which starts ComfyUI so your phone can reach it;
   - opens port 8188 for your Tailscale and home network only. Windows asks *Do you want to allow this app to make changes?* once: click **Yes**.
   - Finally, it starts ComfyUI and **checks everything**: that ComfyUI is new enough, sees the three files, accepts the extensions, and answers on your Tailscale address. Each check shows `[ok]` or `[problem]` with what to do. Then it shows **the ComfyUI address to use**, for example `http://100.101.102.103:8188`, and the next steps.
   - If you have the ComfyUI Desktop app, the setup recommends installing the portable version instead. The Desktop app needs two settings changed by hand and uses port 8000 by default.

You can run it again any time, including after an earlier version of it. Each step first checks what's already there, says `[ok] … already …` and skips it. Nothing is installed or downloaded twice, an interrupted download continues where it stopped, and a half-finished ComfyUI folder from an interrupted run is offered for cleanup instead of getting a second copy inside it. If ComfyUI is running, the update check is skipped rather than forcing you to close it.

### 2. Start ComfyUI

Double-click **Start ComfyUI for Likeness** and leave its window open while you chat. It's ready when the window shows a line starting `To see the GUI go to:`. To check it, open the address from step 1 in your phone's browser (with Tailscale on). ComfyUI's page should appear. If Windows Firewall pops up the first time, tick both **Private** and **Public** and click **Allow**. Never click Cancel: that creates a rule that blocks ComfyUI.

### Optional: test pictures on the PC first

With ComfyUI running, double-click **Test Likeness pictures** on the desktop. The setup makes this shortcut; you can also run `setup/Test-Likeness-Pictures.bat` from anywhere. It uses exactly the settings the extensions use and gives you a small menu:

- **1:** a new picture from a description (like a new character).
- **2:** the same person from the last picture, in a new scene (like a hearted picture).
- **3:** the same person from any picture file you choose.
- **4:** switch between Fast and Detailed quality.

Each picture is saved in **Pictures\Likeness tests**, opened, and timed, so you can see the real speed on your PC.

It also adds two ready-made workflows to ComfyUI's **Workflows** panel (the icon on the left, or press **W**): *Likeness test - new picture* and *Likeness test - same person from a picture*. Open one, edit the prompt, and press **Run**. If ComfyUI was already open in the browser, refresh that page first. The picture appears in the *Save Image* box and is saved in `ComfyUI\output`.

### 3. Switch the extensions to ComfyUI

**Chroma Likeness 3.4.1**
1. In Marinara, go to **Settings → Addons → Personal Extensions**. Import `Chroma-Likeness-Marinara-3.4.1.zip`, approve it (Marinara asks again after every update), and reload the tab.
2. Open the **Likeness** panel → **Settings and diagnostics**. Set **Picture provider** to **ComfyUI on your PC (local, free)**.
3. The address fills in by itself if ComfyUI runs on the same PC as Marinara. Otherwise, type the address the setup showed.
4. Tap **Refresh model lists**. Likeness finds Klein and uses it for **new pictures** and for **hearted pictures**, and tells you so.
5. Tap **Save settings**, then **Check connection (free)**. You should see `✓ FLUX.2 Klein ready`.
6. Tap **Test generation + edit**. It draws a portrait, then the same woman at a beach.

**Handy Adaptive 0.17.0**
1. Import `handy-adaptive-marinara.zip` (version 0.16.0) the same way, approve it, and reload the tab.
2. Open **⚙ → Pictures she sends**. Set **Image connection** to **ComfyUI on your PC (local, free)** and leave **For keeping a woman the same** on *Same as above*.
3. Leave **ComfyUI address** empty if ComfyUI runs on the same PC as Marinara. Otherwise, enter the setup's address.
4. Tap **Check ComfyUI**. It should say *FLUX.2 Klein ready*.

That's it. Chat as usual: heart (♡) a picture that looks right, add an extra heart or two from other angles, and later pictures keep her.

## Settings worth knowing (Likeness)

| Setting | What it does |
|---|---|
| **FLUX.2 Klein · quality** | **Fast**: 4 steps, CFG 1.3 for new pictures and 2 for pictures from hearts. Pictures of two people always use 8 steps, where extra limbs are most common. **Detailed**: 8 steps, CFG 1.5, giving the best anatomy and more realistic skin in about twice the time. CFG stays above 1 so Klein's negative prompt (extra heads, duplicate bodies, extra limbs, bad hands) actually counts. Every prompt also describes correct anatomy in positive words, as Black Forest Labs recommends. |
| **New pictures** model | Klein by default. If you also have Lustify, you can pick it here. It's fast and very good at explicit content, but holds no likeness on its own. |
| **Hearted pictures** model | Keep this on Klein: it's what holds the face and outfit. |
| The Lustify / SDXL settings | Only used when a Lustify or SDXL model is chosen. Their optional IPAdapter face matching (from the earlier 3.2.0 guide) still works, but isn't needed with Klein. |

## Troubleshooting

| What you see | Fix |
|---|---|
| "Nothing answers at …" (older versions: "Could not reach ComfyUI at …") | Usually ComfyUI was started without `--listen`. Its window then says "To see the GUI go to: http://127.0.0.1:8188", and it answers only on the PC itself. Close it and start it with the **Start ComfyUI for Likeness** shortcut; the window should say `http://0.0.0.0:8188`. Then open the address on the phone. If the page still doesn't load, check that Tailscale is on, on both devices, and run the setup again (it adds the firewall rule and warns if a rule is *blocking* Python). |
| "ComfyUI is running at …, but it was started without the setting…" | ComfyUI was started without `--enable-cors-header`. Start it with the **Start ComfyUI for Likeness** shortcut instead. |
| Windows Firewall blocks it anyway | Clicking Cancel on Windows' firewall prompt creates a *block* rule for Python, which beats the setup's allow rule. Open **Windows Defender Firewall with Advanced Security → Inbound Rules**, delete the *python* rules with a red circle, then start ComfyUI again and click **Allow** this time. |
| "…opened over https, so the browser blocks ComfyUI's plain http address" | Open Marinara with its plain `http://` address (for example `http://100.x.y.z:` followed by Marinara's port), the way you do now. A page opened over https can't call an http ComfyUI. |
| The address box is wrong | It is filled in as "Marinara's host, port 8188". That's only right when ComfyUI runs on the PC that serves Marinara. Otherwise, type the address the setup printed. `http://` is added if you leave it out. |
| "FLUX.2 Klein can't run yet: the text encoder … is missing" (or the VAE) | A download didn't finish. Run the setup again; it resumes. Then restart ComfyUI and tap **Refresh model lists**. |
| "this ComfyUI is too old for FLUX.2" | Run the setup again: it updates ComfyUI. Then restart ComfyUI. |
| The Klein download failed | Usually the Civitai key, or adult content not allowed on the Civitai account. Run the setup again and paste the key carefully. Or download **PornMaster Flux.2 Klein 9B → the newest "turbo fp8" version** from civitai.red/models/2382648 in a browser, move the file (any name containing "klein" works) into `ComfyUI\models\diffusion_models`, and run the setup again for the rest. At the key question, type `skip` to go straight to that. |
| "ran out of graphics memory" | Close games or other programs using the GPU. Klein (9 GB) and its text encoder take turns in your 12 GB; ComfyUI swaps them through your 32 GB of RAM. |
| The face drifts | Heart a clear, well-lit picture of her, and add 1–2 extra hearts from other angles. Try **Detailed** quality. |
| The outfit isn't kept | Save the outfit to her wardrobe and give it a reference picture (♡ on an outfit photo). That picture is sent as a reference. |
| The first picture is slow | Normal: ComfyUI loads the model on its first job after starting. |
| Something else | In Likeness, open the **Activity log** → **Copy log** and send it to me. ComfyUI's window also shows errors. |

## Doing it by hand (instead of the setup)

1. Install ComfyUI (Windows portable for NVIDIA, from its GitHub Releases page) and update it.
2. Put these files in ComfyUI's `models` folder:

| File | Folder | From |
|---|---|---|
| `pornmaster_flux2_klein_9b_turbo_fp8.safetensors` | `diffusion_models` | civitai.red/models/2382648, the newest **turbo fp8** version (not int8 or bf16; any file name containing "klein" works) |
| `qwen_3_8b_fp8mixed.safetensors` | `text_encoders` | huggingface.co/Comfy-Org/flux2-klein-9B → `split_files/text_encoders` |
| `flux2-vae.safetensors` | `vae` | huggingface.co/Comfy-Org/flux2-dev → `split_files/vae` |

3. Start ComfyUI with `--listen --enable-cors-header` added to the end of the line in `run_nvidia_gpu.bat` that contains `main.py`.
4. Allow Python through Windows Firewall, then follow step 3 above.

The models are under the FLUX Non-Commercial License, which covers personal use. Likenesses are only of invented characters: only pictures an image model made can be hearted, never uploaded photos.
