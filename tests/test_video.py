"""Marinara rejects videos on /gallery/:chat/upload. Exercise its card upload and real decoding."""
import asyncio
import json
import shutil
from pathlib import Path

from playwright.async_api import async_playwright, expect
from test_continuity import OUT, j, open_page, state

fixtures = Path(__file__).parent / "fixtures"
base = "/api/characters/ch1/gallery/videos/"
mp4 = (fixtures / "clip.mp4").read_bytes()
webm = (fixtures / "clip.webm").read_bytes()


async def main():
    state["storage"]["config"] = {
        "version": 2, "veniceDefault": True, "imageProvider": "spicyapi",
        "spicyKey": "spicy-test-key", "nanoKey": "nano-test-key",
        "models": {"video": "alibaba/wan-2.2-spicy/image-to-video"},
    }
    state["galleries"]["c1"].append({"id": "p", "chatId": "c1", "url": "/api/gallery/file/c1/p.png"})
    state["msgs"]["c2"].append({"id": "r", "role": "assistant", "content": "A wave.",
                               "extra": json.dumps({"existing": True})})
    uploaded = []
    mode = "ok"

    async def media(route):
        req = route.request
        if req.url.endswith("/upload"):
            if mode == "unsupported":
                return await j(route, {"error": "Unknown route"}, 404)
            ext = "webm" if webm in req.post_data_buffer else "mp4"
            assert (webm if ext == "webm" else mp4) in req.post_data_buffer
            assert b'filename="likeness.' + ext.encode() + b'"' in req.post_data_buffer
            uploaded.append(ext)
            key = f"v{len(uploaded)}"
            url = base + "file/" + key + "." + ext
            if mode == "wrong-card":
                url = url.replace("/ch1/", "/ch9/")
            return await j(route, {"id": "uploaded:" + key, "url": url, "durationSeconds": None})
        ext = req.url.split(".")[-1]
        payload = webm if ext == "webm" else mp4
        await route.fulfill(content_type="video/" + ext, body=b"invalid" if mode == "broken" else payload)

    async def task(route):
        await j(route, {"data": {"state": "succeeded", "output": {"assets": [
            {"url": "https://cdn.spicyapi.test/poster.png", "mime": "image/png"},
            {"url": "https://cdn.spicyapi.test/clip.mp4", "mime": "video/mp4"}
        ]}}})

    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
                                          args=["--no-sandbox"])
        ctx, page = await open_page(browser)
        page.set_default_timeout(7000)
        page.on("dialog", lambda d: d.accept())
        await page.route("**" + base + "**", media)
        await page.route("**/jobs/recordInfo?**", task)
        await page.route("**/clip.mp4", lambda r: r.fulfill(content_type="video/mp4", body=mp4,
                         headers={"access-control-allow-origin": "*"}))
        await page.click("#chroma-likeness-launch")
        await page.locator(".person-tile").first.click()
        folder = page.locator("#chroma-likeness-wardrobe")
        await folder.get_by_title("Turn this photo", exact=False).first.click()
        await expect(folder.locator("output")).to_contain_text("posted to the chat")
        att = json.loads(state["msgs"]["c1"][-1]["extra"])["attachments"][0]
        assert att["type"] == "video" and att["videoId"] == "uploaded:v1" and "galleryId" not in att
        assert att["url"] == base + "file/v1.mp4" and att["filename"] == "v1.mp4"
        assert att["durationSeconds"] == 1 and len(state["galleries"]["c1"]) == 1
        await expect(folder.locator("video")).to_have_count(1)
        await page.wait_for_function("document.querySelector('#chroma-likeness-wardrobe video')?.videoWidth === 64")
        await folder.get_by_role("button", name="Close", exact=True).first.click()
        await page.get_by_role("combobox", name="Target chat", exact=True).select_option("c2")
        await page.locator(".person-tile").first.click()

        async def send():
            async with page.expect_file_chooser() as pending:
                await folder.get_by_text("Send saved clip", exact=True).click()
            await (await pending.value).set_files(fixtures / "clip.webm")

        await send()
        await expect(folder.locator("output")).to_contain_text("posted to the chat")
        extra = json.loads(state["msgs"]["c2"][0]["extra"])
        assert extra["existing"] and extra["attachments"][0]["url"] == base + "file/v2.webm"
        assert len(state["msgs"]["c2"]) == 1
        for count, mode in enumerate(("broken", "wrong-card", "unsupported"), 1):
            await send()
            await expect(folder.get_by_text("Download clip", exact=True)).to_have_count(count)
            assert json.loads(state["msgs"]["c2"][0]["extra"]) == extra
            assert len(state["msgs"]["c2"]) == 1
        assert uploaded == ["mp4", "webm", "webm", "webm"] and len(state["inputs"]) == 1
        await page.screenshot(path=OUT)
        errors = await page.evaluate("window.__errors")
        assert not errors, errors
        await ctx.close()
        # Reopen the persisted message links with a fresh browser profile.
        # Blob URLs from the generating page cannot work here.
        ctx, page = await open_page(browser)
        await page.route("**" + base + "**", media)
        for attachment in (att, extra["attachments"][0]):
            assert await page.evaluate("""async src => {
                const video = document.createElement("video");
                document.body.append(video);
                video.muted = true;
                video.src = src;
                const played = new Promise((resolve, reject) => {
                    video.onended = () => resolve(video.videoWidth === 64);
                    video.onerror = () => reject(Error("Cannot load persisted clip"));
                    setTimeout(() => reject(Error("Playback stalled")), 5000);
                });
                await video.play();
                return played;
            }""", attachment["url"])
        await ctx.close()
        await browser.close()
        print("ERRORS:", errors)


if __name__ == "__main__":
    asyncio.run(main())
