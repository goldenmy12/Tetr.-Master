// Pure, zero-dependency VFX physics & TETR.IO Damage/Spike math shared by renderer and unit tests.

export const SPRING_K = 820;
export const SPRING_DAMPING = 44;

export const TILT_SPRING_K = 520;
export const TILT_SPRING_DAMPING = 32;

export const HARD_DROP_TRAIL_DURATION_SEC = 0.16;
export const HARD_DROP_TRAIL_INITIAL_ALPHA = 0.35;

export const LOCK_FLASH_DURATION_SEC = 0.10;
export const LOCK_FLASH_INITIAL_ALPHA = 0.60;

export const LINE_FLASH_DURATION_SEC = 0.12;
export const B2B_BREAK_FLASH_DURATION_SEC = 0.24;

export const SPIKE_WINDOW_SEC = 1.5;
export const DAMAGE_POP_DURATION_SEC = 0.10;
export const DAMAGE_HOLD_DURATION_SEC = 0.65;
export const DAMAGE_FADE_DURATION_SEC = 0.22;

export interface Spring1DState {
  pos: number;
  vel: number;
}

export function stepSpringDamper(
  state: Spring1DState,
  dtSec: number,
  springK = SPRING_K,
  damping = SPRING_DAMPING
): Spring1DState {
  // Sub-step if dt is large so spring stability is guaranteed even at 30fps
  const steps = dtSec > 0.02 ? 2 : 1;
  const h = dtSec / steps;
  let pos = state.pos;
  let vel = state.vel;

  for (let i = 0; i < steps; i++) {
    const acc = -springK * pos - damping * vel;
    vel += acc * h;
    pos += vel * h;
  }

  if (Math.abs(pos) < 0.02 && Math.abs(vel) < 0.05) {
    pos = 0;
    vel = 0;
  }
  return { pos, vel };
}

/**
 * Computes Hard Drop downward velocity impulse calibrated so peak board dip
 * lands cleanly between +6px and +10px and settles in ~140ms.
 */
export function computeHardDropImpulse(droppedRows: number): number {
  const clamped = Math.max(0, Math.min(20, droppedRows));
  return 620 + clamped * 17.5; // Peak ~6.3px (0 rows) to ~9.8px (20 rows), settling in ~140ms
}

/**
 * Computes Wall Bump horizontal velocity impulse calibrated for ~±3px peak push.
 */
export function computeWallBumpImpulse(dir: -1 | 1): number {
  return dir * 300; // Peak ~±3.04px
}

export function computeHardDropTrailAlpha(elapsedSec: number): number {
  if (elapsedSec <= 0) return HARD_DROP_TRAIL_INITIAL_ALPHA;
  if (elapsedSec >= HARD_DROP_TRAIL_DURATION_SEC) return 0;
  const t = 1 - elapsedSec / HARD_DROP_TRAIL_DURATION_SEC;
  return HARD_DROP_TRAIL_INITIAL_ALPHA * t;
}

export function computeLockFlashAlpha(elapsedSec: number): number {
  if (elapsedSec <= 0) return LOCK_FLASH_INITIAL_ALPHA;
  if (elapsedSec >= LOCK_FLASH_DURATION_SEC) return 0;
  const t = 1 - elapsedSec / LOCK_FLASH_DURATION_SEC;
  return LOCK_FLASH_INITIAL_ALPHA * t;
}

/**
 * Returns normalized vertical height ratio [1 -> 0] for the 120ms white line-clear strip.
 */
export function computeLineFlashHeightRatio(elapsedSec: number): number {
  if (elapsedSec <= 0) return 1;
  if (elapsedSec >= LINE_FLASH_DURATION_SEC) return 0;
  const progress = elapsedSec / LINE_FLASH_DURATION_SEC;
  // Crisp ease-in vertical collapse
  return Math.max(0, 1 - progress * progress);
}

export interface DamageNumberItem {
  active: boolean;
  value: number;
  x: number;
  y: number;
  baseY: number;
  elapsedSinceHit: number; // Resets on spike accumulation (< 1.5s)
  popElapsed: number; // 0 .. DAMAGE_POP_DURATION_SEC
  riseOffset: number;
  hits: number;
}

export function createEmptyDamageNumber(): DamageNumberItem {
  return {
    active: false,
    value: 0,
    x: 0,
    y: 0,
    baseY: 0,
    elapsedSinceHit: 0,
    popElapsed: DAMAGE_POP_DURATION_SEC,
    riseOffset: 0,
    hits: 0,
  };
}

/**
 * Accumulates incoming attack into the active Spike Counter if within < 1.5s,
 * or starts a fresh damage number at (x, y) over the cleared rows.
 */
export function triggerSpikeDamageNumber(
  pool: DamageNumberItem[],
  activeSpikeIdx: number,
  attack: number,
  x: number,
  y: number
): number {
  if (attack <= 0 || pool.length === 0) return activeSpikeIdx;

  // Check if current active spike is still within the 1.5s cumulative window
  if (
    activeSpikeIdx >= 0 &&
    activeSpikeIdx < pool.length &&
    pool[activeSpikeIdx].active &&
    pool[activeSpikeIdx].elapsedSinceHit < SPIKE_WINDOW_SEC
  ) {
    const existing = pool[activeSpikeIdx];
    existing.value += attack;
    existing.hits += 1;
    existing.elapsedSinceHit = 0;
    existing.popElapsed = 0;
    // Blend position smoothly toward latest cleared row while staying visible
    existing.x = existing.x * 0.45 + x * 0.55;
    existing.y = existing.y * 0.45 + y * 0.55;
    existing.baseY = existing.y;
    existing.riseOffset = 0;
    return activeSpikeIdx;
  }

  // Find a free slot or recycle the oldest slot
  let slot = pool.findIndex((item) => !item.active);
  if (slot < 0) {
    slot = 0;
    let maxAge = -1;
    for (let i = 0; i < pool.length; i++) {
      if (pool[i].elapsedSinceHit > maxAge) {
        maxAge = pool[i].elapsedSinceHit;
        slot = i;
      }
    }
  }

  const target = pool[slot];
  target.active = true;
  target.value = attack;
  target.x = x;
  target.y = y;
  target.baseY = y;
  target.elapsedSinceHit = 0;
  target.popElapsed = 0;
  target.riseOffset = 0;
  target.hits = 1;
  return slot;
}

export function stepDamageNumber(item: DamageNumberItem, dtSec: number): void {
  if (!item.active) return;
  item.elapsedSinceHit += dtSec;
  item.popElapsed = Math.min(DAMAGE_POP_DURATION_SEC, item.popElapsed + dtSec);
  // Gently float upward while visible
  item.riseOffset -= dtSec * 22;

  const totalVisible = DAMAGE_POP_DURATION_SEC + DAMAGE_HOLD_DURATION_SEC + DAMAGE_FADE_DURATION_SEC;
  // Keep alive until BOTH visible fade completes AND spike window check doesn't revive dead visual
  // Note: once elapsedSinceHit >= totalVisible (0.97s), alpha is 0, but we keep active=true?
  // No: visually hide when elapsedSinceHit >= totalVisible, while spike window is 1.5s.
  // Actually, if a spike happens at 1.2s (after fade finished at 0.97s), TETR.IO still accumulates
  // if within 1.5s! So keep `active = true` until `SPIKE_WINDOW_SEC` (1.5s) and render only while alpha > 0.01!
  if (item.elapsedSinceHit >= Math.max(totalVisible, SPIKE_WINDOW_SEC)) {
    item.active = false;
  }
}

/**
 * Scale pop from 1.6 -> 1.0 in 100ms with snappy ease-out.
 */
export function computeDamagePopScale(popElapsedSec: number): number {
  if (popElapsedSec <= 0) return 1.6;
  if (popElapsedSec >= DAMAGE_POP_DURATION_SEC) return 1.0;
  const t = popElapsedSec / DAMAGE_POP_DURATION_SEC;
  const eased = 1 - (1 - t) * (1 - t);
  return 1.6 - 0.6 * eased;
}

/**
 * Alpha lifecycle: full opacity during 100ms pop + 650ms hold, then fast fade-out over 220ms.
 */
export function computeDamageAlpha(elapsedSinceHitSec: number): number {
  const holdEnd = DAMAGE_POP_DURATION_SEC + DAMAGE_HOLD_DURATION_SEC;
  if (elapsedSinceHitSec <= holdEnd) return 1;
  const fadeElapsed = elapsedSinceHitSec - holdEnd;
  if (fadeElapsed >= DAMAGE_FADE_DURATION_SEC) return 0;
  return Math.max(0, 1 - fadeElapsed / DAMAGE_FADE_DURATION_SEC);
}

export interface DamageVisualTier {
  color: string;
  glowColor: string;
  strokeColor: string;
  fontSizePx: number;
  jitterPx: number;
}

/**
 * Escalates color (white -> yellow -> fiery orange -> crimson red), size, and jitter
 * as single-hit or cumulative Spike Counter climbs!
 */
export function getDamageVisualTier(value: number, cellSize = 28): DamageVisualTier {
  const scaleFactor = cellSize / 28;
  const baseSize = Math.round((34 + Math.min(26, Math.max(0, value - 1) * 1.9)) * scaleFactor);

  if (value >= 11) {
    return {
      color: '#FF314B',
      glowColor: 'rgba(255, 42, 68, 0.95)',
      strokeColor: '#2B040A',
      fontSizePx: baseSize,
      jitterPx: Math.min(5.5, 2.6 + (value - 10) * 0.42) * scaleFactor,
    };
  }
  if (value >= 7) {
    return {
      color: '#FF8A1E',
      glowColor: 'rgba(255, 130, 24, 0.88)',
      strokeColor: '#2A1002',
      fontSizePx: baseSize,
      jitterPx: (1.5 + (value - 7) * 0.35) * scaleFactor,
    };
  }
  if (value >= 4) {
    return {
      color: '#FFE135',
      glowColor: 'rgba(255, 225, 53, 0.78)',
      strokeColor: '#241D02',
      fontSizePx: baseSize,
      jitterPx: (0.7 + (value - 4) * 0.25) * scaleFactor,
    };
  }
  return {
    color: '#FFFFFF',
    glowColor: 'rgba(255, 255, 255, 0.65)',
    strokeColor: '#0A0A0D',
    fontSizePx: baseSize,
    jitterPx: 0,
  };
}
