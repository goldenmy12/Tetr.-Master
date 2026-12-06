import React from 'react';
import { soundEngine } from '../game/sound';

export type RibbonTone = 'magenta' | 'indigo' | 'emerald' | 'cobalt' | 'amber' | 'crimson' | 'slate';

const RIBBON_PALETTES: Record<
  RibbonTone,
  {
    bg: string;
    bgHover: string;
    border: string;
    title: string;
    sub: string;
    glyphMain: string;
    glyphAccent: string;
  }
> = {
  magenta: {
    bg: 'rgba(66, 30, 56, 0.88)',
    bgHover: 'rgba(94, 40, 78, 0.96)',
    border: 'rgba(232, 92, 152, 0.42)',
    title: '#FFD4E8',
    sub: '#C892B0',
    glyphMain: '#FF4F87',
    glyphAccent: '#FF92B5',
  },
  indigo: {
    bg: 'rgba(30, 32, 68, 0.88)',
    bgHover: 'rgba(46, 48, 102, 0.96)',
    border: 'rgba(130, 122, 238, 0.42)',
    title: '#DCD8FF',
    sub: '#9E97CE',
    glyphMain: '#7E6FF2',
    glyphAccent: '#B7ADFF',
  },
  emerald: {
    bg: 'rgba(20, 58, 42, 0.88)',
    bgHover: 'rgba(28, 86, 62, 0.96)',
    border: 'rgba(82, 214, 148, 0.42)',
    title: '#BDFFD8',
    sub: '#7EC4A0',
    glyphMain: '#47E37A',
    glyphAccent: '#94F7B4',
  },
  cobalt: {
    bg: 'rgba(24, 42, 74, 0.88)',
    bgHover: 'rgba(34, 62, 110, 0.96)',
    border: 'rgba(88, 156, 255, 0.42)',
    title: '#CBE2FF',
    sub: '#89A9D6',
    glyphMain: '#3896FF',
    glyphAccent: '#86C4FF',
  },
  amber: {
    bg: 'rgba(62, 46, 20, 0.88)',
    bgHover: 'rgba(92, 68, 28, 0.96)',
    border: 'rgba(245, 196, 56, 0.45)',
    title: '#FFF0B8',
    sub: '#CEB475',
    glyphMain: '#F5C438',
    glyphAccent: '#FFE285',
  },
  crimson: {
    bg: 'rgba(68, 24, 30, 0.88)',
    bgHover: 'rgba(102, 34, 42, 0.96)',
    border: 'rgba(244, 82, 98, 0.45)',
    title: '#FFD2D6',
    sub: '#D08B92',
    glyphMain: '#F44D5E',
    glyphAccent: '#FF909C',
  },
  slate: {
    bg: 'rgba(38, 40, 46, 0.9)',
    bgHover: 'rgba(56, 60, 70, 0.96)',
    border: 'rgba(160, 168, 184, 0.34)',
    title: '#E6E9F0',
    sub: '#9AA1B0',
    glyphMain: '#9FA6B5',
    glyphAccent: '#D2D7E2',
  },
};

/**
 * Blocky 5-row pixel-art monogram renderer matching TETR.IO's iconic `MP`, `1P`, `4CH`, `CFG`, `ABT` glyphs.
 */
const PIXEL_FONT: Record<string, string[]> = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '9': ['111', '101', '111', '001', '111'],
  A: ['111', '101', '111', '101', '101'],
  B: ['110', '101', '110', '101', '110'],
  C: ['111', '100', '100', '100', '111'],
  D: ['110', '101', '101', '101', '110'],
  E: ['111', '100', '110', '100', '111'],
  F: ['111', '100', '110', '100', '100'],
  G: ['111', '100', '101', '101', '111'],
  H: ['101', '101', '111', '101', '101'],
  I: ['111', '010', '010', '010', '111'],
  J: ['001', '001', '001', '101', '111'],
  K: ['101', '101', '110', '101', '101'],
  L: ['100', '100', '100', '100', '111'],
  M: ['101', '111', '101', '101', '101'],
  N: ['111', '101', '101', '101', '101'],
  O: ['111', '101', '101', '101', '111'],
  P: ['111', '101', '111', '100', '100'],
  R: ['110', '101', '110', '101', '101'],
  S: ['111', '100', '111', '001', '111'],
  T: ['111', '010', '010', '010', '010'],
  U: ['101', '101', '101', '101', '111'],
  V: ['101', '101', '101', '101', '010'],
  W: ['101', '101', '101', '111', '101'],
  X: ['101', '101', '010', '101', '101'],
  Y: ['101', '101', '010', '010', '010'],
  Z: ['111', '001', '010', '100', '111'],
};

export function PixelMonogram({
  code,
  tone,
  size = 44,
}: {
  code: string;
  tone: RibbonTone;
  size?: number;
}) {
  const pal = RIBBON_PALETTES[tone];
  const chars = code.toUpperCase().slice(0, 3).split('');
  const colsPerChar = 3;
  const gapCols = 1;
  const totalCols = chars.length * colsPerChar + Math.max(0, chars.length - 1) * gapCols;
  const totalRows = 5;
  const cell = 8;
  const svgW = totalCols * cell;
  const svgH = totalRows * cell;

  return (
    <svg
      width={Math.round((svgW / svgH) * size)}
      height={size}
      viewBox={`0 0 ${svgW} ${svgH}`}
      className="shrink-0 block"
      aria-hidden="true"
    >
      {chars.map((ch, cIdx) => {
        const glyph = PIXEL_FONT[ch] ?? PIXEL_FONT['O'];
        const xOff = cIdx * (colsPerChar + gapCols);
        return glyph.map((rowStr, r) =>
          rowStr.split('').map((bit, c) => {
            if (bit !== '1') return null;
            const px = (xOff + c) * cell;
            const py = r * cell;
            const isHighlight = r < 2 || (cIdx % 2 === 1 && r === 2);
            return (
              <g key={`${cIdx}-${r}-${c}`}>
                <rect
                  x={px + 0.5}
                  y={py + 0.5}
                  width={cell - 1}
                  height={cell - 1}
                  fill={isHighlight ? pal.glyphAccent : pal.glyphMain}
                />
                <rect
                  x={px + 0.5}
                  y={py + cell - 2}
                  width={cell - 1}
                  height={1.5}
                  fill="rgba(0,0,0,0.28)"
                />
              </g>
            );
          })
        );
      })}
    </svg>
  );
}

interface TetrioMenuRibbonProps {
  code: string;
  title: string;
  subtitle: string;
  tone: RibbonTone;
  rightMeta?: React.ReactNode;
  active?: boolean;
  compact?: boolean;
  onClick: () => void;
  testId?: string;
}

/**
 * Full-width TETR.IO Horizontal Stacked Menu Ribbon matching `640px-TETR.IO_title.jpg`.
 */
export function TetrioMenuRibbon({
  code,
  title,
  subtitle,
  tone,
  rightMeta,
  active = false,
  compact = false,
  onClick,
  testId,
}: TetrioMenuRibbonProps) {
  const pal = RIBBON_PALETTES[tone];

  return (
    <button
      type="button"
      data-testid={testId}
      onMouseEnter={() => soundEngine.menuHover()}
      onClick={onClick}
      className={`group relative w-full text-left border-y border-l-4 transition-all duration-150 cursor-pointer flex items-center justify-between gap-4 overflow-hidden ${
        compact ? 'px-4 py-3' : 'px-5 sm:px-7 py-3.5 sm:py-4'
      } ${active ? '-translate-x-2 shadow-[0_0_24px_rgba(255,255,255,0.12)]' : 'hover:-translate-x-2'}`}
      style={{
        backgroundColor: active ? pal.bgHover : pal.bg,
        borderTopColor: active ? pal.glyphAccent : pal.border,
        borderRightColor: active ? pal.glyphAccent : pal.border,
        borderBottomColor: active ? pal.glyphAccent : pal.border,
        borderLeftColor: pal.glyphMain,
      }}
    >
      {/* Subtle diagonal highlight sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-200"
        style={{
          background:
            'linear-gradient(90deg, rgba(255,255,255,0.08) 0%, rgba(255,255,255,0.02) 45%, transparent 100%)',
        }}
      />

      <div className="relative z-10 flex items-center gap-4 sm:gap-6 min-w-0">
        <div className="w-[74px] sm:w-[92px] flex items-center justify-start shrink-0">
          <PixelMonogram code={code} tone={tone} size={compact ? 30 : 40} />
        </div>
        <div className="min-w-0">
          <div
            className={`font-display font-black uppercase tracking-[0.06em] leading-none truncate ${
              compact ? 'text-base sm:text-lg' : 'text-xl sm:text-2xl'
            }`}
            style={{ color: pal.title }}
          >
            {title}
          </div>
          <div
            className="text-[10px] sm:text-[11px] font-mono uppercase tracking-[0.12em] mt-1 truncate"
            style={{ color: pal.sub }}
          >
            {subtitle}
          </div>
        </div>
      </div>

      {rightMeta && <div className="relative z-10 shrink-0 flex items-center gap-2">{rightMeta}</div>}
    </button>
  );
}
