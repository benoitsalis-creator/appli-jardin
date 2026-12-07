import React, { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Euro, Plus, ShoppingBag, Store, Trash2 } from 'lucide-react';
import foretUtopiesImg from '../assets/foret_utopies.webp';
import { downloadTasksIcs } from '../engine/icsExporter';

const SHOP_CATEGORIES = [
  'Graines & Plants',
  'Arbres & Haies',
  'Terreau & Paillage',
  'Arrosage & Eau',
  'Outillage & Matériaux',
];

const MONTHS_FR = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre',
];

export default function ProjectsView({
  state,
  onTogglePhaseStep,
  onAddPhaseStep,
  onUpdatePhaseBudget,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onAddShopping,
  onToggleShopping,
  onDeleteShopping,
  onNotify,
}) {
  const [subTab, setSubTab] = useState('roadmap'); // roadmap | shopping | tasks
  const [storeMode, setStoreMode] = useState(false);

  // Nouvel article jardinerie
  const [shName, setShName] = useState('');
  const [shCat, setShCat] = useState('Graines & Plants');
  const [shStore, setShStore] = useState('Pépinière locale');
  const [shQty, setShQty] = useState('1');
  const [shPrice, setShPrice] = useState('');
  const [shPhaseId, setShPhaseId] = useState('ph-1');

  // Nouvelle tâche
  const [tTitle, setTTitle] = useState('');
  const [tMonth, setTMonth] = useState(() => new Date().getMonth() + 1);

  // Nouvelle étape dans une phase
  const [stepDraftByPhase, setStepDraftByPhase] = useState({});

  const budgetTotals = useMemo(() => {
    const phases = state.projectPhases || [];
    const planned = phases.reduce((a, p) => a + (Number(p.budgetPlanned) || 0), 0);
    const spentPhases = phases.reduce((a, p) => a + (Number(p.budgetSpent) || 0), 0);
    const shopEst = (state.shopping || []).reduce((a, s) => a + (Number(s.priceEst) || 0), 0);
    const shopBought = (state.shopping || [])
      .filter((s) => s.bought)
      .reduce((a, s) => a + (Number(s.priceEst) || 0), 0);
    const totalSpent = spentPhases + shopBought;
    return {
      planned,
      totalSpent,
      shopEst,
      shopBought,
      pct: planned > 0 ? Math.min(100, Math.round((totalSpent / planned) * 100)) : 0,
    };
  }, [state.projectPhases, state.shopping]);

  const handleAddShop = (e) => {
    e.preventDefault();
    if (!shName.trim()) return;
    onAddShopping({
      id: `sh-${Date.now()}`,
      name: shName.trim(),
      category: shCat,
      store: shStore.trim() || 'Jardinerie',
      qty: shQty.trim() || '1',
      priceEst: Math.max(0, Number(shPrice) || 0),
      bought: false,
      phaseId: shPhaseId,
      updatedAt: Date.now(),
    });
    setShName('');
    setShPrice('');
    onNotify('🛒 Article ajouté à la liste Jardinerie !');
  };

  const handleAddTaskSubmit = (e) => {
    e.preventDefault();
    if (!tTitle.trim()) return;
    onAddTask({
      id: `t-${Date.now()}`,
      title: tTitle.trim(),
      dueMonth: Number(tMonth) || 1,
      zoneId: '',
      done: false,
      updatedAt: Date.now(),
    });
    setTTitle('');
    onNotify('🗓️ Tâche ajoutée au calendrier d’entretien !');
  };

  const visibleShopping = storeMode
    ? (state.shopping || []).filter((s) => !s.bought)
    : state.shopping || [];

  return (
    <div className="stack">
      {/* Bannière illustrée Forêt Comestible & Arche en saule */}
      <section className="hero-banner" style={{ minHeight: 158 }}>
        <img src={foretUtopiesImg} alt="Forêt comestible et arche en saule" className="hero-banner-img" />
        <div className="hero-banner-scrim" />
        <div className="hero-banner-content">
          <div className="hero-season-tag">🛠️ CRÉATION DU JARDIN NEUF · BUDGET €</div>
          <h2 className="serif" style={{ margin: '0 0 6px', fontSize: '1.5rem', color: 'var(--leaf-deep)' }}>
            Projets par phases, Budget &amp; Jardinerie
          </h2>
          <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--muted)' }}>
            Suivi chronologique pensé pour votre terrain argileux au jardin, du terrassement des noues jusqu’aux récoltes.
          </p>
        </div>
      </section>

      {/* Résumé Budget € global (inclus dès v0.1 !) */}
      <section className="card-arch stack" style={{ gap: 10 }}>
        <div className="row-between">
          <div>
            <h3 className="serif" style={{ margin: 0, color: 'var(--primary)' }}>
              <Euro size={17} style={{ verticalAlign: -3, marginRight: 5 }} />
              Suivi Budget Aménagement &amp; Achats
            </h3>
            <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
              Inclut vos phases d’aménagement + les articles cochés en jardinerie ({budgetTotals.shopBought} €)
            </span>
          </div>
          <div style={{ textAlign: 'right' }}>
            <strong style={{ fontSize: '1.15rem', color: 'var(--primary)' }}>
              {budgetTotals.totalSpent} €
            </strong>{' '}
            <span style={{ color: 'var(--muted)', fontSize: '0.88rem' }}>/ {budgetTotals.planned} € prévus</span>
          </div>
        </div>
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${budgetTotals.pct}%` }} />
        </div>
        <div className="row-between" style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
          <span>Engagé : {budgetTotals.pct} %</span>
          <span>Liste Jardinerie estimée : {budgetTotals.shopEst} €</span>
        </div>
      </section>

      {/* Sous-onglets */}
      <div className="tool-strip">
        <button className={`tool-chip ${subTab === 'roadmap' ? 'active' : ''}`} onClick={() => setSubTab('roadmap')}>
          🏗️ Feuille de route &amp; Budget ({(state.projectPhases || []).length} phases)
        </button>
        <button className={`tool-chip ${subTab === 'shopping' ? 'active' : ''}`} onClick={() => setSubTab('shopping')}>
          🛒 Achats &amp; Mode Jardinerie ({(state.shopping || []).filter((s) => !s.bought).length})
        </button>
        <button className={`tool-chip ${subTab === 'tasks' ? 'active' : ''}`} onClick={() => setSubTab('tasks')}>
          🗓️ Entretien &amp; Agenda .ics ({(state.tasks || []).filter((t) => !t.done).length})
        </button>
      </div>

      {/* SOUS-ONGLET 1 : FEUILLE DE ROUTE PAR PHASES + BUDGET € */}
      {subTab === 'roadmap' && (
        <div className="stack">
          {(state.projectPhases || []).map((ph) => {
            const doneCount = (ph.steps || []).filter((s) => s.done).length;
            const totalSteps = (ph.steps || []).length;
            const phaseShopSpent = (state.shopping || [])
              .filter((s) => s.phaseId === ph.id && s.bought)
              .reduce((a, s) => a + (Number(s.priceEst) || 0), 0);
            const spentTotal = (Number(ph.budgetSpent) || 0) + phaseShopSpent;
            const pct = ph.budgetPlanned > 0 ? Math.min(100, Math.round((spentTotal / ph.budgetPlanned) * 100)) : 0;

            return (
              <section key={ph.id} className="card stack" style={{ gap: 10 }}>
                <div className="row-between">
                  <div>
                    <span className="badge badge-gold">{ph.seasonHint}</span>
                    <h3 className="serif" style={{ margin: '6px 0 0', color: 'var(--primary)' }}>
                      {ph.title}
                    </h3>
                  </div>
                  <span className="badge badge-ok">
                    {doneCount}/{totalSteps} étapes
                  </span>
                </div>

                {/* Budget éditable de la phase */}
                <div className="card-warm stack" style={{ gap: 6, padding: 10 }}>
                  <div className="row-between" style={{ fontSize: '0.82rem' }}>
                    <label className="row" style={{ gap: 5 }}>
                      Prévu (€) :
                      <input
                        type="number"
                        className="input"
                        style={{ width: 84, padding: '4px 8px' }}
                        value={ph.budgetPlanned}
                        onChange={(e) =>
                          onUpdatePhaseBudget(ph.id, { budgetPlanned: Math.max(0, Number(e.target.value) || 0) })
                        }
                      />
                    </label>
                    <label className="row" style={{ gap: 5 }}>
                      Dépensé hors liste (€) :
                      <input
                        type="number"
                        className="input"
                        style={{ width: 84, padding: '4px 8px' }}
                        value={ph.budgetSpent}
                        onChange={(e) =>
                          onUpdatePhaseBudget(ph.id, { budgetSpent: Math.max(0, Number(e.target.value) || 0) })
                        }
                      />
                    </label>
                    <strong>Total : {spentTotal} €</strong>
                  </div>
                  <div className="progress-track" style={{ height: 7 }}>
                    <div className="progress-fill" style={{ width: `${pct}%` }} />
                  </div>
                </div>

                {/* Checklist éditable */}
                <div className="stack" style={{ gap: 6 }}>
                  {(ph.steps || []).map((st) => (
                    <button
                      key={st.id}
                      onClick={() => onTogglePhaseStep(ph.id, st.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '8px 10px',
                        borderRadius: 12,
                        textAlign: 'left',
                        background: st.done ? 'var(--primary-soft)' : 'var(--bg)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <CheckCircle2
                        size={18}
                        color={st.done ? '#3F6255' : '#C5A467'}
                        fill={st.done ? '#E3ECE7' : 'none'}
                        style={{ flexShrink: 0 }}
                      />
                      <span
                        style={{
                          fontSize: '0.88rem',
                          textDecoration: st.done ? 'line-through' : 'none',
                          color: st.done ? 'var(--muted)' : 'var(--ink)',
                        }}
                      >
                        {st.text}
                      </span>
                    </button>
                  ))}
                </div>

                <form
                  className="row"
                  style={{ flexWrap: 'nowrap' }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const txt = (stepDraftByPhase[ph.id] || '').trim();
                    if (!txt) return;
                    onAddPhaseStep(ph.id, txt);
                    setStepDraftByPhase((prev) => ({ ...prev, [ph.id]: '' }));
                  }}
                >
                  <input
                    className="input"
                    placeholder="Ajouter une étape dans cette phase..."
                    value={stepDraftByPhase[ph.id] || ''}
                    onChange={(e) => setStepDraftByPhase((prev) => ({ ...prev, [ph.id]: e.target.value }))}
                  />
                  <button type="submit" className="btn btn-sm">
                    <Plus size={15} />
                  </button>
                </form>
              </section>
            );
          })}
        </div>
      )}

      {/* SOUS-ONGLET 2 : LISTE D'ACHATS + MODE JARDINERIE GRAND FORMAT */}
      {subTab === 'shopping' && (
        <div className="stack">
          <div className="row-between">
            <button
              className={`btn ${storeMode ? 'btn-accent' : 'btn-primary'}`}
              onClick={() => setStoreMode((v) => !v)}
            >
              <Store size={16} />
              {storeMode ? 'Quitter le Mode Jardinerie' : 'Activer le Mode Jardinerie / Magasin'}
            </button>
            <span className="badge badge-gold">
              Total restant :{' '}
              {(state.shopping || [])
                .filter((s) => !s.bought)
                .reduce((a, s) => a + (Number(s.priceEst) || 0), 0)}{' '}
              €
            </span>
          </div>

          {!storeMode && (
            <form onSubmit={handleAddShop} className="card-warm stack" style={{ gap: 8 }}>
              <div className="grid-2" style={{ gap: 8 }}>
                <input
                  className="input"
                  placeholder="Article (ex. Paillage BRF, Pommier Reinette...)"
                  value={shName}
                  onChange={(e) => setShName(e.target.value)}
                  required
                />
                <select className="select" value={shCat} onChange={(e) => setShCat(e.target.value)}>
                  {SHOP_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid-3" style={{ gap: 8 }}>
                <input
                  className="input"
                  placeholder="Magasin / Pépinière"
                  value={shStore}
                  onChange={(e) => setShStore(e.target.value)}
                />
                <input
                  className="input"
                  placeholder="Quantité (ex. 3 sacs)"
                  value={shQty}
                  onChange={(e) => setShQty(e.target.value)}
                />
                <input
                  type="number"
                  min="0"
                  className="input"
                  placeholder="Budget estimé (€)"
                  value={shPrice}
                  onChange={(e) => setShPrice(e.target.value)}
                />
              </div>
              <div className="row-between">
                <select
                  className="select"
                  style={{ width: 'auto', flex: 1 }}
                  value={shPhaseId}
                  onChange={(e) => setShPhaseId(e.target.value)}
                >
                  {(state.projectPhases || []).map((ph) => (
                    <option key={ph.id} value={ph.id}>
                      Phase : {ph.title}
                    </option>
                  ))}
                </select>
                <button type="submit" className="btn btn-primary btn-sm">
                  <ShoppingBag size={14} /> Ajouter
                </button>
              </div>
            </form>
          )}

          <div className="stack" style={{ gap: storeMode ? 12 : 8 }}>
            {visibleShopping.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', color: 'var(--muted)', padding: 24 }}>
                Tout est déjà coché dans votre panier jardinerie ! 🌿
              </div>
            ) : (
              visibleShopping.map((item) => (
                <div
                  key={item.id}
                  className="card row-between"
                  style={{
                    padding: storeMode ? '16px 16px' : '11px 13px',
                    opacity: item.bought ? 0.62 : 1,
                    borderColor: storeMode ? 'var(--brass)' : 'var(--border)',
                  }}
                >
                  <button
                    onClick={() => onToggleShopping(item.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      textAlign: 'left',
                      flex: 1,
                    }}
                  >
                    <CheckCircle2
                      size={storeMode ? 28 : 20}
                      color={item.bought ? '#3F6255' : '#C5A467'}
                      fill={item.bought ? '#E3ECE7' : 'none'}
                      style={{ flexShrink: 0 }}
                    />
                    <div>
                      <div
                        style={{
                          fontWeight: 600,
                          fontSize: storeMode ? '1.08rem' : '0.92rem',
                          textDecoration: item.bought ? 'line-through' : 'none',
                        }}
                      >
                        {item.name}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                        {item.qty} · {item.store} · {item.category}
                      </div>
                    </div>
                  </button>
                  <div className="row">
                    {item.priceEst > 0 && <span className="badge badge-gold">{item.priceEst} €</span>}
                    {!storeMode && (
                      <button className="icon-btn" onClick={() => onDeleteShopping(item.id)}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SOUS-ONGLET 3 : TÂCHES D'ENTRETIEN + EXPORT .ICS */}
      {subTab === 'tasks' && (
        <div className="stack">
          <div className="row-between">
            <h3 className="serif" style={{ margin: 0, color: 'var(--primary)' }}>
              🗓️ Calendrier d’entretien
            </h3>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => {
                downloadTasksIcs(state.tasks);
                onNotify('📅 Fichier .ics exporté pour Google Agenda !');
              }}
            >
              <Calendar size={14} /> Exporter en .ics
            </button>
          </div>

          <form onSubmit={handleAddTaskSubmit} className="card-warm row" style={{ gap: 8 }}>
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder="Ex. Tailler les framboisiers, pailler les tomates, brasser compost..."
              value={tTitle}
              onChange={(e) => setTTitle(e.target.value)}
            />
            <select
              className="select"
              style={{ width: 'auto' }}
              value={tMonth}
              onChange={(e) => setTMonth(Number(e.target.value))}
            >
              {MONTHS_FR.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
            <button type="submit" className="btn btn-primary btn-sm">
              <Plus size={15} /> Ajouter
            </button>
          </form>

          <div className="stack" style={{ gap: 8 }}>
            {(state.tasks || []).map((t) => (
              <div key={t.id} className="card row-between" style={{ padding: '10px 12px' }}>
                <button
                  onClick={() => onToggleTask(t.id)}
                  style={{ display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left', flex: 1 }}
                >
                  <CheckCircle2
                    size={19}
                    color={t.done ? '#3F6255' : '#C5A467'}
                    fill={t.done ? '#E3ECE7' : 'none'}
                  />
                  <div>
                    <div
                      style={{
                        fontWeight: 500,
                        textDecoration: t.done ? 'line-through' : 'none',
                        color: t.done ? 'var(--muted)' : 'var(--ink)',
                      }}
                    >
                      {t.title}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                      Mois cible : {MONTHS_FR[(t.dueMonth || 1) - 1]}
                    </div>
                  </div>
                </button>
                <button className="icon-btn" onClick={() => onDeleteTask(t.id)}>
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
