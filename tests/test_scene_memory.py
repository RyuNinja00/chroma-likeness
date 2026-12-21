"""Edit the target chat's scene memory on a phone while Docker updates shared state."""
import asyncio
import shutil
from playwright.async_api import async_playwright, expect
from test_continuity import OUT, open_page, state


async def main():
    data = state["storage"]
    data.update({
        "serverRuntime": {"enabled": True, "protocol": "native-v1", "scope": "all", "revision": "r"},
        "state/c1": {"location": "Harbour", "time": "Noon", "date": "Friday", "weather": "Fog",
                     "activity": "Waiting for the ferry", "outfits": {"ch1": "Blue coat"},
                     "outfitKeys": {"ch1": "o1"}, "mood": {"level": 4}},
        "state/c2": {"location": "Station"},
    })
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
                                          args=["--no-sandbox"])
        ctx, page = await open_page(browser)
        await page.set_viewport_size({"width": 375, "height": 812})
        await page.click("#chroma-likeness-launch")
        panel = page.locator("#chroma-likeness-panel")
        box = panel.locator(".scene-memory")
        await box.locator("summary").click()
        location = box.get_by_label("Location", exact=True)
        weather = box.get_by_label("Weather", exact=True)
        time = box.get_by_label("Time of day", exact=True)
        save = box.get_by_text("Save scene details", exact=True)
        reload = box.get_by_text("Reload scene details", exact=True)
        await expect(location).to_have_value("Harbour")
        await expect(box.get_by_label("Story date")).to_have_value("Friday")
        await expect(box.get_by_label("Activity")).to_have_value("Waiting for the ferry")
        await time.fill("Dusk")
        await weather.fill("")
        data["state/c1"]["location"] = "Dock"
        data["state/c1"]["mood"] = {"level": 6}
        await save.click()
        await expect(box).to_contain_text("Scene details saved.")
        await expect(location).to_have_value("Dock")
        assert data["state/c1"]["weather"] == "" and data["state/c1"]["time"] == "Dusk"
        assert data["state/c1"]["outfitKeys"] == {"ch1": "o1"}
        assert data["state/c1"]["mood"] == {"level": 6}
        await location.fill("Cafe")
        data["state/c1"]["location"] = "Ferry"
        await save.click()
        await expect(box).to_contain_text("Location changed elsewhere")
        await expect(location).to_have_value("Cafe")
        assert data["state/c1"]["location"] == "Ferry"
        page.once("dialog", lambda d: d.accept())
        await reload.click()
        await expect(location).to_have_value("Ferry")
        await box.evaluate("e => e.scrollIntoView({block:'center'})")
        assert await box.evaluate("e => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().right <= innerWidth")
        await page.screenshot(path=OUT)
        await panel.get_by_text("Save outfit now", exact=True).click()
        await expect(panel).to_contain_text("Outfit saved for this chat.")
        assert data["state/c1"]["outfitKeys"] == {"ch1": "o1"}
        data["state/c1"]["activity"] = "Boarding"
        await panel.get_by_text("Reset outfits and mood", exact=True).click()
        await expect(panel).to_contain_text("Outfits and mood cleared for this chat.")
        assert data["state/c1"]["activity"] == "Boarding"
        assert data["state/c1"]["location"] == "Ferry"
        assert data["state/c1"]["outfitKeys"] == {} and data["state/c1"]["mood"] is None
        target = panel.get_by_role("combobox", name="Target chat", exact=True)
        await target.select_option("c2")
        await expect(location).to_have_value("Station")
        await expect(time).to_have_value("")
        await time.fill("Morning")
        await save.click()
        await expect(box).to_contain_text("Scene details saved.")
        assert data["state/c1"]["time"] == "Dusk"
        assert data["state/c2"] == {"location": "Station", "time": "Morning"}
        errors = await page.evaluate("__errors")
        print("ERRORS:", errors)
        assert not errors
        await ctx.close()
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
