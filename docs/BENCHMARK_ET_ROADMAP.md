# Benchmark Marché & Feuille de Route — TimeStudy

> **Référentiel méthodologique complet de recherche documentaire, comparaison concurrentielle et feuille de route d'amélioration RICE-Lean en 6 lots.**
>
> Voir aussi : [Méthodologie Qualité IHM & Crash-Test](METHODOLOGIE_QUALITE_IHM_ET_TESTS.md) · [Mémoire Technique](MEMOIRE_TECHNIQUE.md) · [Formulas & Methodology](FORMULAS_AND_LEAN_METHODOLOGY.md) · [User Guide](USER_GUIDE.md) · [Architecture & Tests](ARCHITECTURE.md) · [Gouvernance](../AGENTS.md) · [README](../README.md)

---

## 1. Méthodologie de Recherche Documentaire (6 Phases `M1`–`M6`)

La démarche combine :
1. **Protocole PRISMA-ScR adapté** (*Preferred Reporting Items for Systematic Reviews and Meta-Analyses — Scoping Review*) pour la collecte, le filtrage et la traçabilité des sources académiques, normatives et commerciales.
2. **Référentiels métiers du Génie Industriel** : OIT / BIT (*Introduction to Work Study*, G. Kanawaty), BTE (France), REFA (Allemagne), MTM / MOST, Toyota Production System (TPS) et ergonomie normalisée (ISO 11228, RULA, REBA, EAWS).
3. **Norme d'évaluation logicielle ISO/IEC 25010** (aptitude fonctionnelle, fiabilité, utilisabilité, confidentialité, portabilité).

```mermaid
flowchart LR
  M1["M1 · Cadrage et Questions RQ1-RQ5"] --> M2["M2 · Collecte Multi-Sources A-D"]
  M2 --> M3["M3 · Filtrage PRISMA et 4 Familles"]
  M3 --> M4["M4 · Grille Ponderee 8D et 36 Criteres"]
  M4 --> M5["M5 · Benchmark TimeStudy et Analyse Ecarts"]
  M5 --> M6["M6 · Gouvernance et Priorisation RICE-Lean"]
```

### Phase M1 — Cadrage Scientifique & Questions de Recherche (`RQ1`–`RQ5`)

| ID | Question de recherche | Critères de jugement principaux |
| --- | --- | --- |
| **RQ1 — Couverture Méthodes** | Quelles méthodes de mesure du travail (chronométrage vidéo, chrono direct terrain, PMTS MTM/MOST, échantillonnage statistique) et quels tests de validité (taille d'échantillon OIT/Student, détection d'aberrants) couvrent les leaders ? | Précision temporelle, unités (`s`, `cmin`, `TMU`), validité statistique à IC 95 %, gestion des tâches interrompues et hors-cycle |
| **RQ2 — Équilibrage & Flux** | Comment les solutions modélisent-elles les lignes réelles : Yamazumi mono/multi-variantes (*Mixed-Model*), précédences PERT/CPM, temps masqué homme-machine, zones partagées (*Baton Zones*), Shojinka, Spaghetti et VSM ? | Respect des contraintes d'antériorité, temps masqué, buffers WIP, flexibilité d'effectifs, routage sur plan |
| **RQ3 — Du Diagnostic au Standard Atelier** | Comment s'opère la continuité numérique entre la mesure vidéo et le maintien durable du standard sur le terrain (fiches SOP/WES illustrées, SWCS, SWS, SMED, ergonomie, suivi PDCA et ROI financier) ? | Taux de ré-exploitation des séquences vidéo, cycle d'approbation documentaire, module SMED dédié, chiffrage €/an |
| **RQ4 — Architecture, RGPD & IA** | Comment concilier assistance par Vision IA / ergonomie sans capteurs et contraintes strictes des usines (RGPD, accords CSE sur la vidéo, réseaux isolés, zéro installation IT, coût total de possession TCO) ? | Traitement local vs cloud, anonymisation des visages, déploiement sans droits admin, TCO annuel par poste/usine |
| **RQ5 — Positionnement TimeStudy** | Quel est le « fossé défensif » (*moat*) actuel de TimeStudy et quels écarts offrent le meilleur ratio Impact Métier / Complexité Technique en conservant le modèle 100 % client-side ? | Matrice Impact × Fréquence × Local-First / Effort (score RICE-Lean) |

### Phase M2 — Protocole de Collecte Multi-Sources & Équations Booléennes

Le benchmark croise **quatre corpus indépendants** :
- **Corpus A — Littérature académique & thèses Génie Industriel** (*Scopus, IEEE Xplore, ScienceDirect, Taylor & Francis, Google Scholar, HAL / Theses.fr*).
- **Corpus B — Normes & référentiels métiers** : OIT/Kanawaty (Student, allure, PFD), BTE (`cmin`), REFA, MTM/MOST (`TMU`), ergonomie (ISO 11228, RULA, REBA, EAWS, NIOSH), RGPD Art. 25, ISO/IEC 25010.
- **Corpus C — Documentation éditeurs & littérature grise (2024–2026)** : manuels publics, notes de version, démos officielles, grilles tarifaires publiques, architecture sécurité.
- **Corpus D — Voix de l'utilisateur (VoC) & écosystème open-source** : retours terrain Capterra/G2, contraintes IT usine et projets open-source.

**Équations booléennes reproductibles (Corpus A) :**

```text
1. ("Yamazumi" OR "Standard Work Combination") AND ("line balancing" OR "MALBP" OR "SALBP" OR "Shojinka") AND ("precedence" OR "baton zone" OR "mixed-model")
2. ("video time study" OR "work measurement" OR "chrono-analyse") AND ("MTM" OR "MOST" OR "predetermined motion time" OR "performance rating" OR "sample size")
3. ("assembly line balancing" OR "time study") AND ("ergonomics" OR "RULA" OR "REBA" OR "EAWS" OR "NIOSH" OR "WMSD")
4. ("computer vision" OR "pose estimation") AND ("time and motion study" OR "cycle time detection" OR "ergonomic assessment") AND ("manufacturing" OR "manual assembly")
```

### Phase M3 — Filtrage PRISMA & Typologie des 4 Familles du Marché

**Exclusions explicites** : pointage tertiaire/RH (*Toggl, Clockify*), monitoring OEE purement automate (*Vorne*), outils purement hospitaliers (*Time Study RN*) et simulateurs discrets généralistes lourds (*Plant Simulation, FlexSim*).

| Famille marché | Solutions étalons analysées | Modèle de déploiement & TCO indicatif | Cœur de proposition de valeur |
| --- | --- | --- | --- |
| **F1. Ateliers Vidéo Lean & Standard Work** | **Timer Pro Professional** (ACSCO), **AVIX Suite** (Solme AB), **Yamazo Studio** (Opsida) | Client lourd Windows (ou macOS pour Yamazo) ; ~3 900 €/poste/an (Yamazo publié) à sur devis (AVIX/Timer Pro) | Chrono-analyse vidéo fine, Yamazumi, SMED, génération directe d'instructions de travail (SOP/SWCS) avec captures et clips de formation |
| **F2. Suites Standards PMTS & PLM Entreprise** | **TiCon** (MTM Association + TAKTIQ), **Proplanner** (ProTime / ProBalance — Advantive) | Desktop / SaaS / SAP / Siemens Teamcenter ; tarification entreprise sur devis + formation certifiante MTM | Temps prédéterminés auditables (MTM-1/UAS/MEK, MOST, MODAPTS), EAWS intégré, équilibrage massif multi-modèles |
| **F3. Chronométrage Terrain & Échantillonnage Mobile** | **Laubrass UMT Plus**, **Quetech WorkStudy+** | App mobile Android/iOS + module PC/Excel ; licences commerciales sur devis | Rapidité de saisie en direct sur le Gemba sans vidéo, *work sampling* statistique, export Excel paramétrable |
| **F4. Plateformes Vision IA & Ergonomie Sans Capteurs** | **LeanSuite Vision AI**, **Retrocausal (Kaizen Copilot)**, **Invisible AI** | Cloud SaaS ou Edge GPU sur site ; de ~3 000 USD pilote 90 j (LeanSuite) à 100 000 USD/poste/an (Retrocausal sur AWS) | Détection automatique des cycles et gestes sur vidéo, scoring REBA/RULA par squelette 2D/3D, génération auto de brouillons SOP |

### Phase M4 — Grille d'Évaluation Multicritère Pondérée (8 Dimensions, 36 Critères)

Échelle ancrée `0–4` (`0` Absent · `1` Basique/Manuel · `2` Standard industriel · `3` Avancé & intégré · `4` État de l'art / différenciateur) pondérée selon 3 profils (**P1** PME/Kaizen · **P2** Auto/Aéro · **P3** Consultant multi-sites) :

| Dimension | Critères élémentaires évalués (36 au total) | P1 | P2 | P3 |
| --- | --- | :---: | :---: | :---: |
| **D1. Capture, Chrono & Confidentialité** | Chrono vidéo image par image · Raccourcis & chaînage multi-opérateurs · Chrono direct Gemba sans vidéo · Segments interrompus & comparaison multi-vidéos · Floutage visages RGPD/CSE | 15 % | 12 % | 18 % |
| **D2. Statistique, Allure & PMTS** | LRT / Moyenne / Médiane · Taille d'échantillon requise (Student/OIT) & test d'aberrants · Conservation Pareto Mudas · Allure & PFD global et par tâche · Unités `s`/`cmin`/`TMU` & Basic MOST | 12 % | 18 % | 12 % |
| **D3. Équilibrage Yamazumi & PERT** | Yamazumi Opérateur/Poste + Takt · Temps masqué homme-machine & SWCT · Antériorités PERT/CPM & levée par buffer WIP · Baton Zones & Shojinka `1→N` · Mixed-Model & Auto-RPW | 20 % | 20 % | 18 % |
| **D4. Flux Physiques, Spaghetti & VSM** | Éditeur d'implantation sur plan · Routage A\* anti-obstacles & temps de marche · Trajets hors-cycle pondérés · Mini-VSM, buffers WIP, Loi de Little & PCE | 10 % | 8 % | 12 % |
| **D5. Standardisation Atelier & SMED** | Fiches SOP/WES illustrées par captures vidéo · Feuille SWS (flux + sécurité/qualité) · Workflow révision/approbation · Module SMED dédié (IED/OED, Pit-Crew) | 15 % | 15 % | 15 % |
| **D6. Ergonomie & Facteurs Humains** | Grilles normées RULA / REBA / EAWS · Indice d'exposition pondéré par le temps sur Yamazumi · Risque TMS par poste/opérateur | 8 % | 12 % | 7 % |
| **D7. Kaizen, PDCA & ROI Financier** | Séparation Mesuré vs Simulation · Règle Lean réduction Muda-only · Plan PDCA lié aux gains temps · Chiffrage financier (€/an, Payback) & Diff T0/T1 réel | 10 % | 7 % | 8 % |
| **D8. Architecture, Zéro-IT & TCO** | Déploiement zéro-installation (Chrome/Edge) · 100 % local sans cloud ni serveur · Exports Excel multi-feuilles / A3 PDF / JSON · Import matrice Excel/CSV · Résilience & tests · TCO | 10 % | 8 % | 10 % |

---

## 2. Benchmark TimeStudy (v1.0 Baseline) vs Marché & Plan d'Amélioration

### Matrice comparative (État v1.0 avant exécution des 6 lots)

```xychart-beta
    title "Benchmark TimeStudy v1.0 vs Marche (Score / 4.0 par Dimension)"
    x-axis ["D1 Capture", "D2 Stat-PMTS", "D3 Yamazumi", "D4 Flux-VSM", "D5 SOP-SMED", "D6 Ergo", "D7 PDCA-ROI", "D8 Archi-TCO"]
    y-axis "Score (0 a 4)" 0 --> 4
    bar [2.6, 2.3, 3.3, 3.6, 0.8, 0.0, 2.5, 3.8]
    line [3.5, 3.8, 3.6, 3.0, 3.7, 3.6, 3.4, 3.0]
```

### Formule de Priorisation **RICE-Lean** & Plan en 6 Lots

$$\text{Score RICE-Lean} = \frac{\text{Impact Métier (1..5)} \times \text{Fréquence Atelier (1..5)} \times \text{Alignement Local-First (1..3)}}{\text{Effort Technique (1..5)}}$$

| Lot | Horizon | Périmètre fonctionnel | Score RICE-Lean | Statut |
| --- | --- | --- | :---: | --- |
| **Lot 1** | H1 (P0) | Statistique OIT/Student ($N_{\text{req}}$, marge $\pm\%$, aberrants IQR/Grubbs), Allure/PFD par opération, unité `TMU` + calculateur `Basic MOST`, Chrono Live sans vidéo | **37,5** | Livré v1.1 |
| **Lot 2** | H1/H2 (P0) | Générateur de Fiches d'Instruction au Poste **SOP / WES** (méthode TWI, captures vidéo annotées), Feuille de Travail Standard (**SWS**) et gouvernance `Draft → Reviewed → Approved` | **25,0** | Livré v1.1 |
| **Lot 3** | H2 (P1) | Atelier **SMED** dédié (conversion Interne/Externe, Gantt *Pit-Crew* multi-régleurs, EPEI) & **ROI financier Kaizen** (€/an, heures gagnées, Payback) | **24,0** | Livré v1.1 |
| **Lot 4** | H2 (P1) | Yamazumi **Mixed-Model** (mix pondéré, pire variante, enveloppes min/max) & auto-équilibrage **RPW** sous contraintes PERT et postes fixes | **20,0** | Livré v1.1 |
| **Lot 5** | H2/H3 (P2) | Ergonomie normée **REBA & RULA** intégrée aux opérations et couplée au Yamazumi (indice d'exposition pondéré par le temps) | **16,0** | Livré v1.1 |
| **Lot 6** | H3 (P2) | Différenciateurs **100 % locaux RGPD/CSE** : floutage irréversible des visages/zones sur vignettes SOP, comparaison double vidéo synchronisée et comparateur d'études T0 vs T1 | **9,0** | Livré v1.1 |

### Couverture Post-Implémentation (v1.1)
À l'issue de la livraison complète des Lots 1 à 6 et de la structuration en **3 piliers (`1. Mesure` · `2. Analyse` · `3. PDCA`, 16 vues)** :
- **D1 & D2** : chronométrage vidéo + mode **Chronomètre Live autonome sans vidéo** (totalement découplé des fichiers vidéo, sessions Live multiples, ajout d'étapes à chaud), comparaison double vidéo synchronisée, floutage mosaïque irréversible côté client (1-clic + glisser-déposer + annotations numérotées + upload photo SOP), taille d'échantillon **OIT/Student** (`N_req`, marge `±%`), détection d'aberrants (**Tukey IQR + Grubbs**, exclusion unitaire ou globale), surcharges Allure/PFD par opération, unité `TMU` et calculateur **Basic MOST** (utilisé aussi comme référence de base lorsque $n = 0$).
- **D3 & D5** : **Mixed-Model Yamazumi**, auto-équilibrage **RPW** sous contraintes PERT/monuments `Fixed` et préservation des délégations **Water Spider (`ws-*`)**, générateur de fiches **TWI SOP / SWS** avec gouvernance documentaire et studio **SMED 4 étapes Pit-Crew + EPEI** (modèle 4 étapes en 1 clic, chronométrage `Live`, application de lot EPEI).
- **D6 & D7** : grilles normées **REBA (1..15) / RULA (1..7)** avec presets postures 1-clic, éditeur 9 facteurs et exposition pondérée sur Yamazumi, calculateur **ROI financier Kaizen** (MO + SMED + Payback CapEx) et comparateur **T0 vs T1** lié directement au plan **PDCA**.
- **D8** : architecture toujours **100 % locale** (zéro serveur), rétrocompatible `SCHEMA_VERSION = 1`, export `.xlsx` étendu à **12 feuilles** et validée par **157 tests Vitest** sur 14 suites (dont tests métamorphiques, 1 000 usines Monte Carlo et validation bout-en-bout des études embarquées **Demo A** & **Demo B**) + **10 Use Cases E2E (158 étapes)** + **Crash-Test EV-Pack 400V / 32 balayages WCAG 2.2 AA**.

### Unification v1.2.0 — 3 Piliers Intégrés, Master PDCA Hub & Crash-Test IHM

Au-delà des 6 lots RICE-Lean, la version **v1.2.0** verrouille l'intégration bout-en-bout sur **16 vues** réparties en **3 piliers** (`1. Mesure` [4] · `2. Analyse` [9] · `3. PDCA` [3]) :
- **Capture & Géométrie dans `1. Mesure`** : éditeur de plan d'implantation (`Shopfloor Layout`) remonté dans la phase de mesure, capture unifiée **Time Study + SMED** sous Vidéo et Chronomètre Live, et restauration du **Gantt multi-pistes synchronisé** directement dans le mode **Live Stopwatch**.
- **Single Source of Truth ROI dans `3. PDCA`** : **100 % des simulations et gains temps/financiers** (Mudas, Yamazumi, Ergonomie, SMED IED/OED/Pit-Crew, Spaghetti, Mini-VSM WIP `vsmEffect`, PERT et Capacité) sont portés par `evaluatePdcaPortfolio` (`src/engine/pdca.ts`) avec calcul marginal par carte et agrégation globale sans double comptage.
- **Validation IHM & Robustesse Industrielle** : voir [`docs/METHODOLOGIE_QUALITE_IHM_ET_TESTS.md`](METHODOLOGIE_QUALITE_IHM_ET_TESTS.md) (10 scénarios E2E / 158 captures, audit WCAG 2.2 AA 0 défaut sur 32 balayages Light/Dark, GOMS-KLM/Fitts, 100 ops / 1 500 obs et scénario industriel **EV-Pack Module 400V** générant **78 033 EUR/an** de ROI consolidé sur 11 PDCA).


### Refonte UX & Moteur (post v1.2.0) — Livré
Vidéo détachable (pop-up / 2e fenêtre), inspecteur et éditeur d'opération en pop-up, infobulles universelles, colonnes redimensionnables, multi-sélection et glisser-déposer inter-opérateurs/stations, masquage machine ponctuel (`maskedOnce`) ou fréquentiel (1/K) avec surcharge en simulation, ajout groupé d'opérations, Mudas réutilisables, PDCA combiné et fusion, chronomètre Live bouclant sur toutes les étapes, Gantt toutes vidéos / toutes opérations.
