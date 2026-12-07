# 🌿 L’Appli Jardin — Ma Commune

Application PWA familiale **100 % gratuite et hors-ligne d’abord** conçue pour **une famille (2 adultes et 2 jeunes enfants)**, compagnon de **L’Appli Familiale**.

## ✨ Fonctionnalités v0.1

- **🗺️ Plan Interactif Zoomable (`0,6×` à `6×`) & Topographie vivante** :
  - **Zoom & Pan fluide** (pincement 2 doigts sur Pixel 7/8, molette souris, outil Main et saut rapide par zone).
  - **Courbes de niveau lissées (Marching Squares)** + **Import 1 clic de la vraie altimétrie IGN RGE ALTI® 1 m** (`data.geopf.fr`, gratuit sans clé API) sauvegardée hors-ligne.
  - **4 outils de modelage topo** : **🌊 Noue (Swale + bourrelet aval)**, **⛰️ Butte / Talus**, **💧 Mare / Bassin**, **📐 Plateau plat**, avec flèches de ruissellement, estimation déblai/remblai (m³) et **coupe de terrain A → B** déplaçable.
  - **Outils multi-zones** : Potager (Planches subdivisées + Dupliquer en 1 clic, Serre, Station 3-en-1 Eau/Compost), **Forêt Comestible** (Guildes fruitières & grands arbres à double cercle canopée 10 ans + 7 strates, Pergola comestible, Haies champêtres courbes), **Jeux & Famille** (Carré les enfants, Arche/Cabane en saule vivant).
  - Calibrage en 2 clics, verrouillage fond/bâti, Annuler/Rétablir, Variantes A/B et impression A4 paysage.
  - **Mémoire multi-années (2026–2029)** avec alertes **rotation des cultures sur 4 ans** et **compagnonnage en direct**.
- **☀️ Aujourd’hui** : météo gratuite *Open-Meteo* (votre commune) avec alertes gelées & conseils dédiés **sol argileux**, **Coin Mini-Jardiniers (les enfants + Bocal ⭐)**, récoltes (+ pont cuisine *L’Appli Familiale*), dictée vocale & caméra arrière directe.
- **🌱 Semis & Herbier** : 65+ plantes climat France / Bretagne (filtres *sol argileux* et *strates forêt comestible*), suivi godets avec transfert 1 clic sur le plan, boîte à graines & journal photo avant/après.
- **🛠️ Projets, Entretien & Budget (€)** : feuille de route 5 phases pour créer votre jardin neuf sur sol argileux, suivi budget (€) par phase, calendrier d’entretien (export `.ics`) et liste d’achats avec **Mode Jardinerie grand format**.
- **🤖 Assistant IA & Pont Maison** : diagnostic photo & coach permaculture (clé Gemini Flash gratuite optionnelle), synchro Google Drive **`Maison/garden.json`** & **`Maison/photos/`** (architecture `StorageAdapter` prête pour migration Raspberry Pi), et les **3 thèmes du jardin** (*Canopée*, *Bleu Paon*, *Miramar*).

## 🚀 Installation & Déploiement GitHub Pages

```bash
npm install
npm run dev        # Développement local
npm run lint       # Vérification oxlint
npm run build      # Build PWA dans dist/
npm run build:single # Aperçu HTML autonome dans dist-single/
```

Le workflow `.github/workflows/deploy.yml` publie automatiquement la PWA sur **GitHub Pages** à chaque push sur `main`. Sur **Pixel 7 / Pixel 8**, ouvrez l’URL dans Chrome → menu `⋮` → **« Installer l’application »**.
