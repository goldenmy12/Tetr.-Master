import { BOARD_COLS, FinesseReport, PieceType, RotationState } from './types';
import { getSpawnPosition, PIECE_SHAPES } from './srs';

interface OptimalPlan {
  keys: number;
  sequence: string[];
}

function getBoundsX(type: PieceType, rot: RotationState): { minDx: number; maxDx: number } {
  const cells = PIECE_SHAPES[type][rot];
  let minDx = Infinity;
  let maxDx = -Infinity;
  for (const [dx] of cells) {
    if (dx < minDx) minDx = dx;
    if (dx > maxDx) maxDx = dx;
  }
  return { minDx, maxDx };
}

function getNormalizedLeftCol(type: PieceType, x: number, rot: RotationState): number {
  const { minDx } = getBoundsX(type, rot);
  return x + minDx;
}

/**
 * Computes the optimal 2-step finesse keystroke count & human-readable sequence
 * for placing a piece at target left-edge column `targetLeftCol` and `targetRot`.
 *
 * Counts movement + rotation presses (excluding Hard Drop, which is constant +1).
 * Supports 180° rotation as 1 keypress (authentic TETR.IO finesse!).
 * Also handles symmetric pieces (O, I, S, Z) where equivalent orientations may be cheaper.
 */
export function computeOptimalFinesse(
  type: PieceType,
  targetX: number,
  targetRot: RotationState
): OptimalPlan {
  if (type === 'O') {
    // O never needs rotation
    return computeHorizontalPlan(type, 0, targetX, []);
  }

  // Candidate equivalent rotations for symmetric pieces:
  // I: 0 & 2 are horizontal, 1 & 3 are vertical
  // S & Z: 0 & 2 are horizontal, 1 & 3 are vertical
  let candidateRots: RotationState[] = [targetRot];
  if (type === 'I' || type === 'S' || type === 'Z') {
    if (targetRot === 0 || targetRot === 2) {
      candidateRots = [0, 2];
    } else {
      candidateRots = [1, 3];
    }
  }

  const targetLeftCol = getNormalizedLeftCol(type, targetX, targetRot);
  let best: OptimalPlan | null = null;

  for (const rot of candidateRots) {
    const { minDx } = getBoundsX(type, rot);
    const equivX = targetLeftCol - minDx;

    const rotActions: string[] =
      rot === 0 ? [] : rot === 1 ? ['CW'] : rot === 3 ? ['CCW'] : ['180°'];

    // Strategy A: Rotate at spawn, then move horizontally
    const planA = computeHorizontalPlan(type, rot, equivX, rotActions);
    if (!best || planA.keys < best.keys) {
      best = planA;
    }

    // Strategy B: DAS to wall in spawn state, then rotate (wall-kick / DAS-wall trick!)
    if (rot !== 0) {
      const spawnBounds = getBoundsX(type, 0);
      const rotBounds = getBoundsX(type, rot);
      const leftWallSpawnX = -spawnBounds.minDx;
      const rightWallSpawnX = BOARD_COLS - 1 - spawnBounds.maxDx;

      // After rotating at left wall, piece x might shift by wallkick if out of bounds
      const leftAfterRotX = Math.max(leftWallSpawnX, -rotBounds.minDx);
      const distFromLeftAfterRot = Math.abs(equivX - leftAfterRotX);
      if (distFromLeftAfterRot <= 1) {
        const seq = ['DAS-L', ...rotActions];
        if (equivX > leftAfterRotX) seq.push('Tap-R');
        if (equivX < leftAfterRotX) seq.push('Tap-L');
        const candidate: OptimalPlan = { keys: seq.length, sequence: seq };
        if (!best || candidate.keys < best.keys) best = candidate;
      }

      const rightAfterRotX = Math.min(rightWallSpawnX, BOARD_COLS - 1 - rotBounds.maxDx);
      const distFromRightAfterRot = Math.abs(equivX - rightAfterRotX);
      if (distFromRightAfterRot <= 1) {
        const seq = ['DAS-R', ...rotActions];
        if (equivX < rightAfterRotX) seq.push('Tap-L');
        if (equivX > rightAfterRotX) seq.push('Tap-R');
        const candidate: OptimalPlan = { keys: seq.length, sequence: seq };
        if (!best || candidate.keys < best.keys) best = candidate;
      }
    }
  }

  return best ?? { keys: 0, sequence: ['Drop'] };
}

function computeHorizontalPlan(
  type: PieceType,
  rot: RotationState,
  targetX: number,
  rotActions: string[]
): OptimalPlan {
  const spawn = getSpawnPosition(type);
  const { minDx, maxDx } = getBoundsX(type, rot);
  const minValidX = -minDx;
  const maxValidX = BOARD_COLS - 1 - maxDx;

  const clampedTargetX = Math.max(minValidX, Math.min(maxValidX, targetX));
  const deltaFromSpawn = clampedTargetX - spawn.x;

  // Option 1: Direct taps from spawn
  const directTaps = Math.abs(deltaFromSpawn);
  const directSeq: string[] = [...rotActions];
  for (let i = 0; i < directTaps; i++) {
    directSeq.push(deltaFromSpawn < 0 ? 'Tap-L' : 'Tap-R');
  }

  // Option 2: DAS Left to left wall + optional tap right back
  const distFromLeftWall = clampedTargetX - minValidX;
  const dasLeftKeys = rotActions.length + 1 + distFromLeftWall;
  const dasLeftSeq: string[] = [...rotActions, 'DAS-L'];
  for (let i = 0; i < distFromLeftWall; i++) {
    dasLeftSeq.push('Tap-R');
  }

  // Option 3: DAS Right to right wall + optional tap left back
  const distFromRightWall = maxValidX - clampedTargetX;
  const dasRightKeys = rotActions.length + 1 + distFromRightWall;
  const dasRightSeq: string[] = [...rotActions, 'DAS-R'];
  for (let i = 0; i < distFromRightWall; i++) {
    dasRightSeq.push('Tap-L');
  }

  let best: OptimalPlan = { keys: directSeq.length, sequence: directSeq };
  if (dasLeftKeys < best.keys) {
    best = { keys: dasLeftKeys, sequence: dasLeftSeq };
  }
  if (dasRightKeys < best.keys) {
    best = { keys: dasRightKeys, sequence: dasRightSeq };
  }

  if (best.sequence.length === 0) {
    return { keys: 0, sequence: ['Hard Drop'] };
  }
  return best;
}

export function evaluateFinesse(
  piece: PieceType,
  targetX: number,
  targetRot: RotationState,
  actualMovementAndRotKeys: number,
  used180: boolean,
  wasSoftDropSpin: boolean
): FinesseReport {
  const optimal = computeOptimalFinesse(piece, targetX, targetRot);
  // If the player performed a genuine soft-drop tuck/spin, don't unfairly penalize standard 2-step finesse
  const faults = wasSoftDropSpin
    ? 0
    : Math.max(0, actualMovementAndRotKeys - optimal.keys);

  return {
    piece,
    col: getNormalizedLeftCol(piece, targetX, targetRot),
    rotation: targetRot,
    actualKeys: actualMovementAndRotKeys,
    optimalKeys: optimal.keys,
    faults,
    isOptimal: faults === 0,
    optimalSequence: optimal.sequence,
    used180,
  };
}
