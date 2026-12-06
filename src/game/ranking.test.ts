import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCareerRank, evaluateRunRank, RANK_ORDER, trToRank } from './ranking';
import { RunRecord } from './types';

test('trToRank spans full C- to SS ladder monotonically', () => {
  assert.equal(trToRank(5000), 'C-');
  assert.equal(trToRank(7000), 'C');
  assert.equal(trToRank(12000), 'B');
  assert.equal(trToRank(16200), 'A');
  assert.equal(trToRank(20600), 'S');
  assert.equal(trToRank(23800), 'SS');
  assert.equal(RANK_ORDER[0], 'C-');
  assert.equal(RANK_ORDER[RANK_ORDER.length - 1], 'SS');
});

test('evaluateRunRank grades fast 40L Sprint as SS and slow 40L Sprint as C', () => {
  const legendSprint = evaluateRunRank({
    mode: 'sprint40',
    completed: true,
    durationMs: 24500,
    score: 32000,
    lines: 40,
    pps: 4.1,
    finessePercent: 98,
    apm: 75,
    allClears: 1,
  });
  assert.equal(legendSprint.rank, 'SS');
  assert.ok(legendSprint.tr >= 23500);

  const beginnerSprint = evaluateRunRank({
    mode: 'sprint40',
    completed: true,
    durationMs: 92000,
    score: 9000,
    lines: 40,
    pps: 1.0,
    finessePercent: 68,
    apm: 14,
    allClears: 0,
  });
  assert.ok(['C-', 'C', 'C+'].includes(beginnerSprint.rank));
});

test('evaluateRunRank grades Mode 99 placements & VS Bot wins accurately', () => {
  const maximus = evaluateRunRank({
    mode: 'royale99',
    completed: true,
    durationMs: 185000,
    score: 80000,
    lines: 120,
    pps: 2.8,
    finessePercent: 94,
    apm: 88,
    allClears: 1,
    placement: 1,
    kos: 12,
    difficulty: 'pro',
  });
  assert.equal(maximus.rank, 'SS');

  const earlyElim = evaluateRunRank({
    mode: 'royale99',
    completed: false,
    durationMs: 22000,
    score: 1800,
    lines: 4,
    pps: 0.9,
    finessePercent: 72,
    apm: 12,
    allClears: 0,
    placement: 94,
    kos: 0,
    difficulty: 'easy',
  });
  assert.equal(earlyElim.rank, 'C-');

  const botWin = evaluateRunRank({
    mode: 'bot',
    completed: true,
    durationMs: 90000,
    score: 42000,
    lines: 56,
    pps: 2.6,
    finessePercent: 93,
    apm: 72,
    allClears: 0,
    won: true,
  });
  assert.ok(RANK_ORDER.indexOf(botWin.rank) >= RANK_ORDER.indexOf('S'));
});

test('computeCareerRank aggregates history into weighted rank and progress toward next tier', () => {
  const makeRun = (id: string, durationMs: number, finessePercent: number): RunRecord => ({
    id,
    timestamp: Date.now(),
    mode: 'sprint40',
    completed: true,
    durationMs,
    score: 20000,
    lines: 40,
    pieces: 102,
    keysPressed: 300,
    pps: Number((102 / (durationMs / 1000)).toFixed(2)),
    kpp: 2.94,
    kps: 6.0,
    finessePercent,
    finesseFaults: 6,
    tspins: 2,
    spins180: 4,
    allClears: 0,
    maxCombo: 4,
    maxB2B: 3,
    apm: 45,
    gravityG: 0.02,
  });

  const summary = computeCareerRank([
    makeRun('r1', 64000, 82),
    makeRun('r2', 52000, 88),
    makeRun('r3', 42000, 94),
  ]);
  assert.equal(summary.totalGames, 3);
  assert.ok(summary.tr >= 15000);
  assert.ok(summary.progressPct >= 0 && summary.progressPct <= 100);
  assert.ok(RANK_ORDER.includes(summary.rank));
  assert.ok(RANK_ORDER.includes(summary.bestRank));
});
