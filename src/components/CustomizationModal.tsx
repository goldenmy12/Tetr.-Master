import React, { useEffect, useRef, useState } from 'react';
import { Palette, RotateCcw, X } from 'lucide-react';
import { PIECE_TYPES, PieceType } from '../game/types';
import {
  COLOR_PRESETS,
  CustomizationConfig,
  getActiveCustomization,
  GhostStyleId,
  GridStyleId,
  resetCustomization,
  setActiveCustomization,
  SKIN_OPTIONS,
} from '../game/customization';
import { drawTetrioMino, ensureMinoAtlasLoaded } from '../game/minoAtlas';

interface CustomizationModalProps {
  open: boolean;
  onClose: () => void;
}

const PREVIEW_GRID: string[] = [
  '..........',
  '....T.....',
  '...TTT....',
  '..........',
  '.SS...ZZ..',
  'SS..J..ZZ.',
  'OO..J.LLII',
  'OO.JJ.LLII',
  'GGGGGGGG.G',
];

const BOARD_BG_SWATCHES = [
  { label: 'Pitch Black', hex: '#000000' },
  { label: 'Obsidian', hex: '#08090D' },
  { label: 'Midnight', hex: '#060A14' },
  { label: 'Deep Emerald', hex: '#040C0A' },
];

const BORDER_SWATCHES = [
  { label: 'TETR.IO White', hex: '#FFFFFF' },
  { label: 'Emerald', hex: '#52BD93' },
  { label: 'Gold', hex: '#EAD477' },
  { label: 'Violet', hex: '#A64CA4' },
  { label: 'Crimson', hex: '#C24346' },
];

function LiveCustomizationPreview({ config }: { config: CustomizationConfig }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const draw = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const cell = 28;
      const cols = 10;
      const rows = PREVIEW_GRID.length;
      const w = cols * cell;
      const h = rows * cell;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      ctx.fillStyle = config.boardBg;
      ctx.fillRect(0, 0, w, h);

      // Grid preview
      if (config.gridStyle === 'lines' && config.gridOpacity > 0.005) {
        ctx.strokeStyle = `rgba(255,255,255,${config.gridOpacity})`;
        ctx.lineWidth = 1;
        for (let c = 1; c < cols; c++) {
          ctx.beginPath();
          ctx.moveTo(c * cell + 0.5, 0);
          ctx.lineTo(c * cell + 0.5, h);
          ctx.stroke();
        }
        for (let r = 1; r < rows; r++) {
          ctx.beginPath();
          ctx.moveTo(0, r * cell + 0.5);
          ctx.lineTo(w, r * cell + 0.5);
          ctx.stroke();
        }
      } else if (config.gridStyle === 'dots' && config.gridOpacity > 0.005) {
        ctx.fillStyle = `rgba(255,255,255,${Math.min(0.6, config.gridOpacity * 2.2)})`;
        for (let c = 1; c < cols; c++) {
          for (let r = 1; r < rows; r++) {
            ctx.fillRect(c * cell - 0.5, r * cell - 0.5, 2, 2);
          }
        }
      }

      // Ghost preview of T piece on row 4-5
      const ghostCells = [
        { x: 4, y: 4 },
        { x: 3, y: 5 },
        { x: 4, y: 5 },
        { x: 5, y: 5 },
      ];
      for (const gc of ghostCells) {
        drawTetrioMino(ctx, 'GHOST', gc.x * cell, gc.y * cell, cell, 1, 'T');
      }

      // Board tiles
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const ch = PREVIEW_GRID[r][c];
          if (ch === '.' || !ch) continue;
          drawTetrioMino(ctx, ch as PieceType | 'G', c * cell, r * cell, cell, 1);
        }
      }

      // Open-top TETR.IO border
      ctx.strokeStyle = config.borderColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(1, 0);
      ctx.lineTo(1, h - 1);
      ctx.lineTo(w - 1, h - 1);
      ctx.lineTo(w - 1, 0);
      ctx.stroke();
    };

    draw();
    ensureMinoAtlasLoaded(draw);
  }, [config]);

  return <canvas ref={canvasRef} className="block bg-black" aria-label="Custom piece preview" />;
}

export function CustomizationModal({ open, onClose }: CustomizationModalProps) {
  const [config, setConfig] = useState<CustomizationConfig>(() => getActiveCustomization());

  useEffect(() => {
    if (open) {
      setConfig(getActiveCustomization());
    }
  }, [open]);

  if (!open) return null;

  const update = (patch: Partial<CustomizationConfig>) => {
    const next = setActiveCustomization({ ...config, ...patch });
    setConfig(next);
  };

  const applyColorPreset = (presetId: string) => {
    const preset = COLOR_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const isDefaultTetrio = presetId === 'tetrio';
    update({
      colorPreset: preset.id,
      customColorsEnabled: !isDefaultTetrio,
      pieceColors: { ...preset.colors },
    });
  };

  const updatePieceColor = (piece: PieceType | 'G', hex: string) => {
    update({
      colorPreset: 'custom',
      customColorsEnabled: true,
      pieceColors: {
        ...config.pieceColors,
        [piece]: hex,
      },
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Piece and Board Customization"
    >
      <div className="w-full max-w-5xl max-h-[90vh] flex flex-col bg-black border-2 border-white shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <Palette className="w-5 h-5 text-[#EAD477]" />
            <div>
              <h2 className="font-display text-lg font-black uppercase tracking-wide text-white">
                CUSTOMIZAÇÃO DE PEÇAS &amp; TABULEIRO
              </h2>
              <p className="text-xs text-zinc-400">
                Escolha o estilo das peças (skin), cores individuais de cada tetraminó, Ghost Piece, grade e moldura.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfig(resetCustomization())}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-zinc-700 text-xs font-mono uppercase text-zinc-300 hover:border-white hover:text-white cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restaurar Padrão
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Customization"
              className="p-2 text-zinc-400 hover:text-white hover:bg-zinc-900 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Live Preview */}
          <div className="lg:col-span-5 flex flex-col items-center gap-4">
            <div className="p-4 border border-zinc-800 bg-zinc-950 flex flex-col items-center gap-3 w-full">
              <div className="w-full flex items-center justify-between text-[10px] font-mono uppercase text-zinc-400">
                <span>PREVIEW EM TEMPO REAL</span>
                <span className="text-[#52BD93] font-bold">{config.skin.toUpperCase()}</span>
              </div>
              <LiveCustomizationPreview config={config} />
              <div className="text-[11px] font-mono text-zinc-500 text-center">
                Aplicado ao tabuleiro, fila NEXT, caixa HOLD, Bot Arena e Dojo.
              </div>
            </div>

            {/* Board Surface & Border Controls */}
            <div className="w-full p-4 border border-zinc-800 bg-black space-y-3.5">
              <div className="text-[11px] font-mono font-bold uppercase text-white">
                FUNDO, GRADE &amp; BORDA
              </div>

              <div className="space-y-1.5">
                <div className="text-[10px] font-mono uppercase text-zinc-400">Estilo da Grade</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'lines', label: 'Linhas' },
                      { id: 'dots', label: 'Pontos' },
                      { id: 'none', label: 'Oculta' },
                    ] as Array<{ id: GridStyleId; label: string }>
                  ).map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => update({ gridStyle: g.id })}
                      className={`py-1.5 text-[11px] font-mono uppercase border cursor-pointer ${
                        config.gridStyle === g.id
                          ? 'bg-white text-black border-white font-bold'
                          : 'bg-black text-zinc-400 border-zinc-800 hover:border-zinc-500'
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between text-[10px] font-mono uppercase text-zinc-400">
                  <span>Opacidade da Grade</span>
                  <span className="text-white">{Math.round(config.gridOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.3}
                  step={0.01}
                  value={config.gridOpacity}
                  onChange={(e) => update({ gridOpacity: Number(e.target.value) })}
                  className="w-full accent-[#52BD93] cursor-pointer"
                />
              </label>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <div className="text-[10px] font-mono uppercase text-zinc-400 mb-1.5">
                    Fundo da Matriz
                  </div>
                  <div className="flex items-center gap-1.5">
                    {BOARD_BG_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        title={sw.label}
                        aria-label={`Board background ${sw.label}`}
                        onClick={() => update({ boardBg: sw.hex })}
                        className={`w-6 h-6 border cursor-pointer ${
                          config.boardBg === sw.hex ? 'border-white ring-1 ring-white' : 'border-zinc-700'
                        }`}
                        style={{ backgroundColor: sw.hex }}
                      />
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-mono uppercase text-zinc-400 mb-1.5">
                    Cor da Moldura
                  </div>
                  <div className="flex items-center gap-1.5">
                    {BORDER_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        title={sw.label}
                        aria-label={`Border color ${sw.label}`}
                        onClick={() => update({ borderColor: sw.hex })}
                        className={`w-6 h-6 border cursor-pointer ${
                          config.borderColor === sw.hex
                            ? 'border-white scale-110'
                            : 'border-zinc-700'
                        }`}
                        style={{ backgroundColor: sw.hex }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Piece Skins, Palettes, Per-Piece Colors & Ghost */}
          <div className="lg:col-span-7 space-y-5">
            {/* 1. Piece Skin Selector */}
            <section className="space-y-2.5">
              <div className="text-[11px] font-mono font-bold uppercase text-white">
                1. ESTILO DAS PEÇAS (SKIN)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {SKIN_OPTIONS.map((sk) => {
                  const active = config.skin === sk.id;
                  return (
                    <button
                      key={sk.id}
                      type="button"
                      onClick={() => update({ skin: sk.id })}
                      className={`p-3 text-left border transition-colors cursor-pointer ${
                        active
                          ? 'bg-zinc-950 border-white text-white'
                          : 'bg-black border-zinc-800 text-zinc-400 hover:border-zinc-500 hover:text-zinc-200'
                      }`}
                    >
                      <div className="text-xs font-display font-bold uppercase">{sk.name}</div>
                      <div className="text-[10px] text-zinc-500 mt-0.5 leading-snug">{sk.desc}</div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 2. Color Presets */}
            <section className="space-y-2.5 pt-3 border-t border-zinc-800">
              <div className="text-[11px] font-mono font-bold uppercase text-white">
                2. PALETAS DE CORES PRONTAS
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {COLOR_PRESETS.map((preset) => {
                  const active = config.colorPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyColorPreset(preset.id)}
                      className={`p-2.5 border text-left cursor-pointer transition-colors ${
                        active
                          ? 'bg-zinc-950 border-white text-white'
                          : 'bg-black border-zinc-800 text-zinc-400 hover:border-zinc-500'
                      }`}
                    >
                      <div className="text-[11px] font-mono font-bold mb-1.5">{preset.name}</div>
                      <div className="flex items-center gap-1">
                        {PIECE_TYPES.map((p) => (
                          <span
                            key={p}
                            className="w-3.5 h-3.5 block border border-black/40"
                            style={{ backgroundColor: preset.colors[p] }}
                          />
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 3. Individual Per-Piece Color Pickers */}
            <section className="space-y-2.5 pt-3 border-t border-zinc-800">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono font-bold uppercase text-white">
                  3. COR INDIVIDUAL DE CADA PEÇA
                </span>
                <span className="text-[10px] font-mono text-zinc-500">
                  Clique em qualquer bloco para customizar
                </span>
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                {([...PIECE_TYPES, 'G'] as Array<PieceType | 'G'>).map((piece) => (
                  <label
                    key={piece}
                    className="flex flex-col items-center gap-1 p-2 border border-zinc-800 bg-zinc-950 hover:border-zinc-500 cursor-pointer"
                  >
                    <span className="text-xs font-mono font-bold text-white">
                      {piece === 'G' ? 'LIXO' : piece}
                    </span>
                    <input
                      type="color"
                      aria-label={`Color for piece ${piece}`}
                      value={config.pieceColors[piece]}
                      onChange={(e) => updatePieceColor(piece, e.target.value)}
                      className="w-8 h-6 bg-transparent border-0 cursor-pointer"
                    />
                  </label>
                ))}
              </div>
            </section>

            {/* 4. Ghost Piece Style */}
            <section className="space-y-2.5 pt-3 border-t border-zinc-800">
              <div className="text-[11px] font-mono font-bold uppercase text-white">
                4. PEÇA FANTASMA (GHOST PIECE)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { id: 'tetrio', label: 'TETR.IO Frame' },
                    { id: 'outline', label: 'Borda Colorida' },
                    { id: 'tinted', label: 'Translúcida' },
                    { id: 'hidden', label: 'Desativada' },
                  ] as Array<{ id: GhostStyleId; label: string }>
                ).map((gs) => (
                  <button
                    key={gs.id}
                    type="button"
                    onClick={() => update({ ghostStyle: gs.id })}
                    className={`py-2 px-2 text-[11px] font-mono uppercase border cursor-pointer ${
                      config.ghostStyle === gs.id
                        ? 'bg-white text-black border-white font-bold'
                        : 'bg-black text-zinc-400 border-zinc-800 hover:border-zinc-500'
                    }`}
                  >
                    {gs.label}
                  </button>
                ))}
              </div>
              {config.ghostStyle !== 'hidden' && (
                <label className="block space-y-1 pt-1">
                  <div className="flex justify-between text-[10px] font-mono uppercase text-zinc-400">
                    <span>Opacidade da Ghost Piece</span>
                    <span className="text-white">{Math.round(config.ghostOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1}
                    step={0.05}
                    value={config.ghostOpacity}
                    onChange={(e) => update({ ghostOpacity: Number(e.target.value) })}
                    className="w-full accent-[#52BD93] cursor-pointer"
                  />
                </label>
              )}
            </section>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-zinc-800 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-white text-black font-display font-black uppercase text-xs tracking-wider hover:bg-[#52BD93] cursor-pointer transition-colors"
          >
            Aplicar &amp; Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
