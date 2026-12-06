import { PieceType } from './types';
import {
  getActiveCustomization,
  getPieceBaseColor,
  MinoSkinId,
  shadeHex,
} from './customization';

export const MINO_SPRITESHEET_URL =
  '/assets/aistudio/87277716-1bb9c080-c4e3-11ea-8205-1756a99cd699__1__653da28a.png';

export type AtlasTileKey =
  | PieceType
  | 'G'
  | 'HOLD_LOCKED'
  | 'SOLID'
  | 'GHOST'
  | 'TOPOUT_X';

// Exact 256x256 pixel coordinates measured from the user's attached 1614x558 TETR.IO spritesheet
export const MINO_TILE_RECTS: Record<
  AtlasTileKey,
  { sx: number; sy: number; sw: number; sh: number }
> = {
  Z: { sx: 14, sy: 16, sw: 256, sh: 256 },
  L: { sx: 278, sy: 16, sw: 256, sh: 256 },
  O: { sx: 542, sy: 16, sw: 256, sh: 256 },
  S: { sx: 806, sy: 16, sw: 256, sh: 256 },
  I: { sx: 1070, sy: 16, sw: 256, sh: 256 },
  J: { sx: 1334, sy: 16, sw: 256, sh: 256 },
  T: { sx: 14, sy: 280, sw: 256, sh: 256 },
  GHOST: { sx: 278, sy: 280, sw: 256, sh: 256 },
  HOLD_LOCKED: { sx: 542, sy: 280, sw: 256, sh: 256 },
  G: { sx: 806, sy: 280, sw: 256, sh: 256 },
  SOLID: { sx: 1070, sy: 280, sw: 256, sh: 256 },
  TOPOUT_X: { sx: 1334, sy: 280, sw: 256, sh: 256 },
};

let atlasImg: HTMLImageElement | null = null;
let atlasLoaded = false;
let topoutXCanvas: HTMLCanvasElement | null = null;
const listeners = new Set<() => void>();

function buildProcessedSprites(img: HTMLImageElement) {
  if (typeof document === 'undefined') return;
  try {
    const xr = MINO_TILE_RECTS.TOPOUT_X;
    const xc = document.createElement('canvas');
    xc.width = 128;
    xc.height = 128;
    const xctx = xc.getContext('2d');
    if (xctx) {
      xctx.drawImage(img, xr.sx, xr.sy, xr.sw, xr.sh, 0, 0, 128, 128);
      const id = xctx.getImageData(0, 0, 128, 128);
      const d = id.data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] > 238 && d[i + 1] > 238 && d[i + 2] > 238) {
          d[i + 3] = 0;
        }
      }
      xctx.putImageData(id, 0, 0);
      topoutXCanvas = xc;
    }
  } catch {
    // Headless fallback handled cleanly
  }
}

export function ensureMinoAtlasLoaded(onLoad?: () => void): boolean {
  if (onLoad) {
    if (atlasLoaded) {
      onLoad();
    } else {
      listeners.add(onLoad);
    }
  }
  if (atlasImg || typeof Image === 'undefined') return atlasLoaded;

  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    atlasLoaded = true;
    buildProcessedSprites(img);
    listeners.forEach((cb) => cb());
    listeners.clear();
  };
  img.src = MINO_SPRITESHEET_URL;
  atlasImg = img;
  return atlasLoaded;
}

function drawStyledBlock(
  ctx: CanvasRenderingContext2D,
  skin: MinoSkinId,
  base: string,
  dx: number,
  dy: number,
  size: number,
  bevelIntensity: number
) {
  const light = shadeHex(base, 0.24 * bevelIntensity + 0.04);
  const dark = shadeHex(base, -(0.28 * bevelIntensity + 0.06));

  if (skin === 'flat') {
    ctx.fillStyle = base;
    ctx.fillRect(dx + 0.5, dy + 0.5, size - 1, size - 1);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(dx + 0.5, dy + 0.5, size - 1, size - 1);
    return;
  }

  if (skin === 'neon') {
    ctx.fillStyle = '#050508';
    ctx.fillRect(dx + 0.5, dy + 0.5, size - 1, size - 1);
    ctx.fillStyle = base;
    ctx.globalAlpha *= 0.16;
    ctx.fillRect(dx + 2, dy + 2, size - 4, size - 4);
    ctx.globalAlpha /= 0.16;
    ctx.strokeStyle = base;
    ctx.lineWidth = Math.max(1.6, size * 0.09);
    ctx.strokeRect(dx + 1.5, dy + 1.5, size - 3, size - 3);
    const dot = Math.max(2, size * 0.14);
    ctx.fillStyle = light;
    ctx.fillRect(dx + size * 0.5 - dot / 2, dy + size * 0.5 - dot / 2, dot, dot);
    return;
  }

  if (skin === 'glass') {
    const grad = ctx.createLinearGradient(dx, dy, dx + size, dy + size);
    grad.addColorStop(0, light);
    grad.addColorStop(0.45, base);
    grad.addColorStop(1, dark);
    ctx.fillStyle = grad;
    ctx.fillRect(dx + 0.5, dy + 0.5, size - 1, size - 1);

    // Glossy diagonal specular reflection
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.beginPath();
    ctx.moveTo(dx + 1, dy + 1);
    ctx.lineTo(dx + size - 1, dy + 1);
    ctx.lineTo(dx + 1, dy + size * 0.58);
    ctx.closePath();
    ctx.fill();

    // Inner glass frame
    const inset = Math.max(3, size * 0.18);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 1;
    ctx.strokeRect(dx + inset, dy + inset, size - inset * 2, size - inset * 2);
    return;
  }

  if (skin === 'pixel') {
    const px = Math.max(2, Math.floor(size / 6));
    ctx.fillStyle = base;
    ctx.fillRect(dx, dy, size, size);
    // Top/left pixel highlight
    ctx.fillStyle = light;
    ctx.fillRect(dx, dy, size - px, px);
    ctx.fillRect(dx, dy, px, size - px);
    // Bottom/right pixel shadow
    ctx.fillStyle = dark;
    ctx.fillRect(dx + px, dy + size - px, size - px, px);
    ctx.fillRect(dx + size - px, dy + px, px, size - px);
    // Arcade white corner glint
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fillRect(dx + px, dy + px, px, px);
    return;
  }

  // Default & 'tetrio' / 'mono': authentic TETR.IO double-bevel square geometry!
  ctx.fillStyle = base;
  ctx.fillRect(dx, dy, size, size);

  const b = Math.max(2, size * 0.14);
  ctx.fillStyle = light;
  ctx.beginPath();
  ctx.moveTo(dx, dy);
  ctx.lineTo(dx + size, dy);
  ctx.lineTo(dx + size - b, dy + b);
  ctx.lineTo(dx + b, dy + b);
  ctx.lineTo(dx + b, dy + size - b);
  ctx.lineTo(dx, dy + size);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.moveTo(dx + size, dy);
  ctx.lineTo(dx + size, dy + size);
  ctx.lineTo(dx, dy + size);
  ctx.lineTo(dx + b, dy + size - b);
  ctx.lineTo(dx + size - b, dy + size - b);
  ctx.lineTo(dx + size - b, dy + b);
  ctx.closePath();
  ctx.fill();

  const inset = size * 0.22;
  const innerSize = size - inset * 2;
  ctx.fillStyle = base;
  ctx.fillRect(dx + inset, dy + inset, innerSize, innerSize);
  ctx.strokeStyle = dark;
  ctx.lineWidth = 1;
  ctx.strokeRect(dx + inset + 0.5, dy + inset + 0.5, innerSize - 1, innerSize - 1);
  ctx.strokeStyle = light;
  ctx.beginPath();
  ctx.moveTo(dx + inset + 1, dy + inset + innerSize - 1);
  ctx.lineTo(dx + inset + 1, dy + inset + 1);
  ctx.lineTo(dx + inset + innerSize - 1, dy + inset + 1);
  ctx.stroke();
}

/**
 * Draws a TETR.IO mino honoring the user's active Piece Customization skin & palette.
 * In default TETR.IO mode, renders directly from the user's attached beveled spritesheet.
 */
export function drawTetrioMino(
  ctx: CanvasRenderingContext2D,
  tile: AtlasTileKey,
  dx: number,
  dy: number,
  size: number,
  alpha = 1,
  ghostTintPiece?: PieceType
): void {
  ensureMinoAtlasLoaded();
  const cfg = getActiveCustomization();
  ctx.save();
  ctx.globalAlpha = alpha;

  if (tile === 'TOPOUT_X') {
    if (atlasLoaded && topoutXCanvas) {
      ctx.drawImage(topoutXCanvas, dx, dy, size, size);
    } else {
      ctx.strokeStyle = 'rgba(244, 160, 160, 0.85)';
      ctx.lineWidth = Math.max(2, size * 0.16);
      const m = size * 0.2;
      ctx.beginPath();
      ctx.moveTo(dx + m, dy + m);
      ctx.lineTo(dx + size - m, dy + size - m);
      ctx.moveTo(dx + size - m, dy + m);
      ctx.lineTo(dx + m, dy + size - m);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (tile === 'GHOST') {
    if (cfg.ghostStyle === 'hidden') {
      ctx.restore();
      return;
    }
    const gAlpha = alpha * cfg.ghostOpacity;
    const tint = ghostTintPiece ? getPieceBaseColor(ghostTintPiece) : '#FFFFFF';
    const brightTint = ghostTintPiece ? shadeHex(tint, 0.22) : '#FFFFFF';

    if (cfg.ghostStyle === 'tinted') {
      ctx.fillStyle = tint;
      ctx.globalAlpha = gAlpha * 0.28;
      ctx.fillRect(dx + 1, dy + 1, size - 2, size - 2);
      ctx.globalAlpha = gAlpha * 0.88;
      ctx.strokeStyle = brightTint;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(dx + 1.5, dy + 1.5, size - 3, size - 3);
    } else if (cfg.ghostStyle === 'outline') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.globalAlpha = gAlpha;
      ctx.fillRect(dx + 1, dy + 1, size - 2, size - 2);
      ctx.strokeStyle = brightTint;
      ctx.lineWidth = 1.75;
      ctx.strokeRect(dx + 1.5, dy + 1.5, size - 3, size - 3);
    } else {
      // Authentic TETR.IO Ghost: subtle dark translucent interior + tinted inner veil + crisp bright colored outline
      ctx.globalAlpha = gAlpha * 0.55;
      ctx.fillStyle = '#08080C';
      ctx.fillRect(dx + 1, dy + 1, size - 2, size - 2);

      ctx.globalAlpha = gAlpha * 0.18;
      ctx.fillStyle = tint;
      ctx.fillRect(dx + 1, dy + 1, size - 2, size - 2);

      ctx.globalAlpha = gAlpha * 0.92;
      ctx.strokeStyle = brightTint;
      ctx.lineWidth = 1.65;
      ctx.strokeRect(dx + 1.25, dy + 1.25, size - 2.5, size - 2.5);

      const inset = Math.max(4, Math.round(size * 0.24));
      ctx.globalAlpha = gAlpha * 0.24;
      ctx.strokeStyle = brightTint;
      ctx.lineWidth = 1;
      ctx.strokeRect(dx + inset, dy + inset, size - inset * 2, size - inset * 2);
    }
    ctx.restore();
    return;
  }

  // Use the exact attached TETR.IO spritesheet when using default TETR.IO skin & default colors
  const useOfficialSprite =
    atlasLoaded &&
    atlasImg &&
    ((cfg.skin === 'tetrio' && !cfg.customColorsEnabled) ||
      tile === 'HOLD_LOCKED' ||
      tile === 'SOLID');

  if (useOfficialSprite && atlasImg) {
    const r = MINO_TILE_RECTS[tile];
    ctx.drawImage(atlasImg, r.sx + 2, r.sy + 2, r.sw - 4, r.sh - 4, dx, dy, size, size);
    ctx.restore();
    return;
  }

  const baseColor =
    tile === 'HOLD_LOCKED'
      ? '#2D2D31'
      : tile === 'SOLID'
        ? '#242428'
        : getPieceBaseColor(tile);

  drawStyledBlock(ctx, cfg.skin, baseColor, dx, dy, size, cfg.bevelIntensity);
  ctx.restore();
}
