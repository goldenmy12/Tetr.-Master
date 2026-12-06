import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDamageAlpha,
  computeDamagePopScale,
  computeHardDropImpulse,
  computeHardDropTrailAlpha,
  computeLineFlashHeightRatio,
  computeLockFlashAlpha,
  computeWallBumpImpulse,
  createEmptyDamageNumber,
  getDamageVisualTier,
  stepDamageNumber,
  stepSpringDamper,
  triggerSpikeDamageNumber,
} from './vfxMath';

test('Hard Drop spring-damper peaks between +6px and +10px and settles near ~140ms', () => {
  for (const dropRows of [0, 8, 18]) {
    let state = { pos: 0, vel: computeHardDropImpulse(dropRows) };
    let peak = 0;
    const dt = 1 / 120;
    for (let i = 0; i < 60; i++) {
      state = stepSpringDamper(state, dt);
      if (state.pos > peak) peak = state.pos;
    }
    assert.ok(
      peak >= 6.0 && peak <= 10.5,
      `Expected peak displacement between 6 and 10.5px for ${dropRows} rows, got ${peak.toFixed(2)}`
    );

    // After 180ms total, displacement should have smoothly settled (< 1px)
    let settled = { pos: 0, vel: computeHardDropImpulse(dropRows) };
    for (let t = 0; t < 0.18; t += dt) {
      settled = stepSpringDamper(settled, dt);
    }
    assert.ok(
      Math.abs(settled.pos) < 1.0,
      `Expected settled pos < 1px by 180ms, got ${settled.pos.toFixed(2)}`
    );
  }
});

test('Wall Bump spring-damper peaks cleanly around ±3px', () => {
  let state = { pos: 0, vel: computeWallBumpImpulse(1) };
  let peak = 0;
  for (let i = 0; i < 40; i++) {
    state = stepSpringDamper(state, 1 / 120);
    if (state.pos > peak) peak = state.pos;
  }
  assert.ok(peak >= 2.6 && peak <= 3.6, `Expected wall bump peak ~3px, got ${peak.toFixed(2)}`);
});

test('Spike Counter accumulates attacks within < 1.5s and resets after >= 1.5s', () => {
  const pool = Array.from({ length: 6 }, () => createEmptyDamageNumber());
  let spikeIdx = -1;

  // First hit: 4 (e.g. Quad or T-Spin Double)
  spikeIdx = triggerSpikeDamageNumber(pool, spikeIdx, 4, 140, 320);
  assert.equal(pool[spikeIdx].value, 4);
  assert.equal(pool[spikeIdx].popElapsed, 0);

  // Advance 0.5s (< 1.5s window) and hit again for 4 -> should accumulate into SAME slot as 8!
  stepDamageNumber(pool[spikeIdx], 0.5);
  const nextIdx = triggerSpikeDamageNumber(pool, spikeIdx, 4, 140, 290);
  assert.equal(nextIdx, spikeIdx);
  assert.equal(pool[spikeIdx].value, 8);
  assert.equal(pool[spikeIdx].popElapsed, 0); // Pop re-triggered!

  // Escalate further within 0.6s -> 8 + 6 = 14 (crimson red tier with jitter)
  stepDamageNumber(pool[spikeIdx], 0.6);
  spikeIdx = triggerSpikeDamageNumber(pool, spikeIdx, 6, 140, 260);
  assert.equal(pool[spikeIdx].value, 14);
  const tier14 = getDamageVisualTier(14);
  const tier4 = getDamageVisualTier(4);
  assert.ok(tier14.fontSizePx > tier4.fontSizePx, 'Higher spike must grow font size');
  assert.ok(tier14.jitterPx > tier4.jitterPx, 'Higher spike must increase jitter');
  assert.equal(tier14.color, '#FF314B');

  // Wait 1.6s (>= 1.5s window) -> next attack starts a fresh damage number
  stepDamageNumber(pool[spikeIdx], 1.6);
  assert.equal(pool[spikeIdx].active, false);
  const freshIdx = triggerSpikeDamageNumber(pool, spikeIdx, 4, 140, 300);
  assert.equal(pool[freshIdx].value, 4);
});

test('Damage pop scale, alpha hold/fade, flash and trail timings match spec', () => {
  // Pop: 1.6 -> 1.0 in 100ms
  assert.equal(computeDamagePopScale(0), 1.6);
  assert.ok(computeDamagePopScale(0.05) < 1.3 && computeDamagePopScale(0.05) > 1.05);
  assert.equal(computeDamagePopScale(0.1), 1.0);

  // Hold 650ms after pop, then fade over 220ms
  assert.equal(computeDamageAlpha(0.1), 1.0);
  assert.equal(computeDamageAlpha(0.74), 1.0);
  assert.ok(computeDamageAlpha(0.86) > 0.3 && computeDamageAlpha(0.86) < 0.7);
  assert.equal(computeDamageAlpha(0.98), 0);

  // Lock flash: 0.6 -> 0 in 100ms
  assert.equal(computeLockFlashAlpha(0), 0.6);
  assert.ok(Math.abs(computeLockFlashAlpha(0.05) - 0.3) < 0.01);
  assert.equal(computeLockFlashAlpha(0.1), 0);

  // Hard Drop trail: 0.35 -> 0 in 160ms
  assert.equal(computeHardDropTrailAlpha(0), 0.35);
  assert.ok(Math.abs(computeHardDropTrailAlpha(0.08) - 0.175) < 0.01);
  assert.equal(computeHardDropTrailAlpha(0.16), 0);

  // Line clear flash vertical shrink: 1 -> 0 in 120ms
  assert.equal(computeLineFlashHeightRatio(0), 1);
  assert.ok(computeLineFlashHeightRatio(0.06) > 0.5 && computeLineFlashHeightRatio(0.06) < 0.9);
  assert.equal(computeLineFlashHeightRatio(0.12), 0);
});
