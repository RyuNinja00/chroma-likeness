"""Mobile Docker job history and recovery controls with mocked shared storage."""
import asyncio
import shutil
import time
from playwright.async_api import async_playwright, expect
from test_continuity import OUT, open_page, state


async def main():
    now = int(time.time() * 1000)
    data = state["storage"]
    control = {"enabled": True, "protocol": "native-v1", "scope": "all", "revision": "r"}
    status = {"runtime": "node", "at": now, "workerVersion": "0.11.0", "galleryRecovery": 1,
              "jobs": {"done": 3, "needs-review": 1}, "recentJobs": [
                  {"id": "012345abcdef", "kind": "scene", "status": "needs-review", "at": now,
                   "stage": "uploading", "error": "Connection closed", "httpStatus": 503, "recoverablePhoto": True},
                  {"id": "abcdef123456", "kind": "manual", "status": "generating", "at": now-2000},
                  {"id": "123456aaaaaa", "kind": "reply", "status": "done", "cost": 0.023, "at": now-9000},
              ]}
    data.update(serverRuntime=control, serverWorkerStatus=status)
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
                                          args=["--no-sandbox"])
        ctx, page = await open_page(browser)
        await page.set_viewport_size({"width": 375, "height": 812})
        await page.click("#chroma-likeness-launch")
        panel = page.locator("#chroma-likeness-panel")
        await panel.get_by_text("Server-side automatic photos", exact=True).click()
        jobs = panel.locator(".worker-jobs")
        rows = jobs.locator(":scope > .job-list article")
        view = jobs.get_by_label("Filter Docker jobs")
        await expect(rows).to_have_count(3)
        await expect(rows.first).to_contain_text("Connection closed")
        await expect(rows.first).to_contain_text("HTTP 503")
        await expect(rows.last).to_contain_text("$0.0230")
        await view.select_option("active")
        await expect(rows).to_have_count(1)
        await expect(rows).to_contain_text("Generating")
        await view.select_option("attention")
        await expect(rows).to_have_count(1)
        await jobs.get_by_text("Recover saved photos", exact=True).click()
        find = jobs.get_by_role("button", name="Find saved photos")
        await expect(find).to_be_disabled()
        await panel.get_by_text("Pause server jobs (finish current job)", exact=True).click()
        await expect(panel.get_by_text("Resume server jobs", exact=True)).to_be_visible()
        control = data["serverRuntime"]
        assert control["paused"]
        await expect(find).to_be_disabled()
        status.update(drainedRevision="r", drainedToken=control["pauseToken"], mode="paused")
        await expect(find).to_be_enabled()
        await find.click()
        await expect(jobs).to_contain_text("Waiting for Docker. Keep jobs paused")
        await expect(find).to_be_disabled()
        request = data["serverPhotoRecovery"]
        assert request["action"] == "list" and request["chat"] == "c1"
        assert request["pauseToken"] == control["pauseToken"]
        data["serverPhotoRecoveryResult"] = dict(id=request["id"], chat="c1", status="listed", offset=0, total=2,
            photos=[dict(id="012345abcdef", at=now, bytes=765432),
                    dict(id="234567abcdef", at=now-1000, bytes=654321, path="/api/gallery/file/c2/other.png")])
        restore = jobs.get_by_role("button", name="Restore to gallery")
        await expect(restore).to_be_visible()
        await expect(jobs.locator("a")).to_have_count(0)
        await jobs.evaluate("e => e.scrollIntoView({block: 'start'})")
        assert await jobs.evaluate("e => e.scrollWidth <= e.clientWidth")
        await page.screenshot(path=OUT)
        dismissed = asyncio.Event()

        async def confirm(dialog):
            if not dismissed.is_set():
                await dialog.dismiss()
                dismissed.set()
            else:
                await dialog.accept()

        page.on("dialog", confirm)
        await restore.click()
        await asyncio.wait_for(dismissed.wait(), timeout=5)
        assert data["serverPhotoRecovery"] == request
        await restore.click()
        await expect(jobs).to_contain_text("Waiting for Docker. Keep jobs paused")
        await expect(find).to_be_disabled()
        req = data["serverPhotoRecovery"]
        assert req["action"] == "restore" and req["confirm"] and req["job"] == "012345abcdef"
        assert req["chat"] == "c1" and req["revision"] == "r"
        path = "/api/gallery/file/c1/g1.png"
        data["serverPhotoRecoveryResult"] = dict(id=req["id"], chat="c1", status="restored", path=path)
        await expect(jobs.get_by_role("link")).to_have_attribute("href", path)
        status.pop("galleryRecovery")
        await expect(find).to_be_disabled()
        await expect(jobs).to_contain_text("worker 0.11.0")
        errors = await page.evaluate("__errors")
        print("ERRORS:", errors)
        assert not errors
        await ctx.close()
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
