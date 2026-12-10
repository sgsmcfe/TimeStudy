---
trigger: always_on
description: Toujours mettre à jour la documentation (docs/*), le README.md et synchroniser l'intégralité du dépôt GitHub (code, métadonnées, CI & GitHub Pages) à chaque modification.
---

# Règle Permanente — Documentation, README & Synchronisation GitHub

Chaque modification apportée à **TimeStudy** (`src/`, `scripts/`, workflows, schéma ou dépendances) est soumise à une **Definition of Done** stricte avant de considérer la tâche terminée :

## 1. Mise à jour systématique & exactitude documentaire (« Zéro divergence code ↔ doc »)
Toute modification de code, d'interface, de raccourci clavier, de formule mathématique, de feuille Excel ou d'architecture **doit** être reflétée immédiatement et de manière factuelle dans :
1. [`README.md`](../../README.md) : capacités organisées en 3 piliers (`Mesure / Analyse / PDCA` — 16 vues), raccourcis, classeur Excel (nombre et noms exacts des feuilles), commandes & compteurs de tests vérifiés, liens documentaires.
2. Les fichiers impactés dans [`docs/`](../../docs/) :
   - [`docs/MEMOIRE_TECHNIQUE.md`](../../docs/MEMOIRE_TECHNIQUE.md) : formules exactes (FR), cas limites, hypothèses de validité, diagramme d'architecture et protocoles de validation.
   - [`docs/FORMULAS_AND_LEAN_METHODOLOGY.md`](../../docs/FORMULAS_AND_LEAN_METHODOLOGY.md) : spécification mathématique EN alignée à 100 % sur `src/engine/*.ts`.
   - [`docs/USER_GUIDE.md`](../../docs/USER_GUIDE.md) : parcours utilisateur structuré (`Mesure / Analyse / PDCA`), Layout & Chrono Live (Gantt multi-pistes), SMED en Analyse, Hub ROI Master `3. PDCA` et Exports/Diff.
   - [`docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md) : arborescence réelle de `src/`, stratégie de persistance/`sanitizer`, 6 couches de tests et compteurs exacts.
   - [`docs/BENCHMARK_ET_ROADMAP.md`](../../docs/BENCHMARK_ET_ROADMAP.md) : statut d'avancement des lots et couverture fonctionnelle.
   - [`docs/METHODOLOGIE_QUALITE_IHM_ET_TESTS.md`](../../docs/METHODOLOGIE_QUALITE_IHM_ET_TESTS.md) : méthodologie scientifique IHM/QA, matrice 10 Use Cases (158 étapes) et résultats Crash-Test EV-Pack 400V.
3. **Véracité & professionnalisme** : chaque équation, seuil numérique, règle de repli, nom de fichier, libellé d'onglet et compteur de tests mentionné dans la documentation doit être vérifié directement dans le code source et dans les sorties d'exécution réelles (aucun chiffre obsolète ou approximatif). Éviter tout `$` monétaire non échappé près d'expressions LaTeX (privilégier `EUR`, `USD` ou `\$`).

## 2. Validation technique multi-couches avant publication
Avant tout push sur GitHub (exécution séquentielle des suites Chromium) :
```bash
npm run verify:all          # tsc --noEmit (strict) + vitest run (14 suites / 157 tests) + vite build
npm run test:e2e            # smoke E2E 16 vues & export Excel 12 feuilles
npm run test:e2e:scenarios  # 10 Use Cases / 158 étapes / 158 captures écran
npm run test:crash          # Crash-Test EV-Pack 400V, 32 balayages WCAG 2.2 AA, GOMS-KLM, XSS/Fuzz, Stress 1500 obs & Chaos
```
Aucune erreur TypeScript, aucun échec Vitest, aucun écart WCAG 2.2 AA, aucun avertissement bloquant et 0 erreur console/page Chromium ne sont tolérés.

## 3. Synchronisation complète GitHub
Après validation locale :
- Stager uniquement les fichiers légitimes (`dist/`, `e2e-shots/`, `node_modules/` et fichiers temporaires restent ignorés).
- Respecter les licences (`LICENSE` / `NOTICE` `PolyForm Shield License 1.0.0` pour le code, `docs/LICENSE` `CC BY-NC-SA 4.0` pour la doc) et actualiser [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md) lors de tout ajout/changement de dépendance runtime.
- Mettre à jour `package.json`, `index.html` et les métadonnées GitHub (`description`, `homepage`, `topics` via `gh repo edit`) si le périmètre évolue.
- Pousser vers `origin` (`sgsmcfe/TimeStudy`), puis **vérifier jusqu'à complétion** le statut `success` des workflows GitHub Actions (**CI** et **Deploy to GitHub Pages**) avec `gh run list` / `gh run watch`.
