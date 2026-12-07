import { createInitialState, createStarterProjects, createStarterTerrainBase } from '../data/initialState';
import { GoogleDriveAdapter } from './GoogleDriveAdapter';
import { getPhotoLocal, putPhotoLocal } from './photoStore';

const LOCAL_KEY = 'appli_jardin_state_v1';

export const driveAdapter = new GoogleDriveAdapter();

export function mergeByTimestamp(localList = [], remoteList = []) {
  const map = new Map();
  for (const item of remoteList || []) {
    if (item?.id) map.set(item.id, item);
  }
  for (const item of localList || []) {
    if (!item?.id) continue;
    const prev = map.get(item.id);
    if (!prev || (item.updatedAt || 0) >= (prev.updatedAt || 0)) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

function stripPhotosForStorage(items = []) {
  return (items || []).map((item) => {
    if (!Array.isArray(item.photos) || item.photos.length === 0) return item;
    return {
      ...item,
      photos: item.photos.map((ph) => {
        if (ph.dataUrl && ph.id) putPhotoLocal(ph.id, ph.dataUrl);
        return {
          id: ph.id,
          driveFileId: ph.driveFileId || null,
          addedAt: ph.addedAt || new Date().toISOString(),
          caption: ph.caption || '',
        };
      }),
    };
  });
}

/**
 * Migration douce et sans perte des sauvegardes v0.1/v0.2 (`plans[]`) vers v0.3 (`terrainBase` + `projects[]`).
 */
export function migrateStateToV3(parsed) {
  const def = createInitialState();
  if (!parsed || typeof parsed !== 'object') return def;

  let terrainBase = parsed.terrainBase || null;
  let projects = Array.isArray(parsed.projects) && parsed.projects.length > 0 ? parsed.projects : null;

  // Migration depuis l'ancien format `plans[]`
  if (!terrainBase) {
    const base = createStarterTerrainBase();
    const legacyPlan = Array.isArray(parsed.plans)
      ? parsed.plans.find((p) => p.id === parsed.activePlanId) || parsed.plans[0]
      : null;
    if (legacyPlan) {
      terrainBase = {
        ...base,
        metersPerPx: legacyPlan.metersPerPx || base.metersPerPx,
        northAngleDeg: legacyPlan.northAngleDeg ?? 0,
        lockBase: legacyPlan.lockBase ?? true,
        backgroundOpacity: legacyPlan.backgroundOpacity ?? 0.55,
        customBackgroundId: legacyPlan.customBackgroundId || null,
        parcelOutline: legacyPlan.parcelOutline || base.parcelOutline,
        cadastreMeta: legacyPlan.cadastreMeta || null,
        sectionLine: legacyPlan.sectionLine || base.sectionLine,
        topo: {
          ...base.topo,
          ...(legacyPlan.topo || {}),
          mods: [],
        },
        zones: (legacyPlan.zones || []).filter((z) => z.type === 'building' || z.locked),
      };
      if (terrainBase.zones.length === 0) terrainBase.zones = base.zones;
    } else {
      terrainBase = base;
    }
  } else {
    terrainBase = {
      ...createStarterTerrainBase(),
      ...terrainBase,
      topo: { ...createStarterTerrainBase().topo, ...(terrainBase.topo || {}) },
    };
  }

  if (!projects) {
    projects = createStarterProjects();
  }

  return {
    ...def,
    ...parsed,
    schemaVersion: 3,
    profile: { ...def.profile, ...(parsed.profile || {}) },
    settings: { ...def.settings, ...(parsed.settings || {}) },
    kidsCorner: { ...def.kidsCorner, ...(parsed.kidsCorner || {}) },
    terrainBase,
    projects,
    viewMode: parsed.viewMode || 'projects',
    activeEditTarget: parsed.activeEditTarget || projects[0]?.id || 'base',
  };
}

export function loadLocalState() {
  try {
    const raw = window.localStorage.getItem(LOCAL_KEY);
    if (!raw) return createInitialState();
    return migrateStateToV3(JSON.parse(raw));
  } catch {
    return createInitialState();
  }
}

export function saveLocalState(state) {
  try {
    const light = {
      ...state,
      plantings: stripPhotosForStorage(state.plantings),
      journalPhotos: (state.journalPhotos || []).map((ph) => {
        if (ph.dataUrl && ph.id) putPhotoLocal(ph.id, ph.dataUrl);
        return {
          id: ph.id,
          driveFileId: ph.driveFileId || null,
          date: ph.date,
          caption: ph.caption || '',
          zoneId: ph.zoneId || '',
          updatedAt: ph.updatedAt || Date.now(),
        };
      }),
    };
    window.localStorage.setItem(LOCAL_KEY, JSON.stringify(light));
  } catch {
    // Quota localStorage atteint
  }
}

export async function resolvePhotoDataUrl(photo) {
  if (!photo) return null;
  if (photo.dataUrl) return photo.dataUrl;
  const cached = await getPhotoLocal(photo.id);
  if (cached) return cached;
  if (photo.driveFileId && driveAdapter.isConnected()) {
    try {
      const dataUrl = await driveAdapter.downloadPhotoFromDrive(photo.driveFileId);
      await putPhotoLocal(photo.id, dataUrl);
      return dataUrl;
    } catch {
      return null;
    }
  }
  return null;
}

export async function syncGardenWithDrive(state) {
  const folderId = state.settings?.driveFolderId;
  if (!folderId) throw new Error('ID du dossier Maison/ manquant.');

  const files = await driveAdapter.findAllFilesInFolder(folderId, 'garden.json').catch(() => []);
  let remote = null;
  if (files[0]) {
    remote = await driveAdapter.readJsonById(files[0].id).catch(() => null);
  }

  let photosFolderId = null;
  const uploadIfNeeded = async (ph) => {
    if (!ph || ph.driveFileId) return ph;
    const dataUrl = ph.dataUrl || (await getPhotoLocal(ph.id));
    if (!dataUrl) return ph;
    try {
      if (!photosFolderId) photosFolderId = await driveAdapter.ensurePhotosFolder(folderId);
      const driveFileId = await driveAdapter.uploadPhotoToDrive(photosFolderId, ph.id, dataUrl);
      return { ...ph, driveFileId, dataUrl: undefined };
    } catch {
      return { ...ph, dataUrl: undefined };
    }
  };

  const mergedPlantingsRaw = remote
    ? mergeByTimestamp(state.plantings, remote.plantings)
    : state.plantings;
  const mergedPlantings = [];
  for (const pl of mergedPlantingsRaw) {
    const cleanPhotos = [];
    for (const ph of pl.photos || []) {
      cleanPhotos.push(await uploadIfNeeded(ph));
    }
    mergedPlantings.push({ ...pl, photos: cleanPhotos });
  }

  const mergedJournalRaw = remote
    ? mergeByTimestamp(state.journalPhotos, remote.journalPhotos)
    : state.journalPhotos;
  const mergedJournal = [];
  for (const jp of mergedJournalRaw) {
    mergedJournal.push(await uploadIfNeeded(jp));
  }

  const nowIso = new Date().toISOString();
  const nextState = {
    ...state,
    plantings: mergedPlantings,
    seedlings: remote ? mergeByTimestamp(state.seedlings, remote.seedlings) : state.seedlings,
    seedStock: remote ? mergeByTimestamp(state.seedStock, remote.seedStock) : state.seedStock,
    harvests: remote ? mergeByTimestamp(state.harvests, remote.harvests) : state.harvests,
    tasks: remote ? mergeByTimestamp(state.tasks, remote.tasks) : state.tasks,
    shopping: remote ? mergeByTimestamp(state.shopping, remote.shopping) : state.shopping,
    journalPhotos: mergedJournal,
    customPlants: remote ? mergeByTimestamp(state.customPlants, remote.customPlants) : state.customPlants,
    lastSyncedAt: nowIso,
    updatedAt: Date.now(),
  };

  const payload = {
    schema_version: 3,
    updated_at: nowIso,
    profile: nextState.profile,
    terrainBase: nextState.terrainBase,
    projects: nextState.projects,
    plantings: stripPhotosForStorage(nextState.plantings),
    seedlings: nextState.seedlings,
    seedStock: nextState.seedStock,
    harvests: nextState.harvests,
    kidsCorner: nextState.kidsCorner,
    projectPhases: nextState.projectPhases,
    tasks: nextState.tasks,
    shopping: nextState.shopping,
    journalPhotos: nextState.journalPhotos,
    customPlants: nextState.customPlants,
  };

  await driveAdapter.writeJsonFile(folderId, 'garden.json', payload, files[0]?.id || null);
  return nextState;
}

export function exportGardenJsonFile(state) {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mon-jardin-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
