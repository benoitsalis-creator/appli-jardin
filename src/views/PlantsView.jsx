import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Camera, Edit3, MapPin, Package, Plus, Search, Sprout, Trash2 } from 'lucide-react';
import herbierPlantesImg from '../assets/herbier_plantes.webp';
import { CLAY_LABELS, FOREST_STRATA, PLANT_CATEGORIES } from '../data/plantCatalog';
import { BotanicalPlantSketch } from '../components/BotanicalArtwork';
import PlantEditorModal from '../components/PlantEditorModal';
import { compressImageFile, getPhotoLocal, putPhotoLocal } from '../storage/photoStore';

const MONTHS_SHORT = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

function JournalPhotoCard({ item, onDelete }) {
  const [src, setSrc] = useState(item.dataUrl || null);
  useEffect(() => {
    let alive = true;
    if (!src && item.id) {
      getPhotoLocal(item.id).then((url) => {
        if (alive && url) setSrc(url);
      });
    }
    return () => {
      alive = false;
    };
  }, [item.id, src]);

  return (
    <div className="card" style={{ padding: 10 }}>
      {src ? (
        <img
          src={src}
          alt={item.caption || 'Photo du jardin'}
          style={{ width: '100%', height: 170, objectFit: 'cover', borderRadius: 12 }}
        />
      ) : (
        <div
          style={{
            height: 170,
            borderRadius: 12,
            background: 'var(--surface-warm)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--muted)',
            fontSize: '0.82rem',
          }}
        >
          Photo hors-ligne (en cache)
        </div>
      )}
      <div className="row-between" style={{ marginTop: 8 }}>
        <div>
          <strong style={{ fontSize: '0.86rem' }}>{item.caption || 'Évolution du jardin'}</strong>
          <div style={{ fontSize: '0.74rem', color: 'var(--muted)' }}>{item.date}</div>
        </div>
        <button className="icon-btn" onClick={() => onDelete(item.id)} title="Supprimer">
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  );
}

export default function PlantsView({
  state,
  allZones = [],
  allPlants,
  onSavePlant,
  onPlacePlantOnPlan,
  onAddSeedling,
  onTransferSeedlingToPlan,
  onDeleteSeedling,
  onAddSeedStock,
  onDeleteSeedStock,
  onAddJournalPhoto,
  onDeleteJournalPhoto,
  onNotify,
}) {
  const [subTab, setSubTab] = useState('herbier'); // herbier | seedlings | seeds | journal
  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [clayOnly, setClayOnly] = useState(false);
  const [kidOnly, setKidOnly] = useState(false);
  const [waterEdgeOnly, setWaterEdgeOnly] = useState(false);
  const [stratumFilter, setStratumFilter] = useState('all');

  // Modale création / édition d'un végétal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPlant, setEditingPlant] = useState(null);

  // Formulaire godet / semis
  const [sdPlantId, setSdPlantId] = useState('tomate');
  const [sdVariety, setSdVariety] = useState('');
  const [sdCount, setSdCount] = useState(6);
  const [sdZoneId, setSdZoneId] = useState(allZones.find((z) => z.type === 'bed')?.id || allZones[0]?.id || '');

  // Formulaire boîte à graines
  const [stPlantId, setStPlantId] = useState('radis');
  const [stVariety, setStVariety] = useState('');
  const [stYear, setStYear] = useState(2026);

  // Journal photo
  const [jpCaption, setJpCaption] = useState('');

  const plantMap = useMemo(() => new Map(allPlants.map((p) => [p.id, p])), [allPlants]);

  const filteredPlants = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allPlants.filter((p) => {
      if (catFilter !== 'all' && p.category !== catFilter) return false;
      if (clayOnly && p.clayAffinity !== 'adore') return false;
      if (kidOnly && !p.kidFriendly) return false;
      if (waterEdgeOnly && p.water !== 'high') return false;
      if (stratumFilter !== 'all' && p.stratum !== stratumFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.latin || '').toLowerCase().includes(q) ||
        (p.notes || '').toLowerCase().includes(q)
      );
    });
  }, [allPlants, query, catFilter, clayOnly, kidOnly, waterEdgeOnly, stratumFilter]);

  const handleAddSeedlingSubmit = (e) => {
    e.preventDefault();
    onAddSeedling({
      id: `sd-${Date.now()}`,
      plantId: sdPlantId,
      variety: sdVariety.trim(),
      sowedAt: new Date().toISOString().slice(0, 10),
      sproutDays: 8,
      targetZoneId: sdZoneId,
      count: Math.max(1, Number(sdCount) || 1),
      status: 'sowed',
      notes: '',
      updatedAt: Date.now(),
    });
    setSdVariety('');
    onNotify('🌱 Semis en godets enregistré !');
  };

  const handleAddSeedStockSubmit = (e) => {
    e.preventDefault();
    onAddSeedStock({
      id: `st-${Date.now()}`,
      plantId: stPlantId,
      variety: stVariety.trim() || plantMap.get(stPlantId)?.name || stPlantId,
      yearBought: Number(stYear) || 2026,
      remaining: 'plein',
      notes: '',
      updatedAt: Date.now(),
    });
    setStVariety('');
    onNotify('📦 Sachet ajouté à la boîte à graines !');
  };

  const handleJournalUpload = async (file) => {
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 1280, 0.8);
      const id = `jp-${Date.now()}`;
      await putPhotoLocal(id, dataUrl);
      onAddJournalPhoto({
        id,
        dataUrl,
        date: new Date().toISOString().slice(0, 10),
        caption: jpCaption.trim() || 'Évolution du terrain au jardin',
        updatedAt: Date.now(),
      });
      setJpCaption('');
      onNotify('📸 Photo ajoutée au journal avant / après !');
    } catch {
      onNotify('Impossible de traiter cette photo.');
    }
  };

  return (
    <div className="stack">
      {/* Bannière Herbier illustré */}
      <section className="hero-banner" style={{ minHeight: 158 }}>
        <img src={herbierPlantesImg} alt="Planche d'herbier botanique illustrée" className="hero-banner-img" />
        <div className="hero-banner-scrim" />
        <div className="hero-banner-content">
          <div className="hero-season-tag">🌿 HERBIER NATURALISTE · {allPlants.length} VÉGÉTAUX</div>
          <h2 className="serif" style={{ margin: '0 0 6px', fontSize: '1.5rem', color: 'var(--leaf-deep)' }}>
            Bibliothèque botanique, Semis &amp; Graines
          </h2>
          <p style={{ margin: '0 0 10px', fontSize: '0.86rem', color: 'var(--muted)' }}>
            Planches illustrées à la plume, <strong>sol argileux</strong>, <strong>7 strates de forêt comestible</strong>, sous-bois &amp; berges de noue. 100 % éditable !
          </p>
          <button
            className="btn btn-primary btn-sm"
            onClick={() => {
              setEditingPlant(null);
              setEditorOpen(true);
            }}
          >
            <Plus size={15} /> Ajouter un végétal à la bibliothèque
          </button>
        </div>
      </section>

      {/* Sous-navigation */}
      <div className="tool-strip">
        <button className={`tool-chip ${subTab === 'herbier' ? 'active' : ''}`} onClick={() => setSubTab('herbier')}>
          🌿 Herbier ({allPlants.length})
        </button>
        <button className={`tool-chip ${subTab === 'seedlings' ? 'active' : ''}`} onClick={() => setSubTab('seedlings')}>
          🌱 Semis en godets ({(state.seedlings || []).length})
        </button>
        <button className={`tool-chip ${subTab === 'seeds' ? 'active' : ''}`} onClick={() => setSubTab('seeds')}>
          📦 Boîte à graines ({(state.seedStock || []).length})
        </button>
        <button className={`tool-chip ${subTab === 'journal' ? 'active' : ''}`} onClick={() => setSubTab('journal')}>
          📸 Journal avant / après ({(state.journalPhotos || []).length})
        </button>
      </div>

      {/* SOUS-ONGLET 1 : HERBIER ILLUSTRÉ (120+ VÉGÉTAUX + AJOUT/ÉDITION COMPLET) */}
      {subTab === 'herbier' && (
        <div className="stack">
          <div className="card stack" style={{ gap: 10 }}>
            <div className="row-between">
              <div style={{ position: 'relative', flex: 1, minWidth: 200 }}>
                <Search
                  size={15}
                  style={{ position: 'absolute', left: 11, top: 12, color: 'var(--muted)' }}
                />
                <input
                  className="input"
                  style={{ paddingLeft: 34 }}
                  placeholder="Rechercher : feijoa, asiminier, goumi, iris, consoude, panais..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <span className="badge badge-ok">{filteredPlants.length} affiché(s)</span>
              <button
                className="btn btn-accent btn-sm"
                onClick={() => {
                  setEditingPlant(null);
                  setEditorOpen(true);
                }}
              >
                <Plus size={15} /> Nouveau végétal
              </button>
            </div>

            <div className="tool-strip">
              <button className={`tool-chip ${catFilter === 'all' ? 'active' : ''}`} onClick={() => setCatFilter('all')}>
                Toutes ({allPlants.length})
              </button>
              {PLANT_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  className={`tool-chip ${catFilter === c.id ? 'active' : ''}`}
                  onClick={() => setCatFilter(c.id)}
                >
                  {c.emoji} {c.label}
                </button>
              ))}
            </div>

            <div className="row" style={{ fontSize: '0.82rem', gap: 10 }}>
              <label className="row" style={{ cursor: 'pointer' }}>
                <input type="checkbox" checked={clayOnly} onChange={(e) => setClayOnly(e.target.checked)} />
                🧱 Adore l’argile
              </label>
              <label className="row" style={{ cursor: 'pointer' }}>
                <input type="checkbox" checked={kidOnly} onChange={(e) => setKidOnly(e.target.checked)} />
                🧒 Top enfants
              </label>
              <label className="row" style={{ cursor: 'pointer' }}>
                <input type="checkbox" checked={waterEdgeOnly} onChange={(e) => setWaterEdgeOnly(e.target.checked)} />
                💧 Aime le frais / berges noue
              </label>
              <select
                className="select"
                style={{ width: 'auto', padding: '5px 8px', fontSize: '0.8rem' }}
                value={stratumFilter}
                onChange={(e) => setStratumFilter(e.target.value)}
              >
                <option value="all">🌳 Toutes strates forêt comestible</option>
                {FOREST_STRATA.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid-2">
            {filteredPlants.map((p) => {
              const clay = CLAY_LABELS[p.clayAffinity] || CLAY_LABELS.compatible;
              const stratum = FOREST_STRATA.find((s) => s.id === p.stratum);
              return (
                <article key={p.id} className="card-arch stack" style={{ gap: 8, padding: 14 }}>
                  <div className="row-between" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                    <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap', gap: 10 }}>
                      <div
                        style={{
                          background: 'var(--bg)',
                          borderRadius: 12,
                          border: '1px solid var(--border)',
                          padding: 4,
                        }}
                      >
                        <BotanicalPlantSketch plant={p} />
                      </div>
                      <div>
                        <strong className="serif" style={{ fontSize: '1.08rem', color: 'var(--primary)' }}>
                          {p.emoji} {p.name}
                        </strong>
                        <div style={{ fontSize: '0.75rem', fontStyle: 'italic', color: 'var(--muted)' }}>
                          {p.latin}
                        </div>
                        <div className="row" style={{ gap: 5, marginTop: 5 }}>
                          <span
                            className="badge"
                            style={{ background: clay.bg, color: clay.color, borderColor: 'transparent' }}
                          >
                            {clay.label}
                          </span>
                          {p.canopyAdultM >= 1.5 && (
                            <span className="badge">Ø adulte {p.canopyAdultM} m</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      className="icon-btn"
                      title="Modifier cette fiche"
                      onClick={() => {
                        setEditingPlant(p);
                        setEditorOpen(true);
                      }}
                    >
                      <Edit3 size={14} />
                    </button>
                  </div>

                  {/* Mini calendrier visuel 12 mois */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: 2 }}>
                    {MONTHS_SHORT.map((ml, idx) => {
                      const m = idx + 1;
                      const isSow = (p.sowIndoor || []).includes(m) || (p.sowOutdoor || []).includes(m);
                      const isPlant = (p.plantMonths || []).includes(m);
                      const isHarv = (p.harvestMonths || []).includes(m);
                      let bg = 'var(--surface-warm)';
                      let fg = 'var(--muted)';
                      if (isHarv) {
                        bg = '#E5A938';
                        fg = '#2C2416';
                      } else if (isPlant) {
                        bg = '#3F6255';
                        fg = '#FAF7F2';
                      } else if (isSow) {
                        bg = '#5D8B68';
                        fg = '#FAF7F2';
                      }
                      return (
                        <div
                          key={idx}
                          title={`${ml} : ${isSow ? 'Semis ' : ''}${isPlant ? 'Plantation ' : ''}${isHarv ? 'Récolte' : ''}`}
                          style={{
                            background: bg,
                            color: fg,
                            borderRadius: 5,
                            textAlign: 'center',
                            fontSize: '0.68rem',
                            fontWeight: 600,
                            padding: '2px 0',
                          }}
                        >
                          {ml}
                        </div>
                      );
                    })}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
                    <span style={{ color: '#5D8B68' }}>■ Semis</span> ·{' '}
                    <span style={{ color: '#3F6255' }}>■ Plantation</span> ·{' '}
                    <span style={{ color: '#B87B14' }}>■ Récolte</span>
                    {stratum ? ` · ${stratum.label.split('(')[0].trim()}` : ''}
                  </div>

                  <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--ink)' }}>{p.notes}</p>

                  <div className="row-between" style={{ marginTop: 2 }}>
                    <div className="row" style={{ gap: 5 }}>
                      {p.kidFriendly && <span className="badge badge-gold">🧒 Enfants</span>}
                      {p.goodNeighbors?.length > 0 && (
                        <span className="badge badge-ok">
                          ✓ {p.goodNeighbors.slice(0, 2).map((id) => plantMap.get(id)?.name || id).join(', ')}
                        </span>
                      )}
                      {p.badNeighbors?.length > 0 && (
                        <span className="badge badge-warn">
                          ⚠️ {p.badNeighbors.slice(0, 1).map((id) => plantMap.get(id)?.name || id).join(', ')}
                        </span>
                      )}
                    </div>
                    <button
                      className="btn btn-sm btn-primary"
                      onClick={() => onPlacePlantOnPlan(p)}
                      title="Poser ce végétal directement sur votre plan"
                    >
                      <MapPin size={13} /> Poser sur le plan
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* SOUS-ONGLET 2 : MES SEMIS EN GODETS / PÉPINIÈRE */}
      {subTab === 'seedlings' && (
        <div className="stack">
          <form onSubmit={handleAddSeedlingSubmit} className="card-warm stack" style={{ gap: 10 }}>
            <h3 className="serif" style={{ margin: 0, color: 'var(--primary)' }}>
              <Sprout size={16} style={{ verticalAlign: -2, marginRight: 6 }} />
              Nouveau semis en godets / châssis
            </h3>
            <div className="grid-3" style={{ gap: 8 }}>
              <select className="select" value={sdPlantId} onChange={(e) => setSdPlantId(e.target.value)}>
                {allPlants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.emoji} {p.name}
                  </option>
                ))}
              </select>
              <input
                className="input"
                placeholder="Variété (ex. Cœur de Bœuf)"
                value={sdVariety}
                onChange={(e) => setSdVariety(e.target.value)}
              />
              <select className="select" value={sdZoneId} onChange={(e) => setSdZoneId(e.target.value)}>
                {allZones.map((z) => (
                  <option key={z.id} value={z.id}>
                    Destination : {z.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="row-between">
              <label className="row" style={{ fontSize: '0.84rem' }}>
                Nombre de godets :
                <input
                  type="number"
                  min="1"
                  className="input"
                  style={{ width: 80 }}
                  value={sdCount}
                  onChange={(e) => setSdCount(e.target.value)}
                />
              </label>
              <button type="submit" className="btn btn-primary btn-sm">
                <Plus size={15} /> Ajouter ce semis
              </button>
            </div>
          </form>

          <div className="grid-2">
            {(state.seedlings || []).map((sd) => {
              const plant = plantMap.get(sd.plantId);
              const targetZone = allZones.find((z) => z.id === sd.targetZoneId);
              return (
                <div key={sd.id} className="card stack" style={{ gap: 8 }}>
                  <div className="row-between">
                    <div>
                      <strong>
                        {plant?.emoji || '🌱'} {plant?.name || sd.plantId}
                        {sd.variety ? ` — ${sd.variety}` : ''}
                      </strong>
                      <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                        Semé le {sd.sowedAt} · {sd.count} godets · Destination :{' '}
                        <strong>{targetZone?.label || 'à choisir'}</strong>
                      </div>
                    </div>
                    <button className="icon-btn" onClick={() => onDeleteSeedling(sd.id)}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={() => onTransferSeedlingToPlan(sd)}
                  >
                    📍 Transférer sur le plan <ArrowRight size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SOUS-ONGLET 3 : BOÎTE À GRAINES */}
      {subTab === 'seeds' && (
        <div className="stack">
          <form onSubmit={handleAddSeedStockSubmit} className="card-warm stack" style={{ gap: 8 }}>
            <h3 className="serif" style={{ margin: 0, color: 'var(--primary)' }}>
              <Package size={16} style={{ verticalAlign: -2, marginRight: 6 }} />
              Ajouter un sachet en stock
            </h3>
            <div className="grid-3" style={{ gap: 8 }}>
              <select className="select" value={stPlantId} onChange={(e) => setStPlantId(e.target.value)}>
                {allPlants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.emoji} {p.name}
                  </option>
                ))}
              </select>
              <input
                className="input"
                placeholder="Variété / Marque (ex. Kokopelli)"
                value={stVariety}
                onChange={(e) => setStVariety(e.target.value)}
              />
              <input
                type="number"
                className="input"
                value={stYear}
                onChange={(e) => setStYear(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary btn-sm">
              <Plus size={15} /> Ranger dans ma boîte à graines
            </button>
          </form>

          <div className="grid-2">
            {(state.seedStock || []).map((st) => {
              const p = plantMap.get(st.plantId);
              return (
                <div key={st.id} className="card row-between">
                  <div>
                    <strong>
                      {p?.emoji || '📦'} {st.variety}
                    </strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                      {p?.name} · Acheté en {st.yearBought} · Stock : {st.remaining}
                    </div>
                  </div>
                  <button className="icon-btn" onClick={() => onDeleteSeedStock(st.id)}>
                    <Trash2 size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SOUS-ONGLET 4 : JOURNAL PHOTO AVANT / APRÈS */}
      {subTab === 'journal' && (
        <div className="stack">
          <div className="card-warm stack" style={{ gap: 10 }}>
            <h3 className="serif" style={{ margin: 0, color: 'var(--primary)' }}>
              📸 Journal Photo Avant / Après 
            </h3>
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--muted)' }}>
              Immortalisez le terrain nu, la création des noues, la plantation du verger et les sourires de les enfants année après année !
            </p>
            <div className="row">
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder="Légende (ex. Terrain avant terrassement, Noue après grosse pluie...)"
                value={jpCaption}
                onChange={(e) => setJpCaption(e.target.value)}
              />
              <label className="btn btn-primary" style={{ cursor: 'pointer' }}>
                <Camera size={16} /> Prendre / Ajouter une photo
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  style={{ display: 'none' }}
                  onChange={(e) => handleJournalUpload(e.target.files?.[0])}
                />
              </label>
            </div>
          </div>

          {(state.journalPhotos || []).length === 0 ? (
            <div className="card" style={{ textAlign: 'center', color: 'var(--muted)', padding: 28 }}>
              Aucune photo encore dans le journal. Prenez une première photo de votre terrain au jardin !
            </div>
          ) : (
            <div className="grid-3">
              {state.journalPhotos.map((jp) => (
                <JournalPhotoCard key={jp.id} item={jp} onDelete={onDeleteJournalPhoto} />
              ))}
            </div>
          )}
        </div>
      )}

      {editorOpen && (
        <PlantEditorModal
          initialPlant={editingPlant}
          onClose={() => {
            setEditorOpen(false);
            setEditingPlant(null);
          }}
          onSave={(savedPlant) => {
            onSavePlant(savedPlant);
            onNotify(
              editingPlant
                ? `✏️ Fiche « ${savedPlant.name} » mise à jour !`
                : `🌿 « ${savedPlant.name} » ajouté à votre bibliothèque !`
            );
          }}
        />
      )}
    </div>
  );
}
