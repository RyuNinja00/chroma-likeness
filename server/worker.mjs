import { chromium } from "playwright";
import { settings, probe } from "./probe.mjs";
import { setTimeout as delay } from "node:timers/promises";
const config = settings();
const profile = process.env.PROFILE_DIR || "/data/profile";
let context, stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  if (context) await context.close().catch(() => {});
}
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());
try {
  // Read-only preflight; does not approve, enable or install any extension.
  await probe(config);
  context = await chromium.launchPersistentContext(profile, {
    headless: true,
    // Playwright's default Chromium mode is not OS-sandboxed; run only trusted,
    // approved extensions and a private trusted Marinara instance in this non-root container.
    ...(config.user ? { httpCredentials: { username: config.user, password: config.pass, origin: config.origin } } : {}),
    args: ["--disable-background-timer-throttling", "--disable-renderer-backgrounding"]
  });
  if (stopping) { await context.close(); process.exit(0); }
  await context.addInitScript(({ origin, secret }) => {
    if (location.origin !== origin || window.top !== window) return;
    sessionStorage.setItem("chroma_server_worker", "1");
    if (secret) localStorage.setItem("marinara_admin_secret", secret);
  }, { origin: config.origin, secret: config.secret });
  const page = context.pages()[0] || await context.newPage();
  for (const extra of context.pages().filter(p => p !== page)) await extra.close();
  // The worker must never navigate to another website or retain additional tabs.
  context.on("page", p => { if (p !== page) void p.close(); });
  await page.route("**/*", route => {
    const req = route.request();
    if (req.isNavigationRequest() && req.frame() === page.mainFrame() && new URL(req.url()).origin !== config.origin)
      return route.abort();
    return route.continue();
  });
  await page.goto(config.origin, { waitUntil: "domcontentloaded", timeout: 60000 });
  console.log("Chroma worker started; awaiting approved server-aware client extension.");
  let last = "", absentSince = Date.now();
  while (!stopping) {
    if (page.isClosed()) throw new Error("Worker page closed");
    const state = await page.evaluate(() => ({
      role: document.documentElement.dataset.chromaServerRole || "",
      tick: Number(document.documentElement.dataset.chromaServerTick || 0),
      mode: document.documentElement.dataset.chromaServerMode || ""
    })).catch(() => ({ role: "", tick: 0, mode: "" }));
    const healthy = state.role === "worker" && Date.now() - state.tick < 120000;
    const status = healthy ? state.mode || "ready" : "waiting for approved extension / storage";
    if (status !== last) { console.log("Chroma worker:", status); last = status; }
    if (healthy) absentSince = Date.now();
    // Do not continually reload during a long paid request. A dead browser
    // will exit; a paused or unapproved extension stays idle for manual repair.
    if (!healthy && Date.now() - absentSince > 300000) {
      console.warn("No recent extension heartbeat. Check approval, storage and Marinara URL.");
      absentSince = Date.now();
    }
    await delay(10000);
  }
} catch (e) {
  // Never log arbitrary page or HTTP error payloads, which may contain credentials.
  console.error("Chroma worker stopped; check connection, credentials, profile and extension approval.", e.name);
  process.exitCode = 1;
} finally {
  if (context) await context.close().catch(() => {});
}
