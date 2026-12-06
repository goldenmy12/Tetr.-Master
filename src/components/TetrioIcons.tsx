import React from 'react';

interface IconProps {
  className?: string;
}

/** Sharp chamfered TETR.IO-style icons matching the attached white-on-black geometric HUD */
export function IconSprint40({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M4 3H16L20 7V21H8L4 17V3Z" stroke="currentColor" strokeWidth="2" />
      <path d="M12 7V12L15.5 14" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
    </svg>
  );
}

export function IconBlitz({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M13.5 2L4.5 13.5H11.5L10.5 22L19.5 10.5H12.5L13.5 2Z" fill="currentColor" />
    </svg>
  );
}

export function IconZen({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M3 10L6 7H10L14 17H18L21 14V10L18 7H14L10 17H6L3 14V10Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

export function IconSpins({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      {/* Z-Spin + Rotation chevron icon */}
      <path d="M4 7H12V12H18V17H10V12H4V7Z" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.8" />
      <path d="M17 4H21V8" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
      <path d="M20.5 4.5L16 9" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

export function IconBot({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M4 7L7 4H17L20 7V17L17 20H7L4 17V7Z" stroke="currentColor" strokeWidth="2" />
      <rect x="7.5" y="9.5" width="3.5" height="3.5" fill="currentColor" />
      <rect x="13" y="9.5" width="3.5" height="3.5" fill="currentColor" />
      <path d="M8 16H16" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

export function IconAllClear({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M12 2L15 9L22 12L15 15L12 22L9 15L2 12L9 9L12 2Z" stroke="currentColor" strokeWidth="2" />
      <rect x="10.5" y="10.5" width="3" height="3" fill="currentColor" />
    </svg>
  );
}

export function IconFinesse({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M4 18L10 6L14 14L20 6" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
      <rect x="18" y="16" width="4" height="4" fill="currentColor" />
    </svg>
  );
}

export function IconAnalytics({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="3" y="13" width="4" height="8" stroke="currentColor" strokeWidth="1.8" />
      <rect x="10" y="8" width="4" height="13" fill="currentColor" fillOpacity="0.25" stroke="currentColor" strokeWidth="1.8" />
      <rect x="17" y="3" width="4" height="18" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

export function IconHandling({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M3 6H21M3 12H21M3 18H21" stroke="currentColor" strokeWidth="1.8" />
      <rect x="6" y="3.5" width="4" height="5" fill="#000" stroke="currentColor" strokeWidth="1.8" />
      <rect x="14" y="9.5" width="4" height="5" fill="#000" stroke="currentColor" strokeWidth="1.8" />
      <rect x="9" y="15.5" width="4" height="5" fill="#000" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

export function IconCoach({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M3 5H21V16H14L10 20V16H3V5Z" stroke="currentColor" strokeWidth="2" />
      <rect x="7" y="9" width="2.5" height="2.5" fill="currentColor" />
      <rect x="11" y="9" width="2.5" height="2.5" fill="currentColor" />
      <rect x="15" y="9" width="2.5" height="2.5" fill="currentColor" />
    </svg>
  );
}
