import React from 'react';
import { HOUSE_3D_MODEL } from '../data/houseModel3d';

/**
 * Emprise 2D fidèle de la maison extraite du modèle 3D (toit ardoise, jardin d'hiver, terrasse bois).
 * Ancrée et pivotée exactement sur la zone `z-maison` pour être déplacée/orientée librement sur le plan !
 */
export function House2dFootprint({ zone, metersPerPx = 0.165, isSelected = false, invZoom = 1 }) {
  const cx = zone.x + zone.w / 2;
  const cy = zone.y + zone.h / 2;
  const scalePx = 1 / Math.max(0.01, metersPerPx);
  const sw = Math.max(0.15, invZoom);
  const fills = {
    1: '#434C56', // Toit ardoise
    2: '#D4AC7D', // Terrasse bois
    3: '#95BEC9', // Jardin d'hiver vitré
  };
  const strokes = {
    1: '#23282E',
    2: '#8C6A45',
    3: '#3A626D',
  };

  return (
    <g pointerEvents="none">
      {(HOUSE_3D_MODEL.plan2d || []).map(([cid, pts], idx) => {
        const pStr = pts
          .map(([mx, my]) => `${(cx + mx * scalePx).toFixed(1)},${(cy - my * scalePx).toFixed(1)}`)
          .join(' ');
        return (
          <polygon
            key={idx}
            points={pStr}
            fill={fills[cid] || '#C29564'}
            fillOpacity={cid === 3 ? '0.68' : '0.9'}
            stroke={isSelected ? '#C5A467' : (strokes[cid] || '#2C2A29')}
            strokeWidth={(isSelected ? 1.1 : 0.65) * sw}
          />
        );
      })}
    </g>
  );
}

/**
 * Rose des vents gravée à l'encre fine (directement inspirée de la p. 128 de Le Jardin des Utopies).
 */
export function CompassRose({ x = 48, y = 52, angleDeg = 0, scale = 1 }) {
  return (
    <g transform={`translate(${x}, ${y}) scale(${scale}) rotate(${angleDeg})`} pointerEvents="none">
      <circle cx="0" cy="0" r="23" fill="#FAF7F2" fillOpacity="0.92" stroke="#2C2A29" strokeWidth="1.2" />
      <circle cx="0" cy="0" r="19" fill="none" stroke="#C5A467" strokeWidth="0.9" strokeDasharray="2 1.5" />
      <polygon points="0,-16 4,0 0,-3 -4,0" fill="#2B4C3F" />
      <polygon points="0,16 4,0 0,3 -4,0" fill="#C5A467" stroke="#2C2A29" strokeWidth="0.6" />
      <line x1="-15" y1="0" x2="15" y2="0" stroke="#2C2A29" strokeWidth="0.8" />
      <text x="0" y="-26" textAnchor="middle" fontSize="11" fontFamily="Georgia,serif" fontWeight="700" fill="#2C2A29">
        N
      </text>
      <text x="27" y="4" textAnchor="middle" fontSize="9" fontFamily="Georgia,serif" fill="#6C655D">
        E
      </text>
      <text x="-27" y="4" textAnchor="middle" fontSize="9" fontFamily="Georgia,serif" fill="#6C655D">
        O
      </text>
      <text x="0" y="33" textAnchor="middle" fontSize="9" fontFamily="Georgia,serif" fill="#6C655D">
        S
      </text>
    </g>
  );
}

/**
 * Couronne d'arbre illustrée façon aquarelle + trait de plume (plus organique qu'un simple rond !).
 * Affiche le double cercle : taille actuelle + envergure adulte à 10 ans (ou style distinct pour arbres existants LiDAR HD).
 */
export function OrganicTreeCanopy({
  zone,
  showAdultCanopy = true,
  isSelected = false,
  watercolorMode = true,
  badgeStatus = null,
  invZoom = 1,
}) {
  const r = zone.r || 10;
  const adultR = zone.adultR || r * 2.4;
  const isGuild = zone.type === 'guild';
  const isPlay = zone.type === 'play';
  const isExisting = zone.type === 'existing_tree';
  const sw = Math.max(0.12, invZoom);

  let mainFill = '#3F6255';
  let washFill = '#5D8B68';
  let accentDot = '#E5A938';
  if (isExisting) {
    mainFill = '#244235';
    washFill = '#3B6351';
    accentDot = '#C5A467';
  } else if (isGuild) {
    mainFill = '#4E7A5A';
    washFill = '#D99B38';
    accentDot = '#C75C30';
  } else if (isPlay) {
    mainFill = '#5D8B68';
    washFill = '#E5A938';
    accentDot = '#C75C30';
  } else if (zone.stratum === 'canopee') {
    mainFill = '#2B4C3F';
    washFill = '#3F6255';
    accentDot = '#E5A938';
  }

  const lobe = (rad, seed = 0, lobes = 12) => {
    const pts = [];
    for (let i = 0; i < lobes; i++) {
      const a = (i / lobes) * Math.PI * 2;
      const wobble = 1 + 0.13 * Math.sin(i * 3.1 + seed) + 0.07 * Math.cos(i * 5.2 + seed * 0.5);
      pts.push([Math.cos(a) * rad * wobble, Math.sin(a) * rad * wobble]);
    }
    let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < lobes; i++) {
      const p1 = pts[i];
      const p2 = pts[(i + 1) % lobes];
      const mx = (p1[0] + p2[0]) / 2;
      const my = (p1[1] + p2[1]) / 2;
      d += ` Q${p1[0].toFixed(1)},${p1[1].toFixed(1)} ${mx.toFixed(1)},${my.toFixed(1)}`;
    }
    return d + ' Z';
  };

  return (
    <g transform={`translate(${zone.x}, ${zone.y})`}>
      {/* Symbole gravure botanique distinct pour un arbre existant détecté par LiDAR HD */}
      {isExisting ? (
        <g>
          {/* Ombre portée douce au Nord-Est */}
          <ellipse
            cx={r * 0.22}
            cy={r * 0.24}
            rx={r * 1.02}
            ry={r * 0.94}
            fill="#1D2B24"
            fillOpacity="0.14"
          />
          {watercolorMode && (
            <path
              d={lobe(r * 1.08, zone.x * 0.21, 14)}
              fill={washFill}
              fillOpacity={isSelected ? '0.45' : '0.32'}
            />
          )}
          <path
            d={lobe(r, zone.y * 0.19, 14)}
            fill={mainFill}
            fillOpacity={isSelected ? '0.68' : '0.52'}
            stroke={isSelected ? '#C5A467' : '#182E25'}
            strokeWidth={(isSelected ? 2 : 1.15) * sw}
          />
          {/* Couronne concentrique façon dessin paysagiste existant */}
          <path
            d={lobe(r * 0.62, zone.x * 0.31 + 1, 10)}
            fill="none"
            stroke="#FAF7F2"
            strokeOpacity="0.52"
            strokeWidth={0.85 * sw}
          />
          <path
            d={`M0,0 L${(-r * 0.55).toFixed(1)},${(-r * 0.32).toFixed(1)} M0,0 L${(r * 0.48).toFixed(1)},${(-r * 0.4).toFixed(1)} M0,0 L${(r * 0.35).toFixed(1)},${(r * 0.48).toFixed(1)} M0,0 L${(-r * 0.38).toFixed(1)},${(r * 0.42).toFixed(1)}`}
            stroke="#182E25"
            strokeWidth={0.75 * sw}
            opacity="0.65"
          />
          <circle cx="0" cy="0" r={Math.min(2.4, Math.max(0.9, 2.2 * sw))} fill="#182E25" />
          {/* Pastille hauteur LiDAR HD */}
          {zone.heightM && (
            <g transform={`translate(0, ${-r * 0.1}) scale(${invZoom})`}>
              <rect
                x="-14"
                y="-6.5"
                width="28"
                height="13"
                rx="4.5"
                fill="#FAF7F2"
                fillOpacity="0.92"
                stroke="#2B4C3F"
                strokeWidth="0.7"
              />
              <text x="0" y="3" textAnchor="middle" fontSize="7.8" fontWeight="700" fill="#1D352B">
                {Math.round(zone.heightM)}m
              </text>
            </g>
          )}
        </g>
      ) : (
        <>
          {/* Envergure adulte à 10 ans (double cercle aquarelle léger + pointillé encre) */}
          {showAdultCanopy && adultR > r && (
            <g>
              {watercolorMode && (
                <path
                  d={lobe(adultR * 1.04, zone.x * 0.13 + 2)}
                  fill={washFill}
                  fillOpacity={isSelected ? '0.24' : '0.15'}
                />
              )}
              <path
                d={lobe(adultR, zone.x * 0.1)}
                fill={washFill}
                fillOpacity={isSelected ? '0.22' : '0.12'}
                stroke={mainFill}
                strokeWidth={(isSelected ? 1.6 : 1.05) * sw}
                strokeDasharray={`${4 * sw} ${3 * sw}`}
              />
              {isGuild && (
                <circle
                  cx="0"
                  cy="0"
                  r={adultR * 0.68}
                  fill="none"
                  stroke="#C5A467"
                  strokeWidth={0.9 * sw}
                  strokeDasharray={`${2 * sw} ${3 * sw}`}
                />
              )}
            </g>
          )}

          {/* Arche en saule tressée si coin jeux */}
          {isPlay ? (
            <g>
              <circle
                cx="0"
                cy="0"
                r={r}
                fill="#E5A938"
                fillOpacity="0.28"
                stroke="#8A6118"
                strokeWidth={(isSelected ? 2 : 1.4) * sw}
              />
              <path
                d={`M${-r * 0.72},${r * 0.45} Q0,${-r * 1.15} ${r * 0.72},${r * 0.45}`}
                fill="none"
                stroke="#2B4C3F"
                strokeWidth={1.6 * sw}
              />
              <path
                d={`M${-r * 0.46},${r * 0.55} Q0,${-r * 0.7} ${r * 0.46},${r * 0.55}`}
                fill="none"
                stroke="#5D8B68"
                strokeWidth={1.2 * sw}
              />
            </g>
          ) : (
            /* Feuillage actuel dessiné à la plume & lavis aquarelle superposé */
            <g>
              {watercolorMode && (
                <path
                  d={lobe(r * 1.16, zone.y * 0.17 + 1)}
                  fill={accentDot}
                  fillOpacity="0.22"
                  transform={`translate(${r * 0.15}, ${-r * 0.12})`}
                />
              )}
              <path
                d={lobe(r * 1.05, zone.y * 0.1)}
                fill={mainFill}
                fillOpacity="0.72"
                stroke="#2C2A29"
                strokeWidth={(isSelected ? 1.8 : 1.05) * sw}
              />
              {/* Trait d'encre interne (ramure délicate) */}
              <path
                d={`M0,0 L${(-r * 0.42).toFixed(1)},${(-r * 0.35).toFixed(1)} M0,0 L${(r * 0.45).toFixed(1)},${(-r * 0.22).toFixed(1)} M0,0 L${(-r * 0.18).toFixed(1)},${(r * 0.42).toFixed(1)}`}
                stroke="#2C2A29"
                strokeWidth={0.7 * sw}
                opacity="0.55"
              />
              <circle cx={-r * 0.28} cy={-r * 0.25} r={r * 0.34} fill="#FAF7F2" fillOpacity="0.24" />
              <circle cx={r * 0.3} cy={r * 0.2} r={Math.max(1.5 * sw, r * 0.18)} fill={accentDot} fillOpacity="0.9" />
              <circle cx={-r * 0.2} cy={r * 0.28} r={Math.max(1.2 * sw, r * 0.14)} fill={accentDot} fillOpacity="0.8" />
              <circle cx="0" cy="0" r={Math.min(1.9, Math.max(0.8, 1.9 * sw))} fill="#2C2A29" />
            </g>
          )}
        </>
      )}

      {/* Badge compagnonnage / rotation à taille écran constante */}
      {badgeStatus && badgeStatus.count > 0 && (
        <g transform={`translate(${r + 4 * invZoom}, ${-r - 2 * invZoom}) scale(${invZoom})`}>
          <circle
            cx="0"
            cy="0"
            r="6.5"
            fill={badgeStatus.hasWarning ? '#7A283B' : '#3F6255'}
            stroke="#FAF7F2"
            strokeWidth="1.2"
          />
          <text x="0" y="3" textAnchor="middle" fontSize="8" fill="#FAF7F2" fontWeight="700">
            {badgeStatus.hasWarning ? '!' : badgeStatus.count}
          </text>
        </g>
      )}
    </g>
  );
}

/**
 * Croquis naturaliste plume + lavis aquarelle sélectif (avec racines apparentes !)
 * pour illustrer chaque fiche de l'herbier façon "Le Jardin des Utopies" & "Plantes des sous-bois".
 */
export function BotanicalPlantSketch({ plant }) {
  const cat = plant?.category || 'potager';
  const fam = plant?.rotationFamily || 'vivaces';
  const strat = plant?.stratum || 'herbacee';

  // Palette aquarelle douce naturelle et douce
  const leafCol = cat === 'fruitier' ? '#3F6255' : cat === 'haie_sol' ? '#2B4C3F' : '#5D8B68';
  const accentCol =
    cat === 'petits_fruits'
      ? '#7A283B'
      : cat === 'compagne'
      ? '#E5A938'
      : cat === 'fruitier'
      ? '#C75C30'
      : fam === 'solanacees'
      ? '#C75C30'
      : fam === 'cucurbitacees'
      ? '#E5A938'
      : '#1F5C66';

  // Silhouette 1 : Arbre / Fruitier (tronc fin, houppier plume + lavis + racines profondes)
  if (cat === 'fruitier' || strat === 'canopee' || strat === 'sous_canopee') {
    return (
      <svg width="56" height="68" viewBox="0 0 56 68" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        {/* Lavis aquarelle houppier */}
        <circle cx="28" cy="24" r="17" fill={leafCol} opacity="0.22" />
        <circle cx="35" cy="20" r="10" fill={accentCol} opacity="0.22" />
        {/* Sol fin */}
        <path d="M8 50 Q28 48 48 50" stroke="#C5A467" strokeWidth="1" strokeDasharray="2 2" />
        {/* Tronc & branches plume */}
        <path d="M28 50 L28 24 M28 34 L17 23 M28 30 L39 20 M28 25 L23 14 M28 24 L33 13" stroke="#2C2A29" strokeWidth="1.35" strokeLinecap="round" />
        {/* Feuillage contour plume */}
        <path d="M13 28 C9 18 17 8 28 9 C39 8 47 17 43 28 C41 34 34 36 28 35 C22 36 15 34 13 28 Z" stroke="#2C2A29" strokeWidth="0.95" fill="none" />
        {/* Fruits / fleurs */}
        <circle cx="20" cy="20" r="2.6" fill={accentCol} stroke="#2C2A29" strokeWidth="0.7" />
        <circle cx="36" cy="24" r="2.6" fill={accentCol} stroke="#2C2A29" strokeWidth="0.7" />
        <circle cx="29" cy="15" r="2.2" fill="#E5A938" stroke="#2C2A29" strokeWidth="0.6" />
        {/* Racines pivotantes */}
        <path d="M28 50 C27 56 22 61 17 64 M28 50 C29 57 34 61 39 64 M28 50 L28 65" stroke="#6C655D" strokeWidth="0.9" strokeLinecap="round" />
      </svg>
    );
  }

  // Silhouette 2 : Racine / Bulbe (carotte, radis, ail, oignon, jonquille)
  if (strat === 'racine' || fam === 'racines_bulbes') {
    return (
      <svg width="56" height="68" viewBox="0 0 56 68" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <path d="M8 38 Q28 36 48 38" stroke="#C5A467" strokeWidth="1" strokeDasharray="2 2" />
        {/* Fanages & feuilles avec 1 feuille aquarellée (clin d'œil rumex!) */}
        <path d="M28 37 C22 27 14 20 15 12 C21 15 26 24 28 37 Z" fill={leafCol} fillOpacity="0.45" stroke="#2C2A29" strokeWidth="1" />
        <path d="M28 37 C34 25 42 18 41 11 C35 15 30 24 28 37 Z" fill="#FAF7F2" stroke="#2C2A29" strokeWidth="1" />
        <path d="M28 37 L28 10 M28 22 L23 15 M28 19 L33 14" stroke="#2C2A29" strokeWidth="0.95" strokeLinecap="round" />
        {/* Bulbe / racine principale aquarellée */}
        <path d="M21 38 C20 47 24 56 28 61 C32 56 36 47 35 38 Z" fill={accentCol} fillOpacity="0.52" stroke="#2C2A29" strokeWidth="1.15" />
        {/* Radicelles fines */}
        <path d="M28 61 L28 66 M24 52 L17 57 M32 52 L39 58 M26 57 L21 63" stroke="#6C655D" strokeWidth="0.85" strokeLinecap="round" />
      </svg>
    );
  }

  // Silhouette 3 : Fleur compagne / Aromatique en épi (lavande, souci, primevère, iris)
  if (cat === 'compagne' || cat === 'aromatique') {
    return (
      <svg width="56" height="68" viewBox="0 0 56 68" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <path d="M8 48 Q28 46 48 48" stroke="#C5A467" strokeWidth="1" strokeDasharray="2 2" />
        {/* Tiges & feuilles */}
        <path d="M28 48 L28 18 M28 46 C22 39 17 32 16 24 M28 46 C34 39 39 32 40 24" stroke="#2C2A29" strokeWidth="1.1" strokeLinecap="round" />
        <path d="M28 40 C20 38 15 33 14 29 C20 29 25 34 28 40 Z" fill={leafCol} fillOpacity="0.48" stroke="#2C2A29" strokeWidth="0.9" />
        <path d="M28 38 C36 36 41 31 42 27 C36 27 31 32 28 38 Z" fill={leafCol} fillOpacity="0.22" stroke="#2C2A29" strokeWidth="0.9" />
        {/* Fleurs aquarellées */}
        <circle cx="28" cy="14" r="6" fill={accentCol} fillOpacity="0.48" stroke="#2C2A29" strokeWidth="0.9" />
        <circle cx="28" cy="14" r="2.2" fill="#FAF7F2" stroke="#2C2A29" strokeWidth="0.7" />
        <circle cx="16" cy="22" r="4" fill={accentCol} fillOpacity="0.38" stroke="#2C2A29" strokeWidth="0.8" />
        <circle cx="40" cy="22" r="4" fill={accentCol} fillOpacity="0.38" stroke="#2C2A29" strokeWidth="0.8" />
        {/* Racines fasciculées */}
        <path d="M28 48 C24 54 18 59 14 63 M28 48 C27 56 26 61 25 65 M28 48 C32 55 37 60 41 63" stroke="#6C655D" strokeWidth="0.85" strokeLinecap="round" />
      </svg>
    );
  }

  // Silhouette 4 : Plante potagère / Petits fruits / Grimpante (feuilles nervurées + fruits + racines)
  return (
    <svg width="56" height="68" viewBox="0 0 56 68" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M8 48 Q28 46 48 48" stroke="#C5A467" strokeWidth="1" strokeDasharray="2 2" />
      {/* Tige */}
      <path d="M28 48 C27 36 29 24 27 12" stroke="#2C2A29" strokeWidth="1.2" strokeLinecap="round" />
      {/* Feuille gauche aquarellée (hommage rumex Le Jardin des Utopies) */}
      <path d="M27 34 C16 32 10 24 12 17 C19 18 25 25 27 34 Z" fill={leafCol} fillOpacity="0.52" stroke="#2C2A29" strokeWidth="1" />
      <path d="M27 34 L15 21" stroke="#2C2A29" strokeWidth="0.65" opacity="0.6" />
      {/* Feuille droite gravure plume */}
      <path d="M28 28 C39 25 45 18 43 11 C36 13 30 20 28 28 Z" fill="#FAF7F2" stroke="#2C2A29" strokeWidth="1" />
      <path d="M28 28 L40 15" stroke="#2C2A29" strokeWidth="0.65" opacity="0.6" />
      {/* Fruits / baies */}
      <circle cx="35" cy="34" r="4.2" fill={accentCol} fillOpacity="0.72" stroke="#2C2A29" strokeWidth="0.95" />
      <circle cx="21" cy="39" r="3.4" fill={accentCol} fillOpacity="0.58" stroke="#2C2A29" strokeWidth="0.85" />
      {/* Système racinaire fin */}
      <path d="M28 48 C25 54 19 59 15 64 M28 48 C28 55 29 60 28 65 M28 48 C32 54 38 59 42 63 M24 55 L19 56 M32 56 L37 57" stroke="#6C655D" strokeWidth="0.85" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Séparateur botanique fin façon gravure de livre naturaliste.
 */
export function BotanicalDivider({ label = '' }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        margin: '6px 0',
        color: 'var(--muted)',
        fontSize: '0.78rem',
      }}
    >
      <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
      <svg width="26" height="14" viewBox="0 0 26 14" fill="none" aria-hidden="true">
        <path d="M2 10 Q13 3 24 10" stroke="var(--brass)" strokeWidth="1.2" />
        <path d="M13 6 C11 1 16 1 15 6 Z" fill="var(--leaf-fresh)" opacity="0.7" />
        <circle cx="8" cy="7.5" r="1.4" fill="var(--accent)" />
        <circle cx="18" cy="7.5" r="1.4" fill="var(--terracotta)" />
      </svg>
      {label && <span className="serif" style={{ fontStyle: 'italic' }}>{label}</span>}
      <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
    </div>
  );
}
