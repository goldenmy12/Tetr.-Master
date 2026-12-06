import {
  ActivePiece,
  BOARD_COLS,
  BoardGrid,
  BUFFER_ROWS,
  PIECE_COLORS,
  PieceType,
  TOTAL_ROWS,
} from './types';
import { getPieceCells } from './srs';
import { getPieceBaseColor } from './customization';

export interface ExplosionShard {
  tile: PieceType | 'G';
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  vAngle: number;
  size: number;
  life: number;
  maxLife: number;
}

export interface ExplosionSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  life: number;
  maxLife: number;
}

export interface TopOutExplosionState {
  active: boolean;
  elapsed: number;
  duration: number;
  originX: number;
  originY: number;
  flashAlpha: number;
  shockwaveRadius: number;
  shockwaveAlpha: number;
  shards: ExplosionShard[];
  sparks: ExplosionSpark[];
}

/**
 * Deterministic-friendly PRNG helper for explosion velocity spread (falls back to Math.random if no seed).
 */
function makeSpreadRng(seed?: number): () => number {
  if (seed === undefined) return () => Math.random();
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Creates an authentic TETR.IO-style Top-Out Board Shatter Explosion:
 * Every occupied mino on the matrix and active piece detaches into a spinning
 * physics shard blasted outward from the top-out impact center, accompanied by
 * a shockwave ring, crimson-white flash, and bright debris sparks.
 */
export function createTopOutExplosion(
  board: BoardGrid,
  activePiece: ActivePiece | null,
  cellSize: number,
  peekRows = 2,
  seed?: number
): TopOutExplosionState {
  const rand = makeSpreadRng(seed);
  const shards: ExplosionShard[] = [];
  const sparks: ExplosionSpark[] = [];

  const boardW = BOARD_COLS * cellSize;
  const startRow = BUFFER_ROWS - peekRows;

  // Blast epicenter: top-center where the top-out collision occurred
  let originX = boardW * 0.5;
  let originY = peekRows * cellSize + cellSize * 2.5;
  if (activePiece) {
    originX = Math.max(cellSize, Math.min(boardW - cellSize, (activePiece.x + 1.5) * cellSize));
    originY = Math.max(
      cellSize,
      Math.min(18 * cellSize, (activePiece.y - startRow + 1) * cellSize)
    );
  }

  // Convert all visible locked board blocks into flying tumbling shards
  for (let r = startRow; r < TOTAL_ROWS; r++) {
    const drawY = r - startRow;
    for (let c = 0; c < BOARD_COLS; c++) {
      const val = board[r][c];
      if (!val) continue;
      const cx = (c + 0.5) * cellSize;
      const cy = (drawY + 0.5) * cellSize;
      const dx = cx - originX;
      const dy = cy - originY;
      const dist = Math.max(16, Math.hypot(dx, dy));
      const force = Math.max(180, 660 - dist * 0.65) * (0.75 + rand() * 0.55);

      shards.push({
        tile: val,
        x: cx,
        y: cy,
        vx: (dx / dist) * force + (rand() - 0.5) * 210,
        vy: (dy / dist) * force - 220 - rand() * 240,
        angle: (rand() - 0.5) * 0.25,
        vAngle: (rand() - 0.5) * 14,
        size: cellSize,
        life: 1.35 + rand() * 0.45,
        maxLife: 1.8,
      });
    }
  }

  // Also shatter the active colliding piece
  if (activePiece) {
    const cells = getPieceCells(
      activePiece.type,
      activePiece.x,
      activePiece.y,
      activePiece.rotation
    );
    for (const cell of cells) {
      const drawY = cell.y - startRow;
      if (drawY < -2) continue;
      const cx = (cell.x + 0.5) * cellSize;
      const cy = (drawY + 0.5) * cellSize;
      const angle = rand() * Math.PI * 2;
      const speed = 260 + rand() * 340;
      shards.push({
        tile: activePiece.type,
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 260,
        angle: 0,
        vAngle: (rand() - 0.5) * 18,
        size: cellSize,
        life: 1.3 + rand() * 0.4,
        maxLife: 1.7,
      });
    }
  }

  // High-energy crimson, gold, and white sparks erupting from the epicenter
  const sparkPalette = [
    '#FFFFFF',
    '#FF4757',
    '#FFA502',
    activePiece ? getPieceBaseColor(activePiece.type) : PIECE_COLORS.Z.base,
    '#FF6B81',
  ];
  for (let i = 0; i < 64; i++) {
    const a = rand() * Math.PI * 2;
    const speed = 140 + rand() * 580;
    const maxLife = 0.45 + rand() * 0.65;
    sparks.push({
      x: originX + (rand() - 0.5) * cellSize * 2,
      y: originY + (rand() - 0.5) * cellSize * 2,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed - 120,
      color: sparkPalette[Math.floor(rand() * sparkPalette.length)],
      size: 2.5 + rand() * 5.5,
      life: maxLife,
      maxLife,
    });
  }

  return {
    active: true,
    elapsed: 0,
    duration: 1.55,
    originX,
    originY,
    flashAlpha: 1.0,
    shockwaveRadius: cellSize * 0.6,
    shockwaveAlpha: 1.0,
    shards,
    sparks,
  };
}

/**
 * Advances top-out shatter physics by dt seconds.
 */
export function stepTopOutExplosion(state: TopOutExplosionState, dt: number): void {
  if (!state.active) return;
  state.elapsed += dt;
  state.flashAlpha = Math.max(0, state.flashAlpha - dt * 2.8);
  state.shockwaveRadius += dt * 760;
  state.shockwaveAlpha = Math.max(0, state.shockwaveAlpha - dt * 2.1);

  const gravity = 1380;
  for (let i = 0; i < state.shards.length; i++) {
    const s = state.shards[i];
    if (s.life <= 0) continue;
    s.life -= dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.vy += gravity * dt;
    s.vx *= Math.pow(0.96, dt * 60);
    s.angle += s.vAngle * dt;
  }

  for (let i = 0; i < state.sparks.length; i++) {
    const p = state.sparks[i];
    if (p.life <= 0) continue;
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 680 * dt;
    p.vx *= Math.pow(0.95, dt * 60);
  }

  if (state.elapsed >= state.duration) {
    state.active = false;
  }
}
