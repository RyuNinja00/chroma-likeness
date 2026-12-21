"""Character folders on a phone, using the mocked Marinara from test_continuity."""
import asyncio
import base64
import shutil

from playwright.async_api import async_playwright, expect
from test_continuity import OUT, PORTRAIT, open_page, state


def seed_gallery():
    gallery = state["galleries"]["c1"]
    for i in range(82):
        gallery.append({"id": f"p{i}", "url": f"/api/gallery/file/c1/p{i}.png", "chatId": "c1",
                        "model": "Original", "prompt": f"Portrait number {i}"})
    gallery.append({"id": "clip", "url": "/api/gallery/file/c1/clip.mp4"})
    gallery.append({"id": "skip", "url": "/api/gallery/file/c1/skip.png",
                    "generation": {"references": {"characterIds": ["another"]}}})
    image = {"mime": "image/png", "bytes": base64.b64encode(PORTRAIT).decode()}
    state["char"]["extensions"]["chromaLikenessProfile"] = {
        "version": 1, "anchor": dict(image, url=gallery[0]["url"], revision="v1"),
        "extras": [dict(image, url=gallery[1]["url"])],
        "ratings": {gallery[2]["url"]: {"direction": "up", "keys": []},
                    gallery[3]["url"]: {"direction": "down", "keys": []}},
    }
    state["storage"].update({
        "serverRuntime": {"enabled": True, "protocol": "native-v1", "scope": "all", "revision": "r1"},
        "serverWorkerStatus": {"runtime": "node", "workerVersion": "0.10.0"},
        "serverPortrait/c1": {"person": "ch1", "galleryId": "p81", "path": gallery[81]["url"], "anchorRevision": "v1"},
        "photos/ch1": [{"id": "p0", "chat": "c1", "path": gallery[0]["url"]},
                       {"id": "lake", "chat": "c2", "learnId": "job-1", "anchorRevision": "v1",
                        "path": "/api/gallery/file/c2/lake.png", "caption": "Lake house"}],
        "picinfo/p81": {"title": "Sunrise", "tags": ["golden hour"], "notes": "Window light",
                        "caption": "Balcony", "fields": {"model": "Klein"},
                        "extra": [{"key": "City", "value": "Naples"}]},
    })


async def main():
    seed_gallery()
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
                                          args=["--no-sandbox"])
        ctx, page = await open_page(browser)
        await page.set_viewport_size({"width": 375, "height": 812})
        await page.click("#chroma-likeness-launch")
        tile = page.locator(".person-tile").first
        await tile.click()
        folder = page.locator("#chroma-likeness-wardrobe")
        await folder.get_by_text("Find photos", exact=True).click()
        query = folder.get_by_role("searchbox")
        await expect(query).to_be_focused()
        scope = folder.get_by_label("Chat", exact=True)
        kind = folder.get_by_label("Photo filter")
        cards = folder.locator(".photo-tools + .pictures article")
        count = folder.locator(".photo-tools [role=status]")
        more = folder.get_by_role("button", name="Show more")
        await expect(count).to_have_text("Showing 24 of 84 photos")
        for size in [48, 72, 84]:
            await more.click()
            await expect(cards).to_have_count(size)
        await expect(more).to_be_hidden()
        assert await folder.evaluate("d => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth")
        await scope.select_option("here")
        await expect(count).to_have_text("Showing 24 of 83 photos")
        await query.fill("SUNRISE #golden Naples window balcony klein 81")
        await expect(cards).to_have_count(1)
        await expect(cards.locator("img")).to_have_attribute("src", "/api/gallery/file/c1/p81.png")
        await expect(cards.get_by_text("Use fresh look")).to_be_visible()
        await query.fill("sunrise original")
        await expect(count).to_have_text("No matching photos.")
        await folder.get_by_text("Clear filters").click()
        for value, total in [("heart", 2), ("up", 1), ("down", 1), ("video", 1)]:
            await kind.select_option(value)
            await expect(cards).to_have_count(total)
        await kind.select_option("unrated")
        await expect(count).to_have_text("Showing 24 of 80 photos")
        await scope.select_option("other")
        await query.fill("lake")
        await expect(cards).to_have_count(1)
        await cards.get_by_title("Add to favourites").click()
        await expect(cards.get_by_title("In favourites", exact=False)).to_be_visible()
        await kind.select_option("favourite")
        await cards.get_by_text("ⓘ").click()
        await folder.locator('[data-info="title"]').fill("Lake at dusk")
        await folder.get_by_role("button", name="Save", exact=True).click()
        await expect(folder.locator("output")).to_contain_text("Saved.")
        await folder.get_by_text("← Alex").click()
        await expect(query).to_have_value("lake")
        await expect(scope).to_have_value("other")
        await expect(kind).to_have_value("favourite")
        await expect(cards).to_contain_text("Lake at dusk")
        await query.fill("dusk")
        await expect(cards).to_have_count(1)
        await folder.get_by_text("Find photos", exact=True).click()
        await page.screenshot(path=OUT)
        await folder.get_by_role("button", name="Remove", exact=True).click()
        await expect(count).to_have_text("No matching photos.")
        await folder.get_by_text("Close", exact=True).click()
        await tile.click()
        await expect(query).to_have_value("")
        await expect(count).to_have_text("Showing 24 of 84 photos")
        # A picture info edit must not overwrite the worker's shared photo list.
        assert state["storage"]["picinfo/lake"]["title"] == "Lake at dusk"
        assert not any("photos/ch1" in line for line in state["log"] if line.startswith("STORAGE "))
        errors = await page.evaluate("__errors")
        print("ERRORS:", errors)
        assert not errors
        await ctx.close()
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
