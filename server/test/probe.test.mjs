import test from "node:test";
import assert from "node:assert/strict";
import { settings, probe } from "../probe.mjs";
test("rejects URL credentials and non-origin URLs", () => {
  for (const url of ["http://u:p@server:7860","file:///tmp/data","http://server/a","http://server?secret=x"])
    assert.throws(() => settings({ MARINARA_URL: url }));
});
test("basic credentials must be paired", () => {
  assert.throws(() => settings({ MARINARA_URL:"http://server", MARINARA_BASIC_USER:"user" }));
});
test("probe calls two same-origin read-only routes without redirects", async () => {
  const seen = [];
  const result = await probe(settings({ MARINARA_URL:"http://server:7860", MARINARA_ADMIN_SECRET:"test" }), async (url, opts) => {
    seen.push(url);
    assert.equal(opts.headers["X-Admin-Secret"], "test");
    assert.equal(opts.redirect, "error");
    assert.equal(opts.method, undefined);
    return new Response("[]", { headers:{"content-type":"application/json"} });
  });
  assert.equal(result.ok, true);
  assert.deepEqual(seen, ["http://server:7860/api/chats","http://server:7860/api/personal-extensions/runtime/client"]);
});
test("probe stops on authentication failure", async () => {
  let calls = 0;
  await assert.rejects(probe(settings({ MARINARA_URL:"http://server" }), async () => {
    calls++; return new Response("denied", {status:401});
  }), /401/);
  assert.equal(calls,1);
});
