import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Calendar,
  Camera,
  CheckCircle2,
  CloudRain,
  Mic,
  Plus,
  Star,
  Utensils,
} from 'lucide-react';
import seasonPrintempsImg from '../assets/season_printemps.webp';
import heroEteImg from '../assets/hero_saisons.webp';
import seasonAutomneImg from '../assets/season_automne.webp';
import seasonHiverImg from '../assets/season_hiver.webp';
import { BotanicalDivider } from '../components/BotanicalArtwork';
import { computeGardenReminders, PROJECT_STATUSES } from '../engine/reminderEngine';
import { downloadRemindersIcs } from '../engine/icsExporter';
import { buildGardenWeatherAdvice, describeWmo, fetchLocalWeather } from '../engine/weatherEngine';

const MONTH_NAMES = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre',
];

const SEASONS = {
  printemps: {
    key: 'printemps',
    label: 'P R I N T E M P S',
    short: 'Printemps',
    emoji: '🌸',
    img: seasonPrintempsImg,
    mood: 'Bourgeons, premiers semis, primevères & réveil des fruitiers',
  },
  ete: {
    key: 'ete',
    label: 'É T É',
    short: 'Été',
    emoji: '☀️',
    img: heroEteImg,
    mood: 'Canopée luxuriante, récoltes généreuses & fraîcheur des noues',
  },
  automne: {
    key: 'automne',
    label: 'A U T O M N E',
    short: 'Automne',
    emoji: '🍂',
    img: seasonAutomneImg,
    mood: 'Grande saison des plantations racines nues (haies, fruitiers & forêt comestible)',
  },
  hiver: {
    key: 'hiver',
    label: 'H I V E R',
    short: 'Hiver',
    emoji: '❄️',
    img: seasonHiverImg,
    mood: 'Repos du sol argileux paillé, taille douce, plans & perce-neige',
  },
};

function getSeasonKeyForMonth(month) {
  if (month >= 3 && month <= 5) return 'printemps';
  if (month >= 6 && month <= 8) return 'ete';
  if (month >= 9 && month <= 11) return 'automne';
  return 'hiver';
}

export default function TodayView({
  state,
  allPlants,
  onMarkReminderPlanted,
  onMarkReminderHarvested,
  onToggleKidMission,
  onAddKidMission,
  onAddHarvest,
  onToggleHarvestKitchen,
  onOpenCapture,
  onGoToPlan,
  onNotify,
}) {
  const [currentMonth] = useState(() => new Date().getMonth() + 1);
  const [selectedSeasonKey, setSelectedSeasonKey] = useState(() => getSeasonKeyForMonth(new Date().getMonth() + 1));
  const season = SEASONS[selectedSeasonKey] || SEASONS.printemps;

  const [weather, setWeather] = useState(null);
  const [weatherErr, setWeatherErr] = useState(false);

  const [harvestLabel, setHarvestLabel] = useState('');
  const [harvestQty, setHarvestQty] = useState('');
  const [newKidMission, setNewKidMission] = useState('');

  useEffect(() => {
    let alive = true;
    fetchLocalWeather(state.profile.lat || 48.1173, state.profile.lon || -1.6778)
      .then((w) => {
        if (alive) setWeather(w);
      })
      .catch(() => {
        if (alive) setWeatherErr(true);
      });
    return () => {
      alive = false;
    };
  }, [state.profile.lat, state.profile.lon]);

  const advice = useMemo(
    () => buildGardenWeatherAdvice(weather, state.profile.soilType),
    [weather, state.profile.soilType]
  );

  // Moteur intelligent de rappels Planter / Récolter lié à l'État actuel + Projets Validés / En cours / Réalisés
  const reminders = useMemo(
    () => computeGardenReminders(state, allPlants, currentMonth),
    [state, allPlants, currentMonth]
  );

  const handleQuickHarvest = (e) => {
    e.preventDefault();
    if (!harvestLabel.trim()) return;
    onAddHarvest({
      id: `h-${Date.now()}`,
      plantId: '',
      label: harvestLabel.trim(),
      qtyText: harvestQty.trim() || 'Récolte fraîche',
      date: new Date().toISOString().slice(0, 10),
      availableForKitchen: true,
      sentToFamilyApp: false,
      updatedAt: Date.now(),
    });
    setHarvestLabel('');
    setHarvestQty('');
    onNotify('🧺 Récolte enregistrée et partagée vers L’Appli Familiale !');
  };

  const handleAddMission = (e) => {
    e.preventDefault();
    if (!newKidMission.trim()) return;
    onAddKidMission(newKidMission.trim());
    setNewKidMission('');
  };

  const handleExportReminders = () => {
    const all = [...reminders.nowReminders, ...reminders.upcomingReminders];
    if (all.length === 0) {
      onNotify('Aucun rappel actif à exporter pour le moment.');
      return;
    }
    downloadRemindersIcs(all);
    onNotify(`📅 ${all.length} rappel(s) Planter/Récolter exportés en .ics pour Google Agenda !`);
  };

  const kidsMissions = state.kidsCorner?.missions || [];
  const teamStars = state.kidsCorner?.teamStars || 0;
  const projects = state.projects || [];

  return (
    <div className="stack">
      {/* Bannière 4 saisons illustrée façon album naturaliste */}
      <section className="hero-banner" style={{ minHeight: 224 }}>
        <img src={season.img} alt={`Illustration ${season.short} du jardin`} className="hero-banner-img" />
        <div className="hero-banner-scrim" />
        <div className="hero-banner-content">
          <div className="row" style={{ gap: 5, marginBottom: 10 }}>
            {Object.values(SEASONS).map((s) => (
              <button
                key={s.key}
                onClick={() => setSelectedSeasonKey(s.key)}
                className={`btn btn-sm ${selectedSeasonKey === s.key ? 'btn-primary' : ''}`}
                style={{
                  borderRadius: 999,
                  padding: '4px 10px',
                  fontSize: '0.73rem',
                  letterSpacing: '0.06em',
                  background: selectedSeasonKey === s.key ? 'var(--primary)' : 'rgba(250, 247, 242, 0.88)',
                }}
              >
                {s.emoji} {s.short}
              </button>
            ))}
          </div>

          <div className="hero-season-tag">
            {season.emoji} {season.label} · {MONTH_NAMES[currentMonth - 1]}
          </div>
          <h2 className="serif" style={{ margin: '0 0 6px', fontSize: '1.65rem', color: 'var(--leaf-deep)' }}>
            Bonjour au jardin de {state.profile.city}
          </h2>
          <p style={{ margin: '0 0 12px', fontSize: '0.86rem', color: 'var(--muted)' }}>
            {season.mood} — sol <strong>{state.profile.soilType}</strong>.
          </p>
          <div className="row">
            <button className="btn btn-primary btn-sm" onClick={onGoToPlan}>
              🗺️ Ouvrir mon plan &amp; projets
            </button>
            <button className="btn btn-accent btn-sm" onClick={onOpenCapture}>
              <Mic size={14} /> Dicter / <Camera size={14} /> Photo
            </button>
          </div>
        </div>
      </section>

      {/* =====================================================================
          RAPPELS INTELLIGENTS : QUAND PLANTER & QUAND RÉCOLTER (v0.3)
          ===================================================================== */}
      <section className="card-arch stack" style={{ gap: 12 }}>
        <div className="row-between">
          <div>
            <span className="badge badge-gold">
              <Bell size={12} /> RAPPELS AUTOMATIQUES · {reminders.currentMonthName.toUpperCase()}
            </span>
            <h3 className="serif" style={{ margin: '6px 0 2px', color: 'var(--primary)' }}>
              Quand planter &amp; Quand récolter vos projets en cours
            </h3>
            <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
              Calculé automatiquement depuis votre <strong>État actuel</strong> et vos projets en statut <strong>Validé / En cours / Réalisé</strong>.
            </span>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <span className={`badge ${reminders.totalUrgent > 0 ? 'badge-ok' : ''}`}>
              {reminders.totalUrgent} ce mois-ci
            </span>
            <button className="btn btn-sm" onClick={handleExportReminders} title="Exporter dans Google Agenda / Apple Calendar">
              <Calendar size={14} /> Exporter (.ics)
            </button>
          </div>
        </div>

        {/* Résumé des projets suivis vs en idée */}
        {projects.length > 0 && (
          <div className="row" style={{ gap: 6 }}>
            {projects.map((p) => {
              const st = PROJECT_STATUSES[p.status] || PROJECT_STATUSES.idea;
              return (
                <button
                  key={p.id}
                  onClick={onGoToPlan}
                  className={`badge ${st.triggersReminders ? 'badge-ok' : ''}`}
                  style={{ opacity: st.triggersReminders ? 1 : 0.65, cursor: 'pointer' }}
                  title={
                    st.triggersReminders
                      ? 'Rappels activés pour ce projet'
                      : 'Projet en Idée — passez-le en Validé ou En cours sur le Plan pour activer ses rappels'
                  }
                >
                  {p.emoji} {p.name} · {st.emoji} {st.label}
                </button>
              );
            })}
          </div>
        )}

        {reminders.nowReminders.length === 0 ? (
          <div className="card-warm" style={{ padding: 12, fontSize: '0.85rem', color: 'var(--muted)' }}>
            ✨ Aucun semis, plantation ou récolte urgent en <strong>{reminders.currentMonthName}</strong> sur vos projets validés.
            Profitez-en pour pailler l’argile, affiner vos variantes sur le Plan ou parcourir les <strong>{allPlants.length} plantes</strong> de votre Herbier !
          </div>
        ) : (
          <div className="grid-2" style={{ gap: 8 }}>
            {reminders.nowReminders.map((r) => (
              <div
                key={r.id}
                style={{
                  padding: '10px 12px',
                  borderRadius: 12,
                  background: r.kind === 'harvest' ? 'var(--accent-soft)' : 'var(--bg)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6, marginBottom: 2 }}>
                    <span className={`badge ${r.kind === 'harvest' ? 'badge-gold' : 'badge-ok'}`} style={{ fontSize: '0.7rem' }}>
                      {r.badge}
                    </span>
                    <strong style={{ fontSize: '0.9rem' }}>
                      {r.plant.emoji} {r.plant.name}
                    </strong>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--ink)' }}>
                    {r.verb}{r.variety ? ` · ${r.variety}` : ''}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>📍 {r.sourceLabel}</div>
                </div>

                {r.kind === 'harvest' ? (
                  <button
                    className="btn btn-accent btn-sm"
                    onClick={() => onMarkReminderHarvested(r)}
                    title="Noter la récolte et l'envoyer à la cuisine de L'Appli Familiale"
                  >
                    🧺 Récolté !
                  </button>
                ) : (
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={() => onMarkReminderPlanted(r.plantingId)}
                    title="Marquer comme planté au jardin"
                  >
                    ✓ Planté !
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Aperçu du mois prochain pour anticiper */}
        {reminders.upcomingReminders.length > 0 && (
          <div style={{ paddingTop: 6, borderTop: '1px dashed var(--border)' }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--muted)', marginBottom: 6 }}>
              🔭 À anticiper dès {reminders.nextMonthName} ({reminders.upcomingReminders.length}) :
            </div>
            <div className="row" style={{ gap: 6 }}>
              {reminders.upcomingReminders.slice(0, 8).map((u) => (
                <span key={u.id} className="badge" style={{ fontSize: '0.75rem' }}>
                  {u.plant.emoji} {u.plant.name} — {u.verb}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Météo mon jardin Open-Meteo + Conseil Sol Argileux */}
      <section className="card stack" style={{ gap: 12 }}>
        <div className="row-between">
          <div>
            <h3 className="serif" style={{ margin: 0, color: 'var(--primary)' }}>
              <CloudRain size={17} style={{ verticalAlign: -3, marginRight: 6 }} />
              Météo &amp; Arrosage malin — {state.profile.city}
            </h3>
            <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
              Open-Meteo gratuit (sans clé API) · adapté sol argileux breton
            </span>
          </div>
          {weather && (
            <span className="badge badge-water">Pluie 3 derniers jours : {weather.pastRain3d} mm</span>
          )}
        </div>

        {advice.frostAlert && (
          <div className="badge badge-warn" style={{ borderRadius: 12, padding: '10px 12px', fontSize: '0.85rem' }}>
            {advice.frostAlert}
          </div>
        )}

        <div className="card-warm" style={{ padding: 12, fontSize: '0.88rem' }}>
          <div>{advice.wateringAdvice}</div>
          {advice.clayTip && (
            <div style={{ marginTop: 6, color: 'var(--leaf-deep)', fontSize: '0.83rem' }}>{advice.clayTip}</div>
          )}
        </div>

        {weather?.forecast?.length > 0 ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>
            {weather.forecast.map((day, idx) => {
              const info = describeWmo(day.code);
              const dObj = new Date(day.date + 'T12:00:00');
              const label = idx === 0 ? 'Auj.' : dObj.toLocaleDateString('fr-FR', { weekday: 'short' });
              return (
                <div
                  key={day.date}
                  style={{
                    background: idx === 0 ? 'var(--primary-soft)' : 'var(--bg)',
                    border: '1px solid var(--border)',
                    borderRadius: 14,
                    padding: '8px 6px',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--muted)' }}>{label}</div>
                  <div style={{ fontSize: '1.35rem', margin: '3px 0' }}>{info.emoji}</div>
                  <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                    {day.tMax}° <span style={{ color: 'var(--muted)', fontWeight: 400 }}>/ {day.tMin}°</span>
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--secondary)' }}>
                    {day.rainMm > 0 ? `${day.rainMm} mm` : 'sec'}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
            {weatherErr
              ? 'Prévisions hors-ligne — se mettra à jour dès le retour du réseau.'
              : 'Chargement de la météo locale du jardin…'}
          </div>
        )}
      </section>

      <BotanicalDivider label="Famille & Récoltes du jardin" />

      {/* Grille 2 colonnes : Coin Mini-Jardiniers + Récoltes & Pont Cuisine */}
      <div className="grid-2">
        <section className="card-kids stack" style={{ gap: 10 }}>
          <div className="row-between">
            <div>
              <span className="badge badge-gold">🧒 COIN MINI-JARDINIERS</span>
              <h3 className="serif" style={{ margin: '6px 0 0', color: 'var(--accent-ink)' }}>
                Les Mini-Jardiniers
              </h3>
            </div>
            <div className="badge badge-gold" style={{ fontSize: '0.86rem', padding: '5px 11px' }}>
              <Star size={14} fill="#E5A938" color="#8A6118" /> {teamStars} ⭐ Bocal d’équipe
            </div>
          </div>

          <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--muted)' }}>
            Leur carré sur le plan : <strong>🍓 Fraises Mara des Bois, 🫜 Radis 18 jours &amp; 🌻 Tournesols</strong>.
            Chaque mission cochée ajoute 1 étoile partagée avec <em>L’Appli Familiale</em> !
          </p>

          <div className="stack" style={{ gap: 7 }}>
            {kidsMissions.map((m) => (
              <button
                key={m.id}
                onClick={() => onToggleKidMission(m.id)}
                className="card"
                style={{
                  padding: '10px 12px',
                  textAlign: 'left',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  opacity: m.done ? 0.7 : 1,
                  background: m.done ? 'var(--primary-soft)' : '#FFFFFF',
                }}
              >
                <div className="row" style={{ gap: 9 }}>
                  <span style={{ fontSize: '1.25rem' }}>{m.emoji || '🌱'}</span>
                  <div>
                    <div
                      style={{
                        fontWeight: 600,
                        fontSize: '0.88rem',
                        textDecoration: m.done ? 'line-through' : 'none',
                      }}
                    >
                      {m.title}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>{m.child}</div>
                  </div>
                </div>
                <CheckCircle2
                  size={20}
                  color={m.done ? '#3F6255' : '#C5A467'}
                  fill={m.done ? '#E3ECE7' : 'none'}
                />
              </button>
            ))}
          </div>

          <form onSubmit={handleAddMission} className="row" style={{ flexWrap: 'nowrap' }}>
            <input
              className="input"
              placeholder="Ajouter une petite mission ludique..."
              value={newKidMission}
              onChange={(e) => setNewKidMission(e.target.value)}
            />
            <button type="submit" className="btn btn-accent btn-sm">
              <Plus size={15} />
            </button>
          </form>
        </section>

        <section className="card stack" style={{ gap: 10 }}>
          <div className="row-between">
            <div>
              <h3 className="serif" style={{ margin: 0, color: 'var(--primary)' }}>
                🧺 Récoltes du moment
              </h3>
              <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                Pont direct vers la cuisine de <em>L’Appli Familiale</em>
              </span>
            </div>
            <span className="badge badge-ok">
              {(state.harvests || []).filter((h) => h.availableForKitchen).length} en cuisine
            </span>
          </div>

          <form onSubmit={handleQuickHarvest} className="stack" style={{ gap: 8 }}>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input
                className="input"
                placeholder="Ex. Courgettes, Tomates cerises, Basilic..."
                value={harvestLabel}
                onChange={(e) => setHarvestLabel(e.target.value)}
              />
              <input
                className="input"
                style={{ maxWidth: 120 }}
                placeholder="Qté (4 pcs)"
                value={harvestQty}
                onChange={(e) => setHarvestQty(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary btn-sm">
              <Plus size={15} /> Noter une récolte
            </button>
          </form>

          <div className="stack" style={{ gap: 7 }}>
            {(state.harvests || []).slice(0, 6).map((h) => (
              <div
                key={h.id}
                className="row-between"
                style={{
                  padding: '9px 11px',
                  borderRadius: 12,
                  background: 'var(--bg)',
                  border: '1px solid var(--border)',
                }}
              >
                <div>
                  <strong style={{ fontSize: '0.88rem' }}>{h.label}</strong>
                  <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>
                    {h.qtyText} · {h.date}
                  </div>
                </div>
                <button
                  className={`btn btn-sm ${h.availableForKitchen ? 'btn-primary' : ''}`}
                  onClick={() => onToggleHarvestKitchen(h.id)}
                  title="Marquer disponible pour les repas dans L'Appli Familiale"
                >
                  <Utensils size={13} />
                  {h.availableForKitchen ? 'Dispo cuisine ✓' : 'Envoyer cuisine'}
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
