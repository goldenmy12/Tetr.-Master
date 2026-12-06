import React from 'react';

interface BrandEmblemProps {
  size?: 'sm' | 'lg';
}

/** Sharp chamfered TETR.IO-inspired emblem with authentic beveled mino colors */
export function BrandEmblem({ size = 'sm' }: BrandEmblemProps) {
  const isLg = size === 'lg';
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <svg
        width={isLg ? 38 : 28}
        height={isLg ? 38 : 28}
        viewBox="0 0 36 36"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Sharp chamfered TETR.IO outer white-bordered frame */}
        <path
          d="M2 2H34V28L28 34H2V2Z"
          fill="#000000"
          stroke="#FFFFFF"
          strokeWidth="2"
        />
        {/* T-piece in authentic TETR.IO orchid purple + I-bar mint accent */}
        <rect x="7" y="8" width="7" height="7" fill="#A64CA4" stroke="#D581D3" strokeWidth="1" />
        <rect x="14.5" y="8" width="7" height="7" fill="#A64CA4" stroke="#D581D3" strokeWidth="1" />
        <rect x="22" y="8" width="7" height="7" fill="#A64CA4" stroke="#D581D3" strokeWidth="1" />
        <rect x="14.5" y="15.5" width="7" height="7" fill="#A64CA4" stroke="#D581D3" strokeWidth="1" />
        <rect x="7" y="25" width="17" height="3.5" fill="#52BD93" />
      </svg>
      <div
        className={`font-display font-black uppercase tracking-tight leading-none inline-flex items-baseline ${
          isLg ? 'text-3xl sm:text-4xl' : 'text-lg'
        }`}
      >
        <span className="text-white">TETR</span>
        <span className="text-[#52BD93]">.LAB</span>
      </div>
    </div>
  );
}
