import { ROTATION_FAMILIES } from '../data/plantCatalog';

/**
 * Analyse la rotation des cultures sur 4 ans pour une zone donnée et une plante candidate.
 */
export function checkCropRotation(zoneId, plantId, year, plantings = [], plantMap = new Map(), zones = []) {
  const plant = plantMap.get(plantId);
  if (!plant) return { ok: true, alerts: [], suggestion: null };
  const famInfo = ROTATION_FAMILIES[plant.rotationFamily];
  if (!famInfo || famInfo.yearsGap === 0) {
    return { ok: true, alerts: [], suggestion: null };
  }

  const gap = famInfo.yearsGap;
  const conflicts = (plantings || []).filter((p) => {
    if (p.zoneId !== zoneId) return false;
    const yDiff = year - p.year;
    if (yDiff <= 0 || yDiff >= gap) return false;
    const prevPlant = plantMap.get(p.plantId);
    return prevPlant?.rotationFamily === plant.rotationFamily;
  });

  if (conflicts.length === 0) {
    return { ok: true, alerts: [], suggestion: null };
  }

  // Cherche une autre planche libre sans conflit
  const bedZones = (zones || []).filter((z) => (z.type === 'bed' || z.type === 'kids') && z.id !== zoneId);
  const suggestion =
    bedZones.find((bz) => {
      const hasConflict = (plantings || []).some((p) => {
        if (p.zoneId !== bz.id) return false;
        const yDiff = year - p.year;
        if (yDiff <= 0 || yDiff >= gap) return false;
        return plantMap.get(p.plantId)?.rotationFamily === plant.rotationFamily;
      });
      return !hasConflict;
    }) || null;

  return {
    ok: false,
    alerts: conflicts.map((c) => ({
      year: c.year,
      plantName: plantMap.get(c.plantId)?.name || c.plantId,
      familyLabel: famInfo.short,
      yearsGap: gap,
    })),
    suggestion,
  };
}

/**
 * Analyse le compagnonnage en direct (bons & mauvais voisins) entre toutes les plantes d'une même zone.
 */
export function analyzeCompanions(zonePlantings = [], plantMap = new Map()) {
  const plantIds = [...new Set(zonePlantings.map((p) => p.plantId))];
  const goodPairs = [];
  const badPairs = [];

  for (let i = 0; i < plantIds.length; i++) {
    for (let j = i + 1; j < plantIds.length; j++) {
      const a = plantMap.get(plantIds[i]);
      const b = plantMap.get(plantIds[j]);
      if (!a || !b) continue;
      const isBad =
        (a.badNeighbors || []).includes(b.id) || (b.badNeighbors || []).includes(a.id);
      const isGood =
        (a.goodNeighbors || []).includes(b.id) || (b.goodNeighbors || []).includes(a.id);
      if (isBad) {
        badPairs.push({ a, b });
      } else if (isGood) {
        goodPairs.push({ a, b });
      }
    }
  }
  return { goodPairs, badPairs };
}

/**
 * Retourne un résumé rapide (badge) pour une zone du plan sur l'année sélectionnée.
 */
export function getZoneHealthStatus(zoneId, year, plantings, plantMap, zones) {
  const current = (plantings || []).filter((p) => p.zoneId === zoneId && p.year === year);
  if (current.length === 0) return { count: 0, hasWarning: false, hasSynergy: false };

  const { goodPairs, badPairs } = analyzeCompanions(current, plantMap);
  let hasRotationConflict = false;
  for (const p of current) {
    const rot = checkCropRotation(zoneId, p.plantId, year, plantings, plantMap, zones);
    if (!rot.ok) {
      hasRotationConflict = true;
      break;
    }
  }
  return {
    count: current.length,
    hasWarning: badPairs.length > 0 || hasRotationConflict,
    hasSynergy: goodPairs.length > 0,
  };
}
