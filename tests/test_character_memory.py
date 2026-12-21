"""The real phone panel with shared storage and character cards from mock Marinara."""
import asyncio
import base64
import shutil
from playwright.async_api import async_playwright, expect
from test_continuity import OUT, RESULT, open_page, state
from test_gallery import seed_gallery


async def main():
    seed_gallery()
    ext = state["char"]["extensions"]
    profile = ext["chromaLikenessProfile"]
    profile["extras"][0]["bytes"] = base64.b64encode(RESULT).decode()
    profile["learning"] = {"v1": {"traits": "Dark hair", "manual": True}}
    ext["chromaLikenessCloset"] = {"o1": {"title": "Winter", "outfit": "Red jacket", "picture": "/api/gallery/file/c1/p1.png"}}
    data = state["storage"]
    data["serverWorkerStatus"].update({"characterMemory": 1, "workerVersion": "0.13.0"})
    data["state/c1"] = {"outfits": {"ch1": "Blue coat", "other": "Hat"}, "weather": "Rain",
                        "outfitHistory": [{"person": "ch1", "outfit": "Black suit", "at": 1700000000000},
                                          {"person": "other", "outfit": "Private outfit", "at": 1700000000000}]}
    data["state/c2"] = {"outfits": {"ch1": "Scarf"}}
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
                                          args=["--no-sandbox"])
        ctx, page = await open_page(browser)
        page.set_default_timeout(6000)
        await page.set_viewport_size({"width": 375, "height": 812})
        await page.click("#chroma-likeness-launch")
        panel = page.locator("#chroma-likeness-panel")
        await panel.get_by_text("Character memory", exact=True).click()
        box = panel.locator(".character-memory")
        def button(title):
            return box.get_by_role("button", name=title, exact=True)
        async def confirm(title):
            page.once("dialog", lambda d: d.accept())
            await button(title).click()
        async def fits():
            assert await box.evaluate("e=>e.scrollWidth<=e.clientWidth && e.getBoundingClientRect().right<=innerWidth")
        text = box.locator("textarea")
        await expect(text).to_have_value("Dark hair")
        await fits()
        await text.fill("Wavy dark hair")
        await button("Save heart notes").click()
        await expect(box).to_contain_text("Appearance saved.")
        assert profile["learning"]["v1"]["history"][0]["text"] == "Dark hair"
        await box.get_by_text("Appearance history and sources").click()
        await button("Use in editor").first.click()
        await expect(text).to_have_value("Dark hair")
        await button("Save heart notes").click()
        await expect(box).to_contain_text("Appearance saved.")
        assert profile["learning"]["v1"]["traits"] == "Dark hair"
        await text.fill("New notes")
        profile["learning"]["v1"]["traits"] = "Other device"
        await button("Save heart notes").click()
        await expect(box).to_contain_text("Character or learning changed")
        assert profile["learning"]["v1"]["traits"] == "Other device"
        await confirm("Refresh memory")
        await expect(text).to_have_value("Other device")
        await button("References").click()
        await expect(box.locator(".memory-strip img")).to_have_count(2)
        await fits()
        await box.evaluate("e=>e.scrollIntoView({block:'center'})")
        await page.screenshot(path=OUT)
        await button("Browse character photos").click()
        folder = page.locator("#chroma-likeness-wardrobe")
        await expect(folder.get_by_role("searchbox")).to_be_visible()
        await folder.get_by_role("button", name="Close", exact=True).first.click()
        await expect(folder).not_to_be_visible()
        await confirm("Make main")
        await expect(box).to_contain_text("Main heart changed.")
        assert profile["anchor"]["url"].endswith("/p1.png")
        assert profile["extras"][0]["url"].endswith("/p0.png")
        await confirm("Undo heart change")
        await expect(box).to_contain_text("Previous heart restored.")
        assert profile["anchor"]["revision"] == "v1"
        await confirm("Remove")
        await expect(box).to_contain_text("Extra reference removed.")
        assert not profile["extras"] and len(profile["ratings"]) == 2
        await button("Outfits").click()
        await expect(box).not_to_contain_text("Private outfit")
        data["state/c1"]["outfits"]["ch1"] = "Yellow coat"
        await button("Wear again").click()
        await expect(box).to_contain_text("Memory changed elsewhere")
        await button("Refresh memory").click()
        await expect(box).to_contain_text("Yellow coat")
        await button("Wear again").click()
        await expect(box).to_contain_text("Outfit changed in this chat.")
        assert data["state/c1"]["outfits"] == {"ch1": "Black suit", "other": "Hat"}
        assert data["state/c1"]["outfitHistory"][0]["outfit"] == "Yellow coat"
        await box.get_by_text("Saved wardrobe", exact=False).click()
        await fits()
        await button("Wear here").click()
        await expect(box.locator(".memory-current")).to_have_text("Red jacket")
        assert data["state/c1"]["outfitKeys"]["ch1"] == "o1"
        assert data["state/c1"]["weather"] == "Rain"
        await button("Keep outfits separate").click()
        await expect(box).to_contain_text("Outfit preference saved.")
        assert not data["characterMemory/ch1"]["carryOutfit"]
        await confirm("Clear outfit history")
        await expect(box).to_contain_text("History cleared")
        assert [h["person"] for h in data["state/c1"]["outfitHistory"]] == ["other"]
        await panel.get_by_role("combobox", name="Target chat", exact=True).select_option("c2")
        await expect(box).to_contain_text("Scarf")
        await button("Outfits").click()
        await expect(button("Carry outfit across scenes")).to_be_visible()
        await expect(box).not_to_contain_text("Black suit")
        del ext["chromaLikenessProfile"]
        await button("Refresh memory").click()
        await button("Appearance").click()
        await text.fill("Copper hair")
        await button("Save pinned look").click()
        await expect(box).to_contain_text("Appearance saved.")
        assert data["characterMemory/ch1"] == {"carryOutfit": False, "appearance": "Copper hair", "history": []}
        await text.fill("")
        await button("Save pinned look").click()
        await expect(box).to_contain_text("No main heart")
        assert data["characterMemory/ch1"]["history"][0]["text"] == "Copper hair"
        del data["serverWorkerStatus"]["characterMemory"]
        await button("Refresh memory").click()
        await expect(button("Save pinned look")).to_be_disabled()
        await expect(box).to_contain_text("Update Docker")
        data["serverWorkerStatus"]["characterMemory"] = 1
        ext["chromaLikenessFriends"] = {"f1": {"name": "Ren", "appearance": "Dark curls"}}
        await panel.get_by_role("combobox", name="Target chat", exact=True).select_option("c1")
        await panel.get_by_role("combobox", name="Character", exact=True).select_option("ch1~friend~f1")
        await expect(box.locator(".memory-hero strong")).to_have_text("Ren")
        await expect(box).not_to_contain_text("Copper hair")
        await text.fill("Dark curls and brown eyes")
        await button("Save pinned look").click()
        await expect(box).to_contain_text("Appearance saved.")
        assert data["characterMemory/ch1~friend~f1"]["appearance"] == "Dark curls and brown eyes"
        assert not data["characterMemory/ch1"]["appearance"]
        await button("Outfits").click()
        await expect(button("Keep outfits separate")).to_be_visible()
        await expect(box).not_to_contain_text("Red jacket")
        errors = await page.evaluate("__errors")
        print("ERRORS:", errors)
        assert not errors
        await ctx.close()
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
