/**
 * Assistant IA optionnel (Gemini Flash gratuit, même clé Google AI Studio que L'Appli Familiale).
 * Auto-détection dynamique du modèle Flash actif via /v1beta/models pour ne plus jamais subir d'erreur 404.
 */

const GEMINI_FLASH_CANDIDATES = [
  'gemini-flash-latest',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
];

const cachedWorkingModelByKey = new Map();

function isModelRetryableError(status, errText = '') {
  const lower = String(errText || '').toLowerCase();
  if (status === 404 || status === 429 || status === 503) return true;
  if (
    lower.includes('no longer available') ||
    lower.includes('not found') ||
    lower.includes('deprecated') ||
    lower.includes('not supported') ||
    (lower.includes('model') && (status === 400 || status === 403))
  ) {
    return true;
  }
  return false;
}

async function discoverFlashModelsForKey(trimmedKey) {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(trimmedKey)}`
    );
    if (!res.ok) return [];
    const data = await res.json();
    return (data.models || [])
      .filter((m) => {
        const name = String(m.name || '').toLowerCase();
        const methods = m.supportedGenerationMethods || [];
        return (
          methods.includes('generateContent') &&
          name.includes('gemini') &&
          !name.includes('embedding') &&
          !name.includes('tts') &&
          !name.includes('imagen') &&
          !name.includes('veo')
        );
      })
      .map((m) => String(m.name || '').replace(/^models\//, ''))
      .sort((a, b) => {
        const score = (id) =>
          (id.includes('flash') ? 20 : 0) +
          (id.includes('latest') ? 10 : 0) -
          (id.includes('exp') || id.includes('preview') ? 3 : 0);
        return score(b) - score(a);
      });
  } catch {
    return [];
  }
}

async function callGeminiText(apiKey, parts) {
  const trimmedKey = String(apiKey || '').trim();
  if (!trimmedKey) {
    throw new Error('Ajoutez votre clé gratuite Google AI Studio (Gemini) dans les Réglages ci-dessous.');
  }

  const cached = cachedWorkingModelByKey.get(trimmedKey);
  const initialModels = [...new Set([cached, ...GEMINI_FLASH_CANDIDATES].filter(Boolean))];
  const tried = new Set();
  let lastError = null;

  const tryList = async (models) => {
    for (const model of models) {
      if (tried.has(model)) continue;
      tried.add(model);
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(trimmedKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts }] }),
      });

      if (res.ok) {
        cachedWorkingModelByKey.set(trimmedKey, model);
        const data = await res.json();
        return data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || 'Aucune réponse reçue.';
      }

      const errText = await res.text();
      if (!isModelRetryableError(res.status, errText)) {
        if (res.status === 400 || res.status === 403) {
          throw new Error('Clé Gemini invalide ou non autorisée. Vérifiez-la dans les Réglages.');
        }
        throw new Error(`Erreur Gemini (${res.status}) : ${errText.slice(0, 140)}`);
      }
      lastError = `Modèle ${model} indisponible (${res.status})`;
    }
    return null;
  };

  const firstAttempt = await tryList(initialModels);
  if (firstAttempt !== null) return firstAttempt;

  // Si aucun candidat par défaut ne répond, interroge /v1beta/models pour auto-découvrir les modèles actifs de cette clé
  const discovered = await discoverFlashModelsForKey(trimmedKey);
  const secondAttempt = await tryList(discovered);
  if (secondAttempt !== null) return secondAttempt;

  throw new Error(
    `${lastError || 'Aucun modèle Gemini actif trouvé'}. Vérifiez votre clé Google AI Studio ou votre quota gratuit.`
  );
}

export async function diagnoseGardenPhoto(apiKey, dataUrl, extraQuestion = '') {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(dataUrl || '');
  if (!match) throw new Error('Image invalide.');

  const prompt = `Tu es un jardinier-botaniste bienveillant spécialisé en jardin naturel sans pesticides (jardin familial avec jeunes enfants de 3 et 6 ans à Bretagne, sol argileux).
Analyse cette photo de jardin (plante, feuille, insecte, mauvaise herbe, étiquette de pépinière ou sachet de graines).
${extraQuestion ? `Question de la famille : "${extraQuestion}"` : ''}
Réponds en français clair et structuré avec :
1. Identification probable (nom français + latin si plante)
2. Diagnostic / Observation (état, éventuelle maladie ou ravageur)
3. Conseils 100 % naturels & sûrs pour les enfants, adaptés au sol argileux breton.`;

  return callGeminiText(apiKey, [
    { text: prompt },
    { inline_data: { mime_type: match[1], data: match[2] } },
  ]);
}

export async function askGardenCoach(apiKey, question, gardenContext = {}) {
  const prompt = `Tu es un paysagiste permaculteur et maraîcher naturel conseillant une famille (2 adultes et 2 jeunes enfants) pour leur jardin neuf à ${gardenContext.city || 'Ma Commune'} (sol : ${gardenContext.soilType || 'argileux'}, pente vers un étang au Sud).
Zones actuelles sur leur plan : ${(gardenContext.zoneLabels || []).join(', ') || 'en cours de création'}.
Question : "${question}"
Donne une réponse concrète, concise, chiffrée (espacements, périodes de plantation en Bretagne, bonnes associations en sol argileux), prête à être testée sur leur plan.`;

  return callGeminiText(apiKey, [{ text: prompt }]);
}
