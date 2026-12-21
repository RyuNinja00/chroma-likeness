// Mirrored in the extension. History stays with its chat. Never put photos,
// card data or the other chat's history in the shared scene record.
export function rememberOutfits(before, next) {
  let history = Array.isArray(before.outfitHistory) ? before.outfitHistory : [];
  for (const [person, value] of Object.entries(next.outfits || {})) {
    const old = before.outfits?.[person];
    if (typeof old !== "string" || !old.trim() || typeof value !== "string" || old.trim() === value.trim()) continue;
    const outfit = old.trim().slice(0, 600);
    let count = 0;
    const entry = { person, outfit, at: Date.now() };
    history = [entry, ...history.filter(h => h && (h.person !== person ||
      (h.outfit !== outfit && h.outfit !== value.trim() && ++count < 5)))].slice(0, 12);
  }
  return history.length ? { ...next, outfitHistory: history } : next;
}

export function outfitChanged(before, current, id) {
  return before.outfits?.[id] !== current.outfits?.[id] ||
    before.outfitKeys?.[id] !== current.outfitKeys?.[id];
}
