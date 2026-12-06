import React, { useEffect, useState } from 'react';

interface StartupIntroProps {
  onComplete: () => void;
}

/**
 * Kinetic TETR.IO-inspired Startup Boot Animation.
 * Plays on fresh app load (~1.85s) and is immediately skippable via click or any keypress.
 */
export function StartupIntro({ onComplete }: StartupIntroProps) {
  const [stage, setStage] = useState<'assemble' | 'flash' | 'exit'>('assemble');

  useEffect(() => {
    const t1 = window.setTimeout(() => setStage('flash'), 950);
    const t2 = window.setTimeout(() => setStage('exit'), 1550);
    const t3 = window.setTimeout(() => onComplete(), 1920);

    const handleSkip = () => onComplete();
    window.addEventListener('keydown', handleSkip, { once: true });

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.removeEventListener('keydown', handleSkip);
    };
  }, [onComplete]);

  return (
    <div
      onClick={onComplete}
      role="button"
      tabIndex={0}
      aria-label="Skip startup animation"
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onComplete();
      }}
      className={`fixed inset-0 z-[100] bg-[#07080d] flex flex-col items-center justify-center overflow-hidden select-none cursor-pointer transition-opacity duration-300 ${
        stage === 'exit' ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Atmospheric Twilight Horizon Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 80% 55% at 50% 65%, rgba(166, 76, 164, 0.22), rgba(82, 189, 147, 0.08) 45%, rgba(7, 8, 13, 0.98) 78%)',
        }}
      />

      {/* Subtle Matrix Grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-25"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)',
          backgroundSize: '36px 36px',
        }}
      />

      {/* Expanding Horizontal Scanlines */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[#52BD93] to-transparent transition-all duration-700 ${
          stage === 'assemble'
            ? 'top-1/2 opacity-90 scale-x-100'
            : 'top-[32%] opacity-0 scale-x-125'
        }`}
      />
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[#D581D3] to-transparent transition-all duration-700 ${
          stage === 'assemble'
            ? 'bottom-1/2 opacity-90 scale-x-100'
            : 'bottom-[32%] opacity-0 scale-x-125'
        }`}
      />

      {/* Center Kinetic Emblem + Wordmark */}
      <div className="relative z-10 flex flex-col items-center gap-6 px-6 text-center">
        {/* Assembling 4-Block Tetromino Crest */}
        <div
          className={`relative w-24 h-20 flex items-center justify-center transition-transform duration-500 ${
            stage === 'flash' ? 'scale-110' : 'scale-100'
          }`}
        >
          <div
            className="grid grid-cols-3 gap-1.5 transition-all duration-500"
            style={{
              filter:
                stage === 'flash'
                  ? 'drop-shadow(0 0 24px rgba(82,189,147,0.85))'
                  : 'drop-shadow(0 0 10px rgba(213,129,211,0.5))',
            }}
          >
            <div className="w-6 h-6 opacity-0" />
            <div
              className="w-6 h-6 border-2 border-[#D581D3] bg-[#A64CA4] transition-transform duration-500"
              style={{
                transform: stage === 'assemble' ? 'translateY(0)' : 'translateY(0)',
                animation: 'intro-drop-top 0.55s cubic-bezier(0.22, 1, 0.36, 1) both',
              }}
            />
            <div className="w-6 h-6 opacity-0" />
            <div
              className="w-6 h-6 border-2 border-[#8CE5C2] bg-[#52BD93]"
              style={{
                animation: 'intro-slide-left 0.55s cubic-bezier(0.22, 1, 0.36, 1) 0.1s both',
              }}
            />
            <div
              className="w-6 h-6 border-2 border-white bg-white"
              style={{
                animation: 'intro-pop-center 0.45s cubic-bezier(0.22, 1, 0.36, 1) 0.18s both',
              }}
            />
            <div
              className="w-6 h-6 border-2 border-[#EAD477] bg-[#C7AD44]"
              style={{
                animation: 'intro-slide-right 0.55s cubic-bezier(0.22, 1, 0.36, 1) 0.1s both',
              }}
            />
          </div>
        </div>

        {/* Wordmark Reveal */}
        <div
          className="space-y-2"
          style={{ animation: 'intro-text-reveal 0.65s cubic-bezier(0.22, 1, 0.36, 1) 0.25s both' }}
        >
          <div className="font-display text-4xl sm:text-6xl font-black tracking-[0.22em] text-white uppercase">
            TETR<span className="text-[#52BD93]">.</span>LAB
          </div>
          <div className="text-[11px] sm:text-xs font-mono uppercase tracking-[0.34em] text-zinc-400">
            SRS+ 180° · 99 ARENA · VINCEHD AI · RANKED C–SS
          </div>
        </div>

        {/* Crisp Loading Progress Bar */}
        <div className="w-64 h-1 bg-zinc-900 border border-zinc-800 overflow-hidden mt-2">
          <div
            className="h-full bg-gradient-to-r from-[#A64CA4] via-[#52BD93] to-[#EAD477]"
            style={{ animation: 'intro-bar-fill 1.55s cubic-bezier(0.22, 1, 0.36, 1) forwards' }}
          />
        </div>

        <div className="text-[10px] font-mono uppercase tracking-[0.24em] text-zinc-500">
          Clique ou pressione qualquer tecla para pular
        </div>
      </div>

      <style>{`
        @keyframes intro-drop-top {
          from { opacity: 0; transform: translateY(-48px) scale(0.7); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes intro-slide-left {
          from { opacity: 0; transform: translateX(-48px) scale(0.7); }
          to { opacity: 1; transform: translateX(0) scale(1); }
        }
        @keyframes intro-slide-right {
          from { opacity: 0; transform: translateX(48px) scale(0.7); }
          to { opacity: 1; transform: translateX(0) scale(1); }
        }
        @keyframes intro-pop-center {
          from { opacity: 0; transform: scale(0.2) rotate(45deg); }
          to { opacity: 1; transform: scale(1) rotate(0deg); }
        }
        @keyframes intro-text-reveal {
          from { opacity: 0; letter-spacing: 0.45em; transform: translateY(10px); }
          to { opacity: 1; letter-spacing: 0.22em; transform: translateY(0); }
        }
        @keyframes intro-bar-fill {
          from { width: 0%; }
          to { width: 100%; }
        }
      `}</style>
    </div>
  );
}
