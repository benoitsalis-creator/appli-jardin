/**
 * Moteur Topographique & IGN Géoplateforme de L'Appli Jardin :
 * - Projection Web Mercator EPSG:3857 exacte pour un alignement au centimètre entre :
 *     1. Contour officiel du Cadastre IGN (apicarto.ign.fr)
 *     2. Vue aérienne haute résolution IGN BD ORTHO® 20 cm (data.geopf.fr/wms-r/wms, sans trait bleu !)
 *     3. Courbes de niveau réelles IGN RGE ALTI® 1 m (data.geopf.fr/altimetrie)
 * - Modelage sculptural non-destructif : Noue (swale + bourrelet aval), Butte, Mare, Plateau
 * - Courbes de niveau lissées (Marching Squares), ruissellement (-∇z), coupe A -> B & cubatures m³
 */

import { blobToDataUrl } from '../storage/photoStore';

export const CANVAS_W = 460;
export const CANVAS_H = 642;
export const TOPO_COLS = 46;
export const TOPO_ROWS = 64;
export const TOPO_DX = CANVAS_W / (TOPO_COLS - 1);
export const TOPO_DY = CANVAS_H / (TOPO_ROWS - 1);

const EARTH_R = 6378137;

export function lonLatToWebMercator(lon, lat) {
  const x = (lon * Math.PI * EARTH_R) / 180;
  const y = Math.log(Math.tan(((90 + lat) * Math.PI) / 360)) * EARTH_R;
  return [x, y];
}

export function webMercatorToLonLat(x, y) {
  const lon = (x / EARTH_R) * (180 / Math.PI);
  const lat = (2 * Math.atan(Math.exp(y / EARTH_R)) - Math.PI / 2) * (180 / Math.PI);
  return [lon, lat];
}

/**
 * Construit l'URL officielle gratuite IGN BD ORTHO® 20 cm (WMS 1.3.0, EPSG:3857, image/jpeg)
 * exactement calée sur l'emprise `geoBounds` du canevas 460 x 642.
 */
export function buildIgnOrthoWmsUrl(geoBounds, width = 920, height = 1284) {
  if (!geoBounds) return null;
  const { minX, minY, maxX, maxY } = geoBounds;
  const bbox = `${minX.toFixed(2)},${minY.toFixed(2)},${maxX.toFixed(2)},${maxY.toFixed(2)}`;
  return (
    `https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap` +
    `&LAYERS=ORTHOIMAGERY.ORTHOPHOTOS&STYLES=&CRS=EPSG:3857` +
    `&BBOX=${bbox}&WIDTH=${width}&HEIGHT=${height}&FORMAT=image/jpeg`
  );
}

/**
 * Tente de télécharger l'orthophoto IGN en DataURL pour le cache hors-ligne IndexedDB.
 * Retombe proprement sur l'URL directe si CORS bloque la lecture binaire.
 */
export async function fetchIgnOrthoDataUrl(geoBounds) {
  const url = buildIgnOrthoWmsUrl(geoBounds, 920, 1284);
  if (!url) return { url: null, dataUrl: null };
  try {
    const res = await fetch(url);
    if (!res.ok) return { url, dataUrl: null };
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return { url, dataUrl: null };
    const dataUrl = await blobToDataUrl(blob);
    return { url, dataUrl };
  } catch {
    return { url, dataUrl: null };
  }
}

export function buildBaseElevationGrid(ignGrid = null) {
  if (Array.isArray(ignGrid) && ignGrid.length === TOPO_COLS * TOPO_ROWS) {
    return Float32Array.from(ignGrid);
  }
  const grid = new Float32Array(TOPO_COLS * TOPO_ROWS);
  for (let r = 0; r < TOPO_ROWS; r++) {
    for (let c = 0; c < TOPO_COLS; c++) {
      const nx = (c * TOPO_DX) / CANVAS_W;
      const ny = (r * TOPO_DY) / CANVAS_H;
      let z = 80.6 - 2.9 * ny + 1.55 * (nx - 0.5);
      z += 0.24 * Math.sin(nx * 5.2 + 0.6) * Math.cos(ny * 4.4);
      z -= 0.45 * Math.exp(-(((nx - 0.56) ** 2) / 0.09 + ((ny - 0.85) ** 2) / 0.05));
      grid[r * TOPO_COLS + c] = z;
    }
  }
  return grid;
}

export function sampleElevation(grid, x, y) {
  const gx = Math.max(0, Math.min(TOPO_COLS - 1.001, x / TOPO_DX));
  const gy = Math.max(0, Math.min(TOPO_ROWS - 1.001, y / TOPO_DY));
  const c0 = Math.floor(gx);
  const r0 = Math.floor(gy);
  const fx = gx - c0;
  const fy = gy - r0;
  const z00 = grid[r0 * TOPO_COLS + c0];
  const z10 = grid[r0 * TOPO_COLS + c0 + 1];
  const z01 = grid[(r0 + 1) * TOPO_COLS + c0];
  const z11 = grid[(r0 + 1) * TOPO_COLS + c0 + 1];
  return (z00 * (1 - fx) + z10 * fx) * (1 - fy) + (z01 * (1 - fx) + z11 * fx) * fy;
}

export function applyTopoMods(baseGrid, mods = []) {
  const grid = new Float32Array(baseGrid);
  for (const m of mods || []) {
    if (m.type === 'swale' && Array.isArray(m.points) && m.points.length > 0) {
      const rad = m.radius || 22;
      const depth = m.depth || 0.42;
      const withBerm = m.withBerm !== false;
      const maxD2 = rad * rad * 4.5;
      for (let r = 0; r < TOPO_ROWS; r++) {
        for (let c = 0; c < TOPO_COLS; c++) {
          const px = c * TOPO_DX;
          const py = r * TOPO_DY;
          let minD2 = Infinity;
          let nearPt = m.points[0];
          for (const pt of m.points) {
            const d2 = (px - pt.x) ** 2 + (py - pt.y) ** 2;
            if (d2 < minD2) {
              minD2 = d2;
              nearPt = pt;
            }
          }
          if (minD2 < maxD2) {
            const cut = -depth * Math.exp(-minD2 / (2 * (rad * 0.52) ** 2));
            let berm = 0;
            if (withBerm) {
              const bx = nearPt.x - rad * 0.45;
              const by = nearPt.y + rad * 0.65;
              const bd2 = (px - bx) ** 2 + (py - by) ** 2;
              berm = depth * 0.54 * Math.exp(-bd2 / (2 * (rad * 0.58) ** 2));
            }
            grid[r * TOPO_COLS + c] += cut + berm;
          }
        }
      }
    } else if (m.type === 'mound' || m.type === 'pond') {
      const sign = m.type === 'mound' ? 1 : -1;
      const rad = m.radius || 34;
      const depth = m.depth || (m.type === 'pond' ? 0.72 : 0.52);
      const maxD2 = rad * rad * 4;
      for (let r = 0; r < TOPO_ROWS; r++) {
        for (let c = 0; c < TOPO_COLS; c++) {
          const dx = c * TOPO_DX - m.x;
          const dy = r * TOPO_DY - m.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < maxD2) {
            grid[r * TOPO_COLS + c] += sign * depth * Math.exp(-d2 / (2 * (rad * 0.55) ** 2));
          }
        }
      }
    } else if (m.type === 'plateau') {
      const rad = m.radius || 46;
      const targetZ = m.targetZ ?? sampleElevation(grid, m.x, m.y);
      const maxD2 = rad * rad * 2.8;
      for (let r = 0; r < TOPO_ROWS; r++) {
        for (let c = 0; c < TOPO_COLS; c++) {
          const dx = c * TOPO_DX - m.x;
          const dy = r * TOPO_DY - m.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < maxD2) {
            const w = Math.exp(-d2 / (2 * (rad * 0.58) ** 2));
            const idx = r * TOPO_COLS + c;
            grid[idx] = grid[idx] * (1 - w) + targetZ * w;
          }
        }
      }
    }
  }
  return grid;
}

export function computeCutFillStats(baseGrid, currentGrid, metersPerPx = 0.165) {
  const cellAreaM2 = TOPO_DX * metersPerPx * (TOPO_DY * metersPerPx);
  let cutM3 = 0;
  let fillM3 = 0;
  for (let i = 0; i < currentGrid.length; i++) {
    const diff = currentGrid[i] - baseGrid[i];
    if (diff < -0.01) cutM3 += Math.abs(diff) * cellAreaM2;
    else if (diff > 0.01) fillM3 += diff * cellAreaM2;
  }
  return {
    cutM3: Math.round(cutM3 * 10) / 10,
    fillM3: Math.round(fillM3 * 10) / 10,
    balanceM3: Math.round((fillM3 - cutM3) * 10) / 10,
  };
}

export function chainToSmoothPath(pts) {
  if (!pts || pts.length < 2) return '';
  if (pts.length === 2) {
    return `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)} L${pts[1][0].toFixed(1)},${pts[1][1].toFixed(1)}`;
  }
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2;
    const my = (pts[i][1] + pts[i + 1][1]) / 2;
    d += ` Q${pts[i][0].toFixed(1)},${pts[i][1].toFixed(1)} ${mx.toFixed(1)},${my.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L${last[0].toFixed(1)},${last[1].toFixed(1)}`;
  return d;
}

function buildLevelChains(grid, level) {
  const segments = [];
  for (let r = 0; r < TOPO_ROWS - 1; r++) {
    for (let c = 0; c < TOPO_COLS - 1; c++) {
      const z0 = grid[r * TOPO_COLS + c];
      const z1 = grid[r * TOPO_COLS + c + 1];
      const z2 = grid[(r + 1) * TOPO_COLS + c + 1];
      const z3 = grid[(r + 1) * TOPO_COLS + c];
      let code = 0;
      if (z0 >= level) code |= 8;
      if (z1 >= level) code |= 4;
      if (z2 >= level) code |= 2;
      if (z3 >= level) code |= 1;
      if (code === 0 || code === 15) continue;

      const x0 = c * TOPO_DX;
      const y0 = r * TOPO_DY;
      const interp = (za, zb) => {
        const diff = zb - za;
        return Math.abs(diff) < 1e-6 ? 0.5 : (level - za) / diff;
      };
      const top = [x0 + interp(z0, z1) * TOPO_DX, y0];
      const right = [x0 + TOPO_DX, y0 + interp(z1, z2) * TOPO_DY];
      const bottom = [x0 + interp(z3, z2) * TOPO_DX, y0 + TOPO_DY];
      const left = [x0, y0 + interp(z0, z3) * TOPO_DY];

      switch (code) {
        case 1: case 14: segments.push([left, bottom]); break;
        case 2: case 13: segments.push([bottom, right]); break;
        case 3: case 12: segments.push([left, right]); break;
        case 4: case 11: segments.push([top, right]); break;
        case 5: segments.push([left, top], [bottom, right]); break;
        case 6: case 9: segments.push([top, bottom]); break;
        case 7: case 8: segments.push([left, top]); break;
        case 10: segments.push([left, bottom], [top, right]); break;
      }
    }
  }

  const key = (p) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
  const adj = new Map();
  segments.forEach((seg, idx) => {
    const k0 = key(seg[0]);
    const k1 = key(seg[1]);
    if (!adj.has(k0)) adj.set(k0, []);
    if (!adj.has(k1)) adj.set(k1, []);
    adj.get(k0).push({ idx, pt: seg[1] });
    adj.get(k1).push({ idx, pt: seg[0] });
  });

  const used = new Uint8Array(segments.length);
  const chains = [];
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const chain = [segments[i][0], segments[i][1]];
    let cur = chain[chain.length - 1];
    while (true) {
      const next = (adj.get(key(cur)) || []).find((e) => !used[e.idx]);
      if (!next) break;
      used[next.idx] = 1;
      chain.push(next.pt);
      cur = next.pt;
    }
    cur = chain[0];
    while (true) {
      const next = (adj.get(key(cur)) || []).find((e) => !used[e.idx]);
      if (!next) break;
      used[next.idx] = 1;
      chain.unshift(next.pt);
      cur = next.pt;
    }
    chains.push(chain);
  }
  return chains;
}

export function computeContours(grid, step = 0.25) {
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] < minZ) minZ = grid[i];
    if (grid[i] > maxZ) maxZ = grid[i];
  }
  const safeStep = Math.max(0.1, Math.min(2, Number(step) || 0.25));
  const startL = Math.ceil(minZ / safeStep) * safeStep;
  const lines = [];
  const labels = [];

  for (let lvl = startL; lvl <= maxZ; lvl = Math.round((lvl + safeStep) * 1000) / 1000) {
    const isMajor = Math.abs(lvl * 2 - Math.round(lvl * 2)) < 0.02;
    const chains = buildLevelChains(grid, lvl);
    chains.forEach((ch, idx) => {
      if (ch.length < 3) return;
      lines.push({
        id: `c-${lvl}-${idx}`,
        level: lvl,
        isMajor,
        d: chainToSmoothPath(ch),
      });
      if (isMajor && ch.length >= 10) {
        const mid = ch[Math.floor(ch.length * 0.48)];
        if (mid[0] > 30 && mid[0] < 430 && mid[1] > 40 && mid[1] < 600) {
          labels.push({
            id: `cl-${lvl}-${idx}`,
            x: mid[0],
            y: mid[1],
            text: `${lvl.toFixed(1).replace('.', ',')} m`,
          });
        }
      }
    });
  }
  return { lines, labels, minZ, maxZ };
}

export function computeRunoffArrows(grid) {
  const arrows = [];
  for (let r = 8; r < TOPO_ROWS - 5; r += 5) {
    for (let c = 3; c < TOPO_COLS - 4; c += 5) {
      const dzdx = (grid[r * TOPO_COLS + c + 1] - grid[r * TOPO_COLS + c - 1]) / (2 * TOPO_DX);
      const dzdy = (grid[(r + 1) * TOPO_COLS + c] - grid[(r - 1) * TOPO_COLS + c]) / (2 * TOPO_DY);
      const mag = Math.hypot(dzdx, dzdy);
      if (mag < 0.0012) continue;
      const ux = -dzdx / mag;
      const uy = -dzdy / mag;
      const x = c * TOPO_DX;
      const y = r * TOPO_DY;
      const len = Math.min(18, 8 + mag * 1400);
      const x2 = x + ux * len;
      const y2 = y + uy * len;
      const ax1 = x2 - ux * 5 - uy * 3.5;
      const ay1 = y2 - uy * 5 + ux * 3.5;
      const ax2 = x2 - ux * 5 + uy * 3.5;
      const ay2 = y2 - uy * 5 - ux * 3.5;
      arrows.push({
        id: `fl-${r}-${c}`,
        d: `M${x.toFixed(1)},${y.toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)} M${ax1.toFixed(1)},${ay1.toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)} L${ax2.toFixed(1)},${ay2.toFixed(1)}`,
      });
    }
  }
  return arrows;
}

export function sampleSectionProfile(baseGrid, currentGrid, sectionLine, metersPerPx = 0.165, samples = 48) {
  const { ax, ay, bx, by } = sectionLine || { ax: 330, ay: 220, bx: 62, by: 510 };
  const basePts = [];
  const curPts = [];
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const x = ax + (bx - ax) * t;
    const y = ay + (by - ay) * t;
    const zb = sampleElevation(baseGrid, x, y);
    const zc = sampleElevation(currentGrid, x, y);
    basePts.push(zb);
    curPts.push(zc);
    minZ = Math.min(minZ, zb, zc);
    maxZ = Math.max(maxZ, zb, zc);
  }
  const lengthM = Math.hypot(bx - ax, by - ay) * metersPerPx;
  const deltaZ = curPts[0] - curPts[samples];
  const slopePct = lengthM > 0.1 ? Math.abs((deltaZ / lengthM) * 100) : 0;
  return {
    basePts,
    curPts,
    minZ: minZ - 0.35,
    maxZ: maxZ + 0.35,
    lengthM: Math.round(lengthM * 10) / 10,
    deltaZ: Math.round(deltaZ * 100) / 100,
    slopePct: Math.round(slopePct * 10) / 10,
  };
}

/**
 * Interroge gratuitement l'API publique IGN Géoplateforme RGE ALTI® 1m.
 * Si `geoBounds` (issu du Cadastre IGN) est fourni, échantillonne exactement l'emprise du canevas !
 */
export async function fetchIgnRgeAltiGrid(
  centerLat = 48.1173,
  centerLon = -1.6778,
  metersPerPx = 0.165,
  geoBounds = null
) {
  const sampleCols = 10;
  const sampleRows = 14;
  const coords = [];

  if (geoBounds && typeof geoBounds.minX === 'number') {
    for (let r = 0; r < sampleRows; r++) {
      const fy = r / (sampleRows - 1);
      const my = geoBounds.maxY - fy * (geoBounds.maxY - geoBounds.minY);
      for (let c = 0; c < sampleCols; c++) {
        const fx = c / (sampleCols - 1);
        const mx = geoBounds.minX + fx * (geoBounds.maxX - geoBounds.minX);
        const [lon, lat] = webMercatorToLonLat(mx, my);
        coords.push({ lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)) });
      }
    }
  } else {
    const widthM = CANVAS_W * metersPerPx;
    const heightM = CANVAS_H * metersPerPx;
    const degLatPerM = 1 / 111320;
    const degLonPerM = 1 / (111320 * Math.cos((centerLat * Math.PI) / 180));
    for (let r = 0; r < sampleRows; r++) {
      const dyM = (0.5 - r / (sampleRows - 1)) * heightM;
      const lat = centerLat + dyM * degLatPerM;
      for (let c = 0; c < sampleCols; c++) {
        const dxM = (c / (sampleCols - 1) - 0.5) * widthM;
        const lon = centerLon + dxM * degLonPerM;
        coords.push({ lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)) });
      }
    }
  }

  const elevations = [];
  const batchSize = 70;
  for (let i = 0; i < coords.length; i += batchSize) {
    const chunk = coords.slice(i, i + batchSize);
    const lons = chunk.map((p) => p.lon).join('|');
    const lats = chunk.map((p) => p.lat).join('|');
    const url = `https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json?lon=${lons}&lat=${lats}&resource=ign_rge_alti_wld&zonly=true`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`API IGN indisponible (${res.status})`);
    const data = await res.json();
    if (!Array.isArray(data.elevations)) throw new Error('Réponse IGN inattendue');
    elevations.push(...data.elevations.map((v) => (v > -999 ? Number(v) : null)));
  }

  const validVals = elevations.filter((v) => typeof v === 'number');
  if (validVals.length < 10) throw new Error('Données altimétriques IGN indisponibles à ces coordonnées.');
  const fallbackZ = validVals.reduce((a, b) => a + b, 0) / validVals.length;
  const coarse = elevations.map((v) => (typeof v === 'number' ? v : fallbackZ));

  const fine = new Array(TOPO_COLS * TOPO_ROWS);
  for (let r = 0; r < TOPO_ROWS; r++) {
    const gy = (r / (TOPO_ROWS - 1)) * (sampleRows - 1);
    const r0 = Math.floor(gy);
    const r1 = Math.min(sampleRows - 1, r0 + 1);
    const fy = gy - r0;
    for (let c = 0; c < TOPO_COLS; c++) {
      const gx = (c / (TOPO_COLS - 1)) * (sampleCols - 1);
      const c0 = Math.floor(gx);
      const c1 = Math.min(sampleCols - 1, c0 + 1);
      const fx = gx - c0;
      const z00 = coarse[r0 * sampleCols + c0];
      const z10 = coarse[r0 * sampleCols + c1];
      const z01 = coarse[r1 * sampleCols + c0];
      const z11 = coarse[r1 * sampleCols + c1];
      const val = (z00 * (1 - fx) + z10 * fx) * (1 - fy) + (z01 * (1 - fx) + z11 * fx) * fy;
      fine[r * TOPO_COLS + c] = Math.round(val * 100) / 100;
    }
  }
  return fine;
}

/**
 * Interroge gratuitement le Cadastre IGN (apicarto.ign.fr) et projette la parcelle
 * en Web Mercator EPSG:3857 EXACTEMENT aligné avec la vue aérienne IGN BD ORTHO® 20 cm !
 */
export async function fetchIgnCadastreParcel({ codeInsee = '', section = '', numero = '', lat = null, lon = null } = {}) {
  let url = '';
  if (section && numero) {
    const sec = section.trim().toUpperCase().padStart(2, '0');
    const num = numero.trim().padStart(4, '0');
    url = `https://apicarto.ign.fr/api/cadastre/parcelle?code_insee=${encodeURIComponent(codeInsee)}&section=${encodeURIComponent(sec)}&numero=${encodeURIComponent(num)}`;
  } else if (lat != null && lon != null) {
    const geom = encodeURIComponent(JSON.stringify({ type: 'Point', coordinates: [Number(lon), Number(lat)] }));
    url = `https://apicarto.ign.fr/api/cadastre/parcelle?geom=${geom}`;
  } else {
    throw new Error('Indiquez soit la section + numéro de parcelle, soit le GPS.');
  }

  const res = await fetch(url);
  if (!res.ok) throw new Error(`API Cadastre IGN indisponible (${res.status})`);
  const data = await res.json();
  const feature = data?.features?.[0];
  if (!feature || !feature.geometry) {
    throw new Error('Aucune parcelle cadastrale trouvée (vérifiez la section / le numéro).');
  }

  const props = feature.properties || {};
  const ring =
    feature.geometry.type === 'MultiPolygon'
      ? feature.geometry.coordinates?.[0]?.[0]
      : feature.geometry.coordinates?.[0];
  if (!Array.isArray(ring) || ring.length < 3) {
    throw new Error('Géométrie cadastrale incomplète.');
  }

  // Projection Web Mercator EPSG:3857 exacte (identique au flux IGN BD ORTHO WMS !)
  const mercPts = ring.map(([lo, la]) => {
    const [mx, my] = lonLatToWebMercator(lo, la);
    return { mx, my };
  });

  const pMinX = Math.min(...mercPts.map((p) => p.mx));
  const pMaxX = Math.max(...mercPts.map((p) => p.mx));
  const pMinY = Math.min(...mercPts.map((p) => p.my));
  const pMaxY = Math.max(...mercPts.map((p) => p.my));
  const cx = (pMinX + pMaxX) / 2;
  const cy = (pMinY + pMaxY) / 2;
  const [centerLon, centerLat] = webMercatorToLonLat(cx, cy);

  // Calcule la boîte Web Mercator du canevas 460 x 642 (marge de 18% autour de la parcelle pour voir l'étang et la rue !)
  const spanX = Math.max(20, (pMaxX - pMinX) * 1.38);
  const spanY = Math.max(20, (pMaxY - pMinY) * 1.38);
  const aspect = CANVAS_W / CANVAS_H;

  let boxW = spanX;
  let boxH = spanY;
  if (boxW / boxH > aspect) {
    boxH = boxW / aspect;
  } else {
    boxW = boxH * aspect;
  }

  const geoBounds = {
    minX: cx - boxW / 2,
    maxX: cx + boxW / 2,
    minY: cy - boxH / 2,
    maxY: cy + boxH / 2,
  };

  // Convertit chaque sommet en coordonnées SVG 460x642 exactement calées sur geoBounds
  const svgPoints = mercPts.slice(0, -1).map((p) => ({
    x: Number((((p.mx - geoBounds.minX) / boxW) * CANVAS_W).toFixed(1)),
    y: Number((((geoBounds.maxY - p.my) / boxH) * CANVAS_H).toFixed(1)),
  }));

  // Facteur d'échelle réel au sol (Web Mercator distord de 1/cos(lat))
  const trueGroundWidthM = boxW * Math.cos((centerLat * Math.PI) / 180);
  const metersPerPx = trueGroundWidthM / CANVAS_W;

  return {
    parcelRef: `${props.section || section} ${props.numero || numero}`.trim(),
    commune: props.nom_com || 'Ma Commune',
    contenanceM2: Number(props.contenance) || Math.round(trueGroundWidthM * trueGroundWidthM * 0.5),
    centerLat: Number(centerLat.toFixed(6)),
    centerLon: Number(centerLon.toFixed(6)),
    metersPerPx,
    geoBounds,
    orthoUrl: buildIgnOrthoWmsUrl(geoBounds, 920, 1284),
    points: svgPoints,
  };
}
