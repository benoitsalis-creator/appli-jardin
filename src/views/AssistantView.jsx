import React, { useState } from 'react';
import {
  Camera,
  Cloud,
  Download,
  Link2,
  Palette,
  RefreshCw,
  Settings,
  Sparkles,
  Upload,
} from 'lucide-react';
import { askGardenCoach, diagnoseGardenPhoto } from '../engine/aiAssistant';
import { compressImageFile } from '../storage/photoStore';
import { driveAdapter, exportGardenJsonFile } from '../storage/StorageAdapter';

export default function AssistantView({
  state,
  allZones = [],
  onUpdateProfile,
  onUpdateSettings,
  onSyncDrive,
  onImportJsonState,
  onNotify,
}) {
  const [diagQuestion, setDiagQuestion] = useState('');
  const [diagPhoto, setDiagPhoto] = useState(null);
  const [diagAnswer, setDiagAnswer] = useState('');
  const [diagLoading, setDiagLoading] = useState(false);

  const [coachQuestion, setCoachQuestion] = useState('');
  const [coachAnswer, setCoachAnswer] = useState('');
  const [coachLoading, setCoachLoading] = useState(false);

  const [syncLoading, setSyncLoading] = useState(false);

  const handlePhotoSelect = async (file) => {
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 1024, 0.8);
      setDiagPhoto(dataUrl);
    } catch {
      onNotify('Image illisible.');
    }
  };

  const runDiagnostic = async () => {
    if (!diagPhoto) {
      onNotify('Prenez ou choisissez d’abord une photo !');
      return;
    }
    setDiagLoading(true);
    setDiagAnswer('');
    try {
      const reply = await diagnoseGardenPhoto(state.settings.geminiApiKey, diagPhoto, diagQuestion);
      setDiagAnswer(reply);
    } catch (err) {
      onNotify(err.message);
    } finally {
      setDiagLoading(false);
    }
  };

  const runCoach = async (customPrompt = null) => {
    const q = (customPrompt ?? coachQuestion).trim();
    if (!q) return;
    setCoachLoading(true);
    setCoachAnswer('');
    try {
      const reply = await askGardenCoach(state.settings.geminiApiKey, q, {
        city: state.profile.city,
        soilType: state.profile.soilType,
        zoneLabels: allZones.map((z) => z.label),
      });
      setCoachAnswer(reply);
    } catch (err) {
      onNotify(err.message);
    } finally {
      setCoachLoading(false);
    }
  };

  const handleDriveConnectAndSync = async () => {
    setSyncLoading(true);
    try {
      if (!driveAdapter.isConnected()) {
        await driveAdapter.signIn(state.settings.googleClientId);
      }
      await onSyncDrive();
    } catch (err) {
      onNotify(err.message);
    } finally {
      setSyncLoading(false);
    }
  };

  const handleImportFile = async (file) => {
    if (!file) return;
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt);
      onImportJsonState(parsed);
      onNotify('✅ Sauvegarde garden.json importée avec succès !');
    } catch {
      onNotify('Fichier JSON invalide.');
    }
  };

  const kitchenHarvests = (state.harvests || []).filter((h) => h.availableForKitchen);

  return (
    <div className="stack">
      {/* Pont natif avec L'Appli Familiale */}
      <section className="card-arch stack" style={{ gap: 10 }}>
        <div className="row-between">
          <div>
            <span className="badge badge-ok">🔗 PONT L’APPLI FAMILIALE (Maison/)</span>
            <h2 className="serif" style={{ margin: '6px 0 0', color: 'var(--primary)' }}>
              Synchronisation &amp; Lien Cuisine / Bocal ⭐
            </h2>
          </div>
          <span className="badge">
            {state.lastSyncedAt
              ? `Synchro : ${new Date(state.lastSyncedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
              : 'Hors-ligne local'}
          </span>
        </div>

        <div className="grid-3" style={{ gap: 10 }}>
          <div className="card-warm" style={{ padding: 12 }}>
            <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>🧺 Récoltes dispo cuisine</div>
            <strong style={{ fontSize: '1.15rem', color: 'var(--primary)' }}>{kitchenHarvests.length} produit(s)</strong>
            <div style={{ fontSize: '0.76rem', color: 'var(--muted)', marginTop: 3 }}>
              {kitchenHarvests.map((h) => h.label).slice(0, 3).join(', ') || 'Aucune en cours'}
            </div>
          </div>
          <div className="card-warm" style={{ padding: 12 }}>
            <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>⭐ Bocal les enfants</div>
            <strong style={{ fontSize: '1.15rem', color: 'var(--accent-ink)' }}>
              {state.kidsCorner?.teamStars || 0} étoile(s)
            </strong>
            <div style={{ fontSize: '0.76rem', color: 'var(--muted)', marginTop: 3 }}>
              Gagnées au Coin Mini-Jardiniers
            </div>
          </div>
          <div className="card-warm" style={{ padding: 12 }}>
            <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>💾 Fichier partagé Drive</div>
            <strong style={{ fontSize: '0.92rem', color: 'var(--secondary)' }}>Maison/garden.json</strong>
            <div style={{ fontSize: '0.76rem', color: 'var(--muted)', marginTop: 3 }}>
              Prêt migration Raspberry Pi
            </div>
          </div>
        </div>
      </section>

      {/* Assistant IA gratuit (Gemini Flash) */}
      <div className="grid-2">
        <section className="card stack" style={{ gap: 10 }}>
          <h3 className="serif" style={{ margin: 0, color: 'var(--primary)' }}>
            📷 Diagnostic Photo &amp; Étiquette (Gemini Flash)
          </h3>
          <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--muted)' }}>
            Photographiez une feuille tachée, un insecte, une adventice ou un sachet de graines : conseils 100 % naturels adaptés aux enfants.
          </p>
          <div className="row">
            <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
              <Camera size={14} /> Photo caméra arrière
              <input
                type="file"
                accept="image/*"
                capture="environment"
                style={{ display: 'none' }}
                onChange={(e) => handlePhotoSelect(e.target.files?.[0])}
              />
            </label>
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder="Question optionnelle (ex. quelle maladie ?)"
              value={diagQuestion}
              onChange={(e) => setDiagQuestion(e.target.value)}
            />
          </div>
          {diagPhoto && (
            <img
              src={diagPhoto}
              alt="Photo à diagnostiquer"
              style={{ width: '100%', maxHeight: 190, objectFit: 'cover', borderRadius: 12, border: '1px solid var(--brass)' }}
            />
          )}
          <button className="btn btn-primary btn-sm" onClick={runDiagnostic} disabled={diagLoading}>
            <Sparkles size={14} /> {diagLoading ? 'Analyse botanique…' : 'Analyser cette photo'}
          </button>
          {diagAnswer && (
            <div
              className="card-warm"
              style={{ whiteSpace: 'pre-wrap', fontSize: '0.84rem', maxHeight: 280, overflowY: 'auto' }}
            >
              {diagAnswer}
            </div>
          )}
        </section>

        <section className="card stack" style={{ gap: 10 }}>
          <h3 className="serif" style={{ margin: 0, color: 'var(--primary)' }}>
            ✨ Coach Permaculture &amp; Sol Argileux
          </h3>
          <div className="row" style={{ gap: 6 }}>
            <button
              className="tool-chip"
              onClick={() => {
                const p =
                  'Propose une guilde de forêt comestible pour un pommier en sol argileux au jardin, en aval d’une noue.';
                setCoachQuestion(p);
                runCoach(p);
              }}
            >
              🍎 Idée guilde argile
            </button>
            <button
              className="tool-chip"
              onClick={() => {
                const p =
                  'Comment organiser mes 3 planches potagères de 3m × 1,2m avec tomates, carottes, haricots, courgettes et basilic ?';
                setCoachQuestion(p);
                runCoach(p);
              }}
            >
              🥕 Assolement 3 planches
            </button>
          </div>
          <textarea
            className="textarea"
            rows={3}
            placeholder="Posez une question sur votre terrain au jardin, vos noues, vos fruitiers..."
            value={coachQuestion}
            onChange={(e) => setCoachQuestion(e.target.value)}
          />
          <button className="btn btn-primary btn-sm" onClick={() => runCoach()} disabled={coachLoading}>
            <Sparkles size={14} /> {coachLoading ? 'Réflexion…' : 'Demander au coach'}
          </button>
          {coachAnswer && (
            <div
              className="card-warm"
              style={{ whiteSpace: 'pre-wrap', fontSize: '0.84rem', maxHeight: 280, overflowY: 'auto' }}
            >
              {coachAnswer}
            </div>
          )}
        </section>
      </div>

      {/* Réglages : Thèmes naturalistes, Profil mon jardin, Drive & Sauvegarde */}
      <section className="card stack" style={{ gap: 14 }}>
        <h3 className="serif" style={{ margin: 0, color: 'var(--primary)' }}>
          <Settings size={17} style={{ verticalAlign: -3, marginRight: 6 }} />
          Réglages — Univers naturaliste, Terrain &amp; Stockage Drive
        </h3>

        {/* Thèmes & Frise */}
        <div className="card-warm stack" style={{ gap: 10 }}>
          <div className="row-between">
            <strong style={{ fontSize: '0.88rem' }}>
              <Palette size={15} style={{ verticalAlign: -2, marginRight: 5 }} />
              Ambiance &amp; Frise botanique
            </strong>
            <div className="row">
              {[
                { id: 'canopee', label: '🌿 Canopée & Moutarde' },
                { id: 'paon', label: '🦚 Bleu Paon & Terracotta' },
                { id: 'miramar', label: '🌊 Miramar & Vert d’eau' },
              ].map((t) => (
                <button
                  key={t.id}
                  className={`tool-chip ${state.settings.theme === t.id ? 'active' : ''}`}
                  onClick={() => onUpdateSettings({ theme: t.id })}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="row">
            <span style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>Frise supérieure :</span>
            {[
              { id: 'utopies', label: '✨ Ocre gravé (Jardin des Utopies)' },
              { id: 'foliage', label: '🌿 Rameau Canopée' },
              { id: 'scales', label: '〰️ Écailles Laiton (Appli Familiale)' },
            ].map((m) => (
              <button
                key={m.id}
                className={`tool-chip ${state.settings.motif === m.id ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ motif: m.id })}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Profil Terrain */}
        <div className="grid-2" style={{ gap: 10 }}>
          <div>
            <label className="field-label">Commune / Code postal</label>
            <input
              className="input"
              placeholder="Ex. Ma Commune (35000)"
              value={state.profile.city}
              onChange={(e) => onUpdateProfile({ city: e.target.value })}
            />
          </div>
          <div>
            <label className="field-label">Code INSEE commune (pour le Cadastre IGN)</label>
            <input
              className="input"
              placeholder="5 chiffres (ex. 35238)"
              value={state.profile.inseeCode || ''}
              onChange={(e) => onUpdateProfile({ inseeCode: e.target.value.trim() })}
            />
          </div>
          <div>
            <label className="field-label">Nature du sol</label>
            <select
              className="select"
              value={state.profile.soilType}
              onChange={(e) => onUpdateProfile({ soilType: e.target.value })}
            >
              <option value="argileux">Argileux</option>
              <option value="argilo_limoneux">Argilo-limoneux</option>
              <option value="limoneux">Limoneux</option>
              <option value="sableux">Sableux</option>
              <option value="calcaire">Calcaire</option>
            </select>
          </div>
          <div>
            <label className="field-label">Dernières gelées moy. (MM-JJ)</label>
            <input
              className="input"
              value={state.profile.lastFrostApprox}
              onChange={(e) => onUpdateProfile({ lastFrostApprox: e.target.value })}
            />
          </div>
        </div>

        <label className="row" style={{ fontSize: '0.86rem', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={Boolean(state.profile.lunarCalendar)}
            onChange={(e) => onUpdateProfile({ lunarCalendar: e.target.checked })}
          />
          🌙 Afficher le calendrier lunaire (optionnel, masqué par défaut)
        </label>

        {/* Google Drive Maison/ & Clé Gemini */}
        <div className="grid-2" style={{ gap: 10 }}>
          <div>
            <label className="field-label">ID Dossier Google Drive partagé (Maison/)</label>
            <input
              className="input"
              value={state.settings.driveFolderId}
              onChange={(e) => onUpdateSettings({ driveFolderId: e.target.value })}
            />
          </div>
          <div>
            <label className="field-label">Client ID OAuth Google (le même que L’Appli Familiale)</label>
            <input
              className="input"
              placeholder="123456-xxx.apps.googleusercontent.com"
              value={state.settings.googleClientId}
              onChange={(e) => onUpdateSettings({ googleClientId: e.target.value })}
            />
          </div>
        </div>

        <div>
          <label className="field-label">Clé API Gemini Flash (gratuite Google AI Studio, optionnelle)</label>
          <input
            type="password"
            className="input"
            placeholder="AIza..."
            value={state.settings.geminiApiKey}
            onChange={(e) => onUpdateSettings({ geminiApiKey: e.target.value })}
          />
        </div>

        <div className="row" style={{ gap: 8 }}>
          <button
            className="btn btn-primary"
            onClick={handleDriveConnectAndSync}
            disabled={syncLoading}
          >
            {syncLoading ? <RefreshCw size={15} /> : <Cloud size={15} />}
            {driveAdapter.isConnected() ? 'Synchroniser Maison/garden.json' : 'Connexion Google Drive (Maison/)'}
          </button>

          <button className="btn" onClick={() => exportGardenJsonFile(state)}>
            <Download size={15} /> Exporter JSON hors-ligne
          </button>

          <label className="btn" style={{ cursor: 'pointer' }}>
            <Upload size={15} /> Importer JSON
            <input
              type="file"
              accept="application/json"
              style={{ display: 'none' }}
              onChange={(e) => handleImportFile(e.target.files?.[0])}
            />
          </label>
        </div>

        <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
          <Link2 size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
          Toutes vos données restent stockées localement sur votre Pixel/PC en priorité (100 % hors-ligne). L’adaptateur `StorageAdapter.js` permettra de basculer facilement vers un Raspberry Pi maison plus tard.
        </div>
      </section>
    </div>
  );
}
