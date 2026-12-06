import { BUFFER_ROWS, PieceType, RotationDir, RotationState } from './types';

// Local cell offsets [x, y] (y increases downward) for each piece in each rotation state (0=Spawn, 1=CW, 2=180, 3=CCW)
// Bounding box origin matches standard SRS: 3x3 for J,L,S,T,Z; 4x4 for I; 4x3/2x2 for O.
export const PIECE_SHAPES: Record<PieceType, Record<RotationState, Array<[number, number]>>> = {
  I: {
    0: [[0, 1], [1, 1], [2, 1], [3, 1]],
    1: [[2, 0], [2, 1], [2, 2], [2, 3]],
    2: [[0, 2], [1, 2], [2, 2], [3, 2]],
    3: [[1, 0], [1, 1], [1, 2], [1, 3]],
  },
  O: {
    0: [[1, 0], [2, 0], [1, 1], [2, 1]],
    1: [[1, 0], [2, 0], [1, 1], [2, 1]],
    2: [[1, 0], [2, 0], [1, 1], [2, 1]],
    3: [[1, 0], [2, 0], [1, 1], [2, 1]],
  },
  T: {
    0: [[1, 0], [0, 1], [1, 1], [2, 1]],
    1: [[1, 0], [1, 1], [2, 1], [1, 2]],
    2: [[0, 1], [1, 1], [2, 1], [1, 2]],
    3: [[1, 0], [0, 1], [1, 1], [1, 2]],
  },
  S: {
    0: [[1, 0], [2, 0], [0, 1], [1, 1]],
    1: [[1, 0], [1, 1], [2, 1], [2, 2]],
    2: [[1, 1], [2, 1], [0, 2], [1, 2]],
    3: [[0, 0], [0, 1], [1, 1], [1, 2]],
  },
  Z: {
    0: [[0, 0], [1, 0], [1, 1], [2, 1]],
    1: [[2, 0], [1, 1], [2, 1], [1, 2]],
    2: [[0, 1], [1, 1], [1, 2], [2, 2]],
    3: [[1, 0], [0, 1], [1, 1], [0, 2]],
  },
  J: {
    0: [[0, 0], [0, 1], [1, 1], [2, 1]],
    1: [[1, 0], [2, 0], [1, 1], [1, 2]],
    2: [[0, 1], [1, 1], [2, 1], [2, 2]],
    3: [[1, 0], [1, 1], [0, 2], [1, 2]],
  },
  L: {
    0: [[2, 0], [0, 1], [1, 1], [2, 1]],
    1: [[1, 0], [1, 1], [1, 2], [2, 2]],
    2: [[0, 1], [1, 1], [2, 1], [0, 2]],
    3: [[0, 0], [1, 0], [1, 1], [1, 2]],
  },
};

// Spawn positions (col x, row y in 40-row board where row 20 is top visible row)
export function getSpawnPosition(type: PieceType): { x: number; y: number; rotation: RotationState } {
  if (type === 'I') {
    return { x: 3, y: BUFFER_ROWS - 2, rotation: 0 };
  }
  return { x: 3, y: BUFFER_ROWS - 2, rotation: 0 };
}

export function getNextRotation(current: RotationState, dir: RotationDir): RotationState {
  if (dir === 'cw') return ((current + 1) % 4) as RotationState;
  if (dir === 'ccw') return ((current + 3) % 4) as RotationState;
  return ((current + 2) % 4) as RotationState;
}

// Kick offsets in screen coordinates [dx, dy] where +dy is DOWN, -dy is UP.
// Standard SRS CW/CCW kicks for J, L, S, T, Z:
const JLSTZ_KICKS: Record<string, Array<[number, number]>> = {
  '0>1': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '1>0': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  '1>2': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  '2>1': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '2>3': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  '3>2': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '3>0': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '0>3': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
};

// TETR.IO SRS+ symmetrical I-piece CW/CCW kicks (y-down):
const I_KICKS_SRS_PLUS: Record<string, Array<[number, number]>> = {
  '0>1': [[0, 0], [1, 0], [-2, 0], [-2, 1], [1, -2]],
  '1>0': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
  '1>2': [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
  '2>1': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
  '2>3': [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
  '3>2': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
  '3>0': [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
  '0>3': [[0, 0], [-1, 0], [2, 0], [2, 1], [-1, -2]],
};

// TETR.IO SRS+ 180-degree rotation wallkick tables (y-down):
// Enables authentic 180 overhang tucks, T-Spin 180 kicks, and S/Z/L/J 180 spins!
const SRS_PLUS_180_KICKS: Record<string, Array<[number, number]>> = {
  '0>2': [[0, 0], [0, -1], [1, -1], [-1, -1], [1, 0], [-1, 0]],
  '2>0': [[0, 0], [0, 1], [-1, 1], [1, 1], [-1, 0], [1, 0]],
  '1>3': [[0, 0], [1, 0], [1, -2], [1, -1], [0, -2], [0, -1]],
  '3>1': [[0, 0], [-1, 0], [-1, -2], [-1, -1], [0, -2], [0, -1]],
};

const I_180_KICKS: Record<string, Array<[number, number]>> = {
  '0>2': [[0, 0], [0, -1], [0, 1], [1, 0], [-1, 0]],
  '2>0': [[0, 0], [0, 1], [0, -1], [-1, 0], [1, 0]],
  '1>3': [[0, 0], [1, 0], [-1, 0], [0, -1], [0, 1]],
  '3>1': [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]],
};

export function getWallKicks(
  type: PieceType,
  from: RotationState,
  to: RotationState,
  dir: RotationDir
): Array<[number, number]> {
  if (type === 'O') return [[0, 0]];
  const key = `${from}>${to}`;

  if (dir === '180') {
    if (type === 'I') {
      return I_180_KICKS[key] ?? [[0, 0]];
    }
    return SRS_PLUS_180_KICKS[key] ?? [[0, 0]];
  }

  if (type === 'I') {
    return I_KICKS_SRS_PLUS[key] ?? [[0, 0]];
  }
  return JLSTZ_KICKS[key] ?? [[0, 0]];
}

export function getPieceCells(
  type: PieceType,
  x: number,
  y: number,
  rotation: RotationState
): Array<{ x: number; y: number }> {
  return PIECE_SHAPES[type][rotation].map(([dx, dy]) => ({
    x: x + dx,
    y: y + dy,
  }));
}
