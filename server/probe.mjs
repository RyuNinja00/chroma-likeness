import { pathToFileURL } from "node:url";
export function settings(env = process.env) {
  const url = new URL(env.MARINARA_URL || "");
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== "/")
    throw new Error("MARINARA_URL must be an HTTP(S) origin without credentials or a path");
  const user = env.MARINARA_BASIC_USER || "", pass = env.MARINARA_BASIC_PASS || "";
  if (Boolean(user) !== Boolean(pass)) throw new Error("Set both basic authentication values or neither");
  return { origin: url.origin, user, pass, secret: env.MARINARA_ADMIN_SECRET || "" };
}
export async function probe(config, fetcher = fetch) {
  const headers = { "x-marinara-csrf": "1", accept: "application/json" };
  if (config.secret) headers["X-Admin-Secret"] = config.secret;
  if (config.user) headers.authorization = "Basic " + Buffer.from(config.user + ":" + config.pass).toString("base64");
  const routes = ["/api/chats", "/api/personal-extensions/runtime/client"];
  for (const route of routes) {
    const res = await fetcher(config.origin + route, { headers, redirect: "error", signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(route + " returned HTTP " + res.status);
    if (!res.headers.get("content-type")?.includes("json")) throw new Error(route + " did not return JSON");
    await res.json(); // deliberately never print private records
  }
  return { ok: true, checked: routes };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(JSON.stringify(await probe(settings()))); }
  catch (e) { console.error("API probe failed:", e.message); process.exitCode = 1; }
}
