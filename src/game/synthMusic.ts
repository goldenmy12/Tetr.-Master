import { MusicContext } from './types';

export interface SynthTrack {
  id: string;
  context: MusicContext;
  title: string;
  artist: string;
  bpm: number;
}

export interface AudioTrack {
  id: string;
  context: MusicContext;
  title: string;
  artist?: string;
  url: string;
  bundled?: boolean;
  durationLabel?: string;
}

export type CustomAudioTrack = AudioTrack;

export const MUSIC_CONTEXT_LABELS: Record<
  MusicContext,
  { label: string; desc: string; accent: string }
> = {
  menu: {
    label: 'TELA INICIAL',
    desc: 'Menu Principal & Configurações',
    accent: '#A774DA',
  },
  calm: {
    label: 'CALM / NORMAL',
    desc: '40 Lines · Zen · Dojo · All Clear · Finesse',
    accent: '#52BD93',
  },
  battle: {
    label: 'BATALHA',
    desc: 'Blitz · VS Bot VinceHD · Modo 99',
    accent: '#FF5D7E',
  },
  gameover: {
    label: 'DERROTA',
    desc: 'Top-Out & Tela de Fim de Jogo',
    accent: '#F5C438',
  },
};

/**
 * All user-supplied offline MP3 tracks served directly from public/assets/aistudio/.
 * Zero synthetic music tracks and zero external network calls — 100% offline.
 */
export const BUNDLED_AUDIO_TRACKS: AudioTrack[] = [
  // === MENU (Tela Inicial) ===
  {
    id: 'bundled-menu-great-eastern-expedition',
    context: 'menu',
    title: 'The Great Eastern Expedition',
    artist: 'Takayuki (Tetra League Menu)',
    url: '/assets/aistudio/The_Great_Eastern_Expedition__Takayuki_-_Tetra_League_Menu_Music_-_EricICX_ffe16d6b.mp3',
    bundled: true,
    durationLabel: '3:33',
  },

  // === CALM / NORMAL (40L, Zen, Dojo, All Clear, Finesse) — 11 Offline MP3 Tracks ===
  {
    id: 'bundled-calm-main-street',
    context: 'calm',
    title: 'Main Street',
    artist: 'Chika',
    url: '/assets/aistudio/Main_Street__Chika_-_Calm_BGM_-_EricICX_63b7df50.mp3',
    bundled: true,
    durationLabel: '3:19',
  },
  {
    id: 'bundled-calm-go-go-go-summer',
    context: 'calm',
    title: 'Go Go Go Summer',
    artist: 'Nobuhamu',
    url: '/assets/aistudio/Go_Go_Go_Summer__Nobuhamu_-_Calm_BGM_-_EricICX_acf8e197.mp3',
    bundled: true,
    durationLabel: '1:36',
  },
  {
    id: 'bundled-calm-waiting-for-spring',
    context: 'calm',
    title: 'Waiting for Spring to Come',
    artist: 'Omegane',
    url: '/assets/aistudio/Waiting_for_Spring_to_Come__Omegane_-_Calm_BGM_-_EricICX_8366f537.mp3',
    bundled: true,
    durationLabel: '2:49',
  },
  {
    id: 'bundled-calm-summer-sky-and-homework',
    context: 'calm',
    title: 'Summer Sky and Homework',
    artist: 'Takahashi Takashi',
    url: '/assets/aistudio/Summer_Sky_and_Homework__Takahashi_Takashi_-_Calm_BGM_-_EricICX_87e2a9bf.mp3',
    bundled: true,
    durationLabel: '2:35',
  },
  {
    id: 'bundled-calm-entrance-wreath',
    context: 'calm',
    title: 'Entrance Wreath',
    artist: 'Chika',
    url: '/assets/aistudio/Entrance_Wreath__Chika_-_Calm_BGM_-_EricICX_ebbb0f1e.mp3',
    bundled: true,
    durationLabel: '1:27',
  },
  {
    id: 'bundled-calm-confession',
    context: 'calm',
    title: 'Confession',
    artist: 'Omegane',
    url: '/assets/aistudio/Confession__Omegane_-_Calm_BGM_-_EricICX_da28ff15.mp3',
    bundled: true,
    durationLabel: '1:22',
  },
  {
    id: 'bundled-calm-just-forget',
    context: 'calm',
    title: 'just forget',
    artist: 'FORCE OF NATURE',
    url: '/assets/aistudio/calm_game_5f5453e9.mp3',
    bundled: true,
    durationLabel: '3:56',
  },
  {
    id: 'bundled-calm-ocarina-title-theme',
    context: 'calm',
    title: 'Title Theme (Ocarina of Time)',
    artist: 'Poki (Zelda OST)',
    url: '/assets/aistudio/calm_game_2_4fb06aa1.mp3',
    bundled: true,
    durationLabel: '2:35',
  },
  {
    id: 'bundled-calm-muscat-and-white-dishes',
    context: 'calm',
    title: 'Muscat and White Dishes',
    artist: 'Takahashi Takashi',
    url: '/assets/aistudio/Muscat_and_White_Dishes__Takahashi_Takashi_-_Calm_BGM_-_EricICX_8f49098e.mp3',
    bundled: true,
    durationLabel: '3:52',
  },
  {
    id: 'bundled-calm-wind-trail',
    context: 'calm',
    title: 'Wind Trail',
    artist: 'Chika',
    url: '/assets/aistudio/Wind_Trail__Chika_-_Calm_BGM_-_EricICX_57e82c38.mp3',
    bundled: true,
    durationLabel: '3:46',
  },
  {
    id: 'bundled-calm-inorimichite',
    context: 'calm',
    title: 'Inorimichite',
    artist: 'Chika',
    url: '/assets/aistudio/Inorimichite__Chika_-_Calm_BGM_-_EricICX_18888921.mp3',
    bundled: true,
    durationLabel: '3:16',
  },

  // === BATALHA (Blitz, VS Bot, Modo 99) — 17 Offline MP3 Tracks ===
  {
    id: 'bundled-battle-universe-5239',
    context: 'battle',
    title: 'Universe 5239',
    artist: 'Kamoking',
    url: '/assets/aistudio/Universe_5239__Kamoking_-_Battle_BGM_-_EricICX_6ca9e2a0.mp3',
    bundled: true,
    durationLabel: '1:37',
  },
  {
    id: 'bundled-battle-super-machine-soul',
    context: 'battle',
    title: 'Super Machine Soul',
    artist: 'Kamoking',
    url: '/assets/aistudio/Super_Machine_Soul__Kamoking_-_Battle_BGM_-_EricICX_21cd3d9c.mp3',
    bundled: true,
    durationLabel: '2:24',
  },
  {
    id: 'bundled-battle-maze-of-the-abyss',
    context: 'battle',
    title: 'Maze of the Abyss',
    artist: 'Kamoking',
    url: '/assets/aistudio/Maze_of_the_Abyss__Kamoking_-_Battle_BGM_-_EricICX_6c303257.mp3',
    bundled: true,
    durationLabel: '2:16',
  },
  {
    id: 'bundled-battle-burning-spirit',
    context: 'battle',
    title: 'Burning Spirit, Awakening Soul',
    artist: 'Kamoking',
    url: '/assets/aistudio/Burning_Spirit__Awakening_Soul__Kamoking_-_Battle_BGM_-_EricICX_6f124c85.mp3',
    bundled: true,
    durationLabel: '1:24',
  },
  {
    id: 'bundled-battle-over-the-horizon',
    context: 'battle',
    title: 'Over The Horizon',
    artist: 'Kamoking',
    url: '/assets/aistudio/Over_The_Horizon__Kamoking_-_Battle_BGM_-_EricICX_415d1157.mp3',
    bundled: true,
    durationLabel: '1:06',
  },
  {
    id: 'bundled-battle-storm-spirit',
    context: 'battle',
    title: 'Storm Spirit',
    artist: 'Kamoking',
    url: '/assets/aistudio/Storm_Spirit__Kamoking_-_Battle_BGM_-_EricICX_3a56cad2.mp3',
    bundled: true,
    durationLabel: '2:09',
  },
  {
    id: 'bundled-battle-burning-heart',
    context: 'battle',
    title: 'Burning Heart',
    artist: 'Kamoking',
    url: '/assets/aistudio/Burning_Heart__Kamoking_-_Battle_BGM_-_EricICX_135a4d0a.mp3',
    bundled: true,
    durationLabel: '1:38',
  },
  {
    id: 'bundled-battle-backwater',
    context: 'battle',
    title: 'Backwater',
    artist: 'Kamoking',
    url: '/assets/aistudio/Backwater__Kamoking_-_Battle_BGM_-_EricICX_b7c0ffcf.mp3',
    bundled: true,
    durationLabel: '1:56',
  },
  {
    id: 'bundled-battle-ice-eyes',
    context: 'battle',
    title: 'Ice Eyes',
    artist: 'Kamoking',
    url: '/assets/aistudio/Ice_Eyes__Kamoking_-_Battle_BGM_-_EricICX_bb2742b8.mp3',
    bundled: true,
    durationLabel: '1:39',
  },
  {
    id: 'bundled-battle-aventyr',
    context: 'battle',
    title: 'Äventyr',
    artist: 'GrandThaw / Rigel Theatre',
    url: '/assets/aistudio/battle_adf9a931.mp3',
    bundled: true,
    durationLabel: '2:46',
  },
  {
    id: 'bundled-battle-asgore',
    context: 'battle',
    title: 'ASGORE',
    artist: 'Toby Fox',
    url: '/assets/aistudio/battle_2_fdc5b8bc.mp3',
    bundled: true,
    durationLabel: '2:40',
  },
  {
    id: 'bundled-battle-hopes-and-dreams',
    context: 'battle',
    title: 'Hopes And Dreams',
    artist: 'Toby Fox',
    url: '/assets/aistudio/battle_3_e00d822c.mp3',
    bundled: true,
    durationLabel: '3:04',
  },
  {
    id: 'bundled-battle-true-hero',
    context: 'battle',
    title: 'Battle Against A True Hero',
    artist: 'Toby Fox',
    url: '/assets/aistudio/battle_4_03074fac.mp3',
    bundled: true,
    durationLabel: '2:40',
  },
  {
    id: 'bundled-battle-megalovania',
    context: 'battle',
    title: 'MEGALOVANIA',
    artist: 'Toby Fox',
    url: '/assets/aistudio/battle_5_70c5a25a.mp3',
    bundled: true,
    durationLabel: '2:40',
  },
  {
    id: 'bundled-battle-abduction',
    context: 'battle',
    title: 'Abduction',
    artist: 'Vila',
    url: '/assets/aistudio/battle_6_5283be7b.mp3',
    bundled: true,
    durationLabel: '2:17',
  },
  {
    id: 'bundled-battle-gekkouka',
    context: 'battle',
    title: 'Gekkouka',
    artist: 'Masanori Akita',
    url: '/assets/aistudio/batte_888e69ba.mp3',
    bundled: true,
    durationLabel: '1:51',
  },
  {
    id: 'bundled-battle-xiorc',
    context: 'battle',
    title: 'Xiorc',
    artist: 'Release',
    url: '/assets/aistudio/battle8_e26a297b.mp3',
    bundled: true,
    durationLabel: '2:05',
  },

  // === DERROTA (Top-Out / Game Over) ===
  {
    id: 'bundled-gameover-in-sorrow-and-pains',
    context: 'gameover',
    title: 'In Sorrow And Pains',
    artist: 'Mirera (Tetra League Loss)',
    url: '/assets/aistudio/In_Sorrow_And_Pains__Mirera_-_Tetra_League_Loss_Music_-_EricICX_628bd3b7.mp3',
    bundled: true,
    durationLabel: '2:03',
  },
];

// All synthesized OST tracks removed per user request — only user-imported MP3 tracks are played.
export const SYNTH_TRACKS: SynthTrack[] = [];

/**
 * Pure Fisher-Yates shuffle-bag selector so every track in a category plays
 * once before repeating, and bag boundaries never repeat the same track twice.
 */
export function pickNextFromShuffleBag<T extends { id: string }>(
  pool: T[],
  existingBag: string[],
  lastPlayedId?: string,
  rng: () => number = Math.random
): { chosen: T; nextBag: string[] } {
  if (pool.length === 0) {
    throw new Error('Cannot pick track from empty pool');
  }
  if (pool.length === 1) {
    return { chosen: pool[0], nextBag: [] };
  }

  const validIds = new Set(pool.map((t) => t.id));
  let bag = existingBag.filter((id) => validIds.has(id));

  if (bag.length === 0) {
    bag = pool.map((t) => t.id);
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = bag[i];
      bag[i] = bag[j];
      bag[j] = tmp;
    }
    // Avoid immediate repeat across bag boundary
    if (lastPlayedId && bag[0] === lastPlayedId && bag.length > 1) {
      const swapIdx = 1 + Math.floor(rng() * (bag.length - 1));
      const tmp = bag[0];
      bag[0] = bag[swapIdx];
      bag[swapIdx] = tmp;
    }
  }

  const [nextId, ...rest] = bag;
  const chosen = pool.find((t) => t.id === nextId) ?? pool[0];
  return { chosen, nextBag: rest };
}

export type ActiveTrackInfo = {
  id: string;
  title: string;
  artist?: string;
  context: MusicContext;
  isCustom: boolean;
  isBundled?: boolean;
};

type MusicListener = (info: ActiveTrackInfo, playing: boolean) => void;

class OfflineMusicEngine {
  private currentContext: MusicContext = 'menu';
  private activeAudioTrack: AudioTrack = BUNDLED_AUDIO_TRACKS[0];
  private customAudioEl: HTMLAudioElement | null = null;
  private pendingUnlockCleanup: (() => void) | null = null;
  private customTracks: Record<MusicContext, AudioTrack[]> = {
    menu: [],
    calm: [],
    battle: [],
    gameover: [],
  };
  private shuffleBagByContext: Record<MusicContext, string[]> = {
    menu: [],
    calm: [],
    battle: [],
    gameover: [],
  };
  private lastPlayedIdByContext: Partial<Record<MusicContext, string>> = {};
  private volume = 0.5;
  private playing = false;
  private listeners = new Set<MusicListener>();

  subscribe(fn: MusicListener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    const info = this.getActiveTrackInfo();
    this.listeners.forEach((fn) => fn(info, this.playing));
  }

  getActiveTrackInfo(): ActiveTrackInfo {
    const t = this.activeAudioTrack;
    return {
      id: t.id,
      title: t.title,
      artist: t.artist,
      context: t.context,
      isCustom: !t.bundled,
      isBundled: Boolean(t.bundled),
    };
  }

  getContext(): MusicContext {
    return this.currentContext;
  }

  getTracksForContext(context: MusicContext): {
    bundled: AudioTrack[];
    custom: AudioTrack[];
    synth: SynthTrack[];
  } {
    return {
      bundled: BUNDLED_AUDIO_TRACKS.filter((t) => t.context === context),
      custom: this.customTracks[context],
      synth: [],
    };
  }

  private getAudioPool(context: MusicContext): AudioTrack[] {
    const bundled = BUNDLED_AUDIO_TRACKS.filter((t) => t.context === context);
    return [...bundled, ...this.customTracks[context]];
  }

  addCustomFiles(context: MusicContext, files: FileList | File[]): AudioTrack[] {
    const added: AudioTrack[] = [];
    const list = Array.from(files);
    for (const file of list) {
      const url = URL.createObjectURL(file);
      const cleanName = file.name.replace(/\.[^/.]+$/, '');
      const track: AudioTrack = {
        id: `custom-${context}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        context,
        title: cleanName,
        url,
        bundled: false,
      };
      this.customTracks[context].push(track);
      added.push(track);
    }
    this.shuffleBagByContext[context] = [];
    if (added.length > 0 && this.playing && this.currentContext === context) {
      this.playCustomTrack(added[0]);
    } else {
      this.emit();
    }
    return added;
  }

  removeCustomTrack(context: MusicContext, id: string) {
    const idx = this.customTracks[context].findIndex((t) => t.id === id);
    if (idx === -1) return;
    const [removed] = this.customTracks[context].splice(idx, 1);
    if (!removed.bundled && removed.url.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(removed.url);
      } catch {
        // ignore
      }
    }
    this.shuffleBagByContext[context] = this.shuffleBagByContext[context].filter(
      (bagId) => bagId !== id
    );
    if (this.activeAudioTrack.id === id) {
      if (this.playing) {
        this.playRandomForContext(this.currentContext);
      } else {
        const pool = this.getAudioPool(this.currentContext);
        if (pool.length > 0) this.activeAudioTrack = pool[0];
      }
    }
    this.emit();
  }

  private clearPendingUnlock() {
    if (this.pendingUnlockCleanup) {
      this.pendingUnlockCleanup();
      this.pendingUnlockCleanup = null;
    }
  }

  private scheduleAutoplayUnlock() {
    if (typeof window === 'undefined' || this.pendingUnlockCleanup) return;
    const onGesture = () => {
      this.clearPendingUnlock();
      if (this.playing && this.customAudioEl) {
        this.customAudioEl.play().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', onGesture, { once: true, capture: true });
    window.addEventListener('keydown', onGesture, { once: true, capture: true });
    this.pendingUnlockCleanup = () => {
      window.removeEventListener('pointerdown', onGesture, true);
      window.removeEventListener('keydown', onGesture, true);
    };
  }

  setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.customAudioEl) {
      this.customAudioEl.volume = this.volume;
    }
  }

  isPlaying(): boolean {
    return this.playing;
  }

  private stopInternal(keepPlayingFlag = false) {
    if (!keepPlayingFlag) this.playing = false;
    this.clearPendingUnlock();
    if (this.customAudioEl) {
      this.customAudioEl.onended = null;
      this.customAudioEl.onerror = null;
      try {
        this.customAudioEl.pause();
        this.customAudioEl.currentTime = 0;
      } catch {
        // ignore
      }
    }
  }

  stop() {
    this.stopInternal(false);
    this.emit();
  }

  /**
   * Switches music category (menu -> calm -> battle -> gameover) and picks
   * the corresponding offline MP3 track (looping single-track categories or
   * shuffling multi-track categories like Battle).
   */
  setContext(context: MusicContext, autoStartIfPlaying = true, forceStart = false) {
    const contextChanged = this.currentContext !== context;
    this.currentContext = context;

    if (forceStart && (!this.playing || contextChanged)) {
      this.playRandomForContext(context);
      return;
    }

    if (!contextChanged) return;

    if (this.playing && autoStartIfPlaying) {
      this.playRandomForContext(context);
    } else {
      const audioPool = this.getAudioPool(context);
      if (audioPool.length > 0) {
        const { chosen } = pickNextFromShuffleBag(
          audioPool,
          [],
          this.lastPlayedIdByContext[context]
        );
        this.activeAudioTrack = chosen;
      }
      this.emit();
    }
  }

  playRandomForContext(context: MusicContext = this.currentContext) {
    this.currentContext = context;
    const audioPool = this.getAudioPool(context);
    if (audioPool.length === 0) return;

    const lastId = this.lastPlayedIdByContext[context];
    const { chosen, nextBag } = pickNextFromShuffleBag(
      audioPool,
      this.shuffleBagByContext[context],
      lastId
    );
    this.shuffleBagByContext[context] = nextBag;
    this.playCustomTrack(chosen);
  }

  playCustomTrack(track: AudioTrack) {
    this.stopInternal(true);
    this.currentContext = track.context;
    this.activeAudioTrack = track;
    this.lastPlayedIdByContext[track.context] = track.id;
    this.playing = true;

    if (typeof window !== 'undefined') {
      if (!this.customAudioEl) {
        this.customAudioEl = new Audio();
        this.customAudioEl.preload = 'auto';
      }
      const audio = this.customAudioEl;
      const poolSize = this.getAudioPool(track.context).length;
      audio.src = track.url;
      audio.volume = this.volume;
      audio.loop = poolSize <= 1;
      audio.currentTime = 0;

      audio.onended = () => {
        if (this.playing && !audio.loop) {
          this.playRandomForContext(this.currentContext);
        }
      };

      audio.onerror = () => {
        // If one file ever fails, advance if there are other tracks in this category
        const pool = this.getAudioPool(this.currentContext);
        if (this.playing && pool.length > 1 && this.activeAudioTrack.id === track.id) {
          this.playRandomForContext(this.currentContext);
        }
      };

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Browser autoplay policy blocked before user gesture — unlock on first tap/key
          if (this.playing) {
            this.scheduleAutoplayUnlock();
          }
        });
      }
    }
    this.emit();
  }

  start(context?: MusicContext) {
    this.playRandomForContext(context ?? this.currentContext);
  }

  next(): ActiveTrackInfo {
    this.playRandomForContext(this.currentContext);
    return this.getActiveTrackInfo();
  }
}

export const synthMusic = new OfflineMusicEngine();
