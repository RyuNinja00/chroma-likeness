# Drives the real extension in Chrome against mock-marinara.mjs, like a user on the
# phone: enter keys and models, tap Save settings, then read the Docker companion
# status that the worker writes back.
# Usage: python3 browser.py <base url> <step> [value]
#   save            Venice pictures + NanoGPT writing, keys typed into the extension
#   jobs <n>        change the Docker companion job limit and save
#   wait-applied    wait until the panel says Docker applied the saved settings
import asyncio, sys, json
from playwright.async_api import async_playwright

BASE, STEP = sys.argv[1], sys.argv[2]
VALUE = sys.argv[3] if len(sys.argv) > 3 else ""
CHROME = "/usr/bin/google-chrome"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        page = await b.new_page()
        # Never reach real providers: only the mock Marinara answers.
        async def gate(route):
            if route.request.url.startswith(BASE):
                return await route.continue_()
            return await route.abort()
        await page.route("**/*", gate)
        await page.goto(BASE + "/")
        await page.wait_for_selector("#chroma-likeness-launch", timeout=15000)
        await page.click("#chroma-likeness-launch")
        await page.wait_for_timeout(1500)
        P = "#chroma-likeness-panel"
        # Sections remember being closed; open them all, as a user would tap them.
        await page.evaluate("document.querySelectorAll('#chroma-likeness-panel details').forEach(d=>d.open=true)")
        L = lambda text: page.locator(P + " label", has_text=text)
        status = page.locator(P + " small[role=status]").first

        async def save():
            await page.locator(P + " button", has_text="Save settings").first.click()
            await page.wait_for_timeout(2500)
            return await page.locator(P + " output").first.inner_text()

        if STEP == "save":
            # A SpicyAPI key typed while SpicyAPI is selected is kept after switching back.
            await L("Picture provider").locator("select").select_option("spicyapi")
            await page.wait_for_timeout(300)
            await L("API key for the picture provider above").locator("input").fill("spicy-key-from-extension")
            await L("Picture provider").locator("select").select_option("venice")
            await page.wait_for_timeout(400)
            await L("API key for the picture provider above").locator("input").fill("venice-key-from-extension")
            await L("Writing and vision run on").locator("select").select_option("nanogpt")
            await page.wait_for_timeout(300)
            await L("NanoGPT key").locator("input").fill("nano-key-from-extension")
            # Explicit model choices, as the Unraid guide asks.
            for title, model in [("New pictures · generation model", "lustify-v8"), ("Hearted pictures · reference editing model", "seedream-v5-5-edit")]:
                await L(title).locator("select").first.select_option(model)
            writer = page.locator(P + " .model-picker", has=page.locator("label", has_text="Writing model"))
            await writer.locator("select").select_option("__custom")
            await writer.locator("select").dispatch_event("change")
            await writer.locator("input").fill("writer-model-from-extension")
            await L("Negative prompt").locator("textarea").fill("blurry, extra fingers")
            await L("Heat").locator("select").select_option("spicy")
            print("NOTE:", await save())
        elif STEP == "jobs":
            await L("Total jobs per rolling 24 hours").locator("input").fill(VALUE)
            print("NOTE:", await save())
        elif STEP == "wait-applied":
            for _ in range(40):
                text = await page.locator(P + " small[role=status]").first.text_content()
                if "Docker applied the saved settings" in text:
                    break
                await page.wait_for_timeout(3000)
                await page.reload(); await page.wait_for_selector("#chroma-likeness-launch"); await page.click("#chroma-likeness-launch"); await page.wait_for_timeout(2500)
        text = await page.locator(P + " small[role=status]").first.text_content()
        print("DOCKER STATUS:\n" + text)
        print("ERRORS:", json.dumps(await page.evaluate("window.__errors")))
        await b.close()

asyncio.run(main())
