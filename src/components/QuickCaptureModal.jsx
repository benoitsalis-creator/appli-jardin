import React, { useState } from 'react';
import { Camera, Mic, MicOff, Sparkles, X } from 'lucide-react';
import { compressImageFile, putPhotoLocal } from '../storage/photoStore';

export default function QuickCaptureModal({
  onClose,
  onAddHarvest,
  onAddTask,
  onAddShopping,
  onAddJournalPhoto,
  onNotify,
}) {
  const [text, setText] = useState('');
  const [target, setTarget] = useState('task'); // task | harvest | shopping | journal
  const [listening, setListening] = useState(false);
  const [photoPreview, setPhotoPreview] = useState(null);

  const startVoice = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      onNotify('Dictée vocale non supportée sur ce navigateur — saisissez directement au clavier.');
      return;
    }
    const rec = new SR();
    rec.lang = 'fr-FR';
    rec.interimResults = false;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.onresult = (e) => {
      const spoken = e.results?.[0]?.[0]?.transcript || '';
      setText((prev) => (prev ? `${prev} ${spoken}` : spoken));
      const low = spoken.toLowerCase();
      if (/récolt|cueill|tomate|courgette|radis|fraise/.test(low)) setTarget('harvest');
      else if (/achet|paillage|terreau|graine|pépinière/.test(low)) setTarget('shopping');
    };
    rec.start();
  };

  const handlePhoto = async (file) => {
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 1200, 0.8);
      setPhotoPreview(dataUrl);
      setTarget('journal');
    } catch {
      onNotify('Impossible de compresser la photo.');
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean && !photoPreview) return;

    if (target === 'journal' || photoPreview) {
      const id = `jp-${Date.now()}`;
      if (photoPreview) await putPhotoLocal(id, photoPreview);
      onAddJournalPhoto({
        id,
        dataUrl: photoPreview,
        date: new Date().toISOString().slice(0, 10),
        caption: clean || 'Photo du jardin au jardin',
        updatedAt: Date.now(),
      });
      onNotify('📸 Photo enregistrée dans le Journal du jardin !');
    } else if (target === 'harvest') {
      onAddHarvest({
        id: `h-${Date.now()}`,
        plantId: '',
        label: clean,
        qtyText: 'Récolte du jour',
        date: new Date().toISOString().slice(0, 10),
        availableForKitchen: true,
        sentToFamilyApp: false,
        updatedAt: Date.now(),
      });
      onNotify('🧺 Récolte notée (prête pour la cuisine) !');
    } else if (target === 'shopping') {
      onAddShopping({
        id: `sh-${Date.now()}`,
        name: clean,
        category: 'Graines & Plants',
        store: 'Jardinerie / Pépinière',
        qty: '1',
        priceEst: 0,
        bought: false,
        updatedAt: Date.now(),
      });
      onNotify('🛒 Ajouté à la liste Jardinerie !');
    } else {
      onAddTask({
        id: `t-${Date.now()}`,
        title: clean,
        dueMonth: new Date().getMonth() + 1,
        zoneId: '',
        done: false,
        updatedAt: Date.now(),
      });
      onNotify('🌿 Note / tâche ajoutée au jardin !');
    }
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet stack" onClick={(e) => e.stopPropagation()}>
        <div className="row-between">
          <h2 className="serif" style={{ margin: 0, color: 'var(--primary)' }}>
            🎙️ Capture Express au Jardin
          </h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--muted)' }}>
          Mains dans la terre ? Dictez une récolte, un achat jardinerie, une observation ou prenez une photo directe.
        </p>

        <div className="row">
          <button
            type="button"
            className={`btn ${listening ? 'btn-accent' : 'btn-primary'}`}
            onClick={startVoice}
          >
            {listening ? <MicOff size={16} /> : <Mic size={16} />}
            {listening ? 'Écoute en cours…' : 'Dicter (FR)'}
          </button>
          <label className="btn" style={{ cursor: 'pointer' }}>
            <Camera size={16} /> Photo caméra arrière
            <input
              type="file"
              accept="image/*"
              capture="environment"
              style={{ display: 'none' }}
              onChange={(e) => handlePhoto(e.target.files?.[0])}
            />
          </label>
        </div>

        {photoPreview && (
          <img
            src={photoPreview}
            alt="Aperçu capture"
            style={{ width: '100%', maxHeight: 220, objectFit: 'cover', borderRadius: 14, border: '1px solid var(--brass)' }}
          />
        )}

        <form onSubmit={handleSave} className="stack">
          <textarea
            className="textarea"
            rows={3}
            placeholder="Ex. « Acheter du paillage chanvre », « Récolté 1 bol de fraises avec les enfants », « Zone très humide au sud après pluie »..."
            value={text}
            onChange={(e) => setText(e.target.value)}
          />

          <div className="row">
            {[
              { id: 'task', label: '🌿 Tâche / Note' },
              { id: 'harvest', label: '🧺 Récolte' },
              { id: 'shopping', label: '🛒 Achat Jardinerie' },
              { id: 'journal', label: '📸 Journal photo' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`tool-chip ${target === opt.id ? 'active' : ''}`}
                onClick={() => setTarget(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button type="submit" className="btn btn-primary">
            <Sparkles size={16} /> Enregistrer
          </button>
        </form>
      </div>
    </div>
  );
}
