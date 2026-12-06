export type PieceType = 'I' | 'O' | 'T' | 'S' | 'Z' | 'J' | 'L';
export type CellValue = PieceType | 'G' | null; // 'G' = TETR.IO garbage block
export type RotationState = 0 | 1 | 2 | 3; // 0=Spawn, 1=CW(R), 2=180(2), 3=CCW(L)
export type RotationDir = 'cw' | 'ccw' | '180';
export type SpinKind = 'none' | 'tspin' | 'tspin-mini' | 'allspin' | 'spin180';
export type GameMode =
  | 'sprint40'
  | 'blitz'
  | 'zen'
  | 'spins'
  | 'bot'
  | 'royale99'
  | 'allclear'
  | 'finesse';
export type GamePhase =
  | 'title'
  | 'countdown'
  | 'playing'
  | 'paused'
  | 'dying'
  | 'completed'
  | 'gameover';
export type RankTier =
  | 'C-'
  | 'C'
  | 'C+'
  | 'B-'
  | 'B'
  | 'B+'
  | 'A-'
  | 'A'
  | 'A+'
  | 'S-'
  | 'S'
  | 'S+'
  | 'SS';
export type RoyaleDifficulty = 'easy' | 'normal' | 'hard' | 'pro' | 'extreme';
export type RoyaleTargetMode = 'random' | 'kos' | 'badges' | 'attackers';
export type MusicContext = 'menu' | 'calm' | 'battle' | 'gameover';

export const BOARD_COLS = 10;
export const VISIBLE_ROWS = 20;
export const BUFFER_ROWS = 20; // Competitive TETR.IO 10x40 matrix (20 visible + 20 hidden buffer)
export const TOTAL_ROWS = VISIBLE_ROWS + BUFFER_ROWS; // 40 rows
export const BLITZ_DURATION_MS = 120_000; // 2:00 minutes

export const PIECE_TYPES: PieceType[] = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];

// Authentic TETR.IO beveled mino palette sampled directly from the user's attached spritesheet
export const PIECE_COLORS: Record<
  PieceType | 'G',
  { base: string; light: string; dark: string; glow: string }
> = {
  I: { base: '#52BD93', light: '#8CE5C2', dark: '#307E60', glow: 'rgba(82, 189, 147, 0.5)' },
  J: { base: '#574DB6', light: '#8A82DF', dark: '#342B7D', glow: 'rgba(87, 77, 182, 0.5)' },
  L: { base: '#C6733D', light: '#EA9E69', dark: '#85461E', glow: 'rgba(198, 115, 61, 0.5)' },
  O: { base: '#C7AD44', light: '#EAD477', dark: '#8A7523', glow: 'rgba(199, 173, 68, 0.5)' },
  S: { base: '#8BB642', light: '#B9DE75', dark: '#597B22', glow: 'rgba(139, 182, 66, 0.5)' },
  T: { base: '#A64CA4', light: '#D581D3', dark: '#6E2A6D', glow: 'rgba(166, 76, 164, 0.5)' },
  Z: { base: '#C24346', light: '#E67A7C', dark: '#822326', glow: 'rgba(194, 67, 70, 0.5)' },
  G: { base: '#646469', light: '#8B8B92', dark: '#3E3E42', glow: 'rgba(100, 100, 105, 0.35)' },
};

export type BoardGrid = CellValue[][];

export interface ActivePiece {
  type: PieceType;
  x: number;
  y: number;
  rotation: RotationState;
}

export type KeyAction =
  | 'moveLeft'
  | 'moveRight'
  | 'softDrop'
  | 'hardDrop'
  | 'rotateCW'
  | 'rotateCCW'
  | 'rotate180'
  | 'hold'
  | 'restart';

export type KeyBindings = Record<KeyAction, string>;

export const DEFAULT_KEYBINDINGS: KeyBindings = {
  moveLeft: 'ArrowLeft',
  moveRight: 'ArrowRight',
  softDrop: 'ArrowDown',
  hardDrop: 'Space',
  rotateCW: 'ArrowUp',
  rotateCCW: 'KeyZ',
  rotate180: 'KeyA',
  hold: 'KeyC',
  restart: 'KeyR',
};

export interface HandlingConfig {
  das: number; // Delayed Auto Shift in ms (default 133ms)
  arr: number; // Auto Repeat Rate in ms (0 = instant teleport to wall)
  sdf: number; // Soft Drop Factor (1..40, 41 = Instant / Infinity)
  gravityG: number; // Cells per frame at 60fps: 0, 0.02, 0.1, 0.5, 1, 5, 20
  lockDelayMs: number; // Standard 500ms
  showGhost: boolean;
  showHeatmapOverlay: boolean;
  showMoveHint: boolean;
  finesseResetOnFault: boolean;
  finesseFaultSfx: boolean;
  soundEnabled: boolean;
  masterVolume: number; // 0..1
  keybindings: KeyBindings;
}

export const DEFAULT_HANDLING: HandlingConfig = {
  das: 133,
  arr: 10,
  sdf: 20,
  gravityG: 0.02,
  lockDelayMs: 500,
  showGhost: true,
  showHeatmapOverlay: false,
  showMoveHint: false,
  finesseResetOnFault: false,
  finesseFaultSfx: true,
  soundEnabled: true,
  masterVolume: 0.78,
  keybindings: { ...DEFAULT_KEYBINDINGS },
};

export interface FinesseReport {
  piece: PieceType;
  col: number;
  rotation: RotationState;
  actualKeys: number;
  optimalKeys: number;
  faults: number;
  isOptimal: boolean;
  optimalSequence: string[];
  used180: boolean;
}

export interface ClearEvent {
  linesCleared: number;
  clearedRows: number[];
  clearedRowColors?: CellValue[][];
  spin: SpinKind;
  spinPiece: PieceType;
  isAllClear: boolean;
  isB2B: boolean;
  b2bCount: number;
  b2bBroken: boolean;
  comboBroken?: boolean;
  combo: number;
  attack: number;
  scoreDelta: number;
  label: string;
  used180: boolean;
  zenAutoCleared?: boolean;
}

export interface LiveStats {
  elapsedMs: number;
  timeRemainingMs: number;
  score: number;
  level: number;
  lines: number;
  targetLines: number;
  pieces: number;
  keysPressed: number;
  pps: number;
  lpm: number;
  kpp: number;
  kps: number;
  finessePercent: number;
  finesseFaults: number;
  perfectPieces: number;
  combo: number;
  maxCombo: number;
  b2b: number;
  maxB2B: number;
  tspins: number;
  spins180: number;
  allClears: number;
  pcChain: number;
  attackSent: number;
  apm: number;
  lastClear: ClearEvent | null;
  lastFinesse: FinesseReport | null;
}

export interface HeatmapData {
  totalLocks: number[][];
  byPiece: Record<PieceType, number[][]>;
  holesCreated: number[][];
  faultsByCol: number[];
  faultsByPiece: Record<PieceType, number>;
  placementsByPiece: Record<PieceType, number>;
}

export interface RunRecord {
  id: string;
  timestamp: number;
  mode: GameMode;
  completed: boolean;
  durationMs: number;
  score: number;
  lines: number;
  pieces: number;
  keysPressed: number;
  pps: number;
  kpp: number;
  kps: number;
  finessePercent: number;
  finesseFaults: number;
  tspins: number;
  spins180: number;
  allClears: number;
  maxCombo: number;
  maxB2B: number;
  apm: number;
  gravityG: number;
  rank?: RankTier;
  tr?: number;
  placement?: number;
  kos?: number;
  difficulty?: string;
  won?: boolean;
  heatmapSummary?: number[][];
  faultsByPiece?: Record<PieceType, number>;
}

export interface MoveHint {
  piece: PieceType;
  useHold: boolean;
  targetX: number;
  targetY: number;
  targetRotation: RotationState;
  cells: Array<{ x: number; y: number }>;
  reason: string;
  isAllClear: boolean;
  isSpin: boolean;
  linesCleared: number;
  score: number;
}

export interface BoardDiagnostics {
  holes: number;
  bumpiness: number;
  maxHeight: number;
  avgHeight: number;
  wellCol: number;
  wellDepth: number;
  filledCells: number;
  cellsMod4: number;
  parityDiff: number;
  columnHeights: number[];
}

export interface AICoachAnalysis {
  rankEstimate: string;
  summary: string;
  whatYouDidRight: string[];
  topBottleneck: string;
  actionableFixes: string[];
  recommendedDrill: string;
  nextMilestone: string;
}

export type BotPresetId = 'b_rank' | 's_plus' | 'u_rank' | 'vincehd' | 'god_demo';
export type BotPlaystyle = 'vincehd' | 'balanced' | 'quad_63' | 'downstack';

export interface BotConfig {
  preset: BotPresetId;
  name: string;
  pps: number; // 0.5 .. 6.0 pieces per second
  playstyle: BotPlaystyle;
  lookahead: 1 | 2 | 3;
  beamWidth?: number; // Top-K boards retained per ply (e.g. 8..12)
  allowHold?: boolean; // Whether bot evaluates Hold swaps
  allowTSpins?: boolean; // Whether bot runs full overhang BFS for T-Spins/All-Spins
  mistakeRate?: number; // 0..0.35 probability of picking a suboptimal move (Easy/Normal)
  garbageMultiplier: number; // 0 (off), 0.5, 1.0, 1.5
  garbageMessiness: number; // 0.1 .. 0.8
  spectateMode: boolean; // Watch & learn mode
}

export const BOT_PRESETS: Record<BotPresetId, BotConfig> = {
  b_rank: {
    preset: 'b_rank',
    name: 'Fácil (1.0 PPS)',
    pps: 1.0,
    playstyle: 'balanced',
    lookahead: 1,
    beamWidth: 1,
    allowHold: false,
    allowTSpins: false,
    mistakeRate: 0.16,
    garbageMultiplier: 0.75,
    garbageMessiness: 0.45,
    spectateMode: false,
  },
  s_plus: {
    preset: 's_plus',
    name: 'Médio (1.8 PPS)',
    pps: 1.8,
    playstyle: 'quad_63',
    lookahead: 1,
    beamWidth: 1,
    allowHold: true,
    allowTSpins: false,
    mistakeRate: 0.03,
    garbageMultiplier: 1.0,
    garbageMessiness: 0.35,
    spectateMode: false,
  },
  u_rank: {
    preset: 'u_rank',
    name: 'Difícil S/SS (2.9 PPS)',
    pps: 2.9,
    playstyle: 'vincehd',
    lookahead: 2,
    beamWidth: 8,
    allowHold: true,
    allowTSpins: true,
    mistakeRate: 0,
    garbageMultiplier: 1.0,
    garbageMessiness: 0.25,
    spectateMode: false,
  },
  vincehd: {
    preset: 'vincehd',
    name: 'VinceHD X/U (4.2 PPS)',
    pps: 4.2,
    playstyle: 'vincehd',
    lookahead: 3,
    beamWidth: 10,
    allowHold: true,
    allowTSpins: true,
    mistakeRate: 0,
    garbageMultiplier: 1.0,
    garbageMessiness: 0.18,
    spectateMode: false,
  },
  god_demo: {
    preset: 'god_demo',
    name: 'VinceHD Study (5.0 PPS)',
    pps: 5.0,
    playstyle: 'vincehd',
    lookahead: 3,
    beamWidth: 10,
    allowHold: true,
    allowTSpins: true,
    mistakeRate: 0,
    garbageMultiplier: 1.0,
    garbageMessiness: 0.15,
    spectateMode: true,
  },
};
