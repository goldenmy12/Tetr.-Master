import { GameMode, RankTier, RunRecord } from './types';

export const RANK_ORDER: RankTier[] = [
  'C-',
  'C',
  'C+',
  'B-',
  'B',
  'B+',
  'A-',
  'A',
  'A+',
  'S-',
  'S',
  'S+',
  'SS',
];

export interface RankMeta {
  tier: RankTier;
  minTr: number;
  color: string;
  bg: string;
  border: string;
  glow: string;
  title: string;
}

export const RANK_META: Record<RankTier, RankMeta> = {
  'C-': {
    tier: 'C-',
    minTr: 5000,
    color: '#9362C6',
    bg: 'rgba(115, 62, 168, 0.22)',
    border: '#7C4DB3',
    glow: 'rgba(147, 98, 198, 0.45)',
    title: 'Challenger I',
  },
  C: {
    tier: 'C',
    minTr: 6800,
    color: '#A774DA',
    bg: 'rgba(138, 82, 196, 0.24)',
    border: '#9362C6',
    glow: 'rgba(167, 116, 218, 0.45)',
    title: 'Challenger II',
  },
  'C+': {
    tier: 'C+',
    minTr: 8400,
    color: '#BC8AED',
    bg: 'rgba(160, 102, 218, 0.24)',
    border: '#A774DA',
    glow: 'rgba(188, 138, 237, 0.5)',
    title: 'Challenger III',
  },
  'B-': {
    tier: 'B-',
    minTr: 10000,
    color: '#5B88E6',
    bg: 'rgba(72, 118, 212, 0.24)',
    border: '#4F7AD6',
    glow: 'rgba(91, 136, 230, 0.5)',
    title: 'Bronze Tactician',
  },
  B: {
    tier: 'B',
    minTr: 11500,
    color: '#6CA2F8',
    bg: 'rgba(84, 140, 235, 0.24)',
    border: '#5E93EC',
    glow: 'rgba(108, 162, 248, 0.5)',
    title: 'Blue Striker',
  },
  'B+': {
    tier: 'B+',
    minTr: 13000,
    color: '#4DC4F0',
    bg: 'rgba(56, 178, 224, 0.24)',
    border: '#3BB6E6',
    glow: 'rgba(77, 196, 240, 0.55)',
    title: 'Rising Ace',
  },
  'A-': {
    tier: 'A-',
    minTr: 14500,
    color: '#46C994',
    bg: 'rgba(52, 184, 130, 0.24)',
    border: '#3AB682',
    glow: 'rgba(70, 201, 148, 0.55)',
    title: 'Apex I',
  },
  A: {
    tier: 'A',
    minTr: 16000,
    color: '#58DA88',
    bg: 'rgba(66, 204, 118, 0.24)',
    border: '#48C877',
    glow: 'rgba(88, 218, 136, 0.55)',
    title: 'Apex II',
  },
  'A+': {
    tier: 'A+',
    minTr: 17500,
    color: '#7CE86A',
    bg: 'rgba(104, 216, 86, 0.24)',
    border: '#66D854',
    glow: 'rgba(124, 232, 106, 0.55)',
    title: 'Apex III',
  },
  'S-': {
    tier: 'S-',
    minTr: 19000,
    color: '#E5CA4E',
    bg: 'rgba(218, 186, 56, 0.24)',
    border: '#D4B43E',
    glow: 'rgba(229, 202, 78, 0.58)',
    title: 'Master I',
  },
  S: {
    tier: 'S',
    minTr: 20500,
    color: '#F5C438',
    bg: 'rgba(235, 180, 38, 0.26)',
    border: '#EBB728',
    glow: 'rgba(245, 196, 56, 0.62)',
    title: 'Master II',
  },
  'S+': {
    tier: 'S+',
    minTr: 22000,
    color: '#FF9E2C',
    bg: 'rgba(245, 140, 32, 0.28)',
    border: '#F58C20',
    glow: 'rgba(255, 158, 44, 0.68)',
    title: 'Grandmaster',
  },
  SS: {
    tier: 'SS',
    minTr: 23500,
    color: '#FF5D7E',
    bg: 'rgba(255, 72, 118, 0.30)',
    border: '#FF5D7E',
    glow: 'rgba(255, 93, 126, 0.78)',
    title: 'TETR.IO Legend',
  },
};

export function trToRank(tr: number): RankTier {
  const clamped = Math.max(0, tr);
  let chosen: RankTier = 'C-';
  for (const tier of RANK_ORDER) {
    if (clamped >= RANK_META[tier].minTr) {
      chosen = tier;
    }
  }
  return chosen;
}

export interface RankEvaluation {
  rank: RankTier;
  tr: number;
}

export interface RankableRunInput {
  mode: GameMode;
  completed: boolean;
  durationMs: number;
  score: number;
  lines: number;
  pps: number;
  finessePercent: number;
  apm: number;
  allClears: number;
  placement?: number;
  kos?: number;
  won?: boolean;
  difficulty?: string;
}

/**
 * Computes a deterministic TETR.IO-calibrated Tetra Rating (TR) and Rank Tier (C- through SS)
 * for any recorded match across all game modes.
 */
export function evaluateRunRank(run: RankableRunInput): RankEvaluation {
  let tr = 6200;

  if (run.mode === 'sprint40') {
    const secs = Math.max(12, run.durationMs / 1000);
    if (run.completed) {
      // 95s -> ~6000 (C-), 60s -> ~13800 (B+), 45s -> ~17600 (A+), 35s -> ~20800 (S), <=26s -> 24000+ (SS)
      const speedScore = Math.max(5000, 24800 - Math.max(0, secs - 24) * 285);
      const finesseBonus = Math.max(-600, (run.finessePercent - 82) * 45);
      tr = speedScore + finesseBonus;
    } else {
      // Partial sprint capped at B-
      tr = Math.min(10800, 5400 + run.lines * 115 + run.pps * 900);
    }
  } else if (run.mode === 'blitz') {
    // 25k -> C-, 120k -> B+, 220k -> A+, 310k -> S+, 370k+ -> SS
    const scoreTr = 5200 + Math.min(19800, (run.score / 370000) * 19500);
    const ppsBonus = Math.min(1200, run.pps * 380);
    tr = scoreTr + ppsBonus;
  } else if (run.mode === 'royale99') {
    const place = Math.max(1, Math.min(99, run.placement ?? 50));
    const diffMult =
      run.difficulty === 'extreme'
        ? 1.18
        : run.difficulty === 'pro'
          ? 1.1
          : run.difficulty === 'hard'
            ? 1.03
            : run.difficulty === 'easy'
              ? 0.88
              : 0.96;
    // #1 -> 22800 base, #5 -> 19600, #15 -> 16400, #50 -> 10800, #99 -> 5400
    const placementCurve = Math.pow((99 - place) / 98, 0.78);
    const base = 5400 + placementCurve * 17400;
    const koBonus = Math.min(2400, (run.kos ?? 0) * 260);
    const apmBonus = Math.min(1400, run.apm * 18);
    tr = (base + koBonus + apmBonus) * diffMult;
  } else if (run.mode === 'bot') {
    const base = 7000 + run.apm * 170 + run.pps * 1650 + (run.finessePercent - 75) * 40;
    const winBonus = run.won ? 3200 : -1100;
    tr = base + winBonus;
  } else if (run.mode === 'allclear') {
    const pcScore = 6400 + run.allClears * 2650 + run.pps * 1500 + (run.finessePercent - 80) * 55;
    tr = pcScore;
  } else if (run.mode === 'finesse') {
    const finBase = 5500 + Math.max(0, run.finessePercent - 55) * 340 + run.pps * 1650;
    tr = run.completed ? finBase : Math.min(13000, finBase * 0.72);
  } else {
    // Zen or other modes
    tr = 6000 + run.pps * 3800 + run.apm * 120 + (run.finessePercent - 75) * 60;
  }

  const clampedTr = Math.round(Math.max(5000, Math.min(25000, tr)));
  return {
    rank: trToRank(clampedTr),
    tr: clampedTr,
  };
}

export function getRunRank(run: RunRecord): RankEvaluation {
  if (run.rank && typeof run.tr === 'number') {
    return { rank: run.rank, tr: run.tr };
  }
  return evaluateRunRank(run);
}

export interface CareerRankSummary {
  rank: RankTier;
  tr: number;
  nextRank: RankTier | null;
  nextRankTr: number | null;
  progressPct: number;
  bestRank: RankTier;
  bestTr: number;
  totalGames: number;
  rankCounts: Record<RankTier, number>;
}

/**
 * Aggregates player match history into a weighted Career Rank (C- .. SS),
 * emphasizing recent performance and top peak runs just like TETRA LEAGUE.
 */
export function computeCareerRank(history: RunRecord[]): CareerRankSummary {
  const rankCounts = {} as Record<RankTier, number>;
  for (const tier of RANK_ORDER) rankCounts[tier] = 0;

  if (history.length === 0) {
    return {
      rank: 'C-',
      tr: 5500,
      nextRank: 'C',
      nextRankTr: RANK_META.C.minTr,
      progressPct: 28,
      bestRank: 'C-',
      bestTr: 5500,
      totalGames: 0,
      rankCounts,
    };
  }

  const evals = history.map((run) => getRunRank(run));
  let bestTr = 0;
  for (const e of evals) {
    rankCounts[e.rank]++;
    if (e.tr > bestTr) bestTr = e.tr;
  }

  // Recent 12 matches weighted more heavily + peak bonus
  const recent = evals.slice(-12);
  let weightedSum = 0;
  let totalWeight = 0;
  recent.forEach((e, idx) => {
    const w = 1 + idx * 0.25;
    weightedSum += e.tr * w;
    totalWeight += w;
  });
  const recentAvg = weightedSum / Math.max(1, totalWeight);
  const careerTr = Math.round(Math.max(5000, Math.min(25000, recentAvg * 0.72 + bestTr * 0.28)));
  const rank = trToRank(careerTr);
  const bestRank = trToRank(bestTr);

  const idx = RANK_ORDER.indexOf(rank);
  const nextRank = idx < RANK_ORDER.length - 1 ? RANK_ORDER[idx + 1] : null;
  const curMin = RANK_META[rank].minTr;
  const nextMin = nextRank ? RANK_META[nextRank].minTr : 25000;
  const progressPct = nextRank
    ? Math.max(0, Math.min(100, Math.round(((careerTr - curMin) / Math.max(1, nextMin - curMin)) * 100)))
    : 100;

  return {
    rank,
    tr: careerTr,
    nextRank,
    nextRankTr: nextRank ? nextMin : null,
    progressPct,
    bestRank,
    bestTr,
    totalGames: history.length,
    rankCounts,
  };
}
