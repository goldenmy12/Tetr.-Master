import {
  ActivePiece,
  BOARD_COLS,
  BoardGrid,
  GameMode,
  MoveHint,
  PieceType,
  RotationState,
} from './types';
import { getPieceCells, getSpawnPosition } from './srs';
import {
  analyzeBoard,
  getGhostY,
  isValidPosition,
  lockAndClearLines,
  tryRotatePiece,
} from './engine';

const ROTATION_NAMES: Record<RotationState, string> = {
  0: 'Flat (0°)',
  1: 'CW (90°)',
  2: '180°',
  3: 'CCW (270°)',
};

function evaluateCandidate(
  boardBefore: BoardGrid,
  piece: ActivePiece,
  mode: GameMode,
  useHold: boolean,
  isSpin: boolean
): MoveHint {
  const { nextBoard, clearedRows, isAllClear } = lockAndClearLines(boardBefore, piece);
  const diagBefore = analyzeBoard(boardBefore);
  const diagAfter = analyzeBoard(nextBoard);
  const linesCleared = clearedRows.length;

  let score = 0;

  if (isAllClear) {
    score += 50000;
  }

  // Holes are the #1 enemy in modern guideline Tetris
  const holesDelta = diagAfter.holes - diagBefore.holes;
  score -= diagAfter.holes * 140;
  if (holesDelta > 0) score -= holesDelta * 120;
  if (holesDelta < 0) score += Math.abs(holesDelta) * 95; // Reward clean downstacking uncovering holes

  // Surface smoothness (bumpiness)
  score -= diagAfter.bumpiness * 14;

  // Stack height discipline
  score -= diagAfter.maxHeight * 18;
  if (diagAfter.maxHeight > 14) {
    score -= (diagAfter.maxHeight - 14) * 55;
  }

  // Parity balance (especially critical for All Clear & clean stacking)
  score -= diagAfter.parityDiff * (mode === 'allclear' ? 24 : 5);

  if (mode === 'allclear') {
    // In All Clear mode, keeping stack <= 4 rows and total cells divisible by 4 is crucial
    if (diagAfter.maxHeight <= 4) score += 90;
    else score -= (diagAfter.maxHeight - 4) * 85;

    if (diagAfter.cellsMod4 === 0) score += 35;
    if (linesCleared > 0 && diagAfter.holes === 0) score += linesCleared * 40;
  } else {
    // Sprint / Practice / Finesse: reward Quads, T-Spins, and preserving a clean 9-0 or 6-3 well
    if (linesCleared === 4) score += 380;
    else if (isSpin && linesCleared >= 2) score += 420;
    else if (isSpin && linesCleared === 1) score += 170;
    else if (linesCleared === 1 && diagBefore.maxHeight < 10) score -= 25; // Avoid burning singles when low
    else if (linesCleared > 0 && diagBefore.maxHeight >= 10) score += linesCleared * 65;

    // Reward keeping Col 9 (9-0) or Col 6 (6-3) clean as a Quad well
    if (
      (diagAfter.wellCol === 9 || diagAfter.wellCol === 6 || diagAfter.wellCol === 0) &&
      diagAfter.wellDepth >= 2 &&
      diagAfter.wellDepth <= 6
    ) {
      score += 45;
    }
  }

  // Slight penalty for Hold so we only suggest Hold when it gives a clear advantage
  if (useHold) {
    score -= 18;
  }

  const cells = getPieceCells(piece.type, piece.x, piece.y, piece.rotation);
  const leftCol = Math.min(...cells.map((c) => c.x)) + 1;

  // Build concise, coach-like rationale
  let reason = '';
  if (isAllClear) {
    reason = `${useHold ? 'Hold for ' + piece.type + ' · ' : ''}Perfect Clear! Drop in Col ${leftCol} (${ROTATION_NAMES[piece.rotation]}) to clear the entire board.`;
  } else if (isSpin && linesCleared >= 2) {
    reason = `${useHold ? 'Hold for ' + piece.type + ' · ' : ''}Spin Double/Triple! Tuck into Col ${leftCol} (${ROTATION_NAMES[piece.rotation]}) for high efficiency & B2B.`;
  } else if (linesCleared === 4) {
    reason = `${useHold ? 'Hold for I · ' : ''}Clean Quad in Col ${leftCol} — drops stack height and keeps B2B active.`;
  } else if (holesDelta < 0) {
    reason = `${useHold ? 'Hold for ' + piece.type + ' · ' : ''}Downstack in Col ${leftCol} (${ROTATION_NAMES[piece.rotation]}) — uncovers ${Math.abs(holesDelta)} buried hole${Math.abs(holesDelta) > 1 ? 's' : ''}.`;
  } else if (mode === 'allclear') {
    reason = `${useHold ? 'Hold for ' + piece.type + ' · ' : ''}Col ${leftCol} (${ROTATION_NAMES[piece.rotation]}) keeps stack ≤ 4 rows with ${diagAfter.holes} holes (${diagAfter.filledCells % 4 === 0 ? 'even parity' : 'setup'}).`;
  } else if (diagAfter.holes === 0 && diagAfter.wellDepth >= 2) {
    reason = `${useHold ? 'Hold for ' + piece.type + ' · ' : ''}Col ${leftCol} (${ROTATION_NAMES[piece.rotation]}) preserves Col ${diagAfter.wellCol + 1} well with a flat surface.`;
  } else {
    reason = `${useHold ? 'Hold for ' + piece.type + ' · ' : ''}Place in Col ${leftCol} (${ROTATION_NAMES[piece.rotation]}) to minimize holes & bumpiness.`;
  }

  return {
    piece: piece.type,
    useHold,
    targetX: piece.x,
    targetY: piece.y,
    targetRotation: piece.rotation,
    cells,
    reason,
    isAllClear,
    isSpin,
    linesCleared,
    score,
  };
}

function enumeratePlacementsForPiece(
  board: BoardGrid,
  type: PieceType,
  mode: GameMode,
  useHold: boolean
): MoveHint[] {
  const results: MoveHint[] = [];
  const seen = new Set<string>();
  const spawn = getSpawnPosition(type);

  const rotations: RotationState[] = type === 'O' ? [0] : [0, 1, 2, 3];

  for (const rot of rotations) {
    for (let x = -2; x < BOARD_COLS + 1; x++) {
      if (!isValidPosition(board, type, x, spawn.y, rot)) continue;
      const landedY = getGhostY(board, { type, x, y: spawn.y, rotation: rot });
      const key = `${x},${landedY},${rot}`;
      if (!seen.has(key)) {
        seen.add(key);
        results.push(
          evaluateCandidate(board, { type, x, y: landedY, rotation: rot }, mode, useHold, false)
        );
      }

      // Also check CW, CCW, and 180° spin kicks directly from landed position!
      if (type !== 'O') {
        const landedPiece: ActivePiece = { type, x, y: landedY, rotation: rot };
        for (const dir of ['cw', 'ccw', '180'] as const) {
          const rotRes = tryRotatePiece(board, landedPiece, dir);
          if (rotRes.success) {
            const spunY = getGhostY(board, rotRes.piece);
            const spunPiece: ActivePiece = { ...rotRes.piece, y: spunY };
            const spunKey = `${spunPiece.x},${spunPiece.y},${spunPiece.rotation}`;
            if (!seen.has(spunKey)) {
              seen.add(spunKey);
              const spunLocked = spunY === rotRes.piece.y && rotRes.kickIndex > 0;
              results.push(
                evaluateCandidate(board, spunPiece, mode, useHold, spunLocked)
              );
            }
          }
        }
      }
    }
  }

  return results;
}

export function findBestMove(
  board: BoardGrid,
  activeType: PieceType,
  holdType: PieceType | null,
  nextType: PieceType | null,
  canHold: boolean,
  mode: GameMode
): MoveHint | null {
  const candidates = enumeratePlacementsForPiece(board, activeType, mode, false);

  if (canHold) {
    const swapType = holdType ?? nextType;
    if (swapType && swapType !== activeType) {
      candidates.push(...enumeratePlacementsForPiece(board, swapType, mode, true));
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0];
}
