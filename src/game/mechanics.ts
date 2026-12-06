// Pure, deterministic TETR.IO gameplay mechanics helpers
// Used by the web runtime and mirrored identically in switch-port/source/.

import type { GameMode } from './types';

// --- 1. Countdown State (STATE_COUNTDOWN, ~2.1 seconds) ---

export const COUNTDOWN_TOTAL_MS = 2100;
export const COUNTDOWN_GO_FLASH_MS = 380;

export type CountdownStep = '3' | '2' | '1' | 'GO!' | 'DONE';

export interface CountdownStatus {
  step: CountdownStep;
  stepProgress: number; // 0..1 within the current step
  boardAppearProgress: number; // 0..1 fast board slide/scale entrance (0..320ms)
  zoomScale: number; // fast zoom-out from ~1.75 -> 1.0
  opacity: number;
}

/**
 * Evaluates the ~2.1s STATE_COUNTDOWN timeline:
 *   0 .. 600ms    -> "3"   (boardappear at 0ms + countdown3 at 0ms)
 *   600 .. 1200ms -> "2"   (countdown2)
 *   1200 .. 1800ms-> "1"   (countdown1)
 *   1800 .. 2100ms-> "GO!" (go)
 *   >= 2100ms     -> "DONE" (gameplay starts; IRS/IHS triggers at the exact transition!)
 */
export function evaluateCountdown(elapsedMs: number): CountdownStatus {
  const clamped = Math.max(0, elapsedMs);
  const boardAppearProgress = Math.min(1, clamped / 320);

  if (clamped < 600) {
    const p = clamped / 600;
    return {
      step: '3',
      stepProgress: p,
      boardAppearProgress,
      zoomScale: 1.75 - 0.75 * Math.min(1, p * 2.2),
      opacity: p > 0.82 ? Math.max(0, 1 - (p - 0.82) / 0.18) : 1,
    };
  }
  if (clamped < 1200) {
    const p = (clamped - 600) / 600;
    return {
      step: '2',
      stepProgress: p,
      boardAppearProgress,
      zoomScale: 1.75 - 0.75 * Math.min(1, p * 2.2),
      opacity: p > 0.82 ? Math.max(0, 1 - (p - 0.82) / 0.18) : 1,
    };
  }
  if (clamped < 1800) {
    const p = (clamped - 1200) / 600;
    return {
      step: '1',
      stepProgress: p,
      boardAppearProgress,
      zoomScale: 1.75 - 0.75 * Math.min(1, p * 2.2),
      opacity: p > 0.82 ? Math.max(0, 1 - (p - 0.82) / 0.18) : 1,
    };
  }
  if (clamped < COUNTDOWN_TOTAL_MS) {
    const p = (clamped - 1800) / (COUNTDOWN_TOTAL_MS - 1800);
    return {
      step: 'GO!',
      stepProgress: p,
      boardAppearProgress: 1,
      zoomScale: 1.55 - 0.55 * Math.min(1, p * 2.4),
      opacity: 1,
    };
  }
  return {
    step: 'DONE',
    stepProgress: 1,
    boardAppearProgress: 1,
    zoomScale: 1,
    opacity: 0,
  };
}

// --- 2. Edge-Triggered Physical Collisions (Zero Spam) ---

export interface EdgeTriggerResult {
  shouldPlay: boolean;
  nextFlag: boolean;
}

/**
 * Triggers strictly once on the rising edge when moving into a wall/stack fails.
 * Resets only when a lateral move succeeds, direction is released, or a new piece spawns.
 */
export function evaluateWallHitEdge(moveSucceeded: boolean, alreadyHitWall: boolean): EdgeTriggerResult {
  if (moveSucceeded) {
    return { shouldPlay: false, nextFlag: false };
  }
  if (alreadyHitWall) {
    return { shouldPlay: false, nextFlag: true };
  }
  return { shouldPlay: true, nextFlag: true };
}

/**
 * Triggers strictly once on the airborne -> grounded transition.
 */
export function evaluateFloorHitEdge(isGroundedNow: boolean, wasGrounded: boolean): EdgeTriggerResult {
  if (!isGroundedNow) {
    return { shouldPlay: false, nextFlag: false };
  }
  if (wasGrounded) {
    return { shouldPlay: false, nextFlag: true };
  }
  return { shouldPlay: true, nextFlag: true };
}

// --- 3. Danger Zone, Hyperalert & Clutch ---

export const DANGER_HEIGHT_ENTER = 15;
export const HYPER_DANGER_HEIGHT = 17;
export const DANGER_HEIGHT_CLUTCH_EXIT = 13;
export const WARNING_COOLDOWN_MS = 4000;
export const HYPERALERT_COOLDOWN_MS = 3500;

export interface DangerState {
  inDanger: boolean;
  hyperDanger: boolean;
  lastWarningAtMs: number;
  lastHyperAlertAtMs: number;
}

export interface DangerEvalResult {
  next: DangerState;
  playWarning: boolean;
  playHyperAlert: boolean;
  playClutch: boolean;
}

export function createInitialDangerState(): DangerState {
  return {
    inDanger: false,
    hyperDanger: false,
    lastWarningAtMs: -999999,
    lastHyperAlertAtMs: -999999,
  };
}

export function evaluateDangerZone(
  prev: DangerState,
  maxStackHeight: number,
  linesCleared: number,
  nowMs: number
): DangerEvalResult {
  let inDanger = prev.inDanger;
  let hyperDanger = maxStackHeight >= HYPER_DANGER_HEIGHT;
  let lastWarningAtMs = prev.lastWarningAtMs;
  let lastHyperAlertAtMs = prev.lastHyperAlertAtMs;

  let playWarning = false;
  let playHyperAlert = false;
  let playClutch = false;

  // Clutch recovery: was in danger, cleared lines, and stack dropped strictly below 13
  if (prev.inDanger && linesCleared > 0 && maxStackHeight < DANGER_HEIGHT_CLUTCH_EXIT) {
    inDanger = false;
    hyperDanger = false;
    playClutch = true;
    return {
      next: { inDanger, hyperDanger, lastWarningAtMs, lastHyperAlertAtMs },
      playWarning,
      playHyperAlert,
      playClutch,
    };
  }

  // Natural drop below 13 without a line clear (e.g. board reset) silently exits danger
  if (maxStackHeight < DANGER_HEIGHT_CLUTCH_EXIT) {
    inDanger = false;
    hyperDanger = false;
    return {
      next: { inDanger, hyperDanger, lastWarningAtMs, lastHyperAlertAtMs },
      playWarning,
      playHyperAlert,
      playClutch,
    };
  }

  if (maxStackHeight >= HYPER_DANGER_HEIGHT) {
    inDanger = true;
    hyperDanger = true;
    if (nowMs - prev.lastHyperAlertAtMs >= HYPERALERT_COOLDOWN_MS) {
      playHyperAlert = true;
      lastHyperAlertAtMs = nowMs;
      lastWarningAtMs = nowMs; // avoid simultaneous warning + hyperalert stack
    }
  } else if (maxStackHeight >= DANGER_HEIGHT_ENTER) {
    const justEntered = !prev.inDanger;
    inDanger = true;
    hyperDanger = false;
    if (justEntered || nowMs - prev.lastWarningAtMs >= WARNING_COOLDOWN_MS) {
      playWarning = true;
      lastWarningAtMs = nowMs;
    }
  }

  return {
    next: { inDanger, hyperDanger, lastWarningAtMs, lastHyperAlertAtMs },
    playWarning,
    playHyperAlert,
    playClutch,
  };
}

// --- 4. Blitz Timer Ticks, Layered B2B & Power Combos ---

export type BlitzTimerSfx = 'timer1' | 'timer2' | null;

export function evaluateBlitzTimerTick(
  timeRemainingMs: number,
  lastTickSec: number
): { sfx: BlitzTimerSfx; nextLastTickSec: number } {
  if (timeRemainingMs <= 0) {
    return { sfx: null, nextLastTickSec: 0 };
  }
  const secLeft = Math.ceil(timeRemainingMs / 1000);
  if (secLeft >= 1 && secLeft <= 10 && secLeft !== lastTickSec) {
    return {
      sfx: secLeft <= 3 ? 'timer2' : 'timer1',
      nextLastTickSec: secLeft,
    };
  }
  return { sfx: null, nextLastTickSec: lastTickSec };
}

/**
 * B2B sound tier for active B2B chain (b2bCount >= 1 means 2nd+ consecutive difficult clear):
 *   1..3  -> btb_1
 *   4..7  -> btb_2
 *   8+    -> btb_3
 */
export function getB2BSfxTier(b2bCount: number): 0 | 1 | 2 | 3 {
  if (b2bCount <= 0) return 0;
  if (b2bCount <= 3) return 1;
  if (b2bCount <= 7) return 2;
  return 3;
}

/**
 * Power combo SFX (`combo_N_power.ogg`) triggers when the clear sustaining the combo
 * is a Quad (4+ lines) or a T-Spin/Spin.
 */
export function isPowerComboClear(linesCleared: number, isSpin: boolean): boolean {
  return isSpin || linesCleared >= 4;
}

/**
 * Combo break SFX (`combobreak.ogg`) triggers when dropping a combo of 3 or higher.
 */
export function shouldTriggerComboBreak(previousCombo: number): boolean {
  return previousCombo >= 3;
}

// --- 5. Personal Best Check ---

export function checkIsNewPersonalBest(params: {
  mode: GameMode;
  completed: boolean;
  durationMs: number;
  score: number;
  prevBestSprintMs: number | null;
  prevBestBlitzScore: number | null;
}): boolean {
  const { mode, completed, durationMs, score, prevBestSprintMs, prevBestBlitzScore } = params;
  if (!completed) return false;
  if (mode === 'sprint40') {
    return durationMs > 0 && (prevBestSprintMs === null || durationMs < prevBestSprintMs);
  }
  if (mode === 'blitz') {
    return score > 0 && (prevBestBlitzScore === null || score > prevBestBlitzScore);
  }
  return false;
}
