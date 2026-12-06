import React, { useEffect, useState } from 'react';
import { ArrowLeft, Music2, RotateCcw, Trash2, Upload, Volume2 } from 'lucide-react';
import {
  DEFAULT_KEYBINDINGS,
  HandlingConfig,
  KeyAction,
  MusicContext,
} from '../game/types';
import { soundEngine } from '../game/sound';
import { MUSIC_CONTEXT_LABELS, synthMusic } from '../game/synthMusic';
import { TetrioMenuRibbon } from './TetrioRibbon';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  config: HandlingConfig;
  onChange: (next: HandlingConfig) => void;
}

type ConfigSection = 'handling' | 'controls' | 'audio' | 'gravity';

const GRAVITY_PRESETS = [
  { label: '0G (Zero)', value: 0 },
  { label: '0.02G (Sprint)', value: 0.02 },
  { label: '0.1G (Steady)', value: 0.1 },
  { label: '0.5G (Fast)', value: 0.5 },
  { label: '1G (Master)', value: 1 },
  { label: '5G (Sonic)', value: 5 },
  { label: '20G (Instant)', value: 20 },
];

const HANDLING_PRESETS = [
  {
    name: 'TETR.IO Default',
    desc: 'DAS 133ms · ARR 10ms · SDF 20x',
    das: 133,
    arr: 10,
    sdf: 20,
  },
  {
    name: 'S+ Competitive',
    desc: 'DAS 110ms · ARR 0ms · SDF ∞',
    das: 110,
    arr: 0,
    sdf: 41,
  },
  {
    name: 'X-Rank Pro',
    desc: 'DAS 85ms · ARR 0ms · SDF ∞',
    das: 85,
    arr: 0,
    sdf: 41,
  },
];

const KEY_ACTION_LABELS: Array<{ action: KeyAction; label: string; highlight?: boolean }> = [
  { action: 'moveLeft', label: 'Mover Esquerda' },
  { action: 'moveRight', label: 'Mover Direita' },
  { action: 'softDrop', label: 'Soft Drop' },
  { action: 'hardDrop', label: 'Hard Drop' },
  { action: 'rotateCW', label: 'Girar Horário (90°)' },
  { action: 'rotateCCW', label: 'Girar Anti-Horário (270°)' },
  { action: 'rotate180', label: 'Girar 180° (SRS+)', highlight: true },
  { action: 'hold', label: 'Hold Piece' },
  { action: 'restart', label: 'Reinício Rápido' },
];

export function formatKeyCode(code: string): string {
  if (code === 'Space') return 'SPACE';
  if (code === 'ArrowLeft') return '←';
  if (code === 'ArrowRight') return '→';
  if (code === 'ArrowUp') return '↑';
  if (code === 'ArrowDown') return '↓';
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'SHIFT';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'CTRL';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code.toUpperCase();
}

export function SettingsModal({ open, onClose, config, onChange }: SettingsModalProps) {
  const [activeSection, setActiveSection] = useState<ConfigSection>('handling');
  const [rebindingAction, setRebindingAction] = useState<KeyAction | null>(null);
  const [musicVersion, setMusicVersion] = useState(0);

  useEffect(() => {
    if (!open) {
      setRebindingAction(null);
      return;
    }
    if (!rebindingAction) return;

    const handleCapture = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setRebindingAction(null);
        return;
      }
      const nextBindings = { ...config.keybindings, [rebindingAction]: e.code };
      onChange({ ...config, keybindings: nextBindings });
      setRebindingAction(null);
      soundEngine.menuConfirm();
    };

    window.addEventListener('keydown', handleCapture, true);
    return () => window.removeEventListener('keydown', handleCapture, true);
  }, [open, rebindingAction, config, onChange]);

  if (!open) return null;

  const update = (patch: Partial<HandlingConfig>) => {
    onChange({ ...config, ...patch });
  };

  const selectSection = (sec: ConfigSection) => {
    soundEngine.menuClick();
    setActiveSection(sec);
  };

  // Used to force refresh custom music lists after upload/delete
  void musicVersion;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#07080d]/95 flex flex-col overflow-hidden select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Configurações TETR.IO — Handling, Controles, Áudio e Gravidade"
    >
      {/* Atmospheric Twilight Gradient matching Title Screen */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 80% 50% at 15% 80%, rgba(56, 150, 255, 0.16), rgba(130, 82, 180, 0.12) 45%, transparent 78%)',
        }}
      />

      {/* TETR.IO Top Header Bar */}
      <header className="relative z-10 h-14 px-4 sm:px-6 bg-black/85 border-b border-zinc-800 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onMouseEnter={() => soundEngine.menuHover()}
            onClick={() => {
              soundEngine.menuBack();
              onClose();
            }}
            data-testid="settings-back-btn"
            className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-black border border-zinc-700 hover:border-white text-xs font-display font-black uppercase tracking-[0.16em] text-zinc-200 hover:text-white cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>BACK</span>
          </button>
          <h2 className="font-display text-base sm:text-lg font-black uppercase tracking-[0.18em] text-[#CBE2FF]">
            CONFIG · SETTINGS
          </h2>
        </div>

        <button
          type="button"
          onMouseEnter={() => soundEngine.menuHover()}
          onClick={() => {
            soundEngine.menuConfirm();
            onClose();
          }}
          className="px-5 py-1.5 bg-white text-black hover:bg-[#52BD93] font-display font-black text-xs uppercase tracking-[0.16em] cursor-pointer transition-colors"
        >
          SALVAR &amp; VOLTAR
        </button>
      </header>

      {/* Main Split: Left/Top Stacked TETR.IO Ribbons + Right/Bottom Active Panel */}
      <div className="relative z-10 flex-1 overflow-y-auto px-4 sm:px-8 py-6">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Authentic TETR.IO Stacked Category Ribbons */}
          <div className="lg:col-span-5 space-y-2.5">
            <TetrioMenuRibbon
              code="HND"
              title="HANDLING"
              subtitle={`DAS ${config.das}MS · ARR ${config.arr === 0 ? '0MS' : `${config.arr}MS`} · SDF ${config.sdf >= 41 ? '∞' : `${config.sdf}X`}`}
              tone="cobalt"
              compact
              active={activeSection === 'handling'}
              onClick={() => selectSection('handling')}
              testId="cfg-ribbon-handling"
            />
            <TetrioMenuRibbon
              code="KEY"
              title="CONTROLES"
              subtitle={`180° [${formatKeyCode(config.keybindings.rotate180)}] · DROP [${formatKeyCode(config.keybindings.hardDrop)}] · HOLD [${formatKeyCode(config.keybindings.hold)}]`}
              tone="indigo"
              compact
              active={activeSection === 'controls'}
              onClick={() => selectSection('controls')}
              testId="cfg-ribbon-controls"
            />
            <TetrioMenuRibbon
              code="AUD"
              title="ÁUDIO & MÚSICAS"
              subtitle={`184 SFX (.OGG) · VOL ${config.soundEnabled ? `${Math.round(config.masterVolume * 100)}%` : 'MUDO'} · MÚSICAS OFFLINE`}
              tone="magenta"
              compact
              active={activeSection === 'audio'}
              onClick={() => selectSection('audio')}
              testId="cfg-ribbon-audio"
            />
            <TetrioMenuRibbon
              code="GRV"
              title="GRAVIDADE & ASSISTS"
              subtitle={`${config.gravityG}G · LOCK ${config.lockDelayMs}MS · GHOST · AI HINT`}
              tone="emerald"
              compact
              active={activeSection === 'gravity'}
              onClick={() => selectSection('gravity')}
              testId="cfg-ribbon-gravity"
            />
          </div>

          {/* Right Column: Active Section Configuration Drawer */}
          <div className="lg:col-span-7 bg-[#0c0f18]/95 border border-zinc-700/90 border-t-4 border-t-[#3896FF] p-5 sm:p-6 space-y-6">
            {activeSection === 'handling' && (
              <section className="space-y-5">
                <div>
                  <h3 className="font-display text-lg font-black uppercase tracking-wider text-[#CBE2FF]">
                    CALIBRAÇÃO DE HANDLING (DAS / ARR / SDF)
                  </h3>
                  <p className="text-xs font-mono text-zinc-400 mt-1">
                    Ajuste a resposta lateral e de queda exatamente como no TETR.IO competitivo.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {HANDLING_PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => {
                        soundEngine.menuClick();
                        update({ das: preset.das, arr: preset.arr, sdf: preset.sdf });
                      }}
                      className="text-left p-3 bg-black/75 border border-zinc-700 hover:border-[#3896FF] transition-colors cursor-pointer"
                    >
                      <div className="text-xs font-display font-bold uppercase text-white">
                        {preset.name}
                      </div>
                      <div className="text-[10px] font-mono text-zinc-400 mt-1">{preset.desc}</div>
                    </button>
                  ))}
                </div>

                <div className="space-y-4">
                  <div className="p-3.5 bg-black/60 border border-zinc-800">
                    <label
                      htmlFor="das-slider"
                      className="flex items-center justify-between text-xs font-mono text-zinc-200 mb-2"
                    >
                      <span>DAS (DELAYED AUTO SHIFT)</span>
                      <span className="text-[#EAD477] font-bold tabular-nums">{config.das} ms</span>
                    </label>
                    <input
                      id="das-slider"
                      type="range"
                      min={50}
                      max={250}
                      step={1}
                      value={config.das}
                      onChange={(e) => update({ das: Number(e.target.value) })}
                      className="w-full accent-[#EAD477] cursor-pointer"
                    />
                  </div>

                  <div className="p-3.5 bg-black/60 border border-zinc-800">
                    <label
                      htmlFor="arr-slider"
                      className="flex items-center justify-between text-xs font-mono text-zinc-200 mb-2"
                    >
                      <span>ARR (AUTO REPEAT RATE)</span>
                      <span className="text-[#3896FF] font-bold tabular-nums">
                        {config.arr === 0 ? '0 ms (INSTANTÂNEO)' : `${config.arr} ms`}
                      </span>
                    </label>
                    <input
                      id="arr-slider"
                      type="range"
                      min={0}
                      max={50}
                      step={1}
                      value={config.arr}
                      onChange={(e) => update({ arr: Number(e.target.value) })}
                      className="w-full accent-[#3896FF] cursor-pointer"
                    />
                  </div>

                  <div className="p-3.5 bg-black/60 border border-zinc-800">
                    <label
                      htmlFor="sdf-slider"
                      className="flex items-center justify-between text-xs font-mono text-zinc-200 mb-2"
                    >
                      <span>SDF (SOFT DROP FACTOR)</span>
                      <span className="text-[#52BD93] font-bold tabular-nums">
                        {config.sdf >= 41 ? '∞ (INSTANTÂNEO)' : `${config.sdf}×`}
                      </span>
                    </label>
                    <input
                      id="sdf-slider"
                      type="range"
                      min={5}
                      max={41}
                      step={1}
                      value={config.sdf}
                      onChange={(e) => update({ sdf: Number(e.target.value) })}
                      className="w-full accent-[#52BD93] cursor-pointer"
                    />
                  </div>
                </div>
              </section>
            )}

            {activeSection === 'controls' && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-lg font-black uppercase tracking-wider text-[#DCD8FF]">
                      CONTROLES REMAPEÁVEIS (SRS+ 180°)
                    </h3>
                    <p className="text-xs font-mono text-zinc-400 mt-0.5">
                      Clique em qualquer ação e pressione a nova tecla (Shift também funciona para Hold).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.menuClick();
                      update({ keybindings: { ...DEFAULT_KEYBINDINGS } });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-black border border-zinc-700 hover:border-white text-xs font-mono uppercase text-zinc-200 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Padrão
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  {KEY_ACTION_LABELS.map(({ action, label, highlight }) => {
                    const isListening = rebindingAction === action;
                    const currentCode = config.keybindings[action];
                    return (
                      <button
                        key={action}
                        type="button"
                        onClick={() => setRebindingAction(isListening ? null : action)}
                        aria-label={`Rebind ${label}, currently ${formatKeyCode(currentCode)}`}
                        className={`flex items-center justify-between gap-2 px-3.5 py-3 border transition-colors cursor-pointer ${
                          isListening
                            ? 'bg-[#EAD477]/20 border-[#EAD477] text-[#FFF0B8]'
                            : 'bg-black/75 border-zinc-800 hover:border-[#7E6FF2] text-zinc-200'
                        }`}
                      >
                        <span className="font-mono uppercase truncate">{label}</span>
                        <span
                          className={`px-2 py-0.5 font-mono font-bold border shrink-0 ${
                            isListening
                              ? 'border-[#EAD477] text-[#EAD477]'
                              : highlight
                                ? 'border-[#EAD477]/60 text-[#EAD477] bg-[#EAD477]/10'
                                : 'border-zinc-700 text-[#B7ADFF] bg-zinc-900'
                          }`}
                        >
                          {isListening ? 'TECLE...' : formatKeyCode(currentCode)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {activeSection === 'audio' && (
              <section className="space-y-5">
                <div>
                  <h3 className="font-display text-lg font-black uppercase tracking-wider text-[#FFD4E8] flex items-center gap-2">
                    <Volume2 className="w-5 h-5 text-[#FF4F87]" />
                    EFEITOS SONOROS &amp; MÚSICAS ALEATÓRIAS POR MODO
                  </h3>
                  <p className="text-xs font-mono text-zinc-400 mt-1">
                    As músicas trocam automaticamente e tocam aleatoriamente em Tela Inicial, Calm, Batalha e Derrota. Você também pode importar seus próprios arquivos MP3/OGG/WAV abaixo!
                  </p>
                </div>

                {/* Official .ogg SFX Pack & Volume */}
                <div className="p-4 bg-black/70 border border-zinc-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-mono uppercase text-zinc-200">
                        SFX OFICIAIS (.OGG · 184 ARQUIVOS)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !config.soundEnabled;
                        soundEngine.setEnabled(next);
                        update({ soundEnabled: next });
                        if (next) soundEngine.volumeBlip();
                      }}
                      className={`px-3 py-1 text-[10px] font-mono font-bold uppercase border cursor-pointer ${
                        config.soundEnabled
                          ? 'bg-white text-black border-white'
                          : 'bg-black text-zinc-400 border-zinc-700'
                      }`}
                    >
                      {config.soundEnabled ? 'SFX ATIVADOS' : 'SFX MUDO'}
                    </button>
                  </div>

                  <div className="flex items-center gap-3">
                    <label htmlFor="master-volume-slider" className="text-xs font-mono text-zinc-400 shrink-0">
                      VOLUME SFX
                    </label>
                    <input
                      id="master-volume-slider"
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={Math.round(config.masterVolume * 100)}
                      onChange={(e) => {
                        const vol = Number(e.target.value) / 100;
                        soundEngine.setEnabled(vol > 0);
                        soundEngine.setMasterVolume(vol);
                        update({ masterVolume: vol, soundEnabled: vol > 0 });
                        if (vol > 0) soundEngine.volumeBlip();
                      }}
                      className="flex-1 accent-[#FF4F87] cursor-pointer"
                    />
                    <span className="text-xs font-mono text-[#FFD4E8] w-10 text-right tabular-nums">
                      {config.soundEnabled ? `${Math.round(config.masterVolume * 100)}%` : 'OFF'}
                    </span>
                    <button
                      type="button"
                      onClick={() => soundEngine.lineClear(2, true, 3, 2, false)}
                      className="px-3 py-1 border border-zinc-600 text-[10px] font-mono uppercase text-white hover:border-white cursor-pointer"
                    >
                      TESTAR
                    </button>
                  </div>

                  {/* Finesse Fault Audio Feedback Toggle */}
                  <label className="flex items-center justify-between gap-3 pt-2 border-t border-zinc-800/90 cursor-pointer">
                    <div>
                      <div className="text-xs font-mono uppercase text-zinc-200">
                        SOM DE FALHA DE FINESSE (FINESSEFAULT.OGG)
                      </div>
                      <div className="text-[10px] font-mono text-zinc-400">
                        Toca finessefault.ogg sempre que uma peça usar mais movimentos que o ótimo.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={config.finesseFaultSfx}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        update({ finesseFaultSfx: checked });
                        if (checked) soundEngine.finesseFault();
                        else soundEngine.menuClick();
                      }}
                      className="accent-[#FF4F87] w-4 h-4 cursor-pointer shrink-0"
                    />
                  </label>
                </div>

                {/* Per-Context Random Playlist & Local Audio Upload */}
                <div className="space-y-2.5">
                  <div className="text-xs font-mono uppercase tracking-wider text-zinc-300 flex items-center gap-2">
                    <Music2 className="w-4 h-4 text-[#52BD93]" />
                    <span>PLAYLISTS DINÂMICAS (TOCA ALEATORIAMENTE EM CADA ESTADO)</span>
                  </div>

                  {(['menu', 'calm', 'battle', 'gameover'] as MusicContext[]).map((ctx) => {
                    const meta = MUSIC_CONTEXT_LABELS[ctx];
                    const pool = synthMusic.getTracksForContext(ctx);
                    return (
                      <div
                        key={ctx}
                        className="p-3 bg-black/70 border border-zinc-800 space-y-2"
                        style={{ borderLeftWidth: 3, borderLeftColor: meta.accent }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div
                              className="text-xs font-display font-black uppercase tracking-wider"
                              style={{ color: meta.accent }}
                            >
                              {meta.label}
                            </div>
                            <div className="text-[10px] font-mono text-zinc-400">
                              {meta.desc} ·{' '}
                              {pool.bundled.length === 1
                                ? '1 MP3 offline'
                                : `${pool.bundled.length} MP3 offline`}
                              {pool.custom.length > 0 ? ` + ${pool.custom.length} extra` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                synthMusic.playRandomForContext(ctx);
                                setMusicVersion((v) => v + 1);
                              }}
                              className="px-2.5 py-1 border border-zinc-700 hover:border-white text-[10px] font-mono uppercase text-zinc-200 cursor-pointer"
                            >
                              {pool.bundled.length + pool.custom.length > 1 ? 'TOCAR ALEATÓRIA' : 'TOCAR'}
                            </button>
                            <label className="inline-flex items-center gap-1 px-2.5 py-1 bg-white text-black hover:bg-[#52BD93] text-[10px] font-mono font-bold uppercase cursor-pointer">
                              <Upload className="w-3 h-3" />
                              <span>IMPORTAR MP3</span>
                              <input
                                type="file"
                                accept="audio/*"
                                multiple
                                className="hidden"
                                onChange={(e) => {
                                  if (e.target.files && e.target.files.length > 0) {
                                    synthMusic.addCustomFiles(ctx, e.target.files);
                                    setMusicVersion((v) => v + 1);
                                  }
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          </div>
                        </div>

                        {pool.bundled.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1 max-h-36 overflow-y-auto pr-0.5">
                            {pool.bundled.map((track) => {
                              const isCurrent =
                                synthMusic.getActiveTrackInfo().id === track.id && synthMusic.isPlaying();
                              return (
                                <button
                                  key={track.id}
                                  type="button"
                                  onClick={() => {
                                    synthMusic.playCustomTrack(track);
                                    setMusicVersion((v) => v + 1);
                                  }}
                                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 border text-[10px] font-mono cursor-pointer transition-colors ${
                                    isCurrent
                                      ? 'bg-zinc-900 border-white text-white'
                                      : 'bg-zinc-950 border-zinc-700 text-zinc-200 hover:border-white'
                                  }`}
                                  style={
                                    isCurrent
                                      ? { borderColor: meta.accent }
                                      : undefined
                                  }
                                  title={`${track.title}${track.artist ? ` — ${track.artist}` : ''} (MP3 Offline)`}
                                >
                                  <span style={{ color: meta.accent }}>{isCurrent ? '▶' : '♪'}</span>
                                  <span className="truncate max-w-[180px]">{track.title}</span>
                                  <span className="text-[9px] text-[#52BD93] uppercase">OFFLINE</span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {pool.custom.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {pool.custom.map((track) => (
                              <span
                                key={track.id}
                                className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-zinc-900 border border-zinc-700 text-[10px] font-mono text-zinc-200"
                              >
                                <span className="truncate max-w-[160px]">{track.title}</span>
                                <button
                                  type="button"
                                  aria-label={`Remover ${track.title}`}
                                  onClick={() => {
                                    synthMusic.removeCustomTrack(ctx, track.id);
                                    setMusicVersion((v) => v + 1);
                                  }}
                                  className="text-zinc-400 hover:text-rose-400 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {activeSection === 'gravity' && (
              <section className="space-y-5">
                <div>
                  <h3 className="font-display text-lg font-black uppercase tracking-wider text-[#BDFFD8]">
                    GRAVIDADE CUSTOMIZÁVEL &amp; ASSISTÊNCIAS DE TREINO
                  </h3>
                  <p className="text-xs font-mono text-zinc-400 mt-1">
                    Pratique de 0G até 20G instantâneo e configure Lock Delay + Ghost + AI Hint.
                  </p>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-zinc-300">GRAVIDADE ATUAL</span>
                    <span className="text-[#47E37A] font-bold">
                      {config.gravityG === 0
                        ? '0G (Sem Queda)'
                        : config.gravityG >= 20
                          ? '20G (Chão Instantâneo)'
                          : `${config.gravityG}G`}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {GRAVITY_PRESETS.map((preset) => {
                      const active = Math.abs(config.gravityG - preset.value) < 0.001;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            soundEngine.menuClick();
                            update({ gravityG: preset.value });
                          }}
                          className={`px-3 py-1.5 text-xs font-mono border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#47E37A] text-black border-[#47E37A] font-bold'
                              : 'bg-black/75 text-zinc-300 border-zinc-700 hover:border-white'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="p-3.5 bg-black/60 border border-zinc-800">
                  <label
                    htmlFor="lock-delay-slider"
                    className="flex items-center justify-between text-xs font-mono text-zinc-200 mb-2"
                  >
                    <span>LOCK DELAY (LIMITE DE 15 RESETS)</span>
                    <span className="text-[#EAD477] font-bold tabular-nums">{config.lockDelayMs} ms</span>
                  </label>
                  <input
                    id="lock-delay-slider"
                    type="range"
                    min={250}
                    max={1500}
                    step={50}
                    value={config.lockDelayMs}
                    onChange={(e) => update({ lockDelayMs: Number(e.target.value) })}
                    className="w-full accent-[#47E37A] cursor-pointer"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {[
                    {
                      key: 'finesseFaultSfx' as const,
                      label: 'Som de Falha de Finesse',
                      desc: 'Avisa com finessefault.ogg ao usar movimentos extras.',
                    },
                    {
                      key: 'finesseResetOnFault' as const,
                      label: 'Strict Finesse (Reset em Falha)',
                      desc: 'No modo Finesse, reinicia a peça se usar mais teclas que o ótimo.',
                    },
                    {
                      key: 'showGhost' as const,
                      label: 'Peça Fantasma (Ghost Piece)',
                      desc: 'Mostra onde a peça vai pousar na matriz 10×20.',
                    },
                    {
                      key: 'showMoveHint' as const,
                      label: 'Silhueta do Coach IA [H]',
                      desc: 'Destaca o melhor posicionamento em tempo real.',
                    },
                    {
                      key: 'showHeatmapOverlay' as const,
                      label: 'Overlay de Heatmap [M]',
                      desc: 'Colore as células mais ocupadas direto no tabuleiro.',
                    },
                  ].map((toggle) => (
                    <label
                      key={toggle.key}
                      className="flex items-start gap-3 p-3 bg-black/70 border border-zinc-800 hover:border-zinc-500 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={config[toggle.key]}
                        onChange={(e) => update({ [toggle.key]: e.target.checked })}
                        className="mt-1 accent-[#47E37A] w-4 h-4 cursor-pointer"
                      />
                      <div>
                        <div className="text-xs font-display font-bold uppercase text-white">
                          {toggle.label}
                        </div>
                        <div className="text-[11px] font-mono text-zinc-400 mt-0.5">
                          {toggle.desc}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
