import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  CheckCheck,
  Compass,
  Copy,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FolderPlus,
  Grid,
  Hand,
  Image as ImageIcon,
  Layers,
  Lock,
  MapPin,
  Maximize2,
  Mountain,
  Palette,
  Plus,
  Printer,
  Redo2,
  RotateCcw,
  Satellite,
  Search,
  Sprout,
  Trash2,
  Trees,
  Undo2,
  Unlock,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import defaultTerrainImg from '../assets/terrain_defaut.webp';
import { ZONE_TYPES } from '../data/initialState';
import { PROJECT_STATUSES } from '../engine/reminderEngine';
import { detectExistingTreesFromLidar } from '../engine/lidarEngine';
import {
  applyTopoMods,
  buildBaseElevationGrid,
  CANVAS_H,
  CANVAS_W,
  chainToSmoothPath,
  computeContours,
  computeCutFillStats,
  computeRunoffArrows,
  fetchIgnCadastreParcel,
  fetchIgnOrthoDataUrl,
  fetchIgnRgeAltiGrid,
  lonLatToWebMercator,
  sampleElevation,
  sampleSectionProfile,
  TOPO_COLS,
  TOPO_DX,
  TOPO_DY,
  TOPO_ROWS,
} from '../engine/topoEngine';
import { getZoneHealthStatus } from '../engine/rotationEngine';
import { CompassRose, House2dFootprint, OrganicTreeCanopy } from '../components/BotanicalArtwork';
import AxonoViewModal from '../components/AxonoViewModal';
import ZoneDetailModal from '../components/ZoneDetailModal';
import { compressImageFile, getPhotoLocal, putPhotoLocal } from '../storage/photoStore';

const TOOL_GROUPS = [
  {
    id: 'nav',
    label: 'Navigation & Mesure',
    tools: [
      { id: 'select', label: 'Sélectionner / Pivoter', emoji: '👆' },
      { id: 'pan', label: 'Déplacer carte', emoji: '✋' },
      { id: 'measure', label: 'Mesurer m / m² / %', emoji: '📐' },
      { id: 'calibrate', label: 'Calibrer 2 clics', emoji: '📏' },
    ],
  },
  {
    id: 'potager',
    label: '🥕 Potager & Structure',
    tools: [
      { id: 'draw_bed', label: 'Planche Potager', emoji: '📐' },
      { id: 'draw_greenhouse', label: 'Serre / Châssis', emoji: '🏡' },
      { id: 'draw_water', label: 'Station 3-en-1 Eau', emoji: '💧' },
      { id: 'draw_polygon', label: 'Massif / Allée libre', emoji: '✏️' },
    ],
  },
  {
    id: 'foret',
    label: '🌳 Forêt & Verger',
    tools: [
      { id: 'draw_orchard', label: 'Poche Verger (multi-arbres)', emoji: '🍏' },
      { id: 'draw_guild', label: 'Guilde fruitière', emoji: '🍎' },
      { id: 'draw_tree', label: 'Grand arbre canopée', emoji: '🌳' },
      { id: 'draw_pergola', label: 'Pergola comestible', emoji: '🍇' },
      { id: 'draw_hedge', label: 'Haie champêtre (libre)', emoji: '🌿' },
    ],
  },
  {
    id: 'jeux',
    label: '🧒 Jeux & Famille',
    tools: [
      { id: 'draw_kids', label: 'Carré les enfants', emoji: '⭐' },
      { id: 'draw_play', label: 'Arche / Cabane saule', emoji: '🎪' },
    ],
  },
  {
    id: 'contexte',
    label: '🌲 Contexte & Abords',
    tools: [
      { id: 'draw_context_pond', label: 'Mare / Étang voisin', emoji: '💧' },
      { id: 'draw_existing_tree', label: 'Arbre existant (manuel)', emoji: '🌲' },
    ],
  },
  {
    id: 'topo',
    label: '⛰️ Modelage Topo & Eau',
    isTopo: true,
    tools: [
      { id: 'topo_swale', label: 'Noue (Swale)', emoji: '🌊' },
      { id: 'topo_mound', label: 'Butte / Talus', emoji: '⛰️' },
      { id: 'topo_pond', label: 'Mare / Bassin', emoji: '💧' },
      { id: 'topo_plateau', label: 'Plateau plat', emoji: '📐' },
    ],
  },
];

const SCALE_STEPS_M = [50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1];

let uidSeq = 0;
function nextUid(prefix) {
  uidSeq += 1;
  return `${prefix}-${Date.now()}-${uidSeq}`;
}

function formatMeters(m) {
  if (m >= 1) return `${Number.isInteger(m) ? m : m.toFixed(1).replace('.', ',')} m`;
  return `${Math.round(m * 100)} cm`;
}

function getActiveVariant(project) {
  if (!project) return null;
  return (project.variants || []).find((v) => v.id === project.activeVariantId) || project.variants?.[0] || null;
}

function polygonPath(points = [], smooth = false) {
  if (!points || points.length < 2) return '';
  if (!smooth || points.length < 3) {
    return (
      points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') +
      (points.length >= 3 ? ' Z' : '')
    );
  }
  const n = points.length;
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const start = mid(points[n - 1], points[0]);
  let d = `M${start.x.toFixed(1)},${start.y.toFixed(1)}`;
  for (let i = 0; i < n; i++) {
    const cur = points[i];
    const next = points[(i + 1) % n];
    const m = mid(cur, next);
    d += ` Q${cur.x.toFixed(1)},${cur.y.toFixed(1)} ${m.x.toFixed(1)},${m.y.toFixed(1)}`;
  }
  return d + ' Z';
}

function zoneCenter(z) {
  if (z.shape === 'rect') return { x: z.x + z.w / 2, y: z.y + z.h / 2 };
  if (z.shape === 'circle') return { x: z.x, y: z.y };
  if (z.shape === 'polygon' && z.points?.length) {
    const sx = z.points.reduce((a, p) => a + p.x, 0) / z.points.length;
    const sy = z.points.reduce((a, p) => a + p.y, 0) / z.points.length;
    return { x: sx, y: sy };
  }
  return { x: CANVAS_W / 2, y: CANVAS_H / 2 };
}

export default function PlanView({
  state,
  allPlants,
  onUpdateTerrainBase,
  onUpdateProjects,
  onSetViewMode,
  onSetActiveEditTarget,
  onMergeProjectToBase,
  onUpdateProfile,
  onAddPlanting,
  onUpdatePlanting,
  onDeletePlanting,
  onNotify,
}) {
  const terrainBase = state.terrainBase;
  const projects = useMemo(() => state.projects || [], [state.projects]);
  const viewMode = state.viewMode || 'projects';
  const activeEditTarget = viewMode === 'base_only' ? 'base' : (state.activeEditTarget || 'base');

  const [mode, setMode] = useState('design'); // design | plantings
  const [year, setYear] = useState(2026);
  const [season, setSeason] = useState('printemps_ete');
  const [activeGroup, setActiveGroup] = useState('potager');
  const [tool, setTool] = useState('select');
  const [selectedZoneId, setSelectedZoneId] = useState(null);
  const [selectedTopoId, setSelectedTopoId] = useState(null);
  const [modalZoneId, setModalZoneId] = useState(null);

  // Calques d'affichage + Mode Vue Photo / Carnet Aquarelle
  const [watercolorMode, setWatercolorMode] = useState(true);
  const [showExistingTrees, setShowExistingTrees] = useState(true);
  const [showAdultCanopy, setShowAdultCanopy] = useState(true);
  const [showSunLayer, setShowSunLayer] = useState(false);
  const [showPermaLayer, setShowPermaLayer] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [showCompass, setShowCompass] = useState(true);
  const [smoothPoly, setSmoothPoly] = useState(true);

  // Vue Axonométrie 2,5D + Recherche « Où est ma plante ? »
  const [axonoOpen, setAxonoOpen] = useState(false);
  const [locateQuery, setLocateQuery] = useState('');
  const [locateZoneId, setLocateZoneId] = useState(null);

  // Réglages outils topo & LiDAR HD
  const [topoDepthCm, setTopoDepthCm] = useState(45);
  const [topoRadiusM, setTopoRadiusM] = useState(3.8);
  const [swaleBerm, setSwaleBerm] = useState(true);
  const [loadingIgn, setLoadingIgn] = useState(false);
  const [loadingOrtho, setLoadingOrtho] = useState(false);
  const [loadingLidar, setLoadingLidar] = useState(false);

  // Cadastre IGN
  const [cadastreOpen, setCadastreOpen] = useState(false);
  const [cadInsee, setCadInsee] = useState(() => state.profile.inseeCode || '');
  const [cadSection, setCadSection] = useState('');
  const [cadNumero, setCadNumero] = useState('');
  const [loadingCadastre, setLoadingCadastre] = useState(false);

  // Nouveau projet rapide
  const [newProjOpen, setNewProjOpen] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjEmoji, setNewProjEmoji] = useState('🌿');

  // Outil Mesure distance / surface / pente à la volée
  const [measurePts, setMeasurePts] = useState([]);

  // Calibrage en 2 clics
  const [calibPts, setCalibPts] = useState([]);
  const [calibMeters, setCalibMeters] = useState('12');

  // Polygone en cours de dessin point par point
  const [draftPoly, setDraftPoly] = useState([]);

  // Historique Undo / Redo unifié ({ terrainBase, projects })
  const [undoStack, setUndoStack] = useState([]);
  const [redoStack, setRedoStack] = useState([]);

  // Fond aérien (IndexedDB cache pour photo perso OU IGN BD ORTHO® 20 cm)
  const [customBgEntry, setCustomBgEntry] = useState({ id: null, url: null });
  useEffect(() => {
    let alive = true;
    const bgId = terrainBase.customBackgroundId;
    if (!bgId) return undefined;
    getPhotoLocal(bgId).then((url) => {
      if (alive) setCustomBgEntry({ id: bgId, url });
    });
    return () => {
      alive = false;
    };
  }, [terrainBase.customBackgroundId]);

  const cachedBgUrl =
    terrainBase.customBackgroundId && customBgEntry.id === terrainBase.customBackgroundId
      ? customBgEntry.url
      : null;

  const aerialHref =
    cachedBgUrl ||
    (terrainBase.aerialSource === 'ign_ortho' && terrainBase.aerialUrl ? terrainBase.aerialUrl : null) ||
    defaultTerrainImg;

  const isAlignedIgnOrtho = terrainBase.aerialSource === 'ign_ortho';

  // =========================================================================
  // Composition des calques : État actuel + Projets visibles (variantes actives)
  // =========================================================================
  const displayedZones = useMemo(() => {
    const out = (terrainBase.zones || []).map((z) => ({
      ...z,
      _layerId: 'base',
      _layerLabel: 'État actuel',
      _layerColor: '#2B4C3F',
    }));
    if (viewMode === 'projects') {
      for (const proj of projects) {
        if (proj.visible === false) continue;
        const v = getActiveVariant(proj);
        for (const z of v?.zones || []) {
          out.push({
            ...z,
            _layerId: proj.id,
            _layerLabel: `${proj.emoji || '🌿'} ${proj.name}`,
            _layerColor: proj.color || '#3F6255',
            _projectStatus: proj.status,
          });
        }
      }
    }
    return out;
  }, [terrainBase.zones, projects, viewMode]);

  const displayedTopoMods = useMemo(() => {
    const out = (terrainBase.topo?.mods || []).map((m) => ({
      ...m,
      _layerId: 'base',
      _layerLabel: 'État actuel',
    }));
    if (viewMode === 'projects') {
      for (const proj of projects) {
        if (proj.visible === false) continue;
        const v = getActiveVariant(proj);
        for (const m of v?.topoMods || []) {
          out.push({
            ...m,
            _layerId: proj.id,
            _layerLabel: proj.name,
          });
        }
      }
    }
    return out;
  }, [terrainBase.topo?.mods, projects, viewMode]);

  const activeTargetLabel = useMemo(() => {
    if (activeEditTarget === 'base') return '📍 État actuel du terrain';
    const proj = projects.find((p) => p.id === activeEditTarget);
    if (!proj) return '📍 État actuel du terrain';
    const v = getActiveVariant(proj);
    return `${proj.emoji || '🌿'} ${proj.name} (${v?.name || 'Var. A'})`;
  }, [activeEditTarget, projects]);

  // =========================================================================
  // Zoom & Pan multi-échelle haute précision (0.65× → 25× / 2500%)
  // =========================================================================
  const [viewBox, setViewBox] = useState({ x: 0, y: 0, w: CANVAS_W, h: CANVAS_H });
  const zoomFactor = Math.round((CANVAS_W / viewBox.w) * 100);
  const invZoom = viewBox.w / CANVAS_W; // 1.0 à 100%, 0.1 à 1000%, 0.04 à 2500%
  const mpp = terrainBase.metersPerPx || 0.165;
  const visibleWidthM = viewBox.w * mpp;

  // Grille métrique adaptative automatique : 5 m -> 1 m -> 50 cm -> 20 cm -> 10 cm
  const adaptiveGridM =
    visibleWidthM >= 45
      ? 5
      : visibleWidthM >= 14
      ? 1
      : visibleWidthM >= 6
      ? 0.5
      : visibleWidthM >= 2.5
      ? 0.2
      : 0.1;

  // Barre d'échelle dynamique (toujours exacte en m ou cm)
  const scaleBar = useMemo(() => {
    const targetM = visibleWidthM * 0.22;
    const niceM = SCALE_STEPS_M.find((s) => s <= targetM) || 0.1;
    const lenSvg = niceM / mpp;
    return { niceM, lenSvg, label: formatMeters(niceM) };
  }, [visibleWidthM, mpp]);

  // Lignes de grille visibles uniquement dans le viewport (ultra fluide même à 10 cm)
  const gridLines = useMemo(() => {
    if (!showGrid) return { xs: [], ys: [] };
    const stepPx = adaptiveGridM / mpp;
    if (stepPx <= 0.01) return { xs: [], ys: [] };
    const xMin = Math.max(0, viewBox.x);
    const xMax = Math.min(CANVAS_W, viewBox.x + viewBox.w);
    const yMin = Math.max(0, viewBox.y);
    const yMax = Math.min(CANVAS_H, viewBox.y + viewBox.h);
    const xs = [];
    const ys = [];
    let x = Math.ceil(xMin / stepPx) * stepPx;
    while (x <= xMax && xs.length < 75) {
      xs.push(x);
      x += stepPx;
    }
    let y = Math.ceil(yMin / stepPx) * stepPx;
    while (y <= yMax && ys.length < 95) {
      ys.push(y);
      y += stepPx;
    }
    return { xs, ys };
  }, [showGrid, adaptiveGridM, mpp, viewBox.x, viewBox.y, viewBox.w, viewBox.h]);

  const svgRef = useRef(null);
  const pointerStateRef = useRef({
    pointers: new Map(),
    pinchStartDist: 0,
    pinchStartVb: null,
    panStartClient: null,
    panStartVb: null,
    dragZone: null,
    dragVertex: null,
    drawingSwaleId: null,
    dragSectionPin: null,
  });
  const [hoverElev, setHoverElev] = useState(null);

  const clampViewBox = (vb) => {
    const minW = CANVAS_W / 25; // Jusqu'à 2500 % (précision rangs de radis 20 cm !)
    const maxW = CANVAS_W / 0.65;
    const w = Math.max(minW, Math.min(maxW, vb.w));
    const h = w * (CANVAS_H / CANVAS_W);
    const padX = w * 0.35;
    const padY = h * 0.35;
    const x = Math.max(-padX, Math.min(CANVAS_W - w + padX, vb.x));
    const y = Math.max(-padY, Math.min(CANVAS_H - h + padY, vb.y));
    return { x, y, w, h };
  };

  const zoomAt = (factor, cx = viewBox.x + viewBox.w / 2, cy = viewBox.y + viewBox.h / 2) => {
    setViewBox((prev) => {
      const nextW = prev.w / factor;
      const nextH = nextW * (CANVAS_H / CANVAS_W);
      const rx = (cx - prev.x) / prev.w;
      const ry = (cy - prev.y) / prev.h;
      return clampViewBox({
        x: cx - rx * nextW,
        y: cy - ry * nextH,
        w: nextW,
        h: nextH,
      });
    });
  };

  const resetZoom = () => setViewBox({ x: 0, y: 0, w: CANVAS_W, h: CANVAS_H });

  const focusOnZone = (z) => {
    const c = zoneCenter(z);
    // Zoom plus fort sur les planches potager pour voir les rangs de semis en cm !
    const mult = z.type === 'bed' || z.type === 'kids' ? 8 : 3;
    const targetW = CANVAS_W / mult;
    const targetH = targetW * (CANVAS_H / CANVAS_W);
    setViewBox(clampViewBox({ x: c.x - targetW / 2, y: c.y - targetH / 2, w: targetW, h: targetH }));
    setSelectedZoneId(z.id);
    setSelectedTopoId(null);
  };

  // =========================================================================
  // Moteur Topographique (Base naturelle + Modelages visibles)
  // =========================================================================
  const topo = terrainBase.topo || {
    contourStep: 0.25,
    showContours: true,
    showHypso: true,
    showFlow: true,
    showSection: true,
    ignGrid: null,
    mods: [],
  };

  const baseGrid = useMemo(() => buildBaseElevationGrid(topo.ignGrid), [topo.ignGrid]);
  const currentGrid = useMemo(() => applyTopoMods(baseGrid, displayedTopoMods), [baseGrid, displayedTopoMods]);
  const contours = useMemo(
    () => (topo.showContours ? computeContours(currentGrid, topo.contourStep || 0.25) : { lines: [], labels: [] }),
    [currentGrid, topo.showContours, topo.contourStep]
  );
  const flowArrows = useMemo(
    () => (topo.showFlow ? computeRunoffArrows(currentGrid) : []),
    [currentGrid, topo.showFlow]
  );
  const cutFill = useMemo(
    () => computeCutFillStats(baseGrid, currentGrid, mpp),
    [baseGrid, currentGrid, mpp]
  );
  const sectionProfile = useMemo(
    () => sampleSectionProfile(baseGrid, currentGrid, terrainBase.sectionLine, mpp),
    [baseGrid, currentGrid, terrainBase.sectionLine, mpp]
  );

  // Calculs temps réel de l'outil Mesure
  const measureStats = useMemo(() => {
    if (measurePts.length < 2) return null;
    let totalM = 0;
    const segs = [];
    for (let i = 0; i < measurePts.length - 1; i++) {
      const a = measurePts[i];
      const b = measurePts[i + 1];
      const lenM = Math.hypot(b.x - a.x, b.y - a.y) * mpp;
      totalM += lenM;
      segs.push({ mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, lenM });
    }
    let areaM2 = 0;
    if (measurePts.length >= 3) {
      let s = 0;
      for (let i = 0; i < measurePts.length; i++) {
        const p1 = measurePts[i];
        const p2 = measurePts[(i + 1) % measurePts.length];
        s += p1.x * p2.y - p2.x * p1.y;
      }
      areaM2 = (Math.abs(s) / 2) * mpp * mpp;
    }
    const zStart = sampleElevation(currentGrid, measurePts[0].x, measurePts[0].y);
    const lastPt = measurePts[measurePts.length - 1];
    const zEnd = sampleElevation(currentGrid, lastPt.x, lastPt.y);
    const deltaZ = zEnd - zStart;
    const slopePct = totalM > 0.1 ? (Math.abs(deltaZ) / totalM) * 100 : 0;
    return {
      totalM: totalM >= 1 ? `${totalM.toFixed(2).replace('.', ',')} m` : `${Math.round(totalM * 100)} cm`,
      areaM2: areaM2 > 0 ? areaM2.toFixed(1).replace('.', ',') : null,
      deltaZ: deltaZ.toFixed(2).replace('.', ','),
      slopePct: slopePct.toFixed(1).replace('.', ','),
      segs,
    };
  }, [measurePts, mpp, currentGrid]);

  const hypsoCells = useMemo(() => {
    if (!topo.showHypso) return [];
    const cells = [];
    const minZ = contours.minZ ?? 76;
    const span = Math.max(1.5, (contours.maxZ ?? 80.5) - minZ);
    for (let r = 0; r < TOPO_ROWS - 1; r += 2) {
      for (let c = 0; c < TOPO_COLS - 1; c += 2) {
        const z = currentGrid[r * TOPO_COLS + c];
        const t = Math.max(0, Math.min(1, (z - minZ) / span));
        const fill = t > 0.66 ? '#E5A938' : t > 0.34 ? '#5D8B68' : '#1F5C66';
        const opacity = t > 0.66 ? 0.14 : t > 0.34 ? 0.13 : 0.18;
        cells.push({
          key: `${r}-${c}`,
          x: c * TOPO_DX,
          y: r * TOPO_DY,
          w: TOPO_DX * 2 + 0.6,
          h: TOPO_DY * 2 + 0.6,
          fill,
          opacity,
        });
      }
    }
    return cells;
  }, [currentGrid, topo.showHypso, contours.minZ, contours.maxZ]);

  const plantMap = useMemo(() => new Map(allPlants.map((p) => [p.id, p])), [allPlants]);

  const visibleZones = useMemo(
    () =>
      displayedZones.filter((z) => {
        if (!showExistingTrees && z.type === 'existing_tree') return false;
        return true;
      }),
    [displayedZones, showExistingTrees]
  );

  // Recherche « Où est ma plante ? » sur l'État actuel + les Projets affichés
  const locateMatches = useMemo(() => {
    const q = locateQuery.trim().toLowerCase();
    if (!q) return [];
    const zoneById = new Map(visibleZones.map((z) => [z.id, z]));
    const matches = [];
    const seen = new Set();

    for (const pl of state.plantings || []) {
      const z = zoneById.get(pl.zoneId);
      if (!z) continue;
      const plant = plantMap.get(pl.plantId);
      const hay = `${plant?.name || ''} ${plant?.latin || ''} ${pl.variety || ''} ${pl.notes || ''}`.toLowerCase();
      if (hay.includes(q)) {
        const key = `${z.id}-${pl.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          matches.push({
            key,
            zone: z,
            title: `${plant?.emoji || '🌱'} ${plant?.name || pl.plantId}${pl.variety ? ` (${pl.variety})` : ''}`,
          });
        }
      }
    }

    for (const z of visibleZones) {
      const rowText = (z.rows || []).map((r) => r.label || '').join(' ');
      const hay = `${z.label || ''} ${z.species || ''} ${z.notes || ''} ${rowText}`.toLowerCase();
      if (hay.includes(q)) {
        const key = `zone-${z.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          matches.push({ key, zone: z, title: z.species || z.label });
        }
      }
    }
    return matches;
  }, [locateQuery, visibleZones, state.plantings, plantMap]);

  // =========================================================================
  // Helpers de mutation (État actuel + Projets & Variantes) avec Undo/Redo
  // =========================================================================
  const pushUndo = () => {
    setUndoStack((prev) => [...prev.slice(-24), { terrainBase, projects }]);
    setRedoStack([]);
  };

  const commitBase = (updater, recordHistory = true) => {
    if (recordHistory) pushUndo();
    const next = typeof updater === 'function' ? updater(terrainBase) : updater;
    onUpdateTerrainBase(next);
  };

  const commitProjects = (updater, recordHistory = true) => {
    if (recordHistory) pushUndo();
    const next = typeof updater === 'function' ? updater(projects) : updater;
    onUpdateProjects(next);
  };

  const addZoneToActiveTarget = (newZone, recordHistory = true) => {
    if (activeEditTarget === 'base') {
      commitBase((b) => ({ ...b, zones: [...(b.zones || []), newZone] }), recordHistory);
      return;
    }
    commitProjects(
      (list) =>
        list.map((proj) => {
          if (proj.id !== activeEditTarget) return proj;
          const activeVar = getActiveVariant(proj);
          return {
            ...proj,
            visible: true,
            variants: (proj.variants || []).map((v) =>
              v.id === activeVar?.id ? { ...v, zones: [...(v.zones || []), newZone] } : v
            ),
          };
        }),
      recordHistory
    );
  };

  const updateZoneAnywhere = (zoneId, transformFn, recordHistory = true) => {
    const inBase = (terrainBase.zones || []).some((z) => z.id === zoneId);
    if (inBase) {
      commitBase(
        (b) => ({ ...b, zones: (b.zones || []).map((z) => (z.id === zoneId ? transformFn(z) : z)) }),
        recordHistory
      );
      return;
    }
    commitProjects(
      (list) =>
        list.map((proj) => {
          const activeVar = getActiveVariant(proj);
          if (!(activeVar?.zones || []).some((z) => z.id === zoneId)) return proj;
          return {
            ...proj,
            variants: (proj.variants || []).map((v) =>
              v.id === activeVar.id
                ? { ...v, zones: (v.zones || []).map((z) => (z.id === zoneId ? transformFn(z) : z)) }
                : v
            ),
          };
        }),
      recordHistory
    );
  };

  const deleteZoneAnywhere = (zoneId, recordHistory = true) => {
    const inBase = (terrainBase.zones || []).some((z) => z.id === zoneId);
    if (inBase) {
      commitBase((b) => ({ ...b, zones: (b.zones || []).filter((z) => z.id !== zoneId) }), recordHistory);
      return;
    }
    commitProjects(
      (list) =>
        list.map((proj) => {
          const activeVar = getActiveVariant(proj);
          if (!(activeVar?.zones || []).some((z) => z.id === zoneId)) return proj;
          return {
            ...proj,
            variants: (proj.variants || []).map((v) =>
              v.id === activeVar.id ? { ...v, zones: (v.zones || []).filter((z) => z.id !== zoneId) } : v
            ),
          };
        }),
      recordHistory
    );
  };

  const addTopoModToActiveTarget = (mod, recordHistory = true) => {
    if (activeEditTarget === 'base') {
      commitBase(
        (b) => ({ ...b, topo: { ...b.topo, mods: [...(b.topo?.mods || []), mod] } }),
        recordHistory
      );
      return;
    }
    commitProjects(
      (list) =>
        list.map((proj) => {
          if (proj.id !== activeEditTarget) return proj;
          const activeVar = getActiveVariant(proj);
          return {
            ...proj,
            visible: true,
            variants: (proj.variants || []).map((v) =>
              v.id === activeVar?.id ? { ...v, topoMods: [...(v.topoMods || []), mod] } : v
            ),
          };
        }),
      recordHistory
    );
  };

  const updateTopoModAnywhere = (modId, transformFn, recordHistory = true) => {
    const inBase = (terrainBase.topo?.mods || []).some((m) => m.id === modId);
    if (inBase) {
      commitBase(
        (b) => ({
          ...b,
          topo: { ...b.topo, mods: (b.topo?.mods || []).map((m) => (m.id === modId ? transformFn(m) : m)) },
        }),
        recordHistory
      );
      return;
    }
    commitProjects(
      (list) =>
        list.map((proj) => {
          const activeVar = getActiveVariant(proj);
          if (!(activeVar?.topoMods || []).some((m) => m.id === modId)) return proj;
          return {
            ...proj,
            variants: (proj.variants || []).map((v) =>
              v.id === activeVar.id
                ? { ...v, topoMods: (v.topoMods || []).map((m) => (m.id === modId ? transformFn(m) : m)) }
                : v
            ),
          };
        }),
      recordHistory
    );
  };

  const deleteTopoModAnywhere = (modId, recordHistory = true) => {
    const inBase = (terrainBase.topo?.mods || []).some((m) => m.id === modId);
    if (inBase) {
      commitBase(
        (b) => ({ ...b, topo: { ...b.topo, mods: (b.topo?.mods || []).filter((m) => m.id !== modId) } }),
        recordHistory
      );
      return;
    }
    commitProjects(
      (list) =>
        list.map((proj) => {
          const activeVar = getActiveVariant(proj);
          if (!(activeVar?.topoMods || []).some((m) => m.id === modId)) return proj;
          return {
            ...proj,
            variants: (proj.variants || []).map((v) =>
              v.id === activeVar.id
                ? { ...v, topoMods: (v.topoMods || []).filter((m) => m.id !== modId) }
                : v
            ),
          };
        }),
      recordHistory
    );
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, { terrainBase, projects }]);
    onUpdateTerrainBase(prev.terrainBase);
    onUpdateProjects(prev.projects);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s, { terrainBase, projects }]);
    onUpdateTerrainBase(next.terrainBase);
    onUpdateProjects(next.projects);
  };

  // =========================================================================
  // Gestion des Projets & Variantes (Créer, Dupliquer, Terrain vierge, Statut)
  // =========================================================================
  const handleCreateProject = (e) => {
    e.preventDefault();
    const cleanName = newProjName.trim() || `Nouveau projet ${projects.length + 1}`;
    const pid = `proj-${Date.now()}`;
    const vid = `var-${Date.now()}`;
    const palette = ['#3F6255', '#1F5C66', '#C75C30', '#E5A938', '#7A283B'];
    const newProj = {
      id: pid,
      name: cleanName,
      emoji: newProjEmoji,
      color: palette[projects.length % palette.length],
      status: 'idea',
      visible: true,
      activeVariantId: vid,
      variants: [{ id: vid, name: 'Var. A — Terrain vierge', zones: [], topoMods: [] }],
    };
    commitProjects((list) => [...list, newProj]);
    onSetViewMode('projects');
    onSetActiveEditTarget(pid);
    setNewProjName('');
    setNewProjOpen(false);
    onNotify(`✨ Projet « ${cleanName} » créé sur terrain vierge et prêt à dessiner !`);
  };

  const handleAddBlankVariant = (projId) => {
    const vid = `var-${Date.now()}`;
    commitProjects((list) =>
      list.map((p) => {
        if (p.id !== projId) return p;
        const letter = String.fromCharCode(65 + (p.variants?.length || 0));
        return {
          ...p,
          visible: true,
          activeVariantId: vid,
          variants: [
            ...(p.variants || []),
            { id: vid, name: `Var. ${letter} — Terrain nu`, zones: [], topoMods: [] },
          ],
        };
      })
    );
    onSetActiveEditTarget(projId);
    onNotify('🆕 Nouvelle variante vierge (terrain nu) créée pour ce projet !');
  };

  const handleCloneVariant = (projId) => {
    const vid = `var-${Date.now()}`;
    commitProjects((list) =>
      list.map((p) => {
        if (p.id !== projId) return p;
        const cur = getActiveVariant(p);
        const letter = String.fromCharCode(65 + (p.variants?.length || 0));
        const clone = cur
          ? {
              id: vid,
              name: `Var. ${letter} — Copie`,
              zones: JSON.parse(JSON.stringify(cur.zones || [])).map((z, idx) => ({
                ...z,
                id: `${z.id}-c${Date.now()}${idx}`,
              })),
              topoMods: JSON.parse(JSON.stringify(cur.topoMods || [])).map((m, idx) => ({
                ...m,
                id: `${m.id}-c${Date.now()}${idx}`,
              })),
            }
          : { id: vid, name: `Var. ${letter}`, zones: [], topoMods: [] };
        return { ...p, visible: true, activeVariantId: vid, variants: [...(p.variants || []), clone] };
      })
    );
    onSetActiveEditTarget(projId);
    onNotify('📋 Variante dupliquée ! Modifiez-la librement pour comparer.');
  };

  const handleClearActiveVariant = (projId) => {
    commitProjects((list) =>
      list.map((p) => {
        if (p.id !== projId) return p;
        const cur = getActiveVariant(p);
        return {
          ...p,
          variants: (p.variants || []).map((v) =>
            v.id === cur?.id ? { ...v, zones: [], topoMods: [] } : v
          ),
        };
      })
    );
    setSelectedZoneId(null);
    setSelectedTopoId(null);
    onNotify('🧹 Variante vidée (retour à zéro sur ce calque).');
  };

  const handleDeleteProject = (projId) => {
    const proj = projects.find((p) => p.id === projId);
    commitProjects((list) => list.filter((p) => p.id !== projId));
    if (activeEditTarget === projId) onSetActiveEditTarget('base');
    onNotify(`🗑️ Projet « ${proj?.name || ''} » supprimé.`);
  };

  // =========================================================================
  // Interactions SVG (Pointeur, Zoom, Dessin, Sommets, Mesure)
  // =========================================================================
  const clientToSvg = (clientX, clientY) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return {
      x: viewBox.x + ((clientX - rect.left) / rect.width) * viewBox.w,
      y: viewBox.y + ((clientY - rect.top) / rect.height) * viewBox.h,
    };
  };

  const handleWheel = (e) => {
    e.preventDefault();
    const pt = clientToSvg(e.clientX, e.clientY);
    const factor = e.deltaY < 0 ? 1.22 : 1 / 1.22;
    zoomAt(factor, pt.x, pt.y);
  };

  const createZoneAt = (pt, zoneTool) => {
    const id = nextUid('z');
    let newZone = null;

    if (zoneTool === 'draw_bed') {
      const w = 3.2 / mpp;
      const h = 1.2 / mpp;
      newZone = {
        id,
        type: 'bed',
        label: `Planche ${displayedZones.filter((z) => z.type === 'bed').length + 1}`,
        shape: 'rect',
        x: pt.x - w / 2,
        y: pt.y - h / 2,
        w,
        h,
        rotation: -38,
        sun: 'full',
        permaZone: 1,
        rows: [
          {
            id: nextUid('row'),
            plantId: 'radis',
            label: 'Rangs radis (20 cm)',
            spacingCm: 20,
            orientation: 'length',
            color: '#7A283B',
          },
        ],
        notes: 'Planche permanente paillée (sol argileux). Double-clic pour régler vos rangs en cm.',
      };
    } else if (zoneTool === 'draw_greenhouse') {
      const w = 4.5 / mpp;
      const h = 2.6 / mpp;
      newZone = {
        id,
        type: 'greenhouse',
        label: 'Serre / Châssis',
        shape: 'rect',
        x: pt.x - w / 2,
        y: pt.y - h / 2,
        w,
        h,
        rotation: -38,
        sun: 'full',
        permaZone: 1,
        notes: 'Semis précoces & tomates abritées de la pluie.',
      };
    } else if (zoneTool === 'draw_water') {
      const w = 3.6 / mpp;
      const h = 1.8 / mpp;
      newZone = {
        id,
        type: 'water',
        label: 'Station 3-en-1 (Eau + Compost)',
        shape: 'rect',
        x: pt.x - w / 2,
        y: pt.y - h / 2,
        w,
        h,
        rotation: -36,
        sun: 'partial',
        permaZone: 1,
        notes: 'Composteur 3 bacs + cuve pluie + pergola.',
      };
    } else if (zoneTool === 'draw_pergola') {
      const w = 5.0 / mpp;
      const h = 1.8 / mpp;
      newZone = {
        id,
        type: 'pergola',
        label: 'Pergola comestible',
        shape: 'rect',
        x: pt.x - w / 2,
        y: pt.y - h / 2,
        w,
        h,
        rotation: -36,
        sun: 'full',
        permaZone: 1,
        stratum: 'grimpante',
        notes: 'Kiwaï, vigne résistante, chèvrefeuille.',
      };
    } else if (zoneTool === 'draw_kids') {
      const w = 2.4 / mpp;
      const h = 2.0 / mpp;
      newZone = {
        id,
        type: 'kids',
        label: 'Carré les enfants ⭐',
        shape: 'rect',
        x: pt.x - w / 2,
        y: pt.y - h / 2,
        w,
        h,
        rotation: -38,
        sun: 'full',
        permaZone: 1,
        rows: [
          {
            id: nextUid('row'),
            plantId: 'radis',
            label: 'Radis (20 cm)',
            spacingCm: 20,
            orientation: 'length',
            color: '#C75C30',
          },
        ],
        notes: 'Fraises, radis & tournesols !',
      };
    } else if (zoneTool === 'draw_play') {
      newZone = {
        id,
        type: 'play',
        label: 'Arche / Cabane en saule vivant',
        shape: 'circle',
        x: pt.x,
        y: pt.y,
        r: 2.2 / mpp,
        adultR: 3.2 / mpp,
        sun: 'partial',
        permaZone: 2,
        notes: 'Jeux enfants & tunnel d’osier vivant.',
      };
    } else if (zoneTool === 'draw_guild') {
      newZone = {
        id,
        type: 'guild',
        label: `Guilde fruitière ${displayedZones.filter((z) => z.type === 'guild').length + 1}`,
        shape: 'circle',
        x: pt.x,
        y: pt.y,
        r: 1.5 / mpp,
        adultR: 4.5 / mpp,
        stratum: 'sous_canopee',
        sun: 'full',
        permaZone: 3,
        notes: 'Fruitier + Consoude + Groseillier + Fraisiers.',
      };
    } else if (zoneTool === 'draw_tree') {
      newZone = {
        id,
        type: 'tree',
        label: `Arbre canopée ${displayedZones.filter((z) => z.type === 'tree').length + 1}`,
        shape: 'circle',
        x: pt.x,
        y: pt.y,
        r: 2.0 / mpp,
        adultR: 6.5 / mpp,
        stratum: 'canopee',
        sun: 'full',
        permaZone: 4,
        notes: 'Grand arbre d’ombrage / canopée forêt comestible.',
      };
    } else if (zoneTool === 'draw_existing_tree') {
      newZone = {
        id,
        type: 'existing_tree',
        label: 'Arbre existant (8 m)',
        species: '',
        shape: 'circle',
        x: pt.x,
        y: pt.y,
        r: 2.8 / mpp,
        adultR: 2.8 / mpp,
        heightM: 8,
        outsideParcel: true,
        stratum: 'canopee',
        sun: 'full',
        permaZone: 4,
        notes: 'Arbre existant du contexte — double-clic pour renseigner l’espèce (Pl@ntNet) et la hauteur.',
      };
    }

    if (newZone) {
      if (zoneTool === 'draw_existing_tree') {
        commitBase((b) => ({ ...b, zones: [...(b.zones || []), newZone] }));
      } else {
        addZoneToActiveTarget(newZone);
      }
      setSelectedZoneId(newZone.id);
      setSelectedTopoId(null);
      setTool('select');
      onNotify(`${newZone.label} posé sur le plan !`);
    }
  };

  const handlePointerDown = (e) => {
    const ps = pointerStateRef.current;
    svgRef.current?.setPointerCapture?.(e.pointerId);
    ps.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (ps.pointers.size === 2) {
      const [p1, p2] = Array.from(ps.pointers.values());
      ps.pinchStartDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      ps.pinchStartVb = { ...viewBox };
      ps.panStartClient = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      ps.dragZone = null;
      ps.rotateZone = null;
      ps.dragVertex = null;
      ps.drawingSwaleId = null;
      return;
    }

    const pt = clientToSvg(e.clientX, e.clientY);

    if (tool === 'pan' || e.button === 1) {
      ps.panStartClient = { x: e.clientX, y: e.clientY };
      ps.panStartVb = { ...viewBox };
      return;
    }

    if (tool === 'measure') {
      setMeasurePts((prev) => [...prev, pt]);
      return;
    }

    if (tool === 'calibrate') {
      setCalibPts((prev) => (prev.length >= 2 ? [pt] : [...prev, pt]));
      return;
    }

    if (mode === 'plantings') {
      ps.panStartClient = { x: e.clientX, y: e.clientY };
      ps.panStartVb = { ...viewBox };
      return;
    }

    if (tool.startsWith('topo_')) {
      const radPx = Math.max(10, Math.min(75, topoRadiusM / mpp));
      const depthM = topoDepthCm / 100;
      const modId = nextUid('topo');

      if (tool === 'topo_swale') {
        const mod = {
          id: modId,
          type: 'swale',
          label: `Noue ${displayedTopoMods.filter((m) => m.type === 'swale').length + 1}`,
          depth: depthM,
          radius: radPx,
          withBerm: swaleBerm,
          points: [pt],
        };
        addTopoModToActiveTarget(mod);
        setSelectedTopoId(modId);
        ps.drawingSwaleId = modId;
      } else if (tool === 'topo_mound') {
        addTopoModToActiveTarget({
          id: modId,
          type: 'mound',
          label: 'Butte / Talus',
          x: pt.x,
          y: pt.y,
          depth: depthM,
          radius: radPx,
        });
        onNotify(`⛰️ Butte +${topoDepthCm} cm modelée dans « ${activeTargetLabel} » !`);
      } else if (tool === 'topo_pond') {
        addTopoModToActiveTarget({
          id: modId,
          type: 'pond',
          label: 'Mare / Bassin',
          x: pt.x,
          y: pt.y,
          depth: depthM,
          radius: radPx,
        });
        onNotify(`💧 Mare -${topoDepthCm} cm creusée dans « ${activeTargetLabel} » !`);
      } else if (tool === 'topo_plateau') {
        const targetZ = sampleElevation(currentGrid, pt.x, pt.y);
        addTopoModToActiveTarget({
          id: modId,
          type: 'plateau',
          label: 'Plateau plat',
          x: pt.x,
          y: pt.y,
          radius: radPx * 1.25,
          targetZ,
        });
        onNotify(`📐 Plateau aplani à ${targetZ.toFixed(1).replace('.', ',')} m !`);
      }
      return;
    }

    if (
      tool === 'draw_polygon' ||
      tool === 'draw_hedge' ||
      tool === 'draw_orchard' ||
      tool === 'draw_context_pond'
    ) {
      setDraftPoly((prev) => [...prev, pt]);
      return;
    }

    if (tool.startsWith('draw_')) {
      createZoneAt(pt, tool);
      return;
    }

    setSelectedZoneId(null);
    setSelectedTopoId(null);
    ps.panStartClient = { x: e.clientX, y: e.clientY };
    ps.panStartVb = { ...viewBox };
  };

  const handlePointerMove = (e) => {
    const ps = pointerStateRef.current;
    if (ps.pointers.has(e.pointerId)) {
      ps.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    const pt = clientToSvg(e.clientX, e.clientY);
    setHoverElev(sampleElevation(currentGrid, pt.x, pt.y));

    if (ps.pointers.size === 2 && ps.pinchStartVb) {
      const [p1, p2] = Array.from(ps.pointers.values());
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      if (ps.pinchStartDist > 10) {
        const scale = dist / ps.pinchStartDist;
        const rect = svgRef.current.getBoundingClientRect();
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        const newW = ps.pinchStartVb.w / scale;
        const newH = newW * (CANVAS_H / CANVAS_W);
        const dxSvg = ((midX - ps.panStartClient.x) / rect.width) * ps.pinchStartVb.w;
        const dySvg = ((midY - ps.panStartClient.y) / rect.height) * ps.pinchStartVb.h;
        const cx = ps.pinchStartVb.x + ps.pinchStartVb.w / 2 - dxSvg;
        const cy = ps.pinchStartVb.y + ps.pinchStartVb.h / 2 - dySvg;
        setViewBox(clampViewBox({ x: cx - newW / 2, y: cy - newH / 2, w: newW, h: newH }));
      }
      return;
    }

    // Rotation directe à l'œil via la poignée dorée !
    if (ps.rotateZone) {
      const { id, cx, cy } = ps.rotateZone;
      const deg = Math.round((Math.atan2(pt.y - cy, pt.x - cx) * 180) / Math.PI + 90);
      updateZoneAnywhere(id, (z) => ({ ...z, rotation: deg }), false);
      return;
    }

    if (ps.dragVertex) {
      const { kind, id, index } = ps.dragVertex;
      if (kind === 'zone') {
        updateZoneAnywhere(
          id,
          (z) =>
            Array.isArray(z.points)
              ? { ...z, points: z.points.map((v, i) => (i === index ? { x: pt.x, y: pt.y } : v)) }
              : z,
          false
        );
      } else if (kind === 'topo') {
        updateTopoModAnywhere(
          id,
          (m) =>
            Array.isArray(m.points)
              ? { ...m, points: m.points.map((v, i) => (i === index ? { x: pt.x, y: pt.y } : v)) }
              : m,
          false
        );
      }
      return;
    }

    if (ps.dragSectionPin) {
      const pin = ps.dragSectionPin;
      commitBase(
        (b) => ({
          ...b,
          sectionLine:
            pin === 'A'
              ? { ...(b.sectionLine || { bx: 62, by: 510 }), ax: pt.x, ay: pt.y }
              : { ...(b.sectionLine || { ax: 330, ay: 220 }), bx: pt.x, by: pt.y },
        }),
        false
      );
      return;
    }

    if (ps.drawingSwaleId) {
      const id = ps.drawingSwaleId;
      updateTopoModAnywhere(
        id,
        (m) => {
          const last = m.points[m.points.length - 1];
          if (Math.hypot(pt.x - last.x, pt.y - last.y) < Math.max(4, 14 * invZoom)) return m;
          return { ...m, points: [...m.points, pt] };
        },
        false
      );
      return;
    }

    if (ps.dragZone) {
      const { id, startPt, origZone } = ps.dragZone;
      const dx = pt.x - startPt.x;
      const dy = pt.y - startPt.y;
      if (Math.hypot(dx, dy) > 1.2 * invZoom) ps.dragZone.moved = true;
      updateZoneAnywhere(
        id,
        (z) => {
          if (z.shape === 'polygon') {
            return { ...z, points: origZone.points.map((v) => ({ x: v.x + dx, y: v.y + dy })) };
          }
          return { ...z, x: origZone.x + dx, y: origZone.y + dy };
        },
        false
      );
      return;
    }

    if (ps.panStartClient && ps.panStartVb) {
      const rect = svgRef.current.getBoundingClientRect();
      const dx = ((e.clientX - ps.panStartClient.x) / rect.width) * ps.panStartVb.w;
      const dy = ((e.clientY - ps.panStartClient.y) / rect.height) * ps.panStartVb.h;
      setViewBox(
        clampViewBox({
          ...ps.panStartVb,
          x: ps.panStartVb.x - dx,
          y: ps.panStartVb.y - dy,
        })
      );
    }
  };

  const handlePointerUp = (e) => {
    const ps = pointerStateRef.current;
    ps.pointers.delete(e.pointerId);
    if (ps.pointers.size < 2) ps.pinchStartVb = null;
    if (ps.drawingSwaleId) {
      ps.drawingSwaleId = null;
      onNotify('🌊 Noue tracée ! Déplacez ses sommets pour ajuster finement le niveau.');
    }
    ps.dragZone = null;
    ps.rotateZone = null;
    ps.dragVertex = null;
    ps.dragSectionPin = null;
    ps.panStartClient = null;
    ps.panStartVb = null;
  };

  const handleZonePointerDown = (e, zone) => {
    if (
      tool.startsWith('topo_') ||
      tool.startsWith('draw_') ||
      tool === 'calibrate' ||
      tool === 'measure' ||
      tool === 'pan'
    ) {
      return;
    }
    e.stopPropagation();
    setSelectedZoneId(zone.id);
    setSelectedTopoId(null);

    if (mode === 'plantings') {
      setModalZoneId(zone.id);
      return;
    }

    if (terrainBase.lockBase && (zone.locked || zone.type === 'building')) {
      onNotify('🔒 Zone existante verrouillée (cliquez le cadenas en haut pour la déplacer ou la faire pivoter).');
      return;
    }

    const pt = clientToSvg(e.clientX, e.clientY);
    pushUndo();
    pointerStateRef.current.dragZone = {
      id: zone.id,
      startPt: pt,
      origZone: JSON.parse(JSON.stringify(zone)),
      moved: false,
    };
  };

  const insertVertex = (kind, id, afterIndex, pt) => {
    if (kind === 'zone') {
      updateZoneAnywhere(id, (z) => {
        if (!Array.isArray(z.points)) return z;
        const next = [...z.points];
        next.splice(afterIndex + 1, 0, pt);
        return { ...z, points: next };
      });
    } else if (kind === 'topo') {
      updateTopoModAnywhere(id, (m) => {
        if (!Array.isArray(m.points)) return m;
        const next = [...m.points];
        next.splice(afterIndex + 1, 0, pt);
        return { ...m, points: next };
      });
    }
  };

  const removeVertex = (kind, id, idx) => {
    if (kind === 'zone') {
      updateZoneAnywhere(id, (z) =>
        Array.isArray(z.points) && z.points.length > 3
          ? { ...z, points: z.points.filter((_, i) => i !== idx) }
          : z
      );
    } else if (kind === 'topo') {
      updateTopoModAnywhere(id, (m) =>
        Array.isArray(m.points) && m.points.length > 2
          ? { ...m, points: m.points.filter((_, i) => i !== idx) }
          : m
      );
    }
  };

  const finishPolygon = () => {
    if (draftPoly.length < 3) {
      onNotify('Placez au moins 3 points sur le plan avant de fermer la zone.');
      return;
    }
    const isHedge = tool === 'draw_hedge';
    const isOrchard = tool === 'draw_orchard';
    const isContextPond = tool === 'draw_context_pond';
    const newZone = {
      id: nextUid('z'),
      type: isContextPond ? 'context_pond' : isOrchard ? 'orchard' : isHedge ? 'hedge' : 'flowerbed',
      label: isContextPond
        ? 'Mare / Étang voisin'
        : isOrchard
        ? `Poche Verger ${displayedZones.filter((z) => z.type === 'orchard').length + 1}`
        : isHedge
        ? 'Haie champêtre'
        : 'Massif fleuri / Vivaces',
      shape: 'polygon',
      smooth: smoothPoly,
      points: draftPoly,
      outsideParcel: isContextPond,
      sun: 'full',
      permaZone: isHedge ? 4 : isOrchard ? 3 : 2,
      notes: isOrchard
        ? 'Double-cliquez pour ajouter des fruitiers : chaque arbre apparaîtra déplaçable à l’intérieur !'
        : isContextPond
        ? 'Élément du contexte hors parcelle (mare voisine).'
        : '',
    };
    if (isContextPond) {
      commitBase((b) => ({ ...b, zones: [...(b.zones || []), newZone] }));
    } else {
      addZoneToActiveTarget(newZone);
    }
    setDraftPoly([]);
    setSelectedZoneId(newZone.id);
    setTool('select');
    onNotify(`${newZone.label} dessinée !`);
  };

  const applyCalibration = () => {
    if (calibPts.length < 2) return;
    const distPx = Math.hypot(calibPts[1].x - calibPts[0].x, calibPts[1].y - calibPts[0].y);
    const meters = parseFloat(calibMeters);
    if (!distPx || !meters || meters <= 0) return;
    const nextMpp = meters / distPx;
    commitBase((b) => ({ ...b, metersPerPx: nextMpp }));
    setCalibPts([]);
    setTool('select');
    onNotify(`📏 Échelle calibrée : 100 px = ${(nextMpp * 100).toFixed(1).replace('.', ',')} m !`);
  };

  // Pose 1 ou plusieurs arbres individuels déplaçables à l'intérieur d'une poche Verger !
  const handleSpawnTreeInZone = (parentZone, plant, opts = {}) => {
    const count = Math.max(1, Math.min(12, opts.count || 1));
    const center = zoneCenter(parentZone);
    const adultR = Math.max(10, Math.min(44, (plant?.canopyAdultM || 4.5) / (2 * mpp)));
    const curR = Math.max(6, Math.round(adultR * 0.4));
    const existingTreesInPocket = displayedZones.filter((z) => z.parentOrchardId === parentZone.id).length;

    const newTrees = [];
    for (let i = 0; i < count; i++) {
      const idx = existingTreesInPocket + i;
      const angle = idx * 2.39996; // Spirale d'or pour répartir harmonieusement sans empiler
      const dist = idx === 0 ? 0 : Math.min(44, (1.4 + Math.sqrt(idx) * 2.1) / mpp);
      const treeZone = {
        id: nextUid('z-tree'),
        parentOrchardId: parentZone.id,
        type: plant?.category === 'fruitier' ? 'guild' : 'tree',
        label: `${plant?.emoji || '🌳'} ${plant?.name || 'Arbre'}${opts.variety ? ` (${opts.variety})` : count > 1 ? ` #${i + 1}` : ''}`,
        shape: 'circle',
        x: Math.round((center.x + Math.cos(angle) * dist) * 10) / 10,
        y: Math.round((center.y + Math.sin(angle) * dist) * 10) / 10,
        r: curR,
        adultR: Math.round(adultR),
        stratum: plant?.stratum || 'sous_canopee',
        sun: parentZone.sun || 'full',
        permaZone: 3,
        notes: opts.notes || plant?.notes || '',
      };
      newTrees.push(treeZone);
    }

    // Ajoute les nouveaux symboles arbres dans le même calque que la poche Verger (ou le calque actif)
    const targetLayerId = parentZone._layerId || activeEditTarget;
    if (targetLayerId === 'base') {
      commitBase((b) => ({ ...b, zones: [...(b.zones || []), ...newTrees] }));
    } else {
      commitProjects((list) =>
        list.map((proj) => {
          if (proj.id !== targetLayerId) return proj;
          const activeVar = getActiveVariant(proj);
          return {
            ...proj,
            visible: true,
            variants: (proj.variants || []).map((v) =>
              v.id === activeVar?.id ? { ...v, zones: [...(v.zones || []), ...newTrees] } : v
            ),
          };
        })
      );
    }

    newTrees.forEach((tz) => {
      onAddPlanting({
        id: nextUid('pl'),
        year: opts.year || year,
        season: opts.season || season,
        zoneId: tz.id,
        plantId: plant?.id || 'pommier',
        variety: opts.variety || '',
        quantity: 1,
        status: 'planned',
        sowedAt: '',
        plantedAt: '',
        rating: 0,
        photos: [],
        notes: opts.notes || '',
        ...(opts.customPlantMonths ? { customPlantMonths: opts.customPlantMonths } : {}),
        ...(opts.customHarvestMonths ? { customHarvestMonths: opts.customHarvestMonths } : {}),
        updatedAt: Date.now(),
      });
    });

    setSelectedZoneId(newTrees[0].id);
    onNotify(`🍎 ${count} arbre(s) posé(s) individuellement dans « ${parentZone.label} » — déplacez-les librement sur le plan !`);
  };

  // Détection automatique des arbres existants via IGN LiDAR HD (hauteur & position exactes !)
  const handleLoadLidarTrees = async () => {
    setLoadingLidar(true);
    try {
      const buildingZones = (terrainBase.zones || []).filter((z) => z.type === 'building');
      const detected = await detectExistingTreesFromLidar({
        geoBounds: terrainBase.geoBounds || null,
        lat: state.profile.lat || 48.1173,
        lon: state.profile.lon || -1.6778,
        metersPerPx: mpp,
        buildingZones,
        minHeightM: 3.0,
        maxTrees: 34,
      });
      if (detected.length === 0) {
        onNotify('🌲 Aucun arbre > 3 m détecté sur cette emprise LiDAR HD.');
        return;
      }
      commitBase((b) => ({
        ...b,
        zones: [
          // Conserve les arbres déjà renommés / identifiés par l'utilisateur, remplace les détections brutes précédentes
          ...(b.zones || []).filter((z) => !(z.fromLidar && !z.species)),
          ...detected,
        ],
      }));
      setShowExistingTrees(true);
      const maxH = Math.max(...detected.map((t) => t.heightM || 0));
      onNotify(
        `🌲 ${detected.length} arbres existants détectés via IGN LiDAR HD (jusqu’à ${maxH.toFixed(1)} m) ! Double-cliquez un arbre pour saisir son espèce Pl@ntNet.`
      );
    } catch (err) {
      onNotify(`LiDAR HD : ${err.message || 'impossible de charger les hauteurs IGN.'}`);
    } finally {
      setLoadingLidar(false);
    }
  };

  // =========================================================================
  // IGN Géoplateforme : Cadastre + Orthophoto 20 cm auto-alignée + Topo 1 m
  // =========================================================================
  const loadIgnOrthoForBounds = async (geoBounds) => {
    setLoadingOrtho(true);
    try {
      const { url, dataUrl } = await fetchIgnOrthoDataUrl(geoBounds);
      let bgId = null;
      if (dataUrl) {
        bgId = `ign-ortho-${Date.now()}`;
        await putPhotoLocal(bgId, dataUrl);
      }
      return { url, bgId };
    } finally {
      setLoadingOrtho(false);
    }
  };

  const handleLoadIgnOrthoNow = async () => {
    let bounds = terrainBase.geoBounds;
    if (!bounds) {
      // Calcule une emprise Web Mercator autour du jardin si aucune parcelle cadastrale n'a encore été chargée
      const lat = state.profile.lat || 48.1173;
      const lon = state.profile.lon || -1.6778;
      const [cx, cy] = lonLatToWebMercator(lon, lat);
      const cosLat = Math.cos((lat * Math.PI) / 180);
      const halfWm = ((CANVAS_W * mpp) / 2) / cosLat;
      const halfHm = ((CANVAS_H * mpp) / 2) / cosLat;
      bounds = { minX: cx - halfWm, maxX: cx + halfWm, minY: cy - halfHm, maxY: cy + halfHm };
    }
    try {
      const { url, bgId } = await loadIgnOrthoForBounds(bounds);
      if (!url) throw new Error('Emprise introuvable.');
      commitBase(
        (b) => ({
          ...b,
          geoBounds: bounds,
          aerialSource: 'ign_ortho',
          aerialUrl: url,
          customBackgroundId: bgId || null,
          backgroundOpacity: Math.max(b.backgroundOpacity ?? 0.65, 0.65),
        }),
        false
      );
      onNotify(
        bgId
          ? '🛰️ Photo aérienne IGN BD ORTHO® 20 cm chargée (sans trait bleu) et mise en cache hors-ligne !'
          : '🛰️ Photo aérienne IGN BD ORTHO® 20 cm chargée et alignée sur la parcelle !'
      );
    } catch (err) {
      onNotify(`Vue aérienne IGN : ${err.message || 'réseau indisponible.'}`);
    }
  };

  const handleLoadIgnTopo = async () => {
    setLoadingIgn(true);
    try {
      const fine = await fetchIgnRgeAltiGrid(
        state.profile.lat || 48.1173,
        state.profile.lon || -1.6778,
        mpp,
        terrainBase.geoBounds || null
      );
      commitBase((b) => ({
        ...b,
        topo: { ...b.topo, source: 'ign_rge_alti_1m', ignGrid: fine },
      }));
      onNotify('📡 Vraie altimétrie IGN RGE ALTI® 1 m chargée sur l’emprise exacte et sauvée hors-ligne !');
    } catch (err) {
      onNotify(`IGN : ${err.message || 'réseau indisponible (le modèle local reste actif hors-ligne).'}`);
    } finally {
      setLoadingIgn(false);
    }
  };

  const handleImportCadastre = async ({ useGps = false } = {}) => {
    setLoadingCadastre(true);
    try {
      let queryOpts = { codeInsee: cadInsee.trim(), section: cadSection, numero: cadNumero };
      if (useGps) {
        if (!navigator.geolocation) throw new Error('GPS non disponible sur cet appareil.');
        const pos = await new Promise((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 10000 })
        );
        queryOpts = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      }

      const parcel = await fetchIgnCadastreParcel(queryOpts);

      // 1. Charge automatiquement la photo aérienne IGN 20 cm exactement alignée sur geoBounds (fini le décalage et le trait bleu !)
      const { url: orthoUrl, bgId: orthoBgId } = await loadIgnOrthoForBounds(parcel.geoBounds);

      const baseAfterParcel = {
        ...terrainBase,
        parcelOutline: parcel.points,
        metersPerPx: parcel.metersPerPx,
        geoBounds: parcel.geoBounds,
        aerialSource: 'ign_ortho',
        aerialUrl: orthoUrl || parcel.orthoUrl,
        customBackgroundId: orthoBgId || null,
        backgroundOpacity: 0.7,
        cadastreMeta: {
          parcelRef: parcel.parcelRef,
          commune: parcel.commune,
          contenanceM2: parcel.contenanceM2,
        },
      };

      pushUndo();
      onUpdateTerrainBase(baseAfterParcel);
      onUpdateProfile?.({ lat: parcel.centerLat, lon: parcel.centerLon });
      resetZoom();
      setCadastreOpen(false);
      onNotify(
        `🛰️ Parcelle ${parcel.parcelRef} (${parcel.contenanceM2} m²) + Vue aérienne IGN 20 cm alignée chargées ! Chargement des courbes IGN 1 m…`
      );

      // 2. Enchaîne automatiquement le chargement de la vraie topographie IGN 1 m sur la même emprise exacte
      setLoadingIgn(true);
      try {
        const fine = await fetchIgnRgeAltiGrid(
          parcel.centerLat,
          parcel.centerLon,
          parcel.metersPerPx,
          parcel.geoBounds
        );
        onUpdateTerrainBase({
          ...baseAfterParcel,
          topo: { ...baseAfterParcel.topo, source: 'ign_rge_alti_1m', ignGrid: fine },
        });
        onNotify(`✅ Parcelle ${parcel.parcelRef} + Photo IGN 20 cm + Courbes IGN 1 m parfaitement alignées !`);
      } catch {
        // Garde la parcelle + photo aérienne alignées même si l'API alti est momentanément saturée
      } finally {
        setLoadingIgn(false);
      }
    } catch (err) {
      onNotify(`Cadastre IGN : ${err.message}`);
    } finally {
      setLoadingCadastre(false);
    }
  };

  const handleUploadCustomBackground = async (file) => {
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 1600, 0.85);
      const bgId = `bg-${Date.now()}`;
      await putPhotoLocal(bgId, dataUrl);
      commitBase((b) => ({
        ...b,
        aerialSource: 'custom',
        aerialUrl: null,
        customBackgroundId: bgId,
      }));
      onNotify('🗺️ Image personnelle importée ! Utilisez « Calibrer 2 clics » si besoin.');
    } catch {
      onNotify('Impossible de charger cette image.');
    }
  };

  const duplicateZone = (z) => {
    const copy = JSON.parse(JSON.stringify(z));
    delete copy._layerId;
    delete copy._layerLabel;
    delete copy._layerColor;
    delete copy._projectStatus;
    copy.id = `z-${Date.now()}`;
    copy.locked = false;
    copy.label = `${z.label} (copie)`;
    if (copy.shape === 'polygon') {
      copy.points = copy.points.map((p) => ({ x: p.x + 12 * invZoom, y: p.y + 12 * invZoom }));
    } else {
      copy.x += 12 * invZoom;
      copy.y += 12 * invZoom;
    }
    addZoneToActiveTarget(copy);
    setSelectedZoneId(copy.id);
    onNotify('Zone dupliquée en 1 clic !');
  };

  const selectedZone = displayedZones.find((z) => z.id === selectedZoneId) || null;
  const selectedTopo = displayedTopoMods.find((m) => m.id === selectedTopoId) || null;
  const modalZone = displayedZones.find((z) => z.id === modalZoneId) || null;
  const parcelPathD = useMemo(() => polygonPath(terrainBase.parcelOutline || [], false), [terrainBase.parcelOutline]);

  const profilePaths = useMemo(() => {
    const { basePts, curPts, minZ, maxZ } = sectionProfile;
    const n = curPts.length - 1;
    const px = (i) => 30 + (i / n) * 268;
    const py = (z) => 118 - ((z - minZ) / Math.max(0.5, maxZ - minZ)) * 88;
    let baseD = `M${px(0).toFixed(1)},${py(basePts[0]).toFixed(1)}`;
    let curD = `M${px(0).toFixed(1)},${py(curPts[0]).toFixed(1)}`;
    for (let i = 1; i <= n; i++) {
      baseD += ` L${px(i).toFixed(1)},${py(basePts[i]).toFixed(1)}`;
      curD += ` L${px(i).toFixed(1)},${py(curPts[i]).toFixed(1)}`;
    }
    const areaD = `${curD} L${px(n).toFixed(1)},124 L${px(0).toFixed(1)},124 Z`;
    return { baseD, curD, areaD, startY: py(curPts[0]), endY: py(curPts[n]) };
  }, [sectionProfile]);

  const currentGroup = TOOL_GROUPS.find((g) => g.id === activeGroup) || TOOL_GROUPS[0];
  const visibleProjectCount = projects.filter((p) => p.visible !== false).length;

  return (
    <div className="stack">
      {/* =====================================================================
          BARRE ÉTAT ACTUEL + PROJETS COMBINABLES & VARIANTES (v0.3)
          ===================================================================== */}
      <div className="card-arch no-print stack" style={{ padding: 12, gap: 10 }}>
        <div className="row-between" style={{ gap: 8 }}>
          <div className="row" style={{ gap: 6 }}>
            <button
              className={`btn btn-sm ${viewMode === 'base_only' ? 'btn-primary' : ''}`}
              onClick={() => {
                onSetViewMode('base_only');
                onSetActiveEditTarget('base');
              }}
              title="Revenir au terrain nu / existant sans les projets superposés"
            >
              📍 État actuel seul
            </button>
            <button
              className={`btn btn-sm ${viewMode === 'projects' ? 'btn-primary' : ''}`}
              onClick={() => onSetViewMode('projects')}
              title="Superposer et combiner plusieurs projets & variantes sur le terrain"
            >
              🗂️ Mes Projets ({visibleProjectCount}/{projects.length} actifs)
            </button>
            <button
              className="btn btn-sm btn-accent"
              onClick={() => setNewProjOpen((v) => !v)}
              title="Créer un nouveau projet indépendant sur terrain vierge"
            >
              <FolderPlus size={14} /> + Nouveau projet
            </button>
          </div>

          <div className="row" style={{ gap: 6 }}>
            <span className="badge badge-gold" style={{ fontSize: '0.75rem' }}>
              ✏️ Dessin dans : {activeTargetLabel}
            </span>
          </div>
        </div>

        {newProjOpen && (
          <form onSubmit={handleCreateProject} className="card-warm row" style={{ padding: 10, gap: 8 }}>
            <select
              className="select"
              style={{ width: 'auto', padding: '6px 8px' }}
              value={newProjEmoji}
              onChange={(e) => setNewProjEmoji(e.target.value)}
            >
              <option value="🌿">🌿</option>
              <option value="🥕">🥕</option>
              <option value="🌳">🌳</option>
              <option value="🌊">🌊</option>
              <option value="🏡">🏡</option>
              <option value="🎪">🎪</option>
              <option value="🌸">🌸</option>
            </select>
            <input
              className="input"
              style={{ flex: 1, minWidth: 170 }}
              placeholder="Nom du projet (ex. Verger Sud, Terrasse, Poulailler…)"
              value={newProjName}
              onChange={(e) => setNewProjName(e.target.value)}
            />
            <button type="submit" className="btn btn-primary btn-sm">
              Créer sur terrain vierge
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setNewProjOpen(false)}>
              Annuler
            </button>
          </form>
        )}

        {viewMode === 'base_only' ? (
          <div className="card-warm" style={{ padding: '8px 12px', fontSize: '0.8rem', color: 'var(--muted)' }}>
            📍 <strong>Vue État actuel (Terrain existant / nu)</strong> — Seuls la parcelle cadastrale, la photo aérienne IGN, le relief naturel et les éléments déjà existants sont affichés. Cliquez sur <strong>🗂️ Mes Projets</strong> pour superposer vos aménagements.
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
            {/* Carte fixe : État actuel du terrain */}
            <div
              style={{
                minWidth: 168,
                padding: '8px 10px',
                borderRadius: 12,
                border: activeEditTarget === 'base' ? '1.8px solid var(--primary)' : '1px solid var(--border)',
                background: activeEditTarget === 'base' ? 'var(--primary-soft)' : 'var(--bg)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 6,
                flexShrink: 0,
              }}
            >
              <div className="row-between" style={{ gap: 6 }}>
                <strong style={{ fontSize: '0.8rem', color: 'var(--leaf-deep)' }}>📍 État actuel</strong>
                <span className="badge" style={{ fontSize: '0.68rem', padding: '1px 6px' }}>
                  Base fixe
                </span>
              </div>
              <div style={{ fontSize: '0.73rem', color: 'var(--muted)' }}>
                {(terrainBase.zones || []).length} existant(s) · {(terrainBase.topo?.mods || []).length} topo
              </div>
              <button
                className={`btn btn-sm ${activeEditTarget === 'base' ? 'btn-primary' : ''}`}
                style={{ padding: '4px 8px', fontSize: '0.74rem' }}
                onClick={() => onSetActiveEditTarget('base')}
              >
                {activeEditTarget === 'base' ? '✏️ Édition active' : 'Éditer l’existant'}
              </button>
            </div>

            {/* Cartes des Projets combinables */}
            {projects.map((proj) => {
              const activeVar = getActiveVariant(proj);
              const isEditing = activeEditTarget === proj.id;
              const isVis = proj.visible !== false;
              const statusInfo = PROJECT_STATUSES[proj.status] || PROJECT_STATUSES.idea;
              return (
                <div
                  key={proj.id}
                  style={{
                    minWidth: 238,
                    maxWidth: 270,
                    padding: '8px 10px',
                    borderRadius: 12,
                    border: isEditing ? `2px solid ${proj.color || 'var(--primary)'}` : '1px solid var(--border)',
                    background: isEditing ? '#FFFFFF' : 'var(--bg)',
                    opacity: isVis ? 1 : 0.62,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    flexShrink: 0,
                  }}
                >
                  <div className="row-between" style={{ gap: 6, flexWrap: 'nowrap' }}>
                    <button
                      onClick={() =>
                        commitProjects(
                          (list) => list.map((p) => (p.id === proj.id ? { ...p, visible: !isVis } : p)),
                          false
                        )
                      }
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        fontWeight: 600,
                        fontSize: '0.82rem',
                        color: 'var(--ink)',
                        textAlign: 'left',
                      }}
                      title={isVis ? 'Masquer ce projet sur le plan' : 'Afficher ce projet sur le plan'}
                    >
                      {isVis ? <Eye size={14} color={proj.color || '#3F6255'} /> : <EyeOff size={14} color="#8C8378" />}
                      <span>
                        {proj.emoji || '🌿'} {proj.name}
                      </span>
                    </button>

                    <button
                      className={`btn btn-sm ${isEditing ? 'btn-primary' : ''}`}
                      style={{ padding: '2px 7px', fontSize: '0.72rem' }}
                      onClick={() => {
                        if (!isVis) {
                          commitProjects(
                            (list) => list.map((p) => (p.id === proj.id ? { ...p, visible: true } : p)),
                            false
                          );
                        }
                        onSetActiveEditTarget(proj.id);
                      }}
                    >
                      {isEditing ? '✏️ Actif' : 'Éditer'}
                    </button>
                  </div>

                  {/* Sélecteur de Variante + actions rapides */}
                  <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                    <select
                      className="select"
                      style={{ padding: '3px 6px', fontSize: '0.73rem', flex: 1, minWidth: 0 }}
                      value={activeVar?.id || ''}
                      onChange={(e) =>
                        commitProjects(
                          (list) =>
                            list.map((p) =>
                              p.id === proj.id ? { ...p, activeVariantId: e.target.value, visible: true } : p
                            ),
                          false
                        )
                      }
                    >
                      {(proj.variants || []).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({(v.zones || []).length})
                        </option>
                      ))}
                    </select>
                    <button
                      className="icon-btn"
                      style={{ width: 24, height: 24 }}
                      onClick={() => handleAddBlankVariant(proj.id)}
                      title="Nouvelle variante vierge (terrain nu)"
                    >
                      <Plus size={12} />
                    </button>
                    <button
                      className="icon-btn"
                      style={{ width: 24, height: 24 }}
                      onClick={() => handleCloneVariant(proj.id)}
                      title="Dupliquer cette variante"
                    >
                      <Copy size={12} />
                    </button>
                    <button
                      className="icon-btn"
                      style={{ width: 24, height: 24 }}
                      onClick={() => handleClearActiveVariant(proj.id)}
                      title="Vider cette variante"
                    >
                      <Eraser size={12} />
                    </button>
                  </div>

                  {/* Statut d'avancement (pilote les rappels Planter/Récolter !) + Intégration État actuel */}
                  <div className="row-between" style={{ gap: 4, flexWrap: 'nowrap' }}>
                    <select
                      className="select"
                      style={{
                        padding: '3px 6px',
                        fontSize: '0.72rem',
                        flex: 1,
                        background: statusInfo.triggersReminders ? 'var(--primary-soft)' : 'var(--surface)',
                      }}
                      value={proj.status || 'idea'}
                      title="Validé / En cours / Réalisé activent automatiquement les rappels Planter & Récolter dans Aujourd'hui !"
                      onChange={(e) => {
                        const nextStatus = e.target.value;
                        commitProjects(
                          (list) => list.map((p) => (p.id === proj.id ? { ...p, status: nextStatus } : p)),
                          false
                        );
                        if (PROJECT_STATUSES[nextStatus]?.triggersReminders) {
                          onNotify(`🔔 « ${proj.name} » (${PROJECT_STATUSES[nextStatus].label}) active vos rappels Planter/Récolter !`);
                        }
                      }}
                    >
                      {Object.values(PROJECT_STATUSES).map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.emoji} {st.label}
                        </option>
                      ))}
                    </select>

                    {proj.status === 'done' && ((activeVar?.zones || []).length > 0 || (activeVar?.topoMods || []).length > 0) && (
                      <button
                        className="btn btn-sm btn-primary"
                        style={{ padding: '3px 7px', fontSize: '0.7rem' }}
                        onClick={() => onMergeProjectToBase(proj.id)}
                        title="Fusionner ce projet terminé dans l'État actuel du terrain"
                      >
                        <CheckCheck size={12} /> Intégrer
                      </button>
                    )}

                    <button
                      className="icon-btn"
                      style={{ width: 24, height: 24 }}
                      onClick={() => handleDeleteProject(proj.id)}
                      title="Supprimer ce projet"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* =====================================================================
          BARRE D'OUTILS CONCEPTION & PLANTATIONS
          ===================================================================== */}
      <div className="card no-print" style={{ padding: 12 }}>
        <div className="row-between" style={{ gap: 10 }}>
          <div className="row">
            <button
              className={`btn btn-sm ${mode === 'design' ? 'btn-primary' : ''}`}
              onClick={() => setMode('design')}
            >
              <Mountain size={15} /> Conception &amp; Topo
            </button>
            <button
              className={`btn btn-sm ${mode === 'plantings' ? 'btn-primary' : ''}`}
              onClick={() => {
                setMode('plantings');
                setTool('select');
              }}
            >
              <Sprout size={15} /> Plantations ({year})
            </button>

            {mode === 'plantings' && (
              <div className="row" style={{ gap: 4 }}>
                {[2026, 2027, 2028, 2029].map((y) => (
                  <button
                    key={y}
                    className={`btn btn-sm ${year === y ? 'btn-accent' : ''}`}
                    onClick={() => setYear(y)}
                  >
                    {y}
                  </button>
                ))}
                <select
                  className="select"
                  style={{ width: 'auto', padding: '5px 8px', fontSize: '0.78rem' }}
                  value={season}
                  onChange={(e) => setSeason(e.target.value)}
                >
                  <option value="printemps_ete">🌸 Printemps / Été</option>
                  <option value="automne_hiver">🍂 Automne / Hiver</option>
                </select>
              </div>
            )}
          </div>

          <div className="row" style={{ gap: 6 }}>
            <button
              className="btn btn-sm btn-secondary"
              onClick={() => setAxonoOpen(true)}
              title="Ouvrir la maquette axonométrique 2,5D (relief + maison 3D + arbres LiDAR)"
            >
              <Box size={14} /> Vue Axono
            </button>
            <button
              className={`btn btn-sm ${watercolorMode ? 'btn-accent' : ''}`}
              onClick={() => setWatercolorMode((v) => !v)}
              title="Basculer entre la vue Photo aérienne réaliste et le rendu Carnet d'aquarelle naturaliste"
            >
              {watercolorMode ? <Palette size={14} /> : <ImageIcon size={14} />}
              {watercolorMode ? 'Vue Carnet Aquarelle' : 'Vue Photo Aérienne'}
            </button>
            <button
              className={`btn btn-sm ${terrainBase.lockBase ? 'btn-primary' : ''}`}
              onClick={() => commitBase((b) => ({ ...b, lockBase: !b.lockBase }), false)}
              title="Verrouiller / déverrouiller la maison et les éléments verrouillés de l'état actuel"
            >
              {terrainBase.lockBase ? <Lock size={14} /> : <Unlock size={14} />}
            </button>
            <button className="icon-btn" onClick={handleUndo} disabled={undoStack.length === 0} title="Annuler">
              <Undo2 size={16} />
            </button>
            <button className="icon-btn" onClick={handleRedo} disabled={redoStack.length === 0} title="Rétablir">
              <Redo2 size={16} />
            </button>
            <button className="icon-btn" onClick={() => window.print()} title="Imprimer en A4 paysage">
              <Printer size={16} />
            </button>
          </div>
        </div>

        {/* Palette d'outils par univers */}
        {mode === 'design' && (
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }} className="stack">
            <div className="tool-strip">
              {TOOL_GROUPS.map((g) => (
                <button
                  key={g.id}
                  className={`tool-chip ${activeGroup === g.id ? (g.isTopo ? 'topo-active' : 'active') : ''}`}
                  onClick={() => {
                    setActiveGroup(g.id);
                    if (g.tools[0]) setTool(g.tools[0].id);
                  }}
                >
                  {g.label}
                </button>
              ))}
            </div>

            <div className="row-between" style={{ gap: 8 }}>
              <div className="tool-strip">
                {currentGroup.tools.map((t) => (
                  <button
                    key={t.id}
                    className={`tool-chip ${tool === t.id ? (currentGroup.isTopo ? 'topo-active' : 'active') : ''}`}
                    onClick={() => {
                      setTool(t.id);
                      setDraftPoly([]);
                      setCalibPts([]);
                      if (t.id !== 'measure') setMeasurePts([]);
                    }}
                  >
                    <span>{t.emoji}</span> {t.label}
                  </button>
                ))}
              </div>

              {tool === 'measure' && (
                <div className="row">
                  {measureStats ? (
                    <>
                      <span className="badge badge-gold">📏 Long. : {measureStats.totalM}</span>
                      {measureStats.areaM2 && (
                        <span className="badge badge-ok">Surface : {measureStats.areaM2} m²</span>
                      )}
                      <span className="badge badge-water">
                        Δz {measureStats.deltaZ} m (pente {measureStats.slopePct}%)
                      </span>
                    </>
                  ) : (
                    <span className="badge">Cliquez 2+ points sur le terrain pour mesurer (m ou cm)</span>
                  )}
                  {measurePts.length > 0 && (
                    <button className="btn btn-sm" onClick={() => setMeasurePts([])}>
                      Effacer
                    </button>
                  )}
                </div>
              )}

              {tool.startsWith('topo_') && (
                <div className="row" style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                  <label className="row" style={{ gap: 4 }}>
                    Hauteur/Prof. : <strong>{topoDepthCm} cm</strong>
                    <input
                      type="range"
                      min="15"
                      max="120"
                      step="5"
                      value={topoDepthCm}
                      onChange={(e) => setTopoDepthCm(Number(e.target.value))}
                      style={{ width: 72, accentColor: 'var(--secondary)' }}
                    />
                  </label>
                  <label className="row" style={{ gap: 4 }}>
                    Largeur : <strong>{topoRadiusM.toFixed(1)} m</strong>
                    <input
                      type="range"
                      min="1.5"
                      max="9"
                      step="0.5"
                      value={topoRadiusM}
                      onChange={(e) => setTopoRadiusM(Number(e.target.value))}
                      style={{ width: 72, accentColor: 'var(--secondary)' }}
                    />
                  </label>
                  {tool === 'topo_swale' && (
                    <label className="row" style={{ gap: 4, cursor: 'pointer' }}>
                      <input type="checkbox" checked={swaleBerm} onChange={(e) => setSwaleBerm(e.target.checked)} />
                      Bourrelet aval
                    </label>
                  )}
                </div>
              )}

              {(tool === 'draw_polygon' || tool === 'draw_hedge' || tool === 'draw_orchard' || tool === 'draw_context_pond') && (
                <div className="row">
                  <label className="row" style={{ fontSize: '0.8rem', cursor: 'pointer' }}>
                    <input type="checkbox" checked={smoothPoly} onChange={(e) => setSmoothPoly(e.target.checked)} />
                    Courbe douce
                  </label>
                  <span className="badge">{draftPoly.length} point(s)</span>
                  <button className="btn btn-sm btn-primary" onClick={finishPolygon} disabled={draftPoly.length < 3}>
                    ✓ Fermer la zone
                  </button>
                  {draftPoly.length > 0 && (
                    <button className="btn btn-sm" onClick={() => setDraftPoly([])}>
                      Annuler
                    </button>
                  )}
                </div>
              )}

              {tool === 'calibrate' && (
                <div className="row">
                  <span className="badge badge-gold">
                    {calibPts.length === 0
                      ? 'Cliquez point 1 d’une longueur connue'
                      : calibPts.length === 1
                      ? 'Cliquez point 2'
                      : 'Distance réelle (m) :'}
                  </span>
                  {calibPts.length === 2 && (
                    <>
                      <input
                        type="number"
                        className="input"
                        style={{ width: 78, padding: '5px 8px' }}
                        value={calibMeters}
                        onChange={(e) => setCalibMeters(e.target.value)}
                      />
                      <button className="btn btn-sm btn-primary" onClick={applyCalibration}>
                        Valider échelle
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Barre Recherche « Où est ma plante ? » + Saut rapide par zone */}
      <div className="card no-print stack" style={{ padding: '8px 12px', gap: 8 }}>
        <div className="row-between" style={{ gap: 8 }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
            <Search
              size={14}
              style={{ position: 'absolute', left: 10, top: 10, color: 'var(--muted)', pointerEvents: 'none' }}
            />
            <input
              className="input"
              style={{ padding: '6px 32px 6px 30px', fontSize: '0.82rem' }}
              placeholder="🔍 Où est ma plante ? (ex. menthe, framboisier, radis, pommier, chêne…)"
              value={locateQuery}
              onChange={(e) => {
                setLocateQuery(e.target.value);
                if (!e.target.value.trim()) setLocateZoneId(null);
              }}
            />
            {locateQuery && (
              <button
                type="button"
                onClick={() => {
                  setLocateQuery('');
                  setLocateZoneId(null);
                }}
                style={{
                  position: 'absolute',
                  right: 8,
                  top: 6,
                  fontSize: '0.9rem',
                  color: 'var(--muted)',
                }}
              >
                ×
              </button>
            )}
          </div>

          {locateQuery.trim() && (
            <div className="row" style={{ gap: 5 }}>
              {locateMatches.length === 0 ? (
                <span className="badge">Aucun emplacement trouvé sur les calques affichés</span>
              ) : (
                locateMatches.slice(0, 5).map((m) => (
                  <button
                    key={m.key}
                    className={`btn btn-sm ${locateZoneId === m.zone.id ? 'btn-accent' : ''}`}
                    onClick={() => {
                      focusOnZone(m.zone);
                      setLocateZoneId(m.zone.id);
                    }}
                  >
                    📍 {m.title} <span style={{ opacity: 0.75 }}>({m.zone.label})</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <div className="tool-strip">
          <button className="tool-chip" onClick={resetZoom}>
            <Maximize2 size={13} /> Vue entière ({zoomFactor}%)
          </button>
          {visibleZones
            .filter((z) => z.type !== 'existing_tree')
            .slice(0, 12)
            .map((z) => {
              const t = ZONE_TYPES[z.type] || ZONE_TYPES.bed;
              return (
                <button
                  key={z.id}
                  className={`tool-chip ${selectedZoneId === z.id ? 'active' : ''}`}
                  onClick={() => focusOnZone(z)}
                >
                  <span>{t.emoji}</span> {z.label}
                </button>
              );
            })}
        </div>
      </div>

      {/* =====================================================================
          ESPACE PRINCIPAL : PLAN SVG MULTI-ÉCHELLE (JUSQU'À 2500%) + PANNEAU
          ===================================================================== */}
      <div className="plan-workspace">
        <div className="plan-stage-wrap">
          <div className="plan-hud-pill no-print">
            {hoverElev !== null
              ? `Alt. ${hoverElev.toFixed(2).replace('.', ',')} m`
              : state.profile.city}
            {` · Zoom ${zoomFactor}%`}
            {showGrid ? ` · Grille ${formatMeters(adaptiveGridM)}` : ''}
            {terrainBase.cadastreMeta ? ` · ${terrainBase.cadastreMeta.parcelRef} (${terrainBase.cadastreMeta.contenanceM2} m²)` : ''}
            {isAlignedIgnOrtho ? ' · 🛰️ Ortho IGN' : ''}
            {topo.source === 'ign_rge_alti_1m' ? ' · 📡 1m' : ''}
          </div>

          <div className="plan-zoom-dock no-print">
            <button className="icon-btn" onClick={() => zoomAt(1.45)} title="Zoomer (+ jusqu'à 2500%)">
              <ZoomIn size={17} />
            </button>
            <button className="icon-btn" onClick={() => zoomAt(1 / 1.45)} title="Dézoomer (-)">
              <ZoomOut size={17} />
            </button>
            <button className="icon-btn" onClick={resetZoom} title="Vue entière 100%">
              <Maximize2 size={16} />
            </button>
            <button
              className={`icon-btn ${showGrid ? 'accent' : ''}`}
              onClick={() => setShowGrid((v) => !v)}
              title={`Grille adaptative (${formatMeters(adaptiveGridM)})`}
            >
              <Grid size={16} />
            </button>
            <button
              className={`icon-btn ${tool === 'pan' ? 'accent' : ''}`}
              onClick={() => setTool((prev) => (prev === 'pan' ? 'select' : 'pan'))}
              title="Outil Main (déplacer la carte)"
            >
              <Hand size={16} />
            </button>
          </div>

          <svg
            ref={svgRef}
            className="plan-svg"
            viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
            onWheel={handleWheel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{
              cursor:
                tool === 'pan'
                  ? 'grab'
                  : tool.startsWith('topo_') || tool.startsWith('draw_') || tool === 'calibrate' || tool === 'measure'
                  ? 'crosshair'
                  : 'default',
            }}
          >
            <defs>
              <clipPath id="gardenParcelClip">
                <path d={parcelPathD} />
              </clipPath>
              <pattern
                id="bedPattern"
                width={Math.max(1.2, 5 * invZoom)}
                height={Math.max(1.2, 5 * invZoom)}
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(35)"
              >
                <line
                  x1="0"
                  y1="0"
                  x2="0"
                  y2={Math.max(1.2, 5 * invZoom)}
                  stroke="#2B4C3F"
                  strokeWidth={Math.max(0.15, 0.55 * invZoom)}
                  opacity="0.16"
                />
              </pattern>
            </defs>

            {/* 1. Papier lin parchemin de fond */}
            <rect
              x="-200"
              y="-200"
              width={CANVAS_W + 400}
              height={CANVAS_H + 400}
              fill={watercolorMode ? '#FBF7EF' : '#FAF7F2'}
            />

            {/* 2. Fond aérien (IGN BD ORTHO® 20 cm alignée 1:1 OU photo perso / aperçu) */}
            <image
              href={aerialHref}
              x="0"
              y="0"
              width={CANVAS_W}
              height={CANVAS_H}
              preserveAspectRatio={isAlignedIgnOrtho ? 'none' : 'xMidYMid slice'}
              opacity={
                watercolorMode
                  ? Math.min(terrainBase.backgroundOpacity ?? 0.55, 0.44)
                  : (terrainBase.backgroundOpacity ?? 0.72)
              }
              pointerEvents="none"
            />
            {watercolorMode && (
              <rect
                x="0"
                y="0"
                width={CANVAS_W}
                height={CANVAS_H}
                fill="#F7EFE1"
                opacity="0.28"
                pointerEvents="none"
              />
            )}

            {/* 3. Grille métrique adaptative (5 m -> 1 m -> 50 cm -> 20 cm -> 10 cm) */}
            {showGrid && (
              <g pointerEvents="none" opacity={zoomFactor >= 400 ? '0.32' : '0.2'}>
                {gridLines.xs.map((x, idx) => (
                  <line
                    key={`gx-${idx}`}
                    x1={x}
                    y1={Math.max(0, viewBox.y)}
                    x2={x}
                    y2={Math.min(CANVAS_H, viewBox.y + viewBox.h)}
                    stroke="#8C7B65"
                    strokeWidth={0.55 * invZoom}
                  />
                ))}
                {gridLines.ys.map((y, idx) => (
                  <line
                    key={`gy-${idx}`}
                    x1={Math.max(0, viewBox.x)}
                    y1={y}
                    x2={Math.min(CANVAS_W, viewBox.x + viewBox.w)}
                    y2={y}
                    stroke="#8C7B65"
                    strokeWidth={0.55 * invZoom}
                  />
                ))}
              </g>
            )}

            {/* 4. Lavis hypsométrique subtil */}
            <g clipPath="url(#gardenParcelClip)" pointerEvents="none">
              {hypsoCells.map((c) => (
                <rect key={c.key} x={c.x} y={c.y} width={c.w} height={c.h} fill={c.fill} fillOpacity={c.opacity} />
              ))}
            </g>

            {/* 5. Eau des noues & mares (non masquée pour pouvoir aussi représenter une mare voisine) */}
            <g>
              {displayedTopoMods.map((m) => {
                const isSelTopo = m.id === selectedTopoId;
                if (m.type === 'pond') {
                  return (
                    <g key={m.id} pointerEvents="none">
                      <ellipse
                        cx={m.x}
                        cy={m.y}
                        rx={(m.radius || 30) * 0.72}
                        ry={(m.radius || 30) * 0.56}
                        fill="#1F5C66"
                        fillOpacity="0.36"
                        stroke="#1F5C66"
                        strokeWidth={1.2 * invZoom}
                      />
                      <ellipse
                        cx={m.x - 4}
                        cy={m.y - 3}
                        rx={(m.radius || 30) * 0.38}
                        ry={(m.radius || 30) * 0.24}
                        fill="#FAF7F2"
                        fillOpacity="0.26"
                      />
                    </g>
                  );
                }
                if (m.type === 'swale' && m.points?.length >= 2) {
                  const d = chainToSmoothPath(m.points.map((p) => [p.x, p.y]));
                  return (
                    <g
                      key={m.id}
                      style={{ cursor: tool === 'select' ? 'pointer' : 'default' }}
                      onPointerDown={(e) => {
                        if (tool !== 'select') return;
                        e.stopPropagation();
                        setSelectedTopoId(m.id);
                        setSelectedZoneId(null);
                      }}
                    >
                      <path
                        d={d}
                        fill="none"
                        stroke="#1F5C66"
                        strokeWidth={Math.min(11, Math.max(3 * invZoom, 11 * Math.min(1, invZoom * 1.4)))}
                        strokeLinecap="round"
                        opacity={isSelTopo ? '0.34' : '0.22'}
                      />
                      <path
                        d={d}
                        fill="none"
                        stroke={isSelTopo ? '#C5A467' : '#1F5C66'}
                        strokeWidth={(isSelTopo ? 2.4 : 1.7) * invZoom}
                        strokeLinecap="round"
                        strokeDasharray={`${4 * invZoom} ${3 * invZoom}`}
                        opacity="0.88"
                      />
                    </g>
                  );
                }
                return null;
              })}
            </g>

            {/* 6. Courbes de niveau lissées + étiquettes à taille écran constante */}
            <g clipPath="url(#gardenParcelClip)" pointerEvents="none">
              {contours.lines.map((ln) => (
                <path
                  key={ln.id}
                  d={ln.d}
                  fill="none"
                  stroke={ln.isMajor ? (watercolorMode ? '#4A5D4E' : '#3F6255') : '#6B8F71'}
                  strokeWidth={(ln.isMajor ? 1.5 : 0.75) * invZoom}
                  opacity={ln.isMajor ? 0.88 : 0.5}
                  strokeLinecap="round"
                />
              ))}
              {contours.labels.map((lb) => (
                <g key={lb.id} transform={`translate(${lb.x.toFixed(1)}, ${lb.y.toFixed(1)}) scale(${invZoom})`}>
                  <rect
                    x="-20"
                    y="-7.5"
                    width="40"
                    height="15"
                    rx="5"
                    fill="#FAF7F2"
                    fillOpacity="0.9"
                    stroke="#C5A467"
                    strokeWidth="0.7"
                  />
                  <text x="0" y="3.2" textAnchor="middle" fontSize="9.2" fontFamily="Georgia,serif" fill="#2B4C3F">
                    {lb.text}
                  </text>
                </g>
              ))}
            </g>

            {/* 7. Flèches de ruissellement */}
            <g clipPath="url(#gardenParcelClip)" pointerEvents="none">
              {flowArrows.map((fl) => (
                <path
                  key={fl.id}
                  d={fl.d}
                  fill="none"
                  stroke="#1F5C66"
                  strokeWidth={1.15 * invZoom}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity="0.58"
                />
              ))}
            </g>

            {/* 8. Limite parcellaire cadastrale */}
            <path
              d={parcelPathD}
              fill="none"
              stroke="#2B4C3F"
              strokeWidth={2 * invZoom}
              strokeDasharray={`${7 * invZoom} ${4 * invZoom}`}
              opacity="0.92"
              pointerEvents="none"
            />

            {/* 9. Zones d'aménagement (textes, traits, maison 3D en plan, arbres LiDAR & rangs de semis 20 cm) */}
            {visibleZones.map((z) => {
              const t = ZONE_TYPES[z.type] || ZONE_TYPES.bed;
              const isSelected = z.id === selectedZoneId;
              const isLocated = z.id === locateZoneId;
              const health = getZoneHealthStatus(z.id, year, state.plantings, plantMap, displayedZones);
              const center = zoneCenter(z);

              if (z.shape === 'circle') {
                return (
                  <g
                    key={z.id}
                    onPointerDown={(e) => handleZonePointerDown(e, z)}
                    onDoubleClick={() => setModalZoneId(z.id)}
                    style={{ cursor: 'pointer' }}
                  >
                    <OrganicTreeCanopy
                      zone={z}
                      showAdultCanopy={showAdultCanopy}
                      isSelected={isSelected}
                      watercolorMode={watercolorMode}
                      badgeStatus={health}
                      invZoom={invZoom}
                    />
                    {(z.type !== 'existing_tree' || isSelected || zoomFactor >= 170) && (
                      <text
                        x={z.x}
                        y={
                          z.y +
                          (z.type === 'existing_tree'
                            ? z.r
                            : showAdultCanopy
                            ? Math.max(z.r, z.adultR || z.r)
                            : z.r) +
                          10 * invZoom
                        }
                        textAnchor="middle"
                        fontSize={9.2 * invZoom}
                        fontFamily="Georgia,serif"
                        fill={z.type === 'existing_tree' ? '#1A3329' : '#2B4C3F'}
                        stroke="#FAF7F2"
                        strokeWidth={2.4 * invZoom}
                        paintOrder="stroke"
                        pointerEvents="none"
                      >
                        {z.label}
                      </text>
                    )}
                    {isLocated && (
                      <circle
                        cx={z.x}
                        cy={z.y}
                        r={Math.max(z.r + 6 * invZoom, 16 * invZoom)}
                        fill="none"
                        stroke="#E5A938"
                        strokeWidth={3 * invZoom}
                        strokeDasharray={`${5 * invZoom} ${3 * invZoom}`}
                        pointerEvents="none"
                      />
                    )}
                  </g>
                );
              }

              if (z.shape === 'polygon') {
                const isContextPond = z.type === 'context_pond';
                const isOrchard = z.type === 'orchard';
                return (
                  <g
                    key={z.id}
                    onPointerDown={(e) => handleZonePointerDown(e, z)}
                    onDoubleClick={() => setModalZoneId(z.id)}
                    style={{ cursor: 'pointer' }}
                  >
                    <path
                      d={polygonPath(z.points, z.smooth)}
                      fill={t.fill}
                      fillOpacity={isContextPond ? '0.45' : isOrchard ? '0.2' : isSelected ? '0.6' : '0.42'}
                      stroke={isLocated ? '#E5A938' : isSelected ? '#C5A467' : t.stroke}
                      strokeWidth={(isLocated ? 3 : isSelected ? 2.2 : 1.35) * invZoom}
                      strokeDasharray={isOrchard ? `${5 * invZoom} ${3 * invZoom}` : undefined}
                    />
                    {isContextPond && (
                      <path
                        d={polygonPath(z.points, z.smooth)}
                        fill="none"
                        stroke="#FAF7F2"
                        strokeWidth={0.9 * invZoom}
                        strokeDasharray={`${3 * invZoom} ${4 * invZoom}`}
                        opacity="0.6"
                        pointerEvents="none"
                      />
                    )}
                    <text
                      x={center.x}
                      y={center.y + 3 * invZoom}
                      textAnchor="middle"
                      fontSize={9.2 * invZoom}
                      fontFamily="Georgia,serif"
                      fill={isContextPond ? '#143D44' : '#2C2A29'}
                      stroke="#FAF7F2"
                      strokeWidth={2.3 * invZoom}
                      paintOrder="stroke"
                      pointerEvents="none"
                    >
                      {z.label}
                    </text>
                  </g>
                );
              }

              const cx = z.x + z.w / 2;
              const cy = z.y + z.h / 2;
              const cols = z.subdivisions?.cols || 1;
              const rowsSub = z.subdivisions?.rows || 1;
              const sowingRows = Array.isArray(z.rows) ? z.rows : [];
              const showDetailedRows = sowingRows.length > 0 && zoomFactor >= 220;
              const isReal3dHouse = z.type === 'building' && (z.use3dHouse || z.id === 'z-maison');

              return (
                <g
                  key={z.id}
                  transform={`rotate(${z.rotation || 0} ${cx} ${cy})`}
                  onPointerDown={(e) => handleZonePointerDown(e, z)}
                  onDoubleClick={() => setModalZoneId(z.id)}
                  style={{ cursor: 'pointer' }}
                >
                  <rect
                    x={z.x}
                    y={z.y}
                    width={z.w}
                    height={z.h}
                    rx={z.type === 'building' ? 1.5 * invZoom : 3 * invZoom}
                    fill={t.fill}
                    fillOpacity={
                      isReal3dHouse
                        ? isSelected
                          ? '0.16'
                          : '0.06'
                        : z.type === 'building'
                        ? '0.9'
                        : showDetailedRows
                        ? '0.34'
                        : isSelected
                        ? '0.75'
                        : '0.56'
                    }
                    stroke={isLocated ? '#E5A938' : isSelected ? '#C5A467' : isReal3dHouse ? 'none' : t.stroke}
                    strokeWidth={(isLocated ? 3 : isSelected ? 2.2 : 1.25) * invZoom}
                    strokeDasharray={isReal3dHouse && isSelected ? `${4 * invZoom} ${3 * invZoom}` : undefined}
                  />

                  {/* Emprise architecturale fidèle de la maison 3D du jardin (toit ardoise, jardin d'hiver, terrasse bois) */}
                  {isReal3dHouse && (
                    <House2dFootprint zone={z} metersPerPx={mpp} isSelected={isSelected} invZoom={invZoom} />
                  )}

                  {z.type === 'bed' && !showDetailedRows && (
                    <rect
                      x={z.x}
                      y={z.y}
                      width={z.w}
                      height={z.h}
                      rx={3 * invZoom}
                      fill="url(#bedPattern)"
                      pointerEvents="none"
                    />
                  )}

                  {/* Rangs de semis à l'échelle réelle en centimètres (ex. Radis tous les 20 cm !) */}
                  {sowingRows.length > 0 && (
                    <g pointerEvents="none">
                      {sowingRows.map((sr, srIdx) => {
                        const spacingPx = (Math.max(5, Number(sr.spacingCm) || 20) / 100) / mpp;
                        const bandCount = sowingRows.length;
                        const isAcross = sr.orientation === 'width';
                        const lines = [];

                        if (isAcross) {
                          const bandW = z.w / bandCount;
                          const xStart = z.x + srIdx * bandW;
                          const xEnd = xStart + bandW;
                          let pos = xStart + spacingPx / 2;
                          while (pos < xEnd - spacingPx * 0.15 && lines.length < 40) {
                            lines.push({ x1: pos, y1: z.y + 0.4, x2: pos, y2: z.y + z.h - 0.4 });
                            pos += spacingPx;
                          }
                        } else {
                          const bandH = z.h / bandCount;
                          const yStart = z.y + srIdx * bandH;
                          const yEnd = yStart + bandH;
                          let pos = yStart + spacingPx / 2;
                          while (pos < yEnd - spacingPx * 0.15 && lines.length < 40) {
                            lines.push({ x1: z.x + 0.4, y1: pos, x2: z.x + z.w - 0.4, y2: pos });
                            pos += spacingPx;
                          }
                        }

                        return (
                          <g key={sr.id || srIdx}>
                            {lines.map((ln, li) => (
                              <line
                                key={li}
                                x1={ln.x1}
                                y1={ln.y1}
                                x2={ln.x2}
                                y2={ln.y2}
                                stroke={sr.color || '#2B4C3F'}
                                strokeWidth={Math.min(0.95 * invZoom, Math.max(0.08, spacingPx * 0.24))}
                                strokeDasharray={`${2 * invZoom} ${1.6 * invZoom}`}
                                opacity={zoomFactor >= 220 ? '0.92' : '0.52'}
                              />
                            ))}
                            {zoomFactor >= 320 && lines[0] && (
                              <text
                                x={lines[0].x1 + 1.5 * invZoom}
                                y={lines[0].y1 - 0.8 * invZoom}
                                fontSize={Math.min(7.2 * invZoom, Math.max(0.65, spacingPx * 0.72))}
                                fontWeight="600"
                                fill={sr.color || '#2B4C3F'}
                                stroke="#FAF7F2"
                                strokeWidth={1.4 * invZoom}
                                paintOrder="stroke"
                              >
                                {sr.label || `${sr.spacingCm} cm`}
                              </text>
                            )}
                          </g>
                        );
                      })}
                    </g>
                  )}

                  {cols > 1 &&
                    sowingRows.length === 0 &&
                    Array.from({ length: cols - 1 }).map((_, ci) => (
                      <line
                        key={`c-${ci}`}
                        x1={z.x + ((ci + 1) * z.w) / cols}
                        y1={z.y}
                        x2={z.x + ((ci + 1) * z.w) / cols}
                        y2={z.y + z.h}
                        stroke="#FAF7F2"
                        strokeWidth={0.7 * invZoom}
                        opacity="0.65"
                      />
                    ))}
                  {rowsSub > 1 &&
                    sowingRows.length === 0 &&
                    Array.from({ length: rowsSub - 1 }).map((_, ri) => (
                      <line
                        key={`r-${ri}`}
                        x1={z.x}
                        y1={z.y + ((ri + 1) * z.h) / rowsSub}
                        x2={z.x + z.w}
                        y2={z.y + ((ri + 1) * z.h) / rowsSub}
                        stroke="#FAF7F2"
                        strokeWidth={0.7 * invZoom}
                        opacity="0.65"
                      />
                    ))}

                  {/* Titre de la zone à taille écran constante */}
                  <text
                    x={cx}
                    y={showDetailedRows ? z.y - 3.5 * invZoom : cy + 3 * invZoom}
                    textAnchor="middle"
                    fontSize={(z.h < 14 ? 8.5 : 9.2) * invZoom}
                    fontFamily="Georgia,serif"
                    fontWeight={z.type === 'kids' ? '700' : '500'}
                    fill="#2C2A29"
                    stroke="#FAF7F2"
                    strokeWidth={2.2 * invZoom}
                    paintOrder="stroke"
                    pointerEvents="none"
                  >
                    {z.label}
                  </text>

                  {showSunLayer && (
                    <text
                      x={z.x + 3 * invZoom}
                      y={z.y - 3 * invZoom}
                      fontSize={9.5 * invZoom}
                      pointerEvents="none"
                    >
                      {z.sun === 'shade' ? '☁️' : z.sun === 'partial' ? '⛅' : '☀️'}
                    </text>
                  )}
                  {showPermaLayer && (
                    <text
                      x={z.x + z.w - 10 * invZoom}
                      y={z.y - 3 * invZoom}
                      fontSize={8.5 * invZoom}
                      fontWeight="700"
                      fill="#1F5C66"
                      pointerEvents="none"
                    >
                      Z{z.permaZone ?? 1}
                    </text>
                  )}
                  {health.count > 0 && (
                    <g transform={`translate(${z.x + z.w}, ${z.y}) scale(${invZoom})`}>
                      <circle
                        cx="0"
                        cy="0"
                        r="6.5"
                        fill={health.hasWarning ? '#7A283B' : '#3F6255'}
                        stroke="#FAF7F2"
                        strokeWidth="1.2"
                      />
                      <text x="0" y="3" textAnchor="middle" fontSize="8" fill="#FAF7F2" fontWeight="700">
                        {health.hasWarning ? '!' : health.count}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Poignée de ROTATION directe à l'œil pour toute zone rectangulaire sélectionnée (y compris la maison une fois déverrouillée !) */}
            {mode === 'design' &&
              tool === 'select' &&
              selectedZone?.shape === 'rect' &&
              !(terrainBase.lockBase && (selectedZone.locked || selectedZone.type === 'building')) && (() => {
                const cx = selectedZone.x + selectedZone.w / 2;
                const cy = selectedZone.y + selectedZone.h / 2;
                const handleY = selectedZone.y - 18 * invZoom;
                return (
                  <g transform={`rotate(${selectedZone.rotation || 0} ${cx} ${cy})`}>
                    <line
                      x1={cx}
                      y1={selectedZone.y}
                      x2={cx}
                      y2={handleY}
                      stroke="#C5A467"
                      strokeWidth={1.6 * invZoom}
                      strokeDasharray={`${3 * invZoom} ${2 * invZoom}`}
                      pointerEvents="none"
                    />
                    <g
                      transform={`translate(${cx}, ${handleY}) scale(${invZoom})`}
                      style={{ cursor: 'grab' }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        pushUndo();
                        pointerStateRef.current.rotateZone = { id: selectedZone.id, cx, cy };
                      }}
                    >
                      <circle r="8.5" fill="#E5A938" stroke="#2C2A29" strokeWidth="1.5" />
                      <text y="3.5" textAnchor="middle" fontSize="10" fontWeight="700" fill="#2C2416">
                        ↻
                      </text>
                      <rect
                        x="12"
                        y="-7.5"
                        width="34"
                        height="15"
                        rx="5"
                        fill="#FAF7F2"
                        stroke="#C5A467"
                        strokeWidth="0.9"
                      />
                      <text x="29" y="3" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#2C2A29">
                        {Math.round(selectedZone.rotation || 0)}°
                      </text>
                    </g>
                  </g>
                );
              })()}

            {/* Cible lumineuse de la recherche « Où est ma plante ? » */}
            {locateZoneId && (() => {
              const lz = visibleZones.find((z) => z.id === locateZoneId);
              if (!lz) return null;
              const c = zoneCenter(lz);
              return (
                <g transform={`translate(${c.x}, ${c.y}) scale(${invZoom})`} pointerEvents="none">
                  <circle r="22" fill="#E5A938" fillOpacity="0.18" stroke="#C75C30" strokeWidth="2.2" strokeDasharray="5 3" />
                  <circle r="11" fill="none" stroke="#E5A938" strokeWidth="2.2" />
                  <circle r="3" fill="#C75C30" />
                </g>
              );
            })()}

            {/* Poignées d'édition des sommets à taille écran constante */}
            {mode === 'design' && tool === 'select' && selectedZone?.shape === 'polygon' && (
              <g>
                {selectedZone.points.map((pt, idx) => {
                  const nextPt = selectedZone.points[(idx + 1) % selectedZone.points.length];
                  const mid = { x: (pt.x + nextPt.x) / 2, y: (pt.y + nextPt.y) / 2 };
                  return (
                    <React.Fragment key={`zv-${idx}`}>
                      <circle
                        cx={mid.x}
                        cy={mid.y}
                        r={4.2 * invZoom}
                        fill="#FAF7F2"
                        stroke="#5D8B68"
                        strokeWidth={1.2 * invZoom}
                        style={{ cursor: 'copy' }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          insertVertex('zone', selectedZone.id, idx, mid);
                        }}
                      />
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={5.8 * invZoom}
                        fill="#E5A938"
                        stroke="#2C2A29"
                        strokeWidth={1.4 * invZoom}
                        style={{ cursor: 'move' }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          pushUndo();
                          pointerStateRef.current.dragVertex = { kind: 'zone', id: selectedZone.id, index: idx };
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          removeVertex('zone', selectedZone.id, idx);
                        }}
                      />
                    </React.Fragment>
                  );
                })}
              </g>
            )}

            {mode === 'design' &&
              tool === 'select' &&
              selectedTopo?.type === 'swale' &&
              Array.isArray(selectedTopo.points) && (
                <g>
                  {selectedTopo.points.map((pt, idx) => {
                    const nextPt = selectedTopo.points[idx + 1];
                    const mid = nextPt ? { x: (pt.x + nextPt.x) / 2, y: (pt.y + nextPt.y) / 2 } : null;
                    return (
                      <React.Fragment key={`tv-${idx}`}>
                        {mid && (
                          <circle
                            cx={mid.x}
                            cy={mid.y}
                            r={4.2 * invZoom}
                            fill="#FAF7F2"
                            stroke="#1F5C66"
                            strokeWidth={1.2 * invZoom}
                            style={{ cursor: 'copy' }}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              insertVertex('topo', selectedTopo.id, idx, mid);
                            }}
                          />
                        )}
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={5.8 * invZoom}
                          fill="#1F5C66"
                          stroke="#FAF7F2"
                          strokeWidth={1.5 * invZoom}
                          style={{ cursor: 'move' }}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            pushUndo();
                            pointerStateRef.current.dragVertex = { kind: 'topo', id: selectedTopo.id, index: idx };
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            removeVertex('topo', selectedTopo.id, idx);
                          }}
                        />
                      </React.Fragment>
                    );
                  })}
                </g>
              )}

            {/* Brouillon polygone */}
            {draftPoly.length > 0 && (
              <g pointerEvents="none">
                <path
                  d={polygonPath(draftPoly, smoothPoly)}
                  fill="#C75C30"
                  fillOpacity="0.24"
                  stroke="#C75C30"
                  strokeWidth={1.8 * invZoom}
                  strokeDasharray={`${4 * invZoom} ${3 * invZoom}`}
                />
                {draftPoly.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.x}
                    cy={p.y}
                    r={4 * invZoom}
                    fill="#FAF7F2"
                    stroke="#C75C30"
                    strokeWidth={1.5 * invZoom}
                  />
                ))}
              </g>
            )}

            {/* Tracé de mesure à la volée */}
            {measurePts.length > 0 && (
              <g pointerEvents="none">
                {measurePts.length >= 2 && (
                  <path
                    d={
                      measurePts
                        .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
                        .join(' ') + (measurePts.length >= 3 ? ' Z' : '')
                    }
                    fill="#E5A938"
                    fillOpacity={measurePts.length >= 3 ? '0.18' : '0'}
                    stroke="#C75C30"
                    strokeWidth={2 * invZoom}
                    strokeDasharray={`${5 * invZoom} ${3 * invZoom}`}
                  />
                )}
                {measureStats?.segs.map((s, idx) => (
                  <g key={idx} transform={`translate(${s.mx.toFixed(1)}, ${s.my.toFixed(1)}) scale(${invZoom})`}>
                    <rect
                      x="-22"
                      y="-8"
                      width="44"
                      height="15"
                      rx="5"
                      fill="#FAF7F2"
                      stroke="#C75C30"
                      strokeWidth="0.9"
                    />
                    <text y="3" textAnchor="middle" fontSize="9.2" fontWeight="700" fill="#7A283B">
                      {s.lenM >= 1 ? `${s.lenM.toFixed(1).replace('.', ',')}m` : `${Math.round(s.lenM * 100)}cm`}
                    </text>
                  </g>
                ))}
                {measurePts.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.x}
                    cy={p.y}
                    r={4.2 * invZoom}
                    fill="#C75C30"
                    stroke="#FAF7F2"
                    strokeWidth={1.3 * invZoom}
                  />
                ))}
              </g>
            )}

            {/* Ligne de calibrage 2 clics */}
            {calibPts.length > 0 && (
              <g pointerEvents="none">
                {calibPts.length === 2 && (
                  <line
                    x1={calibPts[0].x}
                    y1={calibPts[0].y}
                    x2={calibPts[1].x}
                    y2={calibPts[1].y}
                    stroke="#E5A938"
                    strokeWidth={2.4 * invZoom}
                  />
                )}
                {calibPts.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.x}
                    cy={p.y}
                    r={5 * invZoom}
                    fill="#E5A938"
                    stroke="#2C2416"
                    strokeWidth={1.5 * invZoom}
                  />
                ))}
              </g>
            )}

            {/* Ligne de coupe topographique A -> B */}
            {topo.showSection && terrainBase.sectionLine && (
              <g>
                <line
                  x1={terrainBase.sectionLine.ax}
                  y1={terrainBase.sectionLine.ay}
                  x2={terrainBase.sectionLine.bx}
                  y2={terrainBase.sectionLine.by}
                  stroke="#C75C30"
                  strokeWidth={1.5 * invZoom}
                  strokeDasharray={`${6 * invZoom} ${4 * invZoom}`}
                  pointerEvents="none"
                />
                <g
                  transform={`translate(${terrainBase.sectionLine.ax}, ${terrainBase.sectionLine.ay}) scale(${invZoom})`}
                  style={{ cursor: 'move' }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    pointerStateRef.current.dragSectionPin = 'A';
                  }}
                >
                  <circle r="10" fill="#FAF7F2" stroke="#C75C30" strokeWidth="1.8" />
                  <text y="3.8" textAnchor="middle" fontSize="10" fontWeight="700" fill="#C75C30">
                    A
                  </text>
                </g>
                <g
                  transform={`translate(${terrainBase.sectionLine.bx}, ${terrainBase.sectionLine.by}) scale(${invZoom})`}
                  style={{ cursor: 'move' }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    pointerStateRef.current.dragSectionPin = 'B';
                  }}
                >
                  <circle r="10" fill="#FAF7F2" stroke="#1F5C66" strokeWidth="1.8" />
                  <text y="3.8" textAnchor="middle" fontSize="10" fontWeight="700" fill="#1F5C66">
                    B
                  </text>
                </g>
              </g>
            )}

            {/* Rose des vents ancrée dans le coin haut-gauche du viewport */}
            {showCompass && (
              <CompassRose
                x={viewBox.x + 38 * invZoom}
                y={viewBox.y + 48 * invZoom}
                angleDeg={terrainBase.northAngleDeg || 0}
                scale={invZoom * 0.88}
              />
            )}

            {/* Barre d'échelle dynamique 100% vraie à l'écran et à l'impression (s'adapte de 20 m jusqu'à 10 cm !) */}
            <g
              transform={`translate(${viewBox.x + 14 * invZoom}, ${viewBox.y + viewBox.h - 14 * invZoom})`}
              pointerEvents="none"
            >
              <rect
                x={-6 * invZoom}
                y={-16 * invZoom}
                width={scaleBar.lenSvg + 56 * invZoom}
                height={23 * invZoom}
                rx={7 * invZoom}
                fill="#FAF7F2"
                fillOpacity="0.94"
                stroke="#C5A467"
                strokeWidth={0.9 * invZoom}
              />
              <line x1="0" y1="0" x2={scaleBar.lenSvg} y2="0" stroke="#2C2A29" strokeWidth={2 * invZoom} />
              <line x1="0" y1={-4 * invZoom} x2="0" y2={4 * invZoom} stroke="#2C2A29" strokeWidth={1.4 * invZoom} />
              <line
                x1={scaleBar.lenSvg}
                y1={-4 * invZoom}
                x2={scaleBar.lenSvg}
                y2={4 * invZoom}
                stroke="#2C2A29"
                strokeWidth={1.4 * invZoom}
              />
              <text
                x={scaleBar.lenSvg + 7 * invZoom}
                y={3.5 * invZoom}
                fontSize={10 * invZoom}
                fontWeight="600"
                fill="#2C2A29"
              >
                {scaleBar.label}
              </text>
            </g>
          </svg>
        </div>

        {/* ===================================================================
            PANNEAU LATÉRAL : SÉLECTION + TOPO/CADASTRE/IGN + CALQUES
            =================================================================== */}
        <div className="stack">
          {selectedZone ? (
            <div className="card-arch stack" style={{ gap: 10 }}>
              <div className="row-between">
                <span className="badge badge-gold">
                  {(ZONE_TYPES[selectedZone.type] || ZONE_TYPES.bed).emoji}{' '}
                  {(ZONE_TYPES[selectedZone.type] || ZONE_TYPES.bed).label}
                </span>
                <span className="badge" style={{ fontSize: '0.72rem' }}>
                  {selectedZone._layerLabel}
                </span>
              </div>
              <h3 className="serif" style={{ margin: 0, color: 'var(--primary)' }}>
                {selectedZone.label}
              </h3>
              {selectedZone.shape === 'polygon' && (
                <div style={{ fontSize: '0.78rem', color: 'var(--leaf-deep)' }}>
                  ✨ Glissez les poignées dorées pour remodeler la courbe, cliquez les ronds blancs pour ajouter un sommet, double-cliquez un sommet pour le retirer.
                </div>
              )}
              {(selectedZone.type === 'bed' || selectedZone.type === 'kids') && (
                <div style={{ fontSize: '0.78rem', color: 'var(--leaf-deep)' }}>
                  📏 Ouvrez <strong>Cultures &amp; Rangs (cm)</strong> pour ajouter des rangs de radis (20 cm), carottes (25 cm)… visibles en zoomant !
                </div>
              )}
              {selectedZone.notes && (
                <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--muted)' }}>{selectedZone.notes}</p>
              )}
              <div className="row">
                <button className="btn btn-primary btn-sm" onClick={() => setModalZoneId(selectedZone.id)}>
                  🌱 Cultures ({year}) &amp; Rangs cm
                </button>
                <button className="btn btn-sm" onClick={() => focusOnZone(selectedZone)}>
                  <ZoomIn size={14} /> Zoomer
                </button>
                <button className="btn btn-sm" onClick={() => duplicateZone(selectedZone)}>
                  <Copy size={14} /> Dupliquer
                </button>
                {!selectedZone.locked && (
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={() => {
                      deleteZoneAnywhere(selectedZone.id);
                      setSelectedZoneId(null);
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>
          ) : selectedTopo ? (
            <div className="card-arch stack" style={{ gap: 8 }}>
              <span className="badge badge-water">🌊 Noue sélectionnée ({selectedTopo._layerLabel})</span>
              <strong className="serif">{selectedTopo.label}</strong>
              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--muted)' }}>
                Glissez les points bleu paon pour suivre une courbe de niveau, cliquez les points blancs pour affiner, ou double-cliquez un point pour le retirer.
              </p>
            </div>
          ) : (
            <div className="card-warm" style={{ fontSize: '0.83rem', color: 'var(--muted)' }}>
              💡 Zoomez jusqu’à <strong>2500 %</strong> (grille auto jusqu’à <strong>10 cm</strong>) pour voir vos rangs de radis espacés de 20 cm. Touchez une zone pour régler ses rangs ou cultures.
            </div>
          )}

          {/* Atelier Topographie, IGN 1 m & Cadastre + Orthophoto auto-alignée */}
          <div className="card stack" style={{ gap: 10 }}>
            <div className="row-between">
              <h3 className="serif" style={{ margin: 0, color: 'var(--secondary)' }}>
                ⛰️ Courbes de niveau &amp; Coupe A → B
              </h3>
              <select
                className="select"
                style={{ width: 'auto', padding: '4px 8px', fontSize: '0.78rem' }}
                value={topo.contourStep || 0.25}
                onChange={(e) =>
                  commitBase((b) => ({ ...b, topo: { ...b.topo, contourStep: Number(e.target.value) } }), false)
                }
              >
                <option value={0.1}>Pas 10 cm</option>
                <option value={0.2}>Pas 20 cm</option>
                <option value={0.25}>Pas 25 cm</option>
                <option value={0.5}>Pas 50 cm</option>
              </select>
            </div>

            <div style={{ background: 'var(--bg)', borderRadius: 12, border: '1px solid var(--border)', padding: 10 }}>
              <svg viewBox="0 0 320 144" style={{ width: '100%', height: 'auto', display: 'block' }}>
                <defs>
                  <pattern
                    id="soilCutHatch"
                    width="7"
                    height="7"
                    patternUnits="userSpaceOnUse"
                    patternTransform="rotate(42)"
                  >
                    <line x1="0" y1="0" x2="0" y2="7" stroke="#6C655D" strokeWidth="0.9" opacity="0.28" />
                  </pattern>
                </defs>
                <line x1="30" y1="30" x2="298" y2="30" stroke="#E5DCCD" strokeDasharray="3 3" />
                <line x1="30" y1="74" x2="298" y2="74" stroke="#E5DCCD" strokeDasharray="3 3" />
                <line x1="30" y1="120" x2="298" y2="120" stroke="#C5A467" />
                <text x="4" y="34" fontSize="10" fill="#6C655D">
                  {Math.round(sectionProfile.maxZ)}m
                </text>
                <text x="4" y="122" fontSize="10" fill="#6C655D">
                  {Math.round(sectionProfile.minZ)}m
                </text>
                <path d={profilePaths.areaD} fill="#E8DFD1" opacity="0.55" />
                <path d={profilePaths.areaD} fill="url(#soilCutHatch)" />
                <path d={profilePaths.baseD} fill="none" stroke="#8C8378" strokeWidth="1.3" strokeDasharray="4 3" />
                <path d={profilePaths.curD} fill="none" stroke="var(--primary)" strokeWidth="2.3" strokeLinecap="round" />
                <circle cx="30" cy={profilePaths.startY} r="4" fill="#C75C30" stroke="#2C2A29" strokeWidth="1" />
                <circle cx="298" cy={profilePaths.endY} r="4" fill="#1F5C66" stroke="#2C2A29" strokeWidth="1" />
                <text x="28" y="139" fontSize="10.5" fontWeight="700" fill="#C75C30">
                  A (Haut)
                </text>
                <text x="164" y="139" textAnchor="middle" fontSize="10" fill="#6C655D">
                  {sectionProfile.lengthM} m · Pente {sectionProfile.slopePct}%
                </text>
                <text x="298" y="139" textAnchor="end" fontSize="10.5" fontWeight="700" fill="#1F5C66">
                  B (Bas)
                </text>
              </svg>
            </div>

            <div className="row-between" style={{ fontSize: '0.8rem' }}>
              <span className="badge badge-water">Déblai : {cutFill.cutM3} m³</span>
              <span className="badge badge-gold">Remblai : {cutFill.fillM3} m³</span>
              <span className="badge">{displayedTopoMods.length} modelage(s)</span>
            </div>

            {displayedTopoMods.length > 0 && (
              <div className="row" style={{ gap: 5 }}>
                {displayedTopoMods.map((m) => (
                  <span
                    key={m.id}
                    className={`badge ${selectedTopoId === m.id ? 'badge-water' : ''}`}
                    style={{ gap: 6, cursor: m.type === 'swale' ? 'pointer' : 'default' }}
                    onClick={() => {
                      if (m.type === 'swale') {
                        setTool('select');
                        setSelectedTopoId(m.id);
                        setSelectedZoneId(null);
                      }
                    }}
                  >
                    {m.type === 'swale' ? '🌊' : m.type === 'mound' ? '⛰️' : m.type === 'pond' ? '💧' : '📐'}{' '}
                    {m.label}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteTopoModAnywhere(m.id);
                        if (selectedTopoId === m.id) setSelectedTopoId(null);
                      }}
                      aria-label="Supprimer ce modelage"
                      style={{ color: 'var(--highlight)', fontWeight: 700 }}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="row" style={{ gap: 6 }}>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => setCadastreOpen((v) => !v)}
                style={{ flex: 1 }}
              >
                <MapPin size={14} /> 🗺️ Cadastre + Photo
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={handleLoadIgnTopo}
                disabled={loadingIgn}
                style={{ flex: 1 }}
              >
                <Download size={14} />
                {loadingIgn ? 'IGN 1m…' : '📡 Topo 1m'}
              </button>
              <button
                className="btn btn-accent btn-sm"
                onClick={handleLoadLidarTrees}
                disabled={loadingLidar}
                title="Détecter automatiquement les arbres existants (parcelle + abords voisins) via IGN LiDAR HD"
                style={{ flex: 1 }}
              >
                <Trees size={14} />
                {loadingLidar ? 'LiDAR…' : '🌲 Arbres LiDAR'}
              </button>
              {displayedTopoMods.length > 0 && (
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    if (activeEditTarget === 'base') {
                      commitBase((b) => ({ ...b, topo: { ...b.topo, mods: [] } }));
                    } else {
                      commitProjects((list) =>
                        list.map((p) => {
                          if (p.id !== activeEditTarget) return p;
                          const cur = getActiveVariant(p);
                          return {
                            ...p,
                            variants: (p.variants || []).map((v) =>
                              v.id === cur?.id ? { ...v, topoMods: [] } : v
                            ),
                          };
                        })
                      );
                    }
                    onNotify('Modelages topo réinitialisés sur le calque actif.');
                  }}
                  title="Effacer les modelages topo du calque actif"
                >
                  <RotateCcw size={14} />
                </button>
              )}
            </div>

            {cadastreOpen && (
              <div className="card-warm stack" style={{ gap: 8, padding: 10 }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--primary)' }}>
                  Importer votre parcelle cadastrale IGN → charge automatiquement la vue aérienne 20 cm alignée + les courbes 1 m !
                </div>
                <div className="grid-3" style={{ gap: 6 }}>
                  <input
                    className="input"
                    placeholder="Code INSEE (5 ch.)"
                    value={cadInsee}
                    onChange={(e) => {
                      setCadInsee(e.target.value);
                      onUpdateProfile?.({ inseeCode: e.target.value.trim() });
                    }}
                  />
                  <input
                    className="input"
                    placeholder="Section (ex. AB)"
                    value={cadSection}
                    onChange={(e) => setCadSection(e.target.value)}
                  />
                  <input
                    className="input"
                    placeholder="Numéro (ex. 123)"
                    value={cadNumero}
                    onChange={(e) => setCadNumero(e.target.value)}
                  />
                </div>
                <div className="row">
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={loadingCadastre || !cadInsee.trim() || !cadSection.trim() || !cadNumero.trim()}
                    onClick={() => handleImportCadastre({ useGps: false })}
                  >
                    {loadingCadastre ? 'Chargement IGN…' : 'Charger parcelle + vue aérienne'}
                  </button>
                  <button
                    className="btn btn-sm"
                    disabled={loadingCadastre}
                    onClick={() => handleImportCadastre({ useGps: true })}
                  >
                    📍 Via GPS sur place
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Calques & Fond aérien */}
          <div className="card stack no-print" style={{ gap: 10 }}>
            <div className="row-between">
              <h3 className="serif" style={{ margin: 0, color: 'var(--primary)', fontSize: '1rem' }}>
                <Layers size={15} style={{ verticalAlign: -2, marginRight: 5 }} />
                Calques &amp; Vue aérienne
              </h3>
              <div className="row" style={{ gap: 5 }}>
                <button
                  className="btn btn-sm"
                  disabled={loadingOrtho}
                  onClick={handleLoadIgnOrthoNow}
                  title="Charger ou rafraîchir la vue aérienne officielle IGN 20 cm (sans trait bleu)"
                >
                  <Satellite size={14} /> {loadingOrtho ? 'IGN…' : 'Photo IGN'}
                </button>
                <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                  <ImageIcon size={14} /> Perso
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => handleUploadCustomBackground(e.target.files?.[0])}
                  />
                </label>
              </div>
            </div>

            <label className="row-between" style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
              <span>Opacité vue aérienne ({Math.round((terrainBase.backgroundOpacity ?? 0.55) * 100)}%)</span>
              <input
                type="range"
                min="0"
                max="100"
                value={Math.round((terrainBase.backgroundOpacity ?? 0.55) * 100)}
                onChange={(e) =>
                  commitBase((b) => ({ ...b, backgroundOpacity: Number(e.target.value) / 100 }), false)
                }
                style={{ width: 120, accentColor: 'var(--primary)' }}
              />
            </label>

            <div className="grid-2" style={{ gap: 6, fontSize: '0.82rem' }}>
              <label className="row" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={topo.showContours !== false}
                  onChange={(e) =>
                    commitBase((b) => ({ ...b, topo: { ...b.topo, showContours: e.target.checked } }), false)
                  }
                />
                Courbes de niveau
              </label>
              <label className="row" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={topo.showHypso !== false}
                  onChange={(e) =>
                    commitBase((b) => ({ ...b, topo: { ...b.topo, showHypso: e.target.checked } }), false)
                  }
                />
                Lavis d’altitude
              </label>
              <label className="row" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={topo.showFlow !== false}
                  onChange={(e) =>
                    commitBase((b) => ({ ...b, topo: { ...b.topo, showFlow: e.target.checked } }), false)
                  }
                />
                💧 Ruissellement
              </label>
              <label className="row" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={topo.showSection !== false}
                  onChange={(e) =>
                    commitBase((b) => ({ ...b, topo: { ...b.topo, showSection: e.target.checked } }), false)
                  }
                />
                📏 Coupe A → B
              </label>
              <label className="row" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={showExistingTrees}
                  onChange={(e) => setShowExistingTrees(e.target.checked)}
                />
                🌲 Arbres LiDAR / Contexte
              </label>
              <label className="row" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={showAdultCanopy}
                  onChange={(e) => setShowAdultCanopy(e.target.checked)}
                />
                🌳 Canopée 10 ans
              </label>
              <label className="row" style={{ cursor: 'pointer' }}>
                <input type="checkbox" checked={showSunLayer} onChange={(e) => setShowSunLayer(e.target.checked)} />
                ☀️ Ensoleillement
              </label>
              <label className="row" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={showPermaLayer}
                  onChange={(e) => setShowPermaLayer(e.target.checked)}
                />
                Zones perma 1–5
              </label>
              <label className="row" style={{ cursor: 'pointer' }}>
                <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
                Grille auto ({formatMeters(adaptiveGridM)})
              </label>
              <label className="row" style={{ cursor: 'pointer' }}>
                <input type="checkbox" checked={showCompass} onChange={(e) => setShowCompass(e.target.checked)} />
                <Compass size={13} /> Boussole
              </label>
            </div>
          </div>
        </div>
      </div>

      {modalZone && (
        <ZoneDetailModal
          zone={modalZone}
          year={year}
          season={season}
          allZones={displayedZones}
          allPlants={allPlants}
          plantings={state.plantings}
          metersPerPx={mpp}
          onClose={() => setModalZoneId(null)}
          onUpdateZone={(updated) => {
            const clean = { ...updated };
            delete clean._layerId;
            delete clean._layerLabel;
            delete clean._layerColor;
            delete clean._projectStatus;
            updateZoneAnywhere(updated.id, () => clean);
          }}
          onDeleteZone={(zoneId) => {
            deleteZoneAnywhere(zoneId);
            setSelectedZoneId(null);
          }}
          onDuplicateZone={duplicateZone}
          onSpawnTreeInZone={handleSpawnTreeInZone}
          onAddPlanting={onAddPlanting}
          onUpdatePlanting={onUpdatePlanting}
          onDeletePlanting={onDeletePlanting}
          onNotify={onNotify}
        />
      )}

      {axonoOpen && (
        <AxonoViewModal
          currentGrid={currentGrid}
          parcelOutline={terrainBase.parcelOutline}
          displayedZones={visibleZones}
          displayedTopoMods={displayedTopoMods}
          metersPerPx={mpp}
          onClose={() => setAxonoOpen(false)}
        />
      )}
    </div>
  );
}
