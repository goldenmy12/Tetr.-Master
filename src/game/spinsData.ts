import { PieceType, RotationDir, RotationState } from './types';

export type DrillCategory =
  | 'Aberturas (four.lol)'
  | 'T-Spin Setups'
  | 'All-Spins (Z/S/I/L/J)'
  | '180° Spins'
  | 'All Clear (four.lol)';

export const DRILL_CATEGORIES: DrillCategory[] = [
  'Aberturas (four.lol)',
  'T-Spin Setups',
  'All-Spins (Z/S/I/L/J)',
  '180° Spins',
  'All Clear (four.lol)',
];

export type SolutionInput =
  | { type: 'move'; dx: -1 | 1 }
  | { type: 'softdrop' }
  | { type: 'rotate'; dir: RotationDir };

export interface SpinStep {
  label: string;
  keyHint: string;
  pieceX: number;
  pieceY: number;
  rotation: RotationState;
  note: string;
  pieceOverride?: PieceType;
}

export interface DrillPieceStage {
  piece: PieceType;
  targetX: number;
  targetY: number;
  targetRotation: RotationState;
  requireSpin: boolean;
  requireAllClear?: boolean;
  requireExactPlacement?: boolean;
  minLinesToClear: number;
  label: string;
  keyHint: string;
  note: string;
  solutionSequence: SolutionInput[];
}

export interface SpinGuidePattern {
  id: string;
  title: string;
  shortTitle: string;
  category: DrillCategory;
  sourceTag?: 'four.lol' | 'SRS+';
  difficulty: 'Intermediate' | 'Advanced' | 'X-Rank';
  piece: PieceType;
  summary: string;
  kickTableNote: string;
  // 8 rows x 10 cols bottom slice ('G' or piece letter = filled, '.' = empty)
  grid: string[];
  // Exact final target position (in 8-row local coordinates) for Dojo ghost & verification
  targetX: number;
  targetY: number;
  targetRotation: RotationState;
  requireSpin: boolean;
  minLinesToClear: number;
  // Optional exact programmatic solution sequence for unit-test verification
  solutionSequence: SolutionInput[];
  // Optional multi-piece sequence for four.lol Openers / Combos (e.g. DT Cannon TSD -> TST)
  multiSteps?: DrillPieceStage[];
  steps: SpinStep[];
  proTip: string;
}

export function getDrillStages(pattern: SpinGuidePattern): DrillPieceStage[] {
  if (pattern.multiSteps && pattern.multiSteps.length > 0) {
    return pattern.multiSteps;
  }
  return [
    {
      piece: pattern.piece,
      targetX: pattern.targetX,
      targetY: pattern.targetY,
      targetRotation: pattern.targetRotation,
      requireSpin: pattern.requireSpin,
      requireAllClear: pattern.id === 'pco-opener',
      minLinesToClear: pattern.minLinesToClear,
      label: pattern.shortTitle,
      keyHint: pattern.steps[pattern.steps.length - 1]?.keyHint ?? 'SPACE',
      note: pattern.summary,
      solutionSequence: pattern.solutionSequence,
    },
  ];
}

export const SPIN_PATTERNS: SpinGuidePattern[] = [
  // =========================================================================
  // 1. ABERTURAS (FOUR.LOL) — Multi-piece competitive openers
  // =========================================================================
  {
    id: 'tki3-opener',
    title: 'TKI-3 (Castle Top — four.lol)',
    shortTitle: 'TKI-3 Opener',
    category: 'Aberturas (four.lol)',
    sourceTag: 'four.lol',
    difficulty: 'Intermediate',
    piece: 'Z',
    summary:
      'A abertura mais versátil do four.lol: coloque a peça Z para formar o teto "Castle Top" sobre a barra I e dispare imediatamente um T-Spin Double!',
    kickTableNote:
      'four.lol TKI-3: Bag 1 limpa (I horizontal no fundo esquerdo) -> Z cria o teto -> T gira CW (1→2) para TSD + continuação limpa.',
    grid: [
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      'L.....SSJJ',
      'LLL...SOOJ',
      'IIII.SSOOJ',
    ],
    targetX: 1,
    targetY: 4,
    targetRotation: 0,
    requireSpin: false,
    minLinesToClear: 0,
    solutionSequence: [
      { type: 'move', dx: -1 },
      { type: 'move', dx: -1 },
    ],
    multiSteps: [
      {
        piece: 'Z',
        targetX: 1,
        targetY: 4,
        targetRotation: 0,
        requireSpin: false,
        requireExactPlacement: true,
        minLinesToClear: 0,
        label: 'Peça 1/2: Monte o teto Castle Top (Z)',
        keyHint: '← ← + SPACE',
        note: 'Mova a peça Z 2 colunas à esquerda e dê Hard Drop para criar o overhang na coluna 4.',
        solutionSequence: [
          { type: 'move', dx: -1 },
          { type: 'move', dx: -1 },
        ],
      },
      {
        piece: 'T',
        targetX: 3,
        targetY: 5,
        targetRotation: 2,
        requireSpin: true,
        minLinesToClear: 2,
        label: 'Peça 2/2: Dispare o T-Spin Double (T)',
        keyHint: 'CW (↑) + ↓ + CW (↑) → SPACE',
        note: 'Deixe o T vertical (CW), desça até o entalhe na coluna 5 e gire CW sob o teto Z para TSD!',
        solutionSequence: [
          { type: 'rotate', dir: 'cw' },
          { type: 'softdrop' },
          { type: 'rotate', dir: 'cw' },
        ],
      },
    ],
    steps: [
      {
        label: '1. Encaixe Z para formar o teto Castle Top',
        keyHint: '← ← + Hard Drop',
        pieceX: 1,
        pieceY: 4,
        rotation: 0,
        pieceOverride: 'Z',
        note: 'A peça Z apoia no L da coluna 3 e projeta o dente exatamente acima da boca do T-Spin.',
      },
      {
        label: '2. Desça o T vertical na boca do TKI-3',
        keyHint: 'CW (↑) + Soft Drop (↓)',
        pieceX: 3,
        pieceY: 5,
        rotation: 1,
        pieceOverride: 'T',
        note: 'Gire o T no sentido horário e use Soft Drop até assentar na coluna 5.',
      },
      {
        label: '3. Gire CW para T-Spin Double de abertura!',
        keyHint: 'CW (↑) → SPACE',
        pieceX: 3,
        pieceY: 5,
        rotation: 2,
        pieceOverride: 'T',
        note: 'Fecha 3 cantos com o teto Z e dispara 4 linhas de ataque logo na 1ª bag!',
      },
    ],
    proTip:
      'TKI-3 funciona com I cedo na Bag 1 e permite transições instantâneas para Flat Top, Fonzie ou continuations de TSD.',
  },
  {
    id: 'dt-cannon',
    title: 'DT Cannon (TSD → B2B TST — four.lol)',
    shortTitle: 'DT Cannon',
    category: 'Aberturas (four.lol)',
    sourceTag: 'four.lol',
    difficulty: 'Advanced',
    piece: 'T',
    summary:
      'O canhão duplo mais famoso do four.lol: dispare um T-Spin Double seguido imediatamente de um B2B T-Spin Triple (Kick #5) para um spike de +11 ATK!',
    kickTableNote:
      'Etapa 1: TSD (3→2) limpa o andar superior. Etapa 2: O teto L desce pronto para o TST com SRS Kick #5 (-1, +2)!',
    grid: [
      '..........',
      'LLLLL.....',
      'JJJJ....OO',
      'JJJJJJ...O',
      'JJJJJJJ.OO',
      'JJJJ.LLLLL',
      'JJJJ..OOOO',
      'SSSS.ZZZZZ',
    ],
    targetX: 6,
    targetY: 2,
    targetRotation: 2,
    requireSpin: true,
    minLinesToClear: 2,
    solutionSequence: [
      { type: 'move', dx: 1 },
      { type: 'move', dx: 1 },
      { type: 'move', dx: 1 },
      { type: 'rotate', dir: 'ccw' },
      { type: 'softdrop' },
      { type: 'rotate', dir: 'ccw' },
    ],
    multiSteps: [
      {
        piece: 'T',
        targetX: 6,
        targetY: 2,
        targetRotation: 2,
        requireSpin: true,
        minLinesToClear: 2,
        label: 'Peça 1/2: Dispare o T-Spin Double (T #1)',
        keyHint: '→ → → + CCW (Z) + ↓ + CCW (Z)',
        note: 'Leve o 1º T até a direita, gire CCW, desça na boca superior e gire CCW novamente para TSD!',
        solutionSequence: [
          { type: 'move', dx: 1 },
          { type: 'move', dx: 1 },
          { type: 'move', dx: 1 },
          { type: 'rotate', dir: 'ccw' },
          { type: 'softdrop' },
          { type: 'rotate', dir: 'ccw' },
        ],
      },
      {
        piece: 'T',
        targetX: 3,
        targetY: 5,
        targetRotation: 1,
        requireSpin: true,
        minLinesToClear: 3,
        label: 'Peça 2/2: Dispare o B2B T-Spin Triple (T #2)',
        keyHint: '→ → + ↓ + ← + CW (↑)',
        note: 'Desça o 2º T à direita do teto L, deslize 1 à esquerda sob o dente e gire CW (SRS Kick #5)!',
        solutionSequence: [
          { type: 'move', dx: 1 },
          { type: 'move', dx: 1 },
          { type: 'softdrop' },
          { type: 'move', dx: -1 },
          { type: 'rotate', dir: 'cw' },
        ],
      },
    ],
    steps: [
      {
        label: '1. Encaixe o 1º T no andar superior (TSD)',
        keyHint: '→→→ + CCW + ↓ + CCW',
        pieceX: 6,
        pieceY: 2,
        rotation: 2,
        pieceOverride: 'T',
        note: 'Limpa 2 linhas (TSD = 4 ATK) e faz o teto L descer direto sobre a chaminé tripla!',
      },
      {
        label: '2. Posicione o 2º T sob o teto L',
        keyHint: '→ → + Soft Drop + ←',
        pieceX: 4,
        pieceY: 3,
        rotation: 0,
        pieceOverride: 'T',
        note: 'Após o TSD, desça o 2º T deitado e encoste 1 coluna à esquerda sob o dente do teto L.',
      },
      {
        label: '3. Gire CW para B2B T-SPIN TRIPLE!',
        keyHint: 'CW (↑) → SPACE',
        pieceX: 3,
        pieceY: 5,
        rotation: 1,
        pieceOverride: 'T',
        note: 'SRS Kick #5 (-1, +2) mergulha o T na fenda tripla para +7 ATK B2B (Total +11 ATK)!',
      },
    ],
    proTip:
      'No Versus, segure o 1º T no Hold até o 2º T aparecer na fila NEXT para disparar TSD + TST em menos de 1 segundo!',
  },
  {
    id: 'imperial-cross',
    title: 'Imperial Cross / C-Spin (TSD → TSD — four.lol)',
    shortTitle: 'Imperial Cross',
    category: 'Aberturas (four.lol)',
    sourceTag: 'four.lol',
    difficulty: 'Advanced',
    piece: 'T',
    summary:
      'Empilhe dois T-Spin Doubles em sequência direta (+9 ATK B2B): o primeiro TSD libera automaticamente a entrada do segundo TSD!',
    kickTableNote:
      'four.lol Imperial Cross: T #1 gira CW (1→2) no andar de cima; o bloco S desce e vira o teto exato do T #2 (3→2).',
    grid: [
      '..........',
      '..........',
      '..........',
      '.....S....',
      'JJJJJ...OO',
      'JJJJJJ.OOO',
      'JJJ...LLLL',
      'JJJJ.OOOOO',
    ],
    targetX: 5,
    targetY: 3,
    targetRotation: 2,
    requireSpin: true,
    minLinesToClear: 2,
    solutionSequence: [
      { type: 'move', dx: 1 },
      { type: 'move', dx: 1 },
      { type: 'rotate', dir: 'cw' },
      { type: 'softdrop' },
      { type: 'rotate', dir: 'cw' },
    ],
    multiSteps: [
      {
        piece: 'T',
        targetX: 5,
        targetY: 3,
        targetRotation: 2,
        requireSpin: true,
        minLinesToClear: 2,
        label: 'Peça 1/2: 1º T-Spin Double (T #1)',
        keyHint: '→ → + CW (↑) + ↓ + CW (↑)',
        note: 'Mova 2 à direita, gire CW, desça na cavidade superior e gire CW sob o bloco S!',
        solutionSequence: [
          { type: 'move', dx: 1 },
          { type: 'move', dx: 1 },
          { type: 'rotate', dir: 'cw' },
          { type: 'softdrop' },
          { type: 'rotate', dir: 'cw' },
        ],
      },
      {
        piece: 'T',
        targetX: 3,
        targetY: 5,
        targetRotation: 2,
        requireSpin: true,
        minLinesToClear: 2,
        label: 'Peça 2/2: 2º B2B T-Spin Double (T #2)',
        keyHint: 'CCW (Z) + ↓ + CCW (Z)',
        note: 'O bloco S caiu na posição perfeita! Gire CCW, desça e gire CCW para B2B TSD!',
        solutionSequence: [
          { type: 'rotate', dir: 'ccw' },
          { type: 'softdrop' },
          { type: 'rotate', dir: 'ccw' },
        ],
      },
    ],
    steps: [
      {
        label: '1. Execute o TSD superior (CW)',
        keyHint: '→ → + CW + ↓ + CW',
        pieceX: 5,
        pieceY: 3,
        rotation: 2,
        pieceOverride: 'T',
        note: 'O bloco S serve primeiro de teto esquerdo para o TSD superior (+4 ATK).',
      },
      {
        label: '2. Dispare o B2B TSD inferior (CCW)',
        keyHint: 'CCW + ↓ + CCW → SPACE',
        pieceX: 3,
        pieceY: 5,
        rotation: 2,
        pieceOverride: 'T',
        note: 'O mesmo bloco S desce 2 linhas e agora funciona como teto direito do 2º TSD (+5 ATK B2B)!',
      },
    ],
    proTip:
      'Imperial Cross é uma das formas mais limpas de converter peças extras no midgame em spikes B2B sem criar buracos.',
  },
  {
    id: 'sdpc-opener',
    title: 'SDPC (Single → Double PC — four.lol)',
    shortTitle: 'SDPC Opener',
    category: 'Aberturas (four.lol)',
    sourceTag: 'four.lol',
    difficulty: 'X-Rank',
    piece: 'T',
    summary:
      'Abertura meta do four.lol (Single-Double Perfect Clear): o T-Spin Single preenche o fundo do tabuleiro para o B2B T-Spin Double seguinte!',
    kickTableNote:
      'SDPC: Etapa 1 T-Spin Single (1→2) preenche o furo da linha 7 enquanto limpa 1 linha; Etapa 2 B2B TSD (3→2).',
    grid: [
      '..........',
      '..........',
      '..........',
      '..........',
      'Z....S....',
      '...JJJLLLL',
      'J.J...LLLL',
      'JJJJ.OOOOO',
    ],
    targetX: 0,
    targetY: 4,
    targetRotation: 2,
    requireSpin: true,
    minLinesToClear: 1,
    solutionSequence: [
      { type: 'move', dx: -1 },
      { type: 'move', dx: -1 },
      { type: 'move', dx: -1 },
      { type: 'rotate', dir: 'cw' },
      { type: 'softdrop' },
      { type: 'rotate', dir: 'cw' },
    ],
    multiSteps: [
      {
        piece: 'T',
        targetX: 0,
        targetY: 4,
        targetRotation: 2,
        requireSpin: true,
        minLinesToClear: 1,
        label: 'Peça 1/2: T-Spin Single na esquerda (T #1)',
        keyHint: '← ← ← + CW (↑) + ↓ + CW (↑)',
        note: 'Encoste o T na esquerda, gire CW, desça até o fundo e gire CW sob o bloco Z para TSS!',
        solutionSequence: [
          { type: 'move', dx: -1 },
          { type: 'move', dx: -1 },
          { type: 'move', dx: -1 },
          { type: 'rotate', dir: 'cw' },
          { type: 'softdrop' },
          { type: 'rotate', dir: 'cw' },
        ],
      },
      {
        piece: 'T',
        targetX: 3,
        targetY: 5,
        targetRotation: 2,
        requireSpin: true,
        minLinesToClear: 2,
        label: 'Peça 2/2: B2B T-Spin Double no centro (T #2)',
        keyHint: 'CCW (Z) + ↓ + CCW (Z)',
        note: 'O TSS completou a linha de baixo! Agora gire CCW, desça e gire CCW para B2B TSD!',
        solutionSequence: [
          { type: 'rotate', dir: 'ccw' },
          { type: 'softdrop' },
          { type: 'rotate', dir: 'ccw' },
        ],
      },
    ],
    steps: [
      {
        label: '1. Execute o T-Spin Single na coluna 1–3',
        keyHint: '←←← + CW + ↓ + CW',
        pieceX: 0,
        pieceY: 4,
        rotation: 2,
        pieceOverride: 'T',
        note: 'A ponta do T fecha exatamente o buraco da linha inferior enquanto limpa 1 linha com B2B!',
      },
      {
        label: '2. Converta no B2B T-Spin Double central',
        keyHint: 'CCW + ↓ + CCW → SPACE',
        pieceX: 3,
        pieceY: 5,
        rotation: 2,
        pieceOverride: 'T',
        note: 'Limpa as 2 linhas restantes em B2B TSD, preparando o tabuleiro para o Perfect Clear de 8 linhas!',
      },
    ],
    proTip:
      'SDPC é uma das aberturas favoritas do Top 100 do TETR.IO porque gera 7+ ATK antes mesmo do 8-Line Perfect Clear.',
  },
  {
    id: 'mko-opener',
    title: 'MKO Stacking (Overhang L + TSD — four.lol)',
    shortTitle: 'MKO Stacking',
    category: 'Aberturas (four.lol)',
    sourceTag: 'four.lol',
    difficulty: 'Intermediate',
    piece: 'L',
    summary:
      'Abertura MKO do four.lol: use a peça L horizontal para fechar o teto direito sem bagunçar o stack e dispare um T-Spin Double limpo.',
    kickTableNote:
      'four.lol MKO: L (0°) cria overhang instantâneo com apenas 2 toques à direita -> T entra por CCW (3→2).',
    grid: [
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      'JJJ...OOOO',
      'JJJJ.SOOOO',
    ],
    targetX: 5,
    targetY: 4,
    targetRotation: 0,
    requireSpin: false,
    minLinesToClear: 0,
    solutionSequence: [
      { type: 'move', dx: 1 },
      { type: 'move', dx: 1 },
    ],
    multiSteps: [
      {
        piece: 'L',
        targetX: 5,
        targetY: 4,
        targetRotation: 0,
        requireSpin: false,
        requireExactPlacement: true,
        minLinesToClear: 0,
        label: 'Peça 1/2: Coloque o teto MKO com L',
        keyHint: '→ → + SPACE',
        note: 'Mova a peça L 2 colunas para a direita e dê Hard Drop sobre os blocos O para formar o teto.',
        solutionSequence: [
          { type: 'move', dx: 1 },
          { type: 'move', dx: 1 },
        ],
      },
      {
        piece: 'T',
        targetX: 3,
        targetY: 5,
        targetRotation: 2,
        requireSpin: true,
        minLinesToClear: 2,
        label: 'Peça 2/2: Encaixe o T-Spin Double (T)',
        keyHint: 'CCW (Z) + ↓ + CCW (Z)',
        note: 'Gire o T anti-horário, desça na cavidade e gire CCW novamente sob o teto L!',
        solutionSequence: [
          { type: 'rotate', dir: 'ccw' },
          { type: 'softdrop' },
          { type: 'rotate', dir: 'ccw' },
        ],
      },
    ],
    steps: [
      {
        label: '1. Forme o teto MKO com L horizontal',
        keyHint: '→ → + Hard Drop',
        pieceX: 5,
        pieceY: 4,
        rotation: 0,
        pieceOverride: 'L',
        note: 'Posicione o L apoiado na direita deixando a ponta esquerda suspensa sobre o entalhe T.',
      },
      {
        label: '2. Dispare o T-Spin Double (CCW)',
        keyHint: 'CCW + ↓ + CCW → SPACE',
        pieceX: 3,
        pieceY: 5,
        rotation: 2,
        pieceOverride: 'T',
        note: 'Limpa 2 linhas como TSD e deixa a parte direita plana para empilhar o próximo TSD!',
      },
    ],
    proTip:
      'MKO é excelente para iniciantes no competitive pois mantém as duas metades do tabuleiro equilibradas e fáceis de continuar.',
  },

  // =========================================================================
  // 2. T-SPIN SETUPS (FOUR.LOL MIDGAME)
  // =========================================================================
  {
    id: 'stmb-cave',
    title: 'STMB Cave (Doação Midgame — four.lol)',
    shortTitle: 'STMB Cave',
    category: 'T-Spin Setups',
    sourceTag: 'four.lol',
    difficulty: 'Intermediate',
    piece: 'S',
    summary:
      'Técnica fundamental de midgame do four.lol: use a peça S como teto temporário sobre o poço, execute o TSD e mantenha o tabuleiro sem nenhum buraco!',
    kickTableNote:
      'four.lol STMB Cave: S (0°) gera teto limpo; após o TSD, os 2 minos superiores da S descem apoiados sem criar buracos.',
    grid: [
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      'GGG...GGGG',
      'GGGG.GGGGG',
    ],
    targetX: 5,
    targetY: 4,
    targetRotation: 0,
    requireSpin: false,
    minLinesToClear: 0,
    solutionSequence: [
      { type: 'move', dx: 1 },
      { type: 'move', dx: 1 },
    ],
    multiSteps: [
      {
        piece: 'S',
        targetX: 5,
        targetY: 4,
        targetRotation: 0,
        requireSpin: false,
        requireExactPlacement: true,
        minLinesToClear: 0,
        label: 'Peça 1/2: Crie a caverna STMB com S',
        keyHint: '→ → + SPACE',
        note: 'Mova a peça S 2 colunas à direita e dê Hard Drop para formar a caverna sobre o poço.',
        solutionSequence: [
          { type: 'move', dx: 1 },
          { type: 'move', dx: 1 },
        ],
      },
      {
        piece: 'T',
        targetX: 3,
        targetY: 5,
        targetRotation: 2,
        requireSpin: true,
        minLinesToClear: 2,
        label: 'Peça 2/2: Dispare o TSD dentro da caverna',
        keyHint: 'CCW (Z) + ↓ + CCW (Z)',
        note: 'Gire o T anti-horário, desça na caverna STMB e gire CCW para T-Spin Double!',
        solutionSequence: [
          { type: 'rotate', dir: 'ccw' },
          { type: 'softdrop' },
          { type: 'rotate', dir: 'ccw' },
        ],
      },
    ],
    steps: [
      {
        label: '1. Posicione a peça S como overhang STMB',
        keyHint: '→ → + Hard Drop',
        pieceX: 5,
        pieceY: 4,
        rotation: 0,
        pieceOverride: 'S',
        note: 'Um único bloco da S fecha o 3º canto do T-Spin sem cobrir o poço permanentemente.',
      },
      {
        label: '2. Limpe com T-Spin Double',
        keyHint: 'CCW + ↓ + CCW → SPACE',
        pieceX: 3,
        pieceY: 5,
        rotation: 2,
        pieceOverride: 'T',
        note: 'Após o TSD, a caverna desaparece deixando o stack plano e o B2B intacto!',
      },
    ],
    proTip:
      'STMB Cave (e seu espelho com Z) é o padrão de T-Spin donation mais usado em jogos de rank SS até X-Rank.',
  },
  {
    id: 'tsd-classic',
    title: 'T-Spin Double (TSD Clássico)',
    shortTitle: 'T-Spin Double',
    category: 'T-Spin Setups',
    sourceTag: 'four.lol',
    difficulty: 'Intermediate',
    piece: 'T',
    summary:
      'O ataque principal do TETR.IO competitivo. Envia 4 linhas de ataque (5 com B2B) limpando apenas 2 linhas.',
    kickTableNote: 'Regra dos 3 cantos: o teto fecha o 3º canto ao girar CCW/CW dentro da boca.',
    grid: [
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      '.....L....',
      'JJJ...LLLL',
      'JJJJ.OOOOO',
    ],
    targetX: 3,
    targetY: 5,
    targetRotation: 2,
    requireSpin: true,
    minLinesToClear: 2,
    solutionSequence: [
      { type: 'rotate', dir: 'ccw' },
      { type: 'softdrop' },
      { type: 'rotate', dir: 'ccw' },
    ],
    steps: [
      {
        label: '1. Deixe o T vertical (CCW) sobre a boca',
        keyHint: 'CCW (Z)',
        pieceX: 3,
        pieceY: 4,
        rotation: 3,
        note: 'Gire o T uma vez no sentido anti-horário para encaixar na abertura de 2 colunas.',
      },
      {
        label: '2. Desça suavemente dentro da cavidade',
        keyHint: 'Soft Drop (↓)',
        pieceX: 3,
        pieceY: 5,
        rotation: 3,
        note: 'Desça o T até o fundo encostar no entalhe inferior.',
      },
      {
        label: '3. Gire CCW novamente para TSD',
        keyHint: 'CCW (Z) → SPACE',
        pieceX: 3,
        pieceY: 5,
        rotation: 2,
        note: 'A peça T gira de cabeça para baixo sob o teto L, fechando 3 cantos e disparando T-SPIN DOUBLE!',
      },
    ],
    proTip:
      'Construa o entalhe T primeiro e só coloque o teto (overhang) depois. Sempre confira os 3 cantos ocupados.',
  },
  {
    id: 'tst-wallkick',
    title: 'T-Spin Triple (TST — SRS Kick #5)',
    shortTitle: 'T-Spin Triple',
    category: 'T-Spin Setups',
    sourceTag: 'four.lol',
    difficulty: 'Advanced',
    piece: 'T',
    summary:
      'Teleporta o T 2 linhas para baixo dentro de uma chaminé vertical usando o SRS Kick #5 (-1, +2), enviando 6–7 de ataque!',
    kickTableNote: 'SRS 0→1 Kick #5: (-1, +2) contorna o dente do teto direto na cavidade tripla.',
    grid: [
      '..........',
      '..........',
      '..........',
      '....L.....',
      '..........',
      'JJJJ.LLLLL',
      'JJJJ..OOOO',
      'SSSS.ZZZZZ',
    ],
    targetX: 3,
    targetY: 5,
    targetRotation: 1,
    requireSpin: true,
    minLinesToClear: 3,
    solutionSequence: [
      { type: 'move', dx: 1 },
      { type: 'move', dx: 1 },
      { type: 'softdrop' },
      { type: 'move', dx: -1 },
      { type: 'rotate', dir: 'cw' },
    ],
    steps: [
      {
        label: '1. Desça o T à direita do dente L e deslize 1 à esquerda',
        keyHint: '→ → + ↓ + ←',
        pieceX: 4,
        pieceY: 3,
        rotation: 0,
        note: 'Desça o T deitado (0°) à direita do teto L e encoste-o à esquerda sob o dente na coluna 5.',
      },
      {
        label: '2. Dispare o SRS Kick #5 com CW',
        keyHint: 'Girar Horário (↑)',
        pieceX: 3,
        pieceY: 5,
        rotation: 1,
        note: 'O teto bloqueia os testes 1–4, forçando o Kick #5 (-1, +2) que mergulha o T na fenda tripla!',
      },
      {
        label: '3. Trave para T-SPIN TRIPLE!',
        keyHint: 'Hard Drop (SPACE)',
        pieceX: 3,
        pieceY: 5,
        rotation: 1,
        note: 'Limpa 3 linhas de uma vez, enviando 6 linhas de lixo (7 em Back-to-Back)!',
      },
    ],
    proTip:
      'Combine TST + TSD em aberturas como DT Cannon e Imperial Cross para criar spikes massivos no Versus.',
  },

  // =========================================================================
  // 3. ALL-SPINS (Z / S / I / L / J)
  // =========================================================================
  {
    id: 'z-spin-double',
    title: 'Z-Spin Double (SRS Kick #4)',
    shortTitle: 'Z-Spin',
    category: 'All-Spins (Z/S/I/L/J)',
    sourceTag: 'SRS+',
    difficulty: 'Advanced',
    piece: 'Z',
    summary:
      'Gira a peça Z sob um teto usando o SRS Kick #4 (0, +2), travando-a imóvel na cavidade e limpando 2 linhas com bônus de All-Spin + B2B.',
    kickTableNote:
      'SRS 0→1 Kick #4: testa (0, +2) quando os kicks 1–3 colidem com o degrau esquerdo e o teto.',
    grid: [
      '..........',
      '..........',
      '..........',
      '..........',
      'GGGGG.....',
      'GGGGGG.GGG',
      'GGGGG..GGG',
      '.GGGG.GGGG',
    ],
    targetX: 4,
    targetY: 5,
    targetRotation: 1,
    requireSpin: true,
    minLinesToClear: 2,
    solutionSequence: [
      { type: 'move', dx: 1 },
      { type: 'softdrop' },
      { type: 'rotate', dir: 'cw' },
    ],
    steps: [
      {
        label: '1. Alinhe a peça Z acima do degrau',
        keyHint: '→ (1x) + Soft Drop (↓)',
        pieceX: 4,
        pieceY: 3,
        rotation: 0,
        note: 'Mova a Z 1 coluna para a direita e desça suavemente (Soft Drop) até encostar no degrau à esquerda.',
      },
      {
        label: '2. Dispare o Z-Spin com rotação horária',
        keyHint: 'Girar Horário (↑ / X)',
        pieceX: 4,
        pieceY: 5,
        rotation: 1,
        note: 'Os 3 primeiros testes SRS batem no teto — o Kick #4 (0, +2) mergulha a Z direto na fenda imóvel!',
      },
      {
        label: '3. Trave para Z-Spin Double',
        keyHint: 'Hard Drop (SPACE)',
        pieceX: 4,
        pieceY: 5,
        rotation: 1,
        note: 'A peça fica totalmente imóvel nos 4 lados, ativando Z-SPIN DOUBLE e mantendo seu Back-to-Back!',
      },
    ],
    proTip:
      'No TETR.IO com All-Spin, Z-Spins e S-Spins salvam seu B2B quando você não tem uma peça T disponível.',
  },
  {
    id: 's-spin-double',
    title: 'S-Spin Double (Espelho SRS Kick #4)',
    shortTitle: 'S-Spin',
    category: 'All-Spins (Z/S/I/L/J)',
    sourceTag: 'SRS+',
    difficulty: 'Advanced',
    piece: 'S',
    summary:
      'Espelho exato do Z-Spin: desça a peça S deitada sobre o degrau direito e gire anti-horário para mergulhar 2 linhas na fenda.',
    kickTableNote:
      'SRS 0→3 Kick #4: testa (0, +2) quando o teto e o degrau bloqueiam os testes anteriores.',
    grid: [
      '..........',
      '..........',
      '..........',
      '..........',
      '.....GGGGG',
      'GGG.GGGGGG',
      'GGG..GGGGG',
      'GGGG.GGGG.',
    ],
    targetX: 3,
    targetY: 5,
    targetRotation: 3,
    requireSpin: true,
    minLinesToClear: 2,
    solutionSequence: [
      { type: 'softdrop' },
      { type: 'rotate', dir: 'ccw' },
    ],
    steps: [
      {
        label: '1. Desça a S direto do centro',
        keyHint: 'Soft Drop (↓)',
        pieceX: 3,
        pieceY: 3,
        rotation: 0,
        note: 'Sem mover para os lados, use Soft Drop até a S apoiar no degrau da coluna 6.',
      },
      {
        label: '2. Gire Anti-Horário para encaixar',
        keyHint: 'Girar Anti-Horário (Z)',
        pieceX: 3,
        pieceY: 5,
        rotation: 3,
        note: 'O SRS Kick #4 (0, +2) projeta a S verticalmente para dentro do bolso sob o teto.',
      },
      {
        label: '3. Confirme S-Spin Double',
        keyHint: 'Hard Drop (SPACE)',
        pieceX: 3,
        pieceY: 5,
        rotation: 3,
        note: 'Limpa 2 linhas como S-SPIN DOUBLE preservando B2B e gerando ataque extra.',
      },
    ],
    proTip:
      'Sempre que notar uma cavidade em escada de 2 de profundidade com teto, verifique se S ou Z encaixam antes de cobrir o buraco.',
  },
  {
    id: 'i-spin-cavity',
    title: 'I-Spin (SRS+ Kick #5 sob Teto)',
    shortTitle: 'I-Spin',
    category: 'All-Spins (Z/S/I/L/J)',
    sourceTag: 'SRS+',
    difficulty: 'X-Rank',
    piece: 'I',
    summary:
      'Usa a tabela simétrica SRS+ do TETR.IO para chutar a barra I de pé direto para baixo de um teto de 3 blocos, limpando a linha escondida.',
    kickTableNote:
      'SRS+ I-Piece 1→2 Kick #5: (+2, +1) empurra a barra horizontalmente para baixo do teto.',
    grid: [
      '..........',
      '..........',
      '..........',
      '..........',
      'GGGGG.GGGG',
      'GGGGG.GGGG',
      'GGGGG.GGGG',
      'GGGGG....G',
    ],
    targetX: 5,
    targetY: 5,
    targetRotation: 2,
    requireSpin: true,
    minLinesToClear: 1,
    solutionSequence: [
      { type: 'rotate', dir: 'cw' },
      { type: 'softdrop' },
      { type: 'rotate', dir: 'cw' },
    ],
    steps: [
      {
        label: '1. Deixe a peça I vertical na chaminé',
        keyHint: 'Girar Horário (↑)',
        pieceX: 3,
        pieceY: 4,
        rotation: 1,
        note: 'Gire a peça I 1 vez no sentido horário (CW) — ela já fica alinhada com a coluna 6!',
      },
      {
        label: '2. Desça até o fundo da chaminé',
        keyHint: 'Soft Drop (↓)',
        pieceX: 3,
        pieceY: 4,
        rotation: 1,
        note: 'Use Soft Drop até a ponta da I encostar no chão da cavidade.',
      },
      {
        label: '3. Dispare o I-Spin (SRS+ Kick #5)',
        keyHint: 'Girar Horário (↑) → SPACE',
        pieceX: 5,
        pieceY: 5,
        rotation: 2,
        note: 'Gire CW novamente! O kick (+2, +1) enfia a barra horizontalmente sob o teto e ativa I-SPIN!',
      },
    ],
    proTip:
      'No TETR.IO, o I-Spin funciona nos dois sentidos graças à tabela SRS+ simétrica. Essencial em All Clear e downstack de emergência!',
  },
  {
    id: 'l-spin-double',
    title: 'L-Spin Double (Gancho Imóvel)',
    shortTitle: 'L-Spin',
    category: 'All-Spins (Z/S/I/L/J)',
    sourceTag: 'SRS+',
    difficulty: 'Advanced',
    piece: 'L',
    summary:
      'Encaixa a peça L sob um teto à esquerda usando o SRS Kick #3 (-1, +1), limpando 2 linhas e preservando Back-to-Back.',
    kickTableNote: 'SRS 3→2 Kick #3: (-1, +1) desliza o gancho L para baixo do teto esquerdo.',
    grid: [
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      'GGGGG..GGG',
      'GGGG...GGG',
      'GGGG.GGGGG',
    ],
    targetX: 4,
    targetY: 5,
    targetRotation: 2,
    requireSpin: true,
    minLinesToClear: 2,
    solutionSequence: [
      { type: 'rotate', dir: 'ccw' },
      { type: 'move', dx: 1 },
      { type: 'move', dx: 1 },
      { type: 'softdrop' },
      { type: 'rotate', dir: 'ccw' },
    ],
    steps: [
      {
        label: '1. Gire L para pé esquerdo e mova à direita',
        keyHint: 'CCW (Z) + → → (2x)',
        pieceX: 5,
        pieceY: 4,
        rotation: 3,
        note: 'Coloque a L em pé (Estado 3) e posicione-a sobre a coluna 7.',
      },
      {
        label: '2. Desça suavemente na fenda',
        keyHint: 'Soft Drop (↓)',
        pieceX: 5,
        pieceY: 4,
        rotation: 3,
        note: 'Apoie a base da peça L no chão do recorte direito.',
      },
      {
        label: '3. Gire Anti-Horário para L-Spin Double',
        keyHint: 'CCW (Z) → SPACE',
        pieceX: 4,
        pieceY: 5,
        rotation: 2,
        note: 'O Kick #3 (-1, +1) engata a L imóvel sob o teto e limpa 2 linhas como L-SPIN DOUBLE!',
      },
    ],
    proTip:
      'Em vez de gastar sua peça T em cavidades estreitas, use L ou J para manter o B2B vivo e guarde o T para um TSD completo.',
  },
  {
    id: 'j-spin-double',
    title: 'J-Spin Double (Gancho Espelho)',
    shortTitle: 'J-Spin',
    category: 'All-Spins (Z/S/I/L/J)',
    sourceTag: 'SRS+',
    difficulty: 'Advanced',
    piece: 'J',
    summary:
      'Versão espelhada do L-Spin: gira a peça J no sentido horário (1→2) para encaixar sob o teto direito limpando 2 linhas.',
    kickTableNote: 'SRS 1→2 Kick #3: (+1, +1) encaixa a ponta da J na cavidade à direita.',
    grid: [
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      'GGG..GGGGG',
      'GGG...GGGG',
      'GGGGG.GGGG',
    ],
    targetX: 3,
    targetY: 5,
    targetRotation: 2,
    requireSpin: true,
    minLinesToClear: 2,
    solutionSequence: [
      { type: 'rotate', dir: 'cw' },
      { type: 'move', dx: -1 },
      { type: 'softdrop' },
      { type: 'rotate', dir: 'cw' },
    ],
    steps: [
      {
        label: '1. Gire J horário e mova 1 à esquerda',
        keyHint: 'CW (↑) + ← (1x)',
        pieceX: 2,
        pieceY: 4,
        rotation: 1,
        note: 'Deixe a J vertical (Estado 1) alinhada na abertura esquerda.',
      },
      {
        label: '2. Desça até o fundo do canal',
        keyHint: 'Soft Drop (↓)',
        pieceX: 2,
        pieceY: 4,
        rotation: 1,
        note: 'Use Soft Drop para assentar a J na borda do degrau.',
      },
      {
        label: '3. Gire Horário para J-Spin Double',
        keyHint: 'CW (↑) → SPACE',
        pieceX: 3,
        pieceY: 5,
        rotation: 2,
        note: 'O Kick #3 (+1, +1) trava o gancho sob o teto direito e dispara J-SPIN DOUBLE!',
      },
    ],
    proTip:
      'L-Spin e J-Spin são os All-Spins mais frequentes em partidas rank S+ até X-Rank.',
  },

  // =========================================================================
  // 4. 180° SPINS
  // =========================================================================
  {
    id: 'spin-180-t-overhang',
    title: '180° T-Spin Overhang (Tecla Única A)',
    shortTitle: '180° T-Spin',
    category: '180° Spins',
    sourceTag: 'SRS+',
    difficulty: 'Advanced',
    piece: 'T',
    summary:
      'Exclusivo SRS+ do TETR.IO: gire o T 180° com apenas UM toque na tecla A para encaixar sob o teto e economizar KPP!',
    kickTableNote: 'SRS+ 180° (3→1) inverte o T instantaneamente sob o teto com 3 cantos ocupados.',
    grid: [
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      'JJJ..LLLLL',
      'JJJ...LLLL',
      'JJJJ.OOOOO',
    ],
    targetX: 3,
    targetY: 5,
    targetRotation: 1,
    requireSpin: true,
    minLinesToClear: 1,
    solutionSequence: [
      { type: 'rotate', dir: 'ccw' },
      { type: 'softdrop' },
      { type: 'rotate', dir: '180' },
    ],
    steps: [
      {
        label: '1. Deixe o T vertical (CCW) e desça na fenda',
        keyHint: 'CCW (Z) + Soft Drop (↓)',
        pieceX: 3,
        pieceY: 5,
        rotation: 3,
        note: 'Gire CCW uma vez e use Soft Drop até o T assentar no fundo da cavidade.',
      },
      {
        label: '2. Aperte 180° (A) uma única vez',
        keyHint: 'Girar 180° (A) → SPACE',
        pieceX: 3,
        pieceY: 5,
        rotation: 1,
        note: 'Um único toque em A inverte o T de 270° para 90° sob o teto L, fechando 3 cantos e disparando T-SPIN!',
      },
    ],
    proTip:
      'No nível alto de TETR.IO, 180° reduz ~0.25 KPP em todo Sprint e desbloqueia encaixes que 90° não consegue.',
  },
  {
    id: 'spin-180-l-double',
    title: '180° L-Spin Double (SRS+ 3→1)',
    shortTitle: '180° L-Spin',
    category: '180° Spins',
    sourceTag: 'SRS+',
    difficulty: 'X-Rank',
    piece: 'L',
    summary:
      'Jogada clutch exclusiva de SRS+ 180°: desça a peça L em pé (CCW) na chaminé estreita e aperte 180° (A) para travá-la imóvel limpando 2 linhas!',
    kickTableNote: 'SRS+ 180° (3→1) gira o gancho da L diretamente para baixo do teto direito sem colidir com a parede.',
    grid: [
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      'GGG..GGGGG',
      'GGGG.GGGGG',
      'GGGG..GGGG',
    ],
    targetX: 3,
    targetY: 5,
    targetRotation: 1,
    requireSpin: true,
    minLinesToClear: 2,
    solutionSequence: [
      { type: 'rotate', dir: 'ccw' },
      { type: 'softdrop' },
      { type: 'rotate', dir: '180' },
    ],
    steps: [
      {
        label: '1. Coloque L vertical (CCW) e desça na chaminé',
        keyHint: 'CCW (Z) + Soft Drop (↓)',
        pieceX: 3,
        pieceY: 5,
        rotation: 3,
        note: 'Gire CCW para apontar o gancho para a esquerda e desça direto no canal central.',
      },
      {
        label: '2. Dispare 180° (A) para 180° L-Spin Double',
        keyHint: 'Girar 180° (A) → SPACE',
        pieceX: 3,
        pieceY: 5,
        rotation: 1,
        note: 'O giro de 180° engata o pé da L imóvel sob o teto direito e limpa 2 linhas com bônus 180° L-SPIN DOUBLE!',
      },
    ],
    proTip:
      'Em All Clear e downstack apertado, 180° L/J tucks salvam bags "mortas" e mantêm seu Back-to-Back vivo.',
  },

  // =========================================================================
  // 5. ALL CLEAR (FOUR.LOL PERFECT CLEARS)
  // =========================================================================
  {
    id: 'pco-opener',
    title: 'Perfect Clear Opener (PCO — four.lol)',
    shortTitle: 'All Clear (PCO)',
    category: 'All Clear (four.lol)',
    sourceTag: 'four.lol',
    difficulty: 'Intermediate',
    piece: 'I',
    summary:
      'Finalize o clássico Perfect Clear Opener do four.lol encaixando a barra I vertical na coluna 7 para limpar 4 linhas e disparar +10 de ataque!',
    kickTableNote: '10 peças × 4 blocos = 40 células = exatamente 4 linhas limpas sem sobrar nada.',
    grid: [
      '..........',
      '..........',
      '..........',
      '..........',
      'JJJOOO.LLL',
      'JSSOOZ.TTL',
      'SSJZZZ.TTT',
      'OOOOZZ.JJJ',
    ],
    targetX: 4,
    targetY: 4,
    targetRotation: 1,
    requireSpin: false,
    minLinesToClear: 4,
    solutionSequence: [
      { type: 'rotate', dir: 'cw' },
      { type: 'move', dx: 1 },
    ],
    steps: [
      {
        label: '1. Deixe a I vertical sobre o poço Col 7',
        keyHint: 'CW (↑) + → (1x)',
        pieceX: 4,
        pieceY: 4,
        rotation: 1,
        note: 'Gire a barra I no sentido horário e mova 1 coluna à direita.',
      },
      {
        label: '2. Hard Drop para ALL CLEAR!',
        keyHint: 'Hard Drop (SPACE)',
        pieceX: 4,
        pieceY: 4,
        rotation: 1,
        note: 'Limpa todas as 4 linhas simultaneamente (+10 de ataque + brilho de All Clear!).',
      },
    ],
    proTip:
      'Observe sempre o indicador Cells Mod 4 no modo All Clear: a cada 10 peças (40 blocos) existe um ponto natural de PC.',
  },
  {
    id: 'second-bag-pc',
    title: '2nd Bag PC (Finish J + I — four.lol)',
    shortTitle: '2nd Bag PC',
    category: 'All Clear (four.lol)',
    sourceTag: 'four.lol',
    difficulty: 'Advanced',
    piece: 'J',
    summary:
      'Solução de 2 peças do four.lol para 2nd Bag Perfect Clear: use 180° (A) na peça J para fechar o recorte esquerdo e finalize com I para ALL CLEAR!',
    kickTableNote:
      'four.lol 2nd Bag PC: J (180°) fecha perfeitamente o canto esquerdo deixando um poço de 4 linhas exatas para a barra I.',
    grid: [
      '..........',
      '..........',
      '..........',
      '..........',
      '...OOLL.TT',
      'ZZ.OOLL.TT',
      'ZZSSSOL.JJ',
      'SSSSOOL.JJ',
    ],
    targetX: 0,
    targetY: 3,
    targetRotation: 2,
    requireSpin: false,
    minLinesToClear: 0,
    solutionSequence: [
      { type: 'rotate', dir: '180' },
      { type: 'move', dx: -1 },
      { type: 'move', dx: -1 },
      { type: 'move', dx: -1 },
    ],
    multiSteps: [
      {
        piece: 'J',
        targetX: 0,
        targetY: 3,
        targetRotation: 2,
        requireSpin: false,
        requireExactPlacement: true,
        minLinesToClear: 0,
        label: 'Peça 1/2: Encaixe J (180°) no canto esquerdo',
        keyHint: '180° (A) + ← ← ← + SPACE',
        note: 'Inverta o J com 180° (A), encoste na parede esquerda e dê Hard Drop para nivelar o bloco 4×10.',
        solutionSequence: [
          { type: 'rotate', dir: '180' },
          { type: 'move', dx: -1 },
          { type: 'move', dx: -1 },
          { type: 'move', dx: -1 },
        ],
      },
      {
        piece: 'I',
        targetX: 5,
        targetY: 4,
        targetRotation: 1,
        requireSpin: false,
        requireAllClear: true,
        minLinesToClear: 4,
        label: 'Peça 2/2: Quad com I para ALL CLEAR!',
        keyHint: 'CW (↑) + → → + SPACE',
        note: 'Gire a barra I verticalmente, mova 2 à direita (Coluna 8) e dê Hard Drop para Perfect Clear!',
        solutionSequence: [
          { type: 'rotate', dir: 'cw' },
          { type: 'move', dx: 1 },
          { type: 'move', dx: 1 },
        ],
      },
    ],
    steps: [
      {
        label: '1. Inverta J com 180° e encaixe na esquerda',
        keyHint: '180° (A) + ←←← + SPACE',
        pieceX: 0,
        pieceY: 3,
        rotation: 2,
        pieceOverride: 'J',
        note: 'Economize KPP usando 180° direto e feche o recorte das linhas 1–2 sem deixar buracos.',
      },
      {
        label: '2. Complete as 4 linhas com a barra I',
        keyHint: 'CW (↑) + → → + SPACE',
        pieceX: 5,
        pieceY: 4,
        rotation: 1,
        pieceOverride: 'I',
        note: 'Limpa o tabuleiro inteiro em 4 linhas simultâneas disparando ALL CLEAR (+10 ATK)!',
      },
    ],
    proTip:
      'No four.lol, aprender a visualizar caixas retangulares 4×4 e 4×6 é o segredo para encadear 5+ Perfect Clears seguidos.',
  },
];

export interface ImprovementTip {
  id: string;
  rankTarget: string;
  category: 'Finesse' | 'Stacking' | 'Speed & Handling' | 'Downstacking' | '180° & Spins';
  title: string;
  metricTarget: string;
  summary: string;
  drillSteps: string[];
}

export const IMPROVEMENT_TIPS: ImprovementTip[] = [
  {
    id: 'tip-finesse-2step',
    rankTarget: 'A → S+ Rank',
    category: 'Finesse',
    title: 'Domine 2-Step Finesse (Abaixo de 2.8 KPP)',
    metricTarget: 'Meta: ≥ 95% Finesse · ≤ 2.8 KPP',
    summary:
      'Qualquer coluna no tabuleiro 10x20 pode ser alcançada em no máximo 2 inputs horizontais: 1–2 toques do centro, ou DAS na parede + 0–1 toque de volta.',
    drillSteps: [
      'Treine 5 minutos por dia no modo FINESSE com "Reset on Fault" ativado antes do Sprint.',
      'Use rotação 180° (A) em vez de apertar CW duas vezes — economiza ~0.25 KPP imediatamente.',
      'Nunca corrija indo e voltando com toques curtos; confie no seu DAS na parede.',
    ],
  },
  {
    id: 'tip-63-stacking',
    rankTarget: 'S → SS / U Rank',
    category: 'Stacking',
    title: 'Empilhamento 6-3 para Sub-40s no Sprint',
    metricTarget: 'Meta: 2.0+ PPS · Poço na Coluna 7',
    summary:
      'Manter o poço de Quad na Coluna 7 (6 colunas à esquerda, 3 à direita) reduz drasticamente o deslocamento lateral das peças e mantém o Finesse ultra limpo.',
    drillSteps: [
      'Use J, L, O e pares S/Z nas 3 colunas da direita (Cols 8–10) com quase zero movimento horizontal.',
      'Confira o Heatmap de Posicionamento após cada 40L: a Coluna 7 deve aparecer como um canal limpo.',
      'Evite criar degraus de altura 3 que desperdiçam sua peça T.',
    ],
  },
  {
    id: 'tip-das-arr-tuning',
    rankTarget: 'S+ → U Rank',
    category: 'Speed & Handling',
    title: 'Calibre DAS, ARR 0ms e SDF Infinito',
    metricTarget: 'Meta: ARR 0ms · SDF ∞ · DAS 85–120ms',
    summary:
      'ARR lento cria um teto de velocidade perto de 1.8 PPS. Reduzir ARR para 0ms (teleporte na parede) e SDF para ∞ torna T-Spins e 180° tucks instantâneos.',
    drillSteps: [
      'Ative SDF ∞ primeiro para encaixar Z-Spins, I-Spins e TSDs sem esperar a peça cair.',
      'Reduza ARR para 0ms com DAS em 120–133ms e diminua 5ms por semana conforme os misdrops zerarem.',
      'Pratique contra o Bot em 1.8–2.6 PPS para acostumar o cérebro sob pressão real.',
    ],
  },
  {
    id: 'tip-allspins-b2b',
    rankTarget: 'SS → X Rank',
    category: '180° & Spins',
    title: 'Domine Aberturas four.lol (TKI-3, DT Cannon, SDPC) & All-Spins',
    metricTarget: 'Meta: B2B ×4+ Constante no Versus',
    summary:
      'Jogadores de nível X-Rank combinam aberturas do four.lol com Z-Spins, L/J-Spins e I-Spins no midgame para nunca perder Back-to-Back.',
    drillSteps: [
      'Complete os 17 treinos do Dojo four.lol até acertar TKI-3, DT Cannon, Imperial Cross e SDPC de olhos fechados.',
      'No Versus contra o Bot VinceHD, observe no feed quando ele prefere preservar B2B em vez de quebrar com Single.',
      'Combine 180° (A) com Soft Drop instantâneo para encaixes impossíveis em downstack.',
    ],
  },
  {
    id: 'tip-downstacking',
    rankTarget: 'SS → X Rank',
    category: 'Downstacking',
    title: 'Downstack Limpo & Leitura de 2–3 Peças à Frente',
    metricTarget: 'Meta: < 1.5 Peças por Linha de Lixo',
    summary:
      'Criar um buraco é recuperável; cobrir um buraco com 3 linhas extras é fatal. Planeje cada clear para expor imediatamente o próximo buraco de lixo.',
    drillSteps: [
      'Ative o modo "Watch & Learn" no VS Bot (VinceHD) e use o botão Step (1 movimento) para estudar como o bot destrava buracos.',
      'Olhe para a fila NEXT #1–#3 enquanto trava a peça atual — nunca espere a peça aparecer para decidir.',
      'Evite quebrar B2B com singles aleatórios a menos que eles abram direto o poço do lixo.',
    ],
  },
];
