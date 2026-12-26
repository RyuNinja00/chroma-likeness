// Keep both clients on a single timeline. Legacy prevOutfit is an independent
// fallback when the last native entry has been restored.
export function outfitHistory(item) {
  const rows = item.nativeOutfitHistory ?? [];
  if (!Array.isArray(rows) || rows.some(r => typeof r?.description !== "string" || !Number.isFinite(r.at)))
    throw Error("Invalid description history");
  if (typeof item.prevOutfit !== "string" || !item.prevOutfit.trim() || item.prevOutfit === item.outfit ||
      rows.some(r => r.description === item.prevOutfit)) return rows;
  return [...rows,{description:item.prevOutfit,at:0}].slice(0,12);
}
export function changeDescription(item, description) {
  if (item.outfit === description) return {};
  return {outfit:description,prevOutfit:item.outfit,
    nativeOutfitHistory:[{description:item.outfit,at:Date.now()},...outfitHistory(item)].slice(0,12),
    nativeProposal:null,nativeGuidance:null,nativeConditioning:null};
}
