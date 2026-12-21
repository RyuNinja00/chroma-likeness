// Restore an already rendered photo to its original gallery. Never call a provider,
// attach a message, advance a cursor or discard the operator's recovery copy.
const eligible = new Set(["needs-review", "cancelled-after-generation", "gallery-only"]);
const maxAge = 5 * 60_000;

function galleryPath(job) {
  if (typeof job.galleryUrl !== "string" || !/^\/api\/gallery\/file\/[^/?#]+\/[^/?#]+$/.test(job.galleryUrl)) return null;
  try { return decodeURIComponent(job.galleryUrl.split("/")[4]) === job.chat ? job.galleryUrl : null; }
  catch { return null; }
}

function candidates(ledger, chat) {
  return Object.entries(ledger.state.jobs).filter(([id, job]) =>
    /^[a-f0-9]{64}$/.test(id) && job.chat === chat && eligible.has(job.status) && job.spool);
}

function describe([id, job]) {
  return {id:id.slice(0,12), at:job.at, bytes:job.spool.bytes, path:galleryPath(job),
    uncertain:!!(job.restoreAttempt || job.galleryId || job.galleryUrl) && !galleryPath(job)};
}

export async function recoverGalleryPhoto(worker, ext, shared, control, scopedChats) {
  const req = shared.serverPhotoRecovery;
  if (!req || !control.paused || !control.pauseToken || req.pauseToken !== control.pauseToken ||
      req.revision !== control.revision || typeof req.id !== "string" || !req.id || req.id.length > 128 ||
      shared.serverPhotoRecoveryResult?.id === req.id) return;
  const reply = (status, data = {}) => worker.api.patch(ext, {
    serverPhotoRecoveryResult: {id:req.id, chat:req.chat, status, ...data},
  });
  const validTime = () => Number.isSafeInteger(req.at) && req.at <= Date.now() + 30_000 && Date.now() - req.at < maxAge;
  if (!validTime()) return reply("expired");
  if (!worker.spool || typeof req.chat !== "string" || !req.chat ||
      !scopedChats(await worker.api.chats(),control).some(c => c.id === req.chat)) return reply("unavailable");
  const rows = candidates(worker.ledger,req.chat);
  if (req.action === "list") {
    rows.sort((a,b) => b[1].at - a[1].at);
    const offset = Number.isSafeInteger(req.offset) && req.offset >= 0 ? Math.min(req.offset, rows.length) : 0;
    return reply("listed",{total:rows.length, offset, photos:rows.slice(offset,offset+12).map(describe)});
  }
  if (req.action !== "restore" || req.confirm !== true || typeof req.job !== "string" ||
      !/^[a-f0-9]{12}$/.test(req.job)) return reply("invalid");
  const matches = rows.filter(([id]) => id.startsWith(req.job));
  if (matches.length !== 1) return reply("unavailable");
  const [id, job] = matches[0];
  const path = galleryPath(job);
  if (path) return reply(job.restoreAttempt === req.id ? "restored" : "existing",{path});
  if (job.galleryId || job.galleryUrl || job.restoreAttempt) return reply("uncertain");
  let image;
  try { image = await worker.spool.read(id,job.spool); }
  catch { return reply("unreadable"); }

  // Recheck after disk I/O. A replaced request or a new pause must not trigger an upload.
  const fresh = await worker.control(ext, control.revision);
  const active = fresh?.serverRuntime, pending = fresh?.serverPhotoRecovery;
  if (!active?.paused || active.pauseToken !== control.pauseToken || pending?.id !== req.id ||
      pending.action !== req.action || pending.job !== req.job || pending.chat !== req.chat ||
      pending.confirm !== true || pending.pauseToken !== req.pauseToken || pending.revision !== req.revision ||
      !scopedChats(await worker.api.chats(),active).some(c => c.id === req.chat) || !validTime()) return reply("expired");

  // Persist before submitting. Even a restart between the upload and the receipt
  // must not submit the same image again when the first write could have succeeded.
  await worker.ledger.mark(id,job.status,{restoreAttempt:req.id});
  let row;
  try { row = await worker.api.upload(job.chat,image,"Recovered photo",""); }
  catch { return reply("uncertain"); }
  await worker.ledger.mark(id,"gallery-only",{galleryId:row.id,galleryUrl:row.url,stage:"gallery-only",
    error:null,httpStatus:null});
  return reply("restored",{path:row.url});
}
