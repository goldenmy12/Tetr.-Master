import {
  ActivePiece,
  BLITZ_DURATION_MS,
  BOARD_COLS,
  BoardDiagnostics,
  BoardGrid,
  BUFFER_ROWS,
  CellValue,
  ClearEvent,
  FinesseReport,
  GameMode,
  HeatmapData,
  LiveStats,
  PIECE_TYPES,
  PieceType,
  RotationDir,
  RotationState,
  SpinKind,
  TOTAL_ROWS,
  VISIBLE_ROWS,
} from './types';
import { getNextRotation, getPieceCells, getSpawnPosition, getWallKicks } from './srs';
import { evaluateFinesse } from './finesse';

export function createEmptyBoard(): BoardGrid {
  return Array.from({ length: TOTAL_ROWS }, () => Array(BOARD_COLS).fill(null));
}

export function cloneBoard(board: BoardGrid): BoardGrid {
  return board.map((row) => [...row]);
}

export function createEmptyMatrix20x10(): number[][] {
  return Array.from({ length: VISIBLE_ROWS }, () => Array(BOARD_COLS).fill(0));
}

export function createEmptyHeatmap(): HeatmapData {
  const byPiece = {} as Record<PieceType, number[][]>;
  const faultsByPiece = {} as Record<PieceType, number>;
  const placementsByPiece = {} as Record<PieceType, number>;
  for (const p of PIECE_TYPES) {
    byPiece[p] = createEmptyMatrix20x10();
    faultsByPiece[p] = 0;
    placementsByPiece[p] = 0;
  }
  return {
    totalLocks: createEmptyMatrix20x10(),
    byPiece,
    holesCreated: createEmptyMatrix20x10(),
    faultsByCol: Array(BOARD_COLS).fill(0),
    faultsByPiece,
    placementsByPiece,
  };
}

// Seedable PRNG (Mulberry32) for deterministic unit tests
export function createRng(seed?: number): () => number {
  let a = (seed ?? Date.now()) >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generate7Bag(rng: () => number): PieceType[] {
  const bag: PieceType[] = [...PIECE_TYPES];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

export function getBlitzGravityForLevel(level: number): number {
  // Progressive TETR.IO BLITZ speed curve (Level 1 -> 15+)
  const table = [
    0.02, 0.035, 0.055, 0.08, 0.12, 0.17, 0.24, 0.34, 0.48, 0.68, 0.95, 1.35, 2.0, 4.0, 20.0,
  ];
  const idx = Math.max(0, Math.min(table.length - 1, level - 1));
  return table[idx];
}

export function isValidPosition(
  board: BoardGrid,
  type: PieceType,
  x: number,
  y: number,
  rotation: RotationState
): boolean {
  const cells = getPieceCells(type, x, y, rotation);
  for (const cell of cells) {
    if (cell.x < 0 || cell.x >= BOARD_COLS || cell.y < 0 || cell.y >= TOTAL_ROWS) {
      return false;
    }
    if (board[cell.y][cell.x] !== null) {
      return false;
    }
  }
  return true;
}

export function getGhostY(board: BoardGrid, piece: ActivePiece): number {
  let y = piece.y;
  while (isValidPosition(board, piece.type, piece.x, y + 1, piece.rotation)) {
    y++;
  }
  return y;
}

export interface RotateResult {
  success: boolean;
  piece: ActivePiece;
  kickIndex: number;
  kickOffset: [number, number];
  isSpinSlot: boolean;
}

export function tryRotatePiece(
  board: BoardGrid,
  piece: ActivePiece,
  dir: RotationDir
): RotateResult {
  const nextRot = getNextRotation(piece.rotation, dir);
  const kicks = getWallKicks(piece.type, piece.rotation, nextRot, dir);

  for (let i = 0; i < kicks.length; i++) {
    const [dx, dy] = kicks[i];
    const nx = piece.x + dx;
    const ny = piece.y + dy;
    if (isValidPosition(board, piece.type, nx, ny, nextRot)) {
      const nextPiece: ActivePiece = { ...piece, x: nx, y: ny, rotation: nextRot };
      const spinCheck = detectSpin(board, nextPiece, true, dir, i);
      return {
        success: true,
        piece: nextPiece,
        kickIndex: i,
        kickOffset: [dx, dy],
        isSpinSlot: spinCheck !== 'none',
      };
    }
  }

  return {
    success: false,
    piece,
    kickIndex: -1,
    kickOffset: [0, 0],
    isSpinSlot: false,
  };
}

export function isImmobile(board: BoardGrid, piece: ActivePiece): boolean {
  return (
    !isValidPosition(board, piece.type, piece.x, piece.y - 1, piece.rotation) &&
    !isValidPosition(board, piece.type, piece.x - 1, piece.y, piece.rotation) &&
    !isValidPosition(board, piece.type, piece.x + 1, piece.y, piece.rotation) &&
    !isValidPosition(board, piece.type, piece.x, piece.y + 1, piece.rotation)
  );
}

/**
 * Detects T-Spin (Full & Mini via 3-corner rule + 5th kick), TETR.IO 180° Spins, and All-Spins.
 */
export function detectSpin(
  board: BoardGrid,
  piece: ActivePiece,
  lastActionWasRotate: boolean,
  lastRotateDir: RotationDir | null,
  lastKickIndex: number
): SpinKind {
  if (!lastActionWasRotate) return 'none';

  if (piece.type === 'T') {
    const cx = piece.x + 1;
    const cy = piece.y + 1;
    const corners: Array<[number, number]> = [
      [cx - 1, cy - 1], // 0: NW
      [cx + 1, cy - 1], // 1: NE
      [cx + 1, cy + 1], // 2: SE
      [cx - 1, cy + 1], // 3: SW
    ];

    const isOccupied = (x: number, y: number): boolean => {
      if (x < 0 || x >= BOARD_COLS || y < 0 || y >= TOTAL_ROWS) return true;
      return board[y][x] !== null;
    };

    const filledCorners = corners.map(([x, y]) => isOccupied(x, y));
    const totalFilled = filledCorners.filter(Boolean).length;

    if (totalFilled >= 3) {
      const frontPairs: Record<RotationState, [number, number]> = {
        0: [0, 1],
        1: [1, 2],
        2: [2, 3],
        3: [3, 0],
      };
      const [f1, f2] = frontPairs[piece.rotation];
      const bothFrontFilled = filledCorners[f1] && filledCorners[f2];
      if (bothFrontFilled || lastKickIndex === 4 || lastRotateDir === '180') {
        return 'tspin';
      }
      return 'tspin-mini';
    }
  }

  // All-Spin / 180-Spin detection for non-T pieces (TETR.IO immobile rule)
  if (piece.type !== 'O' && isImmobile(board, piece)) {
    return lastRotateDir === '180' ? 'spin180' : 'allspin';
  }

  return 'none';
}

export function lockAndClearLines(
  board: BoardGrid,
  piece: ActivePiece
): {
  nextBoard: BoardGrid;
  clearedRows: number[];
  clearedRowColors: CellValue[][];
  isAllClear: boolean;
  newHoleCoords: Array<{ x: number; y: number }>;
} {
  const nextBoard = cloneBoard(board);
  const cells = getPieceCells(piece.type, piece.x, piece.y, piece.rotation);

  const newHoleCoords: Array<{ x: number; y: number }> = [];
  for (const c of cells) {
    if (c.y >= 0 && c.y < TOTAL_ROWS && c.x >= 0 && c.x < BOARD_COLS) {
      nextBoard[c.y][c.x] = piece.type;
    }
  }
  for (const c of cells) {
    const belowY = c.y + 1;
    if (belowY < TOTAL_ROWS && nextBoard[belowY][c.x] === null) {
      if (belowY >= BUFFER_ROWS) {
        newHoleCoords.push({ x: c.x, y: belowY - BUFFER_ROWS });
      }
    }
  }

  const clearedRows: number[] = [];
  const clearedRowColors: CellValue[][] = [];
  const remaining: BoardGrid = [];
  for (let r = 0; r < TOTAL_ROWS; r++) {
    if (nextBoard[r].every((cell) => cell !== null)) {
      clearedRows.push(r);
      clearedRowColors.push([...nextBoard[r]]);
    } else {
      remaining.push(nextBoard[r]);
    }
  }

  while (remaining.length < TOTAL_ROWS) {
    remaining.unshift(Array(BOARD_COLS).fill(null));
  }

  const isAllClear =
    clearedRows.length > 0 &&
    remaining.every((row) => row.every((cell) => cell === null));

  return {
    nextBoard: remaining,
    clearedRows,
    clearedRowColors,
    isAllClear,
    newHoleCoords,
  };
}

export function calculateAttack(
  linesCleared: number,
  spin: SpinKind,
  isB2B: boolean,
  combo: number,
  isAllClear: boolean
): number {
  let base = 0;
  if (spin === 'tspin') {
    base = linesCleared === 1 ? 2 : linesCleared === 2 ? 4 : linesCleared === 3 ? 6 : 0;
  } else if (spin === 'tspin-mini') {
    base = linesCleared >= 2 ? 2 : 0;
  } else if (spin === 'allspin' || spin === 'spin180') {
    base = linesCleared === 1 ? 1 : linesCleared === 2 ? 2 : linesCleared === 3 ? 4 : 0;
  } else {
    base = linesCleared === 2 ? 1 : linesCleared === 3 ? 2 : linesCleared === 4 ? 4 : 0;
  }

  if (linesCleared > 0 && isB2B && (linesCleared === 4 || spin !== 'none')) {
    base += 1;
  }
  if (combo >= 2 && linesCleared > 0) {
    base += Math.min(4, Math.floor(combo / 2));
  }
  if (isAllClear) {
    base += 10;
  }
  return base;
}

export function calculateScoreDelta(
  linesCleared: number,
  spin: SpinKind,
  isB2B: boolean,
  combo: number,
  isAllClear: boolean,
  level: number
): number {
  let base = 0;
  if (spin === 'tspin') {
    base = [400, 800, 1200, 1600][linesCleared] ?? 1600;
  } else if (spin === 'tspin-mini') {
    base = [100, 200, 400, 800][linesCleared] ?? 400;
  } else if (spin === 'allspin' || spin === 'spin180') {
    base = [200, 500, 900, 1300][linesCleared] ?? 900;
  } else {
    base = [0, 100, 300, 500, 800][linesCleared] ?? 800;
  }

  if (linesCleared > 0 && isB2B && (linesCleared === 4 || spin !== 'none')) {
    base = Math.round(base * 1.5);
  }

  let total = base * level;
  if (combo >= 1 && linesCleared > 0) {
    total += 50 * combo * level;
  }
  if (isAllClear) {
    total += 3500 * level;
  }
  return total;
}

export function formatClearLabel(
  linesCleared: number,
  spin: SpinKind,
  spinPiece: PieceType,
  isAllClear: boolean,
  used180: boolean
): string {
  if (isAllClear) return 'ALL CLEAR';
  const lineNames = ['', 'SINGLE', 'DOUBLE', 'TRIPLE', 'QUAD'];
  const name = lineNames[linesCleared] ?? '';

  if (spin === 'tspin') {
    return linesCleared > 0 ? `T-SPIN ${name}` : 'T-SPIN';
  }
  if (spin === 'tspin-mini') {
    return linesCleared > 0 ? `T-SPIN MINI ${name}` : 'T-SPIN MINI';
  }
  if (spin === 'spin180') {
    return linesCleared > 0 ? `180° ${spinPiece}-SPIN ${name}` : `180° ${spinPiece}-SPIN`;
  }
  if (spin === 'allspin') {
    return linesCleared > 0 ? `${spinPiece}-SPIN ${name}` : `${spinPiece}-SPIN`;
  }
  if (linesCleared === 4) return 'QUAD';
  if (used180 && linesCleared > 0) return `180° ${name}`;
  return name;
}

export function analyzeBoard(board: BoardGrid): BoardDiagnostics {
  const columnHeights = Array(BOARD_COLS).fill(0);
  let holes = 0;
  let filledCells = 0;
  let blackCells = 0;
  let whiteCells = 0;

  for (let c = 0; c < BOARD_COLS; c++) {
    let foundTop = false;
    for (let r = 0; r < TOTAL_ROWS; r++) {
      if (board[r][c] !== null) {
        filledCells++;
        if ((r + c) % 2 === 0) blackCells++;
        else whiteCells++;
        if (!foundTop) {
          foundTop = true;
          columnHeights[c] = TOTAL_ROWS - r;
        }
      } else if (foundTop) {
        holes++;
      }
    }
  }

  let bumpiness = 0;
  for (let c = 0; c < BOARD_COLS - 1; c++) {
    bumpiness += Math.abs(columnHeights[c] - columnHeights[c + 1]);
  }

  const maxHeight = Math.max(...columnHeights);
  const avgHeight = columnHeights.reduce((a, b) => a + b, 0) / BOARD_COLS;

  let wellCol = 9;
  let minH = Infinity;
  for (let c = 0; c < BOARD_COLS; c++) {
    if (columnHeights[c] < minH) {
      minH = columnHeights[c];
      wellCol = c;
    }
  }
  const leftH = wellCol > 0 ? columnHeights[wellCol - 1] : 20;
  const rightH = wellCol < BOARD_COLS - 1 ? columnHeights[wellCol + 1] : 20;
  const wellDepth = Math.max(0, Math.min(leftH, rightH) - minH);

  return {
    holes,
    bumpiness,
    maxHeight,
    avgHeight,
    wellCol,
    wellDepth,
    filledCells,
    cellsMod4: filledCells % 4,
    parityDiff: Math.abs(blackCells - whiteCells),
    columnHeights,
  };
}

export function boardToAscii(board: BoardGrid): string {
  const lines: string[] = [];
  for (let r = BUFFER_ROWS; r < TOTAL_ROWS; r++) {
    const rowStr = board[r].map((c) => (c ? c : '.')).join('');
    lines.push(rowStr);
  }
  let firstNonEmpty = lines.findIndex((row) => row !== '..........');
  if (firstNonEmpty === -1) return '(Empty Board)';
  firstNonEmpty = Math.min(firstNonEmpty, Math.max(0, lines.length - 10));
  return lines.slice(firstNonEmpty).join('\n');
}

export class TetrisEngine {
  mode: GameMode;
  board: BoardGrid;
  active: ActivePiece;
  hold: PieceType | null = null;
  canHold = true;
  queue: PieceType[] = [];
  heatmap: HeatmapData;
  stats: LiveStats;
  isToppedOut = false;
  isGoalComplete = false;

  private rng: () => number;
  private pieceKeysThisTurn = 0;
  private used180ThisTurn = false;
  private usedSoftDropThisTurn = false;
  private lastActionWasRotate = false;
  private lastRotateDir: RotationDir | null = null;
  private lastKickIndex = -1;
  private undoStack: Array<{
    board: BoardGrid;
    active: ActivePiece;
    hold: PieceType | null;
    queue: PieceType[];
  }> = [];

  constructor(mode: GameMode = 'sprint40', seed?: number) {
    this.mode = mode;
    this.rng = createRng(seed);
    this.board = createEmptyBoard();
    this.heatmap = createEmptyHeatmap();
    this.stats = this.createInitialStats(mode);
    this.refillQueue();
    this.active = this.spawnNext();
  }

  private createInitialStats(mode: GameMode): LiveStats {
    return {
      elapsedMs: 0,
      timeRemainingMs: mode === 'blitz' ? BLITZ_DURATION_MS : 0,
      score: 0,
      level: 1,
      lines: 0,
      targetLines: mode === 'sprint40' ? 40 : mode === 'finesse' ? 20 : 0,
      pieces: 0,
      keysPressed: 0,
      pps: 0,
      lpm: 0,
      kpp: 0,
      kps: 0,
      finessePercent: 100,
      finesseFaults: 0,
      perfectPieces: 0,
      combo: -1,
      maxCombo: 0,
      b2b: 0,
      maxB2B: 0,
      tspins: 0,
      spins180: 0,
      allClears: 0,
      pcChain: 0,
      attackSent: 0,
      apm: 0,
      lastClear: null,
      lastFinesse: null,
    };
  }

  reset(mode?: GameMode, seed?: number): void {
    if (mode) this.mode = mode;
    this.rng = createRng(seed);
    this.board = createEmptyBoard();
    this.hold = null;
    this.canHold = true;
    this.queue = [];
    this.heatmap = createEmptyHeatmap();
    this.stats = this.createInitialStats(this.mode);
    this.isToppedOut = false;
    this.isGoalComplete = false;
    this.undoStack = [];
    this.refillQueue();
    this.active = this.spawnNext();
  }

  private refillQueue(): void {
    while (this.queue.length < 14) {
      this.queue.push(...generate7Bag(this.rng));
    }
  }

  private spawnNext(): ActivePiece {
    this.refillQueue();
    const type = this.queue.shift()!;
    const spawn = getSpawnPosition(type);
    this.pieceKeysThisTurn = 0;
    this.used180ThisTurn = false;
    this.usedSoftDropThisTurn = false;
    this.lastActionWasRotate = false;
    this.lastRotateDir = null;
    this.lastKickIndex = -1;

    const piece: ActivePiece = {
      type,
      x: spawn.x,
      y: spawn.y,
      rotation: spawn.rotation,
    };

    if (!isValidPosition(this.board, piece.type, piece.x, piece.y, piece.rotation)) {
      if (this.mode === 'zen') {
        // ZEN mode never Game Overs: automatically clears board and continues smoothly
        this.board = createEmptyBoard();
      } else {
        this.isToppedOut = true;
      }
    }
    return piece;
  }

  private saveUndoSnapshot(): void {
    if (this.mode !== 'zen' && this.mode !== 'allclear') return;
    this.undoStack.push({
      board: cloneBoard(this.board),
      active: { ...this.active },
      hold: this.hold,
      queue: [...this.queue],
    });
    if (this.undoStack.length > 30) {
      this.undoStack.shift();
    }
  }

  undo(): boolean {
    const snap = this.undoStack.pop();
    if (!snap) return false;
    this.board = snap.board;
    this.active = snap.active;
    this.hold = snap.hold;
    this.queue = snap.queue;
    this.canHold = true;
    this.isToppedOut = false;
    this.pieceKeysThisTurn = 0;
    return true;
  }

  clearBoard(): void {
    this.board = createEmptyBoard();
    this.isToppedOut = false;
  }

  /**
   * Pushes `count` rows of TETR.IO garbage ('G') up from the bottom with a single clean gap column.
   * Guarantees zero disappearing garbage rows and accurately detects top-out overflow.
   */
  addGarbageLines(count: number, holeCol?: number, messiness = 0.25): {
    added: number;
    toppedOut: boolean;
  } {
    if (count <= 0 || this.isToppedOut || this.isGoalComplete) {
      return { added: 0, toppedOut: this.isToppedOut };
    }
    const nextBoard = cloneBoard(this.board);
    let col = holeCol ?? Math.floor(this.rng() * BOARD_COLS);
    let added = 0;

    for (let i = 0; i < count; i++) {
      if (i > 0 && this.rng() < messiness) {
        let nextCol = Math.floor(this.rng() * BOARD_COLS);
        if (nextCol === col) {
          nextCol = (col + 1 + Math.floor(this.rng() * (BOARD_COLS - 1))) % BOARD_COLS;
        }
        col = nextCol;
      }
      const evictedTopRow = nextBoard.shift();
      const garbageRow = Array.from({ length: BOARD_COLS }, (_, c) =>
        c === col ? null : ('G' as const)
      );
      nextBoard.push(garbageRow);
      added++;

      // If occupied blocks were pushed above the 40-row ceiling, top out immediately
      if (evictedTopRow && evictedTopRow.some((cell) => cell !== null)) {
        this.board = nextBoard;
        this.isToppedOut = true;
        return { added, toppedOut: true };
      }

      // Lift active piece upward if rising garbage intersects it
      if (!isValidPosition(nextBoard, this.active.type, this.active.x, this.active.y, this.active.rotation)) {
        let lifted = false;
        for (let shiftUp = 1; shiftUp <= 4; shiftUp++) {
          if (
            isValidPosition(
              nextBoard,
              this.active.type,
              this.active.x,
              this.active.y - shiftUp,
              this.active.rotation
            )
          ) {
            this.active = { ...this.active, y: this.active.y - shiftUp };
            lifted = true;
            break;
          }
        }
        if (!lifted) {
          this.board = nextBoard;
          this.isToppedOut = true;
          return { added, toppedOut: true };
        }
      }
    }

    this.board = nextBoard;
    return { added, toppedOut: false };
  }

  /**
   * Loads an interactive Spin Practice scenario onto the bottom of the 10x40 board
   * and spawns the exact practice piece ready for execution.
   */
  loadSpinDrill(
    asciiRows: string[],
    piece: PieceType,
    extraQueue: PieceType[] = []
  ): void {
    this.board = createEmptyBoard();
    this.isToppedOut = false;
    this.isGoalComplete = false;
    this.hold = null;
    this.canHold = true;
    const startRow = TOTAL_ROWS - asciiRows.length;
    for (let i = 0; i < asciiRows.length; i++) {
      const rowStr = asciiRows[i];
      const boardRow = startRow + i;
      if (boardRow < 0 || boardRow >= TOTAL_ROWS) continue;
      for (let c = 0; c < Math.min(BOARD_COLS, rowStr.length); c++) {
        const ch = rowStr[c];
        if (ch === '.' || ch === ' ') {
          this.board[boardRow][c] = null;
        } else if (
          ch === 'I' ||
          ch === 'O' ||
          ch === 'T' ||
          ch === 'S' ||
          ch === 'Z' ||
          ch === 'J' ||
          ch === 'L' ||
          ch === 'G'
        ) {
          this.board[boardRow][c] = ch;
        } else {
          this.board[boardRow][c] = 'G';
        }
      }
    }
    const spawn = getSpawnPosition(piece);
    this.active = { type: piece, x: spawn.x, y: spawn.y, rotation: spawn.rotation };
    this.queue = [...extraQueue, piece, piece, piece, piece, piece];
    this.pieceKeysThisTurn = 0;
    this.used180ThisTurn = false;
    this.usedSoftDropThisTurn = false;
    this.lastActionWasRotate = false;
    this.lastRotateDir = null;
    this.lastKickIndex = -1;
  }

  recordTime(dtMs: number): boolean {
    if (this.isToppedOut || this.isGoalComplete) return false;
    this.stats.elapsedMs += dtMs;
    if (this.mode === 'blitz') {
      this.stats.timeRemainingMs = Math.max(0, BLITZ_DURATION_MS - this.stats.elapsedMs);
      if (this.stats.timeRemainingMs <= 0) {
        this.isGoalComplete = true;
        this.recomputeRates();
        return true; // Signals Blitz time-up completion
      }
    }
    this.recomputeRates();
    return false;
  }

  private recomputeRates(): void {
    const sec = Math.max(0.001, this.stats.elapsedMs / 1000);
    this.stats.pps = this.stats.pieces / sec;
    this.stats.lpm = (this.stats.lines / sec) * 60;
    this.stats.kps = this.stats.keysPressed / sec;
    this.stats.kpp = this.stats.pieces > 0 ? this.stats.keysPressed / this.stats.pieces : 0;
    this.stats.apm = (this.stats.attackSent / sec) * 60;
    this.stats.finessePercent =
      this.stats.pieces > 0
        ? (this.stats.perfectPieces / this.stats.pieces) * 100
        : 100;
  }

  moveHorizontal(dx: -1 | 1, countAsKeyPress = true): boolean {
    if (this.isToppedOut || this.isGoalComplete) return false;
    if (
      isValidPosition(
        this.board,
        this.active.type,
        this.active.x + dx,
        this.active.y,
        this.active.rotation
      )
    ) {
      this.active = { ...this.active, x: this.active.x + dx };
      this.lastActionWasRotate = false;
      if (countAsKeyPress) {
        this.pieceKeysThisTurn++;
        this.stats.keysPressed++;
      }
      return true;
    }
    if (countAsKeyPress) {
      this.pieceKeysThisTurn++;
      this.stats.keysPressed++;
    }
    return false;
  }

  dasToWall(dx: -1 | 1): number {
    let moved = 0;
    while (
      isValidPosition(
        this.board,
        this.active.type,
        this.active.x + dx,
        this.active.y,
        this.active.rotation
      )
    ) {
      this.active = { ...this.active, x: this.active.x + dx };
      this.lastActionWasRotate = false;
      moved++;
    }
    return moved;
  }

  softDrop(rows = 1, countAsKey = false): number {
    if (this.isToppedOut || this.isGoalComplete) return 0;
    let moved = 0;
    for (let i = 0; i < rows; i++) {
      if (
        isValidPosition(
          this.board,
          this.active.type,
          this.active.x,
          this.active.y + 1,
          this.active.rotation
        )
      ) {
        this.active = { ...this.active, y: this.active.y + 1 };
        this.lastActionWasRotate = false;
        this.usedSoftDropThisTurn = true;
        moved++;
      } else {
        break;
      }
    }
    if (countAsKey) {
      this.stats.keysPressed++;
      this.stats.score += moved; // +1 pt per soft-dropped row
    }
    return moved;
  }

  rotate(dir: RotationDir): RotateResult {
    if (this.isToppedOut || this.isGoalComplete) {
      return {
        success: false,
        piece: this.active,
        kickIndex: -1,
        kickOffset: [0, 0],
        isSpinSlot: false,
      };
    }
    this.pieceKeysThisTurn++;
    this.stats.keysPressed++;

    const res = tryRotatePiece(this.board, this.active, dir);
    if (res.success) {
      this.active = res.piece;
      this.lastActionWasRotate = true;
      this.lastRotateDir = dir;
      this.lastKickIndex = res.kickIndex;
      if (dir === '180') {
        this.used180ThisTurn = true;
      }
    }
    return res;
  }

  /**
   * Explicitly records a verified SRS+ spin action before locking (used by AI Bot moves
   * so T-Spins, L/J/Z/S/I All-Spins, and B2B chains are accurately credited inside the engine).
   */
  setLastSpinAction(dir: RotationDir | null, kickIndex = 4): void {
    if (!dir) {
      this.lastActionWasRotate = false;
      this.lastRotateDir = null;
      this.lastKickIndex = -1;
      return;
    }
    this.lastActionWasRotate = true;
    this.lastRotateDir = dir;
    this.lastKickIndex = kickIndex;
    if (dir === '180') {
      this.used180ThisTurn = true;
    }
  }

  holdPiece(): boolean {
    if (!this.canHold || this.isToppedOut || this.isGoalComplete) return false;
    this.stats.keysPressed++;
    const currentType = this.active.type;
    if (this.hold === null) {
      this.hold = currentType;
      this.active = this.spawnNext();
    } else {
      const swapType = this.hold;
      this.hold = currentType;
      const spawn = getSpawnPosition(swapType);
      this.active = {
        type: swapType,
        x: spawn.x,
        y: spawn.y,
        rotation: spawn.rotation,
      };
      this.pieceKeysThisTurn = 0;
      this.used180ThisTurn = false;
      this.usedSoftDropThisTurn = false;
      this.lastActionWasRotate = false;
      this.lastRotateDir = null;
      this.lastKickIndex = -1;
      if (!isValidPosition(this.board, this.active.type, this.active.x, this.active.y, this.active.rotation)) {
        if (this.mode === 'zen') {
          this.board = createEmptyBoard();
        } else {
          this.isToppedOut = true;
        }
      }
    }
    this.canHold = false;
    return true;
  }

  hardDrop(finesseResetOnFault = false): {
    clearEvent: ClearEvent;
    finesse: FinesseReport;
    lockedCells: Array<{ x: number; y: number }>;
    startY: number;
    droppedRows: number;
    restartedForFault: boolean;
  } {
    this.saveUndoSnapshot();
    this.stats.keysPressed++;
    const startY = this.active.y;
    const ghostY = getGhostY(this.board, this.active);
    const droppedRows = ghostY - startY;
    this.active = { ...this.active, y: ghostY };
    this.stats.score += droppedRows * 2; // +2 pts per hard-dropped row
    if (droppedRows > 0) {
      this.lastActionWasRotate = false;
    }
    return this.lockActivePiece(finesseResetOnFault, droppedRows, startY);
  }

  lockActivePiece(
    finesseResetOnFault = false,
    droppedRows = 0,
    startY = this.active.y
  ): {
    clearEvent: ClearEvent;
    finesse: FinesseReport;
    lockedCells: Array<{ x: number; y: number }>;
    startY: number;
    droppedRows: number;
    restartedForFault: boolean;
  } {
    const piece = this.active;
    const lockedCells = getPieceCells(piece.type, piece.x, piece.y, piece.rotation);

    const spin = detectSpin(
      this.board,
      piece,
      this.lastActionWasRotate,
      this.lastRotateDir,
      this.lastKickIndex
    );

    const finesse = evaluateFinesse(
      piece.type,
      piece.x,
      piece.rotation,
      this.pieceKeysThisTurn,
      this.used180ThisTurn,
      this.usedSoftDropThisTurn && spin !== 'none'
    );

    if (this.mode === 'finesse' && finesseResetOnFault && !finesse.isOptimal) {
      this.stats.finesseFaults += finesse.faults;
      this.stats.lastFinesse = finesse;
      this.heatmap.faultsByPiece[piece.type] += finesse.faults;
      if (finesse.col >= 0 && finesse.col < BOARD_COLS) {
        this.heatmap.faultsByCol[finesse.col] += finesse.faults;
      }
      const spawn = getSpawnPosition(piece.type);
      this.active = { type: piece.type, x: spawn.x, y: spawn.y, rotation: spawn.rotation };
      this.pieceKeysThisTurn = 0;
      this.used180ThisTurn = false;
      this.usedSoftDropThisTurn = false;
      this.lastActionWasRotate = false;
      this.recomputeRates();
      return {
        clearEvent: {
          linesCleared: 0,
          clearedRows: [],
          spin: 'none',
          spinPiece: piece.type,
          isAllClear: false,
          isB2B: false,
          b2bCount: this.stats.b2b,
          b2bBroken: false,
          combo: this.stats.combo,
          attack: 0,
          scoreDelta: 0,
          label: 'FINESSE FAULT',
          used180: this.used180ThisTurn,
        },
        finesse,
        lockedCells,
        startY,
        droppedRows,
        restartedForFault: true,
      };
    }

    const { nextBoard, clearedRows, clearedRowColors, isAllClear, newHoleCoords } = lockAndClearLines(
      this.board,
      piece
    );
    this.board = nextBoard;

    // Update Heatmap
    this.heatmap.placementsByPiece[piece.type]++;
    for (const c of lockedCells) {
      const visY = c.y - BUFFER_ROWS;
      if (visY >= 0 && visY < VISIBLE_ROWS && c.x >= 0 && c.x < BOARD_COLS) {
        this.heatmap.totalLocks[visY][c.x]++;
        this.heatmap.byPiece[piece.type][visY][c.x]++;
      }
    }
    for (const h of newHoleCoords) {
      if (h.y >= 0 && h.y < VISIBLE_ROWS && h.x >= 0 && h.x < BOARD_COLS) {
        this.heatmap.holesCreated[h.y][h.x]++;
      }
    }
    if (!finesse.isOptimal) {
      this.heatmap.faultsByPiece[piece.type] += finesse.faults;
      if (finesse.col >= 0 && finesse.col < BOARD_COLS) {
        this.heatmap.faultsByCol[finesse.col] += finesse.faults;
      }
    }

    // Update Stats & B2B / Combo / Score / Level
    this.stats.pieces++;
    if (finesse.isOptimal) {
      this.stats.perfectPieces++;
    } else {
      this.stats.finesseFaults += finesse.faults;
    }
    this.stats.lastFinesse = finesse;

    const linesCleared = clearedRows.length;
    this.stats.lines += linesCleared;

    // Escalate level in BLITZ every 5 lines
    if (this.mode === 'blitz') {
      this.stats.level = Math.min(15, 1 + Math.floor(this.stats.lines / 5));
    }

    let b2bBroken = false;
    let comboBroken = false;
    if (linesCleared > 0) {
      this.stats.combo++;
      if (this.stats.combo > this.stats.maxCombo) {
        this.stats.maxCombo = this.stats.combo;
      }
      const isDifficult = linesCleared === 4 || spin !== 'none';
      if (isDifficult) {
        this.stats.b2b++;
        if (this.stats.b2b > this.stats.maxB2B) {
          this.stats.maxB2B = this.stats.b2b;
        }
      } else {
        if (this.stats.b2b >= 2) {
          b2bBroken = true;
        }
        this.stats.b2b = 0;
      }
    } else {
      if (this.stats.combo >= 3) {
        comboBroken = true;
      }
      this.stats.combo = -1;
    }

    if (spin === 'tspin' || spin === 'tspin-mini') {
      this.stats.tspins++;
    }
    if (spin === 'spin180' || (this.used180ThisTurn && linesCleared > 0)) {
      this.stats.spins180++;
    }
    if (isAllClear) {
      this.stats.allClears++;
      this.stats.pcChain++;
    }

    const isB2BActive = this.stats.b2b >= 2 && linesCleared > 0;
    const attack = calculateAttack(
      linesCleared,
      spin,
      isB2BActive,
      this.stats.combo,
      isAllClear
    );
    this.stats.attackSent += attack;

    const scoreDelta = calculateScoreDelta(
      linesCleared,
      spin,
      isB2BActive,
      this.stats.combo,
      isAllClear,
      this.stats.level
    );
    this.stats.score += scoreDelta;

    const label = formatClearLabel(
      linesCleared,
      spin,
      piece.type,
      isAllClear,
      this.used180ThisTurn
    );

    const clearEvent: ClearEvent = {
      linesCleared,
      clearedRows,
      clearedRowColors,
      spin,
      spinPiece: piece.type,
      isAllClear,
      isB2B: isB2BActive,
      b2bCount: Math.max(0, this.stats.b2b - 1), // B2B x1 starts on the 2nd consecutive difficult clear
      b2bBroken,
      comboBroken,
      combo: this.stats.combo,
      attack,
      scoreDelta,
      label,
      used180: this.used180ThisTurn,
    };
    this.stats.lastClear = clearEvent;

    if (this.stats.targetLines > 0 && this.stats.lines >= this.stats.targetLines) {
      this.isGoalComplete = true;
    }

    this.recomputeRates();

    // Check if spawning next piece triggers ZEN auto-clear
    const prevEmpty = this.board.every((row) => row.every((c) => c === null));
    this.canHold = true;
    if (!this.isGoalComplete) {
      this.active = this.spawnNext();
      const nowEmpty = this.board.every((row) => row.every((c) => c === null));
      if (this.mode === 'zen' && !prevEmpty && nowEmpty && !isAllClear) {
        clearEvent.zenAutoCleared = true;
      }
    }

    return {
      clearEvent,
      finesse,
      lockedCells,
      startY,
      droppedRows,
      restartedForFault: false,
    };
  }

  /**
   * Initial Hold System (IHS) & Initial Rotation System (IRS):
   * Applied immediately on piece spawn (after GO! or right after locking previous piece)
   * if the player is holding Hold or a Rotation button.
   */
  applyIrsIhs(
    holdHeld: boolean,
    cwHeld: boolean,
    ccwHeld: boolean,
    rot180Held: boolean
  ): { ihsTriggered: boolean; irsTriggered: boolean } {
    let ihsTriggered = false;
    let irsTriggered = false;

    if (holdHeld && this.mode !== 'spins' && this.canHold) {
      if (this.holdPiece()) {
        ihsTriggered = true;
      }
    }

    const dir: RotationDir | null = rot180Held
      ? '180'
      : ccwHeld
        ? 'ccw'
        : cwHeld
          ? 'cw'
          : null;
    if (dir) {
      const rotRes = this.rotate(dir);
      if (rotRes.success) {
        irsTriggered = true;
      }
    }

    return { ihsTriggered, irsTriggered };
  }

  getDiagnostics(): BoardDiagnostics {
    return analyzeBoard(this.board);
  }
}
