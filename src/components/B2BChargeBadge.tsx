import React from 'react';

interface B2BChargeBadgeProps {
  /** B2B chain count where 1 = "B2B x1" (2nd consecutive difficult clear) */
  b2bCount: number;
  compact?: boolean;
}

/**
 * Generates an N-pointed starburst SVG polygon path matching the iconic TETR.IO B2B charge gear/star.
 */
function makeStarburstPoints(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  spikes = 12
): string {
  const pts: string[] = [];
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / spikes - Math.PI / 2;
    pts.push(`${(cx + Math.cos(angle) * r).toFixed(1)},${(cy + Math.sin(angle) * r).toFixed(1)}`);
  }
  return pts.join(' ');
}

/**
 * Authentic TETR.IO Escalating B2B Charge Badge modeled directly after the user's attached
 * `200px-Tetrio_b2b_charge.webp` reference:
 * - x1..x3:  Gold text bar
 * - x4..x7:  Teal text + small teal starburst
 * - x8..x11: Neon green + starburst + subtle green circuit trace
 * - x12..x23: Vivid yellow + medium yellow starburst
 * - x24..x49: Fiery orange + large starburst + blazing circuit traces
 * - x50+:    Electric purple + mega starburst + glowing purple circuits
 */
export function B2BChargeBadge({ b2bCount, compact = false }: B2BChargeBadgeProps) {
  if (b2bCount < 1) return null;

  const tier =
    b2bCount >= 50
      ? 6
      : b2bCount >= 24
        ? 5
        : b2bCount >= 12
          ? 4
          : b2bCount >= 8
            ? 3
            : b2bCount >= 4
              ? 2
              : 1;

  const palette = {
    1: { text: '#DFC46A', star: '#DFC46A', glow: 'rgba(223,196,106,0.35)', circuit: 'transparent', starSize: 0 },
    2: { text: '#2DE2C4', star: '#1FA995', glow: 'rgba(45,226,196,0.45)', circuit: 'transparent', starSize: compact ? 24 : 28 },
    3: { text: '#2DF241', star: '#26E538', glow: 'rgba(45,242,65,0.58)', circuit: '#2DF241', starSize: compact ? 28 : 34 },
    4: { text: '#F6E82B', star: '#FAEC1E', glow: 'rgba(250,236,30,0.65)', circuit: 'transparent', starSize: compact ? 36 : 44 },
    5: { text: '#FF6A1A', star: '#FF5E0E', glow: 'rgba(255,106,26,0.78)', circuit: '#FF7B24', starSize: compact ? 52 : 66 },
    6: { text: '#A84DFF', star: '#B45CFF', glow: 'rgba(168,77,255,0.88)', circuit: '#BD6EFF', starSize: compact ? 60 : 76 },
  }[tier];

  const starPoints = makeStarburstPoints(50, 50, 48, 37, 12);

  return (
    <div
      data-testid="b2b-charge-badge"
      data-b2b-tier={tier}
      className="relative w-full flex items-center justify-end overflow-visible select-none"
      style={{
        minHeight: tier >= 5 ? (compact ? 56 : 72) : tier === 4 ? (compact ? 40 : 48) : compact ? 26 : 30,
      }}
    >
      {/* Left-fading dark TETR.IO charge plate flush against right (playfield left wall) */}
      <div
        className="relative w-full flex items-center justify-end gap-1.5 pr-1.5 pl-2 border-r-2 border-white/80"
        style={{
          height: tier >= 5 ? (compact ? 48 : 62) : tier === 4 ? (compact ? 36 : 42) : compact ? 24 : 28,
          background:
            'linear-gradient(90deg, rgba(16,18,22,0.12) 0%, rgba(28,31,38,0.82) 45%, rgba(44,48,58,0.92) 100%)',
          boxShadow: tier >= 3 ? `inset -10px 0 18px ${palette.glow}` : undefined,
        }}
      >
        {/* Circuit board trace lines for Tiers 3, 5, and 6 matching reference image */}
        {palette.circuit !== 'transparent' && (
          <svg
            aria-hidden="true"
            viewBox="0 0 140 70"
            className="pointer-events-none absolute inset-0 w-full h-full opacity-75"
            preserveAspectRatio="none"
          >
            <g stroke={palette.circuit} strokeWidth="2" fill="none">
              <polyline points="55,12 90,12 90,26 116,26" />
              <polyline points="68,54 102,54 102,42 128,42" />
              <polyline points="82,4 82,20 108,20" />
              <polyline points="94,66 94,48 122,48" />
            </g>
            <g fill={palette.circuit}>
              <rect x="53" y="10" width="4" height="4" />
              <rect x="66" y="52" width="4" height="4" />
              <rect x="106" y="18" width="4" height="4" />
            </g>
          </svg>
        )}

        {/* B2B x Label */}
        <span
          className="relative z-10 font-mono font-black tracking-[0.14em] uppercase leading-none"
          style={{
            color: palette.text,
            fontSize: tier >= 5 ? (compact ? 11 : 13) : compact ? 10 : 12,
            textShadow: `0 0 10px ${palette.glow}`,
          }}
        >
          B2B
        </span>
        <span
          className="relative z-10 font-mono font-bold leading-none opacity-85"
          style={{
            color: palette.text,
            fontSize: compact ? 9 : 11,
          }}
        >
          ×
        </span>

        {/* Tier 1: Plain numeric readout; Tier 2+: Escalating Starburst Badge */}
        {tier === 1 ? (
          <span
            className="relative z-10 font-display font-black tabular-nums leading-none"
            style={{
              color: palette.text,
              fontSize: compact ? 13 : 15,
            }}
          >
            {b2bCount}
          </span>
        ) : (
          <div
            className="relative z-10 flex items-center justify-center shrink-0"
            style={{
              width: palette.starSize,
              height: palette.starSize,
              marginRight: tier >= 5 ? -6 : -2,
              filter: `drop-shadow(0 0 ${tier >= 5 ? 12 : 6}px ${palette.glow})`,
            }}
          >
            <svg
              viewBox="0 0 100 100"
              className="absolute inset-0 w-full h-full animate-[spin_18s_linear_infinite]"
              aria-hidden="true"
            >
              <polygon points={starPoints} fill={palette.star} />
            </svg>
            <span
              className="relative z-10 font-display font-black tabular-nums leading-none"
              style={{
                fontSize:
                  tier >= 6
                    ? compact
                      ? 22
                      : 28
                    : tier === 5
                      ? compact
                        ? 19
                        : 24
                      : tier === 4
                        ? compact
                          ? 14
                          : 17
                        : compact
                          ? 11
                          : 13,
                color: tier >= 4 ? '#08090C' : '#0A1014',
                WebkitTextStroke: tier >= 5 ? '1.2px #FFFFFF' : tier === 2 ? '0.6px #8CE5C2' : undefined,
              }}
            >
              {b2bCount}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
