import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBotMove } from './botEngine';
import { TetrisEngine } from './engine';
import { SPIN_PATTERNS } from './spinsData';
import { BOT_PRESETS, PieceType } from './types';

function loadPatternBoard(id: string) {
  const pat = SPIN_PATTERNS.find((p) => p.id === id);
  assert.ok(pat, `Pattern ${id} must exist`);
  const eng = new TetrisEngine('bot', 42);
  eng.loadSpinDrill(pat.grid, pat.piece);
  return { eng, pat };
}

test('Aggressive Bot finds & executes T-Spin Double (TSD) with valid spin metadata', () => {
  const { eng, pat } = loadPatternBoard('tsd-classic');
  const decision = computeBotMove(
    eng.board,
    pat.piece,
    null,
    ['I', 'O', 'J', 'L'],
    false,
    1,
    0,
    BOT_PRESETS.vincehd
  );
  assert.ok(decision !== null);
  assert.equal(decision.spin, 'tspin');
  assert.equal(decision.linesCleared, 2);
  assert.ok(decision.lastRotateDir !== null);

  // Verify locking through TetrisEngine credits the T-Spin and increments B2B!
  eng.stats.b2b = 1;
  eng.active = { ...decision.piece };
  eng.setLastSpinAction(decision.lastRotateDir, decision.kickIndex);
  const res = eng.lockActivePiece(false, 0);
  assert.equal(res.clearEvent.spin, 'tspin');
  assert.equal(res.clearEvent.linesCleared, 2);
  assert.equal(eng.stats.b2b, 2);
});

test('Aggressive Bot finds & executes T-Spin Triple (TST — SRS Kick #5)', () => {
  const { eng, pat } = loadPatternBoard('tst-wallkick');
  const decision = computeBotMove(
    eng.board,
    pat.piece,
    null,
    ['I', 'O', 'J', 'L'],
    false,
    1,
    0,
    BOT_PRESETS.vincehd
  );
  assert.ok(decision !== null);
  assert.equal(decision.spin, 'tspin');
  assert.equal(decision.linesCleared, 3);
  assert.ok(decision.attack >= 6);
});

test('Aggressive Bot discovers & executes Z-Spin Double via overhang tuck + SRS+ kick', () => {
  const { eng, pat } = loadPatternBoard('z-spin-double');
  const decision = computeBotMove(
    eng.board,
    pat.piece,
    null,
    ['O', 'I', 'J', 'L'],
    false,
    2,
    0,
    BOT_PRESETS.vincehd
  );
  assert.ok(decision !== null);
  assert.ok(decision.spin === 'allspin' || decision.spin === 'spin180', `Expected Z-Spin, got ${decision.spin}`);
  assert.equal(decision.linesCleared, 2);
  assert.ok(decision.reason.includes('Z-Spin'));
});

test('Aggressive Bot discovers & executes S-Spin Double via overhang tuck + SRS+ kick', () => {
  const { eng, pat } = loadPatternBoard('s-spin-double');
  const decision = computeBotMove(
    eng.board,
    pat.piece,
    null,
    ['O', 'I', 'J', 'L'],
    false,
    2,
    0,
    BOT_PRESETS.vincehd
  );
  assert.ok(decision !== null);
  assert.ok(decision.spin === 'allspin' || decision.spin === 'spin180', `Expected S-Spin, got ${decision.spin}`);
  assert.equal(decision.linesCleared, 2);
  assert.ok(decision.reason.includes('S-Spin'));
});

test('Aggressive Bot discovers & executes L-Spin Double (180° / All-Spin)', () => {
  const { eng, pat } = loadPatternBoard('spin-180-l-double');
  const decision = computeBotMove(
    eng.board,
    pat.piece,
    null,
    ['O', 'I', 'J', 'T'],
    false,
    2,
    0,
    BOT_PRESETS.vincehd
  );
  assert.ok(decision !== null);
  assert.ok(decision.spin === 'spin180' || decision.spin === 'allspin', `Expected L-Spin, got ${decision.spin}`);
  assert.equal(decision.linesCleared, 2);
  assert.ok(decision.reason.includes('L-Spin'));
});

test('Aggressive Bot spots 1-Ply AND 2-Ply All Clears (Perfect Clears)', () => {
  // 1-Ply Perfect Clear (PCO finish)
  const pco = loadPatternBoard('pco-opener');
  const dec1 = computeBotMove(
    pco.eng.board,
    pco.pat.piece,
    null,
    ['T', 'O', 'S'],
    false,
    0,
    0,
    BOT_PRESETS.vincehd
  );
  assert.ok(dec1 !== null);
  assert.equal(dec1.isAllClear, true);
  assert.ok(dec1.attack >= 10);

  // 2-Ply Perfect Clear (2nd Bag PC: J followed by I clears the entire board!)
  const pc2 = loadPatternBoard('second-bag-pc');
  const queue2: PieceType[] = ['I', 'O', 'T', 'S'];
  const firstMove = computeBotMove(
    pc2.eng.board,
    'J',
    null,
    queue2,
    false,
    0,
    0,
    BOT_PRESETS.vincehd
  );
  assert.ok(firstMove !== null);
  pc2.eng.active = { ...firstMove.piece };
  pc2.eng.setLastSpinAction(firstMove.lastRotateDir, firstMove.kickIndex);
  pc2.eng.lockActivePiece(false, 0);

  const secondMove = computeBotMove(
    pc2.eng.board,
    'I',
    null,
    ['O', 'T', 'S'],
    false,
    0,
    0,
    BOT_PRESETS.vincehd
  );
  assert.ok(secondMove !== null);
  assert.equal(secondMove.isAllClear, true, 'Bot must finish 2-ply Perfect Clear on piece #2');
});

test('Aggressive Bot plays 40 consecutive moves rapidly with clean stacking and Quad/T-Spin efficiency', () => {
  const eng = new TetrisEngine('bot', 2026);
  const t0 = performance.now();
  let totalCleared = 0;
  let totalAttack = 0;

  for (let i = 0; i < 40; i++) {
    const decision = computeBotMove(
      eng.board,
      eng.active.type,
      eng.hold,
      eng.queue,
      eng.canHold,
      eng.stats.b2b,
      eng.stats.combo,
      BOT_PRESETS.vincehd,
      0
    );
    assert.ok(decision !== null, `Move ${i} returned null`);
    assert.ok(decision.movePath.length > 0, `Move ${i} should include valid BFS input path`);
    assert.equal(decision.movePath[decision.movePath.length - 1], 'HD');
    if (decision.useHold) {
      eng.holdPiece();
    }
    eng.active = { ...decision.piece };
    eng.setLastSpinAction(decision.lastRotateDir, decision.kickIndex);
    const res = eng.lockActivePiece(false, 0);
    totalCleared += res.clearEvent.linesCleared;
    totalAttack += res.clearEvent.attack;
    assert.equal(eng.isToppedOut, false, `Bot topped out prematurely at move ${i}`);
  }

  const elapsedMs = performance.now() - t0;
  assert.ok(totalCleared >= 8, `Expected strong clearing (>=8 lines in 40 pieces), got ${totalCleared}`);
  assert.ok(totalAttack >= 6, `Expected meaningful competitive attack (>=6 ATK in 40 pieces), got ${totalAttack}`);
  assert.ok(elapsedMs < 3500, `40 3-ply K=10 bot moves took too long (${elapsedMs.toFixed(1)}ms)`);
});

test('Anti-Skim & 9-0 Well Discipline: VinceHD builds for Quad with upcoming I instead of burning a Single', () => {
  const eng = new TetrisEngine('bot', 99);
  // Build a clean 3-row 9-0 stack (cols 0..8 filled on rows 37..39, col 9 empty well)
  for (let r = 37; r < 40; r++) {
    for (let c = 0; c < 9; c++) {
      eng.board[r][c] = 'G';
    }
  }
  // Row 36 has cols 0..6 filled — placing O in cols 7..8 completes row 36 for an immediate 4-row Quad setup for I!
  // Meanwhile placing O in col 8..9 wouldn't fit; placing L/J/I flat could skim a single!
  for (let c = 0; c < 7; c++) {
    eng.board[36][c] = 'G';
  }
  // Active piece is O, next piece is I -> Bot MUST place O at cols 7..8 (leaving col 9 open!) to slam a Quad next!
  const dec = computeBotMove(
    eng.board,
    'O',
    null,
    ['I', 'T', 'J', 'L'],
    true,
    1,
    -1,
    BOT_PRESETS.vincehd,
    0
  );
  assert.ok(dec !== null);
  assert.equal(dec.linesCleared, 0, 'Bot should NOT burn a skim when a 4-row Quad with I is ready next');
  assert.equal(dec.mode, 'upstack');

  // Now play the I piece -> MUST slam the 4-line Quad in col 9!
  eng.active = { ...dec.piece };
  eng.lockActivePiece(false, 0);
  const quadDec = computeBotMove(
    eng.board,
    'I',
    null,
    ['T', 'J', 'L', 'S'],
    true,
    1,
    -1,
    BOT_PRESETS.vincehd,
    0
  );
  assert.ok(quadDec !== null);
  assert.equal(quadDec.linesCleared, 4, `Expected Quad (4 lines), got ${quadDec.linesCleared}`);
  assert.ok(quadDec.attack >= 4);
});

test('Dynamic Mode Switch: Bot switches to Downstack mode under high stack & incoming garbage', () => {
  const eng = new TetrisEngine('bot', 7);
  // Build 12 rows of cheese garbage with hole in col 4
  for (let r = 28; r < 40; r++) {
    for (let c = 0; c < 10; c++) {
      if (c !== 4) eng.board[r][c] = 'G';
    }
  }
  const dec = computeBotMove(
    eng.board,
    'I',
    null,
    ['T', 'L', 'J'],
    true,
    0,
    -1,
    BOT_PRESETS.vincehd,
    6 // 6 lines of incoming garbage pressure!
  );
  assert.ok(dec !== null);
  assert.equal(dec.mode, 'downstack', 'Bot must automatically switch to downstack mode at height >= 11 / incoming garbage');
  assert.equal(dec.linesCleared, 4, 'Bot should immediately slam I down the garbage well to downstack & cancel');
});

test('Real Difficulty Scaling: Easy disables Hold & T-Spins, Medium uses Hold/Quads without T-Spins, Pro uses full 3-ply BFS', () => {
  const { eng, pat } = loadPatternBoard('tsd-classic');

  // Easy mode: allowTSpins = false, allowHold = false -> must NOT find overhang TSD or use Hold!
  const easyDec = computeBotMove(
    eng.board,
    pat.piece,
    'I',
    ['O', 'J', 'L'],
    true,
    1,
    -1,
    BOT_PRESETS.b_rank,
    0
  );
  assert.ok(easyDec !== null);
  assert.equal(easyDec.useHold, false, 'Easy bot must not use Hold');
  assert.notEqual(easyDec.spin, 'tspin', 'Easy bot must not execute complex overhang T-Spins');

  // Medium mode: allowTSpins = false -> does NOT execute overhang T-Spin
  const medDec = computeBotMove(
    eng.board,
    pat.piece,
    'I',
    ['O', 'J', 'L'],
    true,
    1,
    -1,
    BOT_PRESETS.s_plus,
    0
  );
  assert.ok(medDec !== null);
  assert.notEqual(medDec.spin, 'tspin', 'Medium bot must not execute complex overhang T-Spins');

  // Hard (S/SS) & Pro (VinceHD X/U): MUST discover and execute the T-Spin Double via BFS!
  const hardDec = computeBotMove(
    eng.board,
    pat.piece,
    'I',
    ['O', 'J', 'L'],
    true,
    1,
    -1,
    BOT_PRESETS.u_rank,
    0
  );
  assert.ok(hardDec !== null);
  assert.equal(hardDec.spin, 'tspin');
  assert.equal(hardDec.linesCleared, 2);
});
