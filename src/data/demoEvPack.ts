import type {
  ErgoAssessment,
  LayoutBlock,
  Observation,
  Operation,
  PdcaAction,
  Project,
  WipBuffer,
} from '../types/domain';
import { SCHEMA_VERSION } from '../types/domain';
import {
  BUILTIN_MUDA,
  defaultGovernance,
  defaultKaizen,
  defaultLrt,
  defaultMethodology,
  defaultTakt,
} from './defaults';
import { analyze } from '../engine/statistics';
import { computeCapacity, computeTakt } from '../engine/capacity';
import { computeSpaghetti } from '../engine/spaghetti';
import { addWaterSpider, autoBalanceRpw, computeSimulatedPareto, computeYamazumi } from '../engine/yamazumi';
import { computeReba } from '../engine/ergonomics';
import { computePert } from '../engine/pert';

export const DEMO_B_PROJECT_ID = 'demo-ev-pack-400v';
export const DEMO_B_VIDEO_ID = 'ev-vid1';
export const DEMO_B_LIVE_ID = 'ev-live1';

/**
 * Industrial Showcase Scenario ("Demo B"):
 * "Ligne EV-Pack Module 400V — Usine Lyon-Vénissieux"
 *
 * Pre-configured automotive battery module line with:
 * - 3 stations (incl. fixed Class-4 laser welding monument & masked operator work)
 * - 3 operators + 2 logistics zones + central Pilier/Armoire TGBT A* obstacle
 * - 19 operations (12 cyclic with PERT precedence & REBA 22 kg posture, 2 periodic off-cycle,
 *   5 SMED changeover tasks mixing measured Video/Live recordings and initial estimates)
 * - 63 timestamped observations across 5 cycles + Video & Live SMED sessions
 * - 60 kWh / 82 kWh Mixed-Model variants, overflowing WIP buffers, French TWI SOP sheets
 * - Pre-seeded 11-card PDCA portfolio spanning 8 Lean modules (ROI: 78,033 EUR/yr),
 *   loaded initially in Measured Baseline mode so users can inspect T0 and toggle Simulation (T1).
 */
export function buildDemoProjectB(opts: { withKaizen?: boolean } = {}): Project {
  const stations = [
    { id: 'ev-st1', name: 'ST1 Pré-assemblage Cellules', code: 'ST1', color: '#1746a2', order: 1 },
    { id: 'ev-st2', name: 'ST2 Soudage Laser Busbar', code: 'ST2', color: '#0369a1', order: 2 },
    { id: 'ev-st3', name: 'ST3 Test HV & Étanchéité', code: 'ST3', color: '#6d28d9', order: 3 },
  ];

  const operators = [
    { id: 'ev-op1', name: 'M. Laurent', code: 'OP1', color: '#1746a2', role: 'line' as const, defaultStationId: 'ev-st1' },
    { id: 'ev-op2', name: 'S. Benali', code: 'OP2', color: '#c81e1e', role: 'line' as const, defaultStationId: 'ev-st2' },
    { id: 'ev-op3', name: 'C. Moreau', code: 'OP3', color: '#0d7f4d', role: 'line' as const, defaultStationId: 'ev-st3' },
  ];

  const locations = [
    { id: 'ev-l1', name: 'Rack Cellules A1', code: 'RK-A', kind: 'rack' as const, isOffProcess: false, color: '#0d7f4d' },
    { id: 'ev-l2', name: 'Magasin Busbars', code: 'MAG-B', kind: 'supermarket' as const, isOffProcess: true, color: '#b45309' },
  ];

  const heavyErgo: ErgoAssessment = {
    trunk: 4,
    neck: 2,
    legs: 2,
    force: 3,
    upperArm: 3,
    lowerArm: 2,
    wrist: 2,
    coupling: 2,
    activity: 1,
    note: 'Prise bac 22 kg — installer manipulateur zéro-gravité',
  };

  const moderateErgo: ErgoAssessment = {
    trunk: 2,
    neck: 2,
    legs: 1,
    force: 1,
    upperArm: 2,
    lowerArm: 1,
    wrist: 2,
    coupling: 1,
    activity: 0,
    note: 'Posture debout avec extension avant modérée',
  };

  const lightErgo: ErgoAssessment = {
    trunk: 1,
    neck: 1,
    legs: 1,
    force: 0,
    upperArm: 2,
    lowerArm: 1,
    wrist: 1,
    coupling: 0,
    activity: 0,
    note: 'Posture neutre dans la zone de confort',
  };

  const operations: Operation[] = [
    // ST1 / OP1 (~178s)
    {
      id: 'o1',
      sequenceOrder: 1,
      name: 'Chargement Module 400V (22 kg)',
      code: 'OP01',
      scope: 'cyclic',
      category: 'NNVA',
      batchMode: 'one_piece',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st1',
      defaultOperatorId: 'ev-op1',
      defaultLocationId: 'ev-l1',
      defaultMudaTagIds: [],
      kaizenNote: 'Charge 22 kg (REBA élevé) — manipulable à 2 opérateurs ou potence',
      ergo: heavyErgo,
      sop: {
        keyPoints: 'Saisir le bac cellules par les 2 poignées latérales, poser sur les pions d’indexage ST1.',
        reasons: 'Éviter tout pincement des faisceaux NTC et limiter la flexion lombaire.',
        safetyNotes: 'Gants diélectriques classe 00 + chaussures S3 obligatoires (charge 22 kg).',
        qualityCheck: 'Vérifier planéité du bac sur les 4 appuis (< 0,5 mm).',
        toolsAndParts: 'Bac cellules 400V, berceau d’indexage ST1',
      },
    },
    {
      id: 'o2',
      sequenceOrder: 2,
      name: 'Insertion séparateurs diélectriques',
      code: 'OP02',
      scope: 'cyclic',
      category: 'VA',
      batchMode: 'one_piece',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st1',
      defaultOperatorId: 'ev-op1',
      defaultMudaTagIds: [],
      kaizenNote: '',
    },
    {
      id: 'o3',
      sequenceOrder: 3,
      name: 'Compression pack & goupillage',
      code: 'OP03',
      scope: 'cyclic',
      category: 'VA',
      batchMode: 'one_piece',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st1',
      defaultOperatorId: 'ev-op1',
      defaultMudaTagIds: [],
      kaizenNote: '',
      predecessorIds: ['o1', 'o2'],
      ergo: lightErgo,
      sop: {
        keyPoints: 'Mettre en butée la presse pneumatique et verrouiller les 2 goupilles ¼ de tour.',
        reasons: 'Maintenir la précontrainte nominale des cellules pendant le soudage laser.',
        safetyNotes: 'Commande bimanuelle anti-écrasement active.',
        qualityCheck: 'Contrôle visuel affleurement goupilles (repère vert visible).',
        toolsAndParts: 'Presse ST1, goupilles acier trempé (x2)',
      },
    },
    {
      id: 'o4',
      sequenceOrder: 4,
      name: 'Ébavurage manuel brides',
      code: 'OP04',
      scope: 'cyclic',
      category: 'MUDA',
      batchMode: 'one_piece',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st1',
      defaultOperatorId: 'ev-op1',
      defaultMudaTagIds: ['muda-defects'],
      kaizenNote: 'Bavure moulage carter — action qualité fournisseur',
    },
    // ST2 / OP2 — Bottleneck (~214s > 192.86s Takt)
    {
      id: 'o5',
      sequenceOrder: 5,
      name: 'Positionnement collecteur Busbar',
      code: 'OP05',
      scope: 'cyclic',
      category: 'VA',
      batchMode: 'one_piece',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st2',
      defaultOperatorId: 'ev-op2',
      defaultLocationId: 'ev-l2',
      defaultMudaTagIds: [],
      kaizenNote: '',
      predecessorIds: ['o3'],
      ergo: moderateErgo,
      sop: {
        keyPoints: 'Prélever le collecteur cuivre/alu depuis MAG-B et engager les 24 plots sur les bornes.',
        reasons: 'Garantir un jeu nul avant soudage laser Busbar.',
        safetyNotes: 'Port des lunettes laser OD7+ dans le périmètre ST2.',
        qualityCheck: 'Jeu plot/borne <= 0,1 mm vérifié par jauge passe/ne-passe-pas.',
        toolsAndParts: 'Collecteur Busbar (60 ou 82 kWh), jauge 0,1 mm',
      },
    },
    {
      id: 'o6',
      sequenceOrder: 6,
      name: 'Aller-retour outil serrage & recherche gabarit',
      code: 'OP06',
      scope: 'cyclic',
      category: 'MUDA',
      batchMode: 'one_piece',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st2',
      defaultOperatorId: 'ev-op2',
      defaultLocationId: 'ev-l2',
      defaultMudaTagIds: ['muda-motion'],
      kaizenNote: 'Marche vers servante et contournement armoire TGBT',
    },
    {
      id: 'o7',
      sequenceOrder: 7,
      name: 'Soudage Laser 24 points Busbar',
      code: 'OP07',
      scope: 'cyclic',
      category: 'MACHINE',
      batchMode: 'one_piece',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st2',
      defaultOperatorId: 'ev-op2',
      defaultMudaTagIds: [],
      kaizenNote: 'Monument fixe cellule laser classe 4',
      fixedStation: true,
      predecessorIds: ['o5'],
      sop: {
        keyPoints: 'Fermer l’enceinte classe 4, sélectionner recette P60/P82 et lancer cycle automatique.',
        reasons: 'Cycle laser masqué pendant la préparation BDU.',
        safetyNotes: 'Interlock porte enceinte contrôlé avant départ cycle.',
        qualityCheck: 'Traçabilité puissance/énergie validée OK sur écran IHM.',
        toolsAndParts: 'Cellule Soudage Laser 4 kW',
      },
    },
    {
      id: 'o8',
      sequenceOrder: 8,
      name: 'Serrage couple BDU & capteur NTC',
      code: 'OP08',
      scope: 'cyclic',
      category: 'VA',
      batchMode: 'one_piece',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st2',
      defaultOperatorId: 'ev-op2',
      defaultMudaTagIds: [],
      kaizenNote: 'Réalisé en temps masqué pendant le cycle laser OP07',
      maskedByMachineOpId: 'o7',
      sop: {
        keyPoints: 'Visser les 4 bornes BDU à la visseuse asservie (12 N·m) et clipser la sonde NTC.',
        reasons: 'Éviter tout échauffement de jonction HV en usage véhicule.',
        safetyNotes: 'Visseuse isolée 1000 V (IEC 60900).',
        qualityCheck: 'Validation couple + angle OK par automate (LED verte).',
        toolsAndParts: 'Visseuse asservie 12 N·m, carte BDU, capteur NTC',
      },
    },
    {
      id: 'o9',
      sequenceOrder: 9,
      name: 'Nettoyage optique & soufflage scories',
      code: 'OP09',
      scope: 'cyclic',
      category: 'NNVA',
      batchMode: 'one_piece',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st2',
      defaultOperatorId: 'ev-op2',
      defaultMudaTagIds: [],
      kaizenNote: '',
      predecessorIds: ['o7'],
    },
    // ST3 / OP3 (~152s)
    {
      id: 'o10',
      sequenceOrder: 10,
      name: 'Pose couvercle & joint EPDM',
      code: 'OP10',
      scope: 'cyclic',
      category: 'VA',
      batchMode: 'one_piece',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st3',
      defaultOperatorId: 'ev-op3',
      defaultMudaTagIds: [],
      kaizenNote: '',
      predecessorIds: ['o9'],
      ergo: lightErgo,
    },
    {
      id: 'o11',
      sequenceOrder: 11,
      name: 'Test Diélectrique HV & Hélium',
      code: 'OP11',
      scope: 'cyclic',
      category: 'VA',
      batchMode: 'one_piece',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st3',
      defaultOperatorId: 'ev-op3',
      defaultMudaTagIds: [],
      kaizenNote: '',
      predecessorIds: ['o10'],
      sop: {
        keyPoints: 'Connecter les pointes HV et la cloche d’étanchéité Hélium, lancer la séquence auto.',
        reasons: 'Certifier l’isolement 2,5 kV DC et l’étanchéité IP67 avant expédition.',
        safetyNotes: 'Zone balisée Haute Tension : ne jamais franchir la barrière immatérielle.',
        qualityCheck: 'Résistance isolement >= 500 MOhm ; fuite He <= 1e-4 mbar·L/s.',
        toolsAndParts: 'Banc test diélectrique 2,5 kV + spectromètre Hélium',
      },
    },
    {
      id: 'o12',
      sequenceOrder: 12,
      name: 'Étiquetage traçabilité MES & palettisation',
      code: 'OP12',
      scope: 'cyclic',
      category: 'NNVA',
      batchMode: 'one_piece',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st3',
      defaultOperatorId: 'ev-op3',
      defaultMudaTagIds: [],
      kaizenNote: '',
      predecessorIds: ['o11'],
    },
    // Off-cycle logistics (Water Spider candidates)
    {
      id: 'off1',
      sequenceOrder: 13,
      name: 'Réapprovisionnement Bacs Cellules',
      code: 'OFF1',
      scope: 'off_cycle',
      category: 'NNVA',
      batchMode: 'periodic',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st2',
      defaultOperatorId: 'ev-op2',
      defaultLocationId: 'ev-l1',
      defaultMudaTagIds: [],
      kaizenNote: 'Déplacer vers Water Spider (tournée petit train)',
      frequencyConfig: {
        mode: 'every_x_pieces',
        piecesInterval: 20,
        timeIntervalSec: 3600,
        manualDurationSec: 260,
        originStationId: 'ev-st2',
      },
    },
    {
      id: 'off2',
      sequenceOrder: 14,
      name: 'Évacuation Emballages & Contrôle 1ère pièce',
      code: 'OFF2',
      scope: 'off_cycle',
      category: 'NNVA',
      batchMode: 'periodic',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st2',
      defaultOperatorId: 'ev-op2',
      defaultMudaTagIds: [],
      kaizenNote: 'Déplacer vers Water Spider',
      frequencyConfig: {
        mode: 'every_x_pieces',
        piecesInterval: 25,
        timeIntervalSec: 3600,
        manualDurationSec: 175,
        originStationId: 'ev-st2',
      },
    },
    // 5 SMED Changeover tasks (mix of measured Video/Live recordings + initial estimates)
    {
      id: 'sm1',
      sequenceOrder: 15,
      name: 'Déverrouillage gabarit Laser 60→82 kWh',
      code: 'SM1',
      scope: 'off_cycle',
      category: 'NNVA',
      batchMode: 'periodic',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st2',
      defaultOperatorId: 'ev-op2',
      defaultMudaTagIds: [],
      kaizenNote: 'Remplacer vis CHc par brides ¼ de tour (Pit-Crew Crew 2)',
      smedType: 'internal',
      smedCrewIndex: 1,
      frequencyConfig: { mode: 'per_changeover', piecesInterval: 140, timeIntervalSec: 7200 },
    },
    {
      id: 'sm2',
      sequenceOrder: 16,
      name: 'Changement nez buse & gaz Argon',
      code: 'SM2',
      scope: 'off_cycle',
      category: 'NNVA',
      batchMode: 'periodic',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st2',
      defaultOperatorId: 'ev-op2',
      defaultMudaTagIds: [],
      kaizenNote: 'Raccord rapide Staübli sans outil (Pit-Crew Crew 2)',
      smedType: 'internal',
      smedCrewIndex: 1,
      frequencyConfig: { mode: 'per_changeover', piecesInterval: 140, timeIntervalSec: 7200 },
    },
    {
      id: 'sm3',
      sequenceOrder: 17,
      name: 'Calibration Z zéro optique Laser',
      code: 'SM3',
      scope: 'off_cycle',
      category: 'NNVA',
      batchMode: 'periodic',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st2',
      defaultOperatorId: 'ev-op2',
      defaultMudaTagIds: [],
      kaizenNote: 'Preset programme IHM & butées fixes (−30 %)',
      smedType: 'internal',
      smedCrewIndex: 1,
      frequencyConfig: { mode: 'per_changeover', piecesInterval: 140, timeIntervalSec: 7200 },
    },
    {
      id: 'sm4',
      sequenceOrder: 18,
      name: 'Préchauffage & kit outillage 82 kWh',
      code: 'SM4',
      scope: 'off_cycle',
      category: 'NNVA',
      batchMode: 'periodic',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st1',
      defaultOperatorId: 'ev-op1',
      defaultMudaTagIds: [],
      kaizenNote: 'Externaliser sur chariot chauffant en temps masqué (IED → OED)',
      smedType: 'internal',
      smedCrewIndex: 1,
      frequencyConfig: { mode: 'per_changeover', piecesInterval: 140, timeIntervalSec: 7200, manualDurationSec: 210 },
    },
    {
      id: 'sm5',
      sequenceOrder: 19,
      name: 'Contrôle dimensionnel 1er module série',
      code: 'SM5',
      scope: 'off_cycle',
      category: 'NNVA',
      batchMode: 'periodic',
      defaultBatchSize: 1,
      defaultStationId: 'ev-st3',
      defaultOperatorId: 'ev-op3',
      defaultMudaTagIds: [],
      kaizenNote: 'Poka-Yoke gabarit go/no-go',
      smedType: 'internal',
      smedCrewIndex: 1,
      frequencyConfig: { mode: 'per_changeover', piecesInterval: 140, timeIntervalSec: 7200, manualDurationSec: 170 },
    },
  ];

  const durations: Record<string, number> = {
    o1: 52, o2: 58, o3: 46, o4: 24,
    o5: 62, o6: 34, o7: 44, o8: 40, o9: 38,
    o10: 54, o11: 60, o12: 38,
  };

  const observations: Observation[] = [];
  let t = 5;
  for (let cyc = 0; cyc < 5; cyc++) {
    for (const op of operations.slice(0, 12)) {
      const base = durations[op.id]!;
      const jitter = cyc === 3 && op.id === 'o6' ? 14 : (cyc % 2 === 0 ? 1.2 : -0.8);
      const d = +(base + jitter).toFixed(1);
      observations.push({
        id: `obs-${op.id}-${cyc}`,
        videoId: DEMO_B_VIDEO_ID,
        operationId: op.id,
        operatorId: op.defaultOperatorId!,
        stationId: op.defaultStationId,
        locationId: op.defaultLocationId,
        startSec: +t.toFixed(1),
        endSec: +(t + d).toFixed(1),
        batchMode: 'one_piece',
        batchSize: 1,
        excluded: false,
        mudaTagIds: op.category === 'MUDA' ? (op.defaultMudaTagIds.length ? [...op.defaultMudaTagIds] : ['muda-motion']) : [],
        ...(op.id === 'o6'
          ? { mudaDurations: { 'muda-motion': +(d * 0.7).toFixed(2) } }
          : op.id === 'o4'
            ? { mudaDurations: { 'muda-defects': +(d * 0.8).toFixed(2) } }
            : {}),
        cycleIndex: cyc,
        kaizenNote: cyc === 3 && op.id === 'o6' ? 'Déplacement bloqué par chariot TGBT' : '',
      });
      t = +(t + d + 0.5).toFixed(1);
    }
  }

  // Real measured Video + Live observations for SM1..SM3
  observations.push(
    {
      id: 'obs-sm1-1',
      videoId: DEMO_B_VIDEO_ID,
      operationId: 'sm1',
      operatorId: 'ev-op2',
      stationId: 'ev-st2',
      startSec: 3200,
      endSec: 3420,
      batchMode: 'periodic',
      batchSize: 1,
      excluded: false,
      mudaTagIds: [],
      kaizenNote: 'Vidéo changement bridage',
    },
    {
      id: 'obs-sm2-1',
      videoId: DEMO_B_LIVE_ID,
      operationId: 'sm2',
      operatorId: 'ev-op2',
      stationId: 'ev-st2',
      startSec: 10,
      endSec: 195,
      batchMode: 'periodic',
      batchSize: 1,
      excluded: false,
      mudaTagIds: [],
      kaizenNote: 'Chrono live terrain',
    },
    {
      id: 'obs-sm3-1',
      videoId: DEMO_B_LIVE_ID,
      operationId: 'sm3',
      operatorId: 'ev-op2',
      stationId: 'ev-st2',
      startSec: 205,
      endSec: 340,
      batchMode: 'periodic',
      batchSize: 1,
      excluded: false,
      mudaTagIds: [],
      kaizenNote: 'Chrono live calibration',
    },
  );

  const buffers: WipBuffer[] = [
    {
      id: 'buf1',
      name: 'Tampon Cellules ST1→ST2',
      fromStationId: 'ev-st1',
      toStationId: 'ev-st2',
      wipMin: 20,
      wipAvg: 42,
      wipMax: 60,
      maxCapacity: 20,
      transferBatchSize: 5,
      note: 'Saturation chariot — réduire au cap Kanban 20 pcs',
    },
    {
      id: 'buf2',
      name: 'Tampon Busbar ST2→ST3',
      fromStationId: 'ev-st2',
      toStationId: 'ev-st3',
      wipMin: 8,
      wipAvg: 12,
      wipMax: 16,
      maxCapacity: 18,
      transferBatchSize: 2,
      note: 'Flux normal',
    },
  ];

  const blocks: LayoutBlock[] = [
    { id: 'blk-st1', type: 'station', refId: 'ev-st1', label: 'ST1 Pré-ass.', x: 4, y: 4, width: 8, height: 6, color: '#1746a2', accessSide: 'bottom' },
    { id: 'blk-st2', type: 'station', refId: 'ev-st2', label: 'ST2 Laser', x: 34, y: 4, width: 8, height: 6, color: '#0369a1', accessSide: 'bottom' },
    { id: 'blk-st3', type: 'station', refId: 'ev-st3', label: 'ST3 Test HV', x: 34, y: 18, width: 8, height: 6, color: '#6d28d9', accessSide: 'top' },
    { id: 'blk-lk', type: 'location', refId: 'ev-l1', label: 'Rack Cellules', x: 4, y: 18, width: 8, height: 6, color: '#0d7f4d', accessSide: 'top' },
    { id: 'blk-lb', type: 'location', refId: 'ev-l2', label: 'Magasin Busbar', x: 22, y: 20, width: 8, height: 4, color: '#b45309', accessSide: 'top' },
    { id: 'blk-obs', type: 'obstacle', label: 'Pilier + Armoire TGBT', x: 18, y: 8, width: 10, height: 10, color: '#57534e', accessSide: 'bottom' },
  ];

  const baseProject: Project = {
    id: DEMO_B_PROJECT_ID,
    name: 'Demo B · EV-Pack Module 400V — Usine Lyon-Vénissieux',
    description:
      'Industrial automotive battery-module line (Lyon-Vénissieux, 2×8, Takt 192.9 s): 3 stations (Cell Prep, Class-4 Laser Busbar Welding monument, HV/Helium Test), 3 operators, 19 operations (12 cyclic incl. masked time & PERT, 2 periodic logistics, 5 Video/Live/Estimate SMED tasks), 60/82 kWh Mixed-Model variants, TGBT A* obstacle, WIP buffers, REBA 22 kg posture, TWI SOPs & 11-card PDCA portfolio (78,033 EUR/yr ROI).',
    schemaVersion: SCHEMA_VERSION,
    videos: [
      { id: DEMO_B_VIDEO_ID, name: 'Ligne EV Cellule Caméra 1.mp4', durationSec: 3600, fileName: 'ev-lyon-cam1.mp4', isSyntheticDemo: true },
      { id: DEMO_B_LIVE_ID, name: 'Chrono Live SMED Lyon 2x8', durationSec: 350, fileName: 'live-session', isSyntheticDemo: false, isLiveStopwatch: true },
    ],
    stations,
    locations,
    operators,
    operations,
    observations,
    buffers,
    mudaTags: BUILTIN_MUDA.map(m => ({ ...m })),
    layout: {
      unitSystem: 'metric_25cm',
      gridCols: 48,
      gridRows: 28,
      blocks,
    },
    takt: {
      ...defaultTakt(),
      mode: 'calculated',
      customerDemand: 1400,
      demandPeriod: 'week',
      activeRegime: '2x8',
      shiftGrossMin: 480,
      plannedBreaksMin: 30,
      oeePct: 88,
      workingWeeksPerYear: 47,
      targetCyclePct: 95,
    },
    lrt: defaultLrt(),
    methodology: {
      ...defaultMethodology(),
      walkingSpeedMps: 1.2,
    },
    governance: {
      ...defaultGovernance(),
      status: 'reviewed',
      version: '1.2',
      author: 'L. Garnier — Ingénieur Méthodes',
      reviewer: 'M. Bernard — Resp. UAP Batterie',
      effectiveDate: '2026-06-01',
    },
    costing: {
      currency: 'EUR',
      laborRatePerHour: 42,
      machineDowntimeRatePerHour: 280,
      changeoversPerWeek: 5,
    },
    variants: [
      { id: 'var-60', name: 'Pack 60 kWh Standard', code: 'P60', mixPct: 65, opMultipliers: { o2: 0.93, o5: 0.93 } },
      { id: 'var-82', name: 'Pack 82 kWh Long Range', code: 'P82', mixPct: 35, opMultipliers: { o2: 1.13, o5: 1.13 } },
    ],
    timeUnit: 'sec',
    kaizen: defaultKaizen(),
    updatedAt: Date.now(),
  };

  if (opts.withKaizen === false) return baseProject;

  // Deterministically construct the exact 11-card consolidated Kaizen/PDCA state
  // matching Crash-Test Scenario 4 ("EV-Pack Module 400V — Usine Lyon-Vénissieux").
  const analysis = analyze(baseProject);
  const takt = computeTakt(baseProject.takt);
  const pdca: PdcaAction[] = [];

  let work: Project = {
    ...baseProject,
    kaizen: { ...baseProject.kaizen, active: true, pdca },
  };

  // 1. Spaghetti top corridor -> + PDCA
  const spag = computeSpaghetti(work, { route: 'astar', includeOffCycle: true }, analysis);
  const topCorridor = spag.corridors[0];
  if (topCorridor) {
    const cleanId = (n: string) => n.replace(/^(station:|location:)/, '');
    const idA = cleanId(topCorridor.a);
    const idB = cleanId(topCorridor.b);
    const linkedOpIds = work.operations
      .filter(
        o =>
          o.defaultStationId === idA ||
          o.defaultLocationId === idA ||
          o.defaultStationId === idB ||
          o.defaultLocationId === idB ||
          o.frequencyConfig?.originStationId === idA ||
          o.frequencyConfig?.originStationId === idB,
      )
      .map(o => o.id);
    const perCycleMeters = topCorridor.meters / Math.max(1, spag.cycleCount);
    const estWalkSec = Math.max(0.2, +(perCycleMeters / Math.max(0.3, spag.walkingSpeedMps)).toFixed(1));
    pdca.push({
      id: 'ev-pdca-spaghetti',
      title: `Reduce walking ${spag.nodeLabels[topCorridor.a] ?? topCorridor.a} ↔ ${spag.nodeLabels[topCorridor.b] ?? topCorridor.b} (-${estWalkSec.toFixed(1)}s/pc)`,
      phase: 'C',
      source: 'spaghetti',
      owner: 'L. Garnier',
      dueDate: '2026-06-15',
      operationIds: linkedOpIds,
      mudaTagId: 'muda-motion',
      reductionMode: 'sec',
      reductionValue: estWalkSec,
      enabled: true,
      simLink: { kind: 'walking', meta: `${perCycleMeters.toFixed(1)} m/pc · -${estWalkSec.toFixed(1)}s` },
      note: `Rapprocher Magasin Busbars hors contournement pilier TGBT (${topCorridor.meters.toFixed(1)} m total sur ${topCorridor.trips} trajets @ 1.20 m/s)`,
    });
  }

  // 2. Mudas simulator (-70% first Pareto Muda) -> + PDCA
  const simPareto = computeSimulatedPareto(work, analysis);
  const firstMuda = simPareto.find(r => !r.unexplained);
  if (firstMuda) {
    work = {
      ...work,
      kaizen: {
        ...work.kaizen,
        mudaReductionPct: { ...(work.kaizen.mudaReductionPct ?? {}), [firstMuda.key]: 70 },
      },
    };
    pdca.push({
      id: 'ev-pdca-muda',
      title: `Reduce ${firstMuda.name} waste`,
      phase: 'D',
      source: 'muda',
      owner: 'S. Benali',
      dueDate: '2026-06-20',
      operationIds: [],
      mudaTagId: firstMuda.key,
      reductionMode: 'pct',
      reductionValue: 70,
      enabled: true,
      simLink: { kind: 'muda_pct', refId: firstMuda.key, meta: `-70% ${firstMuda.name}` },
      note: 'Servante point-d’usage & standardisation gabarit serrage',
    });
  }

  // 3. Yamazumi Future State: Eliminate Muda + Water Spider + RPW Auto-balance (under Target Cycle 183.2 s)
  work = { ...work, kaizen: { ...work.kaizen, eliminateMuda: true } };
  work = { ...work, kaizen: addWaterSpider(work, 'operator') };
  const rpwMoves = autoBalanceRpw(
    work,
    { view: 'operator', metric: 'lrt', targetTaktSec: takt.targetCycleSec, includeOffCycle: true, showMachine: false },
    analysis,
  );
  work = { ...work, kaizen: { ...work.kaizen, moves: rpwMoves } };

  // 4. REBA Ergonomics + PDCA Ergo on o1 (22 kg lift)
  const rebaO1 = computeReba(work.operations[0]?.ergo);
  pdca.push({
    id: 'ev-pdca-ergo',
    title: `Improve ergonomics on "${work.operations[0]?.name ?? 'OP01'}" (REBA ${rebaO1.finalScore})`,
    phase: 'D',
    source: 'ergo',
    owner: 'M. Laurent / HSE',
    dueDate: '2026-07-01',
    operationIds: ['o1'],
    reductionMode: 'pct',
    reductionValue: 10,
    enabled: true,
    simLink: { kind: 'ergo', refId: 'o1', meta: `REBA ${rebaO1.finalScore} · -10%` },
    note: 'Potence manipulateur zéro-gravité pour bacs cellules 22 kg',
  });

  // 5. Split first operation (o1, 50% -> otherBar) + Split PDCA card
  const curO1Bar = work.kaizen.moves.o1 ?? 'ev-op1';
  const targetOperator = work.operators.find(o => o.id !== curO1Bar) ?? operators[1]!;
  work = {
    ...work,
    kaizen: {
      ...work.kaizen,
      splits: {
        ...(work.kaizen.splits ?? {}),
        o1: {
          part1Name: `${work.operations[0]!.name} — Part 1`,
          part2Name: `${work.operations[0]!.name} — Part 2`,
          targetBar: targetOperator.id,
          secondPct: 50,
        },
      },
    },
  };
  pdca.push({
    id: 'ev-pdca-split',
    title: `Split "${work.operations[0]!.name}" → "${work.operations[0]!.name} — Part 1" + "${work.operations[0]!.name} — Part 2" (50% → ${targetOperator.name})`,
    phase: 'P',
    source: 'yamazumi',
    owner: 'L. Garnier',
    dueDate: '2026-07-10',
    operationIds: ['o1'],
    reductionMode: 'sec',
    reductionValue: 0,
    enabled: true,
    simLink: { kind: 'op_split', refId: 'o1', meta: `Split 50% → ${targetOperator.name}` },
    note: `Rebalance 50% to ${targetOperator.name}`,
  });

  // 6..9. SMED 4 actions: Externalize SM4, Pit-Crew Crew 2 (SM1, SM2), Streamline -30% (SM3)
  pdca.push(
    {
      id: 'ev-pdca-smed-ext',
      title: 'SMED Externalize (IED→OED): Préchauffage & kit outillage 82 kWh',
      phase: 'D',
      source: 'smed',
      owner: 'M. Laurent',
      dueDate: '2026-06-18',
      operationIds: ['sm4'],
      reductionMode: 'sec',
      reductionValue: 0,
      enabled: true,
      smedEffect: { kind: 'externalize' },
      simLink: { kind: 'smed', refId: 'sm4', meta: 'IED→OED' },
      note: 'Préparation externe sur chariot chauffant avant arrêt machine',
    },
    {
      id: 'ev-pdca-smed-crew1',
      title: 'SMED Pit-Crew (Crew 2): Déverrouillage gabarit Laser 60→82 kWh',
      phase: 'P',
      source: 'smed',
      owner: 'S. Benali',
      dueDate: '2026-06-22',
      operationIds: ['sm1'],
      reductionMode: 'sec',
      reductionValue: 0,
      enabled: true,
      smedEffect: { kind: 'parallelize', targetCrewIndex: 2 },
      simLink: { kind: 'smed', refId: 'sm1', meta: 'Crew 2' },
      note: 'Intervention simultanée opérateur ST1 + ST2 avec brides ¼ tour',
    },
    {
      id: 'ev-pdca-smed-crew2',
      title: 'SMED Pit-Crew (Crew 2): Changement nez buse & gaz Argon',
      phase: 'P',
      source: 'smed',
      owner: 'S. Benali',
      dueDate: '2026-06-22',
      operationIds: ['sm2'],
      reductionMode: 'sec',
      reductionValue: 0,
      enabled: true,
      smedEffect: { kind: 'parallelize', targetCrewIndex: 2 },
      simLink: { kind: 'smed', refId: 'sm2', meta: 'Crew 2' },
      note: 'Raccord rapide Argon en parallèle du débridage gabarit',
    },
    {
      id: 'ev-pdca-smed-str3',
      title: 'SMED Streamline (−30%): Calibration Z zéro optique Laser',
      phase: 'P',
      source: 'smed',
      owner: 'S. Benali',
      dueDate: '2026-06-28',
      operationIds: ['sm3'],
      reductionMode: 'pct',
      reductionValue: 30,
      enabled: true,
      smedEffect: { kind: 'streamline' },
      simLink: { kind: 'smed', refId: 'sm3', meta: '-30%' },
      note: 'Preset programme HMI & butées fixes',
    },
  );

  // 10. Mini-VSM Overflow Buffer (buf1: 42 -> 20 pcs via Kanban PDCA)
  pdca.push({
    id: 'ev-pdca-vsm',
    title: 'Reduce WIP at "Tampon Cellules ST1→ST2" (42 → 20 pcs)',
    phase: 'C',
    source: 'vsm',
    owner: 'N. Dupuis',
    dueDate: '2026-06-25',
    operationIds: [],
    mudaTagId: 'muda-inventory',
    reductionMode: 'sec',
    reductionValue: 0,
    enabled: true,
    vsmEffect: { bufferId: 'buf1', targetWipAvg: 20 },
    simLink: { kind: 'vsm_wip', refId: 'buf1', meta: 'WIP 42→20' },
    note: 'Kanban / FIFO lane cap <= 20 pcs (capacity 20)',
  });

  // 11a. PERT Critical Path -15%
  const pert = computePert(work, analysis, { future: true, respectBuffers: true });
  if (pert.criticalPathIds.length) {
    pdca.push({
      id: 'ev-pdca-pert',
      title: `Reduce PERT critical path (${pert.projectDurationSec.toFixed(1)} s)`,
      phase: 'P',
      source: 'pert',
      owner: 'S. Benali',
      dueDate: '2026-07-15',
      operationIds: pert.criticalPathIds,
      reductionMode: 'pct',
      reductionValue: 15,
      enabled: true,
      simLink: { kind: 'op_reduction', meta: `Critical Path -15% (${pert.criticalPathIds.length} ops)` },
      note: 'Serrage synchrone & séquence critique optimisée',
    });
  }

  // 11b. Capacity Gap (1×8 overload regime)
  const yamForCap = computeYamazumi(work, { view: 'operator', metric: 'lrt', includeOffCycle: true, future: true }, analysis);
  const cap = computeCapacity(work.takt, yamForCap.kpis.bottleneckSec, {
    meetsPct: work.methodology?.capacityMeetsPct,
    nearPct: work.methodology?.capacityNearPct,
  });
  const overRegime = cap.rows.find(r => r.status === 'over');
  if (overRegime) {
    const bnKey = yamForCap.kpis.bottleneckKey;
    const bnOpIds = work.operations
      .filter(o => o.scope === 'cyclic' && (o.defaultOperatorId === bnKey || o.defaultStationId === bnKey))
      .map(o => o.id);
    const gapSec = Math.max(1, +(yamForCap.kpis.bottleneckSec - takt.taktSec).toFixed(1));
    pdca.push({
      id: 'ev-pdca-capacity',
      title: `Close capacity gap on ${overRegime.regime.label} (${overRegime.utilizationPct.toFixed(0)}% util.)`,
      phase: 'P',
      source: 'capacity',
      owner: 'M. Bernard',
      dueDate: '2026-07-20',
      operationIds: bnOpIds.slice(0, 2),
      reductionMode: 'sec',
      reductionValue: gapSec,
      enabled: true,
      simLink: { kind: 'capacity', refId: overRegime.regime.id, meta: `${overRegime.regime.label} · -${gapSec}s` },
      note: 'Régime nominal 2×8 conforme Takt ; 1×8 conservé en veille capacité',
    });
  }

  // Return with active: false so the user lands in Measured Baseline and explores Simulation via toggle or 3. PDCA Hub.
  return {
    ...work,
    kaizen: {
      ...work.kaizen,
      active: false,
    },
  };
}
