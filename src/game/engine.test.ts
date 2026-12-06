import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeBoard,
  calculateScoreDelta,
  createEmptyBoard,
  createRng,
  detectSpin,
  generate7Bag,
  getBlitzGravityForLevel,
  lockAndClearLines,
  TetrisEngine,
  tryRotatePiece,
} from './engine';
import { computeOptimalFinesse, evaluateFinesse } from './finesse';
import { findBestMove } from './aiCoachEngine';
import { computeBotMove } from './botEngine';
import { getDrillStages, SPIN_PATTERNS } from './spinsData';
import { createTopOutExplosion, stepTopOutExplosion } from './explosion';
import {
  COLOR_PRESETS,
  DEFAULT_CUSTOMIZATION,
  getActiveCustomization,
  resetCustomization,
  setActiveCustomization,
  shadeHex,
} from './customization';
import { getPieceCells } from './srs';
import {
  ActivePiece,
  BLITZ_DURATION_MS,
  BOARD_COLS,
  BOT_PRESETS,
  BUFFER_ROWS,
  PIECE_TYPES,
  TOTAL_ROWS,
  VISIBLE_ROWS,
} from './types';

test('board dimensions match competitive 10x40 (20 visible + 20 hidden buffer)', () => {
  assert.equal(BOARD_COLS, 10);
  assert.equal(VISIBLE_ROWS, 20);
  assert.equal(BUFFER_ROWS, 20);
  assert.equal(TOTAL_ROWS, 40);
  const board = createEmptyBoard();
  assert.equal(board.length, 40);
  assert.equal(board[0].length, 10);
});

test('7-bag generator produces all 7 distinct tetrominoes per bag', () => {
  const rng = createRng(12345);
  for (let i = 0; i < 20; i++) {
    const bag = generate7Bag(rng);
    assert.equal(bag.length, 7);
    const unique = new Set(bag);
    assert.equal(unique.size, 7);
    for (const p of PIECE_TYPES) {
      assert.equal(unique.has(p), true);
    }
  }
});

test('180-degree SRS+ rotation flips piece from state 0 to 2 and kicks cleanly off obstacles', () => {
  const board = createEmptyBoard();
  const piece: ActivePiece = { type: 'T', x: 4, y: 36, rotation: 0 };
  const res = tryRotatePiece(board, piece, '180');
  assert.equal(res.success, true);
  assert.equal(res.piece.rotation, 2);

  // Block row 38 col 5 so (0,0) fails and SRS+ 180° kick (0, -1) triggers
  board[38][5] = 'J';
  const kicked = tryRotatePiece(board, piece, '180');
  assert.equal(kicked.success, true);
  assert.equal(kicked.piece.rotation, 2);
  assert.equal(kicked.piece.y, 35);
  assert.equal(kicked.kickIndex, 1);
});

test('T-Spin Double and 180-degree T-Spin detection works accurately on 10x40 matrix', () => {
  const board = createEmptyBoard();
  for (let c = 0; c < BOARD_COLS; c++) {
    if (c !== 4) board[39][c] = 'J';
    if (c < 3 || c > 5) board[38][c] = 'J';
  }
  board[37][5] = 'L';

  const tPiece: ActivePiece = { type: 'T', x: 3, y: 37, rotation: 2 };
  const spinKind = detectSpin(board, tPiece, true, '180', 1);
  assert.equal(spinKind, 'tspin');

  const clearRes = lockAndClearLines(board, tPiece);
  assert.equal(clearRes.clearedRows.length, 2);
});

test('Perfect Clear (All Clear) is detected when all remaining cells are empty', () => {
  const board = createEmptyBoard();
  for (let r = TOTAL_ROWS - 4; r < TOTAL_ROWS; r++) {
    for (let c = 0; c < BOARD_COLS - 1; c++) {
      board[r][c] = 'O';
    }
  }
  const iPiece: ActivePiece = { type: 'I', x: 7, y: TOTAL_ROWS - 4, rotation: 1 };
  const res = lockAndClearLines(board, iPiece);
  assert.equal(res.clearedRows.length, 4);
  assert.equal(res.isAllClear, true);
});

test('Guideline scoring & B2B break detection work accurately', () => {
  assert.equal(calculateScoreDelta(4, 'none', false, 0, false, 1), 800);
  assert.equal(calculateScoreDelta(4, 'none', true, 0, false, 1), 1200);
  assert.equal(calculateScoreDelta(2, 'tspin', true, 2, false, 2), 3800); // 1200*1.5*2 + 50*2*2 = 3800

  // Verify B2B break fires when clearing a non-difficult Single after an active B2B chain
  const engine = new TetrisEngine('zen', 99);
  engine.stats.b2b = 3; // Active B2B x2
  for (let c = 0; c < BOARD_COLS - 1; c++) {
    engine.board[TOTAL_ROWS - 1][c] = 'J';
  }
  engine.active = { type: 'I', x: 7, y: TOTAL_ROWS - 4, rotation: 1 };
  const res = engine.lockActivePiece(false, 0);
  assert.equal(res.clearEvent.linesCleared, 1);
  assert.equal(res.clearEvent.b2bBroken, true);
  assert.equal(engine.stats.b2b, 0);

  // Verify comboBroken fires when locking a non-clearing piece after a 2+ combo
  engine.stats.combo = 3;
  engine.active = { type: 'O', x: 0, y: TOTAL_ROWS - 4, rotation: 0 };
  const breakRes = engine.lockActivePiece(false, 0);
  assert.equal(breakRes.clearEvent.linesCleared, 0);
  assert.equal(breakRes.clearEvent.comboBroken, true);
  assert.equal(engine.stats.combo, -1);
});

test('BLITZ countdown completes at 2:00 and gravity escalates with level', () => {
  const blitz = new TetrisEngine('blitz', 77);
  assert.equal(blitz.stats.timeRemainingMs, BLITZ_DURATION_MS);
  assert.ok(getBlitzGravityForLevel(10) > getBlitzGravityForLevel(1));
  assert.equal(blitz.recordTime(60_000), false);
  assert.equal(blitz.stats.timeRemainingMs, 60_000);
  assert.equal(blitz.recordTime(60_000), true);
  assert.equal(blitz.isGoalComplete, true);
});

test('ZEN mode never tops out and auto-clears board when full', () => {
  const zen = new TetrisEngine('zen', 55);
  // Fill spawn area (row 18..20) to simulate topping out
  for (let r = BUFFER_ROWS - 3; r < TOTAL_ROWS; r++) {
    for (let c = 0; c < BOARD_COLS - 1; c++) {
      zen.board[r][c] = 'O';
    }
  }
  zen.hardDrop(false);
  assert.equal(zen.isToppedOut, false);
});

test('2-step Finesse evaluator computes optimal keys including 180-degree rotation', () => {
  const oSpawn = computeOptimalFinesse('O', 3, 0);
  assert.equal(oSpawn.keys, 0);

  const t180 = computeOptimalFinesse('T', 3, 2);
  assert.equal(t180.keys, 1);
  assert.ok(t180.sequence.includes('180°'));

  const report = evaluateFinesse('T', 3, 2, 4, false, false);
  assert.equal(report.isOptimal, false);
  assert.equal(report.faults, 3);
});

test('AI Move Finder identifies guaranteed Perfect Clear immediately in All Clear mode', () => {
  const board = createEmptyBoard();
  for (let r = TOTAL_ROWS - 4; r < TOTAL_ROWS; r++) {
    for (let c = 0; c < BOARD_COLS - 1; c++) {
      board[r][c] = 'J';
    }
  }
  const hint = findBestMove(board, 'I', null, 'T', true, 'allclear');
  assert.ok(hint !== null);
  assert.equal(hint.isAllClear, true);
  assert.equal(hint.linesCleared, 4);

  const diag = analyzeBoard(board);
  assert.equal(diag.holes, 0);
  assert.equal(diag.wellCol, 9);
});

test('All 17 four.lol & Spin Dojo drills (Openers, Setups, All-Spins, 180°, PCs) execute cleanly on live engine', () => {
  assert.ok(SPIN_PATTERNS.length >= 17);
  for (const pat of SPIN_PATTERNS) {
    const stages = getDrillStages(pat);
    const eng = new TetrisEngine('spins', 42);
    eng.loadSpinDrill(
      pat.grid,
      stages[0].piece,
      stages.slice(1).map((s) => s.piece)
    );
    for (let sIdx = 0; sIdx < stages.length; sIdx++) {
      const stage = stages[sIdx];
      assert.equal(eng.active.type, stage.piece, `${pat.id} stage ${sIdx}: wrong active piece`);
      for (const step of stage.solutionSequence) {
        if (step.type === 'move') {
          const moved = eng.moveHorizontal(step.dx, true);
          assert.equal(moved, true, `${pat.id} stage ${sIdx}: move ${step.dx} failed`);
        } else if (step.type === 'softdrop') {
          eng.softDrop(40, false);
        } else if (step.type === 'rotate') {
          const res = eng.rotate(step.dir);
          assert.equal(res.success, true, `${pat.id} stage ${sIdx}: rotate ${step.dir} failed`);
        }
      }
      const lockRes = eng.hardDrop(false);
      assert.ok(
        lockRes.clearEvent.linesCleared >= stage.minLinesToClear,
        `${pat.id} stage ${sIdx}: expected >= ${stage.minLinesToClear} lines, got ${lockRes.clearEvent.linesCleared}`
      );
      if (stage.requireSpin) {
        assert.notEqual(
          lockRes.clearEvent.spin,
          'none',
          `${pat.id} stage ${sIdx}: expected spin detection, got none`
        );
      }
      if (stage.requireAllClear) {
        assert.equal(
          lockRes.clearEvent.isAllClear,
          true,
          `${pat.id} stage ${sIdx}: expected All Clear`
        );
      }
      if (stage.requireExactPlacement) {
        const rowOffset = TOTAL_ROWS - pat.grid.length;
        const expected = getPieceCells(
          stage.piece,
          stage.targetX,
          rowOffset + stage.targetY,
          stage.targetRotation
        );
        for (const ec of expected) {
          assert.ok(
            lockRes.lockedCells.some((lc) => lc.x === ec.x && lc.y === ec.y),
            `${pat.id} stage ${sIdx}: expected cell (${ec.x},${ec.y})`
          );
        }
      }
    }
  }
});

test('Versus garbage lines push up cleanly with 1 hole column, never vanish in bot mode, and detect overflow top-out', () => {
  const eng = new TetrisEngine('bot', 314);
  const res = eng.addGarbageLines(4, 3, 0);
  assert.equal(res.added, 4);
  assert.equal(res.toppedOut, false);
  for (let r = TOTAL_ROWS - 4; r < TOTAL_ROWS; r++) {
    assert.equal(eng.board[r][3], null);
    for (let c = 0; c < BOARD_COLS; c++) {
      if (c !== 3) assert.equal(eng.board[r][c], 'G');
    }
  }
  assert.equal(eng.isToppedOut, false);

  // Locking a piece that does not clear garbage lines must keep all 4 garbage rows intact
  eng.active = { type: 'O', x: 0, y: BUFFER_ROWS, rotation: 0 };
  eng.hardDrop(false);
  let garbageRowsRemaining = 0;
  for (let r = TOTAL_ROWS - 4; r < TOTAL_ROWS; r++) {
    if (eng.board[r].some((cell) => cell === 'G')) garbageRowsRemaining++;
  }
  assert.equal(garbageRowsRemaining, 4, 'Garbage rows must never disappear after piece lock');

  // Pushing massive garbage in bot mode must top out instead of silently clearing the board like Zen
  for (let i = 0; i < 6 && !eng.isToppedOut; i++) {
    eng.addGarbageLines(8, 3, 0);
  }
  assert.equal(eng.isToppedOut, true, 'Bot mode must top out on garbage overflow, never auto-wipe');
});

test('VinceHD high-level Bot 2-ply search finds T-Spin / Quad moves cleanly with reasoning', () => {
  const eng = new TetrisEngine('zen', 888);
  // Build a classic 4-row 9-0 Quad setup with I active
  for (let r = TOTAL_ROWS - 4; r < TOTAL_ROWS; r++) {
    for (let c = 0; c < BOARD_COLS - 1; c++) {
      eng.board[r][c] = 'J';
    }
  }
  const decision = computeBotMove(
    eng.board,
    'I',
    'T',
    ['L', 'O', 'S'],
    true,
    2,
    0,
    BOT_PRESETS.vincehd
  );
  assert.ok(decision !== null);
  assert.equal(decision.linesCleared, 4);
  assert.equal(decision.isAllClear, true);
  assert.ok(decision.reason.length > 5);
  assert.equal(decision.reason.includes('[object Object]'), false);
});

test('Top-Out Shatter Explosion converts occupied cells + active piece into flying shards and completes cleanly', () => {
  const board = createEmptyBoard();
  for (let c = 0; c < BOARD_COLS; c++) {
    board[TOTAL_ROWS - 1][c] = 'I';
    board[TOTAL_ROWS - 2][c] = 'T';
  }
  const active: ActivePiece = { type: 'Z', x: 3, y: BUFFER_ROWS, rotation: 0 };
  const exp = createTopOutExplosion(board, active, 27, 2, 1234);
  assert.equal(exp.active, true);
  assert.equal(exp.shards.length, 24); // 20 board cells + 4 active piece cells
  assert.ok(exp.sparks.length >= 40);

  const initialY = exp.shards[0].y;
  stepTopOutExplosion(exp, 0.25);
  assert.notEqual(exp.shards[0].y, initialY);
  assert.ok(exp.shockwaveRadius > 10);

  // Advance past total duration
  for (let i = 0; i < 20; i++) {
    stepTopOutExplosion(exp, 0.1);
  }
  assert.equal(exp.active, false);
});

test('Piece & Board Customization presets, shadeHex, and reset work deterministically', () => {
  const cyber = COLOR_PRESETS.find((p) => p.id === 'cyber_ice')!;
  assert.ok(cyber);
  const updated = setActiveCustomization({
    ...DEFAULT_CUSTOMIZATION,
    skin: 'neon',
    colorPreset: 'cyber_ice',
    customColorsEnabled: true,
    pieceColors: { ...cyber.colors },
    ghostStyle: 'outline',
    gridStyle: 'dots',
  });
  assert.equal(updated.skin, 'neon');
  assert.equal(getActiveCustomization().pieceColors.T, cyber.colors.T);
  assert.equal(shadeHex('#808080', 0), '#808080');
  assert.notEqual(shadeHex('#52BD93', 0.3), '#52BD93');

  const reset = resetCustomization();
  assert.equal(reset.skin, DEFAULT_CUSTOMIZATION.skin);
  assert.equal(reset.customColorsEnabled, false);
});


