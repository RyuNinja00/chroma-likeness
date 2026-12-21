import test from "node:test";
import assert from "node:assert/strict";
import {
  explicitRequest,
  fluxFallback,
  image,
  imageRecovery,
  imageRequest,
  promptFamilyFor,
  rebuildToLimit,
  renderImage,
  spicyRecovery,
  validate,
} from "../providers.mjs";
import { spicyEditProfile, spicyEditPrompt, spicyWardrobeChange } from "../spicy-prompts.mjs";

const pro = "bytedance/seedream-5.0-pro/edit";
const five = "bytedance/seedream-5.5/edit";
const flux = "black-forest-labs/flux-2-pro/edit";
const qwen = "alibaba/qwen-image-spicy-edit/edit";
const zPro = "alibaba/z-image-spicy-pro/text-to-image";

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const dataUri = "data:image/png;base64," + png.toString("base64");
const personA = { id: "a", name: "Sam", traits: "round glasses", focus: ["eyes"], refs: [dataUri] };
const personB = { id: "b", name: "Lee", traits: "short curly hair", focus: ["hair"], refs: [dataUri] };

const spicyBase = {
  imageProvider: "spicyapi",
  models: { gen: "bytedance/seedream-5.5/text-to-image", edit: five },
  nanoKey: "writer-key",
  textModels: { nanogpt: { writer: "test" } },
  spicyKey: "spicy-key",
};

test("promptFamilyFor classifies FLUX.2, Seedream, Qwen, MiniMax, Z-Image, and booru-tag models", () => {
  assert.equal(promptFamilyFor("black-forest-labs/flux-2-pro/edit", true), "flux");
  assert.equal(promptFamilyFor("flux-2-klein-9b", false), "flux");
  assert.equal(promptFamilyFor("bytedance/seedream-5.5/edit", true), "seedream");
  assert.equal(promptFamilyFor("qwen-edit-uncensored", true), "qwen");
  assert.equal(promptFamilyFor("minimax-h3", false), "minimax");
  assert.equal(promptFamilyFor("alibaba/z-image-spicy-pro/text-to-image", false), "zimage");
  assert.equal(promptFamilyFor("wai-illustrious-sdxl", false), "tags");
  assert.equal(promptFamilyFor("pony-diffusion-v6", false), "tags");
});

test("spicy-prompts: FLUX.2 stays positive-only with tighter 1800 budget and Seedream adds wardrobe-swap lead-in", () => {
  assert.equal(spicyEditProfile(flux).budget, 1800);
  assert.equal(spicyEditProfile(flux).scene, 1200);
  assert.equal(spicyEditProfile(pro).budget, 3300);

  const fluxPrompt = spicyEditPrompt({
    model: flux,
    scene: "Sam leans on a wooden railing at sunset, wearing a linen shirt.",
    people: [{ name: "Sam", traits: "" }],
    anchor: "All people shown are adults.",
  });
  assert.ok(fluxPrompt.length <= 1800);
  assert.doesNotMatch(fluxPrompt, /\b(?:no|not|never|without|leave out)\b/i);

  const swapPrompt = spicyEditPrompt({
    model: five,
    scene: "Wear a red bikini on a sunny beach.",
    people: [{ name: "Sam", traits: "" }],
    anchor: "All people shown are adults.",
  });
  assert.equal(spicyWardrobeChange("Wear a red bikini on a sunny beach."), true);
  assert.match(swapPrompt, /replacing the clothing from Image 1/i);
});

test("spicy-prompts: tight learned limits compact keep before throwing, while limit=30 still throws", () => {
  const tight = spicyEditPrompt({
    model: qwen,
    scene: "Replace the jacket with a green raincoat on a rainy street.",
    people: [{ name: "Sam", traits: "" }],
    anchor: "Adults.",
    limit: 150,
  });
  assert.ok(tight.length <= 150);
  assert.match(tight, /Preserve identity/);
  assert.throws(
    () => spicyEditPrompt({ model: qwen, scene: "Turn toward the window.", people: [{ name: "Sam", traits: "" }], limit: 30 }),
    /too short/
  );
});

test("pair-safe explicitRequest routes 2-person explicit SpicyAPI pairs to z-image-spicy-pro instead of crashing on 1-ref Qwen", () => {
  const cfg = validate(spicyBase, {});
  const p = { prompt: "All people shown are adults. Sam and Lee nude on a bed.", ratio: "4:3" };
  const req = imageRequest(cfg, p, [personA, personB]);
  const routed = explicitRequest(cfg, p, [personA, personB], req);
  assert.ok(routed);
  assert.equal(routed.model, zPro);
  assert.deepEqual(routed.request.references, []);
  assert.match(routed.request.prompt, /round glasses/);
  assert.match(routed.request.prompt, /short curly hair/);
});

test("spicyRecovery handles Seedream refusals, FLUX.2 non-explicit fallback, and pair-safe uncensored fallback", () => {
  const seedCfg = validate(spicyBase, {});
  const p = { prompt: "All people shown are adults. Sam in lace lingerie by a window.", ratio: "3:4" };
  const seedReq = imageRequest(seedCfg, p, personA);
  const modErr = Object.assign(new Error("SpicyAPI task did not complete (failed, CONTENT_POLICY)"), {
    taskFailed: true,
    detail: "flagged by moderation",
  });

  // 1-person Seedream refusal -> Qwen Spicy Edit
  const rec1 = spicyRecovery(seedCfg, p, personA, seedReq, modErr);
  assert.equal(rec1?.model, qwen);
  assert.equal(rec1?.reason, "refusal");

  // 2-person Seedream refusal -> z-image-spicy-pro (since Qwen only takes 1 ref)
  const pairReq = imageRequest(seedCfg, p, [personA, personB]);
  const recPair = spicyRecovery(seedCfg, p, [personA, personB], pairReq, modErr);
  assert.equal(recPair?.model, zPro);
  assert.deepEqual(recPair?.request.references, []);

  // FLUX.2 non-explicit failure still preserves Seedream 5.5 fallback via fluxFallback
  const fluxCfg = validate({ ...spicyBase, models: { gen: "black-forest-labs/flux-2-pro/text-to-image", edit: flux } }, {});
  const safePlan = { prompt: "All people shown are adults. Sam holding coffee at a cafe.", ratio: "3:4" };
  const fluxReq = imageRequest(fluxCfg, safePlan, personA);
  const fluxRec = spicyRecovery(fluxCfg, safePlan, personA, fluxReq, Object.assign(new Error("SpicyAPI task failed"), { taskFailed: true }));
  assert.equal(fluxRec?.model, five);
  assert.equal(fluxFallback(fluxCfg, safePlan, personA, fluxReq, Object.assign(new Error("SpicyAPI task failed"), { taskFailed: true }))?.model, five);
});

test("Runware errors preserve detail, send negativePrompt for SDXL/Pony, and recover on prompt length", async () => {
  const runwareCfg = validate({
    imageProvider: "runware",
    runwareKey: "rw-key",
    runwareModels: { gen: "pony-diffusion-v6", edit: "bytedance:seedream-5.5" },
    nanoKey: "nk",
    textModels: { nanogpt: { writer: "w" } },
  }, {});

  const p = { prompt: "All people shown are adults. Sam in a coat. " + "Sunny street. ".repeat(40), ratio: "3:4" };
  const req = imageRequest(runwareCfg, p, { ...personA, refs: [] });
  assert.ok(req.prompt.startsWith("score_9, score_8_up, score_7_up, "));

  let sentTask;
  const err = await renderImage(req, "rw-key", async (_u, opts) => {
    sentTask = JSON.parse(opts.body)[0];
    return Response.json({ errors: [{ code: "promptTooLong", message: "Prompt exceeds maximum of 200 characters" }] });
  }, "bad hands", 0).catch((e) => e);

  assert.equal(sentTask.negativePrompt, "bad hands");
  assert.equal(err.status, 400);
  assert.match(err.detail, /maximum of 200 characters/);

  const plan = imageRecovery(runwareCfg, p, { ...personA, refs: [] }, req, err);
  assert.equal(plan?.reason, "prompt length");
  assert.equal(plan?.limit, 200);
  assert.ok(plan.request.prompt.length <= 200);
});

test("Venice transient 503 retries safely and 400 dimension errors swap to aspect_ratio", async () => {
  let calls = 0;
  const fetcher = async (_url, opts) => {
    calls++;
    const body = JSON.parse(opts.body);
    if (calls === 1) return new Response("overloaded", { status: 503 });
    if (calls === 2) {
      assert.equal(body.width, 768);
      return new Response("invalid width and height for this model", { status: 400 });
    }
    assert.equal(body.aspect_ratio, "3:4");
    assert.equal(body.width, undefined);
    return Response.json({ images: [png.toString("base64")] });
  };
  const res = await renderImage(
    { provider: "venice", model: "z-image-turbo", ratio: "3:4", width: 768, height: 1024, prompt: "One adult person. Sam.", references: [] },
    "v-key",
    fetcher,
    "",
    0
  );
  assert.equal(calls, 3);
  assert.equal(res.blob.type, "image/png");
});

test("solo Z-Image uses singular adult anchor and rebuildToLimit preserves identity roles", () => {
  const zCfg = validate({ ...spicyBase, models: { gen: zPro, edit: five } }, {});
  const soloReq = imageRequest(zCfg, { prompt: "All people shown are adults. Sam standing by a lake.", ratio: "3:4" }, { ...personA, refs: [] });
  assert.ok(soloReq.prompt.startsWith("One adult person. Sam standing by a lake."));

  const veniceCfg = validate({
    imageProvider: "venice",
    veniceKey: "vk",
    veniceModels: { gen: "lustify-v8", edit: "qwen-edit-uncensored" },
    nanoKey: "nk",
    textModels: { nanogpt: { writer: "w" } },
  }, {});
  const longPlan = { prompt: "All people shown are adults. Sam walks by the harbor. " + "Warm breeze. ".repeat(50), ratio: "3:4" };
  const editReq = imageRequest(veniceCfg, longPlan, personA);
  const rebuilt = rebuildToLimit(veniceCfg, longPlan, personA, editReq, 220);
  assert.ok(rebuilt.prompt.length <= 220);
  assert.match(rebuilt.prompt, /Closely match the first reference in these features: eyes/);
  assert.ok(rebuilt.prompt.startsWith("All people shown are adults."));
});

test("Venice imageRecovery parses suggested_prompt when already on the uncensored model", () => {
  const veniceCfg = validate({
    imageProvider: "venice",
    veniceKey: "vk",
    veniceModels: { gen: "lustify-v8", edit: "qwen-edit-uncensored" },
    nanoKey: "nk",
    textModels: { nanogpt: { writer: "w" } },
  }, {});
  const p = { prompt: "All people shown are adults. Sam posing.", ratio: "3:4" };
  const req = imageRequest(veniceCfg, p, personA);
  const err = Object.assign(new Error("Provider declined image"), {
    status: 422,
    detail: JSON.stringify({ suggested_prompt: "Sam smiling in a warm sunlit room.", recommended_model: "qwen-edit-uncensored" }),
  });
  const plan = imageRecovery(veniceCfg, p, personA, req, err);
  assert.equal(plan?.reason, "suggested prompt");
  assert.match(plan.request.prompt, /Sam smiling in a warm sunlit room/);
  assert.match(plan.request.prompt, /Closely match the first reference/);
});
