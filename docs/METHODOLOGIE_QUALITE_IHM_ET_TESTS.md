# Méthodologie de Qualité Logicielle, d'Ergonomie IHM & Validation Industrielle — TimeStudy v1.2.0

**Copyright © 2026 Simon Guimas** · Documentation sous licence [CC BY-NC-SA 4.0](LICENSE) · Code source sous [PolyForm Shield License 1.0.0](../LICENSE)

Ce document formalise l'architecture de vérification multicouche et les critères scientifiques d'ergonomie **Interaction Homme–Machine (IHM)** appliqués à **TimeStudy v1.2.0**. Il décrit la méthodologie complète exécutée automatiquement par `npm run verify:all`, `npm run test:e2e`, `npm run test:e2e:scenarios` (10 Use Cases / 158 étapes) et `npm run test:crash` (Crash-Test Industriel **EV-Pack Module 400V — Usine Lyon-Vénissieux**).

---

## 1. Cadre Normatif & Scientifique (IHM + Génie Logiciel)

### 1.1 Ergonomie Cognitive & Utilisabilité

| Référentiel | Principes retenus | Traduction concrète dans TimeStudy v1.2.0 |
|---|---|---|
| **ISO 9241-110:2020** (Principes de dialogue) | Adéquation à la tâche, auto-descriptivité, contrôlabilité, conformité aux attentes, tolérance aux erreurs | Architecture en **3 piliers séquentiels** (`1. Mesure · Gemba`, `2. Analyse · Diagnostic`, `3. PDCA · Standard & ROI`) ; séparation stricte **Measured Baseline** vs **Kaizen Simulation Mode** (bandeau persistant `KAIZEN SIMULATION MODE`) |
| **Critères de Bastien & Scapin (1993, INRIA)** | Guidage, charge de travail, contrôle explicite, adaptabilité, gestion des erreurs, homogénéité | Saisie terrain à 1 clic (`Enter` Auto-Chain, pavé tactile Live ≥ 44 px, raccourcis `1`–`9`, `S`, `O`, `/` Quick Jump) ; conservation systématique du focus et des unités (`s`, `cmin`, `TMU`, `mm:ss`) |
| **10 Heuristiques de Nielsen & 8 Règles d'Or de Shneiderman** | Visibilité de l'état, prévention des erreurs, réversibilité aisée | Pile **Undo/Redo à 200 états** (`Ctrl+Z` / `Ctrl+Y`), barre de statut d'autosauvegarde IndexedDB + File System Access, boîtes de garde sur actions destructives, `ErrorBoundary` React par vue |
| **ISO/IEC 25010:2023** (Qualité produit) | Adéquation fonctionnelle, efficacité de performance, accessibilité, fiabilité, sécurité | Architecture **100 % client-side**, zéro dépendance serveur, latence maximale mesurée **736 ms** sur usine de stress `100 opérations / 1 500 observations` |

### 1.2 Accessibilité WCAG 2.2 Niveau AA & Modèles Quantitatifs d'Interaction

- **WCAG 2.2 SC 1.4.3 (Contraste minimal)** : ratio $\ge 4{,}5:1$ pour le texte standard et $\ge 3{,}0:1$ pour le grand texte ($\ge 24\text{ px}$ ou $\ge 18{,}66\text{ px}$ gras) en thèmes **Light** et **Dark** sur les **16 vues** (32 balayages automatisés).
- **WCAG 2.2 SC 2.4.7 (Focus visible)** : anneau `2px solid var(--accent)` avec `outline-offset: 2px` sur tout élément interactif focalisable.
- **WCAG 2.2 SC 2.5.8 (Taille des cibles) & Contrainte Gemba** : hauteur/largeur minimale $\ge 24\text{ px}$ sur tous les contrôles interactifs (curseurs `input[type="range"]`, boutons, onglets), et $\ge 44\text{ px}$ de hauteur sur les cartes tactiles d'acquisition **Live Stopwatch** (`[data-live-op]`).
- **WCAG 2.2 SC 4.1.2 (Nom, rôle, valeur)** : nom accessible vérifié sur 100 % des boutons, champs, sélecteurs et rôles ARIA dans `<main>`.
- **Loi de Fitts (formulation Shannon)** et **GOMS-KLM (Card, Moran, Newell)** :
  $$ID = \log_2\!\left(\frac{D}{W} + 1\right), \qquad MT_{\text{Fitts}} = 0{,}230 + 0{,}166 \cdot ID, \qquad T_{\text{KLM}} = \sum P_{\text{Fitts}} + n_M \cdot 1{,}20\text{ s} + n_K \cdot 0{,}20\text{ s}$$
  où $D$ est la distance euclidienne entre centres cibles (en px), $W$ la plus petite dimension de la cible et $n_M$ le nombre d'opérateurs mentaux.

### 1.3 Robustesse Algorithmique, Sécurité & Confidentialité

- **Tests Métamorphiques (`MR1`–`MR5`)** : vérification d'invariants relationnels sans oracle unique dans [`metamorphic.test.ts`](../src/engine/__tests__/metamorphic.test.ts) (échelle temporelle linéaire, conservation du temps séquentiel SMED, non-augmentation des goulets après équilibrage/parallélisme, monotonie des gains PDCA et du chemin critique PERT, homogénéité de coût horaire ROI).
- **Simulation Monte Carlo (`robustness.test.ts`)** : **1 000 usines aléatoires** avec données hétérogènes vérifiant l'absence de `NaN`/`Infinity`, la borne `0 % <= LBE <= 100 %` et `0 % <= PCE <= 100 %`, l'inégalité triangulaire A* vs ligne droite, ainsi que le fuzzing de corruption sur `sanitizeProject()`.
- **Adversarial Security & Sanitizer** : injection de charges **XSS** (`<img src=x onerror=...>`, `<script>...`) sur tous les champs libres et passage dans les 6 vues critiques de rendu, plus récupération sans exception sur 4 payloads JSON corrompus (`null`, `{}`, types invalides, chaîne malformée).
- **Confidentialité Réseau** : interception Playwright de toutes les requêtes (`page.route('**/*')`) — **0 requête sortante tolérée** (exclusivement `127.0.0.1`, `data:`, `blob:`, `about:`).

---

## 2. Architecture des 6 Couches de Validation

| Couche | Commande CLI | Script / Suite | Couverture vérifiée |
|---|---|---|---|
| **1. Typage strict** | `npm run typecheck` | `tsc --noEmit` (`noUncheckedIndexedAccess: true`) | 0 erreur de typage sur tout `src/` |
| **2. Unitaires, Métamorphiques & Monte Carlo** | `npm run test` | Vitest (`14` fichiers, `154` tests dont `robustness.test.ts` + `metamorphic.test.ts` + `workflows.test.tsx`) | Formules statistiques, Yamazumi, SMED, PDCA Hub, PERT, Spaghetti A*, VSM, REBA/RULA, Diff, XLSX, Demo A/B, workflows UI |
| **3. Build Production** | `npm run build` | `vite build` | Bundle client ES/CSS sans erreur (`dist/`) |
| **4. Smoke E2E 16 Vues** | `npm run test:e2e` | [`scripts/e2e-verify.mjs`](../scripts/e2e-verify.mjs) | Parcours critique des 16 vues, intégration Layout→Spaghetti, SMED→PDCA, Live Gantt, export XLSX 12 feuilles |
| **5. Simulation Intégrale 10 Use Cases** | `npm run test:e2e:scenarios` | [`scripts/e2e-scenarios.mjs`](../scripts/e2e-scenarios.mjs) | **10 scénarios E2E / 158 étapes / 158 captures écran**, persistance IndexedDB après rechargement, 0 erreur |
| **6. Crash-Test Industriel & Audit IHM** | `npm run test:crash` | [`scripts/e2e-hmi-crash-test.mjs`](../scripts/e2e-hmi-crash-test.mjs) | Scénario **EV-Pack 400V**, 32 balayages WCAG 2.2 AA, GOMS-KLM/Fitts, XSS/Fuzz, Stress `1 500 obs`, 80 actions Chaos Monkey |

---

## 3. Matrice des 10 Use Cases E2E (`158` Étapes Vérifiées)

Résultats exécutés dans Chromium Headless (`1440×900`) — `0` erreur console/page, `0` appel réseau externe, `158` captures PNG générées dans `e2e-shots/scenarios/` :

| Code | Scénario industriel simulé | Étapes | Durée (ms) | Vérifications clés |
|---|---|---:|---:|---|
| **UC01** | Full Video Time Study (WebM synthétique réel, Auto-Chain, Muda, Undo/Redo, Persistance) | 16 | 8 827 | Upload WebM, 3 layouts Phase 1, `Enter` Auto-Chain, tag Muda 0,1s, split/liaison segment, PiP Gantt, export `.timestudy.json`, reload IndexedDB |
| **UC02** | Standalone Live Stopwatch (`0` vidéo) & Live Multi-Track Gantt restauré | 16 | 7 591 | 0 vidéo chargée, ajout d'opérations inline, 4 tours Auto-Chain, rendu immédiat `.tl-bar` dans `#live-timeline-wrap`, groupement Opérateur/Station, Follow Playhead + zoom, 2e session + Reset Clock |
| **UC03** | Shopfloor Layout (`1. Mesure`) → Spaghetti A* (`2. Analyse`) → PDCA ROI | 16 | 5 533 | Grille `24m × 14m`, ajout station/racks/obstacle central, `accessSide`, auto-layout, A* > Ligne droite, SVG lecture seule en Analyse, action corridor → `3. PDCA` avec temps de marche réaliste |
| **UC04** | Capture SMED unifiée (Vidéo + Live) → Analyse SMED → 100 % des gains dans `3. PDCA` | 16 | 6 308 | Saisie SMED sous Vidéo (`#view-phase1`) + Chrono Live (`#live-capture-scope`), absence de `#roi-card` locale dans SMED, Externalisation IED→OED, Pit-Crew Equipe 2, Streamline -25 %, EPEI, contrôle bidirectionnel dans `3. PDCA` |
| **UC05** | Variations & Mudas, Presets Méthodologie, Basic MOST, Student N/Req & Pareto | 16 | 6 550 | Rating 110 % / PFD +12 %, Basic MOST (`TMU`), exclusion d'observation aberrante, calcul `N/Req` Student, simulation Muda global + création PDCA |
| **UC06** | Équilibrage Yamazumi (Métriques, Mixed-Model, Fixed, Water Spider, Baton, Split, Shojinka) | 17 | 7 417 | Bascule LRT / Mean / Max, mode Mixed-Model (`Peak` & variante), verrouillage `Fixed`, Water Spider off-cycle, auto-équilibrage RPW, Split 2 opérateurs, carte Shojinka multi-scénarios |
| **UC07** | PERT/CPM Précédence, SWCT Temps Bloqué, Mini-VSM Overflow & WIP PDCA | 15 | 5 614 | Liaison prédécesseurs PERT, détection chemin critique + violation Yamazumi, SWCT temps d'attente opérateur/machine, débordement tampon VSM → création PDCA WIP |
| **UC08** | Ergonomie REBA/RULA, + PDCA Ergo, Capture SOP, Floutage Privé & Gouvernance TWI | 15 | 7 179 | Scoring REBA/RULA par segment, création carte PDCA ergonomie, capture vignette SOP + floutage irréversible côté client (`privacyBlur`), mode SWS & gouvernance révision |
| **UC09** | Capacité Multi-Équipes (`1×8`..`3×8`) & Hub Financier Master `3. PDCA` | 15 | 7 613 | Modulation Yamazumi par poste/équipe, action capacité → `3. PDCA`, agrégation multi-sources sans double comptage, calcul CapEx & Payback (mois), bascule `Sim` |
| **UC10** | Import Matrice CSV, Audit Binaire Excel `12` Feuilles, Study Diff, Dark Mode, A3 & `16` Vues | 16 | 9 139 | Import matrice opérations, vérification binaire `.xlsx` (`12` onglets exacts), Study Diff T0 vs T1 (`8` KPI), bascules unités, thème Dark, mode Présentation A3, audit responsive `16` vues |

---

## 4. Crash-Test Industriel : « Ligne EV-Pack Module 400V — Usine Lyon-Vénissieux »

### 4.1 Paramètres du Scénario Industriel

Le scénario reproduit une ligne d'assemblage automobile de modules batterie 400V structurée sur **3 postes** (`ST1 Pré-assemblage Cellules`, `ST2 Soudage Laser Busbar`, `ST3 Test HV & Étanchéité`), **3 opérateurs** (`OP1`–`OP3`), **2 zones logistiques** (`Rack Cellules A1`, `Magasin Busbars`), un **obstacle physique** (`Pilier + Armoire TGBT` au centre de l'allée) et **19 opérations** (également embarqué directement dans l'application en **Demo B** via `#btn-load-demo-b` et [`src/data/demoEvPack.ts`](../src/data/demoEvPack.ts) pour exploration immédiate sans ressaisie) :
- **12 opérations cycliques** (`VA`, `NNVA`, `MUDA`, `MACHINE` dont opération masquée `o8` pendant le soudage laser `o7`) sur **5 cycles** avec variante `60 kWh` (`65 %`) / `82 kWh` (`35 %`) et dérive `MUDA` sur le cycle 4 (`+14 s`).
- **2 tâches hors-cycle périodiques** (`off1`, `off2`) transférables vers un Water Spider.
- **5 tâches SMED** (`sm1`..`sm5`, `920,0 s` séquentielles au total) mêlant **chronométrages réels Vidéo (`sm1 = 220 s`) & Live (`sm2 = 185 s`, `sm3 = 135 s`)** et **estimations initiales** (`sm4 = 210 s`, `sm5 = 170 s`).
- **Takt & Économie** : demande `1 400 pcs/semaine` (`65 800 pcs/an` sur `47 semaines`), régime `2×8` (`480 min` brut, `30 min` pauses, `88 %` TRS → **Takt = `192,86 s`**), taux horaire MO `42 EUR/h`, coût d'arrêt machine SMED `280 EUR/h`, `5 changements/semaine`.
- **Tampons WIP** : `Tampon Cellules ST1→ST2` saturé (`wipAvg = 42`, `wipMax = 60` pour `maxCapacity = 20 pcs`) et `Tampon Busbar ST2→ST3` (`12 pcs`).

### 4.2 Résultats Vérifiés de Bout en Bout (`evaluatePdcaPortfolio` & Modules)

| Indicateur industriel | État Mesuré (Baseline) | État Futur Consolidé (`3. PDCA`) | Gain / Validation |
|---|---:|---:|---|
| **Goulot Yamazumi vs Takt (`192,86 s`)** | `196,7 s` (Dépassement Takt) | `180,3 s` | **Conformité Takt** (`-89,1 s/pc` MO totale) |
| **Distance Spaghetti par pièce (`1,20 m/s`)** | `10,7 m` (Ligne droite) | `11,1 m` (Contournement A* obstacle TGBT) | Routage obstacle vérifié (`A* > Direct`) |
| **Temps d'arrêt SMED / changement** | `920,0 s` (1 équipe) | `393,2 s` (`sm4` OED `210 s` + Pit-Crew `2` équipes + `-30 %` `sm3`) | **`-526,8 s` / chg (`-57 %`)**, lot EPEI `140 → 60 pcs` |
| **Lead Time & WIP Mini-VSM** | `10 956,7 s` (`54 pcs`) | `6 619,8 s` (`32 pcs`) | **`-22,0 pcs` WIP (`-4 336,9 s` Lead Time)** |
| **Portefeuille `3. PDCA` unifié** | `0` carte | **`11 / 11` cartes actives sur `8` sources** (`spaghetti, muda, ergo, yamazumi, smed, vsm, pert, capacity`) | **ROI = `78 033 EUR/an`** (`1 663 h/an` économisées) |
| **Classeur Excel généré** | — | **`12` feuilles exactes** (`SHEET_NAMES`) | 0 divergence KPI vs UI |

---

## 5. Audit WCAG 2.2 AA Avant / Après Remédiation (`32` Balayages)

L'audit automatisé parcourt les **16 vues × 2 thèmes (Light & Dark) = 32 balayages** et vérifie `1440×900` et `1280×720` :

| Critère audit | Avant remédiation | Causes racines identifiées | Après remédiation (`Kaizen A3 + v1.2.0`) |
|---|---:|---|---:|
| **Contraste WCAG 2.2 SC 1.4.3** | `40` violations initiales | 1. Tokens Kaizen A3 AA/AAA (`--text-3` `#555047` Light / `#b3ab9c` Dark, `--accent-text` `#1746a2` / `#7eb6ff`)<br>2. `.brand .logo` `<BrandMark />` SVG haute netteté<br>3. `[data-theme='dark'] .btn.primary .kbd` contrasté sur `--accent-contrast`<br>4. Texte alertes PERT `var(--bad)` & badge `var(--accent-text)`<br>5. Palette badges REBA/RULA texte blanc → palette AA (`#57534e`, `#0d7f4d`, `#4d7c0f`, `#b45309`, `#c2410c`, `#b91c1c`) | **`0` violation** |
| **Nom accessible ARIA (SC 4.1.2)** | `0` manquant | Tous les boutons, onglets, curseurs et champs disposent d'un libellé accessible | **`0` manquant** |
| **Taille des cibles (SC 2.5.8 & Gemba)** | `2` initiales + `189` Kaizen A3 (`< 24 px`) | Curseurs `input[type='range']`, `.btn.sm`, `.chip`, `.seg button`, `select` et champs portés à `min-height: 24px` (`min-width: 24px` sur `.btn.sm` / `.chip`) dans `app.css` | **`0` alerte** |
| **Débordement horizontal (`scrollWidth`)** | `0` débordement | Vérifié à `1440×900` et `1280×720` sur les 32 combinaisons | **`0` débordement** |
| **Défaut visuel SVG (`UC03` / `Spaghetti`)** | Flèches surdimensionnées | `<marker id="arrow">` utilisait `markerUnits="strokeWidth"` sur tracés épais → passé à `markerUnits="userSpaceOnUse"` (`10×10 px`) | **Corrigé & vérifié** |

---

## 6. Benchmark GOMS-KLM, Stress Usine Lourde & Chaos Monkey

### 6.1 GOMS-KLM & Loi de Fitts (5 Workflows Clés mesurés dans Chromium)

| Workflow ergonomique mesuré | Clics | Actes mentaux $M$ | Distance totale (px) | $ID_{\text{Fitts}}$ max (bits) | Temps théorique KLM (s) |
|---|---:|---:|---:|---:|---:|
| 1. Live Stopwatch `Next Step` + `Stop Lap` | 2 | 1 | 518 | 3,25 | **3,13 s** |
| 2. Variations Muda Simulator → `+ PDCA` | 3 | 2 | 1 316 | 4,25 | **4,62 s** |
| 3. Layout Obstacle → Spaghetti A* → `+ PDCA` | 3 | 2 | 1 892 | 5,24 | **5,87 s** |
| 4. SMED Externalize → Open `3. PDCA` | 2 | 1 | 1 031 | 4,54 | **3,53 s** |
| 5. PDCA Toggle `Sim` → Diff / Excel Export | 2 | 1 | 1 439 | 5,59 | **3,83 s** |

### 6.2 Stress Test Performance (`100` Opérations / `1 500` Observations)

Latence réelle de commutation de vue mesurée avec **100 opérations** et **1 500 observations** dans Chromium :
- `spaghetti`: **87 ms** · `gantt`: **141 ms** · `yamazumi`: **307 ms** · `pdca`: **331 ms** · `overview`: **338 ms** · `smed`: **340 ms** · `variations`: **756 ms** · `pert`: **818 ms** (max = **818 ms**, sous le budget critique de `2 500 ms`).

### 6.3 Adversarial Security, Chaos Monkey & Privacy

- **XSS & Sanitizer** : **0 exécution XSS** sur payload `<img onerror>` / `<script>` injecté dans nom d'étude, opération et carte PDCA ; **4 payloads JSON corrompus sur 4** réparés sans exception par `sanitizeProject()`.
- **Chaos Monkey déterministe (seed `20261206`)** : **80** actions aléatoires tentées (**76** contrôles visibles exécutés sur piliers, unités, thèmes, simulations et 16 vues) → **`0` erreur console/page**, **`0` occurrence de `NaN`/`Infinity`/`undefined`** dans le DOM.
- **Zéro fuite réseau** : **`0` requête réseau externe** enregistrée sur l'ensemble des scénarios UC01–UC10 et du crash-test complet.
