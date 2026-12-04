## Résumé des modifications
<!-- Décrire brièvement l'objectif, le périmètre et le lot/issue concerné -->

## Checklist obligatoire (Documentation, Qualité & GitHub)

### 1. Code & Validation technique
- [ ] `npm run typecheck` passe avec **0 erreur** (`noUncheckedIndexedAccess` actif)
- [ ] `npm run test` passe à **100 %** (y compris fuzzing Monte Carlo si un moteur est modifié)
- [ ] `npm run build` réussit sans erreur
- [ ] `npm run test:e2e` passe sous Chromium headless (`0` erreur console/page)
- [ ] Rétrocompatibilité `SCHEMA_VERSION = 1` (`sanitizeProject`) et confidentialité **100 % locale** préservées

### 2. Documentation & README (« Zéro divergence code ↔ doc »)
- [ ] [`README.md`](../README.md) mis à jour (fonctionnalités, feuilles Excel, raccourcis, compteurs de tests)
- [ ] [`docs/MEMOIRE_TECHNIQUE.md`](../docs/MEMOIRE_TECHNIQUE.md) vérifié et mis à jour (formules FR, hypothèses, validation)
- [ ] [`docs/FORMULAS_AND_LEAN_METHODOLOGY.md`](../docs/FORMULAS_AND_LEAN_METHODOLOGY.md) vérifié et mis à jour (formules EN)
- [ ] [`docs/USER_GUIDE.md`](../docs/USER_GUIDE.md) mis à jour si un écran ou parcours change
- [ ] [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md) & [`docs/BENCHMARK_ET_ROADMAP.md`](../docs/BENCHMARK_ET_ROADMAP.md) à jour

### 3. Synchronisation GitHub
- [ ] `package.json`, `index.html` et métadonnées dépôt cohérents
- [ ] Workflows **CI** et **Deploy to GitHub Pages** vérifiés au vert après push
