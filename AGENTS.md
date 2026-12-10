# AGENTS.md — Règles d'Ingénierie & Gouvernance du Dépôt TimeStudy

Ce document définit les invariants techniques et la **Definition of Done obligatoire** pour tout contributeur ou agent IA intervenant sur `sgsmcfe/TimeStudy`.

---

## 1. Invariants d'Architecture & Qualité

1. **100 % Client-Side & Confidentialité** : Aucune donnée d'usine, vidéo ou capture photo ne quitte le navigateur. Le floutage des vignettes SOP (`src/utils/privacyBlur.ts`) est appliqué de façon irréversible côté client avant sérialisation.
2. **Rétrocompatibilité `SCHEMA_VERSION = 1`** : Toute évolution de `src/types/domain.ts` doit être optionnelle ou réparable de manière idempotente par `sanitizeProject()` (`src/engine/sanitizer.ts`) sans altérer les études existantes.
3. **Moteurs de calcul purs (`src/engine/*.ts`)** : Aucune dépendance React ou DOM dans `src/engine/`. Tout nouveau calcul numérique doit être couvert par des tests unitaires et intégré au harnais Monte Carlo (`src/engine/__tests__/robustness.test.ts` — invariant `Number.isFinite`).
4. **Séparation Mesuré vs Simulation** : Les simulations (`project.kaizen`) ne modifient jamais `project.observations`.
5. **TypeScript strict** : `noUncheckedIndexedAccess: true` — 0 erreur `tsc --noEmit`.
6. **Licences & Notices Tiers** : Respecter la licence code `PolyForm Shield License 1.0.0` ([`LICENSE`](LICENSE), [`NOTICE`](NOTICE)), la licence documentation `CC BY-NC-SA 4.0` ([`docs/LICENSE`](docs/LICENSE)), et mettre à jour [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) si une dépendance runtime de `package.json` évolue.

---

## 2. Règle Obligatoire à Chaque Modification (Docs, README & GitHub)

À **chaque** modification (correction de bug, ajout fonctionnel, ajustement de formule, refactoring ou changement d'interface), vous **devez** exécuter le cycle complet ci-dessous :

### A. Mise à jour & Audit Documentaire
Vérifier et mettre à jour la cohérence exacte entre le code réel et :
- [`README.md`](README.md) : résumé exécutif, liste complète des fonctionnalités, feuilles Excel, commandes CLI, compteurs de tests, liens documentaires.
- [`docs/MEMOIRE_TECHNIQUE.md`](docs/MEMOIRE_TECHNIQUE.md) : formules mathématiques FR, hypothèses, limites, architecture et protocole de validation.
- [`docs/FORMULAS_AND_LEAN_METHODOLOGY.md`](docs/FORMULAS_AND_LEAN_METHODOLOGY.md) : spécification mathématique EN alignée sur `src/engine/`.
- [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md) : guide utilisateur fidèle aux libellés et comportements actuels de l'interface.
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) : arborescence réelle de `src/`, persistance et couches de vérification.
- [`docs/BENCHMARK_ET_ROADMAP.md`](docs/BENCHMARK_ET_ROADMAP.md) : état des lots et positionnement marché.
- [`docs/METHODOLOGIE_QUALITE_IHM_ET_TESTS.md`](docs/METHODOLOGIE_QUALITE_IHM_ET_TESTS.md) : méthodologie scientifique IHM (WCAG 2.2 AA, Fitts, GOMS-KLM), scénarios E2E et résultats du Crash-Test industriel EV-Pack 400V.

> **Exigence de véracité** : chaque formule, seuil, valeur par défaut, nom de fichier, nombre de feuilles Excel ou d'onglets, et compteur de tests cité dans la documentation doit être vérifié contre le code source et les résultats d'exécution réels.

### B. Validation Multi-Couches
```bash
npm run verify:all          # typecheck + Vitest (14 suites / 157 tests unitaires, métamorphiques, Monte Carlo, UI) + vite build
npm run test:e2e            # Chromium headless smoke E2E sur les 16 vues et l'export Excel 12 feuilles
npm run test:e2e:scenarios  # Simulation intégrale 10 Use Cases / 158 étapes / 158 captures écran
npm run test:crash          # Crash-Test industriel EV-Pack 400V, 32 balayages WCAG 2.2 AA, GOMS-KLM, XSS/Fuzz, Stress 1500 obs & Chaos Monkey
```

### C. Synchronisation Intégrale sur GitHub
1. Maintenir à jour `package.json`, `index.html` et les métadonnées GitHub (`description`, `homepage`, `topics` via `gh repo edit`).
2. Vérifier `git status` (aucun artefact temporaire ou secret), commiter avec un message clair et pousser vers `origin/main` (ou via Pull Request utilisant [`.github/PULL_REQUEST_TEMPLATE.md`](.github/PULL_REQUEST_TEMPLATE.md)).
3. Vérifier la réussite des workflows GitHub Actions (**CI** + **Deploy to GitHub Pages**) et confirmer l'URL déployée `https://sgsmcfe.github.io/TimeStudy/`.
