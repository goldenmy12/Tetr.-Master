import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from './engine';
import {
  applyPlayerAttackToRoyale,
  createRoyale99State,
  getAttackerBonus,
  getPlayerBadgeMultiplier,
  ROYALE_DIFFICULTIES,
  setRoyaleTargetMode,
  stepRoyale99,
} from './royale99';

test('Mode 99 initializes 98 alive CPUs + player (99 total) with adjustable difficulties', () => {
  const rng = createRng(101);
  const state = createRoyale99State('hard', rng);
  assert.equal(state.bots.length, 98);
  assert.equal(state.aliveCount, 99);
  assert.equal(state.stage, 'top99');
  assert.equal(state.playerPlacement, null);
  assert.ok(ROYALE_DIFFICULTIES.extreme.targetApm > ROYALE_DIFFICULTIES.easy.targetApm);
});

test('Badge multiplier and attacker bonus scale monotonically like 99 battle royale', () => {
  assert.equal(getPlayerBadgeMultiplier(0), 1.0);
  assert.equal(getPlayerBadgeMultiplier(2), 1.5);
  assert.equal(getPlayerBadgeMultiplier(4), 2.0);
  assert.equal(getAttackerBonus(1), 0);
  assert.ok(getAttackerBonus(4) > getAttackerBonus(2));
});

test('Targeting modes (kos, badges, attackers) select expected CPU targets and award KOs', () => {
  const rng = createRng(202);
  const state = createRoyale99State('normal', rng);

  // Put bot #7 at critical height 18 so K.O.s targeting picks it and eliminates it!
  state.bots[7].height = 18;
  setRoyaleTargetMode(state, 'kos', rng);
  assert.deepEqual(state.currentTargetIds, [7]);

  const atkRes = applyPlayerAttackToRoyale(state, 4, rng);
  assert.equal(atkRes.kosEarned, 1);
  assert.equal(state.bots[7].alive, false);
  assert.equal(state.playerKos, 1);
  assert.equal(state.aliveCount, 98);

  // Attackers mode hits ALL bots currently targeting player simultaneously
  state.bots[10].targetingPlayer = true;
  state.bots[11].targetingPlayer = true;
  state.bots[12].targetingPlayer = true;
  setRoyaleTargetMode(state, 'attackers', rng);
  assert.ok(state.currentTargetIds.length >= 3);
});

test('Stepping Mode 99 simulation advances CPUs, generates incoming garbage, and transitions stages', () => {
  const rng = createRng(303);
  const state = createRoyale99State('pro', rng);
  let totalIncoming = 0;

  for (let i = 0; i < 200; i++) {
    const res = stepRoyale99(state, 250, rng);
    totalIncoming += res.incomingGarbageToPlayer;
  }

  assert.ok(totalIncoming > 0, 'Expected CPUs to send garbage attacks over time');
  assert.ok(state.aliveCount < 99, 'Expected CPU vs CPU eliminations to reduce alive count');
});
