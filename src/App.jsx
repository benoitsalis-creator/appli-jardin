import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Cloud,
  Hammer,
  Map as MapIcon,
  Mic,
  Sprout,
  Sun,
} from 'lucide-react';
import { INITIAL_PLANTS } from './data/plantCatalog';
import { computeGardenReminders } from './engine/reminderEngine';
import {
  driveAdapter,
  loadLocalState,
  migrateStateToV3,
  saveLocalState,
  syncGardenWithDrive,
} from './storage/StorageAdapter';
import TodayView from './views/TodayView';
import PlanView from './views/PlanView';
import PlantsView from './views/PlantsView';
import ProjectsView from './views/ProjectsView';
import AssistantView from './views/AssistantView';
import QuickCaptureModal from './components/QuickCaptureModal';

const TABS = [
  { id: 'today', label: 'Aujourd’hui', icon: Sun },
  { id: 'plan', label: 'Mon Plan', icon: MapIcon },
  { id: 'plants', label: 'Herbier', icon: Sprout },
  { id: 'projects', label: 'Projets & €', icon: Hammer },
  { id: 'assistant', label: 'IA & Maison', icon: Bot },
];

export default function App() {
  const [state, setState] = useState(() => loadLocalState());
  const [currentMonth] = useState(() => new Date().getMonth() + 1);
  const [tab, setTab] = useState(() => {
    const p = new URLSearchParams(window.location.search).get('tab');
    return TABS.some((t) => t.id === p) ? p : 'plan';
  });
  const [showCapture, setShowCapture] = useState(false);
  const [toast, setToast] = useState('');

  const notify = (msg) => {
    setToast(msg);
    window.clearTimeout(notify._timer);
    notify._timer = window.setTimeout(() => setToast(''), 3800);
  };

  // Persistance automatique locale hors-ligne + pont partagé vers L'Appli Familiale
  useEffect(() => {
    saveLocalState(state);
    try {
      const bridgePayload = {
        updatedAt: Date.now(),
        city: state.profile?.city || 'Ma Commune',
        availableHarvests: (state.harvests || [])
          .filter((h) => h.availableForKitchen)
          .map((h) => ({ id: h.id, label: h.label, qtyText: h.qtyText, date: h.date })),
        kidsGardenStars: state.kidsCorner?.teamStars || 0,
      };
      window.localStorage.setItem('maison_garden_bridge_v1', JSON.stringify(bridgePayload));
    } catch {
      // ignore storage quota
    }
  }, [state]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', state.settings?.theme || 'canopee');
  }, [state.settings?.theme]);

  // Fusionne le catalogue de base (194 végétaux) avec les fiches modifiées et ajoutées par la famille
  const allPlants = useMemo(() => {
    const map = new Map(INITIAL_PLANTS.map((p) => [p.id, p]));
    for (const cp of state.customPlants || []) {
      if (cp?.id) map.set(cp.id, cp);
    }
    return Array.from(map.values());
  }, [state.customPlants]);

  // Liste unifiée des zones (État actuel + variante active de chaque projet) pour l'Herbier et le Coach IA
  const allZones = useMemo(() => {
    const list = [...(state.terrainBase?.zones || [])];
    for (const proj of state.projects || []) {
      const activeVar =
        (proj.variants || []).find((v) => v.id === proj.activeVariantId) || proj.variants?.[0];
      if (activeVar?.zones) list.push(...activeVar.zones);
    }
    return list;
  }, [state.terrainBase?.zones, state.projects]);

  // Compteur temps réel des rappels Planter / Récolter de ce mois-ci (badge discret sur Aujourd'hui)
  const reminderSummary = useMemo(
    () => computeGardenReminders(state, allPlants, currentMonth),
    [state, allPlants, currentMonth]
  );

  const handleUpdateTerrainBase = (nextBase) => {
    setState((prev) => ({ ...prev, terrainBase: nextBase, updatedAt: Date.now() }));
  };

  const handleUpdateProjects = (nextProjects) => {
    setState((prev) => ({ ...prev, projects: nextProjects, updatedAt: Date.now() }));
  };

  const handleMergeProjectToBase = (projectId) => {
    setState((prev) => {
      const proj = (prev.projects || []).find((p) => p.id === projectId);
      if (!proj) return prev;
      const activeVar =
        (proj.variants || []).find((v) => v.id === proj.activeVariantId) || proj.variants?.[0];
      if (!activeVar) return prev;

      const existingZoneIds = new Set((prev.terrainBase?.zones || []).map((z) => z.id));
      const newZones = (activeVar.zones || []).filter((z) => !existingZoneIds.has(z.id));
      const existingModIds = new Set((prev.terrainBase?.topo?.mods || []).map((m) => m.id));
      const newMods = (activeVar.topoMods || []).filter((m) => !existingModIds.has(m.id));

      const nextBase = {
        ...prev.terrainBase,
        zones: [...(prev.terrainBase?.zones || []), ...newZones],
        topo: {
          ...prev.terrainBase?.topo,
          mods: [...(prev.terrainBase?.topo?.mods || []), ...newMods],
        },
      };

      const nextProjects = (prev.projects || []).map((p) =>
        p.id === projectId
          ? {
              ...p,
              status: 'done',
              visible: false,
              variants: (p.variants || []).map((v) =>
                v.id === activeVar.id ? { ...v, zones: [], topoMods: [] } : v
              ),
            }
          : p
      );

      return {
        ...prev,
        terrainBase: nextBase,
        projects: nextProjects,
        activeEditTarget: prev.activeEditTarget === projectId ? 'base' : prev.activeEditTarget,
        updatedAt: Date.now(),
      };
    });
    notify('✅ Projet réalisé intégré définitivement dans votre 📍 État actuel du terrain !');
  };

  const handleSavePlant = (plant) => {
    setState((prev) => {
      const others = (prev.customPlants || []).filter((p) => p.id !== plant.id);
      return { ...prev, customPlants: [...others, plant], updatedAt: Date.now() };
    });
  };

  // Pose en 1 clic n'importe quel végétal de la bibliothèque sur le calque actif du plan
  const handlePlacePlantOnPlan = (plant) => {
    const mpp = state.terrainBase?.metersPerPx || 0.165;
    const isWoody =
      plant.category === 'fruitier' ||
      plant.stratum === 'canopee' ||
      plant.stratum === 'sous_canopee' ||
      (plant.canopyAdultM && plant.canopyAdultM >= 2.0);

    if (isWoody) {
      const adultR = Math.max(12, Math.min(48, (plant.canopyAdultM || 4.5) / (2 * mpp)));
      const newZone = {
        id: `z-${Date.now()}`,
        type: plant.category === 'fruitier' ? 'guild' : 'tree',
        label: `${plant.emoji || '🌳'} ${plant.name}`,
        shape: 'circle',
        x: 140 + Math.round(Math.random() * 80),
        y: 340 + Math.round(Math.random() * 110),
        r: Math.max(7, Math.round(adultR * 0.38)),
        adultR: Math.round(adultR),
        stratum: plant.stratum || 'sous_canopee',
        sun: plant.sun || 'full',
        permaZone: 3,
        notes: plant.notes || '',
      };

      setState((prev) => {
        const target = prev.viewMode === 'base_only' ? 'base' : prev.activeEditTarget || 'base';
        let nextBase = prev.terrainBase;
        let nextProjects = prev.projects || [];

        if (target === 'base' || !nextProjects.some((p) => p.id === target)) {
          nextBase = { ...prev.terrainBase, zones: [...(prev.terrainBase?.zones || []), newZone] };
        } else {
          nextProjects = nextProjects.map((p) => {
            if (p.id !== target) return p;
            const activeVar = (p.variants || []).find((v) => v.id === p.activeVariantId) || p.variants?.[0];
            return {
              ...p,
              visible: true,
              variants: (p.variants || []).map((v) =>
                v.id === activeVar?.id ? { ...v, zones: [...(v.zones || []), newZone] } : v
              ),
            };
          });
        }

        return {
          ...prev,
          terrainBase: nextBase,
          projects: nextProjects,
          plantings: [
            ...(prev.plantings || []),
            {
              id: `pl-${Date.now()}`,
              year: new Date().getFullYear(),
              season: 'automne_hiver',
              zoneId: newZone.id,
              plantId: plant.id,
              variety: '',
              quantity: 1,
              status: 'planned',
              sowedAt: '',
              plantedAt: '',
              rating: 0,
              photos: [],
              notes: plant.notes || '',
              updatedAt: Date.now(),
            },
          ],
          updatedAt: Date.now(),
        };
      });
      notify(`🌳 ${plant.name} posé sur le plan (canopée adulte Ø ${plant.canopyAdultM || 4.5} m) !`);
      setTab('plan');
      return;
    }

    const targetZone =
      (plant.kidFriendly && allZones.find((z) => z.type === 'kids')) ||
      allZones.find((z) => z.type === 'bed') ||
      allZones[0];

    setState((prev) => ({
      ...prev,
      plantings: [
        ...(prev.plantings || []),
        {
          id: `pl-${Date.now()}`,
          year: new Date().getFullYear(),
          season: 'printemps_ete',
          zoneId: targetZone?.id || '',
          plantId: plant.id,
          variety: '',
          quantity: 2,
          status: 'planned',
          sowedAt: '',
          plantedAt: '',
          rating: 0,
          photos: [],
          notes: '',
          updatedAt: Date.now(),
        },
      ],
      updatedAt: Date.now(),
    }));
    notify(`🌱 ${plant.name} ajouté sur « ${targetZone?.label || 'le plan'} » !`);
    setTab('plan');
  };

  const handleMarkReminderPlanted = (plantingId) => {
    const today = new Date().toISOString().slice(0, 10);
    setState((prev) => ({
      ...prev,
      plantings: (prev.plantings || []).map((pl) =>
        pl.id === plantingId ? { ...pl, status: 'planted', plantedAt: today, updatedAt: Date.now() } : pl
      ),
      updatedAt: Date.now(),
    }));
    notify('🪴 Super ! Plantation marquée comme faite — le rappel de récolte prendra le relais !');
  };

  const handleMarkReminderHarvested = (reminder) => {
    const today = new Date().toISOString().slice(0, 10);
    const label = `${reminder.plant?.name || 'Récolte'}${reminder.variety ? ` (${reminder.variety})` : ''}`;
    setState((prev) => ({
      ...prev,
      harvests: [
        {
          id: `h-${Date.now()}`,
          plantId: reminder.plant?.id || '',
          label,
          qtyText: 'Récolte fraîche',
          date: today,
          availableForKitchen: true,
          sentToFamilyApp: false,
          updatedAt: Date.now(),
        },
        ...(prev.harvests || []),
      ],
      plantings: (prev.plantings || []).map((pl) =>
        pl.id === reminder.plantingId ? { ...pl, status: 'harvest', updatedAt: Date.now() } : pl
      ),
      updatedAt: Date.now(),
    }));
    notify(`🧺 ${label} récolté et partagé vers la cuisine de L’Appli Familiale !`);
  };

  const handleSyncDrive = async () => {
    const synced = await syncGardenWithDrive(state);
    setState(migrateStateToV3(synced));
    notify('☁️ Synchronisé avec Maison/garden.json sur Google Drive !');
  };

  const motifClass = `motif-${state.settings?.motif || 'utopies'}`;

  return (
    <div className="app-shell">
      <div className={`motif-strip ${motifClass} no-print`} />

      <header className="app-header no-print">
        <div className="header-inner">
          <div className="brand-group">
            <div className="brand-mark" aria-hidden="true">
              🌿
            </div>
            <div>
              <h1 className="brand-title serif">L’Appli Jardin</h1>
              <span className="brand-sub">
                {state.profile.city} · Sol {state.profile.soilType}
              </span>
            </div>
          </div>

          <div className="header-actions">
            <button
              className="btn btn-accent btn-sm"
              onClick={() => setShowCapture(true)}
              title="Dictée vocale ou photo caméra directe"
            >
              <Mic size={14} /> Capture
            </button>
            <button
              className="btn btn-sm"
              onClick={() => setTab('assistant')}
              title="Statut Google Drive Maison/"
            >
              <Cloud size={14} color={driveAdapter.isConnected() ? '#3F6255' : '#6C655D'} />
              <span>{driveAdapter.isConnected() ? 'Drive OK' : 'Local'}</span>
            </button>
          </div>
        </div>

        <nav className="desktop-tabs" aria-label="Navigation principale">
          {TABS.map((t) => {
            const Icon = t.icon;
            const showBadge = t.id === 'today' && reminderSummary.totalUrgent > 0;
            return (
              <button
                key={t.id}
                className={`tab-pill ${tab === t.id ? 'active' : ''}`}
                onClick={() => setTab(t.id)}
              >
                <Icon size={16} />
                <span>{t.label}</span>
                {showBadge && (
                  <span
                    style={{
                      background: tab === t.id ? '#E5A938' : '#C75C30',
                      color: tab === t.id ? '#2C2416' : '#FAF7F2',
                      borderRadius: 999,
                      padding: '1px 6px',
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      lineHeight: 1.3,
                    }}
                  >
                    {reminderSummary.totalUrgent}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="app-main">
        {tab === 'today' && (
          <TodayView
            state={state}
            allPlants={allPlants}
            onMarkReminderPlanted={handleMarkReminderPlanted}
            onMarkReminderHarvested={handleMarkReminderHarvested}
            onToggleKidMission={(missionId) =>
              setState((prev) => {
                let delta = 0;
                const missions = (prev.kidsCorner?.missions || []).map((m) => {
                  if (m.id !== missionId) return m;
                  delta = m.done ? -1 : 1;
                  return { ...m, done: !m.done, updatedAt: Date.now() };
                });
                const nextStars = Math.max(0, (prev.kidsCorner?.teamStars || 0) + delta);
                if (delta > 0) notify('⭐ Bravo les Mini-Jardiniers ! +1 étoile partagée vers L’Appli Familiale !');
                return {
                  ...prev,
                  kidsCorner: { ...prev.kidsCorner, teamStars: nextStars, missions },
                  updatedAt: Date.now(),
                };
              })
            }
            onAddKidMission={(title) =>
              setState((prev) => ({
                ...prev,
                kidsCorner: {
                  ...prev.kidsCorner,
                  missions: [
                    ...(prev.kidsCorner?.missions || []),
                    {
                      id: `km-${Date.now()}`,
                      title,
                      child: 'les enfants',
                      emoji: '🌻',
                      done: false,
                      updatedAt: Date.now(),
                    },
                  ],
                },
              }))
            }
            onAddHarvest={(h) =>
              setState((prev) => ({ ...prev, harvests: [h, ...(prev.harvests || [])], updatedAt: Date.now() }))
            }
            onToggleHarvestKitchen={(id) =>
              setState((prev) => ({
                ...prev,
                harvests: (prev.harvests || []).map((h) =>
                  h.id === id ? { ...h, availableForKitchen: !h.availableForKitchen, updatedAt: Date.now() } : h
                ),
              }))
            }
            onOpenCapture={() => setShowCapture(true)}
            onGoToPlan={() => setTab('plan')}
            onNotify={notify}
          />
        )}

        {tab === 'plan' && (
          <PlanView
            state={state}
            allPlants={allPlants}
            onUpdateTerrainBase={handleUpdateTerrainBase}
            onUpdateProjects={handleUpdateProjects}
            onSetViewMode={(vm) => setState((prev) => ({ ...prev, viewMode: vm }))}
            onSetActiveEditTarget={(target) => setState((prev) => ({ ...prev, activeEditTarget: target }))}
            onMergeProjectToBase={handleMergeProjectToBase}
            onUpdateProfile={(patch) =>
              setState((prev) => ({ ...prev, profile: { ...prev.profile, ...patch }, updatedAt: Date.now() }))
            }
            onAddPlanting={(pl) =>
              setState((prev) => ({ ...prev, plantings: [...(prev.plantings || []), pl], updatedAt: Date.now() }))
            }
            onUpdatePlanting={(pl) =>
              setState((prev) => ({
                ...prev,
                plantings: (prev.plantings || []).map((x) => (x.id === pl.id ? pl : x)),
                updatedAt: Date.now(),
              }))
            }
            onDeletePlanting={(id) =>
              setState((prev) => ({
                ...prev,
                plantings: (prev.plantings || []).filter((x) => x.id !== id),
                updatedAt: Date.now(),
              }))
            }
            onNotify={notify}
          />
        )}

        {tab === 'plants' && (
          <PlantsView
            state={state}
            allZones={allZones}
            allPlants={allPlants}
            onSavePlant={handleSavePlant}
            onPlacePlantOnPlan={handlePlacePlantOnPlan}
            onAddSeedling={(sd) =>
              setState((prev) => ({ ...prev, seedlings: [sd, ...(prev.seedlings || [])] }))
            }
            onTransferSeedlingToPlan={(sd) => {
              const targetZoneId =
                sd.targetZoneId || allZones.find((z) => z.type === 'bed')?.id || allZones[0]?.id || '';
              setState((prev) => ({
                ...prev,
                plantings: [
                  ...(prev.plantings || []),
                  {
                    id: `pl-${Date.now()}`,
                    year: new Date().getFullYear(),
                    season: 'printemps_ete',
                    zoneId: targetZoneId,
                    plantId: sd.plantId,
                    variety: sd.variety || '',
                    quantity: sd.count || 1,
                    status: 'planted',
                    sowedAt: sd.sowedAt,
                    plantedAt: new Date().toISOString().slice(0, 10),
                    rating: 0,
                    photos: [],
                    notes: 'Transféré depuis Mes Semis en godets.',
                    updatedAt: Date.now(),
                  },
                ],
                seedlings: (prev.seedlings || []).filter((x) => x.id !== sd.id),
              }));
              notify('📍 Semis transféré sur votre plan !');
              setTab('plan');
            }}
            onDeleteSeedling={(id) =>
              setState((prev) => ({ ...prev, seedlings: (prev.seedlings || []).filter((x) => x.id !== id) }))
            }
            onAddSeedStock={(st) =>
              setState((prev) => ({ ...prev, seedStock: [st, ...(prev.seedStock || [])] }))
            }
            onDeleteSeedStock={(id) =>
              setState((prev) => ({ ...prev, seedStock: (prev.seedStock || []).filter((x) => x.id !== id) }))
            }
            onAddJournalPhoto={(jp) =>
              setState((prev) => ({ ...prev, journalPhotos: [jp, ...(prev.journalPhotos || [])] }))
            }
            onDeleteJournalPhoto={(id) =>
              setState((prev) => ({ ...prev, journalPhotos: (prev.journalPhotos || []).filter((x) => x.id !== id) }))
            }
            onNotify={notify}
          />
        )}

        {tab === 'projects' && (
          <ProjectsView
            state={state}
            onTogglePhaseStep={(phaseId, stepId) =>
              setState((prev) => ({
                ...prev,
                projectPhases: (prev.projectPhases || []).map((ph) =>
                  ph.id !== phaseId
                    ? ph
                    : {
                        ...ph,
                        steps: (ph.steps || []).map((s) => (s.id === stepId ? { ...s, done: !s.done } : s)),
                      }
                ),
              }))
            }
            onAddPhaseStep={(phaseId, text) =>
              setState((prev) => ({
                ...prev,
                projectPhases: (prev.projectPhases || []).map((ph) =>
                  ph.id !== phaseId
                    ? ph
                    : { ...ph, steps: [...(ph.steps || []), { id: `ps-${Date.now()}`, text, done: false }] }
                ),
              }))
            }
            onUpdatePhaseBudget={(phaseId, patch) =>
              setState((prev) => ({
                ...prev,
                projectPhases: (prev.projectPhases || []).map((ph) =>
                  ph.id === phaseId ? { ...ph, ...patch } : ph
                ),
              }))
            }
            onAddTask={(t) => setState((prev) => ({ ...prev, tasks: [t, ...(prev.tasks || [])] }))}
            onToggleTask={(id) =>
              setState((prev) => ({
                ...prev,
                tasks: (prev.tasks || []).map((t) => (t.id === id ? { ...t, done: !t.done, updatedAt: Date.now() } : t)),
              }))
            }
            onDeleteTask={(id) =>
              setState((prev) => ({ ...prev, tasks: (prev.tasks || []).filter((t) => t.id !== id) }))
            }
            onAddShopping={(item) =>
              setState((prev) => ({ ...prev, shopping: [item, ...(prev.shopping || [])] }))
            }
            onToggleShopping={(id) =>
              setState((prev) => ({
                ...prev,
                shopping: (prev.shopping || []).map((s) =>
                  s.id === id ? { ...s, bought: !s.bought, updatedAt: Date.now() } : s
                ),
              }))
            }
            onDeleteShopping={(id) =>
              setState((prev) => ({ ...prev, shopping: (prev.shopping || []).filter((s) => s.id !== id) }))
            }
            onNotify={notify}
          />
        )}

        {tab === 'assistant' && (
          <AssistantView
            state={state}
            allZones={allZones}
            onUpdateProfile={(patch) =>
              setState((prev) => ({ ...prev, profile: { ...prev.profile, ...patch }, updatedAt: Date.now() }))
            }
            onUpdateSettings={(patch) =>
              setState((prev) => ({ ...prev, settings: { ...prev.settings, ...patch }, updatedAt: Date.now() }))
            }
            onSyncDrive={handleSyncDrive}
            onImportJsonState={(imported) => setState(migrateStateToV3({ ...imported, updatedAt: Date.now() }))}
            onNotify={notify}
          />
        )}
      </main>

      <nav className="bottom-nav no-print" aria-label="Navigation mobile">
        {TABS.map((t) => {
          const Icon = t.icon;
          const showBadge = t.id === 'today' && reminderSummary.totalUrgent > 0;
          return (
            <button
              key={t.id}
              className={`bottom-nav-btn ${tab === t.id ? 'active' : ''}`}
              onClick={() => setTab(t.id)}
              style={{ position: 'relative' }}
            >
              <Icon size={20} />
              <span>{t.label}</span>
              {showBadge && (
                <span
                  style={{
                    position: 'absolute',
                    top: 3,
                    right: '18%',
                    background: '#C75C30',
                    color: '#FAF7F2',
                    borderRadius: 999,
                    padding: '0 5px',
                    fontSize: '0.65rem',
                    fontWeight: 700,
                    lineHeight: '15px',
                  }}
                >
                  {reminderSummary.totalUrgent}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {showCapture && (
        <QuickCaptureModal
          onClose={() => setShowCapture(false)}
          onAddHarvest={(h) =>
            setState((prev) => ({ ...prev, harvests: [h, ...(prev.harvests || [])], updatedAt: Date.now() }))
          }
          onAddTask={(t) => setState((prev) => ({ ...prev, tasks: [t, ...(prev.tasks || [])] }))}
          onAddShopping={(s) => setState((prev) => ({ ...prev, shopping: [s, ...(prev.shopping || [])] }))}
          onAddJournalPhoto={(jp) =>
            setState((prev) => ({ ...prev, journalPhotos: [jp, ...(prev.journalPhotos || [])] }))
          }
          onNotify={notify}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
