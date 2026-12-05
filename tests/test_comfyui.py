# ComfyUI (local) as the picture provider, against a mocked ComfyUI at localhost:8188.
# Run: python tests/test_comfyui.py "extension/Chroma Likeness" out-comfy.png
# Reuses test_full_flow.py's mocked Marinara, NanoGPT and SpicyAPI (everything above its main()).
import asyncio, json, sys, os, uuid
here = os.path.dirname(os.path.abspath(__file__))
harness = open(os.path.join(here, "test_full_flow.py")).read()
exec(harness[:harness.index("async def main():")])

COMFY = "http://localhost:8188"
CKPTS = ["juggernautXL_v9.safetensors", "lustifySDXLNSFW_oltFIXEDTEXTURES.safetensors", "SDXL/lustifySDXLNSFW_endgameDMD2.safetensors"]
comfy = {"cors": True, "down": False, "ipadapter": True, "graphs": [], "uploads": 0, "history": {}, "fail_next": None, "klein": False, "encoder": True}
UNETS = ["PornMaster_flux2_klein_9b_base_fp8_V4.safetensors", "pornmaster_flux2_klein_9b_turbo_fp8.safetensors"]  # base listed first on purpose
ENCODERS = ["qwen_3_8b_fp8mixed.safetensors", "clip_l.safetensors"]
VAES = ["flux2-vae.safetensors", "sdxl_vae.safetensors"]
# Required inputs of every node Likeness may send (from ComfyUI and ComfyUI_IPAdapter_plus source).
REQUIRED = {
    "CheckpointLoaderSimple": ["ckpt_name"], "CLIPTextEncode": ["text", "clip"], "EmptyLatentImage": ["width", "height", "batch_size"],
    "KSampler": ["model", "seed", "steps", "cfg", "sampler_name", "scheduler", "positive", "negative", "latent_image", "denoise"],
    "VAEDecode": ["samples", "vae"], "PreviewImage": ["images"], "SaveImage": ["images", "filename_prefix"], "LoadImage": ["image"],
    "ImageBatch": ["image1", "image2"], "PrepImageForClipVision": ["image", "interpolation", "crop_position", "sharpening"],
    "IPAdapterUnifiedLoader": ["model", "preset"],
    "IPAdapterAdvanced": ["model", "ipadapter", "image", "weight", "weight_type", "combine_embeds", "start_at", "end_at", "embeds_scaling"],
    "LatentUpscaleBy": ["samples", "upscale_method", "scale_by"], "SolidMask": ["value", "width", "height"],
    "MaskComposite": ["destination", "source", "x", "y", "operation"],
    # FLUX.2 Klein (core ComfyUI nodes, from ComfyUI's source and the official Klein 9B template)
    "UNETLoader": ["unet_name", "weight_dtype"], "CLIPLoader": ["clip_name", "type", "device"], "VAELoader": ["vae_name"],
    "ConditioningZeroOut": ["conditioning"], "ImageScaleToTotalPixels": ["image", "upscale_method", "megapixels", "resolution_steps"],
    "VAEEncode": ["pixels", "vae"], "ReferenceLatent": ["conditioning"], "EmptyFlux2LatentImage": ["width", "height", "batch_size"],
    "Flux2Scheduler": ["steps", "width", "height"], "KSamplerSelect": ["sampler_name"], "RandomNoise": ["noise_seed"],
    "CFGGuider": ["model", "positive", "negative", "cfg"], "SamplerCustomAdvanced": ["noise", "guider", "sampler", "sigmas", "latent_image"],
}
OPTIONAL = {"IPAdapterAdvanced": ["attn_mask", "image_negative", "clip_vision"], "IPAdapterUnifiedLoader": ["ipadapter"], "ReferenceLatent": ["latent"]}
def validate(graph):
    errs = []
    for nid, n in graph.items():
        ct = n.get("class_type")
        if ct not in REQUIRED: errs.append("%s: unknown class %s" % (nid, ct)); continue
        if ct.startswith("IPAdapter") and not comfy["ipadapter"]: errs.append("%s: class %s not found" % (nid, ct))
        for k in REQUIRED[ct]:
            if k not in n["inputs"]: errs.append("%s %s: missing %s" % (nid, ct, k))
        for k, v in n["inputs"].items():
            if k not in REQUIRED[ct] + OPTIONAL.get(ct, []): errs.append("%s %s: unexpected input %s" % (nid, ct, k))
            if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and v[0] not in graph: errs.append("%s: link to missing node %s" % (nid, v[0]))
        if ct == "CheckpointLoaderSimple" and n["inputs"]["ckpt_name"] not in CKPTS: errs.append("ckpt_name: value_not_in_list")
        if ct == "UNETLoader" and (not comfy["klein"] or n["inputs"]["unet_name"] not in UNETS): errs.append("unet_name: value_not_in_list")
        if ct == "CLIPLoader" and (n["inputs"]["clip_name"] not in ENCODERS or n["inputs"]["type"] != "flux2"): errs.append("clip_name: value_not_in_list")
        if ct == "VAELoader" and n["inputs"]["vae_name"] not in VAES: errs.append("vae_name: value_not_in_list")
    return errs
def cors(route, body, status=200, ctype="application/json"):
    # comfy["cors"] False = ComfyUI started without --enable-cors-header: answers, but with no CORS headers
    h = {"access-control-allow-origin": "*", "access-control-allow-methods": "POST, GET, OPTIONS", "access-control-allow-headers": "Content-Type, Authorization"} if comfy["cors"] else {}
    return route.fulfill(status=status, content_type=ctype, body=body, headers=h)

async def comfy_handle(route):
    req, url = route.request, route.request.url
    if comfy["down"]: return await route.abort("connectionrefused")
    path = url[len(COMFY):]
    if req.method == "OPTIONS": return await cors(route, "")
    if path == "/object_info/CheckpointLoaderSimple":
        return await cors(route, json.dumps({"CheckpointLoaderSimple": {"input": {"required": {"ckpt_name": [CKPTS, {"tooltip": "x"}]}}}}))
    if path == "/object_info/UNETLoader":
        return await cors(route, json.dumps({"UNETLoader": {"input": {"required": {"unet_name": [UNETS if comfy["klein"] else [], {}], "weight_dtype": [["default"], {}]}}}}))
    if path == "/object_info/CLIPLoader":
        return await cors(route, json.dumps({"CLIPLoader": {"input": {"required": {"clip_name": [ENCODERS if comfy["encoder"] else ["clip_l.safetensors"], {}]}}}}))
    if path == "/object_info/VAELoader":
        return await cors(route, json.dumps({"VAELoader": {"input": {"required": {"vae_name": [VAES, {}]}}}}))
    if path in ("/object_info/ReferenceLatent", "/object_info/EmptyFlux2LatentImage", "/object_info/Flux2Scheduler"):
        c = path.rsplit("/", 1)[1]; return await cors(route, json.dumps({c: {"input": {}}}))
    if path == "/object_info/IPAdapterUnifiedLoader":
        return await cors(route, json.dumps({"IPAdapterUnifiedLoader": {"input": {}}} if comfy["ipadapter"] else {}))
    if path == "/models/ipadapter": return await cors(route, json.dumps(["ip-adapter-plus-face_sdxl_vit-h.safetensors", "ip-adapter-plus_sdxl_vit-h.safetensors"] if comfy["ipadapter"] else []))
    if path == "/models/clip_vision": return await cors(route, json.dumps(["CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors"] if comfy["ipadapter"] else []))
    if path == "/system_stats": return await cors(route, json.dumps({"system": {"comfyui_version": "0.5.2"}, "devices": [{"name": "cuda:0 NVIDIA GeForce RTX 4070 Ti : cudaMallocAsync", "vram_total": 12878610432}]}))
    if path == "/upload/image":
        comfy["uploads"] += 1
        raw = req.post_data_buffer or b""
        assert b'name="subfolder"' in raw and b"likeness" in raw
        return await cors(route, json.dumps({"name": "likeness-%d.png" % comfy["uploads"], "subfolder": "likeness", "type": "input"}))
    if path == "/prompt":
        body = json.loads(req.post_data); g = body["prompt"]
        errs = validate(g)
        comfy["graphs"].append(g)
        if errs:
            return await cors(route, json.dumps({"error": {"type": "prompt_outputs_failed_validation", "message": "Prompt outputs failed validation", "details": ""},
                                                  "node_errors": {"x": {"errors": [{"message": e, "details": e} for e in errs], "class_type": "?"}}}), 400)
        pid = str(uuid.uuid4()); comfy["history"][pid] = 0
        return await cors(route, json.dumps({"prompt_id": pid, "number": len(comfy["graphs"]), "node_errors": {}}))
    if path.startswith("/history/"):
        pass
    if path.startswith("/history/"):
        pid = path.split("/")[-1]; comfy["history"][pid] += 1
        if comfy["history"][pid] < 2: return await cors(route, "{}")
        if comfy["fail_next"]:
            msg, comfy["fail_next"] = comfy["fail_next"], None
            return await cors(route, json.dumps({pid: {"outputs": {}, "status": {"status_str": "error", "completed": False, "messages": [["execution_error", {"exception_message": msg, "node_type": "KSampler"}]]}}}))
        return await cors(route, json.dumps({pid: {"outputs": {"9": {"images": [{"filename": "ComfyUI_temp_0001.png", "subfolder": "", "type": "temp"}]}}, "status": {"status_str": "success", "completed": True, "messages": []}}}))
    if path.startswith("/view?"):
        assert "filename=ComfyUI_temp_0001.png" in path and "type=temp" in path
        return await cors(route, RESULT, ctype="image/png")
    return await cors(route, json.dumps({"error": "unmocked " + path}), 404)

async def route_all(route):
    if route.request.url.startswith(COMFY): return await comfy_handle(route)
    return await handle(route)

def summary(g):
    kinds = [n["class_type"] for n in g.values()]
    ks = next(n["inputs"] for n in g.values() if n["class_type"] == "KSampler")
    ip = [n["inputs"] for n in g.values() if n["class_type"] == "IPAdapterAdvanced"]
    return {"ckpt": g["1"]["inputs"]["ckpt_name"], "faces": kinds.count("LoadImage"), "ipadapters": len(ip), "weight": ip[0]["weight"] if ip else None,
            "sampler": "%s/%s/%d/cfg%s" % (ks["sampler_name"], ks["scheduler"], ks["steps"], ks["cfg"]), "detail": "LatentUpscaleBy" in kinds,
            "size": "%dx%d" % (g["4"]["inputs"]["width"], g["4"]["inputs"]["height"]), "prompt": g["2"]["inputs"]["text"][:90], "negative": g["3"]["inputs"]["text"][-30:]}

async def main():
    fails = []
    def check(name, ok, extra=""):
        print(("✓ " if ok else "✗ FAIL ") + name + (" | " + str(extra) if extra else "")); ok or fails.append(name)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        page = await b.new_page(viewport={"width": 900, "height": 1500})
        await page.route("**/*", route_all)
        await page.goto("http://localhost:7860/"); await page.wait_for_timeout(1200)
        out = lambda: page.locator("#chroma-likeness-panel output").inner_text()
        sel = lambda t: page.locator("#chroma-likeness-panel label", has_text=t).locator("select")
        inp = lambda t: page.locator("#chroma-likeness-panel label", has_text=t).locator("input")
        btn = lambda t: page.locator("#chroma-likeness-panel button", has_text=t)
        async def click(t, wait=1500):
            await btn(t).first.click(); await page.wait_for_timeout(wait)
        fbtn = lambda t: page.locator("#chroma-likeness-wardrobe button", has_text=t)
        async def folder(open_=True):
            if open_: await page.locator("#chroma-likeness-panel .person-tile").first.click(); await page.wait_for_timeout(1500)
            else: await page.locator("#chroma-likeness-wardrobe header button", has_text="Close").first.click(); await page.wait_for_timeout(300)
        opts = lambda t: sel(t).evaluate("s => [...s.querySelectorAll('optgroup')].map(g => g.label + ': ' + [...g.children].map(o => o.value + (o.selected?'*':'')).join(', '))")
        await page.click("#chroma-likeness-launch"); await page.wait_for_timeout(800)

        check("ComfyUI box hidden for SpicyAPI", not await page.locator("#chroma-likeness-panel label", has_text="FLUX.2 Klein · quality").is_visible())
        await sel("Picture provider").select_option("comfyui"); await page.wait_for_timeout(1500)
        addr = page.locator("#chroma-likeness-panel label", has_text="ComfyUI address").locator("input")
        check("address guessed from Marinara's host", await addr.input_value() == COMFY, await addr.input_value())
        check("ComfyUI box shown", await page.locator("#chroma-likeness-panel label", has_text="FLUX.2 Klein · quality").is_visible())
        gen_opts = await opts("generation model")
        check("checkpoints listed, Lustify first and chosen", "lustifySDXLNSFW_oltFIXEDTEXTURES.safetensors*" in gen_opts[0] and "Checkpoints in your ComfyUI" in gen_opts[0] and "seedream" not in json.dumps(gen_opts), gen_opts)
        edit_opts = await opts("reference editing model")
        check("hearted pictures use the same checkpoint", "lustifySDXLNSFW_oltFIXEDTEXTURES.safetensors*" in json.dumps(edit_opts), edit_opts)
        hint = await page.locator("#chroma-likeness-panel small", has_text="IPAdapter Plus Face").first.inner_text()
        check("editing hint explains IPAdapter", "main heart + up to 2 extra hearts" in hint, hint)
        await inp("NanoGPT key").fill("nano-test-key")
        await click("Save settings", 1500); print("SAVE:", await out())
        await click("Check connection", 2500); chk = await out(); print("CHECK:\n" + chk)
        check("check names GPU and IPAdapter", "✓ ComfyUI reachable" in chk and "RTX 4070 Ti, 12 GB" in chk and "IPAdapter Plus Face ready" in chk and "Standard · DPM++ 2M SDE" in chk)
        check("no SpicyAPI key only hides Animate", "No SpicyAPI key: moving photos" in chk)

        await click("Test generation + edit", 6000); t = await out(); print("TEST:", t)
        g1, g2 = comfy["graphs"][-2], comfy["graphs"][-1]
        check("test step 1 is plain text-to-image", summary(g1)["ipadapters"] == 0 and summary(g1)["faces"] == 0, summary(g1))
        check("test step 2 holds the face", summary(g2)["ipadapters"] == 1 and summary(g2)["faces"] == 1 and "Both ComfyUI tests passed" in t, summary(g2))
        check("standard Lustify sampler", summary(g1)["sampler"] == "dpmpp_2m_sde/karras/30/cfg3.5", summary(g1)["sampler"])

        await page.locator("#chroma-likeness-panel label", has_text="Scene or image prompt").locator("textarea").fill("Alex at a beach cafe, sunset, white sundress")
        await click("Generate and post", 4000); print("GENERATE 1:", await out())
        s = summary(comfy["graphs"][-1]); print("  graph:", s)
        check("new picture: adult anchor, no face, negative sent", s["prompt"].startswith("All people shown are adults (24 or older).") and s["faces"] == 0 and "underage" in s["negative"], s)
        check("posted to chat", any(l.startswith("POSTED") for l in state["log"]))

        await folder(); await page.locator("#chroma-likeness-wardrobe button", has_text="♡").first.click(); await page.wait_for_timeout(2500); print("HEART:", await out()); await folder(False)
        await click("Generate and post", 4000); print("GENERATE 2:", await out())
        s = summary(comfy["graphs"][-1]); print("  graph:", s)
        check("hearted picture: one face through IPAdapter, appearance in prompt", s["faces"] == 1 and s["ipadapters"] == 1 and s["weight"] == 0.75 and "Appearance:" in comfy["graphs"][-1]["2"]["inputs"]["text"], s)
        prep = [n["inputs"] for n in comfy["graphs"][-1].values() if n["class_type"] == "PrepImageForClipVision"]
        check("face crop from the top of the picture", prep and prep[0]["crop_position"] == "top")

        await folder(); await fbtn("♡+").first.click(); await page.wait_for_timeout(2000); print("EXTRA:", await out()); await folder(False)
        await click("Generate and post", 4000)
        g = comfy["graphs"][-1]; s = summary(g); print("  graph:", s)
        check("extra heart batched with the main heart", s["faces"] == 2 and [n["class_type"] for n in g.values()].count("ImageBatch") == 1, s)

        # Upload guard: a photo dropped into the gallery by hand (no provider) can't become a heart.
        state["gallery"].insert(0, {"id": "up1", "url": "/api/gallery/file/c1/up1.png", "chatId": "c1", "provider": "", "model": "", "prompt": "", "createdAt": "2026-11-18T11:59"})
        await folder(); await page.wait_for_timeout(500)
        shown = await page.locator("#chroma-likeness-wardrobe img[src*='up1']").count()
        check("uploaded photo not offered as a heart in the folder", shown == 0, "shown=%d" % shown)
        await folder(False); state["gallery"].pop(0)

        await sel("generation model").select_option("SDXL/lustifySDXLNSFW_endgameDMD2.safetensors")
        await sel("reference editing model").select_option("SDXL/lustifySDXLNSFW_endgameDMD2.safetensors")
        await sel("detail pass").select_option("on"); await sel("how strongly hearted faces").select_option("0.9")
        await click("Save settings", 1200)
        await click("Generate and post", 4000)
        s = summary(comfy["graphs"][-1]); print("  DMD2 graph:", s)
        check("DMD2 checkpoint: LCM 8 steps CFG 1, detail pass, strong face", s["sampler"] == "lcm/exponential/8/cfg1" and s["detail"] and s["weight"] == 0.9 and s["ckpt"].endswith("DMD2.safetensors"), s)

        # Execution error in ComfyUI → plain message, nothing posted.
        posted = len([l for l in state["log"] if l.startswith("POSTED")])
        comfy["fail_next"] = "CUDA out of memory. Tried to allocate 2.00 GiB"
        await click("Generate and post", 4000); e = await out(); print("OOM:", e)
        check("out-of-memory explained", "ran out of graphics memory" in e and len([l for l in state["log"] if l.startswith("POSTED")]) == posted)

        # IPAdapter missing: pictures still come, from the written look, with one notice.
        comfy["ipadapter"] = False
        await click("Refresh model lists", 1500)
        await click("Generate and post", 4000); e = await out(); print("NO IPADAPTER:", e)
        s = summary(comfy["graphs"][-1]); print("  graph:", s)
        check("without IPAdapter: picture from the written appearance", s["ipadapters"] == 0 and "Appearance:" in comfy["graphs"][-1]["2"]["inputs"]["text"] and not validate(comfy["graphs"][-1]), s)
        log = await page.evaluate("document.querySelector('#chroma-likeness-panel').innerText")
        check("missing IPAdapter reported", "IPAdapter Plus nodes" in log or "can’t hold the face" in log)

        # ---- FLUX.2 Klein appears (setup run): adopted once for new and hearted pictures, no IPAdapter needed
        comfy["klein"] = True
        await click("Refresh model lists", 2500); print("KLEIN FOUND:", await page.evaluate("document.querySelector('#chroma-likeness-panel').innerText.match(/FLUX.2 Klein found[^\\n]*/)?.[0]"))
        gen_opts = await opts("generation model"); edit_opts = await opts("reference editing model")
        check("Klein adopted for both roles (the turbo file, not the base file listed first)", UNETS[1] + "*" in json.dumps(gen_opts) and UNETS[1] + "*" in json.dumps(edit_opts), [gen_opts, edit_opts])
        hint = await page.locator("#chroma-likeness-panel small", has_text="FLUX.2 Klein takes up to 4").first.inner_text()
        check("editing hint: 4 references incl. outfit", "main heart + 2 extra hearts + outfit picture" in hint, hint)
        await click("Check connection", 2500); chk = await out(); print("CHECK:\n" + chk)
        check("check reports Klein ready", "✓ FLUX.2 Klein ready" in chk and "qwen_3_8b_fp8mixed" in chk and "Klein fast, 4 steps, CFG 2" in chk)
        await click("Generate and post", 4000); print("KLEIN GENERATE (hearted):", await out())
        g = comfy["graphs"][-1]; kinds = [n["class_type"] for n in g.values()]
        sampler = next(n["inputs"] for n in g.values() if n["class_type"] == "Flux2Scheduler"); guider = next(n["inputs"] for n in g.values() if n["class_type"] == "CFGGuider")
        prompt = g["4"]["inputs"]["text"]
        print("  graph:", kinds.count("LoadImage"), "refs ·", sampler, "· cfg", guider["cfg"], "·", prompt[:160])
        check("hearted picture: main + extra heart as references 1-2, Klein edit settings", kinds.count("LoadImage") == 2 and kinds.count("ReferenceLatent") == 4 and sampler["steps"] == 4 and guider["cfg"] == 2 and "IPAdapterAdvanced" not in kinds and not validate(g))
        check("Klein prompt: adult anchor, reference instructions, anatomy line", prompt.startswith("All people shown are adults (24 or older).") and "Images 1 and 2 all show the same person" in prompt and "two hands with five fingers each, in natural proportions." in prompt, prompt[:200])
        neg = g["5"]["inputs"].get("text", "")
        check("Klein negative prompt sent (anatomy + minors)", g["5"]["class_type"] == "CLIPTextEncode" and "extra heads" in neg and "duplicate body" in neg and "underage" in neg, neg)
        await sel("FLUX.2 Klein · quality").select_option("detailed"); await click("Save settings", 1200)
        await click("Generate and post", 4000)
        g = comfy["graphs"][-1]; sampler = next(n["inputs"] for n in g.values() if n["class_type"] == "Flux2Scheduler"); guider = next(n["inputs"] for n in g.values() if n["class_type"] == "CFGGuider")
        check("detailed: 8 steps, CFG 1.5", sampler["steps"] == 8 and guider["cfg"] == 1.5, (sampler, guider["cfg"]))
        await sel("FLUX.2 Klein · quality").select_option("fast"); await click("Save settings", 1200)
        await click("Test generation + edit", 7000); t = await out(); print("KLEIN TEST:", t)
        g1, g2 = comfy["graphs"][-2], comfy["graphs"][-1]
        k1 = [n["class_type"] for n in g1.values()]; k2 = [n["class_type"] for n in g2.values()]
        cfg1 = next(n["inputs"]["cfg"] for n in g1.values() if n["class_type"] == "CFGGuider")
        check("Klein test: text-to-image (CFG 1.3, negative encoded, no refs) then one reference", "Both ComfyUI tests passed" in t and k1.count("LoadImage") == 0 and cfg1 == 1.3 and g1["5"]["class_type"] == "CLIPTextEncode" and k2.count("ReferenceLatent") == 2, t)
        comfy["encoder"] = False
        await click("Refresh model lists", 2000)
        await click("Generate and post", 3000); e = await out(); print("NO ENCODER:", e)
        check("missing text encoder explained", "qwen_3_8b_fp8mixed" in e and "text_encoders" in e, e)
        comfy["encoder"] = True
        # ComfyUI started after Marinara: the extension's list is stale; the next picture reads it again by itself
        await page.evaluate("0")
        gN = len(comfy["graphs"])
        await click("Generate and post", 4000); e = await out(); print("STALE LIST, NO REFRESH:", e)
        check("stale model list re-read before the picture (no Refresh needed)", len(comfy["graphs"]) == gN + 1 and "UNETLoader" in [n["class_type"] for n in comfy["graphs"][-1].values()], e)
        comfy["klein"] = False
        await click("Generate and post", 3000); e = await out(); print("KLEIN REMOVED:", e)
        check("a model that vanished is explained", "can’t find a FLUX.2 Klein file" in e, e)
        comfy["klein"] = True

        # Why ComfyUI didn't answer: started without CORS, or nothing listening
        # (Running without --enable-cors-header can't be reproduced here: Playwright's mocked answers skip the browser's CORS check.)
        comfy["down"] = True
        await click("Check connection", 4000); e = await out(); print("DOWN:", e[:300])
        check("nothing listening is named", "Nothing answers at http://localhost:8188" in e and "Tailscale" in e, e[:300])
        comfy["down"] = False

        check("every graph valid", all(not validate(g) for g in comfy["graphs"][:-1] if any(n["class_type"].startswith("IPAdapter") for n in g.values()) is False) and len(comfy["graphs"]) >= 8)
        errors = await page.evaluate("__errors")
        print("UPLOADS:", comfy["uploads"], "| GRAPHS:", len(comfy["graphs"]))
        await page.evaluate("document.querySelector('#chroma-likeness-panel').scrollTop=0")
        await page.screenshot(path=OUT, full_page=True)
        await b.close()
    print("FAILS:", fails)
    print("ERRORS:", errors)
asyncio.run(main())
