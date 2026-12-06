import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Music2,
  Pause,
  Play,
  Shuffle,
  SkipForward,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MusicContext } from '../game/types';
import { MUSIC_CONTEXT_LABELS, synthMusic } from '../game/synthMusic';

interface MusicPlayerBarProps {
  activeContext: MusicContext;
}

export function MusicPlayerBar({ activeContext }: MusicPlayerBarProps) {
  const [expanded, setExpanded] = useState(false);
  const [viewContext, setViewContext] = useState<MusicContext>(activeContext);
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState(50);
  const [muted, setMuted] = useState(false);
  const [activeTrackId, setActiveTrackId] = useState(() => synthMusic.getActiveTrackInfo().id);
  const [trackTitle, setTrackTitle] = useState(() => synthMusic.getActiveTrackInfo().title);
  const [customCountVersion, setCustomCountVersion] = useState(0);

  const userPausedRef = useRef(false);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  // Automatically react to game state changes (Tela Inicial / Calm / Batalha / Derrota)
  useEffect(() => {
    setViewContext(activeContext);
    const autoStart = !userPausedRef.current && !mutedRef.current;
    synthMusic.setContext(activeContext, true, autoStart);
  }, [activeContext]);

  // Subscribe to track/state updates from the offline MP3 audio engine
  useEffect(() => {
    const unsub = synthMusic.subscribe((info, playing) => {
      setActiveTrackId(info.id);
      setTrackTitle(info.title);
      setIsPlaying(playing);
    });
    return unsub;
  }, []);

  useEffect(() => {
    const effective = muted ? 0 : volume;
    synthMusic.setVolume(effective / 100);
  }, [volume, muted]);

  useEffect(() => {
    return () => {
      synthMusic.stop();
    };
  }, []);

  const handleTogglePlay = () => {
    if (isPlaying) {
      userPausedRef.current = true;
      synthMusic.stop();
      setIsPlaying(false);
    } else {
      userPausedRef.current = false;
      synthMusic.setVolume(muted ? 0 : volume / 100);
      synthMusic.playRandomForContext(viewContext);
      setIsPlaying(true);
    }
  };

  const handleNextRandom = () => {
    userPausedRef.current = false;
    synthMusic.setVolume(muted ? 0 : volume / 100);
    synthMusic.playRandomForContext(viewContext);
    const info = synthMusic.getActiveTrackInfo();
    setActiveTrackId(info.id);
    setTrackTitle(info.title);
    setIsPlaying(true);
  };

  const ctxMeta = MUSIC_CONTEXT_LABELS[activeContext];
  const viewMeta = MUSIC_CONTEXT_LABELS[viewContext];
  const pool = synthMusic.getTracksForContext(viewContext);
  void customCountVersion;

  return (
    <div className="fixed bottom-3 right-3 z-30 flex flex-col items-end gap-2 select-none">
      {/* Persistent Offline Music Drawer */}
      <div
        aria-label="TETR.IO Adaptive Music Player"
        className={`w-[348px] max-w-[calc(100vw-24px)] bg-[#080a12] border-2 border-white shadow-2xl ${
          expanded ? 'block' : 'hidden'
        }`}
      >
        {/* Header */}
        <div className="px-3.5 py-2.5 border-b border-zinc-800 flex items-center justify-between gap-2 bg-black">
          <div className="flex items-center gap-2 min-w-0">
            <Music2 className="w-4 h-4 shrink-0" style={{ color: viewMeta.accent }} />
            <div className="min-w-0">
              <div className="text-[11px] font-display font-black uppercase tracking-wider text-white truncate">
                OST DINÂMICO · {viewMeta.label}
              </div>
              <div className="text-[10px] font-mono text-zinc-400 truncate">
                {pool.bundled.length + pool.custom.length === 1
                  ? '1 faixa local offline'
                  : `${pool.bundled.length + pool.custom.length} faixas locais offline`}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              setExpanded(false);
            }}
            aria-label="Minimize Music Player"
            className="p-1 border border-zinc-700 text-zinc-300 hover:border-white hover:text-white cursor-pointer"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Adaptive Context Track Selector & Quick Local Upload */}
        <div className="px-3.5 pt-2.5 space-y-2">
          {/* 4 Context Quick Preview Tabs */}
          <div className="grid grid-cols-4 gap-1">
            {(['menu', 'calm', 'battle', 'gameover'] as MusicContext[]).map((ctx) => {
              const m = MUSIC_CONTEXT_LABELS[ctx];
              const active = ctx === viewContext;
              return (
                <button
                  key={ctx}
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    userPausedRef.current = false;
                    setViewContext(ctx);
                    synthMusic.setVolume(muted ? 0 : volume / 100);
                    synthMusic.playRandomForContext(ctx);
                  }}
                  className={`py-1 px-1 text-[9px] font-mono font-bold uppercase border cursor-pointer truncate ${
                    active ? 'text-black border-white' : 'bg-black text-zinc-400 border-zinc-800 hover:border-zinc-500'
                  }`}
                  style={active ? { backgroundColor: m.accent } : undefined}
                >
                  {ctx === 'menu' ? 'MENU' : ctx === 'calm' ? 'CALM' : ctx === 'battle' ? 'BATALHA' : 'DERROTA'}
                </button>
              );
            })}
          </div>

          <div className="space-y-1 max-h-56 overflow-y-auto pr-0.5">
            {pool.bundled.map((t) => {
              const active = activeTrackId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    userPausedRef.current = false;
                    synthMusic.setVolume(muted ? 0 : volume / 100);
                    synthMusic.playCustomTrack(t);
                  }}
                  className={`w-full px-2.5 py-1.5 border text-left flex items-center justify-between gap-2 text-[10px] font-mono cursor-pointer transition-colors ${
                    active
                      ? 'border-white bg-zinc-900 text-white'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-200 hover:border-white'
                  }`}
                  style={active ? { borderLeftWidth: 3, borderLeftColor: viewMeta.accent } : undefined}
                  title={t.artist ? `${t.title} — ${t.artist}` : t.title}
                >
                  <span className="truncate">
                    <span style={{ color: viewMeta.accent }}>{active && isPlaying ? '▶ ' : '♪ '}</span>
                    {t.title}
                    {t.artist ? <span className="text-zinc-500"> · {t.artist}</span> : null}
                  </span>
                  <span className="text-[9px] text-[#52BD93] shrink-0">
                    {t.durationLabel ?? 'MP3'}
                  </span>
                </button>
              );
            })}
            {pool.custom.map((t) => {
              const active = activeTrackId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    userPausedRef.current = false;
                    synthMusic.setVolume(muted ? 0 : volume / 100);
                    synthMusic.playCustomTrack(t);
                  }}
                  className={`w-full px-2.5 py-1.5 border text-left flex items-center justify-between text-[10px] font-mono cursor-pointer ${
                    active
                      ? 'border-white bg-zinc-900 text-white'
                      : 'border-[#52BD93]/60 bg-zinc-950 text-white hover:border-white'
                  }`}
                >
                  <span className="truncate">★ {t.title}</span>
                  <span className="text-[9px] text-[#52BD93] shrink-0">MP3</span>
                </button>
              );
            })}
          </div>

          {/* Quick Local Audio Importer for Selected Context */}
          <label className="w-full py-1.5 px-2.5 border border-dashed border-zinc-700 hover:border-white bg-black/80 text-[10px] font-mono uppercase text-zinc-300 flex items-center justify-center gap-1.5 cursor-pointer">
            <Upload className="w-3 h-3 text-[#52BD93]" />
            <span>Adicionar MP3/OGG para {viewMeta.label}</span>
            <input
              type="file"
              accept="audio/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  userPausedRef.current = false;
                  synthMusic.addCustomFiles(viewContext, e.target.files);
                  setCustomCountVersion((v) => v + 1);
                }
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {/* Transport & Volume */}
        <div className="p-3.5 space-y-2">
          <div className="text-[11px] font-mono text-zinc-200 truncate" title={trackTitle}>
            {isPlaying ? '▶ ' : '⏸ '}
            {trackTitle}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label={isPlaying ? 'Pause Music' : 'Play Music'}
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleTogglePlay();
                }}
                className="px-3 py-1.5 bg-white text-black hover:bg-[#52BD93] font-mono font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5 fill-current" />
                    <span>PAUSE</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>PLAY</span>
                  </>
                )}
              </button>
              <button
                type="button"
                aria-label="Next Random Track"
                title="Próxima música aleatória"
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleNextRandom();
                }}
                className="p-1.5 border border-zinc-700 text-zinc-200 hover:border-white hover:text-white cursor-pointer inline-flex items-center gap-1 text-[10px] font-mono"
              >
                <Shuffle className="w-3 h-3 text-[#52BD93]" />
                <SkipForward className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label={muted ? 'Unmute Music' : 'Mute Music'}
                onClick={(e) => {
                  e.currentTarget.blur();
                  setMuted((m) => !m);
                }}
                className="p-1 text-zinc-300 hover:text-white cursor-pointer"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="w-3.5 h-3.5 text-zinc-500" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-[#52BD93]" />
                )}
              </button>
              <input
                type="range"
                aria-label="Music Volume"
                min={0}
                max={100}
                value={muted ? 0 : volume}
                onChange={(e) => {
                  setMuted(false);
                  setVolume(Number(e.target.value));
                }}
                className="w-16 accent-[#52BD93] cursor-pointer"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Compact Floating Music Bar */}
      <div className="flex items-center bg-black border border-zinc-600 shadow-lg">
        <button
          type="button"
          aria-label={isPlaying ? 'Pause OST Music' : 'Play OST Music'}
          onClick={(e) => {
            e.currentTarget.blur();
            handleTogglePlay();
          }}
          className="px-2.5 py-1.5 bg-white text-black hover:bg-[#52BD93] transition-colors cursor-pointer flex items-center"
        >
          {isPlaying ? (
            <Pause className="w-3.5 h-3.5 fill-current" />
          ) : (
            <Play className="w-3.5 h-3.5 fill-current" />
          )}
        </button>
        <button
          type="button"
          aria-label="Open TETR.IO OST Music Player"
          onClick={(e) => {
            e.currentTarget.blur();
            setExpanded((v) => !v);
          }}
          className="px-2.5 py-1.5 flex items-center gap-2 text-[11px] font-mono text-zinc-200 hover:text-white cursor-pointer max-w-[235px]"
        >
          <span
            className="text-[9px] font-bold uppercase px-1 border shrink-0"
            style={{ color: ctxMeta.accent, borderColor: ctxMeta.accent }}
          >
            {activeContext === 'menu'
              ? 'MENU'
              : activeContext === 'calm'
                ? 'CALM'
                : activeContext === 'battle'
                  ? 'BATALHA'
                  : 'DERROTA'}
          </span>
          <span className="truncate">{isPlaying ? trackTitle : `OST · ${ctxMeta.label}`}</span>
          {expanded ? (
            <ChevronDown className="w-3 h-3 text-zinc-400 shrink-0" />
          ) : (
            <ChevronUp className="w-3 h-3 text-zinc-400 shrink-0" />
          )}
        </button>
      </div>
    </div>
  );
}
