import {
  ActivePiece,
  BOARD_COLS,
  BUFFER_ROWS,
  BoardGrid,
  BotConfig,
  PieceType,
  RotationDir,
  RotationState,
  SpinKind,
  TOTAL_ROWS,
} from './types';
import { getPieceCells, getSpawnPosition, getWallKicks } from './srs';
import { calculateAttack } from './engine';

export type BotMoveInput = 'L' | 'R' | 'SD' | 'CW' | 'CCW' | '180' | 'HD';

export interface BotDecision {
  piece: ActivePiece;
  useHold: boolean;
  spin: SpinKind;
  lastRotateDir: RotationDir | null;
  kickIndex: number;
  linesCleared: number;
  attack: number;
  isAllClear: boolean;
  score: number;
  reason: string;
  mode: 'upstack' | 'downstack';
  movePath: BotMoveInput[];
}

// ============================================================================
// Ultra-Fast 10-Bit Row Bitboard Tables (Zero Allocation During BFS / Beam)
// ============================================================================

const FULL_ROW = (1 << BOARD_COLS) - 1; // 0x3FF

const PIECE_TO_IDX: Record<PieceType, number> = {
  I: 0,
  O: 1,
  T: 2,
  S: 3,
  Z: 4,
  J: 5,
  L: 6,
};

interface PrecomputedShape {
  dx: Int8Array; // 4 offsets
  dy: Int8Array; // 4 offsets
  minX: number;
  maxX: number;
}

const SHAPES: PrecomputedShape[][] = (['I', 'O', 'T', 'S', 'Z', 'J', 'L'] as PieceType[]).map(
  (type) =>
    ([0, 1, 2, 3] as RotationState[]).map((rot) => {
      const cells = getPieceCells(type, 0, 0, rot);
      const dx = new Int8Array(4);
      const dy = new Int8Array(4);
      let minX = 99;
      let maxX = -99;
      for (let i = 0; i < 4; i++) {
        dx[i] = cells[i].x;
        dy[i] = cells[i].y;
        if (cells[i].x < minX) minX = cells[i].x;
        if (cells[i].x > maxX) maxX = cells[i].x;
      }
      return { dx, dy, minX, maxX };
    })
);

function boardToBitRows(board: BoardGrid): Uint16Array {
  const rows = new Uint16Array(TOTAL_ROWS);
  for (let r = 0; r < TOTAL_ROWS; r++) {
    let mask = 0;
    const row = board[r];
    for (let c = 0; c < BOARD_COLS; c++) {
      if (row[c] !== null) mask |= 1 << c;
    }
    rows[r] = mask;
  }
  return rows;
}

function isValidBits(
  rows: Uint16Array,
  typeIdx: number,
  x: number,
  y: number,
  rot: number
): boolean {
  const sh = SHAPES[typeIdx][rot];
  if (x + sh.minX < 0 || x + sh.maxX >= BOARD_COLS) return false;
  for (let i = 0; i < 4; i++) {
    const cy = y + sh.dy[i];
    if (cy < 0 || cy >= TOTAL_ROWS) return false;
    const cx = x + sh.dx[i];
    if ((rows[cy] & (1 << cx)) !== 0) return false;
  }
  return true;
}

function getGhostYBits(
  rows: Uint16Array,
  typeIdx: number,
  x: number,
  startY: number,
  rot: number
): number {
  let y = startY;
  while (isValidBits(rows, typeIdx, x, y + 1, rot)) {
    y++;
  }
  return y;
}

function lockAndClearBits(
  rows: Uint16Array,
  typeIdx: number,
  x: number,
  y: number,
  rot: number
): { nextRows: Uint16Array; linesCleared: number; isAllClear: boolean } {
  const nextRows = new Uint16Array(TOTAL_ROWS);
  nextRows.set(rows);
  const sh = SHAPES[typeIdx][rot];
  for (let i = 0; i < 4; i++) {
    const cy = y + sh.dy[i];
    const cx = x + sh.dx[i];
    if (cy >= 0 && cy < TOTAL_ROWS && cx >= 0 && cx < BOARD_COLS) {
      nextRows[cy] |= 1 << cx;
    }
  }

  let writeRow = TOTAL_ROWS - 1;
  let cleared = 0;
  let anyRemaining = false;

  for (let r = TOTAL_ROWS - 1; r >= 0; r--) {
    if (nextRows[r] === FULL_ROW) {
      cleared++;
    } else {
      if (writeRow !== r) nextRows[writeRow] = nextRows[r];
      if (nextRows[writeRow] !== 0) anyRemaining = true;
      writeRow--;
    }
  }
  for (let r = writeRow; r >= 0; r--) {
    nextRows[r] = 0;
  }

  return {
    nextRows,
    linesCleared: cleared,
    isAllClear: cleared > 0 && !anyRemaining,
  };
}

function isOccupiedOrWall(rows: Uint16Array, x: number, y: number): boolean {
  if (x < 0 || x >= BOARD_COLS || y >= TOTAL_ROWS) return true;
  if (y < 0) return false;
  return (rows[y] & (1 << x)) !== 0;
}

function detectSpinBits(
  rows: Uint16Array,
  type: PieceType,
  typeIdx: number,
  x: number,
  y: number,
  rot: RotationState,
  lastRotateDir: RotationDir | null,
  kickIndex: number
): SpinKind {
  if (lastRotateDir === null || type === 'O') return 'none';

  if (type === 'T') {
    const cx = x + 1;
    const cy = y + 1;
    const corners: Array<[number, number]> = [
      [cx - 1, cy - 1], // 0: TL
      [cx + 1, cy - 1], // 1: TR
      [cx + 1, cy + 1], // 2: BR
      [cx - 1, cy + 1], // 3: BL
    ];
    let filled = 0;
    const f = [false, false, false, false];
    for (let i = 0; i < 4; i++) {
      f[i] = isOccupiedOrWall(rows, corners[i][0], corners[i][1]);
      if (f[i]) filled++;
    }
    if (filled < 3) return 'none';

    const frontIdx: Record<RotationState, [number, number]> = {
      0: [0, 1],
      1: [1, 2],
      2: [2, 3],
      3: [3, 0],
    };
    const [a, b] = frontIdx[rot];
    const frontFilled = (f[a] ? 1 : 0) + (f[b] ? 1 : 0);
    if (frontFilled === 2 || kickIndex === 4) return 'tspin';
    return 'tspin-mini';
  }

  // TETR.IO All-Spin (Immobile check for S, Z, L, J, I)
  const immobile =
    !isValidBits(rows, typeIdx, x, y - 1, rot) &&
    !isValidBits(rows, typeIdx, x, y + 1, rot) &&
    !isValidBits(rows, typeIdx, x - 1, y, rot) &&
    !isValidBits(rows, typeIdx, x + 1, y, rot);

  if (immobile) {
    return lastRotateDir === '180' ? 'spin180' : 'allspin';
  }
  return 'none';
}

function hasRoofAboveBits(
  rows: Uint16Array,
  typeIdx: number,
  x: number,
  y: number,
  rot: number
): boolean {
  const sh = SHAPES[typeIdx][rot];
  for (let i = 0; i < 4; i++) {
    const cx = x + sh.dx[i];
    const cy = y + sh.dy[i];
    const bit = 1 << cx;
    const topR = Math.max(0, cy - 5);
    for (let r = cy - 1; r >= topR; r--) {
      if ((rows[r] & bit) !== 0) return true;
    }
  }
  return false;
}

function getTopOccupiedRowBits(rows: Uint16Array): number {
  for (let r = 0; r < TOTAL_ROWS; r++) {
    if (rows[r] !== 0) return r;
  }
  return TOTAL_ROWS;
}

function getNextRot(from: RotationState, dir: RotationDir): RotationState {
  if (dir === 'cw') return ((from + 1) & 3) as RotationState;
  if (dir === 'ccw') return ((from + 3) & 3) as RotationState;
  return ((from + 2) & 3) as RotationState;
}

// ============================================================================
// Competitive TETR.IO Board Metrics & Evaluation (Upstack vs Downstack)
// ============================================================================

interface BitBoardMetrics {
  colHeights: Int8Array;
  maxHeight: number;
  avgHeight: number;
  filledCells: number;
  holes: number;
  buriedCells: number; // Sum of solid cells sitting over holes
  topHoleCover: number; // Solid cells directly covering the highest hole (key for downstack!)
  wellCol: number;
  wellDepth: number;
  nonWellBumpiness: number; // Surface bumpiness EXCLUDING the well column!
  nonWellBumpSq: number;
  extraPillars: number; // 1-wide cavities >= 3 deep outside the main well
  rowTransitions: number;
  colTransitions: number;
  tSpinSlots: number;
  allSpinPockets: number;
}

function popcount10(mask: number): number {
  let n = mask;
  let c = 0;
  while (n !== 0) {
    n &= n - 1;
    c++;
  }
  return c;
}

function analyzeBitBoard(rows: Uint16Array, scanSpins: boolean): BitBoardMetrics {
  const colHeights = new Int8Array(BOARD_COLS);
  let maxHeight = 0;
  let sumHeight = 0;
  let filledCells = 0;
  let holes = 0;
  let buriedCells = 0;
  let highestHoleRow = TOTAL_ROWS;
  let topHoleCover = 0;
  let colTransitions = 0;

  const topRow = getTopOccupiedRowBits(rows);

  for (let c = 0; c < BOARD_COLS; c++) {
    const bit = 1 << c;
    let colH = 0;
    let solidAbove = 0;
    let prevFilled = false;

    for (let r = topRow; r < TOTAL_ROWS; r++) {
      const filled = (rows[r] & bit) !== 0;
      if (filled !== prevFilled) {
        colTransitions++;
        prevFilled = filled;
      }
      if (filled) {
        filledCells++;
        if (colH === 0) colH = TOTAL_ROWS - r;
        solidAbove++;
      } else if (solidAbove > 0) {
        holes++;
        buriedCells += Math.min(solidAbove, 6);
        if (r < highestHoleRow) {
          highestHoleRow = r;
          topHoleCover = solidAbove;
        }
      }
    }
    // Floor transition if bottom cell is empty
    if (!prevFilled && colH > 0) colTransitions++;

    colHeights[c] = colH;
    sumHeight += colH;
    if (colH > maxHeight) maxHeight = colH;
  }

  // Row transitions (only scan occupied region)
  let rowTransitions = 0;
  for (let r = topRow; r < TOTAL_ROWS; r++) {
    const m = rows[r];
    // Borders left & right are solid (1)
    if ((m & 1) === 0) rowTransitions++;
    if ((m & (1 << (BOARD_COLS - 1))) === 0) rowTransitions++;
    const xored = (m ^ (m >> 1)) & ((1 << (BOARD_COLS - 1)) - 1);
    rowTransitions += popcount10(xored);
  }

  // Primary well detection (prefer 9-0 col 9, 0-9 col 0, or 6-3 col 6 on ties)
  let wellCol = 9;
  let minH = 99;
  for (let c = 0; c < BOARD_COLS; c++) {
    const h = colHeights[c];
    const prefer =
      h < minH ||
      (h === minH && (c === 9 || c === 6 || c === 0) && wellCol !== 9 && wellCol !== 6);
    if (prefer) {
      minH = h;
      wellCol = c;
    }
  }

  const leftWall = wellCol > 0 ? colHeights[wellCol - 1] : 40;
  const rightWall = wellCol < BOARD_COLS - 1 ? colHeights[wellCol + 1] : 40;
  const wellDepth = Math.max(0, Math.min(leftWall, rightWall) - colHeights[wellCol]);

  // Surface bumpiness EXCLUDING the well column so the bot never fills its own well!
  let nonWellBumpiness = 0;
  let nonWellBumpSq = 0;
  let prevColH = -1;
  for (let c = 0; c < BOARD_COLS; c++) {
    if (c === wellCol) continue;
    const h = colHeights[c];
    if (prevColH >= 0) {
      const diff = Math.abs(h - prevColH);
      nonWellBumpiness += diff;
      nonWellBumpSq += diff * diff;
    }
    prevColH = h;
  }

  // Count unwanted extra 1-wide pillars/dependencies (>= 3 deep outside main well)
  let extraPillars = 0;
  for (let c = 0; c < BOARD_COLS; c++) {
    if (c === wellCol) continue;
    const l = c > 0 ? colHeights[c - 1] : 40;
    const r = c < BOARD_COLS - 1 ? colHeights[c + 1] : 40;
    const depth = Math.min(l, r) - colHeights[c];
    if (depth >= 3) {
      extraPillars += depth - 2;
    }
  }

  // T-Spin Double Cavity & All-Spin Overhang Detector
  let tSpinSlots = 0;
  let allSpinPockets = 0;
  if (scanSpins && maxHeight <= 14 && holes <= 3) {
    const scanStart = Math.max(BUFFER_ROWS - 2, topRow);
    for (let r = scanStart; r < TOTAL_ROWS - 1; r++) {
      const rowMid = rows[r];
      const rowBot = rows[r + 1];
      const rowTop = r > 0 ? rows[r - 1] : 0;
      const midFilled = popcount10(rowMid);
      const botFilled = popcount10(rowBot);

      // TSD shape: 3-wide open pocket at row r (c-1, c, c+1), 1-wide pit at (r+1, c)
      // bounded by solid (r+1, c-1) and (r+1, c+1), with an overhang roof at (r-1, c-1) or (r-1, c+1)
      // and clear vertical sky entry above column c!
      if (midFilled >= 5 && botFilled >= 7) {
        for (let c = 1; c < BOARD_COLS - 1; c++) {
          const bL = 1 << (c - 1);
          const bC = 1 << c;
          const bR = 1 << (c + 1);
          if (
            (rowMid & (bL | bC | bR)) === 0 &&
            (rowBot & bC) === 0 &&
            (rowBot & bL) !== 0 &&
            (rowBot & bR) !== 0 &&
            colHeights[c] <= TOTAL_ROWS - (r + 1)
          ) {
            const leftRoof = (rowTop & bL) !== 0 && (rowTop & bC) === 0 && (rowTop & bR) === 0;
            const rightRoof = (rowTop & bR) !== 0 && (rowTop & bC) === 0 && (rowTop & bL) === 0;
            if (leftRoof || rightRoof) {
              // Extra weight when rows are almost full (true immediate TSD!)
              tSpinSlots += midFilled >= 7 && botFilled >= 9 ? 2 : 1;
            }
          }
        }
      }

      if (midFilled >= 6 && r > 0) {
        for (let c = 1; c < BOARD_COLS - 1; c++) {
          const bL = 1 << (c - 1);
          const bC = 1 << c;
          const bR = 1 << (c + 1);
          if ((rowTop & bC) !== 0 && (rowMid & bC) === 0) {
            const openLeft = (rowMid & bL) === 0 && (rowTop & bL) === 0;
            const openRight = (rowMid & bR) === 0 && (rowTop & bR) === 0;
            if (openLeft !== openRight) {
              allSpinPockets++;
            }
          }
        }
      }
    }
  }

  return {
    colHeights,
    maxHeight,
    avgHeight: sumHeight / BOARD_COLS,
    filledCells,
    holes,
    buriedCells,
    topHoleCover,
    wellCol,
    wellDepth,
    nonWellBumpiness,
    nonWellBumpSq,
    extraPillars,
    rowTransitions,
    colTransitions,
    tSpinSlots: Math.min(tSpinSlots, 4),
    allSpinPockets: Math.min(allSpinPockets, 3),
  };
}

interface IntelligenceProfile {
  depth: 1 | 2 | 3;
  beamWidth: number;
  allowHold: boolean;
  allowTSpins: boolean;
  mistakeRate: number;
  isCasual: boolean;
}

export function resolveBotIntelligence(config: BotConfig): IntelligenceProfile {
  const isEasy = config.preset === 'b_rank';
  const isMedium = config.preset === 's_plus';
  const allowHold = config.allowHold ?? !isEasy;
  const allowTSpins = config.allowTSpins ?? (!isEasy && !isMedium);
  const depth = config.lookahead;
  const beamWidth = config.beamWidth ?? (depth >= 3 ? 10 : depth === 2 ? 8 : 1);
  const mistakeRate = config.mistakeRate ?? (isEasy ? 0.16 : isMedium ? 0.03 : 0);

  return {
    depth,
    beamWidth,
    allowHold,
    allowTSpins,
    mistakeRate,
    isCasual: isEasy,
  };
}

function isDownstackMode(
  diagBefore: BitBoardMetrics,
  incomingGarbage: number,
  config: BotConfig
): boolean {
  if (config.playstyle === 'downstack') return true;
  if (diagBefore.maxHeight >= 11) return true;
  if (incomingGarbage >= 4) return true;
  if (diagBefore.holes >= 3 && diagBefore.maxHeight >= 8) return true;
  return false;
}

interface PlacementEval {
  actionScore: number; // Immediate tactical value of this clear/spin/skim
  boardScore: number; // Structural value of the resulting board
  totalScore: number;
  attack: number;
  nextB2B: number;
  nextCombo: number;
  downstacking: boolean;
}

function evaluateTransition(
  before: BitBoardMetrics,
  after: BitBoardMetrics,
  linesCleared: number,
  spin: SpinKind,
  isAllClear: boolean,
  currentB2B: number,
  currentCombo: number,
  useHold: boolean,
  incomingGarbage: number,
  upcomingHasT: boolean,
  upcomingHasI: boolean,
  config: BotConfig,
  profile: IntelligenceProfile
): PlacementEval {
  const downstacking = isDownstackMode(before, incomingGarbage, config);
  const isDifficult = linesCleared === 4 || (spin !== 'none' && linesCleared > 0);
  const nextB2B = linesCleared > 0 ? (isDifficult ? currentB2B + 1 : 0) : currentB2B;
  const isB2BActive = nextB2B >= 2 && linesCleared > 0;
  const nextCombo = linesCleared > 0 ? currentCombo + 1 : -1;
  const attack = calculateAttack(linesCleared, spin, isB2BActive, nextCombo, isAllClear);

  let actionScore = 0;

  // 1. All Clear (Perfect Clear) — always top priority
  if (isAllClear) {
    actionScore += 48000;
  }

  // 2. Attack & Efficiency Rewards (TETR.IO Competitive Meta)
  const style = config.playstyle;
  const attackWeight = downstacking ? 260 : style === 'vincehd' ? 295 : 230;
  // During safe Upstack, do NOT reward low-efficiency 2/3-line skims with attack bonuses
  if (isDifficult || isAllClear || downstacking || nextCombo >= 2 || profile.isCasual) {
    actionScore += attack * attackWeight;
  }

  if (spin === 'tspin' && linesCleared >= 3) {
    actionScore += 2850;
  } else if (spin === 'tspin' && linesCleared === 2) {
    actionScore += 2150;
  } else if (spin === 'tspin' && linesCleared === 1) {
    actionScore += 880;
  } else if (spin === 'tspin-mini' && linesCleared >= 1) {
    actionScore += 320 * linesCleared;
  } else if ((spin === 'allspin' || spin === 'spin180') && linesCleared >= 1) {
    actionScore +=
      (style === 'vincehd' ? 760 : 520) * linesCleared + (spin === 'spin180' ? 140 : 0);
  }

  if (linesCleared === 4) {
    actionScore += style === 'quad_63' ? 2150 : 1780;
  }

  // 3. Back-to-Back (B2B) Discipline
  if (isB2BActive) {
    actionScore += 420 + Math.min(nextB2B, 8) * 65;
  } else if (currentB2B >= 2 && linesCleared > 0 && !isDifficult && !downstacking) {
    // Breaking B2B when stack is safe is a major competitive blunder
    actionScore -= profile.isCasual ? 120 : 720;
  }

  // 4. Anti-Skim Penalty (Upstack Mode) vs Aggressive Combo Chaining (Downstack Mode)
  if (downstacking) {
    // Downstack & Survival: reward line clears, exposing holes, and Combo (REN) spikes!
    if (linesCleared > 0) {
      actionScore += linesCleared * 145;
      if (nextCombo >= 1) {
        actionScore += nextCombo * 230 + Math.min(nextCombo, 8) * nextCombo * 42;
      }
    }
    // Bonus for canceling incoming garbage right away
    if (incomingGarbage > 0 && attack > 0) {
      actionScore += Math.min(incomingGarbage, attack) * 210;
    }
  } else {
    // Upstack Mode: heavily punish wasteful 1/2/3-line skims unless chaining a strong combo or uncovering holes!
    const uncoveredAny = before.holes - after.holes > 0;
    if (linesCleared >= 1 && linesCleared <= 3 && spin === 'none') {
      if (nextCombo >= 2 && uncoveredAny) {
        // Legitimate downstack combo
        actionScore += nextCombo * 140;
      } else if (!profile.isCasual) {
        // Harsh skim penalty so the bot builds Quads and T-Spins instead of burning singles/doubles/triples!
        const skimPenalties = [0, 620, 560, 440];
        let penalty = skimPenalties[linesCleared];
        if (uncoveredAny && before.holes >= 2) {
          penalty *= 0.35; // Allow clean skim if fixing an accidental hole
        }
        actionScore -= penalty;
      }
    } else if (nextCombo >= 1 && linesCleared > 0) {
      // Combo on top of T-Spins / Quads is lethal!
      actionScore += nextCombo * 165;
    }
  }

  // Small purposeful Hold friction (don't hold pointlessly, but freely hold for TSD/Quad/clean stack)
  if (useHold) {
    actionScore -= 14;
  }

  // 5. Structural Board Evaluation (Cleanliness, Well Preservation, T-Spin Setup, Downstack Access)
  let boardScore = 0;

  // Hole & Buried-Cell discipline
  const holePenalty = downstacking ? 260 : 320;
  const buriedPenalty = downstacking ? 68 : 56;
  boardScore -= after.holes * holePenalty;
  boardScore -= after.buriedCells * buriedPenalty;

  const holesUncovered = before.holes - after.holes;
  if (holesUncovered > 0) {
    boardScore += holesUncovered * (downstacking ? 360 : 195);
  }
  if (downstacking && before.holes > 0) {
    const coverReduced = before.topHoleCover - after.topHoleCover;
    if (coverReduced > 0) {
      boardScore += coverReduced * 165;
    }
    boardScore -= after.topHoleCover * 48;
  }

  // Surface smoothness (EXCLUDES the well column!) & Pillars & Transitions
  const bumpW = downstacking ? 18 : style === 'quad_63' ? 28 : 23;
  boardScore -= after.nonWellBumpiness * bumpW;
  boardScore -= after.nonWellBumpSq * (downstacking ? 3 : 5);
  boardScore -= after.extraPillars * (downstacking ? 60 : 95);
  boardScore -= after.rowTransitions * (downstacking ? 14 : 18);
  boardScore -= after.colTransitions * (downstacking ? 16 : 20);

  // Height curve (gentle while stacking 4-9 rows for B2B/Quads, steep cliff above row 11)
  if (downstacking) {
    boardScore -= after.maxHeight * 72;
    boardScore -= after.avgHeight * 38;
  } else {
    // Ideal upstack zone is rows 4..9; only lightly penalize height until row 10
    const excessH = Math.max(0, after.maxHeight - 8);
    boardScore -= after.maxHeight * 10 + excessH * excessH * 14;
  }
  if (after.maxHeight > 14) {
    boardScore -= (after.maxHeight - 14) * 340;
  }
  if (after.maxHeight > 17) {
    boardScore -= (after.maxHeight - 17) * 620;
  }

  // Well Preservation Bonus (9-0, 0-9, or 6-3) during Upstack
  if (!downstacking && after.holes <= 1 && after.maxHeight <= 12) {
    const is90 = after.wellCol === 9 || after.wellCol === 0;
    const is63 = after.wellCol === 6 || after.wellCol === 3;
    const isPreferredWell = style === 'quad_63' ? is90 || is63 : is90 || is63;
    if (isPreferredWell && after.wellDepth >= 2) {
      const cappedDepth = Math.min(after.wellDepth, 6);
      const wellBonusPerRow = style === 'quad_63' ? 68 : 48;
      boardScore += cappedDepth * wellBonusPerRow;
      if (after.wellDepth >= 4 && upcomingHasI) {
        boardScore += 130; // Ready to slam a Quad with incoming I!
      }
    }
  }

  // T-Spin Double Slot Sculpting & Preservation (when allowTSpins is active)
  if (profile.allowTSpins && !downstacking && after.maxHeight <= 12 && after.holes <= 2) {
    if (after.tSpinSlots > 0) {
      const tBonus = (style === 'vincehd' ? 350 : 210) + (upcomingHasT ? 145 : 0);
      boardScore += after.tSpinSlots * tBonus;
    }
    if (style === 'vincehd' && after.allSpinPockets > 0) {
      boardScore += after.allSpinPockets * 72;
    }
  }

  // Perfect Clear shape preservation when board is ultra-low (<= 4 rows, 0 holes)
  if (after.maxHeight <= 4 && after.holes === 0 && after.filledCells > 0 && after.filledCells <= 16) {
    if (after.filledCells % 4 === 0) {
      boardScore += 170;
    }
  }

  return {
    actionScore,
    boardScore,
    totalScore: actionScore + boardScore,
    attack,
    nextB2B,
    nextCombo,
    downstacking,
  };
}

// ============================================================================
// Reachability BFS Engine (Flat Preallocated Buffers — Zero Churn!)
// ============================================================================

const BFS_MAX_STATES = 4096;
const BFS_X_MIN = -2;
const BFS_X_SPAN = 14; // x in [-2..11]
const BFS_VISIT_SIZE = BFS_X_SPAN * TOTAL_ROWS * 4;

// Reusable module-level typed arrays (single-threaded JS, zero GC pressure!)
const gBfsX = new Int8Array(BFS_MAX_STATES);
const gBfsY = new Int8Array(BFS_MAX_STATES);
const gBfsRot = new Uint8Array(BFS_MAX_STATES);
const gBfsParent = new Int16Array(BFS_MAX_STATES);
const gBfsAction = new Uint8Array(BFS_MAX_STATES); // 0=none,1=L,2=R,3=SD,4=CW,5=CCW,6=180
const gBfsKick = new Int8Array(BFS_MAX_STATES);
const gBfsVisited = new Uint16Array(BFS_VISIT_SIZE);
let gBfsEpoch = 1;

const ACTION_CODE_TO_INPUT: Record<number, BotMoveInput> = {
  1: 'L',
  2: 'R',
  3: 'SD',
  4: 'CW',
  5: 'CCW',
  6: '180',
};

const ACTION_CODE_TO_ROT_DIR: Record<number, RotationDir | null> = {
  0: null,
  1: null,
  2: null,
  3: null,
  4: 'cw',
  5: 'ccw',
  6: '180',
};

function nextBfsEpoch(): number {
  gBfsEpoch++;
  if (gBfsEpoch >= 65530) {
    gBfsVisited.fill(0);
    gBfsEpoch = 1;
  }
  return gBfsEpoch;
}

function bfsVisitKey(x: number, y: number, rot: number): number {
  return ((y * BFS_X_SPAN + (x - BFS_X_MIN)) << 2) | (rot & 3);
}

function reconstructPath(nodeIdx: number): BotMoveInput[] {
  const path: BotMoveInput[] = [];
  let cur = nodeIdx;
  let guard = 0;
  while (cur >= 0 && guard < 80) {
    const act = gBfsAction[cur];
    if (act !== 0) {
      path.push(ACTION_CODE_TO_INPUT[act]);
    }
    cur = gBfsParent[cur];
    guard++;
  }
  path.reverse();
  path.push('HD');
  return path;
}

interface CandidatePlacement {
  piece: ActivePiece;
  useHold: boolean;
  spin: SpinKind;
  lastRotateDir: RotationDir | null;
  kickIndex: number;
  nextRows: Uint16Array;
  nextMetrics: BitBoardMetrics;
  linesCleared: number;
  isAllClear: boolean;
  attack: number;
  nextB2B: number;
  nextCombo: number;
  actionScore: number;
  boardScore: number;
  totalScore: number;
  downstacking: boolean;
  movePath: BotMoveInput[];
}

const ROT_DIRS: Array<{ dir: RotationDir; code: number }> = [
  { dir: 'cw', code: 4 },
  { dir: 'ccw', code: 5 },
  { dir: '180', code: 6 },
];

/**
 * Generates all physically reachable resting placements for `type`.
 * - When `fullBfs` is true (T-Spins / overhangs enabled), executes a true Breadth-First Search
 *   from spawn across Left, Right, SoftDrop, and SRS+ CW/CCW/180° Wall Kicks!
 * - Records exact minimal input path (`movePath`) when `capturePath` is true (root ply).
 */
function enumerateReachableCandidates(
  rows: Uint16Array,
  beforeMetrics: BitBoardMetrics,
  type: PieceType,
  useHold: boolean,
  currentB2B: number,
  currentCombo: number,
  incomingGarbage: number,
  upcomingHasT: boolean,
  upcomingHasI: boolean,
  config: BotConfig,
  profile: IntelligenceProfile,
  fullBfs: boolean,
  capturePath: boolean
): CandidatePlacement[] {
  const typeIdx = PIECE_TO_IDX[type];
  const spawn = getSpawnPosition(type);
  if (!isValidBits(rows, typeIdx, spawn.x, spawn.y, 0)) {
    return [];
  }

  const out: CandidatePlacement[] = [];
  const recorded = new Map<number, CandidatePlacement>();

  const recordLanding = (
    x: number,
    y: number,
    rot: RotationState,
    spin: SpinKind,
    lastRotateDir: RotationDir | null,
    kickIndex: number,
    nodeIdx: number,
    fallbackPath?: BotMoveInput[]
  ) => {
    const spinBucket = spin === 'none' ? 0 : 1;
    const key = ((((y * BFS_X_SPAN + (x - BFS_X_MIN)) << 2) | rot) << 1) | spinBucket;
    if (recorded.has(key)) return;

    const { nextRows, linesCleared, isAllClear } = lockAndClearBits(rows, typeIdx, x, y, rot);
    const nextMetrics = analyzeBitBoard(nextRows, profile.allowTSpins);
    const ev = evaluateTransition(
      beforeMetrics,
      nextMetrics,
      linesCleared,
      spin,
      isAllClear,
      currentB2B,
      currentCombo,
      useHold,
      incomingGarbage,
      upcomingHasT,
      upcomingHasI,
      config,
      profile
    );

    const cand: CandidatePlacement = {
      piece: { type, x, y, rotation: rot },
      useHold,
      spin,
      lastRotateDir,
      kickIndex,
      nextRows,
      nextMetrics,
      linesCleared,
      isAllClear,
      attack: ev.attack,
      nextB2B: ev.nextB2B,
      nextCombo: ev.nextCombo,
      actionScore: ev.actionScore,
      boardScore: ev.boardScore,
      totalScore: ev.totalScore,
      downstacking: ev.downstacking,
      movePath: capturePath ? (fallbackPath ?? reconstructPath(nodeIdx)) : [],
    };
    recorded.set(key, cand);
    out.push(cand);
  };

  // Fast sky-drop path when T-Spins / overhangs are disabled (Easy / Medium) or O-piece
  if (!fullBfs || type === 'O') {
    const rotations: RotationState[] = type === 'O' ? [0] : [0, 1, 2, 3];
    for (const rot of rotations) {
      for (let x = -2; x < BOARD_COLS + 1; x++) {
        if (!isValidBits(rows, typeIdx, x, spawn.y, rot)) continue;
        const gy = getGhostYBits(rows, typeIdx, x, spawn.y, rot);
        let path: BotMoveInput[] | undefined;
        if (capturePath) {
          path = [];
          if (rot === 1) path.push('CW');
          else if (rot === 2) path.push('180');
          else if (rot === 3) path.push('CCW');
          const dx = x - spawn.x;
          for (let s = 0; s < Math.abs(dx); s++) path.push(dx < 0 ? 'L' : 'R');
          path.push('HD');
        }
        recordLanding(x, gy, rot, 'none', null, -1, -1, path);
      }
    }
    return out;
  }

  // Full Reachability BFS from Spawn (with fast sky-drop entry when sky is completely clear!)
  const epoch = nextBfsEpoch();
  let head = 0;
  let tail = 0;

  const pushNode = (
    x: number,
    y: number,
    rot: number,
    parent: number,
    actCode: number,
    kickIdx: number
  ): boolean => {
    if (tail >= BFS_MAX_STATES) return false;
    if (x < BFS_X_MIN || x >= BFS_X_MIN + BFS_X_SPAN || y < 0 || y >= TOTAL_ROWS) return false;
    const vk = bfsVisitKey(x, y, rot);
    if (gBfsVisited[vk] === epoch) return false;
    gBfsVisited[vk] = epoch;
    gBfsX[tail] = x;
    gBfsY[tail] = y;
    gBfsRot[tail] = rot;
    gBfsParent[tail] = parent;
    gBfsAction[tail] = actCode;
    gBfsKick[tail] = kickIdx;
    tail++;
    return true;
  };

  const topOcc = getTopOccupiedRowBits(rows);
  // If stack is well below spawn, fast-drop all open-sky (x, rot) directly onto the surface band
  // so BFS spends 100% of its budget exploring overhangs, tucks, and SRS+ kicks!
  if (topOcc >= BUFFER_ROWS + 2) {
    const bandTopY = Math.max(spawn.y, topOcc - 3);
    for (let rot = 0; rot < 4; rot++) {
      for (let x = -2; x < BOARD_COLS + 1; x++) {
        if (!isValidBits(rows, typeIdx, x, spawn.y, rot)) continue;
        // Drop smoothly to the surface band (or ground if board is empty)
        const gy = getGhostYBits(rows, typeIdx, x, spawn.y, rot);
        const startY = Math.min(gy, bandTopY);
        if (isValidBits(rows, typeIdx, x, startY, rot)) {
          // Record straight hard drop immediately
          let straightPath: BotMoveInput[] | undefined;
          if (capturePath) {
            straightPath = [];
            if (rot === 1) straightPath.push('CW');
            else if (rot === 2) straightPath.push('180');
            else if (rot === 3) straightPath.push('CCW');
            const dx = x - spawn.x;
            for (let s = 0; s < Math.abs(dx); s++) straightPath.push(dx < 0 ? 'L' : 'R');
            straightPath.push('HD');
          }
          recordLanding(x, gy, rot as RotationState, 'none', null, -1, -1, straightPath);
          // Seed BFS at both the surface band (for side tucks under overhangs) and landing row (for SRS kicks!)
          pushNode(x, startY, rot, -1, 0, -1);
          if (gy !== startY) {
            pushNode(x, gy, rot, -1, 3, -1);
          }
        }
      }
    }
  } else {
    // High stack: strict BFS from exact spawn position so top-out / ceiling obstacles are respected
    pushNode(spawn.x, spawn.y, 0, -1, 0, -1);
  }

  const maxExpand = capturePath ? 1400 : 820;

  while (head < tail && head < maxExpand) {
    const idx = head++;
    const x = gBfsX[idx];
    const y = gBfsY[idx];
    const rot = gBfsRot[idx] as RotationState;
    const actCode = gBfsAction[idx];
    const kickIdx = gBfsKick[idx];

    const grounded = !isValidBits(rows, typeIdx, x, y + 1, rot);
    if (grounded) {
      const lastDir = ACTION_CODE_TO_ROT_DIR[actCode];
      const spin =
        lastDir !== null
          ? detectSpinBits(rows, type, typeIdx, x, y, rot, lastDir, kickIdx)
          : 'none';
      if (spin !== 'none' || hasRoofAboveBits(rows, typeIdx, x, y, rot) || topOcc < BUFFER_ROWS + 2) {
        recordLanding(
          x,
          y,
          rot,
          spin,
          spin !== 'none' ? lastDir : null,
          spin !== 'none' ? kickIdx : -1,
          idx
        );
      }
    }

    // 1. Soft Drop 1 row (enables sliding into overhangs at any row!)
    if (!grounded) {
      pushNode(x, y + 1, rot, idx, 3, -1);
    }

    // 2. Horizontal Left / Right (only expand in active surface band or when high stack)
    if (y >= topOcc - 3 || topOcc < BUFFER_ROWS + 2) {
      if (isValidBits(rows, typeIdx, x - 1, y, rot)) {
        pushNode(x - 1, y, rot, idx, 1, -1);
      }
      if (isValidBits(rows, typeIdx, x + 1, y, rot)) {
        pushNode(x + 1, y, rot, idx, 2, -1);
      }
    }

    // 3. SRS+ Rotations (CW, CCW, 180°) with exact Wall Kick resolution
    if (grounded || y >= topOcc - 3 || topOcc < BUFFER_ROWS + 2) {
      for (let d = 0; d < 3; d++) {
        const { dir, code } = ROT_DIRS[d];
        const toRot = getNextRot(rot, dir);
        const kicks = getWallKicks(type, rot, toRot, dir);
        for (let k = 0; k < kicks.length; k++) {
          const kx = x + kicks[k][0];
          const ky = y + kicks[k][1];
          if (isValidBits(rows, typeIdx, kx, ky, toRot)) {
            // Check immediate spin landing even if (kx, ky, toRot) was visited earlier via non-rotation!
            if (!isValidBits(rows, typeIdx, kx, ky + 1, toRot)) {
              const spin = detectSpinBits(rows, type, typeIdx, kx, ky, toRot, dir, k);
              if (spin !== 'none') {
                let spinPath: BotMoveInput[] | undefined;
                if (capturePath) {
                  spinPath = reconstructPath(idx);
                  spinPath.pop(); // remove trailing HD
                  spinPath.push(ACTION_CODE_TO_INPUT[code], 'HD');
                }
                recordLanding(kx, ky, toRot, spin, dir, k, idx, spinPath);
              }
            }
            pushNode(kx, ky, toRot, idx, code, k);
            break; // First valid SRS+ kick wins just like live gameplay
          }
        }
      }
    }
  }

  return out;
}

// ============================================================================
// Multi-Ply Beam Search (Depth 1..3, Hold Tracking, Top-K Pruning, PC Hunter)
// ============================================================================

interface BeamState {
  rows: Uint16Array;
  metrics: BitBoardMetrics;
  holdType: PieceType | null;
  queueIdx: number;
  b2b: number;
  combo: number;
  accumActionScore: number;
  totalScore: number;
  rootCandidate: CandidatePlacement;
  foundMultiPlyPC: boolean;
}

function hasUpcomingPiece(
  target: PieceType,
  holdType: PieceType | null,
  queue: PieceType[],
  startIdx: number
): boolean {
  if (holdType === target) return true;
  const end = Math.min(queue.length, startIdx + 3);
  for (let i = startIdx; i < end; i++) {
    if (queue[i] === target) return true;
  }
  return false;
}

function selectDiverseTopK<T extends { totalScore: number }>(
  items: T[],
  k: number,
  isSpecial?: (item: T) => boolean
): T[] {
  items.sort((a, b) => b.totalScore - a.totalScore);
  if (items.length <= k) return items;
  const selected = items.slice(0, k);
  if (isSpecial) {
    let added = 0;
    for (let i = k; i < items.length && added < 2; i++) {
      if (isSpecial(items[i])) {
        selected[selected.length - 1 - added] = items[i];
        added++;
      }
    }
  }
  return selected;
}

/**
 * Competitive TETR.IO Bot Move Finder (VinceHD X/U-Rank caliber):
 * - True Reachability BFS across overhangs, soft drops, and SRS+ CW/CCW/180° Wall Kicks
 * - Multi-Ply Beam Search (Depth 1..3, Top-K pruning) with Hold tracking at every ply
 * - Dynamic Upstack (Anti-Skim, 9-0/6-3 Well, TSD/TST/B2B) vs Downstack (Combo/Hole Uncovering)
 * - Real Intelligence Scaling across Easy, Medium, Hard (S/SS), and Pro/VinceHD (X/U)
 */
export function computeBotMove(
  board: BoardGrid,
  activeType: PieceType,
  holdType: PieceType | null,
  queue: PieceType[],
  canHold: boolean,
  currentB2B: number,
  currentCombo: number,
  config: BotConfig,
  incomingGarbage = 0
): BotDecision | null {
  const profile = resolveBotIntelligence(config);
  const rootRows = boardToBitRows(board);
  const rootMetrics = analyzeBitBoard(rootRows, profile.allowTSpins);

  const upcomingHasT = hasUpcomingPiece('T', holdType, queue, 0);
  const upcomingHasI = hasUpcomingPiece('I', holdType, queue, 0);

  // Ply 1 (Root): Active Piece + Optional Hold Swap
  const rootCands = enumerateReachableCandidates(
    rootRows,
    rootMetrics,
    activeType,
    false,
    currentB2B,
    currentCombo,
    incomingGarbage,
    upcomingHasT,
    upcomingHasI,
    config,
    profile,
    profile.allowTSpins,
    true
  );

  if (canHold && profile.allowHold) {
    const swapType = holdType ?? queue[0] ?? null;
    if (swapType && swapType !== activeType) {
      const holdCands = enumerateReachableCandidates(
        rootRows,
        rootMetrics,
        swapType,
        true,
        currentB2B,
        currentCombo,
        incomingGarbage,
        upcomingHasT,
        upcomingHasI,
        config,
        profile,
        profile.allowTSpins,
        true
      );
      for (let i = 0; i < holdCands.length; i++) {
        rootCands.push(holdCands[i]);
      }
    }
  }

  if (rootCands.length === 0) return null;

  rootCands.sort((a, b) => b.totalScore - a.totalScore);

  let bestCand = rootCands[0];
  let bestScore = bestCand.totalScore;
  let foundMultiPlyPC = false;

  // Immediate 1-Ply All Clear -> take instantly!
  if (!bestCand.isAllClear) {
    // Easy / Medium deliberate human-like imperfection (never triggers on Hard/VinceHD)
    if (profile.depth === 1 && profile.mistakeRate > 0 && rootCands.length > 1) {
      // Deterministic-feeling fast jitter based on board state & piece count
      const hash =
        ((rootMetrics.filledCells * 31 + rootMetrics.nonWellBumpiness * 17 + currentB2B * 13) ^
          PIECE_TO_IDX[activeType]) &
        255;
      if (hash / 256 < profile.mistakeRate) {
        const maxPick = Math.min(rootCands.length - 1, 3);
        const pickIdx = 1 + (hash % maxPick);
        // Only take suboptimal move if it doesn't critically endanger top-out
        if (rootCands[pickIdx].nextMetrics.maxHeight <= 15) {
          bestCand = rootCands[pickIdx];
          bestScore = bestCand.totalScore;
        }
      }
    }

    // Dedicated 2-Ply Perfect Clear Hunter when stack is low (<= 28 filled cells)
    if (profile.depth >= 2 && rootMetrics.filledCells <= 28 && queue.length > 0) {
      const pcViable = rootCands
        .filter(
          (c) =>
            c.nextMetrics.filledCells > 0 &&
            c.nextMetrics.filledCells <= 16 &&
            c.nextMetrics.filledCells % 4 === 0 &&
            c.nextMetrics.maxHeight <= 4
        )
        .slice(0, 14);

      for (const cand of pcViable) {
        const nextIdx = cand.useHold && holdType === null ? 1 : 0;
        const nextType = queue[nextIdx] ?? null;
        const nextHold = cand.useHold ? activeType : holdType;
        const p2List: Array<{ t: PieceType; held: boolean }> = [];
        if (nextType) p2List.push({ t: nextType, held: false });
        if (profile.allowHold && nextHold && nextHold !== nextType) {
          p2List.push({ t: nextHold, held: true });
        }
        for (const p2 of p2List) {
          const c2s = enumerateReachableCandidates(
            cand.nextRows,
            cand.nextMetrics,
            p2.t,
            p2.held,
            cand.nextB2B,
            cand.nextCombo,
            0,
            false,
            false,
            config,
            profile,
            false,
            false
          );
          if (c2s.some((c2) => c2.isAllClear)) {
            bestCand = cand;
            bestScore = cand.totalScore + 36000;
            foundMultiPlyPC = true;
            break;
          }
        }
        if (foundMultiPlyPC) break;
      }
    }

    // Multi-Ply Beam Search (Depth 2 or Depth 3, keeping Top-K states at each ply!)
    if (!foundMultiPlyPC && profile.depth >= 2 && queue.length > 0) {
      const K = profile.beamWidth;
      const topRoot = selectDiverseTopK(
        rootCands,
        K,
        (c) => c.spin !== 'none' || c.linesCleared >= 4 || c.nextMetrics.tSpinSlots > 0
      );

      let beam: BeamState[] = topRoot.map((cand) => ({
        rows: cand.nextRows,
        metrics: cand.nextMetrics,
        holdType: cand.useHold ? activeType : holdType,
        queueIdx: cand.useHold && holdType === null ? 1 : 0,
        b2b: cand.nextB2B,
        combo: cand.nextCombo,
        accumActionScore: cand.actionScore,
        totalScore: cand.totalScore,
        rootCandidate: cand,
        foundMultiPlyPC: false,
      }));

      const discounts = [1.0, 0.88, 0.76];

      for (let ply = 1; ply < profile.depth; ply++) {
        const nextBeam: BeamState[] = [];
        const discount = discounts[ply] ?? 0.72;
        const useBfsThisPly = profile.allowTSpins && ply === 1;

        for (let b = 0; b < beam.length; b++) {
          const node = beam[b];
          const curPiece = queue[node.queueIdx];
          if (!curPiece) {
            nextBeam.push(node);
            continue;
          }

          const hasT = hasUpcomingPiece('T', node.holdType, queue, node.queueIdx + 1);
          const hasI = hasUpcomingPiece('I', node.holdType, queue, node.queueIdx + 1);
          const remGarbage = Math.max(0, incomingGarbage - node.rootCandidate.attack);

          // Branch A: Play queue[queueIdx] directly
          const expandPiece = (piece: PieceType, usedHold: boolean) => {
            const cands = enumerateReachableCandidates(
              node.rows,
              node.metrics,
              piece,
              usedHold,
              node.b2b,
              node.combo,
              remGarbage,
              hasT,
              hasI,
              config,
              profile,
              useBfsThisPly,
              false
            );
            if (cands.length === 0) return;

            // Keep best 3 continuations per beam branch to keep memory & CPU ultra-lean
            cands.sort((x, y) => y.totalScore - x.totalScore);
            const limit = Math.min(cands.length, ply === profile.depth - 1 ? 1 : 3);
            for (let i = 0; i < limit; i++) {
              const c = cands[i];
              const accumAction = node.accumActionScore + c.actionScore * discount;
              const combined = accumAction + c.boardScore;
              nextBeam.push({
                rows: c.nextRows,
                metrics: c.nextMetrics,
                holdType: usedHold ? curPiece : node.holdType,
                queueIdx: node.queueIdx + (usedHold && node.holdType === null ? 2 : 1),
                b2b: c.nextB2B,
                combo: c.nextCombo,
                accumActionScore: accumAction,
                totalScore: combined,
                rootCandidate: node.rootCandidate,
                foundMultiPlyPC: node.foundMultiPlyPC || c.isAllClear,
              });
            }
          };

          expandPiece(curPiece, false);

          // Branch B: Swap with Hold (if enabled)
          if (profile.allowHold) {
            const altPiece = node.holdType ?? queue[node.queueIdx + 1] ?? null;
            if (altPiece && altPiece !== curPiece) {
              expandPiece(altPiece, true);
            }
          }
        }

        if (nextBeam.length === 0) break;
        beam = selectDiverseTopK(nextBeam, K);
      }

      if (beam.length > 0) {
        beam.sort((a, b) => b.totalScore - a.totalScore);
        bestCand = beam[0].rootCandidate;
        bestScore = beam[0].totalScore;
        foundMultiPlyPC = beam[0].foundMultiPlyPC;
      }
    }
  }

  // Generate crisp tactical reasoning for the live Decision Log
  const holdTag = bestCand.useHold ? `Hold→${bestCand.piece.type} · ` : '';
  const modeTag = bestCand.downstacking ? '[DOWNSTACK] ' : '';
  let reason = '';

  if (bestCand.isAllClear) {
    reason = `${holdTag}ALL CLEAR (+${bestCand.attack} ATK) — board wipe!`;
  } else if (foundMultiPlyPC) {
    reason = `${holdTag}PC Setup (${profile.depth}-ply All Clear!)`;
  } else if (bestCand.spin === 'tspin' && bestCand.linesCleared >= 1) {
    const names = ['', 'Single', 'Double', 'Triple'];
    reason = `${holdTag}T-Spin ${names[bestCand.linesCleared] ?? ''} (+${bestCand.attack} ATK) — B2B spike`;
  } else if (bestCand.spin === 'tspin-mini' && bestCand.linesCleared >= 1) {
    reason = `${holdTag}T-Spin Mini (+${bestCand.attack} ATK) — preserves B2B`;
  } else if ((bestCand.spin === 'allspin' || bestCand.spin === 'spin180') && bestCand.linesCleared >= 1) {
    const names = ['', 'Single', 'Double', 'Triple'];
    const tag180 = bestCand.spin === 'spin180' ? '180° ' : '';
    reason = `${holdTag}${tag180}${bestCand.piece.type}-Spin ${names[bestCand.linesCleared] ?? ''} (+${bestCand.attack} ATK)`;
  } else if (bestCand.linesCleared === 4) {
    reason = `${holdTag}Quad (+${bestCand.attack} ATK) — B2B well spike`;
  } else if (bestCand.downstacking && bestCand.nextCombo >= 1 && bestCand.linesCleared > 0) {
    reason = `${modeTag}${holdTag}Combo ×${bestCand.nextCombo} (+${bestCand.attack} ATK) — downstack cancel`;
  } else if (bestCand.nextMetrics.holes < rootMetrics.holes) {
    reason = `${modeTag}${holdTag}Downstack — uncovered ${rootMetrics.holes - bestCand.nextMetrics.holes} hole(s)`;
  } else if (bestCand.nextMetrics.tSpinSlots > rootMetrics.tSpinSlots) {
    reason = `${holdTag}Sculpting T-Spin Double overhang for T`;
  } else if (bestCand.nextMetrics.holes === 0 && bestCand.nextMetrics.wellDepth >= 2) {
    const wellLabel = bestCand.nextMetrics.wellCol === 6 ? '6-3' : '9-0';
    reason = `${holdTag}Clean ${wellLabel} stack · Col ${bestCand.nextMetrics.wellCol + 1} well (${bestCand.nextMetrics.wellDepth} deep)`;
  } else {
    reason = `${modeTag}${holdTag}Clean placement · bump ${bestCand.nextMetrics.nonWellBumpiness} · H${bestCand.nextMetrics.maxHeight}`;
  }

  return {
    piece: bestCand.piece,
    useHold: bestCand.useHold,
    spin: bestCand.spin,
    lastRotateDir: bestCand.lastRotateDir,
    kickIndex: bestCand.kickIndex,
    linesCleared: bestCand.linesCleared,
    attack: bestCand.attack,
    isAllClear: bestCand.isAllClear,
    score: bestScore,
    reason,
    mode: bestCand.downstacking ? 'downstack' : 'upstack',
    movePath: bestCand.movePath,
  };
}
