import React, { useState } from 'react';
import { Save, X } from 'lucide-react';
import { FOREST_STRATA, PLANT_CATEGORIES, ROTATION_FAMILIES } from '../data/plantCatalog';
import { BotanicalPlantSketch } from './BotanicalArtwork';

const MONTHS_SHORT = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc'];

function toggleMonth(list = [], monthNum) {
  return list.includes(monthNum)
    ? list.filter((m) => m !== monthNum)
    : [...list, monthNum].sort((a, b) => a - b);
}

export default function PlantEditorModal({ initialPlant = null, onClose, onSave }) {
  const isEdit = Boolean(initialPlant);
  const [draft, setDraft] = useState(() =>
    initialPlant
      ? { ...initialPlant }
      : {
          id: `custom-${Date.now()}`,
          name: '',
          latin: '',
          category: 'potager',
          stratum: 'herbacee',
          rotationFamily: 'vivaces',
          emoji: '🌿',
          sowIndoor: [],
          sowOutdoor: [4],
          plantMonths: [5],
          harvestMonths: [7, 8, 9],
          spacingCm: 40,
          canopyAdultM: 0.6,
          sun: 'full',
          water: 'medium',
          clayAffinity: 'adore',
          goodNeighbors: [],
          badNeighbors: [],
          kidFriendly: false,
          notes: '',
        }
  );

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!draft.name.trim()) return;
    onSave({
      ...draft,
      name: draft.name.trim(),
      latin: draft.latin.trim() || 'Espèce familiale',
      notes: draft.notes.trim(),
      canopyAdultM: Math.max(0.15, Number(draft.canopyAdultM) || 0.5),
      spacingCm: Math.max(5, Number(draft.spacingCm) || 30),
      updatedAt: Date.now(),
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet stack" onClick={(e) => e.stopPropagation()}>
        <div className="row-between">
          <div className="row" style={{ gap: 12 }}>
            <BotanicalPlantSketch plant={draft} />
            <div>
              <span className="badge badge-gold">
                {isEdit ? '✏️ Modifier une fiche herbier' : '🌿 Nouveau végétal dans votre bibliothèque'}
              </span>
              <h2 className="serif" style={{ margin: '4px 0 0', color: 'var(--primary)' }}>
                {draft.name || 'Nouvelle plante'}
              </h2>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack" style={{ gap: 12 }}>
          <div className="grid-3" style={{ gap: 8 }}>
            <div style={{ gridColumn: 'span 2' }}>
              <label className="field-label">Nom du végétal *</label>
              <input
                className="input"
                placeholder="Ex. Figuier Pastilière, Sureau pourpre, Courge Musquée..."
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="field-label">Symbole</label>
              <input
                className="input"
                value={draft.emoji}
                onChange={(e) => setDraft({ ...draft, emoji: e.target.value })}
              />
            </div>
          </div>

          <div className="grid-2" style={{ gap: 8 }}>
            <div>
              <label className="field-label">Nom botanique (latin, optionnel)</label>
              <input
                className="input"
                placeholder="Ex. Ficus carica"
                value={draft.latin}
                onChange={(e) => setDraft({ ...draft, latin: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Catégorie</label>
              <select
                className="select"
                value={draft.category}
                onChange={(e) => setDraft({ ...draft, category: e.target.value })}
              >
                {PLANT_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.emoji} {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid-3" style={{ gap: 8 }}>
            <div>
              <label className="field-label">Strate forêt comestible</label>
              <select
                className="select"
                value={draft.stratum}
                onChange={(e) => setDraft({ ...draft, stratum: e.target.value })}
              >
                {FOREST_STRATA.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">Affinité sol argileux</label>
              <select
                className="select"
                value={draft.clayAffinity}
                onChange={(e) => setDraft({ ...draft, clayAffinity: e.target.value })}
              >
                <option value="adore">✓ Adore l’argile</option>
                <option value="compatible">S’adapte bien</option>
                <option value="drainer">⛰️ Planter sur butte / drainé</option>
              </select>
            </div>
            <div>
              <label className="field-label">Famille rotation</label>
              <select
                className="select"
                value={draft.rotationFamily}
                onChange={(e) => setDraft({ ...draft, rotationFamily: e.target.value })}
              >
                {Object.entries(ROTATION_FAMILIES).map(([id, f]) => (
                  <option key={id} value={id}>
                    {f.short}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid-3" style={{ gap: 8 }}>
            <div>
              <label className="field-label">Exposition</label>
              <select
                className="select"
                value={draft.sun}
                onChange={(e) => setDraft({ ...draft, sun: e.target.value })}
              >
                <option value="full">☀️ Plein soleil</option>
                <option value="partial">⛅ Mi-ombre</option>
                <option value="shade">☁️ Ombre / Sous-bois</option>
              </select>
            </div>
            <div>
              <label className="field-label">Besoin en eau</label>
              <select
                className="select"
                value={draft.water}
                onChange={(e) => setDraft({ ...draft, water: e.target.value })}
              >
                <option value="low">💧 Sobre</option>
                <option value="medium">💧💧 Moyen</option>
                <option value="high">💧💧💧 Frais / Berge</option>
              </select>
            </div>
            <div>
              <label className="field-label">Envergure adulte (m)</label>
              <input
                type="number"
                step="0.2"
                min="0.15"
                className="input"
                value={draft.canopyAdultM}
                onChange={(e) => setDraft({ ...draft, canopyAdultM: e.target.value })}
              />
            </div>
          </div>

          {/* Calendrier cliquable 12 mois */}
          <div className="card-warm stack" style={{ gap: 8, padding: 12 }}>
            <div className="serif" style={{ fontSize: '0.92rem', color: 'var(--primary)' }}>
              🗓️ Calendrier (cliquez les mois concernés)
            </div>
            {[
              { key: 'sowIndoor', label: 'Semis sous abri', color: '#73979A' },
              { key: 'sowOutdoor', label: 'Semis pleine terre', color: '#5D8B68' },
              { key: 'plantMonths', label: 'Plantation / Repiquage', color: '#3F6255' },
              { key: 'harvestMonths', label: 'Récolte / Floraison', color: '#E5A938' },
            ].map((row) => (
              <div key={row.key}>
                <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--muted)', marginBottom: 4 }}>
                  {row.label}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: 3 }}>
                  {MONTHS_SHORT.map((mLabel, idx) => {
                    const mNum = idx + 1;
                    const active = (draft[row.key] || []).includes(mNum);
                    return (
                      <button
                        key={mNum}
                        type="button"
                        onClick={() => setDraft({ ...draft, [row.key]: toggleMonth(draft[row.key], mNum) })}
                        style={{
                          padding: '4px 0',
                          borderRadius: 6,
                          fontSize: '0.7rem',
                          fontWeight: 600,
                          border: '1px solid var(--border)',
                          background: active ? row.color : 'var(--surface)',
                          color: active ? (row.key === 'harvestMonths' ? '#2C2416' : '#FAF7F2') : 'var(--muted)',
                        }}
                      >
                        {mLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <label className="row" style={{ fontSize: '0.86rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={Boolean(draft.kidFriendly)}
              onChange={(e) => setDraft({ ...draft, kidFriendly: e.target.checked })}
            />
            🧒 Super plante pour le coin Mini-Jardiniers (les enfants)
          </label>

          <div>
            <label className="field-label">Conseils de culture &amp; observations au jardin</label>
            <textarea
              className="textarea"
              rows={3}
              placeholder="Variété préférée, porte-greffe, taille, paillage sur argile, cuisine..."
              value={draft.notes}
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
            />
          </div>

          <button type="submit" className="btn btn-primary">
            <Save size={16} /> {isEdit ? 'Enregistrer les modifications' : 'Ajouter à ma bibliothèque'}
          </button>
        </form>
      </div>
    </div>
  );
}
