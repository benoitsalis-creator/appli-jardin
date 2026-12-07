import React, { useEffect, useRef, useState } from 'react';
import { Download, RotateCw, X } from 'lucide-react';
import { HOUSE_3D_MODEL } from '../data/houseModel3d';
import { CANVAS_H, CANVAS_W, computeContours, sampleElevation } from '../engine/topoEngine';

// Palette matériaux de votre maison :
// 0=bardage bois, 1=toit ardoise, 2=terrasse bois, 3=vitrage/jardin d'hiver, 4=menuiseries noires, 5=pergola
const HOUSE_MAT_RGB = [
  [196, 151, 102],
  [66, 76, 88],
  [214, 174, 126],
  [146, 194, 206],
  [38, 41, 45],
  [148, 108, 68],
];

// Grappes 3D pré-calculées (dx, dy, dz, rayon relatif) pour des houppiers en vrai volume 3D
const TREE_LOBES_BROAD = [
  { dx: 0.0, dy: 0.0, dz: 0.28, sr: 0.62, tone: 'top' },
  { dx: -0.44, dy: -0.25, dz: 0.02, sr: 0.56, tone: 'mid' },
  { dx: 0.46, dy: -0.18, dz: 0.05, sr: 0.55, tone: 'light' },
  { dx: -0.22, dy: 0.44, dz: -0.02, sr: 0.54, tone: 'mid' },
  { dx: 0.32, dy: 0.36, dz: -0.06, sr: 0.52, tone: 'dark' },
  { dx: 0.0, dy: -0.46, dz: -0.08, sr: 0.52, tone: 'light' },
  { dx: 0.0, dy: 0.0, dz: -0.16, sr: 0.58, tone: 'dark' },
];

const TREE_LOBES_FRUIT = [
  { dx: 0.0, dy: 0.0, dz: 0.26, sr: 0.6, tone: 'top' },
  { dx: -0.4, dy: -0.2, dz: 0.0, sr: 0.54, tone: 'light' },
  { dx: 0.42, dy: -0.15, dz: 0.02, sr: 0.52, tone: 'mid' },
  { dx: 0.05, dy: 0.4, dz: -0.04, sr: 0.52, tone: 'dark' },
  { dx: -0.18, dy: 0.22, dz: -0.14, sr: 0.5, tone: 'dark' },
];

function pointInPolygon(x, y, poly) {
  if (!poly || poly.length < 3) return true;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export default function AxonoViewModal({
  currentGrid,
  parcelOutline,
  displayedZones,
  displayedTopoMods,
  metersPerPx = 0.165,
  onClose,
}) {
  const canvasRef = useRef(null);
  const dragRef = useRef(null);
  // yawDeg = 0 -> caméra au Sud regardant vers le Nord (identique au plan 2D, sans aucune inversion !)
  const [yawDeg, setYawDeg] = useState(28);
  const [pitchDeg, setPitchDeg] = useState(34);
  const [reliefScale, setReliefScale] = useState(1.6);
  const [zoom, setZoom] = useState(1.12);
  const [mature10y, setMature10y] = useState(false);
  const [showHouse3d, setShowHouse3d] = useState(true);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = canvas.clientWidth || 760;
    const cssH = canvas.clientHeight || 480;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Fond ciel / papier naturel doux
    const bgGrad = ctx.createLinearGradient(0, 0, 0, cssH);
    bgGrad.addColorStop(0, '#EEF3EC');
    bgGrad.addColorStop(1, '#F5F1E7');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, cssW, cssH);

    const worldW = CANVAS_W * metersPerPx;
    const worldH = CANVAS_H * metersPerPx;
    const halfW = worldW / 2;
    const halfH = worldH / 2;

    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < currentGrid.length; i++) {
      if (currentGrid[i] < minZ) minZ = currentGrid[i];
      if (currentGrid[i] > maxZ) maxZ = currentGrid[i];
    }
    const baseZ = Number.isFinite(minZ) ? minZ : 76;
    const spanZ = Math.max(1.2, (Number.isFinite(maxZ) ? maxZ : 80) - baseZ);

    const yaw = (yawDeg * Math.PI) / 180;
    const pitch = (pitchDeg * Math.PI) / 180;
    const cyaw = Math.cos(yaw);
    const syaw = Math.sin(yaw);
    const spitch = Math.sin(pitch);
    const cpitch = Math.cos(pitch);

    const baseScale = (Math.min(cssW, cssH) / Math.max(worldW, worldH)) * 1.12 * zoom;
    const ox = cssW / 2;
    const oy = cssH * 0.56;

    // Projection axonométrique directe (repère main droite : +X=Est, +Y=Nord, +Z=Haut)
    // À yaw=0° : Est à droite, Nord en haut (arrière-plan), Sud en bas (premier plan) -> 100% fidèle au plan 2D !
    const project = (wx, wy, wz) => {
      const camX = wx * cyaw + wy * syaw;
      const camY = -wx * syaw + wy * cyaw; // +camY = vers le fond (loin), -camY = vers la caméra (proche)
      const sx = ox + camX * baseScale;
      const sy = oy - (camY * spitch + wz * cpitch) * baseScale;
      return { sx, sy, depth: -camY };
    };

    const svgToWorldXY = (sx, sy) => ({
      wx: sx * metersPerPx - halfW,
      wy: halfH - sy * metersPerPx, // Nord vers +Y
    });

    const terrainHeightAtSvg = (sx, sy) => {
      const z = sampleElevation(currentGrid, sx, sy);
      return (z - baseZ) * reliefScale;
    };

    // =========================================================================
    // 1. Maillage topographique 3D en VERT PRAIRIE / JARDIN (relief ombré)
    // =========================================================================
    const cols = 38;
    const rows = 50;
    const cells = [];
    for (let r = 0; r < rows; r++) {
      const sy0 = (r / rows) * CANVAS_H;
      const sy1 = ((r + 1) / rows) * CANVAS_H;
      for (let c = 0; c < cols; c++) {
        const sx0 = (c / cols) * CANVAS_W;
        const sx1 = ((c + 1) / cols) * CANVAS_W;
        const cxSvg = (sx0 + sx1) / 2;
        const cySvg = (sy0 + sy1) / 2;
        const inside = pointInPolygon(cxSvg, cySvg, parcelOutline);

        const p00 = svgToWorldXY(sx0, sy0);
        const p10 = svgToWorldXY(sx1, sy0);
        const p11 = svgToWorldXY(sx1, sy1);
        const p01 = svgToWorldXY(sx0, sy1);

        const z00 = terrainHeightAtSvg(sx0, sy0);
        const z10 = terrainHeightAtSvg(sx1, sy0);
        const z11 = terrainHeightAtSvg(sx1, sy1);
        const z01 = terrainHeightAtSvg(sx0, sy1);

        const q0 = project(p00.wx, p00.wy, z00);
        const q1 = project(p10.wx, p10.wy, z10);
        const q2 = project(p11.wx, p11.wy, z11);
        const q3 = project(p01.wx, p01.wy, z01);

        const avgZ = (sampleElevation(currentGrid, cxSvg, cySvg) - baseZ) / spanZ;
        const slopeX = (z10 - z00) / (worldW / cols + 0.01);
        const slopeY = (z01 - z00) / (worldH / rows + 0.01);
        const shade = Math.max(0.8, Math.min(1.14, 0.98 - slopeX * 0.2 + slopeY * 0.18));

        // Verts naturels : prairie lumineuse en haut, vert jardin frais au centre, vert profond humide en bas
        let rgb = inside
          ? avgZ > 0.66
            ? [144, 184, 114]
            : avgZ > 0.34
            ? [112, 162, 102]
            : [88, 142, 98]
          : [176, 199, 156];
        rgb = rgb.map((v) => Math.min(255, Math.round(v * shade)));

        cells.push({
          depth: (q0.depth + q1.depth + q2.depth + q3.depth) / 4,
          pts: [q0, q1, q2, q3],
          fill: `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`,
          stroke: inside ? 'rgba(38,72,48,0.1)' : 'rgba(65,98,68,0.08)',
        });
      }
    }
    cells.sort((a, b) => a.depth - b.depth);
    for (const cell of cells) {
      ctx.beginPath();
      ctx.moveTo(cell.pts[0].sx, cell.pts[0].sy);
      ctx.lineTo(cell.pts[1].sx, cell.pts[1].sy);
      ctx.lineTo(cell.pts[2].sx, cell.pts[2].sy);
      ctx.lineTo(cell.pts[3].sx, cell.pts[3].sy);
      ctx.closePath();
      ctx.fillStyle = cell.fill;
      ctx.fill();
      ctx.strokeStyle = cell.stroke;
      ctx.lineWidth = 0.45;
      ctx.stroke();
    }

    // Courbes de niveau fines drapées sur le terrain vert
    const contourData = computeContours(currentGrid, 0.5);
    ctx.save();
    for (const ln of contourData.lines || []) {
      const nums = ln.d.match(/-?\d+(?:\.\d+)?/g);
      if (!nums || nums.length < 4) continue;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < nums.length - 1; i += 2) {
        const px = parseFloat(nums[i]);
        const py = parseFloat(nums[i + 1]);
        if (!pointInPolygon(px, py, parcelOutline)) {
          started = false;
          continue;
        }
        const { wx, wy } = svgToWorldXY(px, py);
        const pr = project(wx, wy, terrainHeightAtSvg(px, py) + 0.06);
        if (!started) {
          ctx.moveTo(pr.sx, pr.sy);
          started = true;
        } else {
          ctx.lineTo(pr.sx, pr.sy);
        }
      }
      ctx.strokeStyle = ln.isMajor ? 'rgba(34, 66, 46, 0.42)' : 'rgba(48, 86, 58, 0.22)';
      ctx.lineWidth = ln.isMajor ? 1.15 : 0.65;
      ctx.stroke();
    }
    ctx.restore();

    // Contour parcellaire drapé en 3D sur le terrain
    if (parcelOutline?.length >= 3) {
      ctx.beginPath();
      parcelOutline.forEach((pt, idx) => {
        const { wx, wy } = svgToWorldXY(pt.x, pt.y);
        const p = project(wx, wy, terrainHeightAtSvg(pt.x, pt.y) + 0.14);
        if (idx === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      ctx.closePath();
      ctx.strokeStyle = '#1E3D2D';
      ctx.lineWidth = 2.1;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Noues & mares topo en bleu eau sur le relief
    for (const m of displayedTopoMods || []) {
      if (m.type === 'swale' && m.points?.length >= 2) {
        ctx.beginPath();
        m.points.forEach((pt, idx) => {
          const { wx, wy } = svgToWorldXY(pt.x, pt.y);
          const p = project(wx, wy, terrainHeightAtSvg(pt.x, pt.y) + 0.16);
          if (idx === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        });
        ctx.strokeStyle = 'rgba(31, 92, 102, 0.78)';
        ctx.lineWidth = 4.5;
        ctx.lineCap = 'round';
        ctx.stroke();
      } else if (m.type === 'pond') {
        const { wx, wy } = svgToWorldXY(m.x, m.y);
        const radM = (m.radius || 26) * metersPerPx * 0.7;
        const z = terrainHeightAtSvg(m.x, m.y) + 0.08;
        ctx.beginPath();
        for (let i = 0; i <= 20; i++) {
          const a = (i / 20) * Math.PI * 2;
          const p = project(wx + Math.cos(a) * radM, wy + Math.sin(a) * radM * 0.78, z);
          if (i === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.closePath();
        ctx.fillStyle = 'rgba(31, 108, 120, 0.76)';
        ctx.fill();
        ctx.strokeStyle = '#143D44';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    // =========================================================================
    // 2. Collecte de tous les volumes 3D (Maison 3D, Zones, Arbres en volume 3D)
    // =========================================================================
    const drawables = [];

    for (const z of displayedZones || []) {
      // 2a. Vraie Maison 3D
      if (z.type === 'building') {
        const cx = z.x + z.w / 2;
        const cy = z.y + z.h / 2;
        const { wx: hwx, wy: hwy } = svgToWorldXY(cx, cy);
        const groundZ = terrainHeightAtSvg(cx, cy);
        const rotRad = -((z.rotation || 0) * Math.PI) / 180;
        const cr = Math.cos(rotRad);
        const sr = Math.sin(rotRad);

        if (showHouse3d && HOUSE_3D_MODEL?.faces?.length > 0) {
          const verts = HOUSE_3D_MODEL.vertices;
          for (const [cid, idxs] of HOUSE_3D_MODEL.faces) {
            const worldPts = idxs.map((vi) => {
              const [lx, ly, lz] = verts[vi];
              const rx = lx * cr - ly * sr;
              const ry = lx * sr + ly * cr;
              return [hwx + rx, hwy + ry, groundZ + lz];
            });
            const p0 = worldPts[0];
            const p1 = worldPts[1];
            const p2 = worldPts[2];
            const nx = (p1[1] - p0[1]) * (p2[2] - p0[2]) - (p1[2] - p0[2]) * (p2[1] - p0[1]);
            const ny = (p1[2] - p0[2]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[2] - p0[2]);
            const nz = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
            const mag = Math.hypot(nx, ny, nz) || 1;
            const dot = Math.abs((nx * 0.45 - ny * 0.4 + nz * 0.8) / mag);
            const shade = 0.72 + 0.34 * dot;
            const baseCol = HOUSE_MAT_RGB[cid] || HOUSE_MAT_RGB[0];
            const alpha = cid === 3 ? 0.58 : 0.99;
            const fill = `rgba(${Math.min(255, Math.round(baseCol[0] * shade))},${Math.min(
              255,
              Math.round(baseCol[1] * shade)
            )},${Math.min(255, Math.round(baseCol[2] * shade))},${alpha})`;

            const projPts = worldPts.map(([x, y, zz]) => project(x, y, zz));
            const avgDepth = projPts.reduce((s, p) => s + p.depth, 0) / projPts.length;
            const avgH = worldPts.reduce((s, p) => s + p[2], 0) / worldPts.length;
            drawables.push({
              depth: avgDepth + avgH * 0.04,
              draw: () => {
                ctx.beginPath();
                projPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy)));
                ctx.closePath();
                ctx.fillStyle = fill;
                ctx.fill();
                ctx.strokeStyle = fill;
                ctx.lineWidth = 0.45;
                ctx.stroke();
              },
            });
          }
        }
        continue;
      }

      // 2b. Polygones (mare voisine, haies extrudées en 3D, poche verger, massifs)
      if (z.shape === 'polygon' && z.points?.length >= 3) {
        const isPond = z.type === 'context_pond';
        const isHedge = z.type === 'hedge';
        const hM = isHedge ? (mature10y ? 3.2 : 1.5) : isPond ? 0.04 : 0.14;
        const ptsWorld = z.points.map((pt) => {
          const { wx, wy } = svgToWorldXY(pt.x, pt.y);
          return { wx, wy, gz: terrainHeightAtSvg(pt.x, pt.y) };
        });
        const avgD =
          ptsWorld.reduce((s, p) => s + project(p.wx, p.wy, p.gz).depth, 0) / ptsWorld.length;
        drawables.push({
          depth: avgD,
          draw: () => {
            const botPts = ptsWorld.map((p) => project(p.wx, p.wy, p.gz));
            const topPts = ptsWorld.map((p) => project(p.wx, p.wy, p.gz + hM));
            if (isHedge) {
              for (let i = 0; i < ptsWorld.length; i++) {
                const j = (i + 1) % ptsWorld.length;
                ctx.beginPath();
                ctx.moveTo(botPts[i].sx, botPts[i].sy);
                ctx.lineTo(botPts[j].sx, botPts[j].sy);
                ctx.lineTo(topPts[j].sx, topPts[j].sy);
                ctx.lineTo(topPts[i].sx, topPts[i].sy);
                ctx.closePath();
                ctx.fillStyle = 'rgba(36, 72, 52, 0.72)';
                ctx.fill();
              }
            }
            ctx.beginPath();
            topPts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy)));
            ctx.closePath();
            ctx.fillStyle = isPond
              ? 'rgba(31, 108, 122, 0.8)'
              : isHedge
              ? 'rgba(54, 102, 68, 0.88)'
              : z.type === 'orchard'
              ? 'rgba(200, 165, 89, 0.25)'
              : 'rgba(199, 92, 48, 0.45)';
            ctx.fill();
            ctx.strokeStyle = isPond ? '#143D44' : '#244232';
            ctx.lineWidth = 1;
            ctx.stroke();
          },
        });
        continue;
      }

      // 2c. Rectangles extrudés en 3D (planches potager, serre, pergola, carré enfants, station eau)
      if (z.shape === 'rect') {
        const cx = z.x + z.w / 2;
        const cy = z.y + z.h / 2;
        const { wx, wy } = svgToWorldXY(cx, cy);
        const gz = terrainHeightAtSvg(cx, cy);
        const wm = z.w * metersPerPx;
        const hm = z.h * metersPerPx;
        const rad = -((z.rotation || 0) * Math.PI) / 180;
        const cr = Math.cos(rad);
        const sr = Math.sin(rad);
        const boxH =
          z.type === 'greenhouse'
            ? 2.4
            : z.type === 'pergola'
            ? 2.5
            : z.type === 'water'
            ? 1.5
            : 0.35;

        const corners = [
          [-wm / 2, -hm / 2],
          [wm / 2, -hm / 2],
          [wm / 2, hm / 2],
          [-wm / 2, hm / 2],
        ].map(([lx, ly]) => [wx + lx * cr - ly * sr, wy + lx * sr + ly * cr]);

        const centerP = project(wx, wy, gz + boxH * 0.5);
        drawables.push({
          depth: centerP.depth,
          draw: () => {
            const bot = corners.map(([x, y]) => project(x, y, gz));
            const top = corners.map(([x, y]) => project(x, y, gz + boxH));
            const fillTop =
              z.type === 'greenhouse'
                ? 'rgba(155, 200, 210, 0.68)'
                : z.type === 'kids'
                ? 'rgba(229, 169, 56, 0.86)'
                : z.type === 'water'
                ? 'rgba(31, 92, 102, 0.8)'
                : z.type === 'pergola'
                ? 'rgba(109, 138, 115, 0.72)'
                : 'rgba(130, 96, 62, 0.88)';
            const fillSide =
              z.type === 'greenhouse'
                ? 'rgba(120, 175, 190, 0.45)'
                : z.type === 'kids'
                ? 'rgba(184, 132, 34, 0.88)'
                : 'rgba(84, 60, 38, 0.84)';

            for (let i = 0; i < 4; i++) {
              const j = (i + 1) % 4;
              ctx.beginPath();
              ctx.moveTo(bot[i].sx, bot[i].sy);
              ctx.lineTo(bot[j].sx, bot[j].sy);
              ctx.lineTo(top[j].sx, top[j].sy);
              ctx.lineTo(top[i].sx, top[i].sy);
              ctx.closePath();
              ctx.fillStyle = fillSide;
              ctx.fill();
            }
            ctx.beginPath();
            top.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy)));
            ctx.closePath();
            ctx.fillStyle = fillTop;
            ctx.fill();
            ctx.strokeStyle = '#2C2A29';
            ctx.lineWidth = 0.7;
            ctx.stroke();
          },
        });
        continue;
      }

      // 2d. ARBRES EN VRAI VOLUME 3D (ombre portée + tronc fuselé & branches + grappes de houppier 3D sphériques triées en profondeur !)
      if (z.shape === 'circle') {
        const { wx, wy } = svgToWorldXY(z.x, z.y);
        const gz = terrainHeightAtSvg(z.x, z.y);
        const isExisting = z.type === 'existing_tree';
        const isGuild = z.type === 'guild';
        const isPlay = z.type === 'play';

        const radM = Math.max(
          0.9,
          (mature10y && !isExisting ? z.adultR || z.r : z.r || 10) * metersPerPx
        );
        const heightM = isExisting
          ? Math.max(2.5, z.heightM || radM * 2.4)
          : isPlay
          ? 2.6
          : mature10y
          ? z.stratum === 'canopee'
            ? 11.5
            : 5.8
          : z.stratum === 'canopee'
          ? 4.2
          : 2.6;

        const trunkTopZ = gz + heightM * (isPlay ? 0.35 : 0.48);
        const crownCenterZ = gz + heightM * (isPlay ? 0.52 : 0.68);
        const crownVertR = Math.max(radM * 0.65, heightM * 0.34);

        // Ombre portée douce au sol vers le Nord-Est
        const shadowCenter = project(wx + heightM * 0.18, wy + heightM * 0.16, gz + 0.05);
        const shadowRx = Math.max(4, radM * baseScale * 0.95);
        const shadowRy = Math.max(2.5, shadowRx * spitch * 0.95);
        drawables.push({
          depth: shadowCenter.depth - 0.8,
          draw: () => {
            ctx.beginPath();
            ctx.ellipse(shadowCenter.sx, shadowCenter.sy, shadowRx, shadowRy, 0, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(24, 48, 30, 0.2)';
            ctx.fill();
          },
        });

        // Tronc 3D fuselé + 3 branches charpentières
        const baseP = project(wx, wy, gz);
        const topTrunkP = project(wx, wy, trunkTopZ);
        const b1 = project(wx - radM * 0.28, wy - radM * 0.18, crownCenterZ);
        const b2 = project(wx + radM * 0.3, wy - radM * 0.1, crownCenterZ + crownVertR * 0.1);
        const b3 = project(wx + radM * 0.04, wy + radM * 0.28, crownCenterZ);
        const trunkW = Math.max(2, Math.min(7, radM * baseScale * 0.22));

        drawables.push({
          depth: baseP.depth - 0.02,
          draw: () => {
            // Tronc principal fuselé
            ctx.beginPath();
            ctx.moveTo(baseP.sx - trunkW * 0.55, baseP.sy);
            ctx.lineTo(baseP.sx + trunkW * 0.55, baseP.sy);
            ctx.lineTo(topTrunkP.sx + trunkW * 0.28, topTrunkP.sy);
            ctx.lineTo(topTrunkP.sx - trunkW * 0.28, topTrunkP.sy);
            ctx.closePath();
            ctx.fillStyle = '#5D4126';
            ctx.fill();
            ctx.strokeStyle = '#3B2816';
            ctx.lineWidth = 0.7;
            ctx.stroke();

            // Charpentières
            ctx.beginPath();
            ctx.moveTo(topTrunkP.sx, topTrunkP.sy);
            ctx.lineTo(b1.sx, b1.sy);
            ctx.moveTo(topTrunkP.sx, topTrunkP.sy);
            ctx.lineTo(b2.sx, b2.sy);
            ctx.moveTo(topTrunkP.sx, topTrunkP.sy);
            ctx.lineTo(b3.sx, b3.sy);
            ctx.strokeStyle = '#5D4126';
            ctx.lineWidth = Math.max(1.2, trunkW * 0.4);
            ctx.lineCap = 'round';
            ctx.stroke();
          },
        });

        // Grappes de feuillage 3D sphériques (chaque lobe est projeté en 3D et trié individuellement !)
        const palette = isExisting
          ? {
              dark: ['#1F4632', '#173425'],
              mid: ['#2E6444', '#224C34'],
              light: ['#468256', '#336542'],
              top: ['#5E9B66', '#3C724A'],
            }
          : isPlay
          ? {
              dark: ['#947228', '#6B511B'],
              mid: ['#C29A3B', '#8E6E24'],
              light: ['#DFB44E', '#A8842E'],
              top: ['#ECC86B', '#B89238'],
            }
          : isGuild
          ? {
              dark: ['#346342', '#24472F'],
              mid: ['#4E8454', '#38633E'],
              light: ['#72A663', '#4E7A45'],
              top: ['#94BE72', '#648F52'],
            }
          : {
              dark: ['#27523A', '#1B3B29'],
              mid: ['#3C7450', '#2B573C'],
              light: ['#579264', '#3D6E49'],
              top: ['#74AE78', '#4F8457'],
            };

        const lobes = isExisting || z.stratum === 'canopee' ? TREE_LOBES_BROAD : TREE_LOBES_FRUIT;
        lobes.forEach((lb, lIdx) => {
          const lx = wx + lb.dx * radM;
          const ly = wy + lb.dy * radM;
          const lz = crownCenterZ + lb.dz * crownVertR;
          const lp = project(lx, ly, lz);
          const puffR = Math.max(3.5, radM * lb.sr * baseScale * 0.96);
          const puffRy = Math.max(3.2, puffR * (0.86 + 0.14 * cpitch));
          const [cFill, cStroke] = palette[lb.tone] || palette.mid;

          drawables.push({
            depth: lp.depth + (lz - gz) * 0.04,
            draw: () => {
              // Dégradé radial sphérique 3D (volume éclairé depuis haut-gauche)
              const g = ctx.createRadialGradient(
                lp.sx - puffR * 0.3,
                lp.sy - puffRy * 0.32,
                puffR * 0.1,
                lp.sx,
                lp.sy,
                puffR
              );
              g.addColorStop(0, palette.top[0]);
              g.addColorStop(0.55, cFill);
              g.addColorStop(1, cStroke);

              ctx.beginPath();
              ctx.ellipse(lp.sx, lp.sy, puffR, puffRy, 0, 0, Math.PI * 2);
              ctx.fillStyle = g;
              ctx.fill();
              ctx.strokeStyle = 'rgba(24, 46, 32, 0.35)';
              ctx.lineWidth = 0.65;
              ctx.stroke();

              // Petites touches de fruits dorés/terracotta sur les guildes fruitières !
              if (isGuild && (lIdx === 0 || lIdx === 1 || lIdx === 2) && puffR > 5) {
                ctx.beginPath();
                ctx.arc(lp.sx + puffR * 0.22, lp.sy - puffRy * 0.12, Math.max(1.4, puffR * 0.12), 0, Math.PI * 2);
                ctx.fillStyle = lIdx === 0 ? '#E5A938' : '#C75C30';
                ctx.fill();
              }
            },
          });
        });
      }
    }

    drawables.sort((a, b) => a.depth - b.depth);
    for (const d of drawables) d.draw();

    // Boussole fidèle au Nord en haut à droite
    const compX = cssW - 44;
    const compY = 44;
    ctx.save();
    ctx.translate(compX, compY);
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(250, 247, 242, 0.92)';
    ctx.fill();
    ctx.strokeStyle = '#C5A467';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // Vecteur Nord (+wy) dans la projection directe : camX = +syaw, camY = +cyaw -> sy = -cyaw*spitch
    const nx = syaw * 13;
    const ny = -cyaw * Math.max(0.45, spitch) * 13;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(nx, ny);
    ctx.strokeStyle = '#2B4C3F';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.fillStyle = '#2B4C3F';
    ctx.font = 'bold 10px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', nx * 1.48, ny * 1.48 + 3);
    ctx.restore();
  }, [currentGrid, parcelOutline, displayedZones, displayedTopoMods, metersPerPx, yawDeg, pitchDeg, reliefScale, zoom, mature10y, showHouse3d]);

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `axono-mon-jardin-${mature10y ? '10ans' : 'actuel'}.png`;
    a.click();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-sheet stack"
        style={{ maxWidth: 920, gap: 12 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row-between">
          <div>
            <span className="badge badge-gold">🧊 MAQUETTE AXONOMÉTRIQUE 2,5D (HORS-LIGNE)</span>
            <h2 className="serif" style={{ margin: '5px 0 0', color: 'var(--primary)' }}>
              Vue en volume — Relief vert, Maison 3D &amp; Arbres en volume
            </h2>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn btn-sm" onClick={handleDownloadPng}>
              <Download size={14} /> PNG
            </button>
            <button className="icon-btn" onClick={onClose} aria-label="Fermer">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Barre de réglages caméra & projection 10 ans */}
        <div className="card-warm row-between" style={{ padding: 10, gap: 10 }}>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn btn-sm" onClick={() => setYawDeg(28)}>Depuis Sud-Ouest</button>
            <button className="btn btn-sm" onClick={() => setYawDeg(330)}>Depuis Sud-Est</button>
            <button className="btn btn-sm" onClick={() => setYawDeg(210)}>Depuis Nord-Est</button>
            <button className="btn btn-sm" onClick={() => setYawDeg(145)}>Depuis Nord-Ouest</button>
            <button
              className={`btn btn-sm ${mature10y ? 'btn-primary' : ''}`}
              onClick={() => setMature10y((v) => !v)}
            >
              {mature10y ? '🌳 Projection +10 ans' : '🌱 Aujourd’hui'}
            </button>
            <label className="row" style={{ fontSize: '0.78rem', cursor: 'pointer', gap: 4 }}>
              <input type="checkbox" checked={showHouse3d} onChange={(e) => setShowHouse3d(e.target.checked)} />
              Maison 3D
            </label>
          </div>

          <div className="row" style={{ gap: 10, fontSize: '0.78rem', color: 'var(--muted)' }}>
            <label className="row" style={{ gap: 4 }}>
              <RotateCw size={13} /> Angle : {Math.round(((yawDeg % 360) + 360) % 360)}°
              <input
                type="range"
                min="0"
                max="360"
                value={((yawDeg % 360) + 360) % 360}
                onChange={(e) => setYawDeg(Number(e.target.value))}
                style={{ width: 78, accentColor: 'var(--primary)' }}
              />
            </label>
            <label className="row" style={{ gap: 4 }}>
              Relief ×{reliefScale.toFixed(1)}
              <input
                type="range"
                min="0.6"
                max="3.2"
                step="0.2"
                value={reliefScale}
                onChange={(e) => setReliefScale(Number(e.target.value))}
                style={{ width: 64, accentColor: 'var(--secondary)' }}
              />
            </label>
            <label className="row" style={{ gap: 4 }}>
              Zoom
              <input
                type="range"
                min="0.7"
                max="2.2"
                step="0.1"
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                style={{ width: 64, accentColor: 'var(--primary)' }}
              />
            </label>
          </div>
        </div>

        {/* Canvas interactif : glisser au doigt ou à la souris pour tourner librement ! */}
        <div
          style={{
            position: 'relative',
            borderRadius: 14,
            overflow: 'hidden',
            border: '1.5px solid var(--brass)',
            background: '#EEF3EC',
          }}
        >
          <canvas
            ref={canvasRef}
            style={{ width: '100%', height: 460, display: 'block', cursor: 'grab', touchAction: 'none' }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture?.(e.pointerId);
              dragRef.current = { x: e.clientX, y: e.clientY, yaw: yawDeg, pitch: pitchDeg };
            }}
            onPointerMove={(e) => {
              if (!dragRef.current) return;
              const dx = e.clientX - dragRef.current.x;
              const dy = e.clientY - dragRef.current.y;
              setYawDeg((dragRef.current.yaw - dx * 0.55 + 360) % 360);
              setPitchDeg(Math.max(14, Math.min(68, dragRef.current.pitch + dy * 0.25)));
            }}
            onPointerUp={() => {
              dragRef.current = null;
            }}
            onPointerCancel={() => {
              dragRef.current = null;
            }}
          />
          <div
            style={{
              position: 'absolute',
              bottom: 10,
              left: 10,
              background: 'rgba(250, 247, 242, 0.92)',
              border: '1px solid var(--border)',
              borderRadius: 999,
              padding: '4px 10px',
              fontSize: '0.74rem',
              color: 'var(--muted)',
              pointerEvents: 'none',
            }}
          >
            👆 Glissez sur la maquette pour tourner à 360° · Orientation fidèle au plan 2D (Est à droite, Nord en haut).
          </div>
        </div>
      </div>
    </div>
  );
}
