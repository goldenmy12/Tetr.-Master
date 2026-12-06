// Official 184-file .ogg SFX Audio Engine (Web Audio API).
// Uses EXCLUSIVELY the user's real .ogg audio files in /public/sfx/ — zero procedural synth or fallback tones.

export const PRIORITY_SFX_KEYS = [
  // Core movement & piece interaction
  'move',
  'softdrop',
  'rotate',
  'spin',
  'spinend',
  'harddrop',
  'hold',
  'irs',
  'ihs',
  'floor',
  'sidehit',
  'hit',
  'finessefault',
  // Line clears, B2B & All Clear
  'clearline',
  'clearquad',
  'clearspin',
  'clearbtb',
  'btb_1',
  'btb_2',
  'btb_3',
  'btb_break',
  'allclear',
  'combobreak',
  // Ascending combos 1..16 (normal + power)
  'combo_1',
  'combo_2',
  'combo_3',
  'combo_4',
  'combo_5',
  'combo_6',
  'combo_7',
  'combo_8',
  'combo_9',
  'combo_10',
  'combo_11',
  'combo_12',
  'combo_13',
  'combo_14',
  'combo_15',
  'combo_16',
  'combo_1_power',
  'combo_2_power',
  'combo_3_power',
  'combo_4_power',
  'combo_5_power',
  'combo_6_power',
  'combo_7_power',
  'combo_8_power',
  'combo_9_power',
  'combo_10_power',
  'combo_11_power',
  'combo_12_power',
  'combo_13_power',
  'combo_14_power',
  'combo_15_power',
  'combo_16_power',
  // Combat, garbage & Mode 99
  'damage_small',
  'damage_medium',
  'damage_large',
  'damage_alert',
  'offset',
  'counter',
  'fire',
  'impact',
  'elim',
  'target',
  'warning',
  'hyperalert',
  'clutch',
  // Match lifecycle, top-out explosion & results
  'boardappear',
  'countdown1',
  'countdown2',
  'countdown3',
  'go',
  'topout',
  'shatter',
  'detonated',
  'death',
  'gameover',
  'failure',
  'finish',
  'victory',
  'scoreslide_in',
  'showscore',
  'personalbest',
  'applause',
  'levelup',
  'timer1',
  'timer2',
  'rankraise',
  'ranklower',
  // UI, ribbons, pause & settings
  'menuhover',
  'menuclick',
  'menuconfirm',
  'menuback',
  'menutap',
  'ribbon_tap',
  'ribbon_on',
  'ribbon_off',
  'pause_start',
  'pause_continue',
  'pause_retry',
  'pause_exit',
  'se_vol_blip',
  'no',
  'undo',
  'redo',
  'notify',
] as const;

export type SfxKey = (typeof PRIORITY_SFX_KEYS)[number];

export const ALL_USED_SFX_KEYS: readonly SfxKey[] = PRIORITY_SFX_KEYS;

export function getSfxUrl(key: string): string {
  return `/sfx/${key}.ogg`;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private masterVolume = 0.78;
  private buffers = new Map<string, AudioBuffer>();
  private loadingPromises = new Map<string, Promise<AudioBuffer | null>>();
  private preloadStarted = false;
  private unlocked = false;
  private lastPlayedAt = new Map<string, number>();

  constructor() {
    if (typeof window !== 'undefined') {
      const unlock = () => {
        this.unlocked = true;
        this.ensureContext();
        this.preloadPrioritySamples();
      };
      window.addEventListener('pointerdown', unlock, { once: true, passive: true });
      window.addEventListener('keydown', unlock, { once: true, passive: true });
    }
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
  }

  public getLoadedCount(): number {
    return this.buffers.size;
  }

  private ensureContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private fetchAndDecode(key: string, ctx: AudioContext): Promise<AudioBuffer | null> {
    const existing = this.buffers.get(key);
    if (existing) return Promise.resolve(existing);

    const inflight = this.loadingPromises.get(key);
    if (inflight) return inflight;

    const promise = (async () => {
      try {
        const res = await fetch(getSfxUrl(key));
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        this.buffers.set(key, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.loadingPromises.delete(key);
      }
    })();

    this.loadingPromises.set(key, promise);
    return promise;
  }

  public preloadPrioritySamples(): void {
    if (this.preloadStarted || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.preloadStarted = true;

    const batchSize = 10;
    let idx = 0;

    const pump = async () => {
      while (idx < PRIORITY_SFX_KEYS.length) {
        const key = PRIORITY_SFX_KEYS[idx++];
        await this.fetchAndDecode(key, ctx);
      }
    };

    for (let i = 0; i < batchSize; i++) {
      void pump();
    }
  }

  private triggerBuffer(
    ctx: AudioContext,
    buf: AudioBuffer,
    gainLevel: number,
    playbackRate: number,
    delaySec: number
  ): void {
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = buf;
    src.playbackRate.value = playbackRate;
    gain.gain.value = Math.max(0.001, gainLevel * this.masterVolume);
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(ctx.currentTime + delaySec);
  }

  /**
   * Plays a real .ogg sample from /public/sfx/{key}.ogg.
   * Never synthesizes tones or noise.
   */
  public playSample(
    key: SfxKey,
    gainLevel = 0.85,
    playbackRate = 1.0,
    delaySec = 0,
    minIntervalMs = 0
  ): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (minIntervalMs > 0) {
      const now = performance.now();
      const prev = this.lastPlayedAt.get(key) ?? 0;
      if (now - prev < minIntervalMs) return;
      this.lastPlayedAt.set(key, now);
    }

    if (!this.preloadStarted && this.unlocked) {
      this.preloadPrioritySamples();
    }

    const buf = this.buffers.get(key);
    if (buf) {
      this.triggerBuffer(ctx, buf, gainLevel, playbackRate, delaySec);
      return;
    }

    // Load on demand and play immediately once decoded
    void this.fetchAndDecode(key, ctx).then((decoded) => {
      if (decoded && this.enabled && this.ctx) {
        this.triggerBuffer(this.ctx, decoded, gainLevel, playbackRate, delaySec);
      }
    });
  }

  // --- Core Gameplay Movement & Piece Actions ---

  public move(): void {
    this.playSample('move', 0.56, 1.0, 0, 18);
  }

  public softDrop(): void {
    this.playSample('softdrop', 0.48, 1.0, 0, 26);
  }

  public wallHit(): void {
    this.playSample('sidehit', 0.62, 1.0, 0, 35);
  }

  public floorHit(): void {
    this.playSample('floor', 0.66, 1.0, 0, 35);
  }

  public pieceLock(): void {
    this.playSample('hit', 0.72, 1.0, 0, 25);
  }

  public irs(): void {
    this.playSample('irs', 0.78, 1.0, 0, 30);
  }

  public ihs(): void {
    this.playSample('ihs', 0.78, 1.0, 0, 30);
  }

  public rotate(is180 = false, isSpinSlot = false): void {
    if (isSpinSlot) {
      this.playSample('spin', 0.92, is180 ? 1.06 : 1.0);
      return;
    }
    this.playSample('rotate', 0.64, is180 ? 1.08 : 1.0);
  }

  public spinEnd(): void {
    this.playSample('spinend', 0.85, 1.0);
  }

  public hold(): void {
    this.playSample('hold', 0.72, 1.0);
  }

  public hardDrop(): void {
    this.playSample('harddrop', 0.88, 1.0);
  }

  public finesseFault(): void {
    this.playSample('finessefault', 0.82, 1.0, 0, 45);
  }

  // --- Line Clears, B2B, Combos & All Clear ---

  public lineClear(
    lines: number,
    isSpin: boolean,
    combo: number,
    b2bCount: number,
    isAllClear: boolean
  ): void {
    if (!this.enabled) return;

    if (isAllClear) {
      this.playSample('allclear', 1.0, 1.0);
    }

    if (isSpin) {
      this.playSample('clearspin', 0.94, 1.0);
    } else if (lines >= 4) {
      this.playSample('clearquad', 0.95, 1.0);
    } else if (b2bCount <= 0) {
      this.playSample('clearline', 0.84, 1.0);
    }

    // Layered B2B: play clearbtb TOGETHER WITH btb_1 (1-3), btb_2 (4-7), or btb_3 (8+)
    if (b2bCount >= 1) {
      this.playSample('clearbtb', 0.88, 1.0, 0);
      const btbKey: SfxKey = b2bCount >= 8 ? 'btb_3' : b2bCount >= 4 ? 'btb_2' : 'btb_1';
      this.playSample(btbKey, 0.86, 1.0, 0.025);
    }

    // Normal vs Power combos: combo_N_power on Quad (4+) or T-Spin/Spin
    if (combo >= 1) {
      const cIdx = Math.min(16, combo);
      const isPower = isSpin || lines >= 4;
      const comboKey = (isPower ? `combo_${cIdx}_power` : `combo_${cIdx}`) as SfxKey;
      this.playSample(comboKey, 0.92, 1.0, 0.025);
    }
  }

  public b2bBreak(): void {
    this.playSample('btb_break', 0.86, 1.0);
  }

  public comboBreak(): void {
    this.playSample('combobreak', 0.78, 1.0);
  }

  public allClear(): void {
    this.playSample('allclear', 1.0, 1.0);
  }

  // --- Combat, Garbage & Mode 99 ---

  public garbageRise(lines = 2): void {
    const key: SfxKey =
      lines >= 8 ? 'damage_large' : lines >= 4 ? 'damage_medium' : 'damage_small';
    this.playSample(key, 0.88, 1.0);
  }

  public garbageSmash(lines = 4): void {
    this.playSample('impact', 0.84, 1.0);
    if (lines >= 6) {
      this.playSample('fire', 0.72, 1.0, 0.02);
    }
  }

  public garbageOffset(): void {
    this.playSample('offset', 0.82, 1.0);
  }

  public counterAttack(): void {
    this.playSample('counter', 0.86, 1.0);
  }

  public damageAlert(): void {
    this.playSample('damage_alert', 0.82, 1.0, 0, 120);
  }

  public ko(): void {
    this.playSample('elim', 0.96, 1.0);
  }

  public targetSwitch(): void {
    this.playSample('target', 0.76, 1.0, 0, 35);
  }

  public warning(hyper = false): void {
    this.playSample(hyper ? 'hyperalert' : 'warning', 0.78, 1.0, 0, 160);
  }

  public clutch(): void {
    this.playSample('clutch', 0.92, 1.0);
  }

  // --- Match Flow, Level Up, Top-Out Shatter & Results ---

  public boardAppear(): void {
    this.playSample('boardappear', 0.78, 1.0);
  }

  public countdown(step: 1 | 2 | 3): void {
    const key: SfxKey = step === 3 ? 'countdown3' : step === 2 ? 'countdown2' : 'countdown1';
    this.playSample(key, 0.85, 1.0);
  }

  public go(): void {
    this.playSample('go', 0.9, 1.0);
  }

  public levelUp(): void {
    this.playSample('levelup', 0.9, 1.0);
  }

  public timerTick(urgent = false): void {
    this.playSample(urgent ? 'timer2' : 'timer1', 0.78, 1.0, 0, 200);
  }

  public complete(): void {
    this.playSample('finish', 0.94, 1.0);
  }

  public victory(): void {
    this.playSample('victory', 0.96, 1.0);
  }

  public scoreSlideIn(): void {
    this.playSample('scoreslide_in', 0.84, 1.0);
  }

  public showScore(): void {
    this.playSample('showscore', 0.88, 1.0, 0.14);
  }

  public personalBest(): void {
    this.playSample('personalbest', 0.95, 1.0, 0.24);
  }

  public applause(): void {
    this.playSample('applause', 0.9, 1.0, 0.34);
  }

  public playResultsSequence(completed: boolean, isPersonalBest: boolean): void {
    if (!this.enabled) return;
    if (completed) {
      this.playSample('finish', 0.94, 1.0, 0);
    }
    this.playSample('scoreslide_in', 0.84, 1.0, 0.05);
    this.playSample('showscore', 0.88, 1.0, 0.22);
    if (isPersonalBest) {
      this.playSample('personalbest', 0.96, 1.0, 0.34);
      this.playSample('applause', 0.9, 1.0, 0.48);
    }
  }

  public rankChange(raised: boolean): void {
    this.playSample(raised ? 'rankraise' : 'ranklower', 0.84, 1.0, 0.1);
  }

  /**
   * Authentic TETR.IO Top-Out Shatter Explosion using exclusively the user's .ogg files.
   */
  public topOutExplosion(): void {
    if (!this.enabled) return;
    this.playSample('topout', 0.94, 1.0, 0);
    this.playSample('shatter', 0.92, 1.0, 0.03);
    this.playSample('detonated', 0.82, 1.0, 0.08);
    this.playSample('gameover', 0.86, 1.0, 0.22);
  }

  public gameOver(): void {
    this.topOutExplosion();
  }

  // --- UI, Menu Ribbons, Pause & Settings ---

  public menuHover(): void {
    this.playSample('menuhover', 0.42, 1.0, 0, 35);
  }

  public menuClick(): void {
    this.playSample('menuclick', 0.66, 1.0);
  }

  public menuConfirm(): void {
    this.playSample('menuconfirm', 0.74, 1.0);
  }

  public menuBack(): void {
    this.playSample('menuback', 0.68, 1.0);
  }

  public ribbonTap(): void {
    this.playSample('ribbon_tap', 0.72, 1.0);
  }

  public pauseStart(): void {
    this.playSample('pause_start', 0.78, 1.0);
  }

  public pauseContinue(): void {
    this.playSample('pause_continue', 0.78, 1.0);
  }

  public pauseRetry(): void {
    this.playSample('pause_retry', 0.82, 1.0);
  }

  public pauseExit(): void {
    this.playSample('pause_exit', 0.78, 1.0);
  }

  public volumeBlip(): void {
    this.playSample('se_vol_blip', 0.78, 1.0, 0, 45);
  }

  public no(): void {
    this.playSample('no', 0.8, 1.0);
  }

  public undo(): void {
    this.playSample('undo', 0.74, 1.0);
  }

  public redo(): void {
    this.playSample('redo', 0.74, 1.0);
  }
}

export const soundEngine = new SoundEngine();
