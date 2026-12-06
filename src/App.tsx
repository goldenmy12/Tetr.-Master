import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  Compass,
  Eye,
  Flame,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  BOT_PRESETS,
  BotConfig,
  BUFFER_ROWS,
  CellValue,
  ClearEvent,
  FinesseReport,
  GameMode,
  GamePhase,
  HandlingConfig,
  MoveHint,
  MusicContext,
  PIECE_COLORS,
  PieceType,
  RankTier,
  RoyaleDifficulty,
  RoyaleTargetMode,
  RunRecord,
  TOTAL_ROWS,
} from './game/types';
import { getPieceCells } from './game/srs';
import {
  getBlitzGravityForLevel,
  isValidPosition,
  TetrisEngine,
} from './game/engine';
import { findBestMove } from './game/aiCoachEngine';
import { computeBotMove } from './game/botEngine';
import { evaluateRunRank, RANK_META } from './game/ranking';
import {
  applyPlayerAttackToRoyale,
  createRoyale99State,
  Royale99State,
  setRoyaleTargetMode,
  stepRoyale99,
} from './game/royale99';
import {
  DRILL_CATEGORIES,
  DrillCategory,
  getDrillStages,
  SPIN_PATTERNS,
} from './game/spinsData';
import { createTopOutExplosion } from './game/explosion';
import {
  clearRunHistory,
  loadHandlingConfig,
  loadRunHistory,
  restoreDemoHistory,
  saveHandlingConfig,
  saveRunRecord,
} from './game/storage';
import { soundEngine } from './game/sound';
import { getPieceBaseColor } from './game/customization';
import {
  computeHardDropImpulse,
  computeWallBumpImpulse,
  createEmptyDamageNumber,
  triggerSpikeDamageNumber,
} from './game/vfxMath';
import {
  checkIsNewPersonalBest,
  createInitialDangerState,
  evaluateBlitzTimerTick,
  evaluateCountdown,
  evaluateFloorHitEdge,
  evaluateWallHitEdge,
  evaluateDangerZone,
} from './game/mechanics';
import { BoardVisualState } from './components/TetrisBoardCanvas';
import { SideCalloutData, TetrioBoardFrame } from './components/TetrioBoardFrame';
import { BotArenaView, BotThoughtEntry } from './components/BotArenaView';
import { Royale99View } from './components/Royale99View';
import { StartupIntro } from './components/StartupIntro';
import { BrandEmblem } from './components/BrandEmblem';
import { TitleScreen } from './components/TitleScreen';
import { formatKeyCode, SettingsModal } from './components/SettingsModal';
import { AnalyticsModal } from './components/AnalyticsModal';
import { SpinsAndTipsModal } from './components/SpinsAndTipsModal';
import { AICoachModal } from './components/AICoachModal';
import { CustomizationModal } from './components/CustomizationModal';
import { MusicPlayerBar } from './components/MusicPlayerBar';
import {
  IconAnalytics,
  IconCoach,
  IconHandling,
  IconSpins,
} from './components/TetrioIcons';

type ActivePanel = 'none' | 'settings' | 'analytics' | 'spins' | 'coach' | 'customize';

const PARTICLE_POOL_SIZE = 140;
const LINE_FLASH_POOL_SIZE = 16;
const LOCK_FLASH_POOL_SIZE = 4;
const DAMAGE_NUMBER_POOL_SIZE = 6;

const MODE_LABELS: Record<GameMode, string> = {
  sprint40: '40L',
  blitz: 'BLITZ',
  zen: 'ZEN',
  spins: 'DOJO',
  bot: 'VS BOT',
  royale99: '99',
  allclear: 'PC',
  finesse: 'FINESSE',
};

function createVisualState(engine: TetrisEngine, handling: HandlingConfig): BoardVisualState {
  return {
    board: engine.board,
    active: engine.active,
    heatmap: engine.heatmap,
    showGhost: handling.showGhost,
    showHeatmapOverlay: handling.showHeatmapOverlay,
    moveHint: null,
    spinTargetCells: null,
    incomingGarbage: 0,
    lockProgress: 0,
    b2bLevel: 0,
    b2bBreakFlashElapsed: -1,
    inDanger: false,
    hyperDanger: false,
    offsetX: 0,
    offsetY: 0,
    velX: 0,
    velY: 0,
    tiltRad: 0,
    tiltVel: 0,
    shakeTrauma: 0,
    zenFlashAlpha: 0,
    hardDropTrail: null,
    lockFlashes: Array.from({ length: LOCK_FLASH_POOL_SIZE }, () => ({
      active: false,
      cells: [],
      elapsed: 0,
    })),
    lineFlashes: Array.from({ length: LINE_FLASH_POOL_SIZE }, () => ({
      active: false,
      boardRow: 0,
      elapsed: 0,
    })),
    damageNumbers: Array.from({ length: DAMAGE_NUMBER_POOL_SIZE }, () =>
      createEmptyDamageNumber()
    ),
    activeSpikeIdx: -1,
    particles: Array.from({ length: PARTICLE_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      gravity: 260,
      size: 4,
      color: '#ffffff',
      life: 0,
      maxLife: 0.4,
      additive: true,
    })),
  };
}

function formatClockMs(ms: number): string {
  const safe = Math.max(0, ms);
  const totalSec = safe / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const millis = Math.floor(safe % 1000);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

function spawnLockFlashIntoVisual(
  v: BoardVisualState,
  lockedCells: Array<{ x: number; y: number }>
) {
  let slot = v.lockFlashes.findIndex((lf) => !lf.active);
  if (slot < 0) slot = 0;
  v.lockFlashes[slot].active = true;
  v.lockFlashes[slot].cells = lockedCells.map((c) => ({ x: c.x, y: c.y }));
  v.lockFlashes[slot].elapsed = 0;
}

/**
 * Spawns 4 to 8 delicate rising micro-particles along a Hard Drop trail.
 */
function spawnHardDropRisingParticles(
  v: BoardVisualState,
  lockedCells: Array<{ x: number; y: number }>,
  startY: number,
  color: string,
  cellSize = 28
) {
  if (lockedCells.length === 0) return;
  const count = 4 + Math.floor(Math.random() * 5); // 4..8 rising micro-particles
  let slot = 0;
  for (let i = 0; i < count; i++) {
    while (slot < PARTICLE_POOL_SIZE && v.particles[slot].active) slot++;
    if (slot >= PARTICLE_POOL_SIZE) return;
    const cell = lockedCells[i % lockedCells.length];
    const minRow = Math.max(0, startY - (BUFFER_ROWS - 2));
    const maxRow = cell.y - (BUFFER_ROWS - 2);
    if (maxRow < 0) continue;
    const spawnRow = minRow + Math.random() * Math.max(0.4, maxRow - minRow + 0.6);
    const p = v.particles[slot];
    p.active = true;
    p.x = cell.x * cellSize + cellSize * (0.2 + Math.random() * 0.6);
    p.y = spawnRow * cellSize + cellSize * 0.5;
    p.vx = (Math.random() - 0.5) * 34;
    p.vy = -(48 + Math.random() * 78); // Rising upward!
    p.gravity = 55; // Ultra-light drag/gravity so sparks drift upward
    p.size = 2 + Math.random() * 2.5;
    p.color = Math.random() > 0.35 ? color : '#FFFFFF';
    p.maxLife = 0.24 + Math.random() * 0.18;
    p.life = p.maxLife;
    p.additive = true;
    slot++;
  }
}

/**
 * Activates 120ms vertically shrinking white line flashes AND spawns 15..30 square
 * particles in the exact mino colors of the cleared row(s) with additive glow (350ms..500ms).
 */
function spawnRowFlashesIntoVisual(
  v: BoardVisualState,
  clearedRows: number[],
  clearedRowColors: CellValue[][] | undefined,
  fallbackColor: string,
  cellSize = 28
) {
  if (clearedRows.length === 0) return;
  let fIdx = 0;
  let pIdx = 0;

  // Target 15..30 square particles total per clear (scales naturally with 1..4 lines)
  const totalParticles = Math.min(30, Math.max(15, 13 + clearedRows.length * 4));
  const perRow = Math.max(4, Math.ceil(totalParticles / clearedRows.length));

  for (let rIdx = 0; rIdx < clearedRows.length; rIdx++) {
    const row = clearedRows[rIdx];
    const rowColors = clearedRowColors?.[rIdx];

    while (fIdx < LINE_FLASH_POOL_SIZE && v.lineFlashes[fIdx].active) fIdx++;
    if (fIdx < LINE_FLASH_POOL_SIZE) {
      v.lineFlashes[fIdx].active = true;
      v.lineFlashes[fIdx].boardRow = row;
      v.lineFlashes[fIdx].elapsed = 0;
      fIdx++;
    }

    const drawY = row - (BUFFER_ROWS - 2);
    if (drawY < 0) continue;

    for (let k = 0; k < perRow; k++) {
      while (pIdx < PARTICLE_POOL_SIZE && v.particles[pIdx].active) pIdx++;
      if (pIdx >= PARTICLE_POOL_SIZE) break;
      const col = Math.floor((k / perRow) * 10 + Math.random() * 0.9) % 10;
      const cellVal = rowColors?.[col] ?? null;
      const minoColor = cellVal ? getPieceBaseColor(cellVal) : fallbackColor;

      const p = v.particles[pIdx];
      p.active = true;
      p.x = col * cellSize + cellSize * (0.2 + Math.random() * 0.6);
      p.y = drawY * cellSize + cellSize * (0.25 + Math.random() * 0.5);
      p.vx = (Math.random() - 0.5) * 260;
      p.vy = -55 - Math.random() * 175;
      p.gravity = 240; // Light gravity
      p.size = 3 + Math.random() * 3.8;
      p.color = Math.random() > 0.14 ? minoColor : '#FFFFFF';
      p.maxLife = 0.35 + Math.random() * 0.15; // 350ms .. 500ms
      p.life = p.maxLife;
      p.additive = true;
      pIdx++;
    }
  }
}

function triggerDamageIntoVisual(
  v: BoardVisualState,
  attack: number,
  clearedRows: number[],
  lockedCells: Array<{ x: number; y: number }>,
  cellSize = 28
) {
  if (attack <= 0) return;
  let avgRow = BUFFER_ROWS + 12;
  if (clearedRows.length > 0) {
    avgRow = clearedRows.reduce((acc, r) => acc + r, 0) / clearedRows.length;
  } else if (lockedCells.length > 0) {
    avgRow = lockedCells.reduce((acc, c) => acc + c.y, 0) / lockedCells.length;
  }
  let avgCol = 4.5;
  if (lockedCells.length > 0) {
    avgCol = lockedCells.reduce((acc, c) => acc + c.x, 0) / lockedCells.length;
  }
  // Keep centered over cleared area while biased cleanly toward center of board
  const x = (avgCol * 0.35 + 4.5 * 0.65 + 0.5) * cellSize;
  const drawRow = Math.max(2, avgRow - (BUFFER_ROWS - 2));
  const y = drawRow * cellSize + cellSize * 0.35;
  v.activeSpikeIdx = triggerSpikeDamageNumber(v.damageNumbers, v.activeSpikeIdx, attack, x, y);
}

export default function App() {
  const [showIntro, setShowIntro] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') !== '1';
  });
  const showIntroRef = useRef(showIntro);
  showIntroRef.current = showIntro;

  const [phase, setPhase] = useState<GamePhase>('title');
  const [mode, setMode] = useState<GameMode>('sprint40');
  const [activePanel, setActivePanel] = useState<ActivePanel>('none');
  const [spinsInitialTab, setSpinsInitialTab] = useState<'spins' | 'tips'>('spins');

  const [handling, setHandling] = useState<HandlingConfig>(() => loadHandlingConfig());
  const [history, setHistory] = useState<RunRecord[]>(() => loadRunHistory());
  const historyRef = useRef<RunRecord[]>(history);
  historyRef.current = history;
  const [lastRunRank, setLastRunRank] = useState<{ rank: RankTier; tr: number } | null>(null);
  const [isNewPersonalBest, setIsNewPersonalBest] = useState(false);

  // Countdown (3-2-1-GO!), Board Entrance, & Blitz LEVEL UP overlay state
  const [countdownLabel, setCountdownLabel] = useState<'3' | '2' | '1' | 'GO!' | null>(null);
  const [countdownKey, setCountdownKey] = useState(0);
  const [boardAppearKey, setBoardAppearKey] = useState(0);
  const [levelUpBanner, setLevelUpBanner] = useState<{ id: number; level: number } | null>(null);
  const levelUpTimerRef = useRef<number | null>(null);
  const goFadeTimerRef = useRef<number | null>(null);

  // Mode 99 Battle Royale state
  const [royaleDifficulty, setRoyaleDifficulty] = useState<RoyaleDifficulty>('normal');
  const royaleDifficultyRef = useRef<RoyaleDifficulty>(royaleDifficulty);
  royaleDifficultyRef.current = royaleDifficulty;
  const royaleRef = useRef<Royale99State>(createRoyale99State('normal'));
  const [royaleHud, setRoyaleHud] = useState<Royale99State>(() => ({
    ...royaleRef.current,
    bots: [...royaleRef.current.bots],
    feed: [...royaleRef.current.feed],
  }));
  const royaleHudAccumMsRef = useRef(0);

  // Spin & four.lol Dojo dedicated practice state
  const [activeSpinId, setActiveSpinId] = useState<string>(SPIN_PATTERNS[0].id);
  const [dojoCategory, setDojoCategory] = useState<'all' | DrillCategory>('all');
  const [drillStageIdx, setDrillStageIdx] = useState(0);
  const drillStageIdxRef = useRef(0);
  const [showSpinTarget, setShowSpinTarget] = useState(true);
  const [spinMasteredCount, setSpinMasteredCount] = useState(0);
  const [spinMasteredIds, setSpinMasteredIds] = useState<string[]>([]);

  // Customizable VinceHD Bot state
  const [botConfig, setBotConfig] = useState<BotConfig>(() => ({ ...BOT_PRESETS.vincehd }));
  const botConfigRef = useRef<BotConfig>(botConfig);
  botConfigRef.current = botConfig;
  const [botPaused, setBotPaused] = useState(false);
  const botPausedRef = useRef(botPaused);
  botPausedRef.current = botPaused;
  const [matchWinner, setMatchWinner] = useState<'player' | 'bot' | null>(null);
  const matchWinnerRef = useRef<'player' | 'bot' | null>(null);
  matchWinnerRef.current = matchWinner;

  // Player Engine & Visual State
  const engineRef = useRef<TetrisEngine>(new TetrisEngine('sprint40'));
  const visualRef = useRef<BoardVisualState>(createVisualState(engineRef.current, handling));

  // Bot Engine & Visual State — MUST use 'bot' mode (never 'zen', which silently wipes garbage on top-out!)
  const botEngineRef = useRef<TetrisEngine>(new TetrisEngine('bot', 777));
  const botVisualRef = useRef<BoardVisualState>(createVisualState(botEngineRef.current, handling));
  const botMoveAccumMsRef = useRef(0);
  const playerGarbageQueueRef = useRef(0);
  const botGarbageQueueRef = useRef(0);
  const [playerIncomingGarbage, setPlayerIncomingGarbage] = useState(0);
  const [botIncomingGarbage, setBotIncomingGarbage] = useState(0);

  // HUD React state snapshots
  const [hudStats, setHudStats] = useState(() => ({ ...engineRef.current.stats }));
  const [hudHold, setHudHold] = useState<PieceType | null>(null);
  const [hudCanHold, setHudCanHold] = useState(true);
  const [hudQueue, setHudQueue] = useState<PieceType[]>(() => engineRef.current.queue.slice(0, 5));
  const [hudDiagnostics, setHudDiagnostics] = useState(() => engineRef.current.getDiagnostics());
  const [liveHint, setLiveHint] = useState<MoveHint | null>(null);
  const [sideCallout, setSideCallout] = useState<SideCalloutData | null>(null);

  // Bot HUD React snapshots
  const [botHudStats, setBotHudStats] = useState(() => ({ ...botEngineRef.current.stats }));
  const [botHudHold, setBotHudHold] = useState<PieceType | null>(null);
  const [botHudCanHold, setBotHudCanHold] = useState(true);
  const [botHudQueue, setBotHudQueue] = useState<PieceType[]>(() =>
    botEngineRef.current.queue.slice(0, 5)
  );
  const [botCallout, setBotCallout] = useState<SideCalloutData | null>(null);
  const [botThoughts, setBotThoughts] = useState<BotThoughtEntry[]>([]);

  const calloutTimerRef = useRef<number | null>(null);
  const botCalloutTimerRef = useRef<number | null>(null);
  const spinResetTimerRef = useRef<number | null>(null);
  const topOutTimerRef = useRef<number | null>(null);
  const calloutSeqRef = useRef(1);
  const thoughtSeqRef = useRef(1);
  const runSavedRef = useRef(false);

  const handlingRef = useRef(handling);
  handlingRef.current = handling;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const panelRef = useRef(activePanel);
  panelRef.current = activePanel;
  const activeSpinIdRef = useRef(activeSpinId);
  activeSpinIdRef.current = activeSpinId;
  const showSpinTargetRef = useRef(showSpinTarget);
  showSpinTargetRef.current = showSpinTarget;

  // Input DAS/ARR/SDF/Gravity/Lock Delay + IRS/IHS + Countdown + Danger refs
  const inputRef = useRef({
    leftHeld: false,
    rightHeld: false,
    downHeld: false,
    cwHeld: false,
    ccwHeld: false,
    rot180Held: false,
    holdHeld: false,
    lastDir: null as 'left' | 'right' | null,
    dasElapsedMs: 0,
    arrElapsedMs: 0,
    dasCharged: false,
    dasWallBumped: false,
    gravityAccum: 0,
    lockElapsedMs: 0,
    lockResets: 0,
    grounded: false,
    wasGrounded: false,
    hudSyncAccumMs: 0,
    prevLevel: 1,
    lastTimerBeepSec: 99,
    countdownElapsedMs: 0,
    countdownLastStep: '' as '' | '3' | '2' | '1' | 'GO!' | 'DONE',
    dangerState: createInitialDangerState(),
  });

  // Sync audio & handling config
  useEffect(() => {
    saveHandlingConfig(handling);
    soundEngine.setEnabled(handling.soundEnabled);
    soundEngine.setMasterVolume(handling.masterVolume);
    visualRef.current.showGhost = handling.showGhost;
    visualRef.current.showHeatmapOverlay = handling.showHeatmapOverlay;
    if (!handling.showMoveHint) {
      visualRef.current.moveHint = null;
    } else if (liveHint) {
      visualRef.current.moveHint = liveHint;
    }
  }, [handling, liveHint]);

  // Expose automation testability attributes on <body>
  useEffect(() => {
    document.body.dataset.state = phase;
    document.body.dataset.mode = mode;
  }, [phase, mode]);

  const showLeftCallout = useCallback(
    (payload: Omit<SideCalloutData, 'id'>, durationMs = 1500) => {
      const id = ++calloutSeqRef.current;
      setSideCallout({ ...payload, id });
      if (calloutTimerRef.current) window.clearTimeout(calloutTimerRef.current);
      calloutTimerRef.current = window.setTimeout(() => {
        setSideCallout((curr) => (curr && curr.id === id ? null : curr));
      }, durationMs);
    },
    []
  );

  const showBotSideCallout = useCallback(
    (payload: Omit<SideCalloutData, 'id'>, durationMs = 1350) => {
      const id = ++calloutSeqRef.current;
      setBotCallout({ ...payload, id });
      if (botCalloutTimerRef.current) window.clearTimeout(botCalloutTimerRef.current);
      botCalloutTimerRef.current = window.setTimeout(() => {
        setBotCallout((curr) => (curr && curr.id === id ? null : curr));
      }, durationMs);
    },
    []
  );

  const computeSpinTargetCells = useCallback(
    (patternId: string, show: boolean, stageIdx = 0) => {
      if (!show) return null;
      const pat = SPIN_PATTERNS.find((p) => p.id === patternId) ?? SPIN_PATTERNS[0];
      const stages = getDrillStages(pat);
      const st = stages[Math.min(stageIdx, stages.length - 1)];
      const rowOffset = TOTAL_ROWS - pat.grid.length;
      return getPieceCells(st.piece, st.targetX, rowOffset + st.targetY, st.targetRotation);
    },
    []
  );

  const syncVisualAndHud = useCallback(
    (recomputeAi = false) => {
      const eng = engineRef.current;
      const v = visualRef.current;
      v.board = eng.board;
      v.active = eng.active;
      v.heatmap = eng.heatmap;
      v.b2bLevel = eng.stats.b2b;
      v.incomingGarbage = playerGarbageQueueRef.current;

      if (modeRef.current === 'spins') {
        v.spinTargetCells = computeSpinTargetCells(
          activeSpinIdRef.current,
          showSpinTargetRef.current,
          drillStageIdxRef.current
        );
      } else {
        v.spinTargetCells = null;
      }

      setHudStats({ ...eng.stats });
      setHudHold(eng.hold);
      setHudCanHold(eng.canHold);
      setHudQueue(eng.queue.slice(0, 5));
      setHudDiagnostics(eng.getDiagnostics());
      setPlayerIncomingGarbage(playerGarbageQueueRef.current);

      const skipAiCoach =
        modeRef.current === 'spins' ||
        modeRef.current === 'bot' ||
        modeRef.current === 'royale99';

      if (recomputeAi && !skipAiCoach) {
        const hint = findBestMove(
          eng.board,
          eng.active.type,
          eng.hold,
          eng.queue[0] ?? null,
          eng.canHold,
          eng.mode
        );
        setLiveHint(hint);
        v.moveHint = handlingRef.current.showMoveHint ? hint : null;
      } else if (skipAiCoach) {
        v.moveHint = null;
      }
    },
    [computeSpinTargetCells]
  );

  const syncBotVisualAndHud = useCallback(() => {
    const bEng = botEngineRef.current;
    const bv = botVisualRef.current;
    bv.board = bEng.board;
    bv.active = bEng.active;
    bv.heatmap = bEng.heatmap;
    bv.b2bLevel = bEng.stats.b2b;
    bv.incomingGarbage = botGarbageQueueRef.current;
    visualRef.current.incomingGarbage = playerGarbageQueueRef.current;
    setBotHudStats({ ...bEng.stats });
    setBotHudHold(bEng.hold);
    setBotHudCanHold(bEng.canHold);
    setBotHudQueue(bEng.queue.slice(0, 5));
    setPlayerIncomingGarbage(playerGarbageQueueRef.current);
    setBotIncomingGarbage(botGarbageQueueRef.current);
  }, []);

  const clearInputState = useCallback(() => {
    const inp = inputRef.current;
    inp.leftHeld = false;
    inp.rightHeld = false;
    inp.downHeld = false;
    inp.cwHeld = false;
    inp.ccwHeld = false;
    inp.rot180Held = false;
    inp.holdHeld = false;
    inp.lastDir = null;
    inp.dasElapsedMs = 0;
    inp.arrElapsedMs = 0;
    inp.dasCharged = false;
    inp.dasWallBumped = false;
    inp.gravityAccum = 0;
    inp.lockElapsedMs = 0;
    inp.lockResets = 0;
    inp.grounded = false;
    inp.wasGrounded = false;
  }, []);

  const persistCompletedRun = useCallback(
    (
      completed: boolean,
      extra?: {
        placement?: number;
        kos?: number;
        difficulty?: RoyaleDifficulty;
        won?: boolean;
      }
    ): boolean => {
      if (runSavedRef.current) return false;
      const eng = engineRef.current;
      if (eng.mode === 'spins') return false;
      const minPieces = eng.mode === 'bot' || eng.mode === 'royale99' ? 1 : 4;
      if (eng.stats.pieces < minPieces) {
        setIsNewPersonalBest(false);
        return false;
      }
      runSavedRef.current = true;

      const durationMs = Math.round(eng.stats.elapsedMs);
      const pps = Number(eng.stats.pps.toFixed(2));
      const finessePercent = Number(eng.stats.finessePercent.toFixed(1));
      const apm = Number(eng.stats.apm.toFixed(1));

      // Evaluate Personal Best BEFORE inserting the new record into history
      const prevHist = historyRef.current;
      const prevSprints = prevHist.filter((r) => r.mode === 'sprint40' && r.completed);
      const prevBestSprintMs =
        prevSprints.length > 0 ? Math.min(...prevSprints.map((r) => r.durationMs)) : null;
      const prevBlitz = prevHist.filter((r) => r.mode === 'blitz' && r.completed);
      const prevBestBlitzScore =
        prevBlitz.length > 0 ? Math.max(...prevBlitz.map((r) => r.score ?? 0)) : null;

      const pb = checkIsNewPersonalBest({
        mode: eng.mode,
        completed,
        durationMs,
        score: eng.stats.score,
        prevBestSprintMs,
        prevBestBlitzScore,
      });
      setIsNewPersonalBest(pb);

      const evaluated = evaluateRunRank({
        mode: eng.mode,
        completed,
        durationMs,
        score: eng.stats.score,
        lines: eng.stats.lines,
        pps,
        finessePercent,
        allClears: eng.stats.allClears,
        apm,
        placement: extra?.placement,
        kos: extra?.kos,
        difficulty: extra?.difficulty,
        won: extra?.won,
      });
      setLastRunRank(evaluated);

      const record: RunRecord = {
        id: `run-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        mode: eng.mode,
        completed,
        durationMs,
        score: eng.stats.score,
        lines: eng.stats.lines,
        pieces: eng.stats.pieces,
        keysPressed: eng.stats.keysPressed,
        pps,
        kpp: Number(eng.stats.kpp.toFixed(2)),
        kps: Number(eng.stats.kps.toFixed(2)),
        finessePercent,
        finesseFaults: eng.stats.finesseFaults,
        tspins: eng.stats.tspins,
        spins180: eng.stats.spins180,
        allClears: eng.stats.allClears,
        maxCombo: eng.stats.maxCombo,
        maxB2B: eng.stats.maxB2B,
        apm,
        gravityG:
          eng.mode === 'blitz'
            ? getBlitzGravityForLevel(eng.stats.level)
            : handlingRef.current.gravityG,
        rank: evaluated.rank,
        tr: evaluated.tr,
        placement: extra?.placement,
        kos: extra?.kos,
        difficulty: extra?.difficulty,
        won: extra?.won,
        heatmapSummary: eng.heatmap.totalLocks.map((r) => [...r]),
        faultsByPiece: { ...eng.heatmap.faultsByPiece },
      };
      setHistory(saveRunRecord(record));
      return pb;
    },
    []
  );

  const triggerBoardExplosion = useCallback(
    (v: BoardVisualState, eng: TetrisEngine, cellSize: number) => {
      v.explosion = createTopOutExplosion(eng.board, eng.active, cellSize, 2);
      v.shakeTrauma = 1.0;
      v.velY = 260;
      v.tiltVel = 0.42;
      soundEngine.topOutExplosion();
    },
    []
  );

  const loadSpinPatternOntoBoard = useCallback(
    (patternId: string) => {
      if (spinResetTimerRef.current) {
        window.clearTimeout(spinResetTimerRef.current);
        spinResetTimerRef.current = null;
      }
      const pat = SPIN_PATTERNS.find((p) => p.id === patternId) ?? SPIN_PATTERNS[0];
      const stages = getDrillStages(pat);
      setActiveSpinId(pat.id);
      activeSpinIdRef.current = pat.id;
      setDrillStageIdx(0);
      drillStageIdxRef.current = 0;
      engineRef.current.mode = 'spins';
      engineRef.current.loadSpinDrill(
        pat.grid,
        stages[0].piece,
        stages.slice(1).map((s) => s.piece)
      );
      clearInputState();
      syncVisualAndHud(false);
    },
    [clearInputState, syncVisualAndHud]
  );

  const startSession = useCallback(
    (targetMode?: GameMode, specificSpinId?: string) => {
      const m = targetMode ?? modeRef.current;
      if (spinResetTimerRef.current) {
        window.clearTimeout(spinResetTimerRef.current);
        spinResetTimerRef.current = null;
      }
      if (topOutTimerRef.current) {
        window.clearTimeout(topOutTimerRef.current);
        topOutTimerRef.current = null;
      }
      if (levelUpTimerRef.current) {
        window.clearTimeout(levelUpTimerRef.current);
        levelUpTimerRef.current = null;
      }
      if (goFadeTimerRef.current) {
        window.clearTimeout(goFadeTimerRef.current);
        goFadeTimerRef.current = null;
      }
      setMode(m);
      modeRef.current = m;
      runSavedRef.current = false;
      setLastRunRank(null);
      setIsNewPersonalBest(false);
      setLevelUpBanner(null);
      setMatchWinner(null);
      matchWinnerRef.current = null;
      setBotPaused(false);
      botPausedRef.current = false;

      engineRef.current.reset(m);
      visualRef.current = createVisualState(engineRef.current, handlingRef.current);

      playerGarbageQueueRef.current = 0;
      botGarbageQueueRef.current = 0;
      setPlayerIncomingGarbage(0);
      setBotIncomingGarbage(0);

      if (m === 'spins') {
        const sid = specificSpinId ?? activeSpinIdRef.current;
        loadSpinPatternOntoBoard(sid);
      } else if (m === 'bot') {
        // Use 'bot' mode (never 'zen') so garbage NEVER vanishes silently when bot approaches ceiling
        botEngineRef.current.reset('bot', Date.now() ^ 0x5f3759df);
        botVisualRef.current = createVisualState(botEngineRef.current, handlingRef.current);
        botMoveAccumMsRef.current = 0;
        setBotThoughts([]);
        setBotCallout(null);
        syncBotVisualAndHud();
      } else if (m === 'royale99') {
        royaleRef.current = createRoyale99State(royaleDifficultyRef.current);
        royaleHudAccumMsRef.current = 0;
        setRoyaleHud({
          ...royaleRef.current,
          bots: [...royaleRef.current.bots],
          feed: [...royaleRef.current.feed],
        });
      }

      clearInputState();
      inputRef.current.prevLevel = 1;
      inputRef.current.lastTimerBeepSec = 99;
      inputRef.current.dangerState = createInitialDangerState();
      inputRef.current.countdownElapsedMs = 0;
      inputRef.current.countdownLastStep = '3';

      if (goFadeTimerRef.current) {
        window.clearTimeout(goFadeTimerRef.current);
        goFadeTimerRef.current = null;
      }
      setSideCallout(null);
      setActivePanel('none');
      setBoardAppearKey((k) => k + 1);
      setCountdownKey((k) => k + 1);
      setCountdownLabel('3');
      phaseRef.current = 'countdown';
      setPhase('countdown');
      soundEngine.boardAppear();
      soundEngine.countdown(3);
      syncVisualAndHud(m !== 'spins' && m !== 'bot' && m !== 'royale99');
    },
    [clearInputState, loadSpinPatternOntoBoard, syncBotVisualAndHud, syncVisualAndHud]
  );

  const executeSingleBotMove = useCallback(() => {
    const bEng = botEngineRef.current;
    const bv = botVisualRef.current;
    const cfg = botConfigRef.current;
    if (bEng.isToppedOut || matchWinnerRef.current) return;

    const decision = computeBotMove(
      bEng.board,
      bEng.active.type,
      bEng.hold,
      bEng.queue,
      bEng.canHold,
      bEng.stats.b2b,
      bEng.stats.combo,
      cfg,
      botGarbageQueueRef.current
    );

    if (!decision) {
      bEng.isToppedOut = true;
      if (!cfg.spectateMode) {
        triggerBoardExplosion(bv, bEng, cfg.spectateMode ? 28 : 24);
        matchWinnerRef.current = 'player';
        setMatchWinner('player');
        persistCompletedRun(true, { won: true });
        window.setTimeout(() => soundEngine.victory(), 260);
      } else {
        bEng.reset('bot', Date.now());
      }
      syncBotVisualAndHud();
      return;
    }

    if (decision.useHold) {
      bEng.holdPiece();
    }

    const startY = bEng.active.y;
    const lockedPiece = decision.piece;
    bEng.active = { ...lockedPiece };
    // Propagate verified SRS+ spin action so bEng credits T/L/J/S/Z/I-Spins & preserves B2B chain!
    bEng.setLastSpinAction(decision.lastRotateDir, decision.kickIndex);
    const lockedCells = getPieceCells(
      lockedPiece.type,
      lockedPiece.x,
      lockedPiece.y,
      lockedPiece.rotation
    );

    // Apply Bot placement directly through engine lock pipeline
    const prevRotWasSpin = decision.spin !== 'none';
    const res = bEng.lockActivePiece(false, Math.max(0, lockedPiece.y - startY), startY);
    const ev = res.clearEvent;
    const effectiveAttack = Math.round(
      Math.max(ev.attack, decision.attack) * cfg.garbageMultiplier
    );

    const cellSize = cfg.spectateMode ? 28 : 24;
    const pColor = PIECE_COLORS[lockedPiece.type].base;

    // Bot board bounce, Lock Flash, Hard Drop trail & rising micro-particles
    const droppedRowsBot = Math.max(0, lockedPiece.y - startY);
    bv.velY += computeHardDropImpulse(droppedRowsBot) * 0.78;
    spawnLockFlashIntoVisual(bv, lockedCells);
    bv.hardDropTrail = {
      cells: lockedCells.map((c) => ({
        x: c.x,
        startY: Math.max(BUFFER_ROWS - 2, startY),
        endY: c.y,
      })),
      color: pColor,
      elapsed: 0,
    };
    spawnHardDropRisingParticles(bv, lockedCells, startY, pColor, cellSize);

    // Check immediate top-out after locking (e.g. spawn blocked by high garbage)
    if (bEng.isToppedOut) {
      if (!cfg.spectateMode) {
        triggerBoardExplosion(bv, bEng, cellSize);
        matchWinnerRef.current = 'player';
        setMatchWinner('player');
        persistCompletedRun(true, { won: true });
        window.setTimeout(() => soundEngine.victory(), 260);
      } else {
        bEng.reset('bot', Date.now());
      }
      syncBotVisualAndHud();
      return;
    }

    if (ev.linesCleared > 0) {
      spawnRowFlashesIntoVisual(bv, ev.clearedRows, ev.clearedRowColors, pColor, cellSize);
      if (ev.b2bBroken) {
        bv.b2bBreakFlashElapsed = 0;
      }
      const displayAttack = Math.max(ev.attack, effectiveAttack);
      if (displayAttack > 0) {
        triggerDamageIntoVisual(bv, displayAttack, ev.clearedRows, lockedCells, cellSize);
      }
      if (prevRotWasSpin || ev.linesCleared >= 4 || ev.isAllClear) {
        bv.shakeTrauma = Math.min(1, bv.shakeTrauma + 0.76);
      }
      const lineNames = ['', 'SINGLE', 'DOUBLE', 'TRIPLE', 'QUAD'];
      const label =
        decision.isAllClear
          ? 'ALL CLEAR'
          : decision.spin === 'tspin'
            ? `T-SPIN ${lineNames[ev.linesCleared] ?? ''}`.trim()
            : decision.spin === 'tspin-mini'
              ? `T-SPIN MINI ${lineNames[ev.linesCleared] ?? ''}`.trim()
              : decision.spin === 'spin180'
                ? `180° ${lockedPiece.type}-SPIN ${lineNames[ev.linesCleared] ?? ''}`.trim()
                : decision.spin === 'allspin'
                  ? `${lockedPiece.type}-SPIN ${lineNames[ev.linesCleared] ?? ''}`.trim()
                  : ev.linesCleared === 4
                    ? 'QUAD'
                    : ev.label;

      let cancelledByBot = 0;
      // Versus Garbage Cancellation & Sending from Bot -> Player
      if (!cfg.spectateMode && effectiveAttack > 0) {
        let outgoing = effectiveAttack;
        if (botGarbageQueueRef.current > 0) {
          cancelledByBot = Math.min(botGarbageQueueRef.current, outgoing);
          botGarbageQueueRef.current -= cancelledByBot;
          outgoing -= cancelledByBot;
        }
        if (outgoing > 0) {
          playerGarbageQueueRef.current = Math.min(20, playerGarbageQueueRef.current + outgoing);
          soundEngine.damageAlert();
        }
      }

      if (label) {
        showBotSideCallout({
          title: label,
          b2bText: ev.isB2B ? `B2B ×${ev.b2bCount}` : undefined,
          comboText: ev.combo >= 1 ? `COMBO ${ev.combo}` : undefined,
          subtext: cancelledByBot > 0 ? `COUNTER -${cancelledByBot}` : undefined,
          tone:
            decision.isAllClear
              ? 'gold'
              : decision.spin !== 'none'
                ? 'violet'
                : ev.linesCleared >= 4
                  ? 'sky'
                  : 'emerald',
        });
      }

      if (cfg.spectateMode) {
        soundEngine.lineClear(
          ev.linesCleared,
          prevRotWasSpin,
          ev.combo,
          ev.b2bCount,
          decision.isAllClear
        );
      }
    } else {
      if (cfg.spectateMode) {
        soundEngine.hardDrop();
      }
      // If Bot didn't clear lines and has pending garbage, push garbage up onto Bot's board cleanly!
      if (!cfg.spectateMode && botGarbageQueueRef.current > 0) {
        const rise = Math.min(8, botGarbageQueueRef.current);
        botGarbageQueueRef.current -= rise;
        const garbageRes = bEng.addGarbageLines(rise, undefined, cfg.garbageMessiness);
        bv.velY -= 120;
        if (garbageRes.toppedOut || bEng.isToppedOut) {
          triggerBoardExplosion(bv, bEng, cellSize);
          matchWinnerRef.current = 'player';
          setMatchWinner('player');
          persistCompletedRun(true, { won: true });
          window.setTimeout(() => soundEngine.victory(), 260);
        }
      }
    }

    // Log Bot's decision rationale so player can study every move!
    setBotThoughts((prev) => [
      {
        id: ++thoughtSeqRef.current,
        piece: lockedPiece.type,
        reason: decision.reason,
        attack: effectiveAttack,
      },
      ...prev.slice(0, 7),
    ]);

    syncBotVisualAndHud();
  }, [persistCompletedRun, showBotSideCallout, syncBotVisualAndHud, triggerBoardExplosion]);

  const evaluateAndApplyDanger = useCallback(
    (linesCleared: number) => {
      const eng = engineRef.current;
      const v = visualRef.current;
      if (eng.mode === 'spins') {
        v.inDanger = false;
        v.hyperDanger = false;
        return;
      }
      const maxH = eng.getDiagnostics().maxHeight;
      const res = evaluateDangerZone(
        inputRef.current.dangerState,
        maxH,
        linesCleared,
        performance.now()
      );
      inputRef.current.dangerState = res.next;
      v.inDanger = res.next.inDanger;
      v.hyperDanger = res.next.hyperDanger;

      if (res.playClutch) {
        soundEngine.clutch();
        showLeftCallout(
          {
            title: 'CLUTCH!',
            subtext: 'DANGER CLEARED',
            tone: 'emerald',
          },
          1300
        );
      } else if (res.playHyperAlert) {
        soundEngine.warning(true);
      } else if (res.playWarning) {
        soundEngine.warning(false);
      }
    },
    [showLeftCallout]
  );

  const applySpawnIrsIhs = useCallback(() => {
    const inp = inputRef.current;
    const eng = engineRef.current;
    if (!inp.holdHeld && !inp.cwHeld && !inp.ccwHeld && !inp.rot180Held) return;
    const { ihsTriggered, irsTriggered } = eng.applyIrsIhs(
      inp.holdHeld,
      inp.cwHeld,
      inp.ccwHeld,
      inp.rot180Held
    );
    if (ihsTriggered) {
      soundEngine.ihs();
    }
    if (irsTriggered) {
      soundEngine.irs();
    }
    if (ihsTriggered || irsTriggered) {
      visualRef.current.active = eng.active;
    }
  }, []);

  const handlePostLockFeedback = useCallback(
    (
      result: {
        clearEvent: ClearEvent;
        finesse: FinesseReport;
        lockedCells: Array<{ x: number; y: number }>;
        startY: number;
        droppedRows: number;
        restartedForFault: boolean;
      },
      wasHardDrop: boolean
    ) => {
      const eng = engineRef.current;
      const v = visualRef.current;
      const ev = result.clearEvent;

      inputRef.current.lockElapsedMs = 0;
      inputRef.current.lockResets = 0;
      inputRef.current.gravityAccum = 0;
      inputRef.current.wasGrounded = false;
      inputRef.current.dasWallBumped = false;

      if (result.restartedForFault) {
        soundEngine.finesseFault();
        v.shakeTrauma = Math.min(1, v.shakeTrauma + 0.45);
        showLeftCallout(
          {
            title: 'FINESSE FAULT',
            subtext: 'Strict reset — try 2-step path',
            tone: 'rose',
          },
          950
        );
        syncVisualAndHud(true);
        return;
      }

      const pieceColor = getPieceBaseColor(ev.spinPiece);
      const cellPx = modeRef.current === 'bot' ? 24 : modeRef.current === 'royale99' ? 26 : 28;

      // Always trigger crisp additive white Lock Flash on the 4 locked cells (alpha 0.6 -> 0 in 100ms)
      spawnLockFlashIntoVisual(v, result.lockedCells);

      if (wasHardDrop) {
        soundEngine.hardDrop();
        v.velY += computeHardDropImpulse(result.droppedRows);
        v.hardDropTrail = {
          cells: result.lockedCells.map((c) => ({
            x: c.x,
            startY: Math.max(BUFFER_ROWS - 2, result.startY),
            endY: c.y,
          })),
          color: pieceColor,
          elapsed: 0,
        };
        spawnHardDropRisingParticles(v, result.lockedCells, result.startY, pieceColor, cellPx);
      } else {
        // Lock-delay auto-lock plays hit.ogg (distinct from floor.ogg and harddrop.ogg)
        soundEngine.pieceLock();
        v.velY += 130;
      }

      // Optional Finesse Fault audio warning when enabled in settings
      if (
        modeRef.current !== 'spins' &&
        handlingRef.current.finesseFaultSfx &&
        !result.finesse.isOptimal
      ) {
        soundEngine.finesseFault();
      }

      // four.lol & Spin Dojo dedicated drill evaluator (supports multi-piece openers & combos!)
      if (modeRef.current === 'spins') {
        const pat = SPIN_PATTERNS.find((p) => p.id === activeSpinIdRef.current) ?? SPIN_PATTERNS[0];
        const stages = getDrillStages(pat);
        const curIdx = Math.min(drillStageIdxRef.current, stages.length - 1);
        const stage = stages[curIdx];

        const hitSpin = !stage.requireSpin || ev.spin !== 'none';
        const hitLines = ev.linesCleared >= stage.minLinesToClear;
        const hitAllClear = !stage.requireAllClear || ev.isAllClear;

        let hitExact = true;
        if (stage.requireExactPlacement) {
          const rowOffset = TOTAL_ROWS - pat.grid.length;
          const expectedCells = getPieceCells(
            stage.piece,
            stage.targetX,
            rowOffset + stage.targetY,
            stage.targetRotation
          );
          hitExact = expectedCells.every((ec) =>
            result.lockedCells.some((lc) => lc.x === ec.x && lc.y === ec.y)
          );
        }

        const success = hitSpin && hitLines && hitAllClear && hitExact;

        if (ev.linesCleared > 0) {
          spawnRowFlashesIntoVisual(v, ev.clearedRows, ev.clearedRowColors, pieceColor, cellPx);
          if (ev.attack > 0) {
            triggerDamageIntoVisual(v, ev.attack, ev.clearedRows, result.lockedCells, cellPx);
          }
        }

        if (success) {
          const hasNextStage = curIdx + 1 < stages.length;
          if (hasNextStage) {
            const nextIdx = curIdx + 1;
            setDrillStageIdx(nextIdx);
            drillStageIdxRef.current = nextIdx;
            if (ev.linesCleared > 0) {
              soundEngine.lineClear(ev.linesCleared, ev.spin !== 'none', 1, 1, ev.isAllClear);
              v.shakeTrauma = Math.min(1, v.shakeTrauma + 0.45);
            } else {
              soundEngine.rotate(false, true);
            }
            showLeftCallout(
              {
                title: ev.label || `ETAPA ${curIdx + 1}/${stages.length} ✓`,
                b2bText: `PEÇA ${nextIdx + 1}/${stages.length}: ${stages[nextIdx].piece}`,
                subtext: stages[nextIdx].keyHint,
                tone: 'emerald',
              },
              1200
            );
            syncVisualAndHud(false);
            return;
          }

          soundEngine.lineClear(
            Math.max(1, ev.linesCleared),
            ev.spin !== 'none',
            stages.length,
            2,
            ev.isAllClear
          );
          v.shakeTrauma = Math.min(1, v.shakeTrauma + 0.65);
          setSpinMasteredCount((c) => c + 1);
          setSpinMasteredIds((ids) => (ids.includes(pat.id) ? ids : [...ids, pat.id]));
          showLeftCallout(
            {
              title: ev.label || `${pat.shortTitle.toUpperCase()}!`,
              b2bText: pat.multiSteps ? 'SETUP MASTERED ✓' : 'SPIN MASTERED ✓',
              subtext: 'Recarregando drill...',
              tone: 'gold',
            },
            1150
          );
          spinResetTimerRef.current = window.setTimeout(() => {
            if (modeRef.current === 'spins') {
              loadSpinPatternOntoBoard(pat.id);
            }
          }, 950);
        } else {
          soundEngine.no();
          showLeftCallout(
            {
              title: 'TENTE NOVAMENTE',
              subtext: stage.keyHint || `Siga os passos do ${pat.shortTitle}`,
              tone: 'rose',
            },
            850
          );
          spinResetTimerRef.current = window.setTimeout(() => {
            if (modeRef.current === 'spins') {
              loadSpinPatternOntoBoard(pat.id);
            }
          }, 550);
        }
        syncVisualAndHud(false);
        return;
      }

      // Standard / Blitz / Zen / VS Bot / All Clear / Finesse feedback
      if (ev.linesCleared > 0) {
        const isSpin = ev.spin !== 'none';
        soundEngine.lineClear(
          ev.linesCleared,
          isSpin,
          ev.combo,
          ev.b2bCount,
          ev.isAllClear
        );
        if (ev.b2bBroken) {
          soundEngine.b2bBreak();
          v.b2bBreakFlashElapsed = 0;
        }
        if (eng.mode === 'blitz' && eng.stats.level > inputRef.current.prevLevel) {
          inputRef.current.prevLevel = eng.stats.level;
          soundEngine.levelUp();
          const bannerId = ++calloutSeqRef.current;
          setLevelUpBanner({ id: bannerId, level: eng.stats.level });
          if (levelUpTimerRef.current) window.clearTimeout(levelUpTimerRef.current);
          levelUpTimerRef.current = window.setTimeout(() => {
            setLevelUpBanner((curr) => (curr && curr.id === bannerId ? null : curr));
          }, 1300);
        }

        spawnRowFlashesIntoVisual(v, ev.clearedRows, ev.clearedRowColors, pieceColor, cellPx);
        if (ev.attack > 0) {
          triggerDamageIntoVisual(v, ev.attack, ev.clearedRows, result.lockedCells, cellPx);
        }

        if (ev.isAllClear) {
          v.shakeTrauma = 0.98; // ~8px heavy impact shake
          v.velY += 240;
          v.tiltVel += 0.14;
        } else if (isSpin || ev.linesCleared >= 4) {
          v.shakeTrauma = Math.min(1, Math.max(v.shakeTrauma, ev.linesCleared >= 3 ? 0.88 : 0.74)); // 4.6..6.6px shake
          v.velY += 165;
          if (isSpin) {
            v.tiltVel += (Math.random() > 0.5 ? 1 : -1) * 0.11;
          }
        } else if (ev.linesCleared >= 2) {
          v.shakeTrauma = Math.min(1, v.shakeTrauma + 0.35);
        }

        // Versus Garbage Cancellation & Sending (Player -> Bot OR Player -> Royale 99)
        let cancelledGarbage = 0;
        let sentGarbage = 0;
        let royaleKosEarned = 0;

        if (modeRef.current === 'bot' && !botConfigRef.current.spectateMode && !matchWinnerRef.current) {
          let outgoing = Math.round(ev.attack * botConfigRef.current.garbageMultiplier);
          if (playerGarbageQueueRef.current > 0 && outgoing > 0) {
            cancelledGarbage = Math.min(playerGarbageQueueRef.current, outgoing);
            playerGarbageQueueRef.current -= cancelledGarbage;
            outgoing -= cancelledGarbage;
          }
          if (cancelledGarbage > 0 && outgoing > 0) {
            soundEngine.counterAttack();
          } else if (cancelledGarbage > 0) {
            soundEngine.garbageOffset();
          }
          if (outgoing > 0) {
            botGarbageQueueRef.current = Math.min(20, botGarbageQueueRef.current + outgoing);
            sentGarbage = outgoing;
            soundEngine.garbageSmash(outgoing);
          }
          syncBotVisualAndHud();
        } else if (
          modeRef.current === 'royale99' &&
          royaleRef.current.playerPlacement === null &&
          ev.attack > 0
        ) {
          let outgoing = ev.attack;
          if (playerGarbageQueueRef.current > 0) {
            cancelledGarbage = Math.min(playerGarbageQueueRef.current, outgoing);
            playerGarbageQueueRef.current -= cancelledGarbage;
            outgoing -= cancelledGarbage;
          }
          if (cancelledGarbage > 0 && outgoing > 0) {
            soundEngine.counterAttack();
          } else if (cancelledGarbage > 0) {
            soundEngine.garbageOffset();
          }
          if (outgoing > 0) {
            const rAtk = applyPlayerAttackToRoyale(royaleRef.current, outgoing);
            sentGarbage = rAtk.totalDamage;
            royaleKosEarned = rAtk.kosEarned;
            if (rAtk.kosEarned > 0) {
              soundEngine.ko();
            } else if (rAtk.totalDamage >= 4) {
              soundEngine.garbageSmash(rAtk.totalDamage);
            }
            if (rAtk.playerWon) {
              soundEngine.victory();
              persistCompletedRun(true, {
                placement: 1,
                kos: royaleRef.current.playerKos,
                difficulty: royaleRef.current.difficulty,
                won: true,
              });
            }
          }
          v.incomingGarbage = playerGarbageQueueRef.current;
          setPlayerIncomingGarbage(playerGarbageQueueRef.current);
          setRoyaleHud({
            ...royaleRef.current,
            bots: [...royaleRef.current.bots],
            feed: [...royaleRef.current.feed],
          });
        }

        const subtext =
          royaleKosEarned > 0
            ? `K.O. ×${royaleKosEarned} (+${sentGarbage} ATK)`
            : (modeRef.current === 'bot' || modeRef.current === 'royale99') &&
                (sentGarbage > 0 || cancelledGarbage > 0)
              ? cancelledGarbage > 0 && sentGarbage > 0
                ? `BLOCKED -${cancelledGarbage} · +${sentGarbage} ATK`
                : cancelledGarbage > 0
                  ? `BLOCKED -${cancelledGarbage} GARBAGE`
                  : `+${sentGarbage} ATK SENT`
              : ev.scoreDelta > 0
                ? `+${ev.scoreDelta.toLocaleString()}`
                : undefined;

        showLeftCallout({
          title: royaleKosEarned > 0 ? `K.O. ×${royaleKosEarned}!` : ev.label || `${ev.linesCleared} LINES`,
          b2bText: ev.isB2B
            ? `BACK-TO-BACK ×${ev.b2bCount}`
            : ev.b2bBroken
              ? 'B2B BROKEN'
              : undefined,
          comboText: ev.combo >= 1 ? `COMBO ${ev.combo}` : undefined,
          subtext,
          tone:
            royaleKosEarned > 0 || ev.isAllClear
              ? 'gold'
              : isSpin
                ? 'violet'
                : ev.linesCleared === 4
                  ? 'sky'
                  : 'emerald',
        });
      } else {
        if (ev.comboBroken) {
          soundEngine.comboBreak();
        }
        if (ev.spin !== 'none') {
          showLeftCallout({
            title: ev.label,
            subtext: `+${ev.scoreDelta}`,
            tone: 'violet',
          });
        }
        // In VS Bot or Mode 99, non-clearing piece lock triggers incoming garbage rise!
        const shouldRiseBot =
          modeRef.current === 'bot' &&
          !botConfigRef.current.spectateMode &&
          !matchWinnerRef.current &&
          playerGarbageQueueRef.current > 0;
        const shouldRiseRoyale =
          modeRef.current === 'royale99' &&
          royaleRef.current.playerPlacement === null &&
          playerGarbageQueueRef.current > 0;

        if (shouldRiseBot || shouldRiseRoyale) {
          const rise = Math.min(8, playerGarbageQueueRef.current);
          playerGarbageQueueRef.current -= rise;
          const messiness =
            modeRef.current === 'bot' ? botConfigRef.current.garbageMessiness : 0.35;
          eng.addGarbageLines(rise, undefined, messiness);
          soundEngine.garbageRise(rise);
          v.velY -= 140;
          v.shakeTrauma = Math.min(1, v.shakeTrauma + 0.45);
          v.incomingGarbage = playerGarbageQueueRef.current;
          setPlayerIncomingGarbage(playerGarbageQueueRef.current);
          if (modeRef.current === 'bot') {
            syncBotVisualAndHud();
          }
        }
      }

      if (ev.zenAutoCleared) {
        v.zenFlashAlpha = 1.0;
        showLeftCallout(
          {
            title: 'BOARD CLEARED',
            subtext: 'ZEN Infinite Mode',
            tone: 'sky',
          },
          1200
        );
      }

      if (eng.isGoalComplete) {
        const isPB = persistCompletedRun(true);
        soundEngine.playResultsSequence(true, isPB);
        setPhase('completed');
        syncVisualAndHud(false);
        return;
      }

      if (eng.isToppedOut) {
        if (modeRef.current === 'bot') {
          triggerBoardExplosion(v, eng, 24);
          matchWinnerRef.current = 'bot';
          setMatchWinner('bot');
          persistCompletedRun(false, { won: false });
          syncVisualAndHud(false);
          return;
        }
        if (modeRef.current === 'royale99') {
          triggerBoardExplosion(v, eng, 26);
          clearInputState();
          if (royaleRef.current.playerPlacement === null) {
            royaleRef.current.playerPlacement = Math.max(2, royaleRef.current.aliveCount);
          }
          persistCompletedRun(false, {
            placement: royaleRef.current.playerPlacement,
            kos: royaleRef.current.playerKos,
            difficulty: royaleRef.current.difficulty,
            won: false,
          });
          setRoyaleHud({
            ...royaleRef.current,
            bots: [...royaleRef.current.bots],
            feed: [...royaleRef.current.feed],
          });
          syncVisualAndHud(false);
          return;
        }
        // Trigger authentic TETR.IO top-out board-shatter explosion before Game Over dialog!
        triggerBoardExplosion(v, eng, 27);
        clearInputState();
        persistCompletedRun(false);
        setPhase('dying');
        showLeftCallout(
          {
            title: 'TOP OUT!',
            subtext: 'BOARD SHATTERED',
            tone: 'rose',
          },
          1100
        );
        if (topOutTimerRef.current) window.clearTimeout(topOutTimerRef.current);
        topOutTimerRef.current = window.setTimeout(() => {
          topOutTimerRef.current = null;
          setPhase((curr) => {
            if (curr === 'dying') {
              soundEngine.playResultsSequence(false, false);
              return 'gameover';
            }
            return curr;
          });
        }, 1150);
        syncVisualAndHud(false);
        return;
      }

      // Evaluate Danger Zone (>=15 warning, >=17 hyperalert, <13 clutch)
      evaluateAndApplyDanger(ev.linesCleared);

      // Apply IRS / IHS immediately onto the newly spawned piece if Hold or Rotate is held!
      applySpawnIrsIhs();

      syncVisualAndHud(true);
    },
    [
      applySpawnIrsIhs,
      clearInputState,
      evaluateAndApplyDanger,
      loadSpinPatternOntoBoard,
      persistCompletedRun,
      showLeftCallout,
      syncBotVisualAndHud,
      syncVisualAndHud,
      triggerBoardExplosion,
    ]
  );

  // Remappable Keyboard Controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }

      const currentPhase = phaseRef.current;
      const kb = handlingRef.current.keybindings;

      if (e.code === 'Escape') {
        e.preventDefault();
        if (panelRef.current !== 'none') {
          setActivePanel('none');
          return;
        }
        if (currentPhase === 'playing') {
          clearInputState();
          setPhase('paused');
          soundEngine.pauseStart();
        } else if (currentPhase === 'paused') {
          setPhase('playing');
          soundEngine.pauseContinue();
        }
        return;
      }

      if (panelRef.current !== 'none') return;

      if (e.code === 'KeyP' && (currentPhase === 'playing' || currentPhase === 'paused')) {
        e.preventDefault();
        if (currentPhase === 'playing') {
          clearInputState();
          setPhase('paused');
          soundEngine.pauseStart();
        } else {
          setPhase('playing');
          soundEngine.pauseContinue();
        }
        return;
      }

      // Instant Restart with R
      if (e.code === kb.restart && currentPhase !== 'title') {
        e.preventDefault();
        if (modeRef.current === 'spins') {
          loadSpinPatternOntoBoard(activeSpinIdRef.current);
        } else {
          startSession();
        }
        return;
      }

      if (showIntroRef.current) return;

      const isLeft = e.code === kb.moveLeft;
      const isRight = e.code === kb.moveRight;
      const isSoftDrop = e.code === kb.softDrop;
      const isHardDrop = e.code === kb.hardDrop;
      const isCW = e.code === kb.rotateCW || (kb.rotateCW === 'ArrowUp' && e.code === 'KeyX');
      const isCCW =
        e.code === kb.rotateCCW ||
        (kb.rotateCCW === 'KeyZ' && (e.code === 'ControlLeft' || e.code === 'ControlRight'));
      const is180 = e.code === kb.rotate180 || (kb.rotate180 === 'KeyA' && e.code === 'KeyS');
      const isHold =
        e.code === kb.hold ||
        (kb.hold === 'KeyC' && (e.code === 'ShiftLeft' || e.code === 'ShiftRight'));

      const inp = inputRef.current;

      // Track held IRS/IHS/DAS buttons even during STATE_COUNTDOWN!
      if (currentPhase === 'countdown') {
        if (isLeft || isRight || isSoftDrop || isHardDrop || isCW || isCCW || is180 || isHold) {
          e.preventDefault();
        }
        if (isLeft) {
          inp.leftHeld = true;
          inp.lastDir = 'left';
        } else if (isRight) {
          inp.rightHeld = true;
          inp.lastDir = 'right';
        } else if (isSoftDrop) {
          inp.downHeld = true;
        } else if (isCW) {
          inp.cwHeld = true;
        } else if (isCCW) {
          inp.ccwHeld = true;
        } else if (is180) {
          inp.rot180Held = true;
        } else if (isHold) {
          inp.holdHeld = true;
        }
        return;
      }

      if (currentPhase !== 'playing') return;
      if (modeRef.current === 'bot' && (botConfigRef.current.spectateMode || matchWinnerRef.current)) {
        return;
      }
      if (modeRef.current === 'royale99' && royaleRef.current.playerPlacement !== null) {
        return;
      }

      // Mode 99 quick target mode hotkeys [1]-[4]
      if (modeRef.current === 'royale99') {
        const targetMap: Record<string, RoyaleTargetMode> = {
          Digit1: 'random',
          Digit2: 'kos',
          Digit3: 'badges',
          Digit4: 'attackers',
        };
        const nextTarget = targetMap[e.code];
        if (nextTarget) {
          e.preventDefault();
          setRoyaleTargetMode(royaleRef.current, nextTarget);
          soundEngine.targetSwitch();
          setRoyaleHud({
            ...royaleRef.current,
            bots: [...royaleRef.current.bots],
            feed: [...royaleRef.current.feed],
          });
          return;
        }
      }

      const eng = engineRef.current;
      const v = visualRef.current;

      if (isLeft || isRight || isSoftDrop || isHardDrop || isCW || isCCW || is180 || isHold) {
        e.preventDefault();
      }

      if (e.repeat) return;

      const tryResetLockOnMove = () => {
        const grounded = !isValidPosition(
          eng.board,
          eng.active.type,
          eng.active.x,
          eng.active.y + 1,
          eng.active.rotation
        );
        if (grounded && inp.lockResets < 15) {
          inp.lockElapsedMs = 0;
          inp.lockResets++;
        }
      };

      if (isLeft) {
        inp.leftHeld = true;
        inp.lastDir = 'left';
        inp.dasElapsedMs = 0;
        inp.arrElapsedMs = 0;
        inp.dasCharged = false;
        const moved = eng.moveHorizontal(-1, true);
        const wallEdge = evaluateWallHitEdge(moved, inp.dasWallBumped);
        inp.dasWallBumped = wallEdge.nextFlag;
        if (moved) {
          soundEngine.move();
          tryResetLockOnMove();
          v.active = eng.active;
        } else if (wallEdge.shouldPlay) {
          v.velX += computeWallBumpImpulse(-1);
          v.tiltVel -= 0.055;
          soundEngine.wallHit();
        }
      } else if (isRight) {
        inp.rightHeld = true;
        inp.lastDir = 'right';
        inp.dasElapsedMs = 0;
        inp.arrElapsedMs = 0;
        inp.dasCharged = false;
        const moved = eng.moveHorizontal(1, true);
        const wallEdge = evaluateWallHitEdge(moved, inp.dasWallBumped);
        inp.dasWallBumped = wallEdge.nextFlag;
        if (moved) {
          soundEngine.move();
          tryResetLockOnMove();
          v.active = eng.active;
        } else if (wallEdge.shouldPlay) {
          v.velX += computeWallBumpImpulse(1);
          v.tiltVel += 0.055;
          soundEngine.wallHit();
        }
      } else if (isSoftDrop) {
        inp.downHeld = true;
        if (handlingRef.current.sdf >= 41) {
          const moved = eng.softDrop(40, true);
          if (moved > 0) {
            const floorEdge = evaluateFloorHitEdge(true, inp.wasGrounded);
            inp.wasGrounded = floorEdge.nextFlag;
            if (floorEdge.shouldPlay) {
              soundEngine.floorHit();
            }
            v.velY += 95;
            v.active = eng.active;
          }
        } else {
          const moved = eng.softDrop(1, true);
          if (moved > 0) {
            soundEngine.softDrop();
            v.active = eng.active;
          }
        }
      } else if (isHardDrop) {
        const res = eng.hardDrop(handlingRef.current.finesseResetOnFault);
        handlePostLockFeedback(res, true);
      } else if (isCW) {
        inp.cwHeld = true;
        const res = eng.rotate('cw');
        if (res.success) {
          soundEngine.rotate(false, res.isSpinSlot);
          v.tiltVel += res.isSpinSlot ? 0.085 : 0.024;
          if (res.isSpinSlot) v.shakeTrauma = Math.min(1, v.shakeTrauma + 0.35);
          tryResetLockOnMove();
          v.active = eng.active;
        }
      } else if (isCCW) {
        inp.ccwHeld = true;
        const res = eng.rotate('ccw');
        if (res.success) {
          soundEngine.rotate(false, res.isSpinSlot);
          v.tiltVel -= res.isSpinSlot ? 0.085 : 0.024;
          if (res.isSpinSlot) v.shakeTrauma = Math.min(1, v.shakeTrauma + 0.35);
          tryResetLockOnMove();
          v.active = eng.active;
        }
      } else if (is180) {
        inp.rot180Held = true;
        const res = eng.rotate('180');
        if (res.success) {
          soundEngine.rotate(true, res.isSpinSlot);
          v.tiltVel += res.isSpinSlot ? 0.1 : 0.032;
          if (res.isSpinSlot) v.shakeTrauma = Math.min(1, v.shakeTrauma + 0.42);
          tryResetLockOnMove();
          v.active = eng.active;
        }
      } else if (isHold) {
        inp.holdHeld = true;
        if (modeRef.current !== 'spins' && eng.holdPiece()) {
          soundEngine.hold();
          inp.lockElapsedMs = 0;
          inp.lockResets = 0;
          inp.wasGrounded = false;
          inp.dasWallBumped = false;
          syncVisualAndHud(true);
        }
      } else if (e.code === 'KeyH') {
        setHandling((h) => ({ ...h, showMoveHint: !h.showMoveHint }));
      } else if (e.code === 'KeyM') {
        setHandling((h) => ({ ...h, showHeatmapOverlay: !h.showHeatmapOverlay }));
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const inp = inputRef.current;
      const kb = handlingRef.current.keybindings;
      const isCW = e.code === kb.rotateCW || (kb.rotateCW === 'ArrowUp' && e.code === 'KeyX');
      const isCCW =
        e.code === kb.rotateCCW ||
        (kb.rotateCCW === 'KeyZ' && (e.code === 'ControlLeft' || e.code === 'ControlRight'));
      const is180 = e.code === kb.rotate180 || (kb.rotate180 === 'KeyA' && e.code === 'KeyS');
      const isHold =
        e.code === kb.hold ||
        (kb.hold === 'KeyC' && (e.code === 'ShiftLeft' || e.code === 'ShiftRight'));

      if (e.code === kb.moveLeft) {
        inp.leftHeld = false;
        inp.dasWallBumped = false;
        if (inp.rightHeld) {
          inp.lastDir = 'right';
          inp.dasElapsedMs = 0;
          inp.dasCharged = false;
        } else {
          inp.lastDir = null;
        }
      } else if (e.code === kb.moveRight) {
        inp.rightHeld = false;
        inp.dasWallBumped = false;
        if (inp.leftHeld) {
          inp.lastDir = 'left';
          inp.dasElapsedMs = 0;
          inp.dasCharged = false;
        } else {
          inp.lastDir = null;
        }
      } else if (e.code === kb.softDrop) {
        inp.downHeld = false;
      } else if (isCW) {
        inp.cwHeld = false;
      } else if (isCCW) {
        inp.ccwHeld = false;
      } else if (is180) {
        inp.rot180Held = false;
      } else if (isHold) {
        inp.holdHeld = false;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputState);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputState);
    };
  }, [clearInputState, handlePostLockFeedback, loadSpinPatternOntoBoard, startSession, syncVisualAndHud]);

  // Precision 60+ FPS rAF Loop (Player DAS/ARR/SDF/Gravity/Lock Delay + VinceHD Bot Pacing!)
  useEffect(() => {
    let animId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dtMs = Math.min(50, Math.max(0, now - lastTs));
      lastTs = now;

      // STATE_COUNTDOWN (~2.1s): 3 -> 2 -> 1 -> GO! + IRS/IHS right on transition to playing
      if (phaseRef.current === 'countdown' && panelRef.current === 'none') {
        const inp = inputRef.current;
        inp.countdownElapsedMs += dtMs;
        const st = evaluateCountdown(inp.countdownElapsedMs);
        if (st.step !== inp.countdownLastStep) {
          inp.countdownLastStep = st.step;
          if (st.step === '2') {
            soundEngine.countdown(2);
            setCountdownLabel('2');
          } else if (st.step === '1') {
            soundEngine.countdown(1);
            setCountdownLabel('1');
          } else if (st.step === 'GO!') {
            soundEngine.go();
            setCountdownLabel('GO!');
          } else if (st.step === 'DONE') {
            setPhase('playing');
            phaseRef.current = 'playing';
            applySpawnIrsIhs();
            syncVisualAndHud(
              modeRef.current !== 'spins' &&
                modeRef.current !== 'bot' &&
                modeRef.current !== 'royale99'
            );
            if (goFadeTimerRef.current) window.clearTimeout(goFadeTimerRef.current);
            goFadeTimerRef.current = window.setTimeout(() => {
              setCountdownLabel(null);
            }, 220);
          }
        }
      }

      if (phaseRef.current === 'playing' && panelRef.current === 'none') {
        const eng = engineRef.current;
        const h = handlingRef.current;
        const inp = inputRef.current;
        const v = visualRef.current;

        // 1. Update VinceHD Bot pacing in VS Bot mode
        if (modeRef.current === 'bot' && !matchWinnerRef.current && !botPausedRef.current) {
          botEngineRef.current.recordTime(dtMs);
          botMoveAccumMsRef.current += dtMs;
          const intervalMs = 1000 / Math.max(0.5, botConfigRef.current.pps);
          if (botMoveAccumMsRef.current >= intervalMs) {
            botMoveAccumMsRef.current -= intervalMs;
            executeSingleBotMove();
          }
        }

        // 1b. Update Mode 99 Battle Royale 98-CPU simulation
        if (modeRef.current === 'royale99' && royaleRef.current.playerPlacement === null) {
          const rStep = stepRoyale99(royaleRef.current, dtMs);
          if (rStep.incomingGarbageToPlayer > 0) {
            playerGarbageQueueRef.current = Math.min(
              20,
              playerGarbageQueueRef.current + rStep.incomingGarbageToPlayer
            );
            v.incomingGarbage = playerGarbageQueueRef.current;
            setPlayerIncomingGarbage(playerGarbageQueueRef.current);
            soundEngine.damageAlert();
          }
          if (rStep.playerWon) {
            soundEngine.victory();
            persistCompletedRun(true, {
              placement: 1,
              kos: royaleRef.current.playerKos,
              difficulty: royaleRef.current.difficulty,
              won: true,
            });
            setRoyaleHud({
              ...royaleRef.current,
              bots: [...royaleRef.current.bots],
              feed: [...royaleRef.current.feed],
            });
          } else {
            royaleHudAccumMsRef.current += dtMs;
            if (royaleHudAccumMsRef.current >= 90) {
              royaleHudAccumMsRef.current = 0;
              setRoyaleHud({
                ...royaleRef.current,
                bots: [...royaleRef.current.bots],
                feed: [...royaleRef.current.feed],
              });
            }
          }
        }

        // 2. Player physics (skip if in Watch & Learn Bot Spectate Mode or Match ended)
        const playerActive =
          !(modeRef.current === 'bot' && (botConfigRef.current.spectateMode || matchWinnerRef.current)) &&
          !(modeRef.current === 'royale99' && royaleRef.current.playerPlacement !== null);

        if (playerActive && !eng.isGoalComplete && !eng.isToppedOut) {
          const blitzFinished = eng.recordTime(dtMs);

          // Blitz final 10s (timer1.ogg) and final 3s (timer2.ogg) once per second
          if (eng.mode === 'blitz' && !blitzFinished) {
            const tickRes = evaluateBlitzTimerTick(eng.stats.timeRemainingMs, inp.lastTimerBeepSec);
            inp.lastTimerBeepSec = tickRes.nextLastTickSec;
            if (tickRes.sfx) {
              soundEngine.timerTick(tickRes.sfx === 'timer2');
            }
          }

          if (blitzFinished) {
            const isPB = persistCompletedRun(true);
            soundEngine.playResultsSequence(true, isPB);
            clearInputState();
            setPhase('completed');
            syncVisualAndHud(false);
            animId = requestAnimationFrame(tick);
            return;
          }

          // DAS / ARR horizontal movement
          const dir =
            inp.lastDir === 'left' && inp.leftHeld
              ? -1
              : inp.lastDir === 'right' && inp.rightHeld
                ? 1
                : inp.leftHeld
                  ? -1
                  : inp.rightHeld
                    ? 1
                    : 0;

          if (dir !== 0) {
            inp.dasElapsedMs += dtMs;
            if (inp.dasElapsedMs >= h.das) {
              if (!inp.dasCharged) {
                inp.dasCharged = true;
                inp.arrElapsedMs = 0;
              }
              if (h.arr === 0) {
                const moved = eng.dasToWall(dir as -1 | 1);
                if (moved > 0) {
                  v.active = eng.active;
                  v.velX += computeWallBumpImpulse(dir as -1 | 1);
                  v.tiltVel += dir * 0.075;
                  soundEngine.wallHit();
                  inp.dasWallBumped = true;
                } else if (!inp.dasWallBumped) {
                  v.velX += computeWallBumpImpulse(dir as -1 | 1);
                  v.tiltVel += dir * 0.055;
                  soundEngine.wallHit();
                  inp.dasWallBumped = true;
                }
              } else {
                inp.arrElapsedMs += dtMs;
                while (inp.arrElapsedMs >= h.arr) {
                  inp.arrElapsedMs -= h.arr;
                  if (eng.moveHorizontal(dir as -1 | 1, false)) {
                    soundEngine.move();
                    v.active = eng.active;
                  } else {
                    if (!inp.dasWallBumped) {
                      v.velX += computeWallBumpImpulse(dir as -1 | 1);
                      v.tiltVel += dir * 0.055;
                      soundEngine.wallHit();
                      inp.dasWallBumped = true;
                    }
                    break;
                  }
                }
              }
            }
          }

          // Gravity & SDF (Spin Dojo uses ultra-gentle 0G; Mode 99 ramps in Top 50 / Top 10)
          const baseG =
            eng.mode === 'spins'
              ? 0
              : eng.mode === 'blitz'
                ? getBlitzGravityForLevel(eng.stats.level)
                : eng.mode === 'royale99'
                  ? royaleRef.current.aliveCount <= 10
                    ? Math.max(h.gravityG, 0.35)
                    : royaleRef.current.aliveCount <= 50
                      ? Math.max(h.gravityG, 0.12)
                      : h.gravityG
                  : h.gravityG;

          if (inp.downHeld && h.sdf >= 41) {
            const moved = eng.softDrop(40, false);
            if (moved > 0) {
              eng.stats.score += moved;
              v.active = eng.active;
            }
          } else {
            const effectiveG = inp.downHeld ? Math.max(baseG, 0.025) * h.sdf : baseG;
            if (effectiveG > 0) {
              inp.gravityAccum += effectiveG * (dtMs / 16.6667);
              const rowsToDrop = Math.floor(inp.gravityAccum);
              if (rowsToDrop > 0) {
                inp.gravityAccum -= rowsToDrop;
                const moved = eng.softDrop(rowsToDrop, false);
                if (moved > 0) {
                  if (inp.downHeld) {
                    eng.stats.score += moved;
                    soundEngine.softDrop();
                  }
                  v.active = eng.active;
                }
              }
            }
          }

          // Lock Delay (disabled in Spin Dojo so player has unlimited time to practice spins!)
          const grounded = !isValidPosition(
            eng.board,
            eng.active.type,
            eng.active.x,
            eng.active.y + 1,
            eng.active.rotation
          );
          inp.grounded = grounded;
          const floorEdge = evaluateFloorHitEdge(grounded, inp.wasGrounded);
          inp.wasGrounded = floorEdge.nextFlag;
          if (floorEdge.shouldPlay) {
            soundEngine.floorHit();
          }

          if (grounded && eng.mode !== 'spins') {
            inp.lockElapsedMs += dtMs;
            v.lockProgress = Math.min(1, inp.lockElapsedMs / Math.max(100, h.lockDelayMs));
            if (inp.lockElapsedMs >= h.lockDelayMs) {
              const res = eng.lockActivePiece(h.finesseResetOnFault, 0, eng.active.y);
              v.lockProgress = 0;
              handlePostLockFeedback(res, false);
            }
          } else {
            inp.lockElapsedMs = 0;
            v.lockProgress = 0;
          }

          // Throttled HUD sync (~15Hz)
          inp.hudSyncAccumMs += dtMs;
          if (inp.hudSyncAccumMs >= 65) {
            inp.hudSyncAccumMs = 0;
            setHudStats({ ...eng.stats });
            if (modeRef.current === 'bot') {
              setBotHudStats({ ...botEngineRef.current.stats });
            }
          }
        }
      }

      animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [
    applySpawnIrsIhs,
    clearInputState,
    executeSingleBotMove,
    handlePostLockFeedback,
    persistCompletedRun,
    syncVisualAndHud,
  ]);

  const bestSprintMs = useMemo(() => {
    const completed = history.filter((r) => r.mode === 'sprint40' && r.completed);
    if (completed.length === 0) return null;
    return Math.min(...completed.map((r) => r.durationMs));
  }, [history]);

  const bestBlitzScore = useMemo(() => {
    const blitzRuns = history.filter((r) => r.mode === 'blitz' && r.completed);
    if (blitzRuns.length === 0) return null;
    return Math.max(...blitzRuns.map((r) => r.score ?? 0));
  }, [history]);

  // Support ?autostart=1 for instant play / verification
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      const targetMode = (params.get('mode') as GameMode | null) ?? 'sprint40';
      startSession(targetMode);
    }
    return () => {
      if (topOutTimerRef.current) window.clearTimeout(topOutTimerRef.current);
      if (spinResetTimerRef.current) window.clearTimeout(spinResetTimerRef.current);
    };
  }, [startSession]);

  const isTitle = phase === 'title';

  const activeSpinPattern =
    SPIN_PATTERNS.find((p) => p.id === activeSpinId) ?? SPIN_PATTERNS[0];
  const effectiveGravity =
    mode === 'spins'
      ? 0
      : mode === 'blitz'
        ? getBlitzGravityForLevel(hudStats.level)
        : handling.gravityG;

  // Compute centered bottom footer metrics matching Image 1!
  const bottomTopStat =
    mode === 'blitz'
      ? formatClockMs(hudStats.timeRemainingMs)
      : mode === 'sprint40' || mode === 'finesse'
        ? formatClockMs(hudStats.elapsedMs)
        : hudStats.score.toLocaleString();

  const primaryCounterValue =
    mode === 'sprint40' || mode === 'finesse'
      ? String(Math.max(0, hudStats.targetLines - hudStats.lines))
      : mode === 'blitz'
        ? hudStats.score.toLocaleString()
        : mode === 'allclear'
          ? String(hudStats.allClears)
          : mode === 'spins'
            ? String(spinMasteredCount)
            : String(hudStats.lines);

  const primaryCounterLabel =
    mode === 'sprint40' || mode === 'finesse'
      ? 'LEFT'
      : mode === 'blitz'
        ? `LVL ${hudStats.level}`
        : mode === 'allclear'
          ? 'PCs'
          : mode === 'spins'
            ? 'SPINS'
            : 'LINES';

  const progressPips =
    mode === 'sprint40'
      ? Math.min(5, Math.floor((hudStats.lines / 40) * 5))
      : mode === 'spins'
        ? Math.min(5, spinMasteredIds.length)
        : Math.min(5, Math.max(0, hudStats.b2b));

  const musicContext: MusicContext = useMemo(() => {
    if (phase === 'title') return 'menu';
    if (
      phase === 'dying' ||
      phase === 'gameover' ||
      (mode === 'bot' && matchWinner === 'bot') ||
      (mode === 'royale99' && royaleHud.playerPlacement !== null && royaleHud.playerPlacement > 1)
    ) {
      return 'gameover';
    }
    if (mode === 'blitz' || mode === 'bot' || mode === 'royale99') return 'battle';
    return 'calm';
  }, [phase, mode, matchWinner, royaleHud.playerPlacement]);

  return (
    <>
      {showIntro && <StartupIntro onComplete={() => setShowIntro(false)} />}

      {isTitle ? (
        <TitleScreen
          selectedMode={mode}
          onSelectMode={setMode}
          onStart={(m) => startSession(m)}
          onOpenSettings={() => setActivePanel('settings')}
          onOpenCustomize={() => setActivePanel('customize')}
          onOpenRankings={() => setActivePanel('analytics')}
          onOpenSpinsGuide={() => {
            setSpinsInitialTab('spins');
            setActivePanel('spins');
          }}
          bestSprintMs={bestSprintMs}
          bestBlitzScore={bestBlitzScore}
          history={history}
          royaleDifficulty={royaleDifficulty}
          onChangeRoyaleDifficulty={(d) => {
            setRoyaleDifficulty(d);
            royaleDifficultyRef.current = d;
          }}
          keybindings={handling.keybindings}
          settingsOpen={activePanel !== 'none'}
        />
      ) : (
        <div className="relative min-h-screen lg:h-screen lg:overflow-hidden bg-black text-white flex flex-col select-none">
      {/* Sharp TETR.IO Monochrome Top Perimeter Bar */}
      <div className="relative z-20 h-12 px-4 sm:px-5 border-b border-zinc-800 bg-black flex items-center justify-between gap-3 shrink-0">
        <button
          type="button"
          onClick={() => {
            clearInputState();
            setActivePanel('none');
            setPhase('title');
            soundEngine.menuBack();
          }}
          aria-label="Return to Title Screen"
          className="cursor-pointer hover:opacity-85 transition-opacity shrink-0"
        >
          <BrandEmblem size="sm" />
        </button>

        {/* Center Mode Switcher + Trainer Overlay Tools */}
        <div className="hidden md:flex items-center gap-2.5 overflow-x-auto">
          <div className="flex items-center border border-zinc-800 bg-black p-0.5">
            {(
              ['sprint40', 'blitz', 'zen', 'spins', 'bot', 'royale99', 'allclear', 'finesse'] as GameMode[]
            ).map(
              (m) => (
                <button
                  key={m}
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    startSession(m);
                  }}
                  className={`px-2.5 py-1 text-[10px] font-mono font-bold tracking-wider uppercase transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    mode === m
                      ? 'bg-white text-black'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {MODE_LABELS[m]}
                </button>
              )
            )}
          </div>

          <div className="h-4 w-px bg-zinc-800 shrink-0" aria-hidden="true" />

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                clearInputState();
                setActivePanel('analytics');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono uppercase text-zinc-200 bg-black border border-zinc-800 hover:border-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <IconAnalytics className="w-3.5 h-3.5 text-[#EAD477]" />
              Analytics
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                clearInputState();
                setSpinsInitialTab('spins');
                setActivePanel('spins');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono uppercase text-zinc-200 bg-black border border-zinc-800 hover:border-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <IconSpins className="w-3.5 h-3.5 text-[#52BD93]" />
              Spins Guide
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                clearInputState();
                setActivePanel('coach');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono uppercase text-white bg-black border border-[#52BD93]/70 hover:bg-[#52BD93]/15 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <IconCoach className="w-3.5 h-3.5 text-[#52BD93]" />
              AI Coach
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                clearInputState();
                setActivePanel('customize');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono uppercase text-zinc-200 bg-black border border-zinc-800 hover:border-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Palette className="w-3.5 h-3.5 text-[#EAD477]" />
              Customize
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                clearInputState();
                setActivePanel('settings');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono uppercase text-zinc-200 bg-black border border-zinc-800 hover:border-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <IconHandling className="w-3.5 h-3.5 text-zinc-300" />
              Handling
            </button>
          </div>
        </div>

        {/* Right Quick Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          {mode !== 'spins' && mode !== 'bot' && mode !== 'royale99' && (
            <>
              <button
                type="button"
                title="Toggle AI Move Ghost [H]"
                aria-label="Toggle AI Move Ghost"
                onClick={(e) => {
                  e.currentTarget.blur();
                  setHandling((h) => ({ ...h, showMoveHint: !h.showMoveHint }));
                }}
                className={`p-1.5 border transition-colors cursor-pointer ${
                  handling.showMoveHint
                    ? 'bg-white text-black border-white'
                    : 'bg-black border-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Toggle Live Placement Heatmap [M]"
                aria-label="Toggle Live Placement Heatmap"
                onClick={(e) => {
                  e.currentTarget.blur();
                  setHandling((h) => ({ ...h, showHeatmapOverlay: !h.showHeatmapOverlay }));
                }}
                className={`p-1.5 border transition-colors cursor-pointer ${
                  handling.showHeatmapOverlay
                    ? 'bg-white text-black border-white'
                    : 'bg-black border-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            title="Toggle TETR.IO Sound"
            aria-label="Toggle Sound"
            onClick={(e) => {
              e.currentTarget.blur();
              setHandling((h) => ({ ...h, soundEnabled: !h.soundEnabled }));
            }}
            className="p-1.5 border border-zinc-800 bg-black text-zinc-300 hover:text-white hover:border-white cursor-pointer"
          >
            {handling.soundEnabled ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-zinc-600" />
            )}
          </button>
          <button
            type="button"
            title={`Instant Restart [${formatKeyCode(handling.keybindings.restart)}]`}
            aria-label="Restart Run"
            onClick={(e) => {
              e.currentTarget.blur();
              if (mode === 'spins') loadSpinPatternOntoBoard(activeSpinId);
              else startSession();
            }}
            className="p-1.5 border border-zinc-800 bg-black text-zinc-300 hover:text-white hover:border-white cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Pause [ESC]"
            aria-label="Pause Game"
            onClick={(e) => {
              e.currentTarget.blur();
              if (phase === 'playing') {
                clearInputState();
                setPhase('paused');
                soundEngine.pauseStart();
              } else if (phase === 'paused') {
                setPhase('playing');
                soundEngine.pauseContinue();
              }
            }}
            className="p-1.5 border border-zinc-800 bg-black text-zinc-300 hover:text-white hover:border-white cursor-pointer"
          >
            {phase === 'paused' ? (
              <Play className="w-3.5 h-3.5 text-[#52BD93]" />
            ) : (
              <Pause className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* MAIN GAME STAGE: VS BOT Arena, Mode 99 Royale, OR Classic/Spin Dojo Stage */}
      {mode === 'bot' ? (
        <BotArenaView
          playerVisualRef={visualRef}
          playerHold={hudHold}
          playerCanHold={hudCanHold}
          playerQueue={hudQueue}
          playerStats={hudStats}
          playerCallout={sideCallout}
          playerIncomingGarbage={playerIncomingGarbage}
          botVisualRef={botVisualRef}
          botHold={botHudHold}
          botCanHold={botHudCanHold}
          botQueue={botHudQueue}
          botStats={botHudStats}
          botCallout={botCallout}
          botIncomingGarbage={botIncomingGarbage}
          botThoughts={botThoughts}
          botConfig={botConfig}
          onChangeBotConfig={(next) => {
            setBotConfig(next);
            botConfigRef.current = next;
          }}
          onRestartMatch={() => startSession('bot')}
          onStepBotOnce={() => {
            setBotPaused(true);
            botPausedRef.current = true;
            executeSingleBotMove();
          }}
          botPaused={botPaused}
          onToggleBotPause={() => setBotPaused((p) => !p)}
          matchWinner={matchWinner}
          paused={activePanel !== 'none' || phase === 'paused'}
          countdownLabel={countdownLabel}
          countdownKey={countdownKey}
          boardAppearKey={boardAppearKey}
        />
      ) : mode === 'royale99' ? (
        <Royale99View
          royale={royaleHud}
          playerVisualRef={visualRef}
          playerHold={hudHold}
          playerCanHold={hudCanHold}
          playerQueue={hudQueue}
          playerStats={hudStats}
          playerCallout={sideCallout}
          playerIncomingGarbage={playerIncomingGarbage}
          onChangeDifficulty={(diff) => {
            setRoyaleDifficulty(diff);
            royaleDifficultyRef.current = diff;
            startSession('royale99');
          }}
          onChangeTargetMode={(tMode) => {
            setRoyaleTargetMode(royaleRef.current, tMode);
            soundEngine.targetSwitch();
            setRoyaleHud({
              ...royaleRef.current,
              bots: [...royaleRef.current.bots],
              feed: [...royaleRef.current.feed],
            });
          }}
          onRestart={() => startSession('royale99')}
          paused={activePanel !== 'none' || phase === 'paused'}
          countdownLabel={countdownLabel}
          countdownKey={countdownKey}
          boardAppearKey={boardAppearKey}
        />
      ) : (
        <main className="relative z-10 flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-3 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center overflow-y-auto lg:overflow-hidden">
          {/* LEFT PANEL: Spin Dojo Selector (in SPINS mode) OR Minimalist Telemetry/Finesse Card */}
          <aside className="lg:col-span-3 flex flex-col gap-3 w-full max-w-sm mx-auto lg:mx-0">
            {mode === 'spins' ? (
              <div className="border border-zinc-800 bg-black p-3.5 space-y-2.5">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-display font-black uppercase tracking-wider text-white">
                    <IconSpins className="w-4 h-4 text-[#52BD93]" />
                    <span>DOJO FOUR.LOL</span>
                  </div>
                  <span className="text-[10px] font-mono text-[#52BD93]">
                    {spinMasteredIds.length}/{SPIN_PATTERNS.length}
                  </span>
                </div>

                {/* four.lol Category Filters */}
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      setDojoCategory('all');
                    }}
                    className={`px-2 py-0.5 text-[9px] font-mono uppercase border cursor-pointer ${
                      dojoCategory === 'all'
                        ? 'bg-white text-black border-white font-bold'
                        : 'bg-black text-zinc-400 border-zinc-800 hover:border-zinc-500'
                    }`}
                  >
                    Todos
                  </button>
                  {DRILL_CATEGORIES.map((cat) => {
                    const shortLabel =
                      cat === 'Aberturas (four.lol)'
                        ? 'Aberturas'
                        : cat === 'T-Spin Setups'
                          ? 'T-Spins'
                          : cat === 'All-Spins (Z/S/I/L/J)'
                            ? 'All-Spins'
                            : cat === '180° Spins'
                              ? '180°'
                              : 'All Clear';
                    const active = dojoCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          setDojoCategory(cat);
                          const first = SPIN_PATTERNS.find((p) => p.category === cat);
                          if (first) loadSpinPatternOntoBoard(first.id);
                        }}
                        className={`px-2 py-0.5 text-[9px] font-mono uppercase border cursor-pointer ${
                          active
                            ? 'bg-white text-black border-white font-bold'
                            : 'bg-black text-zinc-400 border-zinc-800 hover:border-zinc-500'
                        }`}
                      >
                        {shortLabel}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-1 max-h-[500px] overflow-y-auto pr-1">
                  {(dojoCategory === 'all'
                    ? SPIN_PATTERNS
                    : SPIN_PATTERNS.filter((p) => p.category === dojoCategory)
                  ).map((pat) => {
                    const active = pat.id === activeSpinId;
                    const mastered = spinMasteredIds.includes(pat.id);
                    return (
                      <button
                        key={pat.id}
                        type="button"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          loadSpinPatternOntoBoard(pat.id);
                        }}
                        className={`w-full text-left px-2.5 py-2 border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                          active
                            ? 'bg-zinc-950 border-white text-white'
                            : 'bg-black border-zinc-900 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-display font-bold truncate flex items-center gap-1.5">
                            <span className="truncate">{pat.shortTitle}</span>
                            {pat.multiSteps && (
                              <span className="text-[9px] font-mono px-1 bg-zinc-800 text-[#52BD93] shrink-0">
                                {pat.multiSteps.length}P
                              </span>
                            )}
                          </div>
                          <div className="text-[9px] font-mono uppercase text-zinc-500 truncate">
                            {pat.category}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {mastered && (
                            <span className="text-[10px] font-mono font-bold text-[#52BD93]">
                              ✓
                            </span>
                          )}
                          <span
                            className="w-5 h-5 flex items-center justify-center text-[10px] font-mono font-black text-black"
                            style={{ backgroundColor: PIECE_COLORS[pat.piece].base }}
                          >
                            {pat.piece}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <>
                {/* 2-Step Finesse Live Card */}
                <div className="p-3.5 bg-black border border-zinc-800 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
                    <span className="inline-flex items-center gap-1.5 font-bold text-white">
                      <Flame className="w-3.5 h-3.5 text-[#EAD477]" />
                      2-STEP FINESSE
                    </span>
                    {hudStats.lastFinesse && (
                      <span
                        className={
                          hudStats.lastFinesse.isOptimal ? 'text-[#52BD93]' : 'text-[#C24346]'
                        }
                      >
                        {hudStats.lastFinesse.isOptimal
                          ? 'PERFECT'
                          : `+${hudStats.lastFinesse.faults} FAULT`}
                      </span>
                    )}
                  </div>
                  {hudStats.lastFinesse ? (
                    <div className="space-y-0.5 text-xs font-mono">
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-200">
                          <strong style={{ color: PIECE_COLORS[hudStats.lastFinesse.piece].base }}>
                            {hudStats.lastFinesse.piece}
                          </strong>{' '}
                          Col {hudStats.lastFinesse.col + 1} · {hudStats.lastFinesse.actualKeys}k
                          (Opt {hudStats.lastFinesse.optimalKeys})
                        </span>
                        {hudStats.lastFinesse.used180 && (
                          <span className="text-[10px] text-[#EAD477] font-bold">180°</span>
                        )}
                      </div>
                      <div className="text-[11px] text-zinc-400 truncate">
                        Optimal:{' '}
                        <span className="text-[#52BD93]">
                          {hudStats.lastFinesse.optimalSequence.join(' → ')}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="text-[11px] text-zinc-500 font-mono">
                      Drop pieces to measure optimal 2-step + 180° finesse.
                    </div>
                  )}
                </div>

                {/* Stack Diagnostics + ZEN / All Clear Tools */}
                <div className="p-3.5 bg-black border border-zinc-800 space-y-2.5 text-xs font-mono tabular-nums">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-zinc-500">HOLES </span>
                      <span
                        className={
                          hudDiagnostics.holes === 0 ? 'text-[#52BD93]' : 'text-[#C24346]'
                        }
                      >
                        {hudDiagnostics.holes}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-500">BUMP </span>
                      <span className="text-white">{hudDiagnostics.bumpiness}</span>
                    </div>
                    <div>
                      <span className="text-zinc-500">WELL </span>
                      <span className="text-[#EAD477]">Col {hudDiagnostics.wellCol + 1}</span>
                    </div>
                  </div>

                  {mode === 'allclear' && (
                    <div className="pt-2 border-t border-zinc-800 flex items-center justify-between text-[11px]">
                      <span className="text-zinc-400">CELLS MOD 4</span>
                      <span
                        className={
                          hudDiagnostics.cellsMod4 === 0
                            ? 'text-[#52BD93] font-bold'
                            : 'text-[#EAD477]'
                        }
                      >
                        {hudDiagnostics.cellsMod4 === 0 ? '0 (CLEAN PC)' : hudDiagnostics.cellsMod4}
                      </span>
                    </div>
                  )}

                  {(mode === 'zen' || mode === 'allclear') && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          if (engineRef.current.undo()) syncVisualAndHud(true);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 border border-zinc-700 bg-black text-zinc-200 hover:border-white hover:text-white cursor-pointer"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        Undo
                      </button>
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          engineRef.current.clearBoard();
                          visualRef.current.zenFlashAlpha = 0.8;
                          syncVisualAndHud(true);
                        }}
                        className="flex-1 py-1.5 border border-zinc-700 bg-black text-zinc-200 hover:border-white hover:text-white cursor-pointer"
                      >
                        Clear Board
                      </button>
                    </div>
                  )}
                </div>

                {/* Compact Telemetry Summary */}
                <div className="p-3.5 bg-black border border-zinc-800 grid grid-cols-3 gap-2 text-center font-mono tabular-nums">
                  <div>
                    <div className="text-[9px] text-zinc-500 uppercase">T-SPINS</div>
                    <div className="text-sm font-bold text-[#D581D3]">{hudStats.tspins}</div>
                  </div>
                  <div>
                    <div className="text-[9px] text-zinc-500 uppercase">180°</div>
                    <div className="text-sm font-bold text-[#EAD477]">{hudStats.spins180}</div>
                  </div>
                  <div>
                    <div className="text-[9px] text-zinc-500 uppercase">MAX B2B</div>
                    <div className="text-sm font-bold text-[#52BD93]">
                      ×{Math.max(0, hudStats.maxB2B - 1)}
                    </div>
                  </div>
                </div>
              </>
            )}
          </aside>

          {/* CENTER FOCAL STAGE: Authentic Image 1 TETR.IO Playfield Assembly */}
          <section className="lg:col-span-6 flex flex-col items-center justify-center">
            <TetrioBoardFrame
              visualRef={visualRef}
              cellSize={27}
              paused={activePanel !== 'none' || phase === 'paused'}
              hold={hudHold}
              canHold={hudCanHold}
              queue={hudQueue}
              stats={hudStats}
              sideCallout={sideCallout}
              bottomTopStat={bottomTopStat}
              primaryCounterValue={primaryCounterValue}
              primaryCounterLabel={primaryCounterLabel}
              progressPips={progressPips}
              vsLabel={mode === 'spins' ? 'STREAK' : 'VS SCORE'}
              vsValue={
                mode === 'spins'
                  ? String(spinMasteredCount)
                  : String(Math.round(hudStats.apm))
              }
              vsSub={
                mode === 'spins'
                  ? activeSpinPattern.shortTitle
                  : `${effectiveGravity >= 20 ? '20G' : `${effectiveGravity}G`} · ${handling.das}/${handling.arr}`
              }
              countdownLabel={countdownLabel}
              countdownKey={countdownKey}
              levelUpBanner={levelUpBanner}
              boardAppearKey={boardAppearKey}
            />
          </section>

          {/* RIGHT PANEL: Step-by-Step Spin Instructions (in SPINS mode) OR Live AI Coach + Mini Heatmap */}
          <aside className="lg:col-span-3 flex flex-col gap-3 w-full max-w-sm mx-auto lg:mx-0">
            {mode === 'spins' ? (
              <div className="border border-zinc-800 bg-black p-4 space-y-3">
                <div className="border-b border-zinc-800 pb-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono uppercase text-[#52BD93]">
                      {activeSpinPattern.sourceTag === 'four.lol'
                        ? 'TREINO FOUR.LOL'
                        : 'PASSO A PASSO DO SPIN'}
                    </span>
                    <span className="text-[10px] font-mono text-zinc-400">
                      {activeSpinPattern.difficulty}
                    </span>
                  </div>
                  <h2 className="font-display text-base font-black text-white mt-0.5">
                    {activeSpinPattern.title}
                  </h2>
                  <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                    {activeSpinPattern.summary}
                  </p>
                </div>

                {/* Multi-Piece Opener Stages (if multiSteps) OR Single-Piece Steps */}
                {activeSpinPattern.multiSteps ? (
                  <div className="space-y-2">
                    {activeSpinPattern.multiSteps.map((st, idx) => {
                      const isCurrent = idx === drillStageIdx;
                      const isDone = idx < drillStageIdx;
                      return (
                        <div
                          key={st.label}
                          className={`p-2.5 border space-y-1 transition-colors ${
                            isCurrent
                              ? 'border-white bg-zinc-950'
                              : isDone
                                ? 'border-[#52BD93]/60 bg-[#52BD93]/10'
                                : 'border-zinc-800 bg-black opacity-70'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-display font-bold text-white">
                              {isDone ? '✓ ' : ''}
                              {st.label}
                            </span>
                            <span className="px-1.5 py-0.5 bg-white text-black text-[10px] font-mono font-bold shrink-0">
                              {st.keyHint}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-400 leading-snug">{st.note}</p>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {activeSpinPattern.steps.map((st, idx) => (
                      <div
                        key={st.label}
                        className="p-2.5 border border-zinc-800 bg-zinc-950 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-display font-bold text-white">
                            {idx + 1}. {st.label.replace(/^\d+\.\s*/, '')}
                          </span>
                          <span className="px-1.5 py-0.5 bg-white text-black text-[10px] font-mono font-bold shrink-0">
                            {st.keyHint}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-400 leading-snug">{st.note}</p>
                      </div>
                    ))}
                  </div>
                )}

                {/* Spin Controls */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      setShowSpinTarget((s) => {
                        const next = !s;
                        showSpinTargetRef.current = next;
                        visualRef.current.spinTargetCells = computeSpinTargetCells(
                          activeSpinIdRef.current,
                          next,
                          drillStageIdxRef.current
                        );
                        return next;
                      });
                    }}
                    className={`flex-1 py-1.5 px-2.5 border text-[11px] font-mono uppercase cursor-pointer ${
                      showSpinTarget
                        ? 'border-[#EAD477] text-[#EAD477] bg-[#EAD477]/10'
                        : 'border-zinc-700 text-zinc-400 bg-black'
                    }`}
                  >
                    {showSpinTarget ? 'Alvo: ON' : 'Alvo: OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      const currIdx = SPIN_PATTERNS.findIndex((p) => p.id === activeSpinId);
                      const nextPat = SPIN_PATTERNS[(currIdx + 1) % SPIN_PATTERNS.length];
                      loadSpinPatternOntoBoard(nextPat.id);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2.5 bg-white text-black font-mono font-bold text-[11px] uppercase hover:bg-[#52BD93] cursor-pointer"
                  >
                    <span>Próximo Drill</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Live AI Move Coach Card */}
                <div className="p-3.5 bg-black border border-zinc-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-[#52BD93]">
                      <IconCoach className="w-3.5 h-3.5" />
                      LIVE COACH ADVICE
                    </span>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        setHandling((h) => ({ ...h, showMoveHint: !h.showMoveHint }));
                      }}
                      className="text-[10px] font-mono text-zinc-400 hover:text-white cursor-pointer"
                    >
                      {handling.showMoveHint ? 'Hide [H]' : 'Ghost [H]'}
                    </button>
                  </div>
                  <p className="text-xs text-zinc-300 leading-relaxed min-h-[38px]">
                    {liveHint
                      ? liveHint.reason
                      : 'Drop a piece for real-time stacking, 180° spin & downstack coaching.'}
                  </p>
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      clearInputState();
                      setActivePanel('coach');
                    }}
                    className="w-full py-2 border border-zinc-700 bg-zinc-950 text-xs font-mono uppercase text-white hover:border-white cursor-pointer transition-colors"
                  >
                    Open Full AI Coach →
                  </button>
                </div>

                {/* Quick Jump to Spin Dojo & VinceHD Bot */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      startSession('spins');
                    }}
                    className="p-3 bg-black border border-zinc-800 hover:border-[#52BD93] text-left cursor-pointer transition-colors"
                  >
                    <div className="text-[10px] font-mono uppercase text-[#52BD93] font-bold">
                      SPIN DOJO
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      Z / I / L / T Spins
                    </div>
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      startSession('bot');
                    }}
                    className="p-3 bg-black border border-zinc-800 hover:border-[#EAD477] text-left cursor-pointer transition-colors"
                  >
                    <div className="text-[10px] font-mono uppercase text-[#EAD477] font-bold">
                      VS BOT AI
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      VinceHD Mode
                    </div>
                  </button>
                </div>

                {/* Compact Placement Heatmap Card */}
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    clearInputState();
                    setActivePanel('analytics');
                  }}
                  className="p-3.5 bg-black border border-zinc-800 hover:border-zinc-500 transition-colors text-left flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-display font-bold uppercase text-white">
                      Placement Heatmap
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      10×20 locks, fault map &amp; PPS history.
                    </div>
                  </div>
                  <div className="grid grid-cols-10 gap-[1px] p-1 bg-black border border-zinc-800 shrink-0">
                    {engineRef.current.heatmap.totalLocks.slice(10, 20).map((row, rIdx) =>
                      row.map((val, cIdx) => {
                        const maxVal = Math.max(
                          1,
                          ...engineRef.current.heatmap.totalLocks.flat()
                        );
                        const intensity = val > 0 ? Math.min(1, val / maxVal) : 0;
                        return (
                          <div
                            key={`${rIdx}-${cIdx}`}
                            className="w-1.5 h-1.5"
                            style={{
                              backgroundColor:
                                intensity === 0
                                  ? '#111114'
                                  : intensity > 0.6
                                    ? '#C24346'
                                    : intensity > 0.25
                                      ? '#C7AD44'
                                      : '#52BD93',
                            }}
                          />
                        );
                      })
                    )}
                  </div>
                </button>
              </>
            )}
          </aside>
        </main>
      )}

      {/* Pause Overlay */}
      {phase === 'paused' && activePanel === 'none' && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Game Paused"
        >
          <div className="w-full max-w-xs bg-black border-2 border-white p-6 text-center space-y-4">
            <h2 className="font-display text-2xl font-black uppercase text-white">PAUSED</h2>
            <p className="text-xs font-mono text-zinc-400">
              ESC to resume · {formatKeyCode(handling.keybindings.restart)} to restart
            </p>
            <div className="space-y-2">
              <button
                type="button"
                onMouseEnter={() => soundEngine.menuHover()}
                onClick={() => {
                  soundEngine.pauseContinue();
                  setPhase('playing');
                }}
                className="w-full py-2.5 bg-white text-black font-display font-black uppercase text-xs tracking-wider hover:bg-[#52BD93] cursor-pointer"
              >
                Resume
              </button>
              <button
                type="button"
                onMouseEnter={() => soundEngine.menuHover()}
                onClick={() => {
                  soundEngine.pauseRetry();
                  startSession();
                }}
                className="w-full py-2.5 bg-black border border-zinc-700 text-white font-mono text-xs uppercase hover:border-white cursor-pointer"
              >
                Restart [{formatKeyCode(handling.keybindings.restart)}]
              </button>
              <button
                type="button"
                onMouseEnter={() => soundEngine.menuHover()}
                onClick={() => {
                  soundEngine.menuConfirm();
                  setActivePanel('settings');
                }}
                className="w-full py-2.5 bg-black border border-zinc-700 text-zinc-300 font-mono text-xs uppercase hover:border-white cursor-pointer"
              >
                Handling &amp; Controls
              </button>
              <button
                type="button"
                onMouseEnter={() => soundEngine.menuHover()}
                onClick={() => {
                  soundEngine.pauseExit();
                  setPhase('title');
                }}
                className="w-full py-2 text-xs font-mono text-zinc-500 hover:text-white cursor-pointer"
              >
                Back to Title Screen
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Run Completed / Game Over Summary (Animated Slide-In + NEW PERSONAL BEST!) */}
      {(phase === 'completed' || phase === 'gameover') && activePanel === 'none' && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/85 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={phase === 'completed' ? 'Run Complete' : 'Top Out'}
        >
          <div
            className={`animate-score-slide-in w-full max-w-md bg-black border-2 p-6 space-y-5 ${
              isNewPersonalBest ? 'border-[#EAD477]' : 'border-white'
            }`}
          >
            <div className="text-center space-y-1">
              {isNewPersonalBest && (
                <div
                  data-testid="new-personal-best-badge"
                  className="inline-block px-3 py-0.5 mb-1 bg-[#EAD477] text-black font-display font-black text-[11px] uppercase tracking-[0.2em]"
                >
                  NEW PERSONAL BEST!
                </div>
              )}
              <div
                className={`text-xs font-mono font-bold uppercase tracking-widest ${
                  phase === 'completed' ? 'text-[#52BD93]' : 'text-[#C24346]'
                }`}
              >
                {phase === 'completed'
                  ? mode === 'blitz'
                    ? 'BLITZ TIME UP'
                    : `${MODE_LABELS[mode]} COMPLETE`
                  : 'TOP OUT'}
              </div>
              <div className="font-display text-4xl font-black font-mono text-white tabular-nums">
                {mode === 'blitz'
                  ? hudStats.score.toLocaleString()
                  : formatClockMs(hudStats.elapsedMs)}
              </div>
              {lastRunRank && (
                <div className="pt-2 flex items-center justify-center gap-2.5">
                  <span
                    className="px-2.5 py-1 font-display font-black text-base tracking-tight border"
                    style={{
                      color: RANK_META[lastRunRank.rank].color,
                      backgroundColor: RANK_META[lastRunRank.rank].bg,
                      borderColor: RANK_META[lastRunRank.rank].color,
                    }}
                  >
                    RANK {lastRunRank.rank}
                  </span>
                  <span className="text-xs font-mono text-zinc-400 tabular-nums">
                    {lastRunRank.tr.toLocaleString()} TR · {RANK_META[lastRunRank.rank].title}
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-center font-mono tabular-nums">
              <div className="p-2.5 border border-zinc-800">
                <div className="text-[10px] text-zinc-500">PPS</div>
                <div className="text-lg font-bold text-[#52BD93]">{hudStats.pps.toFixed(2)}</div>
              </div>
              <div className="p-2.5 border border-zinc-800">
                <div className="text-[10px] text-zinc-500">FINESSE</div>
                <div className="text-lg font-bold text-[#EAD477]">
                  {hudStats.finessePercent.toFixed(1)}%
                </div>
              </div>
              <div className="p-2.5 border border-zinc-800">
                <div className="text-[10px] text-zinc-500">KPP</div>
                <div className="text-lg font-bold text-white">{hudStats.kpp.toFixed(2)}</div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onMouseEnter={() => soundEngine.menuHover()}
                onClick={() => {
                  soundEngine.pauseRetry();
                  startSession();
                }}
                className="flex-1 py-2.5 bg-white text-black font-display font-black uppercase text-xs tracking-wider hover:bg-[#52BD93] cursor-pointer"
              >
                Play Again [{formatKeyCode(handling.keybindings.restart)}]
              </button>
              <button
                type="button"
                onMouseEnter={() => soundEngine.menuHover()}
                onClick={() => {
                  soundEngine.menuConfirm();
                  setActivePanel('analytics');
                }}
                className="flex-1 py-2.5 border border-zinc-700 bg-black text-white font-mono text-xs uppercase hover:border-white cursor-pointer"
              >
                Heatmap &amp; Graphs
              </button>
            </div>
          </div>
        </div>
      )}

        </div>
      )}

      {/* Shared Overlay Modals & Persistent TETR.IO OST Music Player */}
      <SettingsModal
        open={activePanel === 'settings'}
        onClose={() => setActivePanel('none')}
        config={handling}
        onChange={setHandling}
      />
      <CustomizationModal
        open={activePanel === 'customize'}
        onClose={() => setActivePanel('none')}
      />
      <AnalyticsModal
        open={activePanel === 'analytics'}
        onClose={() => setActivePanel('none')}
        liveHeatmap={engineRef.current.heatmap}
        history={history}
        onClearHistory={() => setHistory(clearRunHistory())}
        onRestoreDemo={() => setHistory(restoreDemoHistory())}
      />
      <SpinsAndTipsModal
        open={activePanel === 'spins'}
        onClose={() => setActivePanel('none')}
        initialTab={spinsInitialTab}
        onPracticeSpin={(patternId) => startSession('spins', patternId)}
      />
      <AICoachModal
        open={activePanel === 'coach'}
        onClose={() => setActivePanel('none')}
        mode={mode}
        boardAscii={engineRef.current.board
          .slice(BUFFER_ROWS)
          .map((row) => row.map((c) => c ?? '.').join(''))
          .join('\n')}
        activePiece={engineRef.current.active.type}
        holdPiece={engineRef.current.hold}
        nextQueue={engineRef.current.queue}
        stats={hudStats}
        diagnostics={hudDiagnostics}
        faultsByPiece={engineRef.current.heatmap.faultsByPiece}
        history={history}
        localMoveHint={liveHint}
      />
      <MusicPlayerBar activeContext={musicContext} />
    </>
  );
}
