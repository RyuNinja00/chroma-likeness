# Background runner: pictures while your phone is locked

Likeness runs inside the Marinara page in your browser. When your phone locks, or you switch to another app, the phone pauses that page, so Likeness pauses too. It carries on when you open the tab again.

To keep pictures coming while the phone sleeps, keep one more Marinara tab open all the time, on your Unraid server, and set Likeness in that tab to **Always-on background runner**:

- The runner checks new replies and makes the pictures, whether or not anyone is looking at it.
- Every 30 seconds it writes a heartbeat to Likeness’s storage in Marinara. While the heartbeat is fresh, your phone leaves the automatic pictures to the runner, so nothing is pictured twice. The panel’s Settings section says which device is doing the work.
- The runner watches the chat that was last open on your phone (the phone tells it when you open a chat).
- If the runner stops (container off, browser closed), its heartbeat goes stale after about 1½ minutes and your phone takes over again whenever it is open. The Activity log notes each handover.
- Manual buttons (Generate, Redo, 📷 Picture the last reply, Animate) still run on the device you press them on.

Keys and settings are shared through Marinara, so the runner uses the same keys and models as your phone. If you change a setting on the phone, the runner picks it up within about a minute.

## Setting it up on Unraid

The runner is an ordinary Chromium browser in a Docker container that you can open from your phone. It uses linuxserver.io’s Chromium image, which is in Community Applications.

1. **Apps** → search **chromium** → install **chromium** from linuxserver’s repository.
2. In the template:
   - **WebUI ports:** 3000 (HTTP) and 3001 (HTTPS). Change the host ports if another container already uses them.
   - **Extra Parameters:** keep `--shm-size=1gb`.
   - **CHROME_CLI:** the flags below, then Marinara’s address as the server itself reaches it (for example `http://192.168.1.20:7860/`, or `http://KiarasDen:7860/`). Use the same port you use on your phone.
     ```
     --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows http://192.168.1.20:7860/
     ```
   - **CUSTOM_USER** and **PASSWORD:** set both. Without them anyone on your network can use this browser, and it will hold your Marinara session and your picture and writing keys.
   - **Appdata path** (`/config`): the default under `/mnt/user/appdata/chromium` is fine. It keeps the browser profile, so the Marinara login and the runner setting survive restarts.
3. Apply. Then open `https://KiarasDen:3001` (or the server’s Tailscale address, port 3001) from your phone or PC. Accept the self-signed certificate warning. You’ll see a Chromium window with Marinara open.
4. In that Chromium window:
   1. Log in to Marinara if it asks.
   2. Approve the Chroma Likeness extension if Marinara asks, and reload the tab.
   3. Open ♡ Likeness → **Settings and diagnostics** → **This browser** → **Always-on background runner**.
5. On your phone, open ♡ Likeness → Settings. It should say **A background runner is on (seen … s ago)**.

You can close the Chromium web page on your phone afterwards. The browser keeps running inside the container.

## Keeping it working

- **After installing a new Likeness ZIP,** open the runner’s web page again, approve the extension and reload the tab, the same as on your phone. Until then the runner is stopped and your phone does the work.
- Leave the runner tab on Marinara (any page of it). Don’t open other sites in that tab.
- To stop using a runner, set it back to **Normal** (or stop the container). Your phone takes over.
- Check it at any time from your phone: Settings shows when the runner was last seen, and the runner’s own Activity log (open its web page, then Copy log) shows what it pictured.

## Why not run it without a browser?

Marinara extensions run in the page, not on the Marinara server, and Likeness relies on the page: Marinara’s login, its extension storage, its chat screen. A real browser that never sleeps is the simplest way to keep all of that working, and it lets you see and fix the runner from your phone.
