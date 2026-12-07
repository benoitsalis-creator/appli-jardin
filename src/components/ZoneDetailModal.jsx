import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Copy,
  ExternalLink,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { FOREST_STRATA, ROTATION_FAMILIES } from '../data/plantCatalog';
import { ZONE_TYPES } from '../data/initialState';
import { analyzeCompanions, checkCropRotation } from '../engine/rotationEngine';
import { compressImageFile, getPhotoLocal, putPhotoLocal } from '../storage/photoStore';

const STATUS_OPTIONS = [
  { id: 'planned', label: 'Prévu', emoji: '📝' },
  { id: 'sowed', label: 'Semé', emoji: '🌱' },
  { id: 'planted', label: 'Planté', emoji: '🪴' },
  { id: 'growing', label: 'En croissance', emoji: '🌿' },
  { id: 'harvest', label: 'En récolte', emoji: '🧺' },
  { id: 'done', label: 'Terminé', emoji: '✓' },
];

const MONTHS_SHORT = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

let zdmSeq = 0;
function nextModalId(prefix) {
  zdmSeq += 1;
  return `${prefix}-${Date.now()}-${zdmSeq}`;
}

function PlantingPhotoThumb({ photo, onOpen, onDelete }) {
  const [src, setSrc] = useState(photo.dataUrl || null);
  useEffect(() => {
    let alive = true;
    if (!photo.dataUrl && photo.id) {
      getPhotoLocal(photo.id).then((url) => {
        if (alive && url) setSrc(url);
      });
    }
    return () => {
      alive = false;
    };
  }, [photo.id, photo.dataUrl]);

  if (!src) {
    return (
      <div
        style={{
          width: 56,
          height: 56,
          borderRadius: 10,
          background: 'var(--surface-warm)',
          border: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '0.68rem',
          color: 'var(--muted)',
        }}
      >
        📸
      </div>
    );
  }

  return (
    <div style={{ position: 'relative', width: 58, height: 58, flexShrink: 0 }}>
      <img
        src={src}
        alt="Photo suivi plante"
        onClick={() => onOpen(src)}
        style={{
          width: 58,
          height: 58,
          objectFit: 'cover',
          borderRadius: 10,
          border: '1.5px solid var(--brass)',
          cursor: 'zoom-in',
          display: 'block',
        }}
      />
      <button
        type="button"
        onClick={() => onDelete(photo.id)}
        title="Supprimer cette photo"
        style={{
          position: 'absolute',
          top: -5,
          right: -5,
          width: 18,
          height: 18,
          borderRadius: 999,
          background: '#7A283B',
          color: '#FAF7F2',
          fontSize: '0.72rem',
          fontWeight: 700,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        ×
      </button>
    </div>
  );
}

export default function ZoneDetailModal({
  zone,
  year,
  season,
  allZones,
  allPlants,
  plantings,
  metersPerPx,
  onClose,
  onUpdateZone,
  onDeleteZone,
  onDuplicateZone,
  onSpawnTreeInZone,
  onAddPlanting,
  onUpdatePlanting,
  onDeletePlanting,
  onNotify,
}) {
  const plantMap = useMemo(() => new Map(allPlants.map((p) => [p.id, p])), [allPlants]);
  const zonePlantings = useMemo(
    () => plantings.filter((p) => p.zoneId === zone.id && p.year === year),
    [plantings, zone.id, year]
  );
  const pastPlantings = useMemo(
    () =>
      plantings
        .filter((p) => p.zoneId === zone.id && p.year < year)
        .sort((a, b) => b.year - a.year),
    [plantings, zone.id, year]
  );

  const companions = useMemo(
    () => analyzeCompanions(zonePlantings, plantMap),
    [zonePlantings, plantMap]
  );

  const [plantSearch, setPlantSearch] = useState('');
  const [newPlantId, setNewPlantId] = useState(
    zone.type === 'kids'
      ? 'fraise'
      : zone.type === 'tree' || zone.type === 'guild' || zone.type === 'orchard'
      ? 'pommier_reinette_armorique'
      : 'tomate'
  );
  const [newVariety, setNewVariety] = useState('');
  const [newQty, setNewQty] = useState(zone.type === 'orchard' || zone.type === 'tree' || zone.type === 'guild' ? 1 : 4);
  const [newNotes, setNewNotes] = useState('');
  const [showCustomMonths, setShowCustomMonths] = useState(false);
  const [customPlantMonths, setCustomPlantMonths] = useState([]);
  const [customHarvestMonths, setCustomHarvestMonths] = useState([]);
  const [spawnAsIndividualTree, setSpawnAsIndividualTree] = useState(zone.type === 'orchard');

  // Visionneuse photo agrandie + input fichier fiable (sans capture forcé qui bloquait sur PC/certains mobiles)
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState(null);
  const photoTargetPlantingRef = useRef(null);
  const fileInputRef = useRef(null);

  // Filtrage instantané des 194+ plantes & variétés
  const searchedPlants = useMemo(() => {
    const q = plantSearch.trim().toLowerCase();
    if (!q) return allPlants.slice(0, 18);
    return allPlants
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.latin || '').toLowerCase().includes(q) ||
          (p.notes || '').toLowerCase().includes(q) ||
          (p.category || '').toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [allPlants, plantSearch]);

  const selectedPlantObj = plantMap.get(newPlantId) || allPlants[0];

  const candidateRotation = useMemo(
    () => checkCropRotation(zone.id, newPlantId, year, plantings, plantMap, allZones),
    [zone.id, newPlantId, year, plantings, plantMap, allZones]
  );

  const typeInfo = ZONE_TYPES[zone.type] || ZONE_TYPES.bed;

  const dimSummary = useMemo(() => {
    if (zone.shape === 'rect') {
      const wm = (zone.w * metersPerPx).toFixed(1).replace('.', ',');
      const hm = (zone.h * metersPerPx).toFixed(1).replace('.', ',');
      const area = (zone.w * metersPerPx * zone.h * metersPerPx).toFixed(1).replace('.', ',');
      return `${wm} m × ${hm} m (${area} m²)`;
    }
    if (zone.shape === 'circle') {
      const dNow = (zone.r * 2 * metersPerPx).toFixed(1).replace('.', ',');
      if (zone.type === 'existing_tree') {
        return `Hauteur ${zone.heightM ? `${zone.heightM} m` : '—'} · Houppier Ø ${dNow} m`;
      }
      const dAdult = ((zone.adultR || zone.r * 2) * 2 * metersPerPx).toFixed(1).replace('.', ',');
      return `Actuel Ø ${dNow} m · Adulte 10 ans Ø ${dAdult} m`;
    }
    if (zone.shape === 'polygon' && Array.isArray(zone.points) && zone.points.length >= 3) {
      let a = 0;
      for (let i = 0; i < zone.points.length; i++) {
        const p1 = zone.points[i];
        const p2 = zone.points[(i + 1) % zone.points.length];
        a += p1.x * p2.y - p2.x * p1.y;
      }
      const area = ((Math.abs(a) / 2) * metersPerPx * metersPerPx).toFixed(1).replace('.', ',');
      return `Contour libre · ≈ ${area} m²`;
    }
    return '';
  }, [zone, metersPerPx]);

  const isSelectedWoody =
    selectedPlantObj &&
    (selectedPlantObj.category === 'fruitier' ||
      selectedPlantObj.stratum === 'canopee' ||
      selectedPlantObj.stratum === 'sous_canopee' ||
      (selectedPlantObj.canopyAdultM && selectedPlantObj.canopyAdultM >= 1.8));

  const toggleMonthIn = (list, setList, m) => {
    setList(list.includes(m) ? list.filter((x) => x !== m) : [...list, m].sort((a, b) => a - b));
  };

  const handleAddPlanting = (e) => {
    e.preventDefault();
    const plant = plantMap.get(newPlantId);

    // Si on est dans une poche Verger (ou option cochée pour un arbre), crée un symbole arbre individuel déplaçable sur le plan !
    if (onSpawnTreeInZone && spawnAsIndividualTree && isSelectedWoody && zone.shape !== 'circle') {
      const count = Math.max(1, Math.min(12, Number(newQty) || 1));
      onSpawnTreeInZone(zone, plant, {
        variety: newVariety.trim(),
        count,
        year,
        season,
        notes: newNotes.trim(),
        customPlantMonths: showCustomMonths && customPlantMonths.length > 0 ? customPlantMonths : undefined,
        customHarvestMonths: showCustomMonths && customHarvestMonths.length > 0 ? customHarvestMonths : undefined,
      });
      setNewVariety('');
      setNewNotes('');
      return;
    }

    onAddPlanting({
      id: nextModalId('pl'),
      year,
      season,
      zoneId: zone.id,
      plantId: newPlantId,
      variety: newVariety.trim(),
      quantity: Math.max(1, Number(newQty) || 1),
      status: 'planned',
      sowedAt: '',
      plantedAt: '',
      rating: 0,
      photos: [],
      notes: newNotes.trim(),
      ...(showCustomMonths && customPlantMonths.length > 0 ? { customPlantMonths } : {}),
      ...(showCustomMonths && customHarvestMonths.length > 0 ? { customHarvestMonths } : {}),
      updatedAt: Date.now(),
    });
    setNewVariety('');
    setNewNotes('');
    setShowCustomMonths(false);
    setCustomPlantMonths([]);
    setCustomHarvestMonths([]);
    onNotify('Culture ajoutée sur la zone !');
  };

  const triggerPhotoPickerFor = (planting) => {
    photoTargetPlantingRef.current = planting;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFilePicked = async (e) => {
    const file = e.target.files?.[0];
    const planting = photoTargetPlantingRef.current;
    e.target.value = '';
    if (!file || !planting) return;
    try {
      const dataUrl = await compressImageFile(file, 1024, 0.78);
      const photoId = nextModalId('ph');
      await putPhotoLocal(photoId, dataUrl);
      onUpdatePlanting({
        ...planting,
        photos: [...(planting.photos || []), { id: photoId, dataUrl, addedAt: new Date().toISOString() }],
        updatedAt: Date.now(),
      });
      onNotify('📸 Photo ajoutée au suivi !');
    } catch {
      onNotify('Impossible de lire cette photo.');
    }
  };

  const handleDeletePhoto = (planting, photoId) => {
    onUpdatePlanting({
      ...planting,
      photos: (planting.photos || []).filter((ph) => ph.id !== photoId),
      updatedAt: Date.now(),
    });
    onNotify('Photo retirée.');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet stack" onClick={(e) => e.stopPropagation()}>
        {/* Input fichier unique et fiable (galerie PC + caméra/galerie mobile) */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          style={{ position: 'fixed', left: -9999, opacity: 0, width: 1, height: 1 }}
          onChange={handleFilePicked}
        />

        <div className="row-between">
          <div>
            <span className="badge badge-gold">
              {typeInfo.emoji} {typeInfo.label} · {dimSummary}
            </span>
            <h2 className="serif" style={{ margin: '6px 0 0', fontSize: '1.35rem', color: 'var(--primary)' }}>
              {zone.label}
            </h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>

        {/* Réglages rapides de la zone */}
        <div className="card-warm stack" style={{ gap: 10 }}>
          <div className="grid-2" style={{ gap: 10 }}>
            <div>
              <label className="field-label">Nom de la zone</label>
              <input
                className="input"
                value={zone.label}
                onChange={(e) => onUpdateZone({ ...zone, label: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Type d’espace</label>
              <select
                className="select"
                value={zone.type}
                onChange={(e) => onUpdateZone({ ...zone, type: e.target.value })}
              >
                {Object.entries(ZONE_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.emoji} {v.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Fiche dédiée Arbre Existant (LiDAR HD + identification Pl@ntNet) */}
          {zone.type === 'existing_tree' && (
            <div className="card stack" style={{ gap: 8, padding: 10, borderColor: 'var(--primary)' }}>
              <div className="row-between">
                <strong style={{ fontSize: '0.84rem', color: 'var(--primary)' }}>
                  🌲 Fiche Arbre existant (LiDAR HD &amp; Pl@ntNet)
                </strong>
                <a
                  href="https://identify.plantnet.org/"
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm btn-accent"
                  style={{ textDecoration: 'none' }}
                >
                  <ExternalLink size={13} /> Identifier sur Pl@ntNet
                </a>
              </div>
              <div className="grid-3" style={{ gap: 8 }}>
                <div>
                  <label className="field-label">Espèce identifiée</label>
                  <input
                    className="input"
                    placeholder="Ex. Chêne pédonculé, Saule, Noisetier…"
                    value={zone.species || ''}
                    onChange={(e) => {
                      const sp = e.target.value;
                      onUpdateZone({
                        ...zone,
                        species: sp,
                        label: sp.trim()
                          ? `${sp.trim()}${zone.heightM ? ` (${zone.heightM} m)` : ''}`
                          : `Arbre existant (${zone.heightM || '?'} m)`,
                      });
                    }}
                  />
                </div>
                <div>
                  <label className="field-label">Hauteur LiDAR / réelle (m)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="45"
                    className="input"
                    value={zone.heightM || 8}
                    onChange={(e) => {
                      const h = Math.max(1, Number(e.target.value) || 8);
                      onUpdateZone({
                        ...zone,
                        heightM: h,
                        label: zone.species?.trim() ? `${zone.species.trim()} (${h} m)` : `Arbre existant (${h} m)`,
                      });
                    }}
                  />
                </div>
                <div>
                  <label className="field-label">Diamètre houppier (m)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="25"
                    className="input"
                    value={Number(((zone.r || 10) * 2 * metersPerPx).toFixed(1))}
                    onChange={(e) => {
                      const rPx = Math.max(5, Number(e.target.value) / (2 * metersPerPx));
                      onUpdateZone({ ...zone, r: rPx, adultR: rPx });
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          <div className="grid-3" style={{ gap: 10 }}>
            <div>
              <label className="field-label">Ensoleillement</label>
              <select
                className="select"
                value={zone.sun || 'full'}
                onChange={(e) => onUpdateZone({ ...zone, sun: e.target.value })}
              >
                <option value="full">☀️ Plein soleil</option>
                <option value="partial">⛅ Mi-ombre</option>
                <option value="shade">☁️ Ombre</option>
              </select>
            </div>
            <div>
              <label className="field-label">Zone Permaculture</label>
              <select
                className="select"
                value={zone.permaZone ?? 1}
                onChange={(e) => onUpdateZone({ ...zone, permaZone: Number(e.target.value) })}
              >
                <option value={0}>Zone 0 (Maison)</option>
                <option value={1}>Zone 1 (Potager quotidien)</option>
                <option value={2}>Zone 2 (Petits fruits / Jeux)</option>
                <option value={3}>Zone 3 (Verger / Forêt)</option>
                <option value={4}>Zone 4 (Haies / Sauvage)</option>
                <option value={5}>Zone 5 (Nature libre)</option>
              </select>
            </div>
            {zone.shape === 'rect' ? (
              <div>
                <label className="field-label">Rotation (°) — ou poignée sur plan</label>
                <input
                  type="number"
                  className="input"
                  value={Math.round(zone.rotation || 0)}
                  onChange={(e) => onUpdateZone({ ...zone, rotation: Number(e.target.value) })}
                />
              </div>
            ) : (
              <div>
                <label className="field-label">Hors limite cadastrale</label>
                <label className="row" style={{ marginTop: 8, fontSize: '0.8rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(zone.outsideParcel)}
                    onChange={(e) => onUpdateZone({ ...zone, outsideParcel: e.target.checked })}
                  />
                  Contexte voisin
                </label>
              </div>
            )}
          </div>

          {zone.shape === 'rect' && (
            <div className="grid-2" style={{ gap: 10 }}>
              <div>
                <label className="field-label">Longueur (mètres)</label>
                <input
                  type="number"
                  step="0.2"
                  min="0.5"
                  className="input"
                  value={Number((zone.w * metersPerPx).toFixed(1))}
                  onChange={(e) =>
                    onUpdateZone({ ...zone, w: Math.max(8, Number(e.target.value) / metersPerPx) })
                  }
                />
              </div>
              <div>
                <label className="field-label">Largeur (mètres)</label>
                <input
                  type="number"
                  step="0.2"
                  min="0.4"
                  className="input"
                  value={Number((zone.h * metersPerPx).toFixed(1))}
                  onChange={(e) =>
                    onUpdateZone({ ...zone, h: Math.max(6, Number(e.target.value) / metersPerPx) })
                  }
                />
              </div>
            </div>
          )}

          {zone.shape === 'circle' && zone.type !== 'existing_tree' && (
            <div className="grid-2" style={{ gap: 10 }}>
              <div>
                <label className="field-label">Envergure adulte à 10 ans (Ø m)</label>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  className="input"
                  value={Number((((zone.adultR || zone.r * 2) * 2) * metersPerPx).toFixed(1))}
                  onChange={(e) =>
                    onUpdateZone({ ...zone, adultR: Math.max(8, Number(e.target.value) / (2 * metersPerPx)) })
                  }
                />
              </div>
              <div>
                <label className="field-label">Strate forêt comestible</label>
                <select
                  className="select"
                  value={zone.stratum || 'sous_canopee'}
                  onChange={(e) => onUpdateZone({ ...zone, stratum: e.target.value })}
                >
                  {FOREST_STRATA.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div>
            <label className="field-label">Notes sol argileux / aménagement</label>
            <input
              className="input"
              placeholder="Paillage, compost, variété de porte-greffe, observation..."
              value={zone.notes || zone.soilNotes || ''}
              onChange={(e) => onUpdateZone({ ...zone, notes: e.target.value })}
            />
          </div>

          {(zone.type === 'bed' || zone.type === 'kids') && zone.shape === 'rect' && (
            <div className="card stack" style={{ gap: 8, padding: 10 }}>
              <div className="row-between">
                <strong style={{ fontSize: '0.84rem', color: 'var(--primary)' }}>
                  📏 Rangs de semis à l’échelle (visible en zoom rapproché)
                </strong>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    const pl = plantMap.get(newPlantId);
                    const sp = Math.max(10, Math.min(100, pl?.spacingCm || 20));
                    const nextRow = {
                      id: nextModalId('row'),
                      plantId: newPlantId,
                      label: `${pl?.name || 'Rangs'} (${sp} cm)`,
                      spacingCm: sp,
                      orientation: 'length',
                      color: '#7A283B',
                    };
                    onUpdateZone({ ...zone, rows: [...(zone.rows || []), nextRow] });
                    onNotify(`📏 Rangs espacés de ${sp} cm ajoutés sur cette planche !`);
                  }}
                >
                  + Rangs ({plantMap.get(newPlantId)?.name || 'Radis'})
                </button>
              </div>
              {(zone.rows || []).length === 0 ? (
                <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                  Aucun rang tracé. Recherchez une plante ci-dessous puis cliquez <strong>+ Rangs</strong>.
                </div>
              ) : (
                <div className="stack" style={{ gap: 6 }}>
                  {zone.rows.map((r) => (
                    <div
                      key={r.id}
                      className="row-between"
                      style={{ fontSize: '0.8rem', background: 'var(--bg)', padding: '6px 8px', borderRadius: 10 }}
                    >
                      <span>
                        🌱 <strong>{r.label}</strong>
                      </span>
                      <div className="row" style={{ gap: 6 }}>
                        <label className="row" style={{ gap: 4 }}>
                          Écart (cm) :
                          <input
                            type="number"
                            min="5"
                            max="120"
                            step="5"
                            className="input"
                            style={{ width: 62, padding: '3px 6px' }}
                            value={r.spacingCm || 20}
                            onChange={(e) => {
                              const sp = Math.max(5, Number(e.target.value) || 20);
                              onUpdateZone({
                                ...zone,
                                rows: zone.rows.map((x) =>
                                  x.id === r.id
                                    ? { ...x, spacingCm: sp, label: `${plantMap.get(x.plantId)?.name || 'Rangs'} (${sp} cm)` }
                                    : x
                                ),
                              });
                            }}
                          />
                        </label>
                        <select
                          className="select"
                          style={{ width: 'auto', padding: '3px 6px', fontSize: '0.76rem' }}
                          value={r.orientation || 'length'}
                          onChange={(e) =>
                            onUpdateZone({
                              ...zone,
                              rows: zone.rows.map((x) => (x.id === r.id ? { ...x, orientation: e.target.value } : x)),
                            })
                          }
                        >
                          <option value="length">En long</option>
                          <option value="width">En travers</option>
                        </select>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 28, height: 28 }}
                          onClick={() => onUpdateZone({ ...zone, rows: zone.rows.filter((x) => x.id !== r.id) })}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="row-between">
            <div className="row">
              <button className="btn btn-sm" onClick={() => onDuplicateZone(zone)}>
                <Copy size={14} /> Dupliquer cette zone
              </button>
            </div>
            {!zone.locked && (
              <button
                className="btn btn-sm btn-danger"
                onClick={() => {
                  onDeleteZone(zone.id);
                  onClose();
                }}
              >
                <Trash2 size={14} /> Supprimer
              </button>
            )}
          </div>
        </div>

        {/* Compagnonnage en direct */}
        {(companions.goodPairs.length > 0 || companions.badPairs.length > 0) && (
          <div className="row" style={{ gap: 6 }}>
            {companions.goodPairs.map(({ a, b }, i) => (
              <span key={`g-${i}`} className="badge badge-ok">
                <CheckCircle2 size={13} /> Bonne association : {a.name} + {b.name}
              </span>
            ))}
            {companions.badPairs.map(({ a, b }, i) => (
              <span key={`b-${i}`} className="badge badge-warn">
                <AlertTriangle size={13} /> Voisins à éviter : {a.name} × {b.name}
              </span>
            ))}
          </div>
        )}

        {/* Cultures de l'année en cours + Galerie photos cliquables */}
        <div className="stack" style={{ gap: 10 }}>
          <h3 className="serif" style={{ margin: 0, color: 'var(--primary)' }}>
            🌿 Cultures en place ({year})
          </h3>

          {zonePlantings.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--muted)' }}>
              Aucune plante posée sur cette zone en {year}. Utilisez la recherche ci-dessous pour en ajouter !
            </p>
          ) : (
            zonePlantings.map((pl) => {
              const plant = plantMap.get(pl.plantId);
              const rot = checkCropRotation(zone.id, pl.plantId, year, plantings, plantMap, allZones);
              const hasCustomCal =
                (pl.customHarvestMonths && pl.customHarvestMonths.length > 0) ||
                (pl.customPlantMonths && pl.customPlantMonths.length > 0);
              return (
                <div key={pl.id} className="card" style={{ padding: 12 }}>
                  <div className="row-between">
                    <div>
                      <strong>
                        {plant?.emoji || '🌱'} {plant?.name || pl.plantId}
                      </strong>
                      {pl.variety && (
                        <span style={{ color: 'var(--primary)', fontWeight: 600, marginLeft: 6 }}>
                          — {pl.variety}
                        </span>
                      )}
                      <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                        {pl.quantity} pied(s)/rang(s) ·{' '}
                        {ROTATION_FAMILIES[plant?.rotationFamily]?.short || 'Vivace'}
                        {hasCustomCal && ' · 📅 Calendrier variété personnalisé'}
                      </div>
                    </div>
                    <div className="row">
                      <select
                        className="select"
                        style={{ width: 'auto', padding: '5px 8px', fontSize: '0.78rem' }}
                        value={pl.status}
                        onChange={(e) =>
                          onUpdatePlanting({ ...pl, status: e.target.value, updatedAt: Date.now() })
                        }
                      >
                        {STATUS_OPTIONS.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.emoji} {st.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-sm"
                        title="Ajouter une photo (caméra ou galerie)"
                        onClick={() => triggerPhotoPickerFor(pl)}
                      >
                        <Camera size={14} /> Photo
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        title="Retirer cette culture"
                        onClick={() => onDeletePlanting(pl.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  {!rot.ok && (
                    <div className="badge badge-warn" style={{ marginTop: 8, borderRadius: 10, padding: '6px 10px' }}>
                      <AlertTriangle size={14} />
                      <span>
                        Rotation 4 ans : {rot.alerts[0].familyLabel} déjà cultivée ici en {rot.alerts[0].year} (
                        {rot.alerts[0].plantName}).
                        {rot.suggestion ? ` Suggestion libre : ${rot.suggestion.label}.` : ''}
                      </span>
                    </div>
                  )}

                  {/* Galerie miniatures des photos réellement affichées & cliquables */}
                  {pl.photos?.length > 0 && (
                    <div className="row" style={{ marginTop: 8, gap: 8 }}>
                      {pl.photos.map((ph) => (
                        <PlantingPhotoThumb
                          key={ph.id}
                          photo={ph}
                          onOpen={(url) => setPreviewPhotoUrl(url)}
                          onDelete={(pid) => handleDeletePhoto(pl, pid)}
                        />
                      ))}
                    </div>
                  )}

                  {/* Notation réussite 1-5 étoiles */}
                  <div className="row-between" style={{ marginTop: 8 }}>
                    <div className="row" style={{ gap: 3 }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--muted)', marginRight: 4 }}>Réussite :</span>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() =>
                            onUpdatePlanting({ ...pl, rating: pl.rating === n ? 0 : n, updatedAt: Date.now() })
                          }
                          aria-label={`${n} étoiles`}
                        >
                          <Star
                            size={15}
                            fill={n <= (pl.rating || 0) ? '#E5A938' : 'none'}
                            color={n <= (pl.rating || 0) ? '#C5A467' : '#B8AEA2'}
                          />
                        </button>
                      ))}
                    </div>
                    {pl.photos?.length > 0 && (
                      <span className="badge badge-ok">📸 {pl.photos.length} photo(s)</span>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {/* Ajouter une plante avec BARRE DE RECHERCHE INSTANTANÉE + Variétés & Calendrier propre */}
          <form onSubmit={handleAddPlanting} className="card-warm stack" style={{ gap: 10 }}>
            <div className="serif" style={{ fontSize: '0.96rem', color: 'var(--primary)' }}>
              + Planter / Prévoir une culture ou un arbre en {year}
            </div>

            <div>
              <label className="field-label">
                🔎 Rechercher parmi vos {allPlants.length} plantes &amp; variétés enregistrées
              </label>
              <div style={{ position: 'relative' }}>
                <Search
                  size={15}
                  style={{ position: 'absolute', left: 10, top: 10, color: 'var(--muted)', pointerEvents: 'none' }}
                />
                <input
                  className="input"
                  style={{ paddingLeft: 32 }}
                  placeholder="Tapez framboisier, pommier, menthe, radis, figuier…"
                  value={plantSearch}
                  onChange={(e) => setPlantSearch(e.target.value)}
                />
              </div>
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 5,
                  marginTop: 7,
                  maxHeight: 112,
                  overflowY: 'auto',
                  padding: 4,
                  background: 'var(--bg)',
                  borderRadius: 10,
                  border: '1px solid var(--border)',
                }}
              >
                {searchedPlants.map((p) => {
                  const active = p.id === newPlantId;
                  return (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => {
                        setNewPlantId(p.id);
                        if (showCustomMonths) {
                          setCustomPlantMonths(p.plantMonths || []);
                          setCustomHarvestMonths(p.harvestMonths || []);
                        }
                      }}
                      className={`tool-chip ${active ? 'active' : ''}`}
                      style={{ padding: '4px 9px', fontSize: '0.76rem' }}
                    >
                      {p.emoji} {p.name}
                    </button>
                  );
                })}
                {searchedPlants.length === 0 && (
                  <span style={{ fontSize: '0.78rem', color: 'var(--muted)', padding: 4 }}>
                    Aucun résultat — vous pouvez créer cette variété dans l’onglet Herbier !
                  </span>
                )}
              </div>
            </div>

            <div className="grid-2" style={{ gap: 8 }}>
              <div>
                <label className="field-label">
                  Plante sélectionnée : <strong>{selectedPlantObj?.emoji} {selectedPlantObj?.name}</strong>
                </label>
                <input
                  className="input"
                  placeholder="Variété exacte (ex. Heritage remontant, Tulameen…)"
                  value={newVariety}
                  onChange={(e) => setNewVariety(e.target.value)}
                />
              </div>
              <div className="grid-2" style={{ gap: 6 }}>
                <div>
                  <label className="field-label">Quantité</label>
                  <input
                    type="number"
                    min="1"
                    className="input"
                    value={newQty}
                    onChange={(e) => setNewQty(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">Note rapide</label>
                  <input
                    className="input"
                    placeholder="Porte-greffe, paillage…"
                    value={newNotes}
                    onChange={(e) => setNewNotes(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* Option calendrier de récolte/plantation spécifique à cette variété */}
            <div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  if (!showCustomMonths && selectedPlantObj) {
                    setCustomPlantMonths(selectedPlantObj.plantMonths || []);
                    setCustomHarvestMonths(selectedPlantObj.harvestMonths || []);
                  }
                  setShowCustomMonths((v) => !v);
                }}
              >
                📅 {showCustomMonths ? 'Masquer calendrier variété' : 'Personnaliser les mois de récolte/plantation (ex. variété remontante)'}
              </button>
              {showCustomMonths && (
                <div className="card stack" style={{ marginTop: 8, padding: 10, gap: 8 }}>
                  <div>
                    <div style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: 4 }}>🪴 Mois de plantation :</div>
                    <div className="row" style={{ gap: 3 }}>
                      {MONTHS_SHORT.map((lbl, idx) => {
                        const m = idx + 1;
                        const on = customPlantMonths.includes(m);
                        return (
                          <button
                            type="button"
                            key={`pm-${m}`}
                            onClick={() => toggleMonthIn(customPlantMonths, setCustomPlantMonths, m)}
                            className={`btn btn-sm ${on ? 'btn-primary' : ''}`}
                            style={{ padding: '2px 7px', fontSize: '0.72rem' }}
                          >
                            {lbl}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: 4 }}>🧺 Mois de récolte (pilote vos rappels) :</div>
                    <div className="row" style={{ gap: 3 }}>
                      {MONTHS_SHORT.map((lbl, idx) => {
                        const m = idx + 1;
                        const on = customHarvestMonths.includes(m);
                        return (
                          <button
                            type="button"
                            key={`hm-${m}`}
                            onClick={() => toggleMonthIn(customHarvestMonths, setCustomHarvestMonths, m)}
                            className={`btn btn-sm ${on ? 'btn-accent' : ''}`}
                            style={{ padding: '2px 7px', fontSize: '0.72rem' }}
                          >
                            {lbl}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Option Poche Verger : créer chaque arbre comme un symbole déplaçable individuellement ! */}
            {onSpawnTreeInZone && isSelectedWoody && zone.shape !== 'circle' && (
              <label
                className="row"
                style={{
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: 'var(--primary-soft)',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  color: 'var(--leaf-deep)',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={spawnAsIndividualTree}
                  onChange={(e) => setSpawnAsIndividualTree(e.target.checked)}
                />
                🍎 Poser chaque arbre ({Math.max(1, Number(newQty) || 1)}) comme un symbole individuel déplaçable sur le plan dans cette poche !
              </label>
            )}

            {!candidateRotation.ok && (
              <div className="badge badge-warn" style={{ borderRadius: 10, padding: '6px 10px' }}>
                <AlertTriangle size={14} />
                <span>
                  Alerte rotation ({candidateRotation.alerts[0].yearsGap} ans) : déjà{' '}
                  <strong>{candidateRotation.alerts[0].plantName}</strong> en {candidateRotation.alerts[0].year}.
                  {candidateRotation.suggestion && (
                    <> Préférez plutôt <strong>{candidateRotation.suggestion.label}</strong>.</>
                  )}
                </span>
              </div>
            )}

            <button type="submit" className="btn btn-primary">
              <Plus size={16} />
              {spawnAsIndividualTree && isSelectedWoody && zone.shape !== 'circle'
                ? `Poser ${Math.max(1, Number(newQty) || 1)} arbre(s) déplaçable(s) dans « ${zone.label} »`
                : `Ajouter sur « ${zone.label} »`}
            </button>
          </form>
        </div>

        {/* Historique des années précédentes */}
        {pastPlantings.length > 0 && (
          <div className="stack" style={{ gap: 6 }}>
            <h4 className="serif" style={{ margin: 0, color: 'var(--muted)' }}>
              📜 Historique des cultures précédentes
            </h4>
            {pastPlantings.map((p) => {
              const pl = plantMap.get(p.plantId);
              return (
                <div
                  key={p.id}
                  className="row-between"
                  style={{ fontSize: '0.82rem', padding: '6px 10px', background: 'var(--bg)', borderRadius: 10 }}
                >
                  <span>
                    <strong>{p.year}</strong> · {pl?.emoji} {pl?.name} {p.variety && `(${p.variety})`}
                  </span>
                  <span style={{ color: 'var(--muted)' }}>
                    {ROTATION_FAMILIES[pl?.rotationFamily]?.short || ''}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Visionneuse photo agrandie */}
      {previewPhotoUrl && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 120,
            background: 'rgba(20, 22, 20, 0.86)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 18,
          }}
          onClick={() => setPreviewPhotoUrl(null)}
        >
          <img
            src={previewPhotoUrl}
            alt="Aperçu photo jardin"
            style={{ maxWidth: '94vw', maxHeight: '88vh', borderRadius: 14, border: '2px solid #FAF7F2' }}
          />
        </div>
      )}
    </div>
  );
}
