import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COUNTDOWN_TOTAL_MS,
  createInitialDangerState,
  evaluateCountdown,
  evaluateWallHitEdge,
  evaluateFloorHitEdge,
  evaluateDangerZone,
  evaluateBlitzTimerTick,
  getB2BSfxTier,
  isPowerComboClear,
  shouldTriggerComboBreak,
  checkIsNewPersonalBest,
} from './mechanics';

test('countdown timeline progresses smoothly through 3 -> 2 -> 1 -> GO! -> DONE in ~2.1s', () => {
  assert.equal(evaluateCountdown(0).step, '3');
  assert.equal(evaluateCountdown(599).step, '3');
  assert.equal(evaluateCountdown(600).step, '2');
  assert.equal(evaluateCountdown(1200).step, '1');
  assert.equal(evaluateCountdown(1800).step, 'GO!');
  assert.equal(evaluateCountdown(COUNTDOWN_TOTAL_MS).step, 'DONE');
  assert.ok(evaluateCountdown(0).zoomScale > evaluateCountdown(300).zoomScale);
  assert.equal(evaluateCountdown(400).boardAppearProgress, 1);
});

test('wall hit and floor hit are strictly edge-triggered with zero spam', () => {
  // Wall hit fires once on first failure, silent on repeat while held, resets after successful move
  const w1 = evaluateWallHitEdge(false, false);
  assert.deepEqual(w1, { shouldPlay: true, nextFlag: true });
  const w2 = evaluateWallHitEdge(false, w1.nextFlag);
  assert.deepEqual(w2, { shouldPlay: false, nextFlag: true });
  const w3 = evaluateWallHitEdge(true, w2.nextFlag);
  assert.deepEqual(w3, { shouldPlay: false, nextFlag: false });
  const w4 = evaluateWallHitEdge(false, w3.nextFlag);
  assert.deepEqual(w4, { shouldPlay: true, nextFlag: true });

  // Floor hit fires once on airborne -> grounded transition
  const f1 = evaluateFloorHitEdge(false, false);
  assert.deepEqual(f1, { shouldPlay: false, nextFlag: false });
  const f2 = evaluateFloorHitEdge(true, f1.nextFlag);
  assert.deepEqual(f2, { shouldPlay: true, nextFlag: true });
  const f3 = evaluateFloorHitEdge(true, f2.nextFlag);
  assert.deepEqual(f3, { shouldPlay: false, nextFlag: true });
});

test('danger zone triggers warning at >=15, hyperalert at >=17 with cooldown, and clutch on drop <13', () => {
  const s0 = createInitialDangerState();
  const r1 = evaluateDangerZone(s0, 14, 0, 1000);
  assert.equal(r1.next.inDanger, false);
  assert.equal(r1.playWarning, false);

  // Enter danger at height 15
  const r2 = evaluateDangerZone(r1.next, 15, 0, 2000);
  assert.equal(r2.next.inDanger, true);
  assert.equal(r2.playWarning, true);
  assert.equal(r2.playHyperAlert, false);

  // Immediate lock at 15 does not spam warning
  const r3 = evaluateDangerZone(r2.next, 15, 0, 2500);
  assert.equal(r3.playWarning, false);

  // Escalate to height 17 -> hyperalert fires
  const r4 = evaluateDangerZone(r3.next, 17, 0, 3000);
  assert.equal(r4.next.hyperDanger, true);
  assert.equal(r4.playHyperAlert, true);

  // Immediate lock at 17 respects hyperalert cooldown
  const r5 = evaluateDangerZone(r4.next, 18, 0, 4000);
  assert.equal(r5.playHyperAlert, false);

  // Line clear drops stack below 13 -> clutch!
  const r6 = evaluateDangerZone(r5.next, 12, 4, 4500);
  assert.equal(r6.next.inDanger, false);
  assert.equal(r6.next.hyperDanger, false);
  assert.equal(r6.playClutch, true);
});

test('Blitz timer ticks timer1 on 10..4s and timer2 on 3..1s once per second', () => {
  assert.equal(evaluateBlitzTimerTick(11200, 99).sfx, null);

  const t10 = evaluateBlitzTimerTick(9950, 99);
  assert.equal(t10.sfx, 'timer1');
  assert.equal(t10.nextLastTickSec, 10);

  // Same second does not re-trigger
  const t10Repeat = evaluateBlitzTimerTick(9400, t10.nextLastTickSec);
  assert.equal(t10Repeat.sfx, null);

  const t4 = evaluateBlitzTimerTick(3900, 5);
  assert.equal(t4.sfx, 'timer1');
  assert.equal(t4.nextLastTickSec, 4);

  const t3 = evaluateBlitzTimerTick(2950, 4);
  assert.equal(t3.sfx, 'timer2');
  assert.equal(t3.nextLastTickSec, 3);

  const t1 = evaluateBlitzTimerTick(500, 2);
  assert.equal(t1.sfx, 'timer2');
  assert.equal(t1.nextLastTickSec, 1);
});

test('B2B tiers, power combos, combo break threshold (>=3), and personal best checks match spec', () => {
  assert.equal(getB2BSfxTier(0), 0);
  assert.equal(getB2BSfxTier(1), 1);
  assert.equal(getB2BSfxTier(3), 1);
  assert.equal(getB2BSfxTier(4), 2);
  assert.equal(getB2BSfxTier(7), 2);
  assert.equal(getB2BSfxTier(8), 3);
  assert.equal(getB2BSfxTier(14), 3);

  assert.equal(isPowerComboClear(1, false), false);
  assert.equal(isPowerComboClear(3, false), false);
  assert.equal(isPowerComboClear(4, false), true);
  assert.equal(isPowerComboClear(1, true), true);

  assert.equal(shouldTriggerComboBreak(0), false);
  assert.equal(shouldTriggerComboBreak(2), false);
  assert.equal(shouldTriggerComboBreak(3), true);
  assert.equal(shouldTriggerComboBreak(7), true);

  assert.equal(
    checkIsNewPersonalBest({
      mode: 'sprint40',
      completed: true,
      durationMs: 42000,
      score: 10000,
      prevBestSprintMs: 45000,
      prevBestBlitzScore: null,
    }),
    true
  );
  assert.equal(
    checkIsNewPersonalBest({
      mode: 'sprint40',
      completed: true,
      durationMs: 48000,
      score: 10000,
      prevBestSprintMs: 45000,
      prevBestBlitzScore: null,
    }),
    false
  );
  assert.equal(
    checkIsNewPersonalBest({
      mode: 'blitz',
      completed: true,
      durationMs: 120000,
      score: 52000,
      prevBestSprintMs: null,
      prevBestBlitzScore: 49000,
    }),
    true
  );
});
