/**
 * Météo locale gratuite via Open-Meteo (sans clé API) + conseils sur-mesure
 * pour le sol argileux de Ma Commune.
 */

const WEATHER_CACHE_KEY = 'appli_jardin_weather_cache_v1';

const WMO_LABELS = {
  0: { label: 'Ciel dégagé', emoji: '☀️' },
  1: { label: 'Peu nuageux', emoji: '🌤️' },
  2: { label: 'Éclaircies', emoji: '⛅' },
  3: { label: 'Couvert', emoji: '☁️' },
  45: { label: 'Brouillard', emoji: '🌫️' },
  48: { label: 'Brouillard givrant', emoji: '🌫️' },
  51: { label: 'Bruine légère', emoji: '🌦️' },
  53: { label: 'Bruine', emoji: '🌦️' },
  55: { label: 'Bruine soutenue', emoji: '🌧️' },
  61: { label: 'Pluie faible', emoji: '🌦️' },
  63: { label: 'Pluie modérée', emoji: '🌧️' },
  65: { label: 'Forte pluie', emoji: '🌧️' },
  71: { label: 'Neige légère', emoji: '❄️' },
  80: { label: 'Averses', emoji: '🌦️' },
  81: { label: 'Averses marquées', emoji: '🌧️' },
  95: { label: 'Orage', emoji: '⛈️' },
};

export function describeWmo(code) {
  return WMO_LABELS[code] || { label: 'Temps variable', emoji: '⛅' };
}

export async function fetchLocalWeather(lat = 48.1173, lon = -1.6778) {
  try {
    const cachedRaw = window.localStorage.getItem(WEATHER_CACHE_KEY);
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw);
      if (Date.now() - cached.fetchedAt < 45 * 60 * 1000 && Math.abs(cached.lat - lat) < 0.02) {
        return cached.data;
      }
    }
  } catch {
    // ignore cache error
  }

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum` +
    `&past_days=3&forecast_days=5&timezone=Europe%2FParis`;

  const res = await fetch(url);
  if (!res.ok) throw new Error('Météo temporairement indisponible');
  const json = await res.json();
  const d = json.daily || {};
  const dates = d.time || [];
  const pastRain3d = (d.precipitation_sum || []).slice(0, 3).reduce((a, b) => a + (Number(b) || 0), 0);

  const forecast = dates.slice(3).map((date, idx) => {
    const i = idx + 3;
    return {
      date,
      code: d.weather_code?.[i] ?? 2,
      tMin: Math.round(d.temperature_2m_min?.[i] ?? 8),
      tMax: Math.round(d.temperature_2m_max?.[i] ?? 15),
      rainMm: Math.round((d.precipitation_sum?.[i] ?? 0) * 10) / 10,
    };
  });

  const result = {
    pastRain3d: Math.round(pastRain3d * 10) / 10,
    forecast,
    fetchedAt: Date.now(),
  };

  try {
    window.localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify({ lat, lon, fetchedAt: Date.now(), data: result }));
  } catch {
    // ignore
  }
  return result;
}

/**
 * Génère les alertes gelée + conseil d'arrosage & sol argileux.
 */
export function buildGardenWeatherAdvice(weather, soilType = 'argileux') {
  if (!weather || !weather.forecast?.length) {
    return {
      frostAlert: null,
      wateringAdvice:
        soilType === 'argileux'
          ? 'Mode hors-ligne : en sol argileux, vérifiez la fraîcheur à 5 cm sous le paillage avant d’arroser.'
          : 'Mode hors-ligne : arrosez de préférence le soir au pied des jeunes plants.',
      clayTip:
        soilType === 'argileux'
          ? 'Sol argileux du jardin : garder toujours la terre couverte (foin, feuilles, BRF) évite qu’elle ne croûte ou ne se compacte.'
          : null,
    };
  }

  const minNext3 = Math.min(...weather.forecast.slice(0, 3).map((f) => f.tMin));
  const maxToday = weather.forecast[0]?.tMax ?? 15;
  const rainToday = weather.forecast[0]?.rainMm ?? 0;
  const recentRain = weather.pastRain3d ?? 0;

  let frostAlert = null;
  if (minNext3 <= 2) {
    frostAlert = `⚠️ Risque de gelée (${minNext3} °C annoncés dans les 72 h) : protégez les jeunes plants sensibles (tomates, courgettes, basilic) d’un voile d’hivernage ou rentrez les godets.`;
  }

  let wateringAdvice = '';
  let clayTip = null;
  if (recentRain >= 12 || rainToday >= 8) {
    wateringAdvice = `💧 Il est tombé ${recentRain} mm ces 3 derniers jours${rainToday >= 5 ? ` (+ ${rainToday} mm prévus)` : ''} : inutile d’arroser les planches !`;
    if (soilType === 'argileux') {
      clayTip = '🧱 Sol argileux humide : évitez de marcher sur les planches aujourd’hui pour ne pas compacter la terre (profitez-en pour observer l’écoulement dans vos noues !).';
    }
  } else if (recentRain < 3 && maxToday >= 22) {
    wateringAdvice = `☀️ Temps sec et chaud (${maxToday} °C, seulement ${recentRain} mm en 3j) : arrosez généreusement ce soir les semis, fraisiers (carré enfants) et jeunes plants.`;
    if (soilType === 'argileux') {
      clayTip = '🌾 En sol argileux, un bon paillage épais (8–10 cm) divise l’arrosage par 3 et empêche la croûte de battance.';
    }
  } else {
    wateringAdvice = `🌿 Humidité équilibrée (${recentRain} mm ces 3 jours) : arrosage léger uniquement sur les semis récents et godets.`;
    if (soilType === 'argileux') {
      clayTip = '✨ Fenêtre idéale pour travailler doucement la terre argileuse (ni collante, ni béton) ou passer la grelinette sans retourner.';
    }
  }

  return { frostAlert, wateringAdvice, clayTip };
}
