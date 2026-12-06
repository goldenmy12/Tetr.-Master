import { PIECE_COLORS, PieceType } from './types';

export type MinoSkinId = 'tetrio' | 'glass' | 'flat' | 'neon' | 'pixel' | 'mono';
export type GhostStyleId = 'tetrio' | 'outline' | 'tinted' | 'hidden';
export type GridStyleId = 'lines' | 'dots' | 'none';

export interface CustomizationConfig {
  skin: MinoSkinId;
  colorPreset: string;
  customColorsEnabled: boolean;
  pieceColors: Record<PieceType | 'G', string>;
  ghostStyle: GhostStyleId;
  ghostOpacity: number; // 0.2 .. 0.95
  gridStyle: GridStyleId;
  gridOpacity: number; // 0 .. 0.35
  boardBg: string;
  borderColor: string;
  bevelIntensity: number; // 0 .. 1
}

export interface ColorPreset {
  id: string;
  name: string;
  colors: Record<PieceType | 'G', string>;
}

export const COLOR_PRESETS: ColorPreset[] = [
  {
    id: 'tetrio',
    name: 'TETR.IO Official',
    colors: {
      I: PIECE_COLORS.I.base,
      J: PIECE_COLORS.J.base,
      L: PIECE_COLORS.L.base,
      O: PIECE_COLORS.O.base,
      S: PIECE_COLORS.S.base,
      T: PIECE_COLORS.T.base,
      Z: PIECE_COLORS.Z.base,
      G: PIECE_COLORS.G.base,
    },
  },
  {
    id: 'guideline',
    name: 'Guideline Vibrant',
    colors: {
      I: '#00E5FF',
      J: '#2962FF',
      L: '#FF9100',
      O: '#FFD600',
      S: '#00E676',
      T: '#AA00FF',
      Z: '#FF1744',
      G: '#6B7280',
    },
  },
  {
    id: 'cyber_ice',
    name: 'Cyber Ice',
    colors: {
      I: '#67E8F9',
      J: '#6366F1',
      L: '#38BDF8',
      O: '#E0F2FE',
      S: '#2DD4BF',
      T: '#C084FC',
      Z: '#F43F5E',
      G: '#475569',
    },
  },
  {
    id: 'inferno',
    name: 'Inferno Forge',
    colors: {
      I: '#FDE047',
      J: '#C2410C',
      L: '#FB923C',
      O: '#FACC15',
      S: '#F97316',
      T: '#E11D48',
      Z: '#DC2626',
      G: '#57534E',
    },
  },
  {
    id: 'pastel',
    name: 'Pastel Pop',
    colors: {
      I: '#7DD3FC',
      J: '#93C5FD',
      L: '#FDBA74',
      O: '#FDE68A',
      S: '#86EFAC',
      T: '#D8B4FE',
      Z: '#FDA4AF',
      G: '#94A3B8',
    },
  },
  {
    id: 'colorblind',
    name: 'Colorblind Safe',
    colors: {
      I: '#56B4E9',
      J: '#0072B2',
      L: '#E69F00',
      O: '#F0E442',
      S: '#009E73',
      T: '#CC79A7',
      Z: '#D55E00',
      G: '#737373',
    },
  },
];

export const SKIN_OPTIONS: Array<{
  id: MinoSkinId;
  name: string;
  desc: string;
}> = [
  { id: 'tetrio', name: 'TETR.IO Bevel', desc: 'Duplo chanfro oficial estilo TETR.IO' },
  { id: 'glass', name: 'Crystal Glass', desc: 'Blocos translúcidos com brilho diagonal' },
  { id: 'flat', name: 'Pro Minimal', desc: 'Liso de altíssima leitura para Sprint 40L' },
  { id: 'neon', name: 'Neon Wireframe', desc: 'Núcleo escuro com borda luminosa nítida' },
  { id: 'pixel', name: 'Retro 8-Bit', desc: 'Sombreamento pixelado estilo arcade clássico' },
  { id: 'mono', name: 'Monochrome Pro', desc: 'Escala de cinza de alto contraste + T/I' },
];

export const DEFAULT_CUSTOMIZATION: CustomizationConfig = {
  skin: 'tetrio',
  colorPreset: 'tetrio',
  customColorsEnabled: false,
  pieceColors: { ...COLOR_PRESETS[0].colors },
  ghostStyle: 'tetrio',
  ghostOpacity: 0.85,
  gridStyle: 'lines',
  gridOpacity: 0.06,
  boardBg: '#000000',
  borderColor: '#FFFFFF',
  bevelIntensity: 0.85,
};

const STORAGE_KEY = 'tetrlab_customization_v1';

let activeConfig: CustomizationConfig = loadCustomization();
const listeners = new Set<() => void>();

export function loadCustomization(): CustomizationConfig {
  if (typeof window === 'undefined') {
    return {
      ...DEFAULT_CUSTOMIZATION,
      pieceColors: { ...DEFAULT_CUSTOMIZATION.pieceColors },
    };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_CUSTOMIZATION,
        pieceColors: { ...DEFAULT_CUSTOMIZATION.pieceColors },
      };
    }
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_CUSTOMIZATION,
      ...parsed,
      pieceColors: {
        ...DEFAULT_CUSTOMIZATION.pieceColors,
        ...(parsed?.pieceColors ?? {}),
      },
    };
  } catch {
    return {
      ...DEFAULT_CUSTOMIZATION,
      pieceColors: { ...DEFAULT_CUSTOMIZATION.pieceColors },
    };
  }
}

export function getActiveCustomization(): CustomizationConfig {
  return activeConfig;
}

export function setActiveCustomization(next: CustomizationConfig): CustomizationConfig {
  activeConfig = {
    ...next,
    pieceColors: { ...next.pieceColors },
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(activeConfig));
    } catch {
      // ignore storage quota errors
    }
  }
  listeners.forEach((cb) => cb());
  return activeConfig;
}

export function resetCustomization(): CustomizationConfig {
  return setActiveCustomization({
    ...DEFAULT_CUSTOMIZATION,
    pieceColors: { ...DEFAULT_CUSTOMIZATION.pieceColors },
  });
}

export function subscribeCustomization(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/**
 * Lightens (+amount) or darkens (-amount) a #RRGGBB hex color for dynamic bevel shading.
 */
export function shadeHex(hex: string, amount: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const num = parseInt(clean, 16);
  const r = Math.min(255, Math.max(0, Math.round(((num >> 16) & 255) + 255 * amount)));
  const g = Math.min(255, Math.max(0, Math.round(((num >> 8) & 255) + 255 * amount)));
  const b = Math.min(255, Math.max(0, Math.round((num & 255) + 255 * amount)));
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

export function getPieceBaseColor(piece: PieceType | 'G'): string {
  const cfg = activeConfig;
  if (cfg.skin === 'mono') {
    if (piece === 'T') return '#D4A5FF';
    if (piece === 'I') return '#7FE8C6';
    const monoShades: Record<PieceType | 'G', string> = {
      I: '#7FE8C6',
      J: '#7A7A86',
      L: '#A3A3B0',
      O: '#D4D4DF',
      S: '#B8B8C4',
      T: '#D4A5FF',
      Z: '#8E8E9B',
      G: '#484850',
    };
    return monoShades[piece];
  }
  return cfg.pieceColors[piece] ?? PIECE_COLORS[piece].base;
}
