# Background runner: one always-on browser keeps picturing while the phone is locked, and the phone
# leaves the automatic pictures to it while its heartbeat is fresh. Uses the test_continuity.py harness.
# Run: python3 tests/test_runner.py "extension/Chroma Likeness" /tmp/runner.png
import os, sys, time
here = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(here, "test_continuity.py"), encoding="utf8").read().rsplit("asyncio.run(main())", 1)[0])

FAILS = []
def check(name, ok, extra=""):
    print(("✓ " if ok else "✗ FAIL ") + name + (" | " + str(extra) if extra else ""))
    if not ok: FAILS.append(name)

HIDDEN = "Object.defineProperty(document, 'visibilityState', {get: () => 'hidden', configurable: true}); Object.defineProperty(document, 'hidden', {get: () => true, configurable: true});"
RUNNER = "try { localStorage.setItem('chroma-likeness-runner', '1'); } catch (e) {}"

async def page_with(b, *scripts):
    ctx = await b.new_context(viewport={"width": 900, "height": 1500})
    for s in scripts: await ctx.add_init_script(s)
    page = await ctx.new_page(); await page.route("**/*", handle)
    await page.goto("http://localhost:7860/"); await page.wait_for_timeout(1500)
    return ctx, page

def photos(chat="c1"): return [m for m in state["msgs"][chat] if m["id"].startswith("p")]

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        # Keys and models saved once, a heart made (as in test_continuity.py steps 1–2)
        ctx, page = await open_page(b)
        L = lambda sel, t: page.locator("#chroma-likeness-panel " + sel, has_text=t)
        await page.click("#chroma-likeness-launch"); await page.wait_for_timeout(800)
        await page.locator("#chroma-likeness-panel label", has_text="Picture provider").locator("select").select_option("spicyapi"); await page.wait_for_timeout(300)
        await L("label", "API key for the picture provider").locator("input").fill("spicy-test-key")
        await L("label", "NanoGPT").locator("input").first.fill("nano-test-key")
        await L("button", "Save settings").first.click(); await page.wait_for_timeout(3000)
        await page.locator("#chroma-likeness-panel label", has_text="Scene or image prompt").locator("textarea").fill("Alex at a beach cafe, sunset")
        await L("button", "Generate and post").first.click(); await page.wait_for_timeout(3000)
        await page.locator("#chroma-likeness-panel .person-tile").first.click(); await page.wait_for_timeout(1500)
        await page.locator("#chroma-likeness-wardrobe button", has_text="♡").first.click(); await page.wait_for_timeout(2500)
        info = await L("small", "background runner").first.inner_text() if await L("small", "background runner").count() else await L("small", "No background runner").first.inner_text()
        check("no runner yet: the phone says so", "No background runner" in info, info)
        await ctx.close()

        # 1. The runner: a browser marked as runner, page hidden the whole time (as if nobody looks at it)
        state["storage"]["runnerFocus"] = {"chat": "c1", "at": int(time.time() * 1000)}
        rctx, runner = await page_with(b, RUNNER, HIDDEN)
        await runner.wait_for_timeout(2500)
        beat = state["storage"].get("runner") or {}
        check("runner writes a heartbeat to Marinara’s storage", beat.get("at", 0) > (time.time() - 60) * 1000, beat)
        before = len(photos())
        state["planner"] = "selfie"
        state["msgs"]["c1"] += [{"id": "u71", "role": "user", "content": "Send me a pic of you right now?", "createdAt": now()},
                                {"id": "a71", "role": "assistant", "characterId": "ch1", "content": "Sure, one sec...", "createdAt": now()}]
        for _ in range(40):
            await runner.wait_for_timeout(500)
            if len(photos()) > before: break
        check("hidden runner page still pictures a new reply", len(photos()) == before + 1, len(photos()) - before)
        rlog = await runner.evaluate("document.querySelector('.activity-log')?.textContent || ''")

        # 2. The phone, open at the same time: leaves the automatic pictures to the runner
        pctx, phone = await page_with(b)
        await phone.click("#chroma-likeness-launch"); await phone.wait_for_timeout(1200)
        await phone.evaluate("document.querySelectorAll('#chroma-likeness-panel details').forEach(d => d.open = true)")
        pinfo = await phone.locator("#chroma-likeness-panel small", has_text="background runner").first.inner_text()
        check("phone shows the runner is on", "background runner is on" in pinfo, pinfo)
        mode = await phone.locator("#chroma-likeness-panel label", has_text="This browser").locator("select").input_value()
        check("phone’s own role stays Normal", mode == "normal", mode)
        before = len(photos())
        state["msgs"]["c1"] += [{"id": "u72", "role": "user", "content": "Another pic please?", "createdAt": now()},
                                {"id": "a72", "role": "assistant", "characterId": "ch1", "content": "Here, just for you.", "createdAt": now()}]
        for _ in range(40):
            await phone.wait_for_timeout(500)
            if len(photos()) > before: break
        await phone.wait_for_timeout(6000)
        check("one picture for the reply, not two (phone and runner)", len(photos()) == before + 1, len(photos()) - before)
        status = (await phone.locator("#chroma-likeness-panel small", has_text="Status:").first.inner_text()).replace("\n", " || ")
        check("phone status names the runner", "background runner" in status, status[:200])

        # 3. Opening another chat on the phone tells the runner which chat to watch
        await phone.evaluate("document.querySelector('[data-chat-composer]').dataset.chatId='c2'"); await phone.wait_for_timeout(3000)
        check("phone sends the open chat to the runner", (state["storage"].get("runnerFocus") or {}).get("chat") == "c2", state["storage"].get("runnerFocus"))

        # 4. The runner stops (container off): its heartbeat goes stale and the phone takes over
        await rctx.close()
        state["storage"]["runner"] = {"at": int((time.time() - 600) * 1000), "version": "x"}
        await phone.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); await phone.wait_for_timeout(2500)
        pinfo = await phone.locator("#chroma-likeness-panel small", has_text="background runner").first.inner_text()
        check("phone notices the runner stopped", "last seen" in pinfo, pinfo)
        plog = await phone.evaluate("document.querySelector('.activity-log')?.textContent || ''")
        check("handover is in the Activity log", "stopped answering" in plog)
        await phone.evaluate("document.querySelector('[data-chat-composer]').dataset.chatId='c1'")
        before = len(photos())
        state["msgs"]["c1"] += [{"id": "u73", "role": "user", "content": "One more pic?", "createdAt": now()},
                                {"id": "a73", "role": "assistant", "characterId": "ch1", "content": "Okay okay.", "createdAt": now()}]
        for _ in range(40):
            await phone.wait_for_timeout(500)
            if len(photos()) > before: break
        check("phone pictures again once the runner is gone", len(photos()) == before + 1, len(photos()) - before)

        # 5. Switching this browser to runner and back
        sel = phone.locator("#chroma-likeness-panel label", has_text="This browser").locator("select")
        await sel.select_option("runner"); await phone.wait_for_timeout(1500)
        flag = await phone.evaluate("localStorage.getItem('chroma-likeness-runner')")
        check("choosing runner marks this browser and beats at once", flag == "1" and state["storage"]["runner"]["at"] > (time.time() - 60) * 1000)
        await sel.select_option("normal"); await phone.wait_for_timeout(1500)
        check("choosing Normal clears the runner", await phone.evaluate("localStorage.getItem('chroma-likeness-runner')") is None and not state["storage"].get("runner"), state["storage"].get("runner"))
        errors = await phone.evaluate("__errors")
        print("ERRORS:", errors)
        if errors: FAILS.append("page errors")
        await b.close()
    print("FAILS:", FAILS)
    sys.exit(1 if FAILS else 0)
asyncio.run(main())
