import {
  BOARD_COLS,
  DEFAULT_HANDLING,
  DEFAULT_KEYBINDINGS,
  HandlingConfig,
  PIECE_TYPES,
  PieceType,
  RunRecord,
  VISIBLE_ROWS,
} from './types';

const HISTORY_KEY = 'tetrlab_run_history_v2';
const HANDLING_KEY = 'tetrlab_handling_v2';

function makeSeededHeatmap(wellCol: number, intensity: number): number[][] {
  const mat: number[][] = [];
  for (let r = 0; r < VISIBLE_ROWS; r++) {
    const row: number[] = [];
    for (let c = 0; c < BOARD_COLS; c++) {
      const depthFactor = Math.max(0, (r - 6) / 14);
      const wellFactor = c === wellCol ? 0.35 : 1.0;
      const centerBias = 1 - Math.abs(c - 4.2) * 0.06;
      const val = Math.round(
        depthFactor * wellFactor * centerBias * intensity * (0.8 + ((r * 7 + c * 13) % 5) * 0.1)
      );
      row.push(Math.max(0, val));
    }
    mat.push(row);
  }
  return mat;
}

function makeFaults(
  vals: [number, number, number, number, number, number, number]
): Record<PieceType, number> {
  return {
    I: vals[0],
    O: vals[1],
    T: vals[2],
    S: vals[3],
    Z: vals[4],
    J: vals[5],
    L: vals[6],
  };
}

export function getSeededHistory(): RunRecord[] {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  return [
    {
      id: 'seed-1',
      timestamp: now - 12 * day,
      mode: 'sprint40',
      completed: true,
      durationMs: 74820,
      score: 14200,
      lines: 40,
      pieces: 104,
      keysPressed: 388,
      pps: 1.39,
      kpp: 3.73,
      kps: 5.18,
      finessePercent: 74.0,
      finesseFaults: 34,
      tspins: 0,
      spins180: 0,
      allClears: 0,
      maxCombo: 3,
      maxB2B: 2,
      apm: 24.1,
      gravityG: 0.02,
      heatmapSummary: makeSeededHeatmap(9, 10),
      faultsByPiece: makeFaults([3, 2, 5, 8, 7, 5, 4]),
    },
    {
      id: 'seed-2',
      timestamp: now - 10 * day,
      mode: 'sprint40',
      completed: true,
      durationMs: 66410,
      score: 16400,
      lines: 40,
      pieces: 102,
      keysPressed: 356,
      pps: 1.54,
      kpp: 3.49,
      kps: 5.36,
      finessePercent: 79.4,
      finesseFaults: 26,
      tspins: 1,
      spins180: 2,
      allClears: 0,
      maxCombo: 4,
      maxB2B: 3,
      apm: 28.5,
      gravityG: 0.02,
      heatmapSummary: makeSeededHeatmap(9, 11),
      faultsByPiece: makeFaults([2, 1, 4, 6, 6, 4, 3]),
    },
    {
      id: 'seed-3',
      timestamp: now - 8 * day,
      mode: 'blitz',
      completed: true,
      durationMs: 120000,
      score: 148900,
      lines: 82,
      pieces: 214,
      keysPressed: 650,
      pps: 1.78,
      kpp: 3.04,
      kps: 5.42,
      finessePercent: 86.5,
      finesseFaults: 19,
      tspins: 9,
      spins180: 6,
      allClears: 1,
      maxCombo: 7,
      maxB2B: 6,
      apm: 46.2,
      gravityG: 0.1,
      heatmapSummary: makeSeededHeatmap(6, 12),
      faultsByPiece: makeFaults([2, 0, 3, 5, 4, 3, 2]),
    },
    {
      id: 'seed-4',
      timestamp: now - 6 * day,
      mode: 'sprint40',
      completed: true,
      durationMs: 58950,
      score: 18650,
      lines: 40,
      pieces: 103,
      keysPressed: 332,
      pps: 1.75,
      kpp: 3.22,
      kps: 5.63,
      finessePercent: 84.5,
      finesseFaults: 19,
      tspins: 2,
      spins180: 5,
      allClears: 0,
      maxCombo: 4,
      maxB2B: 4,
      apm: 35.8,
      gravityG: 0.02,
      heatmapSummary: makeSeededHeatmap(6, 12),
      faultsByPiece: makeFaults([2, 1, 3, 5, 4, 2, 2]),
    },
    {
      id: 'seed-5',
      timestamp: now - 4 * day,
      mode: 'allclear',
      completed: true,
      durationMs: 49500,
      score: 26800,
      lines: 16,
      pieces: 40,
      keysPressed: 121,
      pps: 1.82,
      kpp: 3.02,
      kps: 5.5,
      finessePercent: 89.2,
      finesseFaults: 6,
      tspins: 1,
      spins180: 6,
      allClears: 4,
      maxCombo: 3,
      maxB2B: 3,
      apm: 58.2,
      gravityG: 0.02,
      heatmapSummary: makeSeededHeatmap(6, 6),
      faultsByPiece: makeFaults([0, 0, 1, 2, 1, 1, 1]),
    },
    {
      id: 'seed-6',
      timestamp: now - 2 * day,
      mode: 'sprint40',
      completed: true,
      durationMs: 51340,
      score: 21400,
      lines: 40,
      pieces: 101,
      keysPressed: 304,
      pps: 1.97,
      kpp: 3.01,
      kps: 5.92,
      finessePercent: 90.1,
      finesseFaults: 12,
      tspins: 3,
      spins180: 8,
      allClears: 1,
      maxCombo: 5,
      maxB2B: 5,
      apm: 44.6,
      gravityG: 0.02,
      heatmapSummary: makeSeededHeatmap(6, 13),
      faultsByPiece: makeFaults([1, 0, 2, 3, 3, 2, 1]),
    },
    {
      id: 'seed-7',
      timestamp: now - 1 * day,
      mode: 'sprint40',
      completed: true,
      durationMs: 46780,
      score: 24900,
      lines: 40,
      pieces: 101,
      keysPressed: 291,
      pps: 2.16,
      kpp: 2.88,
      kps: 6.22,
      finessePercent: 93.1,
      finesseFaults: 8,
      tspins: 4,
      spins180: 11,
      allClears: 1,
      maxCombo: 6,
      maxB2B: 6,
      apm: 51.4,
      gravityG: 0.02,
      heatmapSummary: makeSeededHeatmap(6, 14),
      faultsByPiece: makeFaults([1, 0, 1, 2, 2, 1, 1]),
    },
  ];
}

export function loadRunHistory(): RunRecord[] {
  if (typeof window === 'undefined') return getSeededHistory();
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) {
      const seeded = getSeededHistory();
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    return getSeededHistory();
  } catch {
    return getSeededHistory();
  }
}

export function saveRunRecord(record: RunRecord): RunRecord[] {
  const existing = loadRunHistory();
  const next = [...existing, record].slice(-60);
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function clearRunHistory(): RunRecord[] {
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify([]));
  } catch {
    // ignore
  }
  return [];
}

export function restoreDemoHistory(): RunRecord[] {
  const seeded = getSeededHistory();
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(seeded));
  } catch {
    // ignore
  }
  return seeded;
}

export function loadHandlingConfig(): HandlingConfig {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_HANDLING, keybindings: { ...DEFAULT_KEYBINDINGS } };
  }
  try {
    const raw = window.localStorage.getItem(HANDLING_KEY);
    if (!raw) {
      return { ...DEFAULT_HANDLING, keybindings: { ...DEFAULT_KEYBINDINGS } };
    }
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_HANDLING,
      ...parsed,
      keybindings: {
        ...DEFAULT_KEYBINDINGS,
        ...(parsed?.keybindings ?? {}),
      },
    };
  } catch {
    return { ...DEFAULT_HANDLING, keybindings: { ...DEFAULT_KEYBINDINGS } };
  }
}

export function saveHandlingConfig(config: HandlingConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HANDLING_KEY, JSON.stringify(config));
  } catch {
    // ignore
  }
}

export function aggregateFaultsByPiece(runs: RunRecord[]): Record<PieceType, number> {
  const totals = {} as Record<PieceType, number>;
  for (const p of PIECE_TYPES) totals[p] = 0;
  for (const r of runs) {
    if (!r.faultsByPiece) continue;
    for (const p of PIECE_TYPES) {
      totals[p] += r.faultsByPiece[p] ?? 0;
    }
  }
  return totals;
}
