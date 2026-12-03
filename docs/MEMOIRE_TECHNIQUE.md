# Mémoire Technique — TimeStudy

> **Référentiel complet des méthodologies de calcul, hypothèses industrielles, modèles mathématiques, architecture logicielle et protocole de validation.**
>
> Application en ligne : https://sgsmcfe.github.io/TimeStudy/  
> Dépôt source : https://github.com/sgsmcfe/TimeStudy

---

## Table des matières

1. [Objet, Périmètre & Architecture Logicielle](#1-objet-périmètre--architecture-logicielle)
2. [Modèle de Données, Unités & Résilience](#2-modèle-de-données-unités--résilience)
3. [Statistiques de Chronométrage, LRT & Pareto des Mudas](#3-statistiques-de-chronométrage-lrt--pareto-des-mudas)
4. [Temps de Référence, Jugement d'Allure & Majorations PFD](#4-temps-de-référence-jugement-dallure--majorations-pfd)
5. [Lots (Batch) & Amortissement des Tâches Hors-Cycle](#5-lots-batch--amortissement-des-tâches-hors-cycle)
6. [Yamazumi, Équilibrage de Ligne & Simulation Kaizen](#6-yamazumi-équilibrage-de-ligne--simulation-kaizen)
7. [Stations Partagées (« Baton Zones ») & Shojinka (`1 → N`)](#7-stations-partagées--baton-zones---shojinka-1--n)
8. [Diagramme PERT / CPM, Blocage & Levée par Buffer WIP](#8-diagramme-pert--cpm-blocage--levée-par-buffer-wip)
9. [Gantt Observé & Tableau de Combinaison de Travail Standard (SWCT)](#9-gantt-observé--tableau-de-combinaison-de-travail-standard-swct)
10. [Diagramme Spaghetti, Routage A* & Temps de Marche](#10-diagramme-spaghetti-routage-a--temps-de-marche)
11. [Mini-VSM, Encours (WIP) & Loi de Little](#11-mini-vsm-encours-wip--loi-de-little)
12. [Takt Time, TRS/OEE & Capacitaire Modulable par Shift](#12-takt-time-trsoee--capacitaire-modulable-par-shift)
13. [Hypothèses Fondamentales, Limites & Domaine de Validité](#13-hypothèses-fondamentales-limites--domaine-de-validité)
14. [Protocole de Validation, Simulations & Métriques de Fiabilité](#14-protocole-de-validation-simulations--métriques-de-fiabilité)

---

## 1. Objet, Périmètre & Architecture Logicielle

**TimeStudy** est un atelier d'ingénierie industrielle (Génie Industriel / Lean Manufacturing) **100 % côté client** fonctionnant directement dans un navigateur moderne (Chrome / Edge) sans serveur backend ni transfert réseau des vidéos ou données d'usine.

### 1.1 Principes d'architecture
- **Source de vérité unique** : tous les onglets d'analyse (Overview, Variations & Mudas, Gantt & SWCT, PERT, Yamazumi, Spaghetti, Mini-VSM, Capacité, PDCA, Export Excel 10 feuilles) dérivent en temps réel d'un seul objet `Project` immuable géré par `StudyStore` (historique Undo/Redo jusqu'à 200 états).
- **Séparation stricte Mesuré vs Simulation** : un basculeur global (`📏 Measured` / `🧪 Simulation`) et un bandeau persistant garantissent que les paramètres Kaizen (`project.kaizen`) n'altèrent jamais les observations chronométrées de base (`project.observations`).
- **Moteurs de calcul purs** : chaque moteur (`src/engine/*.ts`) est une fonction pure TypeScript sans dépendance DOM/React, intégralement testable en isolation.

```mermaid
flowchart LR
  P1["Phase 1 · Capture Vidéo / Import Matrice"] --> Store["StudyStore (Project + Undo/Redo)"]
  Store --> San["sanitizer.ts (Intégrité & Réparation)"]
  Store --> Stat["statistics.ts (LRT, CV, Pareto, Allure/PFD)"]
  Stat --> Yam["yamazumi.ts (Kaizen, Splits, Baton Zones, Shojinka)"]
  Stat --> Pert["pert.ts (DAG, ES/EF/LS/LF, Chemin Critique, Buffers)"]
  Yam --> Gantt["gantt.ts (SWCT + Blocage PERT + Masqué)"]
  Pert --> Gantt
  Yam --> Vsm["vsm.ts (Mini-VSM + Loi de Little)"]
  Yam --> Cap["capacity.ts (Takt, 1×8..5×8, Modulation/Shift)"]
  Stat --> Spag["spaghetti.ts (Grille + A* + Temps de marche)"]
  Yam --> Xls["excelExport.ts (Classeur 10 feuilles .xlsx)"]
```

---

## 2. Modèle de Données, Unités & Résilience

### 2.1 Unité interne et conversions d'affichage
- **Unité de calcul interne** : tous les temps sont stockés et calculés en **secondes flottantes IEEE-754** (`number`). Aucune perte d'arrondi n'intervient entre moteurs.
- **Conversions d'affichage** (`src/engine/timeFormat.ts`) :
  - Secondes : `t` s
  - Centiminutes (BTE) : $\text{cmin} = \frac{t}{0.6} = t \times \frac{100}{60}$ ($1\ \text{cmin} = 0.6\ \text{s}$)
  - Horloge : `mm:ss.d`

### 2.2 Opérations interrompues / fragmentées (`segmentGroupId`)
Lorsqu'un opérateur commence une opération (ex. 20 s), effectue une autre tâche puis revient terminer la même opération (ex. 12 s), les segments liés par un même `segmentGroupId` sont automatiquement fusionnés par `collapseSegments` (`src/engine/statistics.ts`) en une seule occurrence logique avant calcul statistique :
- Durée brute logique : $D_{\text{logique}} = \sum_{k \in \text{groupe}} \max(0, t_{\text{fin},k} - t_{\text{début},k})$
- Durées explicites de Muda : sommées par tag et bornées par la durée de chaque segment.

### 2.3 Politique de résilience (`src/engine/sanitizer.ts`)
Tout fichier `.timestudy.json` importé ou relu depuis IndexedDB passe par `sanitizeProject` :
- Aucun `NaN`, `Infinity` ou valeur négative ne peut pénétrer les moteurs (`safe()`, `clamp()`).
- Les horodatages inversés (`endSec < startSec`) sont automatiquement permutés avec avertissement.
- Les références orphelines (station, opérateur, tag Muda, machine masquante, antécédent PERT inexistant ou auto-référent) sont nettoyées automatiquement.

---

## 3. Statistiques de Chronométrage, LRT & Pareto des Mudas

Implémentation : `src/engine/statistics.ts`.

### 3.1 Temps unitaire
Pour une observation valide (`!excluded`, $t_{\text{fin}} \ge t_{\text{début}}$) de taille de lot $B = \max(1, \text{batchSize})$ :
$$u_i = \frac{t_{\text{fin},i} - t_{\text{début},i}}{B}$$

### 3.2 Lowest Repeatable Time (LRT)
Contrairement à la moyenne qui intègre les aléas et gaspillages, le **LRT** (méthode Toyota / Lean) identifie le **temps de travail répétable minimal atteignable**.

Soit la liste triée par ordre croissant des $n$ temps unitaires $u_{(1)} \le u_{(2)} \le \dots \le u_{(n)}$, et les paramètres `tolerancePct` ($p$), `toleranceSec` ($\delta_s$), `minRepeats` ($m \ge 1$) :
1. Pour chaque candidat $a = u_{(i)}$ ($i = 1 \dots n$), on calcule la tolérance adaptative :
   $$\tau(a) = \max\!\left(\delta_s,\ a \cdot \frac{p}{100}\right)$$
2. On compte le nombre d'échantillons dans la fenêtre $[a,\ a + \tau(a)]$ :
   $$c(a) = \left|\{\, j \ge i \mid u_{(j)} \le a + \tau(a) + \varepsilon \,\}\right|$$
3. Le **LRT** est le plus petit $a$ tel que $c(a) \ge m$ (`lowRepeatability = false`).
4. **Règle de repli (*fallback*)** si aucun cluster n'atteint $m$ répétitions (`lowRepeatability = true`) :
   $$\text{LRT} = \begin{cases} u_{(2)} & \text{si } n \ge 2 \\ u_{(1)} & \text{si } n = 1 \\ 0 & \text{si } n = 0 \end{cases}$$
5. **Surcharge manuelle** : si `manualLrtOverrideSec` $\ge 0$ est défini sur l'opération, il prévaut sur le LRT calculé.

### 3.3 Dispersion, CV % & Pics inexpliqués
- **Moyenne** $\bar{u} = \frac{1}{n}\sum u_i$, **Médiane** (P50), **Écart-type échantillon** $s = \sqrt{\frac{1}{n-1}\sum (u_i - \bar{u})^2}$ ($0$ si $n < 2$).
- **Coefficient de Variation** :
  $$\text{CV}\% = \begin{cases} \frac{s}{\bar{u}} \times 100 & \text{si } \bar{u} > 0 \\ 0 & \text{sinon} \end{cases}$$
  Les opérations dont $\text{CV}\% > \text{cvWarningPct}$ (défaut `15 %`) sont signalées en alerte dans *Variations & Mudas*.
- **Excès moyen vs LRT** : $\overline{\Delta} = \frac{1}{n}\sum \max(0, u_i - \text{LRT})$.
- **Pic inexpliqué (*Unexplained Spike*)** : une observation est marquée inexpliquée si et seulement si elle n'a **aucun tag Muda** et :
  $$u_i > \text{LRT} \cdot \left(1 + \frac{\text{variationThresholdPct}}{100}\right) + \varepsilon \quad \text{et} \quad \Delta_i > \varepsilon$$

### 3.4 Attribution des pertes & Conservation du Pareto
Pour chaque observation $i$ d'excès $\Delta_i = \max(0, u_i - \text{LRT})$ :
- **Durée réelle de Muda explicite** (`mudaDurations[tagId]`) : si l'utilisateur saisit la durée réelle $d_{i,k}$ (ex. 3,5 s de recherche sur un cycle de 15 s, ou 100 % du cycle en rebut), la perte attribuée au tag $k$ vaut $\min(D_{\text{raw},i}, d_{i,k}) / B$.
- **Reste d'excès** : $\Delta_{\text{rem},i} = \max(0, \Delta_i - \sum_k d_{i,k}/B)$.
  - S'il existe des tags sans durée explicite, $\Delta_{\text{rem},i}$ est réparti équitablement entre eux.
  - Sinon, $\Delta_{\text{rem},i}$ est comptabilisé dans **Unexplained Variation**.
- **Invariant de conservation garanti** :
  $$\sum_{r \in \text{Pareto}} \text{lostSec}_r = \text{totalLostSec}$$

---

## 4. Temps de Référence, Jugement d'Allure & Majorations PFD

Implémentation : `src/engine/statistics.ts` (`manualStandardFactor`, `standardizeManualSec`, `referenceBaseSec`), configurable dans **⚙️ Methodology & Settings** (`project.methodology`).

### 4.1 Choix de la base de référence (`referenceBasis`)
Chaque opération cyclique dispose d'un temps brut de référence $T_{\text{ref}}$ choisi globalement parmi :
- `lrt` (défaut Lean/Toyota) : **Lowest Repeatable Time**
- `mean` (chronométrage classique BTE/ILO) : **Moyenne** $\bar{u}$
- `median` : **Médiane** (robuste aux valeurs aberrantes)
- `min` : **Minimum** observé

### 4.2 Temps Standard (Allure & Repos PFD)
Pour toute opération **manuelle** (`VA`, `NNVA`, `MUDA`, ou `off_cycle`) :
$$T_{\text{std}} = T_{\text{ref}} \times \left(\frac{\text{Rating}\%}{100}\right) \times \left(1 + \frac{\text{PFD}\%}{100}\right)$$
- **Hypothèse fondamentale (temps machine)** : pour toute opération de catégorie `MACHINE`, $T_{\text{std}} = T_{\text{ref}}$ — ni le jugement d'allure ni les majorations de fatigue opérateur ne s'appliquent à un cycle machine automatique.
- **Valeurs par défaut neutres** : $\text{Rating} = 100\%$ et $\text{PFD} = 0\%$ (multiplicateur $\times 1.000$), garantissant aucune distorsion implicite des temps mesurés.

### 4.3 Presets méthodologiques intégrés

| Preset | Base Réf. | Allure | PFD | Tol. LRT | Répét. min | Cycle Cible | Bandes Capacité | Alerte CV | Vitesse Marche |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Toyota / Lean LRT** | `LRT` | 100 % | 0 % | ±5 % / 0,3 s | 2 | 85 % Takt | ≤ 90 % / ≤ 100 % | 15 % | 1,20 m/s |
| **Classic Work Study (BTE / ILO)** | `Mean` | 100 % | +12 % | ±5 % / 0,5 s | 2 | 90 % Takt | ≤ 85 % / ≤ 95 % | 15 % | 1,25 m/s |
| **High-Volume / Strict** | `LRT` | 100 % | +5 % | ±3 % / 0,25 s | 3 | 80 % Takt | ≤ 85 % / ≤ 95 % | 10 % | 1,30 m/s |

---

## 5. Lots (Batch) & Amortissement des Tâches Hors-Cycle

Implémentation : `offCycleUnitSec` et `offCycleOccurrencesPerPiece` (`src/engine/statistics.ts`).

Pour une tâche hors-cycle de durée $D$ (durée manuelle prioritaire si renseignée, sinon LRT des observations vidéo) :

| Mode de fréquence | Temps amorti par pièce ($s/\text{pc}$) | Occurrences par pièce |
| --- | --- | --- |
| `every_x_pieces` (toutes les $X$ pièces) | $D / \max(1, X)$ | $1 / \max(1, X)$ |
| `per_changeover` (lot de taille $X$) | $D / \max(1, X)$ | $1 / \max(1, X)$ |
| `per_time_interval` (toutes les $I$ secondes) | $(D \times \text{Takt}) / \max(1, I)$ | $\text{Takt} / \max(1, I)$ |

---

## 6. Yamazumi, Équilibrage de Ligne & Simulation Kaizen

Implémentation : `src/engine/yamazumi.ts`.

### 6.1 Indicateurs d'équilibrage
Soient $N$ barres actives (hors colonne support *Off-Station*) de charges $L_1, \dots, L_N$ et le goulot $B = \max_j L_j$ :
- **Line Balance Efficiency (LBE)** :
  $$\text{LBE}\% = \frac{\sum_{j=1}^{N} L_j}{N \times B} \times 100$$
- **Effectif théorique (*Headcount*)** :
  $$H_{\text{brut}} = \frac{\sum T_{\text{manuel}}}{\text{Takt}}, \qquad H = \lceil H_{\text{brut}} \rceil$$

### 6.2 Règle de réduction `%` strictement sur la partie Muda / NVA (`computeOpKaizen`)
Afin de respecter la discipline Lean (on n'écourte pas arbitrairement la Valeur Ajoutée pure par un simple pourcentage) :
- **Opération `VA`** : le pourcentage `reductionPct[op]` et le simulateur global `mudaReductionPct[tag]` s'appliquent **uniquement à la variation / Muda** (`afterVariation`). Le temps VA de base (`afterBase`) reste intact (seul un `targetTime` explicite ou une action PDCA directe liée à l'opération peut modifier la base VA, ex. outillage/montage).
- **Opération `NNVA`, `MUDA` ou `off_cycle`** : la réduction porte sur l'intégralité de la durée non-VA.
- **Opération `MACHINE`** : non affectée par la réduction Muda `%` (modifiable uniquement via temps cible explicite ou PDCA directe).

### 6.3 Découpage en 2 tâches nommées (`KaizenSplit`)
Une opération peut être scindée en 2 sous-tâches nommées (`part1Name`, `part2Name`) avec répartition $f_2 \in [1\%, 99\%]$ affectée à une barre cible et $f_1 = 1 - f_2$ conservée sur la barre d'origine.

### 6.4 Temps masqué sur temps machine (`maskedByMachineOpId`)
Une opération manuelle cyclique marquée comme exécutée en **temps masqué** pendant une opération `MACHINE` $M$ de durée $T_M$ sur le même poste :
- **Vue Station (Yamazumi & SWCT)** : la charge masquée $T_{\text{mask}}$ ne s'ajoute pas au cycle poste tant que $\sum T_{\text{mask}} \le T_M$. Le cycle poste vaut $\max(T_M, \sum T_{\text{mask}})$ ; seul l'éventuel dépassement $\max(0, \sum T_{\text{mask}} - T_M)$ s'ajoute au cycle station.
- **Vue Opérateur** : la tâche reste intégralement comptabilisée dans la charge manuelle de l'opérateur (l'opérateur travaille effectivement pendant le cycle machine).

### 6.5 Duplication de poste en parallèle (`stationParallel[stationId] = N`)
Dupliquer un poste en $N \in \{1, 2, 3, 4\}$ postes identiques travaillant en parallèle avec une configuration d'opérations liée divise le temps de cycle effectif par pièce par $N$ :
$$T_{\text{eff}} = \frac{T_{\text{op}}}{N}$$
Cette division est propagée de façon cohérente dans **Yamazumi**, **Shojinka (`1 → N`)**, **Gantt SWCT**, **PERT**, **Mini-VSM** et **Capacité**.

---

## 7. Stations Partagées (« Baton Zones ») & Shojinka (`1 → N`)

### 7.1 Stations partagées — « Baton Zones » (`Station.sharedOperatorIds`)
Une station configurée avec $\ge 2$ opérateurs éligibles constitue une **zone de relais (Baton Zone)** où la tâche est réalisée par l'opérateur éligible ayant le plus de temps disponible.
- **Algorithme `autoBalanceSharedZones`** (`src/engine/yamazumi.ts`) :
  1. Calcule la charge fixe de chaque opérateur sur les tâches non partagées.
  2. Parcourt les tâches des stations partagées dans **l'ordre topologique PERT**.
  3. Pour chaque tâche $op$, détermine le rang minimal autorisé $\text{minRank} = \max\{\text{rank}(\text{opérateur}(p))\}$ sur tous les antécédents $p$ **non découplés par un buffer WIP**.
  4. Affecte $op$ à l'opérateur éligible de rang $\ge \text{minRank}$ ayant la charge cumulée la plus faible.
  - **Propriété garantie** : aucune violation de précédence PERT n'est introduite par l'auto-équilibrage.

### 7.2 Scénarios modulables Shojinka (`generateStaffingScenarios`)
Pour chaque effectif $k = 1 \dots N_{\max}$, les opérations (triées en **ordre topologique PERT** et pondérées par leurs temps Kaizen Futurs divisés par `stationParallel`) sont partitionnées en $k$ blocs contigus minimisant le goulot maximal via **programmation dynamique exacte** ($O(k \cdot n^2)$) :
$$\text{dp}[g][i] = \min_{0 \le j < i} \max\!\Big(\text{dp}[g-1][j],\ \sum_{r=j}^{i-1} w_r\Big)$$
Le Takt cible de chaque scénario est initialisé à $\lceil B_k \times 10 \rceil / 10$ et reste librement éditable.

---

## 8. Diagramme PERT / CPM, Blocage & Levée par Buffer WIP

Implémentation : `src/engine/pert.ts`.

### 8.1 Graphe d'antériorité (DAG) & prévention de cycle
Chaque opération cyclique peut déclarer une liste `predecessorIds` ($A \to B$ signifiant « $B$ ne peut pas démarrer avant la fin de $A$ »). Avant tout ajout d'arête $A \to B$, un parcours en profondeur (`wouldCreateCycle`) vérifie que $B$ n'est pas déjà un ancêtre de $A$.

### 8.2 Calcul CPM (Passes Avant / Arrière)
Sur l'ordre topologique de Kahn (`topologicalSortOps`) :
- **Passe avant** (dates au plus tôt) :
  $$\text{ES}(v) = \max_{u \in \text{Pred}(v)} \text{EF}(u) \quad (0 \text{ si sans antécédent}), \qquad \text{EF}(v) = \text{ES}(v) + d(v)$$
- **Durée du projet (Chemin Critique)** : $D_{\text{CP}} = \max_v \text{EF}(v)$.
- **Passe arrière** (dates au plus tard) :
  $$\text{LF}(u) = \min_{v \in \text{Succ}(u)} \text{LS}(v) \quad (D_{\text{CP}} \text{ si sans successeur}), \qquad \text{LS}(u) = \text{LF}(u) - d(u)$$
- **Marge totale (*Slack*) & Criticité** :
  $$\text{Slack}(v) = \text{LS}(v) - \text{ES}(v), \qquad \text{Critique}(v) \iff \text{Slack}(v) \le 10^{-4}\ \text{s}$$

### 8.3 Levée automatique du blocage par Buffer WIP (`isDecoupledByBuffer`)
En **flux pièce-à-pièce strict**, $B$ doit attendre la fin de $A$. En revanche, si un **buffer WIP actif** (`wipAvg > 0`) est placé immédiatement après $A$ (`afterOperationId === A`) ou entre la station de $A$ et celle de $B$ (`fromStationId === st(A)` et `toStationId === st(B)`), l'opérateur aval traite en régime établi la pièce $N-1$ stockée dans le buffer pendant que l'opérateur amont traite la pièce $N$ :
- Le blocage temps réel dans le **Gantt SWCT** est **levé** (badge `[📦 Buffer]`).
- L'alerte de violation dans **Yamazumi** est **levée** sur ce lien.
- Dans l'onglet **PERT**, l'utilisateur peut basculer instantanément entre la vue **Logical (1-piece)** (blocage strict) et **Buffered (lift WIP block)** (régime établi avec buffers).

---

## 9. Gantt Observé & Tableau de Combinaison de Travail Standard (SWCT)

Implémentation : `src/engine/gantt.ts`.
- **Gantt Observé (A)** : partitionnement glouton en sous-pistes (`packRows`) sans recouvrement, calcul du temps occupé fusionné (`mergedBusy`) et glisser-déposer temporel avec Undo/Redo.
- **SWCT Standard (B)** : parcourt les opérations en ordre topologique PERT, utilise `computeOpKaizen` en mode Simulation (incluant PDCA, Muda Sim, Allure/PFD, parallélisme `×N`), positionne les opérations `MACHINE` et manuelles masquées en parallèle, et insère une barre d'attente ambre `⏳ Wait` de durée $\max(0, \text{predReady} - \text{clock})$ pour tout antécédent PERT non découplé par un buffer WIP.

---

## 10. Diagramme Spaghetti, Routage A* & Temps de Marche

Implémentation : `src/engine/spaghetti.ts`.
- **Grille d'atelier** : cellules carrées de côté $c = 0.25\ \text{m}$ (métrique) ou $c = 0.3048\ \text{m}$ (impérial 1 ft).
- **Routage en allées (A\*)** : recherche du plus court chemin orthogonal (4-connexité) entre les cellules d'accès (`top / bottom / left / right / center`) des blocs stations/emplacements en contournant les obstacles, avec heuristique admissible de Manhattan $h(p, g) = |x_p - x_g| + |y_p - y_g|$.
- **Routage ligne droite** : distance euclidienne $d = c \cdot \sqrt{\Delta x^2 + \Delta y^2}$.
- **Trajets hors-cycle** : aller-retour (`origine → destination → origine`) pondéré par `occurrencesPerPiece`.
- **Conversion en temps de marche** (vitesse configurable `walkingSpeedMps`, défaut $1.2\ \text{m/s} \approx 4.32\ \text{km/h}$) :
  $$t_{\text{marche/pc}} = \frac{d_{\text{total/pc}}}{v_{\text{marche}}}, \qquad t_{\text{marche/shift}} = \frac{d_{\text{shift}}}{v_{\text{marche}}}$$

---

## 11. Mini-VSM, Encours (WIP) & Loi de Little

Implémentation : `src/engine/vsm.ts`.
- **Boîtes processus** : regroupement séquentiel des opérations cycliques par couple `(station, opérateur)`, coupé à chaque emplacement de buffer WIP.
- **Loi de Little** : pour chaque buffer de stock moyen $\text{WIP}_{\text{avg}}$ et une cadence $P \in \{\text{Takt},\ \text{Bottleneck}\}$ :
  $$T_{\text{attente}} = \text{WIP}_{\text{avg}} \times P$$
- **Lead Time & Process Cycle Efficiency (PCE)** :
  $$\text{Lead Time} = \sum T_{\text{process}} + \sum T_{\text{attente}}, \qquad \text{PCE}\% = \min\!\left(100,\ \frac{\sum T_{\text{VA}}}{\text{Lead Time}} \times 100\right)$$
- **Scénarios What-If automatiques** : réduction de 50 % du WIP et flux pièce-à-pièce (*One-Piece Flow*, $\text{WIP} \le 1$).

---

## 12. Takt Time, TRS/OEE & Capacitaire Modulable par Shift

Implémentation : `src/engine/capacity.ts`.

### 12.1 Takt Time & Temps Net d'Ouverture
$$T_{\text{net/shift}} = \max(0,\ \text{shiftGrossMin} - \text{plannedBreaksMin}) \times 60$$
- Mode **calculé** : $\text{Takt} = \frac{T_{\text{net/shift}}}{\text{Demande par shift}}$ (avec conversion automatique depuis demande par shift, jour, semaine ou année selon le régime actif).
- **Cycle cible** : $T_{\text{cible}} = \text{Takt} \times \frac{\text{targetCyclePct}}{100}$.

### 12.2 Extrapolation multi-équipes (`1×8` à `5×8`)
Pour un cycle goulot $C > 0$ et un facteur $\text{OEE} = \text{clamp}(\text{oeePct}, 0, 100) / 100$ :
$$\text{Pcs/shift}_{\text{net}} = \frac{T_{\text{net/shift}}}{C} \times \text{OEE}, \qquad \text{Pcs/semaine}_{\text{net}} = \text{Pcs/shift}_{\text{net}} \times \text{shiftsPerWeek}$$
$$\text{Pcs/an}_{\text{net}} = \text{Pcs/semaine}_{\text{net}} \times \text{workingWeeksPerYear}, \qquad \text{Util.}\% = \frac{\text{Demande/semaine}}{\text{Pcs/semaine}_{\text{net}}} \times 100$$

### 12.3 Modulation par shift (`computeShiftModulatedCapacity`)
Pour un régime comportant $S$ shifts par jour (ex. Matin / Après-midi / Nuit en `3×8`), chaque shift $k \in \{1 \dots S\}$ peut exécuter un **scénario Yamazumi distinct** (effectif $H_k$, cycle goulot $C_k$) :
$$\text{Pcs/jour}_{\text{net}} = \sum_{k=1}^{S} \frac{T_{\text{net/shift}}}{C_k} \times \text{OEE}, \qquad \text{Ops/jour} = \sum_{k=1}^{S} H_k$$
$$\text{Pcs/semaine}_{\text{net}} = \text{Pcs/jour}_{\text{net}} \times \frac{\text{shiftsPerWeek}}{S}$$

### 12.4 Bandes de statut configurables
- **Meets demand** (vert) : $\text{Util.}\% \le \text{capacityMeetsPct}$ (défaut `90 %`)
- **Near limit** (ambre) : $\text{capacityMeetsPct} < \text{Util.}\% \le \text{capacityNearPct}$ (défaut `100 %`)
- **Over capacity** (rouge) : $\text{Util.}\% > \text{capacityNearPct}$
- **n/a** : lorsque $C \le 0$ ou $\text{Pcs/semaine}_{\text{net}} \le 0$ (affiché `—`).

---

## 13. Hypothèses Fondamentales, Limites & Domaine de Validité

| Domaine | Hypothèse retenue | Limite / Précaution d'usage |
| --- | --- | --- |
| **Chronométrage** | Durées indépendantes et stationnaires au sein d'une étude ; 1 vidéo = repère temporel continu. | Les effets d'apprentissage sur très longues séries ne sont pas modélisés par courbe de Wright. |
| **Allure & PFD** | Facteur multiplicatif uniforme global sur toutes les tâches manuelles ; exclu des temps `MACHINE`. | Pour des postes à pénibilité très hétérogène, ajuster le temps cible ou une action PDCA par opération. |
| **Temps masqué** | Une tâche manuelle masquée démarre au début du temps machine associé et absorbe jusqu'à $T_M$. | Ne modélise pas les micro-synchronisations internes au milieu d'un cycle automate (ex. chargement à $t = 40\%$ du cycle). |
| **Postes parallèles (`×N`)** | $N$ postes identiques parfaitement symétriques (cadence divisée par $N$). | Ne modélise pas la perte d'équilibrage si les $N$ postes ont des machines de vitesses différentes. |
| **PERT & Buffers** | Un buffer de $\text{WIP}_{\text{avg}} > 0$ suffit à découpler le régime établi entre $A$ et $B$. | En phase de démarrage/vidange de ligne (*transient*), le flux reste soumis au PERT logique 1-pièce. |
| **Spaghetti A\*** | Déplacement orthogonal 4-directions à vitesse constante `walkingSpeedMps`. | Les virages, accélérations et encombrements dynamiques entre opérateurs ne sont pas simulés. |
| **Capacitaire** | TRS/OEE synthétique unique appliqué uniformément aux shifts. | Les pertes de changement de série (SMED) spécifiques par référence doivent être intégrées via l'OEE ou les tâches hors-cycle `per_changeover`. |
| **Confidentialité / Stockage** | 100 % navigateur (IndexedDB + File System Access API Chrome/Edge). | Les vidéos ne sont jamais dupliquées dans le JSON (seul le nom de fichier est référencé ; reconnexion locale en 1 clic). |

---

## 14. Protocole de Validation, Simulations & Métriques de Fiabilité

L'application est validée à chaque commit via GitHub Actions (CI + Déploiement GitHub Pages) et une batterie multi-niveaux :

1. **Tests unitaires & composants (`vitest` — 10 suites, 128 tests)** :
   - Statistiques, LRT, Pareto, segments fragmentés, Allure/PFD (`statistics.test.ts`).
   - Yamazumi, Kaizen Muda-only `%`, Splits, Masqué, Parallèle `×N`, Shojinka (`yamazumi_gantt.test.ts`).
   - PERT/CPM, détection de cycles, blocage SWCT + levée par buffer WIP, Baton Zones (`pert.test.ts`).
   - Spaghetti A\*, Mini-VSM & Loi de Little (`spaghetti_vsm.test.ts`).
   - Takt & Capacitaire multi-shifts modulable (`capacity.test.ts`).
   - Export Excel 10 feuilles, Import matrice `.xlsx/.csv`, Autosave dossier (`export_storage.test.ts`, `matrixImport.test.ts`).
   - Workflows React complets Phase 1 & Phase 2 (`workflows.test.tsx`).
2. **Simulations Monte Carlo & Stress Tests (`robustness.test.ts`, `audit_simulations.test.ts`)** :
   - **1 050+ usines aléatoires** simulées sur l'ensemble des moteurs : 0 crash, 0 `NaN`/`Infinity`, conservation exacte du Pareto, $\text{LBE} \in [0, 100\%]$, $\text{PCE} \in [0, 100\%]$, $\text{Slack} \ge 0$.
   - **Torture test JSON corrompu** : boucles PERT `A ↔ B`, valeurs négatives/`NaN`/`Infinity`, références fantômes.
   - **Benchmark haute charge** : 40 opérations × 25 cycles (**1 000 observations**) exécutées sur tout le pipeline Phase 2 en **$< 500\ \text{ms}$**.
3. **Tests E2E & Audit graphique en navigateur réel (`scripts/e2e-verify.mjs`)** :
   - **12 parcours complets** + **11 parcours d'audit GUI** en mode clair, mode sombre et projet vierge sous Chromium : 0 erreur console/page/réseau, 0 débordement horizontal, export `.xlsx` 10 feuilles vérifié.
