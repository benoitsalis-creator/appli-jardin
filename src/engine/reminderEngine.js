/**
 * Moteur de Rappels Intelligents « Quand planter / Quand récolter » :
 * Analyse l'État actuel du terrain + tous les Projets en statut Validé / En cours / Réalisé
 * et génère des rappels actionnables pour ce mois-ci et le mois prochain.
 */

export const PROJECT_STATUSES = {
  idea: { id: 'idea', label: 'Idée / Étude', emoji: '💭', triggersReminders: false },
  validated: { id: 'validated', label: 'Validé (à faire)', emoji: '📐', triggersReminders: true },
  in_progress: { id: 'in_progress', label: 'En cours', emoji: '🚧', triggersReminders: true },
  done: { id: 'done', label: 'Réalisé', emoji: '✅', triggersReminders: true },
};

const MONTH_NAMES = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre',
];

export function computeGardenReminders(state, allPlants = [], currentMonth = new Date().getMonth() + 1) {
  const nextMonth = (currentMonth % 12) + 1;
  const plantMap = new Map(allPlants.map((p) => [p.id, p]));

  // Construit l'index zoneId -> { zoneLabel, projectName, projectStatus, isBase }
  const zoneMeta = new Map();
  for (const z of state.terrainBase?.zones || []) {
    zoneMeta.set(z.id, {
      zoneLabel: z.label,
      projectName: 'État actuel du terrain',
      projectStatus: 'done',
      activeForReminders: true,
    });
  }

  for (const proj of state.projects || []) {
    const activeVar =
      (proj.variants || []).find((v) => v.id === proj.activeVariantId) || proj.variants?.[0];
    const triggers = Boolean(PROJECT_STATUSES[proj.status]?.triggersReminders);
    for (const z of activeVar?.zones || []) {
      zoneMeta.set(z.id, {
        zoneLabel: z.label,
        projectName: proj.name,
        projectStatus: proj.status,
        activeForReminders: triggers,
      });
    }
  }

  const nowReminders = [];
  const upcomingReminders = [];

  for (const pl of state.plantings || []) {
    if (pl.status === 'done') continue;
    const plant = plantMap.get(pl.plantId);
    if (!plant) continue;
    const meta = zoneMeta.get(pl.zoneId);
    if (meta && !meta.activeForReminders) continue; // Ignore les projets encore en "Idée / Brouillon"

    const sourceLabel = meta
      ? `${meta.zoneLabel} (${meta.projectName})`
      : 'Plan du jardin';

    const pushIf = (list, kind, verb, badge, monthNum) => {
      list.push({
        id: `${pl.id}-${kind}-${monthNum}`,
        plantingId: pl.id,
        kind, // sow | plant | harvest
        monthNum,
        monthLabel: MONTH_NAMES[monthNum - 1],
        plant,
        variety: pl.variety || '',
        sourceLabel,
        verb,
        badge,
        currentStatus: pl.status,
      });
    };

    const sowIn = plant.sowIndoor || [];
    const sowOut = Array.isArray(pl.customSowOutdoor) && pl.customSowOutdoor.length > 0
      ? pl.customSowOutdoor
      : (plant.sowOutdoor || []);
    const plantM = Array.isArray(pl.customPlantMonths) && pl.customPlantMonths.length > 0
      ? pl.customPlantMonths
      : (plant.plantMonths || []);
    const harvestM = Array.isArray(pl.customHarvestMonths) && pl.customHarvestMonths.length > 0
      ? pl.customHarvestMonths
      : (plant.harvestMonths || []);

    // 1. Semis ou Plantation attendus si pas encore planté/en récolte
    if (pl.status === 'planned') {
      if (sowIn.includes(currentMonth)) {
        pushIf(nowReminders, 'sow', 'Semer sous abri / en godets', '🌱 Semis abri', currentMonth);
      } else if (sowOut.includes(currentMonth)) {
        pushIf(nowReminders, 'sow', 'Semer en pleine terre', '🌿 Semis direct', currentMonth);
      } else if (plantM.includes(currentMonth)) {
        pushIf(nowReminders, 'plant', 'Planter / repiquer au jardin', '🪴 À planter', currentMonth);
      } else {
        // Regarde le mois prochain pour anticiper !
        if (sowIn.includes(nextMonth) || sowOut.includes(nextMonth)) {
          pushIf(upcomingReminders, 'sow', `Préparer le semis (${MONTH_NAMES[nextMonth - 1]})`, '🌱 Mois prochain', nextMonth);
        } else if (plantM.includes(nextMonth)) {
          pushIf(upcomingReminders, 'plant', `Préparer la plantation (${MONTH_NAMES[nextMonth - 1]})`, '🪴 Mois prochain', nextMonth);
        }
      }
    }

    // 2. Si déjà semé en godet -> rappeler de planter quand vient le mois de plantation
    if (pl.status === 'sowed') {
      if (plantM.includes(currentMonth)) {
        pushIf(nowReminders, 'plant', 'Repiquer / mettre en terre maintenant', '🪴 À planter', currentMonth);
      } else if (plantM.includes(nextMonth)) {
        pushIf(upcomingReminders, 'plant', `Repiquage prévu en ${MONTH_NAMES[nextMonth - 1]}`, '🪴 Bientôt', nextMonth);
      }
    }

    // 3. Rappels de Récolte si planté, en croissance, semé direct ou en récolte
    if (['sowed', 'planted', 'growing', 'harvest'].includes(pl.status)) {
      if (harvestM.includes(currentMonth)) {
        pushIf(nowReminders, 'harvest', 'Période de récolte ouverte !', '🧺 Récolter', currentMonth);
      } else if (harvestM.includes(nextMonth)) {
        pushIf(upcomingReminders, 'harvest', `Récolte attendue dès ${MONTH_NAMES[nextMonth - 1]}`, '🧺 Bientôt', nextMonth);
      }
    }
  }

  // Déduplique et trie (Planter/Semer puis Récolter)
  const order = { plant: 0, sow: 1, harvest: 2 };
  nowReminders.sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9));
  upcomingReminders.sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9));

  return {
    nowReminders,
    upcomingReminders,
    totalUrgent: nowReminders.length,
    currentMonthName: MONTH_NAMES[currentMonth - 1],
    nextMonthName: MONTH_NAMES[nextMonth - 1],
  };
}
