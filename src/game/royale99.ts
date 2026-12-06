import { RoyaleDifficulty, RoyaleTargetMode } from './types';

export interface RoyaleDifficultyConfig {
  id: RoyaleDifficulty;
  label: string;
  subtitle: string;
  accent: string;
  attackIntervalMs: [number, number]; // min/max ms between CPU attacks on player
  attackPower: [number, number]; // min/max garbage lines sent per CPU attack
  maxAttackers: number; // max CPUs simultaneously targeting player
  cpuElimRate: number; // relative rate of CPU vs CPU pressure
  cpuHpScale: number; // stack resilience multiplier
  targetApm: number;
}

export const ROYALE_DIFFICULTIES: Record<RoyaleDifficulty, RoyaleDifficultyConfig> = {
  easy: {
    id: 'easy',
    label: 'FÁCIL',
    subtitle: 'CPUs lentos (~20 APM) · Ideal para aprender o 99',
    accent: '#58DA88',
    attackIntervalMs: [5200, 8200],
    attackPower: [1, 2],
    maxAttackers: 3,
    cpuElimRate: 0.75,
    cpuHpScale: 0.85,
    targetApm: 20,
  },
  normal: {
    id: 'normal',
    label: 'NORMAL',
    subtitle: 'Ritmo equilibrado (~40 APM) · Combate estilo A-Rank',
    accent: '#4DC4F0',
    attackIntervalMs: [3600, 5800],
    attackPower: [1, 4],
    maxAttackers: 5,
    cpuElimRate: 0.95,
    cpuHpScale: 1.0,
    targetApm: 40,
  },
  hard: {
    id: 'hard',
    label: 'DIFÍCIL',
    subtitle: 'Spikes de T-Spin (~65 APM) · Pressão estilo S-Rank',
    accent: '#F5C438',
    attackIntervalMs: [2400, 4200],
    attackPower: [2, 5],
    maxAttackers: 6,
    cpuElimRate: 1.1,
    cpuHpScale: 1.18,
    targetApm: 65,
  },
  pro: {
    id: 'pro',
    label: 'PRO (SS)',
    subtitle: 'B2B constante (~95 APM) · Finalistas muito resistentes',
    accent: '#FF9E2C',
    attackIntervalMs: [1650, 3100],
    attackPower: [2, 7],
    maxAttackers: 8,
    cpuElimRate: 1.25,
    cpuHpScale: 1.38,
    targetApm: 95,
  },
  extreme: {
    id: 'extreme',
    label: 'EXTREMO (X)',
    subtitle: 'Lobby X-Rank (~135 APM) · Sobrevivência brutal Top 10',
    accent: '#FF5D7E',
    attackIntervalMs: [1100, 2300],
    attackPower: [3, 9],
    maxAttackers: 10,
    cpuElimRate: 1.45,
    cpuHpScale: 1.6,
    targetApm: 135,
  },
};

export interface RoyaleBot {
  id: number; // 0..97
  name: string;
  alive: boolean;
  height: number; // 0..20 logical stack height
  cols: number[]; // 10 visual column heights (0..20)
  badges: number; // 0..4 badge tiers (earned from KOs)
  kos: number;
  skill: number; // 0.5..1.5 individual bot strength
  targetingPlayer: boolean;
  nextActionMs: number;
  flashMs: number; // >0 highlights when hit or attacking
  flashKind: 'none' | 'hit' | 'attack' | 'ko';
}

export interface RoyaleFeedEvent {
  id: number;
  text: string;
  tone: 'ko' | 'danger' | 'phase' | 'info';
}

export interface Royale99State {
  difficulty: RoyaleDifficulty;
  targetMode: RoyaleTargetMode;
  bots: RoyaleBot[];
  aliveCount: number; // 1..99 (includes player)
  playerKos: number;
  playerBadges: number; // 0..4 (1 badge per 2 KOs + stolen badges)
  playerBadgePoints: number;
  playerPlacement: number | null; // 1..99 once finished
  stage: 'top99' | 'top50' | 'top10';
  elapsedMs: number;
  attackersCount: number;
  currentTargetIds: number[];
  feed: RoyaleFeedEvent[];
  nextEventId: number;
  playerAttackPulseMs: number;
}

const BOT_PREFIXES = [
  'KAZU', 'VNC', 'DORE', 'FIRE', 'CZ', 'TKI', 'SDPC', 'MKO', 'B2B', 'ZSPN',
  'APEX', 'NOVA', 'AERO', 'KICK', 'QUAD', 'HYPR', 'SYNC', 'NEON', 'FLUX', 'ZEN',
  'MIST', 'VEX', 'KIRA', 'SORA', 'YUKI', 'REN', 'LUNA', 'ORBX', 'PICO', 'RYU',
];

function makeBotName(id: number): string {
  const p = BOT_PREFIXES[id % BOT_PREFIXES.length];
  const suffix = String((id * 37 + 11) % 99).padStart(2, '0');
  return `${p}_${suffix}`;
}

function makeBotColumns(height: number, rng: () => number): number[] {
  const well = Math.floor(rng() * 10);
  return Array.from({ length: 10 }, (_, c) => {
    const jitter = Math.floor(rng() * 3) - 1;
    const raw = c === well ? Math.max(0, height - 2) : height + jitter;
    return Math.max(0, Math.min(20, Math.round(raw)));
  });
}

export function getBadgeTierFromPoints(points: number): number {
  if (points >= 30) return 4;
  if (points >= 14) return 3;
  if (points >= 6) return 2;
  if (points >= 2) return 1;
  return 0;
}

export function getPlayerBadgeMultiplier(badgeTier: number): number {
  const clamped = Math.max(0, Math.min(4, badgeTier));
  return 1 + clamped * 0.25; // 1.0x, 1.25x, 1.5x, 1.75x, 2.0x
}

export function getAttackerBonus(attackerCount: number): number {
  if (attackerCount <= 1) return 0;
  if (attackerCount === 2) return 1;
  if (attackerCount === 3) return 3;
  if (attackerCount === 4) return 5;
  if (attackerCount === 5) return 7;
  return 9;
}

export function createRoyale99State(
  difficulty: RoyaleDifficulty = 'normal',
  rng: () => number = Math.random
): Royale99State {
  const cfg = ROYALE_DIFFICULTIES[difficulty];
  const bots: RoyaleBot[] = [];

  for (let i = 0; i < 98; i++) {
    const startH = 1 + Math.floor(rng() * 5);
    const skill = 0.55 + rng() * 0.95;
    const interval =
      cfg.attackIntervalMs[0] + rng() * (cfg.attackIntervalMs[1] - cfg.attackIntervalMs[0]);
    bots.push({
      id: i,
      name: makeBotName(i),
      alive: true,
      height: startH,
      cols: makeBotColumns(startH, rng),
      badges: 0,
      kos: 0,
      skill,
      targetingPlayer: i < 2, // 2 initial attackers so targeting feels alive right away
      nextActionMs: 900 + rng() * interval,
      flashMs: 0,
      flashKind: 'none',
    });
  }

  return {
    difficulty,
    targetMode: 'random',
    bots,
    aliveCount: 99,
    playerKos: 0,
    playerBadges: 0,
    playerBadgePoints: 0,
    playerPlacement: null,
    stage: 'top99',
    elapsedMs: 0,
    attackersCount: 2,
    currentTargetIds: [0],
    feed: [
      {
        id: 1,
        text: `MODO 99 INICIADO · Dificuldade ${cfg.label} · 98 CPUs`,
        tone: 'phase',
      },
    ],
    nextEventId: 2,
    playerAttackPulseMs: 0,
  };
}

export function selectRoyaleTargets(
  state: Royale99State,
  rng: () => number = Math.random
): number[] {
  const alive = state.bots.filter((b) => b.alive);
  if (alive.length === 0) return [];

  if (state.targetMode === 'attackers') {
    const attackers = alive.filter((b) => b.targetingPlayer);
    if (attackers.length > 0) return attackers.map((b) => b.id);
    // Fallback to highest stack if nobody is targeting player
    alive.sort((a, b) => b.height - a.height);
    return [alive[0].id];
  }

  if (state.targetMode === 'kos') {
    alive.sort((a, b) => b.height - a.height);
    return [alive[0].id];
  }

  if (state.targetMode === 'badges') {
    alive.sort((a, b) => b.badges - a.badges || b.kos - a.kos || b.height - a.height);
    return [alive[0].id];
  }

  // 'random': preserve current target if alive, otherwise pick random alive bot
  const existing = state.currentTargetIds.find((id) => state.bots[id]?.alive);
  if (existing !== undefined) return [existing];
  const pick = alive[Math.floor(rng() * alive.length)];
  return [pick.id];
}

export function setRoyaleTargetMode(
  state: Royale99State,
  mode: RoyaleTargetMode,
  rng: () => number = Math.random
): void {
  state.targetMode = mode;
  if (mode === 'random') {
    const alive = state.bots.filter((b) => b.alive);
    state.currentTargetIds = alive.length > 0 ? [alive[Math.floor(rng() * alive.length)].id] : [];
  } else {
    state.currentTargetIds = selectRoyaleTargets(state, rng);
  }
}

export interface PlayerAttackResult {
  sentPerTarget: number;
  totalDamage: number;
  kosEarned: number;
  targetIds: number[];
  playerWon: boolean;
}

/**
 * Fires player's outgoing attack into targeted CPU(s), factoring in Badge % and Attacker Bonus.
 */
export function applyPlayerAttackToRoyale(
  state: Royale99State,
  baseAttack: number,
  rng: () => number = Math.random
): PlayerAttackResult {
  if (baseAttack <= 0 || state.playerPlacement !== null) {
    return {
      sentPerTarget: 0,
      totalDamage: 0,
      kosEarned: 0,
      targetIds: [],
      playerWon: false,
    };
  }

  const cfg = ROYALE_DIFFICULTIES[state.difficulty];
  const targets = selectRoyaleTargets(state, rng);
  state.currentTargetIds = targets;
  if (targets.length === 0) {
    return { sentPerTarget: 0, totalDamage: 0, kosEarned: 0, targetIds: [], playerWon: true };
  }

  const badgeMult = getPlayerBadgeMultiplier(state.playerBadges);
  const attackerBonus =
    state.targetMode === 'attackers' ? getAttackerBonus(state.attackersCount) : 0;
  const sentPerTarget = Math.max(1, Math.round((baseAttack + attackerBonus) * badgeMult));
  let kosEarned = 0;
  let totalDamage = 0;

  for (const id of targets) {
    const bot = state.bots[id];
    if (!bot || !bot.alive) continue;
    const effectiveHeightGain = Math.max(1, Math.round((sentPerTarget / cfg.cpuHpScale) * 1.15));
    bot.height = Math.min(22, bot.height + effectiveHeightGain);
    bot.cols = makeBotColumns(Math.min(20, bot.height), rng);
    bot.flashMs = 520;
    bot.flashKind = 'hit';
    totalDamage += sentPerTarget;

    if (bot.height >= 20) {
      bot.alive = false;
      bot.targetingPlayer = false;
      bot.flashMs = 950;
      bot.flashKind = 'ko';
      kosEarned++;
      state.playerKos++;
      state.playerBadgePoints += 2 + bot.badges * 2;
      state.playerBadges = getBadgeTierFromPoints(state.playerBadgePoints);
      state.feed = [
        {
          id: state.nextEventId++,
          text: `K.O.! Você eliminou ${bot.name} (+${sentPerTarget}G)`,
          tone: 'ko',
        },
        ...state.feed.slice(0, 5),
      ];
    }
  }

  state.playerAttackPulseMs = 450;
  const aliveBots = state.bots.filter((b) => b.alive).length;
  state.aliveCount = aliveBots + 1;
  state.attackersCount = state.bots.filter((b) => b.alive && b.targetingPlayer).length;

  // Refresh stage thresholds
  updateRoyaleStage(state);

  // Re-pick target if primary target was eliminated
  state.currentTargetIds = selectRoyaleTargets(state, rng);

  const playerWon = aliveBots === 0;
  if (playerWon) {
    state.playerPlacement = 1;
    state.feed = [
      {
        id: state.nextEventId++,
        text: `TETRIS MAXIMUS! #1 DE 99 (${state.playerKos} K.O.s)`,
        tone: 'ko',
      },
      ...state.feed.slice(0, 5),
    ];
  }

  return {
    sentPerTarget,
    totalDamage,
    kosEarned,
    targetIds: targets,
    playerWon,
  };
}

function updateRoyaleStage(state: Royale99State) {
  const prevStage = state.stage;
  if (state.aliveCount <= 10) {
    state.stage = 'top10';
  } else if (state.aliveCount <= 50) {
    state.stage = 'top50';
  } else {
    state.stage = 'top99';
  }
  if (state.stage !== prevStage) {
    state.feed = [
      {
        id: state.nextEventId++,
        text:
          state.stage === 'top10'
            ? 'TOP 10 FINAL! Velocidade & ataques no MÁXIMO!'
            : 'TOP 50 ALCANÇADO! Ritmo acelerado!',
        tone: 'phase',
      },
      ...state.feed.slice(0, 5),
    ];
  }
}

export interface RoyaleTickResult {
  incomingGarbageToPlayer: number;
  stageChanged: boolean;
  playerWon: boolean;
}

/**
 * Advances the 98 CPU simulation by `dtMs`.
 * Simulates lively mini-board stacking, CPU vs CPU KOs, dynamic targeting onto player,
 * and fair difficulty-scaled attacks toward the player.
 */
export function stepRoyale99(
  state: Royale99State,
  dtMs: number,
  rng: () => number = Math.random
): RoyaleTickResult {
  if (state.playerPlacement !== null || dtMs <= 0) {
    return { incomingGarbageToPlayer: 0, stageChanged: false, playerWon: false };
  }

  const cfg = ROYALE_DIFFICULTIES[state.difficulty];
  const prevStage = state.stage;
  state.elapsedMs += dtMs;
  state.playerAttackPulseMs = Math.max(0, state.playerAttackPulseMs - dtMs);

  const stageSpeedMult = state.stage === 'top10' ? 1.55 : state.stage === 'top50' ? 1.22 : 1.0;
  let incomingGarbageToPlayer = 0;

  let aliveList = state.bots.filter((b) => b.alive);
  let currentAttackers = aliveList.filter((b) => b.targetingPlayer).length;

  for (const bot of state.bots) {
    if (bot.flashMs > 0) {
      bot.flashMs = Math.max(0, bot.flashMs - dtMs);
      if (bot.flashMs === 0) bot.flashKind = 'none';
    }
    if (!bot.alive) continue;

    bot.nextActionMs -= dtMs * stageSpeedMult;
    if (bot.nextActionMs > 0) continue;

    // Schedule next bot tick
    const baseMin = cfg.attackIntervalMs[0];
    const baseMax = cfg.attackIntervalMs[1];
    bot.nextActionMs = (baseMin + rng() * (baseMax - baseMin)) / (0.8 + bot.skill * 0.35);

    // Visual stacking & downstacking dynamics (more aggressive spin & PC pressure!)
    const clearRoll = rng();
    if (clearRoll < 0.48 * bot.skill) {
      // Bot clears lines & reduces stack height
      bot.height = Math.max(1, bot.height - (1 + Math.floor(rng() * 3)));
      bot.cols = makeBotColumns(bot.height, rng);

      if (bot.targetingPlayer) {
        // Attack player with aggressive T-Spin, L/J/S/Z-Spin, Quad, or rare All Clear spike!
        const rawAtk =
          cfg.attackPower[0] +
          Math.floor(rng() * (cfg.attackPower[1] - cfg.attackPower[0] + 1));
        const isHighTier =
          state.difficulty === 'hard' ||
          state.difficulty === 'pro' ||
          state.difficulty === 'extreme';
        const spikeRoll = rng();
        let spikeBonus = 0;
        let spikeTag = '';
        if (isHighTier && spikeRoll < (state.difficulty === 'extreme' ? 0.08 : 0.04)) {
          spikeBonus = 4;
          spikeTag = 'ALL CLEAR';
        } else if (spikeRoll < (isHighTier ? 0.34 : 0.18)) {
          spikeBonus = 1;
          const spinNames = ['T-SPIN DOUBLE', 'T-SPIN TRIPLE', 'Z-SPIN DOUBLE', 'S-SPIN DOUBLE', 'L-SPIN DOUBLE', 'J-SPIN DOUBLE'];
          spikeTag = spinNames[Math.floor(rng() * spinNames.length)];
        }
        const badgeBoost = 1 + bot.badges * 0.2;
        const dmg = Math.max(
          1,
          Math.round((rawAtk + spikeBonus) * badgeBoost * (state.stage === 'top10' ? 1.25 : 1))
        );
        incomingGarbageToPlayer += dmg;
        bot.flashMs = 450;
        bot.flashKind = 'attack';
        if (spikeTag && dmg >= 3) {
          state.feed = [
            {
              id: state.nextEventId++,
              text: `${bot.name} disparou ${spikeTag} (+${dmg}G)!`,
              tone: 'danger',
            },
            ...state.feed.slice(0, 5),
          ];
        }
      } else if (aliveList.length > 1) {
        // CPU attacks another random CPU
        const victim = aliveList[Math.floor(rng() * aliveList.length)];
        if (victim && victim.id !== bot.id && victim.alive) {
          const pressure = (1.65 + rng() * 3.4) * cfg.cpuElimRate * (state.stage === 'top50' ? 1.15 : 1);
          victim.height = Math.min(20, victim.height + pressure);
          victim.cols = makeBotColumns(victim.height, rng);
          if (victim.height >= 20) {
            victim.alive = false;
            victim.targetingPlayer = false;
            victim.flashMs = 650;
            victim.flashKind = 'ko';
            bot.kos++;
            bot.badges = Math.min(4, Math.floor(bot.kos / 2) + Math.min(1, victim.badges));
          }
        }
      }
    } else {
      // Bot stacks upward slightly
      bot.height = Math.min(19, bot.height + (rng() < 0.65 ? 1 : 2));
      bot.cols = makeBotColumns(bot.height, rng);
    }

    // Dynamic re-targeting onto / off player
    const desiredAttackers = Math.min(
      cfg.maxAttackers,
      state.stage === 'top10' ? Math.max(2, Math.min(aliveList.length, 4)) : Math.max(1, Math.min(cfg.maxAttackers, Math.ceil(aliveList.length * 0.06)))
    );
    if (!bot.targetingPlayer && currentAttackers < desiredAttackers && rng() < 0.28) {
      bot.targetingPlayer = true;
      currentAttackers++;
    } else if (bot.targetingPlayer && currentAttackers > desiredAttackers && rng() < 0.35) {
      bot.targetingPlayer = false;
      currentAttackers--;
    }
  }

  aliveList = state.bots.filter((b) => b.alive);
  state.aliveCount = aliveList.length + 1;
  state.attackersCount = aliveList.filter((b) => b.targetingPlayer).length;

  // Ensure at least 1 CPU targets the player in Top 10!
  if (aliveList.length > 0 && state.attackersCount === 0 && (state.stage === 'top10' || rng() < 0.25)) {
    const challenger = aliveList[Math.floor(rng() * aliveList.length)];
    challenger.targetingPlayer = true;
    state.attackersCount = 1;
  }

  updateRoyaleStage(state);
  state.currentTargetIds = selectRoyaleTargets(state, rng);

  // Cap burst per frame so player never gets unfair 20G single-tick instakill
  incomingGarbageToPlayer = Math.min(8, incomingGarbageToPlayer);

  const playerWon = aliveList.length === 0;
  if (playerWon) {
    state.playerPlacement = 1;
  }

  return {
    incomingGarbageToPlayer,
    stageChanged: state.stage !== prevStage,
    playerWon,
  };
}
