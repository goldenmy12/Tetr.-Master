import React, { useEffect, useRef } from 'react';
import { PieceType } from '../game/types';
import { PIECE_SHAPES } from '../game/srs';
import { drawTetrioMino, ensureMinoAtlasLoaded } from '../game/minoAtlas';
import { subscribeCustomization } from '../game/customization';

interface MiniPiecePreviewProps {
  type: PieceType | null;
  cellSize?: number;
  dimmed?: boolean;
}

/**
 * Renders Hold / Next pieces using the exact beveled TETR.IO mino spritesheet
 * (and switches to the authentic dark charcoal HOLD_LOCKED tile when Hold is spent, just like Image 1).
 */
export function MiniPiecePreview({
  type,
  cellSize = 18,
  dimmed = false,
}: MiniPiecePreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const draw = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const boxW = cellSize * 4 + 4;
      const boxH = cellSize * 2.2 + 4;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.ceil(boxW * dpr);
      canvas.height = Math.ceil(boxH * dpr);
      canvas.style.width = `${boxW}px`;
      canvas.style.height = `${boxH}px`;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, boxW, boxH);

      if (!type) return;

      const shape = PIECE_SHAPES[type][0];
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const [x, y] of shape) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }

      const pieceW = (maxX - minX + 1) * cellSize;
      const pieceH = (maxY - minY + 1) * cellSize;
      const offsetX = Math.round((boxW - pieceW) / 2);
      const offsetY = Math.round((boxH - pieceH) / 2);

      const tileKey = dimmed ? 'HOLD_LOCKED' : type;
      for (const [x, y] of shape) {
        drawTetrioMino(
          ctx,
          tileKey,
          offsetX + (x - minX) * cellSize,
          offsetY + (y - minY) * cellSize,
          cellSize,
          dimmed ? 0.9 : 1
        );
      }
    };

    draw();
    ensureMinoAtlasLoaded(draw);
    const unsub = subscribeCustomization(draw);
    return () => unsub();
  }, [type, cellSize, dimmed]);

  if (!type) {
    return (
      <div
        className="flex items-center justify-center text-zinc-700 font-mono text-xs select-none"
        style={{ width: cellSize * 4 + 4, height: cellSize * 2.2 + 4 }}
      >
        —
      </div>
    );
  }

  return <canvas ref={canvasRef} className="block select-none" aria-label={`${type} piece`} />;
}
