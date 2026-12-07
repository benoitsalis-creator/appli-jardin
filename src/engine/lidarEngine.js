/**
 * Moteur IGN LiDAR HD (Modèle Numérique de Hauteur — MNH) :
 * Télécharge directement le GeoTIFF Float32 gratuit de la Géoplateforme IGN
 * (`IGNF_LIDAR-HD_MNH_ELEVATION.ELEVATIONGRIDCOVERAGE.WGS84G`, CORS ouvert, sans clé API)
 * puis détecte automatiquement les arbres existants sur la parcelle ET ses abords voisins
 * (position exacte, hauteur réelle en mètres, rayon de couronne).
 */

import { CANVAS_H, CANVAS_W, lonLatToWebMercator } from './topoEngine';

const LIDAR_MNH_LAYER = 'IGNF_LIDAR-HD_MNH_ELEVATION.ELEVATIONGRIDCOVERAGE.WGS84G';

/**
 * Parseur GeoTIFF Float32 non-compressé pur JS (lit les tags IFD 256/257/273/279).
 */
function parseUncompressedFloat32Tiff(buffer) {
  const view = new DataView(buffer);
  const byteOrder = view.getUint16(0, false);
  const le = byteOrder === 0x4949; // 'II' = little endian, 'MM' = big endian
  if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) {
    throw new Error('Réponse LiDAR HD invalide (non-TIFF).');
  }

  const ifdOffset = view.getUint32(4, le);
  const numEntries = view.getUint16(ifdOffset, le);

  let width = 0;
  let height = 0;
  let stripOffsets = [];
  let stripByteCounts = [];

  const readValues = (type, count, valOffsetFieldPos) => {
    const typeSize = type === 3 ? 2 : type === 4 ? 4 : 1;
    const totalBytes = count * typeSize;
    const dataPos = totalBytes <= 4 ? valOffsetFieldPos : view.getUint32(valOffsetFieldPos, le);
    const out = [];
    for (let i = 0; i < count; i++) {
      const p = dataPos + i * typeSize;
      if (type === 3) out.push(view.getUint16(p, le));
      else if (type === 4) out.push(view.getUint32(p, le));
      else out.push(view.getUint8(p));
    }
    return out;
  };

  for (let i = 0; i < numEntries; i++) {
    const pos = ifdOffset + 2 + i * 12;
    const tag = view.getUint16(pos, le);
    const type = view.getUint16(pos + 2, le);
    const count = view.getUint32(pos + 4, le);
    if (tag === 256) width = readValues(type, count, pos + 8)[0];
    else if (tag === 257) height = readValues(type, count, pos + 8)[0];
    else if (tag === 273) stripOffsets = readValues(type, count, pos + 8);
    else if (tag === 279) stripByteCounts = readValues(type, count, pos + 8);
  }

  if (!width || !height || stripOffsets.length === 0) {
    throw new Error('Métadonnées TIFF LiDAR HD incomplètes.');
  }

  const grid = new Float32Array(width * height);
  let cursor = 0;
  for (let s = 0; s < stripOffsets.length; s++) {
    const start = stripOffsets[s];
    const byteCount = stripByteCounts[s] || (width * height - cursor) * 4;
    const floats = Math.min(Math.floor(byteCount / 4), grid.length - cursor);
    for (let k = 0; k < floats; k++) {
      const val = view.getFloat32(start + k * 4, le);
      grid[cursor++] = Number.isFinite(val) && val > -5 && val < 70 ? val : 0;
    }
  }
  return { width, height, grid };
}

function pointInsideRectZone(x, y, z, padPx = 8) {
  if (!z || z.shape !== 'rect') return false;
  const cx = z.x + z.w / 2;
  const cy = z.y + z.h / 2;
  const rad = -((z.rotation || 0) * Math.PI) / 180;
  const dx = x - cx;
  const dy = y - cy;
  const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
  const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
  return Math.abs(lx) <= z.w / 2 + padPx && Math.abs(ly) <= z.h / 2 + padPx;
}

/**
 * Détecte les houppiers d'arbres existants depuis le MNH LiDAR HD sur l'emprise du plan.
 */
export async function detectExistingTreesFromLidar({
  geoBounds,
  lat = 48.1173,
  lon = -1.6778,
  metersPerPx = 0.165,
  buildingZones = [],
  minHeightM = 3.0,
  maxTrees = 36,
}) {
  let bounds = geoBounds;
  if (!bounds) {
    const [cx, cy] = lonLatToWebMercator(lon, lat);
    const cosLat = Math.cos((lat * Math.PI) / 180);
    const halfW = ((CANVAS_W * metersPerPx) / 2) / cosLat;
    const halfH = ((CANVAS_H * metersPerPx) / 2) / cosLat;
    bounds = { minX: cx - halfW, maxX: cx + halfW, minY: cy - halfH, maxY: cy + halfH };
  }

  const w = 115;
  const h = 160;
  const bbox = `${bounds.minX.toFixed(2)},${bounds.minY.toFixed(2)},${bounds.maxX.toFixed(2)},${bounds.maxY.toFixed(2)}`;
  const url =
    `https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap` +
    `&LAYERS=${LIDAR_MNH_LAYER}&STYLES=&CRS=EPSG:3857` +
    `&BBOX=${bbox}&WIDTH=${w}&HEIGHT=${h}&FORMAT=image/geotiff`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`IGN LiDAR HD indisponible (HTTP ${res.status}).`);
  }
  const buf = await res.arrayBuffer();
  const { width, height, grid } = parseUncompressedFloat32Tiff(buf);

  // Lissage doux 3x3 pour éliminer les petits artefacts isolés
  const smooth = new Float32Array(width * height);
  for (let r = 1; r < height - 1; r++) {
    for (let c = 1; c < width - 1; c++) {
      let sum = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          sum += grid[(r + dr) * width + (c + dc)];
        }
      }
      smooth[r * width + c] = sum / 9;
    }
  }

  const cellMetersX = (CANVAS_W * metersPerPx) / width;
  const nmsCells = Math.max(2, Math.round(3.4 / Math.max(0.2, cellMetersX)));

  // Recherche des maxima locaux (sommets de houppiers >= minHeightM)
  const candidates = [];
  for (let r = 2; r < height - 2; r++) {
    for (let c = 2; c < width - 2; c++) {
      const val = smooth[r * width + c];
      if (val < minHeightM) continue;
      let isPeak = true;
      for (let dr = -nmsCells; dr <= nmsCells && isPeak; dr++) {
        const rr = r + dr;
        if (rr < 0 || rr >= height) continue;
        for (let dc = -nmsCells; dc <= nmsCells; dc++) {
          const cc = c + dc;
          if (cc < 0 || cc >= width || (dr === 0 && dc === 0)) continue;
          if (smooth[rr * width + cc] > val) {
            isPeak = false;
            break;
          }
        }
      }
      if (!isPeak) continue;

      const svgX = ((c + 0.5) / width) * CANVAS_W;
      const svgY = ((r + 0.5) / height) * CANVAS_H;

      // Ignore la zone bâtie de la maison pour ne pas la prendre pour un arbre
      if (buildingZones.some((b) => pointInsideRectZone(svgX, svgY, b, 10))) continue;

      // Estime le rayon réel du houppier dans 8 directions
      const rawPeakH = Math.max(val, grid[r * width + c]);
      const thresh = Math.max(1.8, rawPeakH * 0.42);
      const dirs = [
        [1, 0], [-1, 0], [0, 1], [0, -1],
        [1, 1], [-1, 1], [1, -1], [-1, -1],
      ];
      let radSumM = 0;
      for (const [dc, dr] of dirs) {
        let steps = 1;
        while (steps < 14) {
          const cc = c + dc * steps;
          const rr = r + dr * steps;
          if (cc < 0 || cc >= width || rr < 0 || rr >= height) break;
          if (smooth[rr * width + cc] < thresh) break;
          steps += 1;
        }
        radSumM += steps * cellMetersX * (dc !== 0 && dr !== 0 ? 1.414 : 1);
      }
      const crownRadiusM = Math.max(1.4, Math.min(7.2, radSumM / dirs.length));
      candidates.push({
        svgX,
        svgY,
        heightM: Math.round(rawPeakH * 10) / 10,
        crownRadiusM: Math.round(crownRadiusM * 10) / 10,
      });
    }
  }

  candidates.sort((a, b) => b.heightM - a.heightM);
  const picked = [];
  for (const cand of candidates) {
    const minDistPx = Math.max(12, (cand.crownRadiusM * 0.85) / metersPerPx);
    if (picked.some((p) => Math.hypot(p.svgX - cand.svgX, p.svgY - cand.svgY) < minDistPx)) continue;
    picked.push(cand);
    if (picked.length >= maxTrees) break;
  }

  const now = Date.now();
  return picked.map((p, idx) => {
    const rPx = Math.max(7, Math.min(44, p.crownRadiusM / metersPerPx));
    return {
      id: `lidar-tree-${now}-${idx}`,
      type: 'existing_tree',
      label: `Arbre existant (${p.heightM} m)`,
      species: '',
      shape: 'circle',
      x: Math.round(p.svgX * 10) / 10,
      y: Math.round(p.svgY * 10) / 10,
      r: Math.round(rPx * 10) / 10,
      adultR: Math.round(rPx * 10) / 10,
      heightM: p.heightM,
      fromLidar: true,
      outsideParcel: true,
      stratum: p.heightM >= 10 ? 'canopee' : p.heightM >= 4.5 ? 'sous_canopee' : 'arbuste',
      sun: 'full',
      permaZone: 4,
      notes: `Détecté via IGN LiDAR HD (hauteur mesurée ${p.heightM} m, houppier Ø ${(p.crownRadiusM * 2).toFixed(1)} m). Identifiez son espèce avec Pl@ntNet !`,
    };
  });
}
