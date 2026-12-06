import React, { useState } from 'react';
import { ArrowLeft, ChevronRight, Crown, Play, Sparkles } from 'lucide-react';
import { GameMode, KeyBindings, RoyaleDifficulty, RunRecord } from '../game/types';
import { computeCareerRank, RANK_META } from '../game/ranking';
import { ROYALE_DIFFICULTIES } from '../game/royale99';
import { soundEngine } from '../game/sound';
import { formatKeyCode } from './SettingsModal';
import { TetrioMenuRibbon } from './TetrioRibbon';

interface TitleScreenProps {
  selectedMode: GameMode;
  onSelectMode: (mode: GameMode) => void;
  onStart: (mode: GameMode) => void;
  onOpenSettings: () => void;
  onOpenSpinsGuide: () => void;
  onOpenCustomize: () => void;
  onOpenRankings: () => void;
  bestSprintMs: number | null;
  bestBlitzScore: number | null;
  history: RunRecord[];
  royaleDifficulty: RoyaleDifficulty;
  onChangeRoyaleDifficulty: (diff: RoyaleDifficulty) => void;
  keybindings: KeyBindings;
  settingsOpen?: boolean;
}

type MenuView = 'home' | 'solo' | 'multiplayer';

export function TitleScreen({
  onSelectMode,
  onStart,
  onOpenSettings,
  onOpenSpinsGuide,
  onOpenCustomize,
  onOpenRankings,
  bestSprintMs,
  bestBlitzScore,
  history,
  royaleDifficulty,
  onChangeRoyaleDifficulty,
  keybindings,
}: TitleScreenProps) {
  const [view, setView] = useState<MenuView>('home');
  const career = computeCareerRank(history);
  const rankMeta = RANK_META[career.rank];

  const launchMode = (mode: GameMode) => {
    onSelectMode(mode);
    onStart(mode);
  };

  return (
    <main className="relative min-h-screen w-full bg-[#07080d] text-white overflow-hidden flex flex-col justify-between select-none">
      {/* Atmospheric TETR.IO Twilight Horizon & Mountain Silhouette Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 90% 60% at 18% 72%, rgba(180, 78, 44, 0.34), rgba(72, 34, 68, 0.24) 40%, rgba(10, 12, 20, 0.96) 76%), linear-gradient(180deg, #0b0e18 0%, #111322 45%, #1d1420 78%, #07080d 100%)',
        }}
      />
      {/* Mountain ridge + pine skyline silhouette matching TETR.IO Title aesthetic */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 420"
        preserveAspectRatio="none"
        className="pointer-events-none absolute bottom-0 left-0 right-0 w-full h-[46vh] opacity-90"
      >
        <path
          d="M0,190 L140,145 L320,210 L510,165 L730,235 L980,175 L1220,215 L1440,150 L1440,420 L0,420 Z"
          fill="rgba(14, 12, 22, 0.65)"
        />
        <path
          d="M0,260 L110,245 L240,295 L420,250 L640,315 L860,265 L1120,295 L1340,240 L1440,270 L1440,420 L0,420 Z"
          fill="rgba(8, 9, 14, 0.92)"
        />
        <path
          d="M0,340 L60,320 L90,345 L150,310 L210,350 L310,330 L380,355 L520,335 L650,360 L820,330 L960,355 L1140,325 L1290,350 L1440,320 L1440,420 L0,420 Z"
          fill="#05060a"
        />
      </svg>

      {/* Subtle Matrix Grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.05) 1px, transparent 1px)',
          backgroundSize: '44px 44px',
        }}
      />

      {/* TOP TETR.IO BAR (HOME breadcrumb on left + Career Rank Profile Plate on right) */}
      <header className="relative z-20 h-14 px-4 sm:px-6 bg-black/75 border-b border-zinc-800/90 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-display text-sm sm:text-base font-black uppercase tracking-[0.2em] text-zinc-200">
            HOME
          </span>
          {view !== 'home' && (
            <>
              <ChevronRight className="w-4 h-4 text-zinc-600 shrink-0" />
              <span className="font-display text-sm sm:text-base font-black uppercase tracking-[0.16em] text-[#52BD93]">
                {view === 'solo' ? 'SOLO' : 'MULTIPLAYER'}
              </span>
            </>
          )}
          <span className="hidden md:inline-block ml-3 text-[10px] font-mono uppercase tracking-[0.18em] text-zinc-500">
            SRS+ 180° · ALL-SPINS · 99 CPU ARENA
          </span>
        </div>

        {/* Top-Right Player Career Rank Profile Plate (matching TETR.IO title corner!) */}
        <button
          type="button"
          onClick={() => {
            soundEngine.menuClick();
            onOpenRankings();
          }}
          data-testid="title-rank-plate"
          className="flex items-center gap-3 px-3 py-1.5 bg-[#0e1018] border border-zinc-700/90 hover:border-white transition-colors cursor-pointer shrink-0"
        >
          <div className="text-right leading-tight">
            <div className="flex items-center justify-end gap-1.5">
              <span className="text-[11px] font-display font-black uppercase tracking-wider text-white">
                TETR.LAB PLAYER
              </span>
            </div>
            <div className="text-[10px] font-mono tabular-nums text-zinc-400">
              {career.tr.toLocaleString()} TR · {career.totalGames} JOGOS
            </div>
          </div>
          <div
            className="w-10 h-9 flex items-center justify-center font-display font-black text-base tracking-tight border-2 shrink-0"
            style={{
              color: rankMeta.color,
              backgroundColor: rankMeta.bg,
              borderColor: rankMeta.border,
              boxShadow: `0 0 14px ${rankMeta.glow}`,
            }}
          >
            {career.rank}
          </div>
        </button>
      </header>

      {/* CENTER STACKED RIBBON MENU STAGE */}
      <div className="relative z-10 flex-1 w-full flex flex-col justify-center py-5 sm:py-6">
        {/* Top Row: Left BACK button + Center Featured Notice Banner (matching reference image!) */}
        <div className="w-full max-w-[1360px] mx-auto px-4 sm:px-6 mb-4 flex items-center justify-between gap-4">
          <div className="w-24 sm:w-32 shrink-0">
            {view !== 'home' ? (
              <button
                type="button"
                data-testid="menu-back-btn"
                onClick={() => {
                  soundEngine.menuBack();
                  setView('home');
                }}
                className="inline-flex items-center gap-2 px-4 py-2 bg-black/80 border border-zinc-700 hover:border-white text-xs font-display font-black uppercase tracking-[0.18em] text-zinc-200 hover:text-white transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>BACK</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => launchMode('sprint40')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-black/75 border border-zinc-700 hover:border-[#52BD93] text-[11px] font-display font-black uppercase tracking-[0.16em] text-zinc-300 hover:text-[#52BD93] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>QUICK 40L</span>
              </button>
            )}
          </div>

          {/* Dashed amber TETR.IO highlight callout banner */}
          <div className="flex-1 max-w-3xl border border-dashed border-[#EAD477]/75 bg-black/55 px-4 py-2 text-center">
            <div className="inline-flex items-center gap-2 text-[10px] sm:text-[11px] font-mono uppercase tracking-[0.14em] text-[#EAD477]">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>
                RANK ATUAL: <strong>{career.rank}</strong> ({rankMeta.title.toUpperCase()})
                {career.nextRank
                  ? ` · ${career.progressPct}% PARA ${career.nextRank}`
                  : ' · TOPO DO RANKING SS ALCANÇADO!'}
                {bestSprintMs !== null ? ` · 40L PB ${(bestSprintMs / 1000).toFixed(2)}s` : ''}
                {bestBlitzScore !== null ? ` · BLITZ PB ${bestBlitzScore.toLocaleString()}` : ''}
              </span>
            </div>
          </div>

          <div className="hidden sm:block w-32 shrink-0" />
        </div>

        {/* Right-Aligned Horizontal Stacked Menu Ribbons (EXACT TETR.IO layout!) */}
        <div className="w-full pl-6 sm:pl-24 lg:pl-44 pr-0 space-y-2.5">
          {view === 'home' && (
            <>
              <TetrioMenuRibbon
                testId="ribbon-multiplayer"
                code="MP"
                title="MULTIPLAYER"
                subtitle="MODO 99 VS 98 CPUS COM DIFICULDADE AJUSTÁVEL · DUELO VS BOT VINCEHD"
                tone="magenta"
                onClick={() => {
                  soundEngine.menuConfirm();
                  setView('multiplayer');
                }}
                rightMeta={
                  <span className="hidden sm:inline-block px-2.5 py-1 text-[10px] font-mono font-bold uppercase tracking-wider bg-black/50 border border-[#FF4F87]/50 text-[#FFD4E8]">
                    99 + VS BOT
                  </span>
                }
              />

              <TetrioMenuRibbon
                testId="ribbon-solo"
                code="1P"
                title="SOLO"
                subtitle="40 LINES SPRINT · BLITZ 2:00 · ZEN INFINITO · ALL CLEAR · FINESSE 2-STEP"
                tone="indigo"
                onClick={() => {
                  soundEngine.menuConfirm();
                  setView('solo');
                }}
                rightMeta={
                  bestSprintMs !== null ? (
                    <span className="hidden sm:inline-block text-xs font-mono tabular-nums text-[#DCD8FF]">
                      PB {(bestSprintMs / 1000).toFixed(2)}s
                    </span>
                  ) : null
                }
              />

              <div className="relative flex items-stretch">
                <div className="flex-1 min-w-0">
                  <TetrioMenuRibbon
                    testId="ribbon-dojo"
                    code="DJ"
                    title="DOJO FOUR.LOL & SPINS"
                    subtitle="TREINE TKI-3, DT CANNON, SDPC, ALL CLEAR E SPINS DE Z / S / I / L / J / 180°"
                    tone="emerald"
                    onClick={() => launchMode('spins')}
                    rightMeta={
                      <span className="hidden sm:inline-block pr-24 text-[10px] font-mono uppercase text-[#BDFFD8]/85">
                        17 DRILLS
                      </span>
                    }
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.menuClick();
                    onOpenSpinsGuide();
                  }}
                  className="absolute right-4 top-1/2 -translate-y-1/2 z-20 px-2.5 py-1 bg-black/75 border border-[#47E37A]/60 text-[10px] font-mono uppercase text-[#BDFFD8] hover:bg-[#47E37A] hover:text-black transition-colors cursor-pointer"
                >
                  VER GUIA
                </button>
              </div>

              <TetrioMenuRibbon
                testId="ribbon-rankings"
                code="RK"
                title="RANKINGS & ANALYTICS"
                subtitle="CLASSIFICAÇÃO DAS PARTIDAS DE C ATÉ SS · HEATMAPS 10×20 · GRÁFICOS PPS & FINESSE"
                tone="amber"
                onClick={() => {
                  soundEngine.menuConfirm();
                  onOpenRankings();
                }}
                rightMeta={
                  <span
                    className="px-2.5 py-1 font-display font-black text-sm border"
                    style={{
                      color: rankMeta.color,
                      backgroundColor: 'rgba(0,0,0,0.55)',
                      borderColor: rankMeta.border,
                    }}
                  >
                    RANK {career.rank}
                  </span>
                }
              />

              <TetrioMenuRibbon
                testId="ribbon-config"
                code="CFG"
                title="CONFIG"
                subtitle="HANDLING (DAS / ARR / SDF) · CONTROLES 180° · ÁUDIO & MÚSICAS · GRAVIDADE"
                tone="cobalt"
                onClick={() => {
                  soundEngine.menuConfirm();
                  onOpenSettings();
                }}
              />

              <TetrioMenuRibbon
                testId="ribbon-customize"
                code="CUS"
                title="CUSTOMIZAR PEÇAS"
                subtitle="SKINS DE MINOS, PALETAS DE CORES, GHOST PIECE, GRADE & COR DO TABULEIRO"
                tone="slate"
                onClick={() => {
                  soundEngine.menuConfirm();
                  onOpenCustomize();
                }}
              />
            </>
          )}

          {view === 'multiplayer' && (
            <>
              {/* Mode 99 Ribbon + Adjustable CPU Difficulty Selector */}
              <div className="space-y-2">
                <TetrioMenuRibbon
                  testId="ribbon-mode-99"
                  code="99"
                  title="MODO 99 · BATTLE ROYALE CPU"
                  subtitle={`ENFRENTE 98 CPUS EM TEMPO REAL · DIFICULDADE ${ROYALE_DIFFICULTIES[royaleDifficulty].label} · ALVOS & BADGES K.O.`}
                  tone="magenta"
                  onClick={() => launchMode('royale99')}
                  rightMeta={
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white text-black font-display font-black text-xs uppercase tracking-wider">
                      <Crown className="w-3.5 h-3.5" />
                      JOGAR 99
                    </span>
                  }
                />

                {/* Inline Difficulty Ribbon Strip for Mode 99 */}
                <div className="bg-black/75 border-y border-l-4 border-[#FF4F87]/70 px-5 py-2.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-300">
                    DIFICULDADE DOS 98 CPUS:{' '}
                    <span style={{ color: ROYALE_DIFFICULTIES[royaleDifficulty].accent }}>
                      {ROYALE_DIFFICULTIES[royaleDifficulty].subtitle}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(['easy', 'normal', 'hard', 'pro', 'extreme'] as RoyaleDifficulty[]).map((diff) => {
                      const cfg = ROYALE_DIFFICULTIES[diff];
                      const active = royaleDifficulty === diff;
                      return (
                        <button
                          key={diff}
                          type="button"
                          data-testid={`royale-diff-${diff}`}
                          onClick={() => {
                            soundEngine.menuClick();
                            onChangeRoyaleDifficulty(diff);
                          }}
                          className={`px-2.5 py-1 text-[10px] font-mono font-bold uppercase tracking-wider border cursor-pointer transition-colors ${
                            active
                              ? 'text-black border-white'
                              : 'bg-black/60 text-zinc-300 border-zinc-700 hover:border-white'
                          }`}
                          style={active ? { backgroundColor: cfg.accent } : undefined}
                        >
                          {cfg.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <TetrioMenuRibbon
                testId="ribbon-mode-bot"
                code="BOT"
                title="VS BOT · VINCEHD AI"
                subtitle="DUELO 1V1 OU MODO ESTUDO CONTRA BOT CUSTOMIZÁVEL (0.5 A 6.0 PPS · 2-PLY T-SPINS)"
                tone="indigo"
                onClick={() => launchMode('bot')}
                rightMeta={
                  <span className="px-3 py-1.5 bg-white text-black font-display font-black text-xs uppercase tracking-wider">
                    DESAFIAR
                  </span>
                }
              />
            </>
          )}

          {view === 'solo' && (
            <>
              <TetrioMenuRibbon
                testId="ribbon-mode-sprint40"
                code="40L"
                title="40 LINES"
                subtitle="LIMPE 40 LINHAS NO MENOR TEMPO POSSÍVEL COM CRONÔMETRO EM MS E RANK C–SS"
                tone="amber"
                onClick={() => launchMode('sprint40')}
                rightMeta={
                  bestSprintMs !== null ? (
                    <span className="text-xs font-mono font-bold text-[#FFF0B8] tabular-nums">
                      PB {(bestSprintMs / 1000).toFixed(2)}s
                    </span>
                  ) : null
                }
              />
              <TetrioMenuRibbon
                testId="ribbon-mode-blitz"
                code="BLZ"
                title="BLITZ"
                subtitle="2 MINUTOS DE PONTUAÇÃO MÁXIMA COM GRAVIDADE CRESCENTE, B2B CHARGE E T-SPINS"
                tone="crimson"
                onClick={() => launchMode('blitz')}
                rightMeta={
                  bestBlitzScore !== null ? (
                    <span className="text-xs font-mono font-bold text-[#FFD2D6] tabular-nums">
                      PB {bestBlitzScore.toLocaleString()}
                    </span>
                  ) : null
                }
              />
              <TetrioMenuRibbon
                testId="ribbon-mode-zen"
                code="ZEN"
                title="ZEN"
                subtitle="TREINO INFINITO SEM GAME OVER, UNDO ILIMITADO E GRAVIDADE CUSTOMIZÁVEL"
                tone="indigo"
                onClick={() => launchMode('zen')}
              />
              <TetrioMenuRibbon
                testId="ribbon-mode-allclear"
                code="PC"
                title="ALL CLEAR"
                subtitle="ENCADEIE PERFECT CLEARS COM PARIDADE, CELLS MOD 4 E SOLVER EM TEMPO REAL"
                tone="emerald"
                onClick={() => launchMode('allclear')}
              />
              <TetrioMenuRibbon
                testId="ribbon-mode-finesse"
                code="FIN"
                title="FINESSE DRILL"
                subtitle="DOMINE 2-STEP FINESSE COM ROTAÇÃO 180° E RESET ESTRITO EM FALHAS"
                tone="cobalt"
                onClick={() => launchMode('finesse')}
              />
            </>
          )}
        </div>
      </div>

      {/* BOTTOM TETR.IO FOOTER BAR */}
      <footer className="relative z-20 px-4 sm:px-6 lg:pr-80 py-2.5 bg-black/80 border-t border-zinc-800/90 flex flex-wrap items-center justify-between gap-3 text-[10px] sm:text-[11px] font-mono text-zinc-400">
        <div className="flex items-center gap-3">
          <span className="font-display font-black text-white tracking-[0.16em]">TETR.LAB</span>
          <span className="text-zinc-600">|</span>
          <span>WELCOME TO TETR.LAB!</span>
        </div>
        <div className="truncate">
          {formatKeyCode(keybindings.moveLeft)}/{formatKeyCode(keybindings.moveRight)} MOVER ·{' '}
          {formatKeyCode(keybindings.rotateCCW)} CCW · {formatKeyCode(keybindings.rotateCW)} CW ·{' '}
          {formatKeyCode(keybindings.rotate180)} 180° · {formatKeyCode(keybindings.hardDrop)} DROP ·{' '}
          {formatKeyCode(keybindings.hold)} HOLD · {formatKeyCode(keybindings.restart)} RESTART
        </div>
      </footer>
    </main>
  );
}
