import React, { useEffect, useRef } from 'react';
import {
  ActivePiece,
  BOARD_COLS,
  BoardGrid,
  BUFFER_ROWS,
  HeatmapData,
  MoveHint,
  PIECE_COLORS,
  TOTAL_ROWS,
  VISIBLE_ROWS,
} from '../game/types';
import { getPieceCells } from '../game/srs';
import { analyzeBoard, getGhostY } from '../game/engine';
import { drawTetrioMino, ensureMinoAtlasLoaded } from '../game/minoAtlas';
import { getActiveCustomization } from '../game/customization';
import { stepTopOutExplosion, TopOutExplosionState } from '../game/explosion';
import {
  B2B_BREAK_FLASH_DURATION_SEC,
  computeDamageAlpha,
  computeDamagePopScale,
  computeHardDropTrailAlpha,
  computeLineFlashHeightRatio,
  computeLockFlashAlpha,
  DamageNumberItem,
  getDamageVisualTier,
  HARD_DROP_TRAIL_DURATION_SEC,
  LINE_FLASH_DURATION_SEC,
  LOCK_FLASH_DURATION_SEC,
  SPRING_DAMPING,
  SPRING_K,
  stepDamageNumber,
  stepSpringDamper,
  TILT_SPRING_DAMPING,
  TILT_SPRING_K,
} from '../game/vfxMath';

export interface HardDropTrail {
  cells: Array<{ x: number; startY: number; endY: number }>;
  color: string;
  elapsed: number; // 0 .. HARD_DROP_TRAIL_DURATION_SEC (160ms)
}

export interface LineFlashStrip {
  active: boolean;
  boardRow: number; // 0..39
  elapsed: number; // 0 .. LINE_FLASH_DURATION_SEC (120ms)
}

export interface LockFlashItem {
  active: boolean;
  cells: Array<{ x: number; y: number }>;
  elapsed: number; // 0 .. LOCK_FLASH_DURATION_SEC (100ms)
}

export interface BoardParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  additive: boolean;
}

export interface BoardVisualState {
  board: BoardGrid;
  active: ActivePiece;
  heatmap: HeatmapData;
  showGhost: boolean;
  showHeatmapOverlay: boolean;
  moveHint: MoveHint | null;
  spinTargetCells?: Array<{ x: number; y: number }> | null; // Target pocket highlight in Spin Dojo
  incomingGarbage?: number; // Pending crimson garbage lines in VS Bot mode
  lockProgress: number; // 0..1 visual lock timer urgency
  b2bLevel: number; // >= 2 triggers pulsing golden/orange B2B aura around the board
  b2bBreakFlashElapsed: number; // < 0 inactive, 0..0.24s rapid crimson border flash
  inDanger?: boolean; // >= 15 stack height: pulsing red border at top
  hyperDanger?: boolean; // >= 17 stack height: faster, stronger red pulse
  // Spring-damper board bounce physics (applied to entire board + HUD assembly when frameRef is passed)
  offsetX: number;
  offsetY: number;
  velX: number;
  velY: number;
  tiltRad: number;
  tiltVel: number;
  shakeTrauma: number;
  zenFlashAlpha: number;
  hardDropTrail: HardDropTrail | null;
  explosion?: TopOutExplosionState | null;
  // Pre-allocated zero-GC pools
  lockFlashes: LockFlashItem[];
  lineFlashes: LineFlashStrip[];
  damageNumbers: DamageNumberItem[];
  activeSpikeIdx: number;
  particles: BoardParticle[];
}

interface TetrisBoardCanvasProps {
  visualRef: React.MutableRefObject<BoardVisualState>;
  frameRef?: React.RefObject<HTMLDivElement | null>;
  cellSize?: number;
  paused?: boolean;
  testId?: string;
}

const PEEK_ROWS = 2; // 2 buffer rows peeking above the open-top skyline like TETR.IO
const PAD_PX = 10; // Safe outer margin for B2B aura & incoming garbage bar

export function TetrisBoardCanvas({
  visualRef,
  frameRef,
  cellSize = 28,
  paused = false,
  testId = 'tetris-board-canvas',
}: TetrisBoardCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    ensureMinoAtlasLoaded();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const boardW = BOARD_COLS * cellSize;
    const boardH = (VISIBLE_ROWS + PEEK_ROWS) * cellSize;
    const canvasW = boardW + PAD_PX * 2;
    const canvasH = boardH + PAD_PX * 2;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = canvasW * dpr;
    canvas.height = canvasH * dpr;
    canvas.style.width = `${canvasW}px`;
    canvas.style.height = `${canvasH}px`;

    let animId = 0;
    let lastTs = performance.now();

    const render = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const v = visualRef.current;

      // Damped harmonic spring-damper physics for crisp TETR.IO Board Bounce & Wall Bump
      const nextX = stepSpringDamper({ pos: v.offsetX, vel: v.velX }, dt, SPRING_K, SPRING_DAMPING);
      const nextY = stepSpringDamper({ pos: v.offsetY, vel: v.velY }, dt, SPRING_K, SPRING_DAMPING);
      v.offsetX = nextX.pos;
      v.velX = nextX.vel;
      v.offsetY = nextY.pos;
      v.velY = nextY.vel;

      const nextTilt = stepSpringDamper(
        { pos: v.tiltRad, vel: v.tiltVel },
        dt,
        TILT_SPRING_K,
        TILT_SPRING_DAMPING
      );
      v.tiltRad = nextTilt.pos;
      v.tiltVel = nextTilt.vel;
      if (Math.abs(v.tiltRad) < 0.00015 && Math.abs(v.tiltVel) < 0.0008) {
        v.tiltRad = 0;
        v.tiltVel = 0;
      }

      // Impact screen shake (4px to 8px on T-Spin, Quad, All Clear)
      v.shakeTrauma = Math.max(0, v.shakeTrauma - dt * 3.1);
      const shakeAmp = v.shakeTrauma * v.shakeTrauma * 8.5;
      const shakeX =
        shakeAmp > 0.05 ? (Math.sin(now * 0.095) + Math.cos(now * 0.142)) * 0.5 * shakeAmp : 0;
      const shakeY =
        shakeAmp > 0.05 ? (Math.cos(now * 0.118) - Math.sin(now * 0.078)) * 0.5 * shakeAmp : 0;

      // Apply Board Bounce + Tilt + Shake to the ENTIRE Board + HOLD + NEXT + HUD assembly!
      const totalTx = v.offsetX + shakeX;
      const totalTy = v.offsetY + shakeY;
      const hostFrame = frameRef?.current ?? null;
      if (hostFrame) {
        if (
          Math.abs(totalTx) > 0.02 ||
          Math.abs(totalTy) > 0.02 ||
          Math.abs(v.tiltRad) > 0.00015
        ) {
          hostFrame.style.transform = `translate3d(${totalTx.toFixed(2)}px, ${totalTy.toFixed(2)}px, 0) rotate(${v.tiltRad.toFixed(4)}rad)`;
        } else if (hostFrame.style.transform !== '') {
          hostFrame.style.transform = '';
        }
      }

      // Advance Hard Drop Trail (160ms fade)
      if (v.hardDropTrail) {
        v.hardDropTrail.elapsed += dt;
        if (v.hardDropTrail.elapsed >= HARD_DROP_TRAIL_DURATION_SEC) {
          v.hardDropTrail = null;
        }
      }

      // Advance B2B Break Red Border Flash (240ms)
      if (v.b2bBreakFlashElapsed >= 0) {
        v.b2bBreakFlashElapsed += dt;
        if (v.b2bBreakFlashElapsed >= B2B_BREAK_FLASH_DURATION_SEC) {
          v.b2bBreakFlashElapsed = -1;
        }
      }

      v.zenFlashAlpha = Math.max(0, v.zenFlashAlpha - dt * 2.4);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, canvasW, canvasH);

      ctx.save();
      if (hostFrame) {
        ctx.translate(PAD_PX, PAD_PX);
      } else {
        const centerX = PAD_PX + boardW / 2;
        const centerY = PAD_PX + boardH / 2;
        ctx.translate(centerX + totalTx, centerY + totalTy);
        ctx.rotate(v.tiltRad);
        ctx.translate(-boardW / 2, -boardH / 2);
      }

      const skylineY = PEEK_ROWS * cellSize;
      const custom = getActiveCustomization();
      const explosion = v.explosion;
      if (explosion && explosion.active) {
        stepTopOutExplosion(explosion, dt);
      }

      // Pulsing golden/orange B2B Aura around playfield border when B2B >= 2
      const b2bBreakRatio =
        v.b2bBreakFlashElapsed >= 0
          ? Math.max(0, 1 - v.b2bBreakFlashElapsed / B2B_BREAK_FLASH_DURATION_SEC)
          : 0;

      if (b2bBreakRatio > 0.01) {
        ctx.save();
        ctx.shadowColor = `rgba(255, 42, 68, ${b2bBreakRatio * 0.95})`;
        ctx.shadowBlur = 18 * b2bBreakRatio + 6;
        ctx.strokeStyle = `rgba(255, 52, 76, ${0.45 + b2bBreakRatio * 0.55})`;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(0, skylineY);
        ctx.lineTo(0, boardH);
        ctx.lineTo(boardW, boardH);
        ctx.lineTo(boardW, skylineY);
        ctx.stroke();
        ctx.restore();
      } else if (v.b2bLevel >= 2) {
        const pulse = 0.55 + 0.45 * Math.sin(now * 0.0075);
        const tierHigh = v.b2bLevel >= 4;
        ctx.save();
        ctx.shadowColor = tierHigh
          ? `rgba(255, 166, 43, ${0.48 + pulse * 0.4})`
          : `rgba(255, 200, 61, ${0.34 + pulse * 0.34})`;
        ctx.shadowBlur = tierHigh ? 16 + pulse * 9 : 11 + pulse * 6;
        ctx.strokeStyle = tierHigh
          ? `rgba(255, 184, 56, ${0.78 + pulse * 0.22})`
          : `rgba(255, 212, 82, ${0.68 + pulse * 0.28})`;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(0, skylineY);
        ctx.lineTo(0, boardH);
        ctx.lineTo(boardW, boardH);
        ctx.lineTo(boardW, skylineY);
        ctx.stroke();
        ctx.restore();
      }

      // Deep black playfield surface (#000000)
      ctx.fillStyle = custom.boardBg || '#000000';
      ctx.fillRect(0, skylineY, boardW, VISIBLE_ROWS * cellSize);

      // Ultra-subtle matrix grid (default rgba(255,255,255,0.06))
      if (custom.gridStyle !== 'none' && custom.gridOpacity > 0.005) {
        if (custom.gridStyle === 'lines') {
          ctx.strokeStyle = `rgba(255, 255, 255, ${custom.gridOpacity})`;
          ctx.lineWidth = 1;
          for (let c = 1; c < BOARD_COLS; c++) {
            ctx.beginPath();
            ctx.moveTo(c * cellSize + 0.5, skylineY);
            ctx.lineTo(c * cellSize + 0.5, boardH);
            ctx.stroke();
          }
          for (let r = 0; r < VISIBLE_ROWS; r++) {
            const yPos = skylineY + r * cellSize + 0.5;
            ctx.beginPath();
            ctx.moveTo(0, yPos);
            ctx.lineTo(boardW, yPos);
            ctx.stroke();
          }
        } else if (custom.gridStyle === 'dots') {
          ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.6, custom.gridOpacity * 2.2)})`;
          for (let c = 1; c < BOARD_COLS; c++) {
            for (let r = 1; r < VISIBLE_ROWS; r++) {
              ctx.fillRect(c * cellSize - 0.5, skylineY + r * cellSize - 0.5, 2, 2);
            }
          }
        }
      }

      // Subtle skyline hairline
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, skylineY + 0.5);
      ctx.lineTo(boardW, skylineY + 0.5);
      ctx.stroke();

      // Top-Out Danger Red X Indicators when stack height >= 15
      const diag = analyzeBoard(v.board);
      if (diag.maxHeight >= 15) {
        const warnPulse = 0.5 + 0.45 * Math.sin(now * 0.012);
        const spawnCols = [3, 4, 5, 6];
        for (const sc of spawnCols) {
          drawTetrioMino(ctx, 'TOPOUT_X', sc * cellSize, skylineY, cellSize, warnPulse * 0.85);
        }
      }

      // Optional Live Placement Heatmap Overlay
      if (v.showHeatmapOverlay) {
        let maxVal = 1;
        for (let r = 0; r < VISIBLE_ROWS; r++) {
          for (let c = 0; c < BOARD_COLS; c++) {
            if (v.heatmap.totalLocks[r][c] > maxVal) maxVal = v.heatmap.totalLocks[r][c];
          }
        }
        for (let r = 0; r < VISIBLE_ROWS; r++) {
          for (let c = 0; c < BOARD_COLS; c++) {
            const count = v.heatmap.totalLocks[r][c];
            if (count <= 0) continue;
            const norm = count / maxVal;
            const alpha = 0.16 + norm * 0.48;
            ctx.fillStyle =
              norm > 0.65
                ? `rgba(194, 67, 70, ${alpha})`
                : norm > 0.3
                  ? `rgba(199, 173, 68, ${alpha})`
                  : `rgba(82, 189, 147, ${alpha})`;
            ctx.fillRect(
              c * cellSize + 1,
              skylineY + r * cellSize + 1,
              cellSize - 2,
              cellSize - 2
            );
          }
        }
      }

      // Additive Hard-Drop vertical trail (alpha 0.35 -> 0 in 160ms, fading upward) + impact bloom
      if (v.hardDropTrail) {
        const trailAlpha = computeHardDropTrailAlpha(v.hardDropTrail.elapsed);
        if (trailAlpha > 0.004) {
          const { cells, color } = v.hardDropTrail;
          const norm = Math.max(0, Math.min(1, 1 - v.hardDropTrail.elapsed / HARD_DROP_TRAIL_DURATION_SEC));
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          for (const c of cells) {
            const topRow = Math.max(0, c.startY - (BUFFER_ROWS - PEEK_ROWS));
            const botRow = c.endY - (BUFFER_ROWS - PEEK_ROWS);
            if (botRow < 0) continue;
            const yTop = topRow * cellSize;
            const yBot = (botRow + 1) * cellSize;
            const grad = ctx.createLinearGradient(0, yTop, 0, yBot);
            grad.addColorStop(0, 'rgba(255,255,255,0)');
            grad.addColorStop(0.5, color);
            grad.addColorStop(1, '#FFFFFF');
            ctx.globalAlpha = trailAlpha * 1.15;
            ctx.fillStyle = grad;
            ctx.fillRect(c.x * cellSize + 1, yTop, cellSize - 2, Math.max(cellSize, yBot - yTop));

            // Bright white inner core near landing impact
            const coreH = Math.max(cellSize, (yBot - yTop) * 0.45);
            ctx.globalAlpha = trailAlpha * norm * 0.72;
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(c.x * cellSize + 4, yBot - coreH, Math.max(2, cellSize - 8), coreH);
          }
          ctx.restore();
        }
      }

      // Render static blocks, targets, ghost, and active piece unless top-out shatter is running
      if (!explosion || !explosion.active) {
        // Locked board blocks
        for (let r = BUFFER_ROWS - PEEK_ROWS; r < TOTAL_ROWS; r++) {
          const drawY = r - (BUFFER_ROWS - PEEK_ROWS);
          for (let c = 0; c < BOARD_COLS; c++) {
            const val = v.board[r][c];
            if (!val) continue;
            drawTetrioMino(ctx, val, c * cellSize, drawY * cellSize, cellSize, 1);
          }
        }

        // Spin / Opener Dojo Target Pocket Highlight
        if (v.spinTargetCells && v.spinTargetCells.length > 0) {
          const pulse = 0.55 + 0.4 * Math.sin(now * 0.008);
          ctx.save();
          for (const cell of v.spinTargetCells) {
            const drawY = cell.y - (BUFFER_ROWS - PEEK_ROWS);
            if (drawY < 0 || drawY >= VISIBLE_ROWS + PEEK_ROWS) continue;
            const px = cell.x * cellSize;
            const py = drawY * cellSize;
            ctx.fillStyle = `rgba(250, 204, 21, ${0.14 + pulse * 0.14})`;
            ctx.fillRect(px + 1, py + 1, cellSize - 2, cellSize - 2);
            ctx.strokeStyle = `rgba(250, 204, 21, ${0.7 + pulse * 0.3})`;
            ctx.lineWidth = 2;
            ctx.setLineDash([4, 3]);
            ctx.strokeRect(px + 2, py + 2, cellSize - 4, cellSize - 4);
          }
          ctx.restore();
        }

        // AI Move Hint ghost outline
        if (v.moveHint) {
          const pulse = 0.5 + 0.45 * Math.sin(now / 220);
          ctx.save();
          for (const cell of v.moveHint.cells) {
            const drawY = cell.y - (BUFFER_ROWS - PEEK_ROWS);
            if (drawY < 0 || drawY >= VISIBLE_ROWS + PEEK_ROWS) continue;
            const px = cell.x * cellSize;
            const py = drawY * cellSize;
            ctx.fillStyle = `rgba(82, 189, 147, ${0.12 + pulse * 0.12})`;
            ctx.fillRect(px + 1, py + 1, cellSize - 2, cellSize - 2);
            ctx.strokeStyle = `rgba(82, 189, 147, ${0.65 + pulse * 0.3})`;
            ctx.lineWidth = 1.75;
            ctx.setLineDash([4, 3]);
            ctx.strokeRect(px + 2, py + 2, cellSize - 4, cellSize - 4);
          }
          ctx.restore();
        }

        // Ghost Piece (thin bright colored outline + dark translucent fill)
        const active = v.active;
        if (v.showGhost) {
          const ghostY = getGhostY(v.board, active);
          if (ghostY !== active.y) {
            const ghostCells = getPieceCells(active.type, active.x, ghostY, active.rotation);
            for (const cell of ghostCells) {
              const drawY = cell.y - (BUFFER_ROWS - PEEK_ROWS);
              if (drawY < 0 || drawY >= VISIBLE_ROWS + PEEK_ROWS) continue;
              drawTetrioMino(
                ctx,
                'GHOST',
                cell.x * cellSize,
                drawY * cellSize,
                cellSize,
                1,
                active.type
              );
            }
          }
        }

        // Active Falling Piece
        const activeCells = getPieceCells(active.type, active.x, active.y, active.rotation);
        const lockPulse = v.lockProgress > 0 ? 1 - v.lockProgress * 0.25 : 1;
        for (const cell of activeCells) {
          const drawY = cell.y - (BUFFER_ROWS - PEEK_ROWS);
          if (drawY < 0 || drawY >= VISIBLE_ROWS + PEEK_ROWS) continue;
          drawTetrioMino(ctx, active.type, cell.x * cellSize, drawY * cellSize, cellSize, lockPulse);
        }
      }

      // Additive Lock Flash (bright white on locked cells: alpha 0.6 -> 0 in 100ms)
      for (let i = 0; i < v.lockFlashes.length; i++) {
        const lf = v.lockFlashes[i];
        if (!lf.active) continue;
        lf.elapsed += dt;
        const alpha = computeLockFlashAlpha(lf.elapsed);
        if (lf.elapsed >= LOCK_FLASH_DURATION_SEC || alpha <= 0.005) {
          lf.active = false;
          continue;
        }
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
        for (let j = 0; j < lf.cells.length; j++) {
          const c = lf.cells[j];
          const drawY = c.y - (BUFFER_ROWS - PEEK_ROWS);
          if (drawY < 0 || drawY >= VISIBLE_ROWS + PEEK_ROWS) continue;
          ctx.fillRect(c.x * cellSize, drawY * cellSize, cellSize, cellSize);
        }
        ctx.restore();
      }

      // Additive Vertically Shrinking White Line-Clear Flash (100% -> 0% height in 120ms)
      for (let i = 0; i < v.lineFlashes.length; i++) {
        const f = v.lineFlashes[i];
        if (!f.active) continue;
        f.elapsed += dt;
        const heightRatio = computeLineFlashHeightRatio(f.elapsed);
        if (f.elapsed >= LINE_FLASH_DURATION_SEC || heightRatio <= 0.01) {
          f.active = false;
          continue;
        }
        const drawY = f.boardRow - (BUFFER_ROWS - PEEK_ROWS);
        if (drawY >= 0 && drawY < VISIBLE_ROWS + PEEK_ROWS) {
          const stripH = Math.max(1.5, cellSize * heightRatio);
          const centerY = drawY * cellSize + cellSize * 0.5;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.shadowColor = 'rgba(255, 255, 255, 0.9)';
          ctx.shadowBlur = 12 * heightRatio;
          ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, 0.25 + heightRatio * 0.75)})`;
          ctx.fillRect(0, centerY - stripH * 0.5, boardW, stripH);
          ctx.restore();
        }
      }

      // ZEN auto-clear subtle white veil
      if (v.zenFlashAlpha > 0) {
        ctx.fillStyle = `rgba(255, 255, 255, ${v.zenFlashAlpha * 0.2})`;
        ctx.fillRect(0, skylineY, boardW, VISIBLE_ROWS * cellSize);
      }

      // Pooled Particle Explosion & Rising Hard-Drop Micro-Particles (zero GC, additive lighter bloom + hot core!)
      for (let i = 0; i < v.particles.length; i++) {
        const p = v.particles[i];
        if (!p.active) continue;
        p.life -= dt;
        if (p.life <= 0) {
          p.active = false;
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += p.gravity * dt;
        const alpha = Math.max(0, p.life / p.maxLife);
        const sz = Math.max(1.8, p.size * (0.45 + 0.55 * alpha));
        ctx.save();
        if (p.additive) {
          ctx.globalCompositeOperation = 'lighter';
          // Soft colored additive halo around each glowing particle
          ctx.globalAlpha = alpha * 0.34;
          ctx.fillStyle = p.color;
          const halo = sz * 2.4;
          ctx.fillRect(p.x - halo * 0.5, p.y - halo * 0.5, halo, halo);
        }
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - sz * 0.5, p.y - sz * 0.5, sz, sz);
        if (p.additive && sz >= 3) {
          ctx.globalAlpha = alpha * 0.75;
          ctx.fillStyle = '#FFFFFF';
          const core = sz * 0.48;
          ctx.fillRect(p.x - core * 0.5, p.y - core * 0.5, core, core);
        }
        ctx.restore();
      }

      // Incoming Versus Garbage Meter Bar on outer-left edge
      const pending = v.incomingGarbage ?? 0;
      if (pending > 0) {
        const clamped = Math.min(VISIBLE_ROWS, pending);
        const barH = clamped * cellSize;
        const barPulse = 0.78 + 0.22 * Math.sin(now * 0.015);
        ctx.save();
        ctx.fillStyle = 'rgba(20, 10, 12, 0.92)';
        ctx.fillRect(-8, skylineY, 6, VISIBLE_ROWS * cellSize);
        ctx.fillStyle =
          pending >= 8
            ? `rgba(255, 59, 82, ${barPulse})`
            : `rgba(239, 68, 68, ${barPulse})`;
        ctx.fillRect(-7, boardH - barH, 5, barH);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        for (let g = 1; g < clamped; g++) {
          ctx.fillRect(-7, boardH - g * cellSize, 5, 1.5);
        }
        ctx.restore();
      }

      // Iconic TETR.IO Open-Top 2px Crisp White Border (flashes red on B2B break, gold on B2B >= 2)
      ctx.strokeStyle =
        explosion && explosion.active
          ? `rgba(239, 68, 68, ${Math.max(0.25, 1 - explosion.elapsed * 0.65)})`
          : b2bBreakRatio > 0.05
            ? `rgba(255, 42, 68, ${0.55 + b2bBreakRatio * 0.45})`
            : v.b2bLevel >= 4
              ? '#FFA62B'
              : v.b2bLevel >= 2
                ? '#FFD43B'
                : custom.borderColor || '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, skylineY);
      ctx.lineTo(0, boardH);
      ctx.lineTo(boardW, boardH);
      ctx.lineTo(boardW, skylineY);
      ctx.stroke();

      // Pulsing red Danger Zone warning alert (top glow + side warning border when stack >= 15)
      const isDangerActive = Boolean(v.inDanger) || diag.maxHeight >= 15;
      const isHyperActive = Boolean(v.hyperDanger) || diag.maxHeight >= 17;
      if (isDangerActive && !(explosion && explosion.active)) {
        const pulseSpeed = isHyperActive ? 0.018 : 0.0095;
        const pulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(now * pulseSpeed));
        const alphaTop = (isHyperActive ? 0.52 : 0.32) * pulse;
        ctx.save();
        const grad = ctx.createLinearGradient(0, skylineY, 0, skylineY + cellSize * 3.6);
        grad.addColorStop(0, `rgba(255, 38, 66, ${alphaTop})`);
        grad.addColorStop(1, 'rgba(255, 38, 66, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(1, skylineY, boardW - 2, cellSize * 3.6);

        // Crisp pulsing top danger bar + outer red glow along upper walls
        ctx.shadowColor = `rgba(255, 42, 68, ${0.55 + 0.4 * pulse})`;
        ctx.shadowBlur = isHyperActive ? 16 : 10;
        ctx.strokeStyle = `rgba(255, 48, 72, ${0.46 + 0.54 * pulse})`;
        ctx.lineWidth = isHyperActive ? 2.8 : 2.2;
        ctx.beginPath();
        ctx.moveTo(0, skylineY + cellSize * 5);
        ctx.lineTo(0, skylineY);
        ctx.lineTo(boardW, skylineY);
        ctx.lineTo(boardW, skylineY + cellSize * 5);
        ctx.stroke();
        ctx.restore();
      }

      // Authentic TETR.IO Damage Numbers / Cumulative Spike Counter directly over cleared area!
      for (let i = 0; i < v.damageNumbers.length; i++) {
        const d = v.damageNumbers[i];
        if (!d.active) continue;
        stepDamageNumber(d, dt);
        if (!d.active) continue;

        const alpha = computeDamageAlpha(d.elapsedSinceHit);
        if (alpha <= 0.01) continue;

        const popScale = computeDamagePopScale(d.popElapsed);
        const tier = getDamageVisualTier(d.value, cellSize);

        // Progressive tremor/jitter on big hits & high spikes
        const jitterActive = tier.jitterPx > 0.05 ? alpha : 0;
        const jx =
          jitterActive > 0
            ? (Math.sin(now * 0.085 + i * 2.1) + Math.cos(now * 0.137)) * 0.5 * tier.jitterPx * jitterActive
            : 0;
        const jy =
          jitterActive > 0
            ? (Math.cos(now * 0.105 + i * 1.7) - Math.sin(now * 0.073)) * 0.5 * tier.jitterPx * jitterActive
            : 0;

        const drawX = Math.max(cellSize * 1.8, Math.min(boardW - cellSize * 1.8, d.x)) + jx;
        const drawY = Math.max(skylineY + cellSize * 1.2, Math.min(boardH - cellSize * 1.1, d.y + d.riseOffset)) + jy;
        const text = String(d.value);

        ctx.save();
        ctx.translate(drawX, drawY);
        ctx.scale(popScale, popScale);
        ctx.globalAlpha = alpha;
        ctx.font = `900 ${tier.fontSizePx}px "Outfit", system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Crisp dark outline for instantaneous contrast over bright minos
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(4, Math.round(tier.fontSizePx * 0.14));
        ctx.strokeStyle = tier.strokeColor;
        ctx.strokeText(text, 0, 0);

        // Luminous colored core + glow
        ctx.shadowColor = tier.glowColor;
        ctx.shadowBlur = d.value >= 7 ? 20 : 12;
        ctx.fillStyle = tier.color;
        ctx.fillText(text, 0, 0);

        // Subtle additive punch on peak pop or high spike
        if (popScale > 1.04 || d.value >= 7) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = alpha * (popScale > 1.04 ? 0.55 : 0.28);
          ctx.fillStyle = tier.color;
          ctx.fillText(text, 0, 0);
        }
        ctx.restore();
      }

      // Authentic TETR.IO Top-Out Shatter Explosion
      if (explosion && explosion.active) {
        if (explosion.flashAlpha > 0.01) {
          const grad = ctx.createRadialGradient(
            explosion.originX,
            explosion.originY,
            4,
            explosion.originX,
            explosion.originY,
            boardW * 1.1
          );
          grad.addColorStop(0, `rgba(255, 255, 255, ${explosion.flashAlpha * 0.9})`);
          grad.addColorStop(0.35, `rgba(239, 68, 68, ${explosion.flashAlpha * 0.62})`);
          grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
          ctx.fillStyle = grad;
          ctx.fillRect(-PAD_PX, -PAD_PX, canvasW, canvasH);
        }

        if (explosion.shockwaveAlpha > 0.01) {
          ctx.save();
          ctx.strokeStyle = `rgba(255, 220, 220, ${explosion.shockwaveAlpha * 0.85})`;
          ctx.lineWidth = Math.max(2, 7 * explosion.shockwaveAlpha);
          ctx.beginPath();
          ctx.arc(
            explosion.originX,
            explosion.originY,
            explosion.shockwaveRadius,
            0,
            Math.PI * 2
          );
          ctx.stroke();
          ctx.restore();
        }

        for (let i = 0; i < explosion.shards.length; i++) {
          const s = explosion.shards[i];
          if (s.life <= 0) continue;
          const fade = Math.min(1, s.life / (s.maxLife * 0.55));
          ctx.save();
          ctx.translate(s.x, s.y);
          ctx.rotate(s.angle);
          drawTetrioMino(ctx, s.tile, -s.size / 2, -s.size / 2, s.size, fade);
          ctx.restore();
        }

        for (let i = 0; i < explosion.sparks.length; i++) {
          const p = explosion.sparks[i];
          if (p.life <= 0) continue;
          const alpha = Math.max(0, p.life / p.maxLife);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.color;
          ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
          ctx.restore();
        }
      }

      ctx.restore();

      if (!pausedRef.current) {
        animId = requestAnimationFrame(render);
      }
    };

    animId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(animId);
      if (frameRef?.current) {
        frameRef.current.style.transform = '';
      }
    };
  }, [cellSize, frameRef, visualRef, paused]);

  return (
    <canvas
      ref={canvasRef}
      data-testid={testId}
      aria-label="Tetris 10 by 20 playfield"
      className="block select-none"
    />
  );
}

export function getPieceTrailColor(type: ActivePiece['type']): string {
  return PIECE_COLORS[type].base;
}
