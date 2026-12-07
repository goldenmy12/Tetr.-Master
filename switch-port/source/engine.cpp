#include "engine.hpp"
#include <algorithm>
#include <cmath>

namespace tetrio {

namespace {

constexpr float PI_F = 3.14159265f;

// Official TETR.IO Blitz cumulative line thresholds & gravity table (Levels 1..15)
int getBlitzLevelForLines(int totalLines) {
    static constexpr int thresholds[15] = {
        0, 3, 8, 15, 24, 35, 48, 63, 80, 99, 120, 144, 170, 198, 228
    };
    int lv = 1;
    for (int i = 0; i < 15; ++i) {
        if (totalLines >= thresholds[i]) lv = i + 1;
    }
    return lv;
}

float getBlitzGravityForLevel(int level) {
    static constexpr float table[15] = {
        0.0167f, 0.0259f, 0.0412f, 0.0670f, 0.1110f,
        0.1890f, 0.3300f, 0.5880f, 1.0800f, 2.0100f,
        3.8700f, 7.6200f, 15.400f, 20.000f, 20.000f
    };
    int idx = std::clamp(level - 1, 0, 14);
    return table[idx];
}

int getChainingB2BBonus(int b2bStreak) {
    // Classic TETR.IO B2B Chaining bonus table by streak count (b2bCount >= 1)
    if (b2bStreak <= 0) return 0;
    if (b2bStreak <= 2) return 1;
    if (b2bStreak <= 7) return 2;
    if (b2bStreak <= 23) return 3;
    if (b2bStreak <= 66) return 4;
    return 5;
}

void getPieceBoundsX(PieceType type, int rot, int& outMinDx, int& outMaxDx) {
    int p = static_cast<int>(type);
    if (p < 0 || p > 6) {
        outMinDx = 0;
        outMaxDx = 0;
        return;
    }
    int r = ((rot % 4) + 4) % 4;
    outMinDx = 99;
    outMaxDx = -99;
    for (int i = 0; i < 4; ++i) {
        int dx = PIECE_SHAPES[p][r][i][0];
        if (dx < outMinDx) outMinDx = dx;
        if (dx > outMaxDx) outMaxDx = dx;
    }
}

int computeHorizontalFinesseCost(PieceType type, int rot, int targetX, int rotCost) {
    int minDx = 0, maxDx = 0;
    getPieceBoundsX(type, rot, minDx, maxDx);
    const int minValidX = -minDx;
    const int maxValidX = BOARD_COLS - 1 - maxDx;
    const int clampedX = std::clamp(targetX, minValidX, maxValidX);

    const int directKeys = rotCost + std::abs(clampedX - 3);
    const int dasLeftKeys = rotCost + 1 + (clampedX - minValidX);
    const int dasRightKeys = rotCost + 1 + (maxValidX - clampedX);
    return std::min({directKeys, dasLeftKeys, dasRightKeys});
}

} // namespace

int computeOptimalFinesseKeys(PieceType type, int targetX, int targetRot) {
    if (type == PieceType::O) {
        return computeHorizontalFinesseCost(PieceType::O, 0, targetX, 0);
    }

    int rNorm = ((targetRot % 4) + 4) % 4;
    int candRots[2] = {rNorm, rNorm};
    int candCount = 1;
    if (type == PieceType::I || type == PieceType::S || type == PieceType::Z) {
        if (rNorm == 0 || rNorm == 2) {
            candRots[0] = 0;
            candRots[1] = 2;
        } else {
            candRots[0] = 1;
            candRots[1] = 3;
        }
        candCount = 2;
    }

    int tMinDx = 0, tMaxDx = 0;
    getPieceBoundsX(type, rNorm, tMinDx, tMaxDx);
    const int targetLeftCol = targetX + tMinDx;

    int bestKeys = 99;
    for (int ci = 0; ci < candCount; ++ci) {
        int rot = candRots[ci];
        int rMinDx = 0, rMaxDx = 0;
        getPieceBoundsX(type, rot, rMinDx, rMaxDx);
        const int equivX = targetLeftCol - rMinDx;
        const int rotCost = (rot == 0) ? 0 : 1; // CW, CCW, and 180° each take 1 keypress

        // Strategy A: Rotate at spawn, then move horizontally (tap or DAS-wall + tap)
        bestKeys = std::min(bestKeys, computeHorizontalFinesseCost(type, rot, equivX, rotCost));

        // Strategy B: DAS to wall in spawn state, then rotate (wall-kick finesse trick)
        if (rot != 0) {
            int sMinDx = 0, sMaxDx = 0;
            getPieceBoundsX(type, 0, sMinDx, sMaxDx);
            const int leftWallSpawnX = -sMinDx;
            const int rightWallSpawnX = BOARD_COLS - 1 - sMaxDx;

            const int leftAfterRotX = std::max(leftWallSpawnX, -rMinDx);
            const int distLeft = std::abs(equivX - leftAfterRotX);
            if (distLeft <= 1) {
                bestKeys = std::min(bestKeys, 1 + rotCost + distLeft);
            }

            const int rightAfterRotX = std::min(rightWallSpawnX, BOARD_COLS - 1 - rMaxDx);
            const int distRight = std::abs(equivX - rightAfterRotX);
            if (distRight <= 1) {
                bestKeys = std::min(bestKeys, 1 + rotCost + distRight);
            }
        }
    }
    return (bestKeys >= 99) ? 0 : bestKeys;
}

int calculateAttackValue(int lines,
                         SpinKind spin,
                         bool isB2B,
                         int combo,
                         bool isAllClear,
                         bool b2bCharging,
                         int b2bStreak,
                         bool clearedGarbage) {
    int base = 0;
    if (lines > 0) {
        if (spin == SpinKind::TSpin) {
            if (lines == 1) base = 2;
            else if (lines == 2) base = 4;
            else if (lines == 3) base = 6;
            else base = 10;
        } else if (spin == SpinKind::TSpinMini || spin == SpinKind::AllSpinMini) {
            if (lines == 1) base = 0;
            else if (lines == 2) base = 1;
            else base = 2;
        } else if (spin == SpinKind::AllSpin || spin == SpinKind::Spin180) {
            if (lines == 1) base = 1;
            else if (lines == 2) base = 3;
            else base = 5;
        } else {
            if (lines == 2) base = 1;
            else if (lines == 3) base = 2;
            else if (lines >= 4) base = 4;
        }
    }

    int b2bBonus = 0;
    if (isB2B && lines > 0) {
        b2bBonus = b2bCharging ? 1 : getChainingB2BBonus(b2bStreak);
    }

    // Official TETR.IO "Multiplier" Combo Formula
    double raw = static_cast<double>(base + b2bBonus);
    if (lines > 0 && combo >= 1) {
        if (raw > 0.0) {
            raw *= (1.0 + 0.25 * static_cast<double>(combo));
        } else if (combo >= 2) {
            raw = std::log(1.0 + 1.25 * static_cast<double>(combo));
        }
    }

    int atk = static_cast<int>(std::floor(raw + 1e-9));

    // TETR.IO Season 2 Garbage Special Bonus: +1 flat when clearing garbage with Quad or full Spin
    if (clearedGarbage && lines > 0 &&
        (lines >= 4 || spin == SpinKind::TSpin || spin == SpinKind::AllSpin || spin == SpinKind::Spin180)) {
        atk += 1;
    }

    // TETR.IO Season 2 All Clear sends +5 lines (and maintains/increments B2B)
    if (isAllClear) {
        atk += 5;
    }
    return atk;
}

bool isValidOnBoard(const BoardGrid& board, PieceType type, int x, int y, int rotation) {
    auto cells = getPieceCells(type, x, y, rotation);
    for (const auto& c : cells) {
        if (c.x < 0 || c.x >= BOARD_COLS || c.y >= TOTAL_ROWS) return false;
        if (c.y >= 0 && board[c.y][c.x] != PieceType::None) return false;
    }
    return true;
}

int getGhostYOnBoard(const BoardGrid& board, PieceType type, int x, int y, int rotation) {
    int gy = y;
    while (isValidOnBoard(board, type, x, gy + 1, rotation)) {
        ++gy;
    }
    return gy;
}

SpinKind detectSpinOnBoard(const BoardGrid& board, const ActivePiece& piece,
                           bool lastMoveWasRotate, RotationDir lastRotateDir, int lastKickIndex,
                           SpinRule rule) {
    if (!lastMoveWasRotate || piece.type == PieceType::O) return SpinKind::None;

    // Official TETR.IO 4-way Immobile check (must be blocked Left, Right, Up AND Down!)
    const bool immobile =
        !isValidOnBoard(board, piece.type, piece.x - 1, piece.y, piece.rotation) &&
        !isValidOnBoard(board, piece.type, piece.x + 1, piece.y, piece.rotation) &&
        !isValidOnBoard(board, piece.type, piece.x, piece.y - 1, piece.rotation) &&
        !isValidOnBoard(board, piece.type, piece.x, piece.y + 1, piece.rotation);

    if (piece.type == PieceType::T) {
        const int cx = piece.x + 1;
        const int cy = piece.y + 1;
        const int corners[4][2] = {
            {cx - 1, cy - 1},
            {cx + 1, cy - 1},
            {cx + 1, cy + 1},
            {cx - 1, cy + 1}
        };
        auto isBlocked = [&](int x, int y) {
            if (x < 0 || x >= BOARD_COLS || y >= TOTAL_ROWS) return true;
            if (y < 0) return false;
            return board[y][x] != PieceType::None;
        };
        int occupied = 0;
        bool cOcc[4]{};
        for (int i = 0; i < 4; ++i) {
            cOcc[i] = isBlocked(corners[i][0], corners[i][1]);
            if (cOcc[i]) ++occupied;
        }
        if (occupied >= 3) {
            static constexpr int frontIdx[4][2] = {{0, 1}, {1, 2}, {2, 3}, {3, 0}};
            int fCount = (cOcc[frontIdx[piece.rotation][0]] ? 1 : 0) +
                         (cOcc[frontIdx[piece.rotation][1]] ? 1 : 0);
            // 180° rotation into 3-corner T-slot or 5th kick (TST/Fin/Iso) = full T-Spin!
            if (fCount == 2 || lastKickIndex >= 4 || lastRotateDir == RotationDir::Rot180) {
                return SpinKind::TSpin;
            }
            return SpinKind::TSpinMini;
        }
        // All-Mini+ rule (TETR.IO Beta 1.5.0+ default): T failing 3-corner check but 4-way immobile = T-Spin Mini!
        if (rule != SpinRule::TSpinOnly && immobile) {
            return SpinKind::TSpinMini;
        }
        return SpinKind::None;
    }

    if (rule == SpinRule::TSpinOnly) {
        return SpinKind::None;
    }

    if (immobile) {
        if (rule == SpinRule::AllSpin) {
            return (lastRotateDir == RotationDir::Rot180) ? SpinKind::Spin180 : SpinKind::AllSpin;
        }
        // Official TETR.IO Season 2 All-Mini+: immobile non-T piece counts as All-Spin Mini
        return SpinKind::AllSpinMini;
    }
    return SpinKind::None;
}

int lockAndClearOnBoard(const BoardGrid& board, const ActivePiece& piece, BoardGrid& outBoard) {
    outBoard = board;
    auto cells = getPieceCells(piece.type, piece.x, piece.y, piece.rotation);
    for (const auto& c : cells) {
        if (c.y >= 0 && c.y < TOTAL_ROWS && c.x >= 0 && c.x < BOARD_COLS) {
            outBoard[c.y][c.x] = piece.type;
        }
    }

    int cleared = 0;
    int writeRow = TOTAL_ROWS - 1;
    for (int r = TOTAL_ROWS - 1; r >= 0; --r) {
        bool full = true;
        for (int c = 0; c < BOARD_COLS; ++c) {
            if (outBoard[r][c] == PieceType::None) {
                full = false;
                break;
            }
        }
        if (full) {
            ++cleared;
        } else {
            if (writeRow != r) {
                outBoard[writeRow] = outBoard[r];
            }
            --writeRow;
        }
    }
    for (int r = writeRow; r >= 0; --r) {
        outBoard[r].fill(PieceType::None);
    }
    return cleared;
}

bool isAllClearOnBoard(const BoardGrid& board, int solidRows) {
    const int limitRow = std::max(0, TOTAL_ROWS - solidRows);
    for (int r = 0; r < limitRow; ++r) {
        for (int c = 0; c < BOARD_COLS; ++c) {
            if (board[r][c] != PieceType::None) return false;
        }
    }
    return true;
}

namespace {

std::string buildCalloutLabel(int lines, SpinKind spin, PieceType piece, bool isAllClear, bool used180) {
    if (isAllClear) return "ALL CLEAR";
    const char* pName = "T";
    switch (piece) {
        case PieceType::I: pName = "I"; break;
        case PieceType::S: pName = "S"; break;
        case PieceType::Z: pName = "Z"; break;
        case PieceType::J: pName = "J"; break;
        case PieceType::L: pName = "L"; break;
        default: pName = "T"; break;
    }
    const char* lineWord = "";
    if (lines == 1) lineWord = "SINGLE";
    else if (lines == 2) lineWord = "DOUBLE";
    else if (lines == 3) lineWord = "TRIPLE";
    else if (lines >= 4) lineWord = "QUAD";

    std::string prefix180 = used180 ? "180 " : "";
    if (spin == SpinKind::TSpin) {
        if (lines == 0) return prefix180 + "T-SPIN";
        return prefix180 + "T-SPIN " + lineWord;
    }
    if (spin == SpinKind::TSpinMini) {
        if (lines == 0) return "T-SPIN MINI";
        return std::string("T-SPIN MINI ") + lineWord;
    }
    if (spin == SpinKind::AllSpinMini) {
        if (lines == 0) return std::string(pName) + "-SPIN MINI";
        return std::string(pName) + "-SPIN MINI " + lineWord;
    }
    if (spin == SpinKind::Spin180) {
        if (lines == 0) return std::string("180 ") + pName + "-SPIN";
        return std::string("180 ") + pName + "-SPIN " + lineWord;
    }
    if (spin == SpinKind::AllSpin) {
        if (lines == 0) return std::string(pName) + "-SPIN";
        return prefix180 + pName + "-SPIN " + lineWord;
    }
    if (lines >= 4) return "QUAD";
    if (lines == 3) return "TRIPLE";
    if (lines == 2) return "DOUBLE";
    if (lines == 1) return "SINGLE";
    return "";
}

uint32_t fxRandState = 0xCAFEBABEu;
float fxRand01() {
    uint32_t x = fxRandState;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    fxRandState = x ? x : 0x12345678u;
    return static_cast<float>(fxRandState & 0xFFFFu) / 65535.0f;
}

} // namespace

// ============================================================================
// Offline four.lol Competitive Manual & Interactive Spin Dojo Library (14 Drills)
// ============================================================================
const std::vector<DojoDrill>& getDojoDrills() {
    static const std::vector<DojoDrill> drills = {
        {
            "tki3",
            "TKI-3 (CASTLE TOP)",
            "FOUR.LOL OPENER",
            {
                "1. Comece com I deitado no chao esquerdo (col 1-4).",
                "2. Encaixe L/J formando o teto (overhang) sobre col 3.",
                "3. O/S/Z fecham o lado direito mantendo B2B pronto.",
                "PRATICA: Desca o T no encaixe e gire CW/CCW para TSD!"
            },
            {
                "..........",
                "..........",
                "..........",
                "..........",
                "..........",
                "GG..GGGGGG",
                "GG...GGGGG",
                "GGG.GGGGGG"
            },
            {
                {PieceType::T, 2, BUFFER_ROWS + 17, 2, true, false, false, 2,
                 "T-SPIN DOUBLE", "Desca T no encaixe (X=2) e gire CCW/CW para TSD"}
            }
        },
        {
            "dt-cannon",
            "DT CANNON (TSD -> TST)",
            "FOUR.LOL OPENER",
            {
                "1. Saco 1: Monte o gancho L/J esquerdo + base de 3 linhas.",
                "2. Saco 2: Feche o teto superior criando 2 slots de T.",
                "3. Dispare TSD (4 ATK) + TST (7 ATK B2B) = 11 linhas!",
                "PRATICA: Execute o TSD no topo e depois o TST embaixo!"
            },
            {
                "..........",
                "..........",
                "GGG..GGGGG",
                "GGGG..GGGG",
                "GG...GGGGG",
                "GG..GGGGGG",
                "GGG.GGGGGG",
                "GGG.GGGGGG"
            },
            {
                {PieceType::T, 2, BUFFER_ROWS + 15, 2, true, false, false, 2,
                 "ETAPA 1: TSD", "Encaixe T no teto superior e gire para T-Spin Double"},
                {PieceType::T, 2, BUFFER_ROWS + 17, 1, true, false, false, 3,
                 "ETAPA 2: TST", "Coloque T vertical na col 3 e gire para kick #5 TST"}
            }
        },
        {
            "pco-finish",
            "PERFECT CLEAR OPENER (PCO)",
            "FOUR.LOL OPENER",
            {
                "1. Saco 1: Monte uma caixa 4x4 limpa em um lado (6 cols).",
                "2. Deixe um espaco exato de 4x4 no outro lado para 3 pecas.",
                "3. Saco 2: Resolva o All Clear (+5 ATK e mantem B2B!).",
                "PRATICA: Coloque I vertical e limpe o resto com T!"
            },
            {
                "..........",
                "..........",
                "..........",
                "..........",
                "GGGGGG....",
                "GGGGGG...G",
                "GGGGGG..GG",
                "GGGGGG...G"
            },
            {
                {PieceType::I, 6, BUFFER_ROWS + 16, 1, false, false, false, 0,
                 "ETAPA 1: COLOQUE I", "Desca I vertical na col 8/9 fechando a caixa PC"},
                {PieceType::T, 6, BUFFER_ROWS + 17, 1, false, true, false, 4,
                 "ETAPA 2: ALL CLEAR!", "Limpe as linhas restantes para 100% Perfect Clear"}
            }
        },
        {
            "mko-stack",
            "MKO STACKING (TSD)",
            "FOUR.LOL OPENER",
            {
                "1. Monte J/L + O no canto formando 3 linhas planas.",
                "2. Z/S cria o teto limpo sem criar buracos no stack.",
                "3. Permite seguir para TSD, 4-Wide ou PC no 2o saco.",
                "PRATICA: Gire T no encaixe central para TSD limpo!"
            },
            {
                "..........",
                "..........",
                "..........",
                "..........",
                "..........",
                "GGG..GGGGG",
                "GGG...GGGG",
                "GGGG.GGGGG"
            },
            {
                {PieceType::T, 3, BUFFER_ROWS + 17, 2, true, false, false, 2,
                 "MKO TSD", "Encaixe T na col 4 e gire para T-Spin Double"}
            }
        },
        {
            "sdpc-opener",
            "SDPC (SINGLE-DOUBLE PC)",
            "FOUR.LOL OPENER",
            {
                "1. Abertura moderna: faz TSS + TSD levando a PC no saco 3.",
                "2. Muito forte em Tetra League por acumular B2B rapido.",
                "3. Mantenha a paridade da caixa direita sempre nivelada.",
                "PRATICA: Faca o TSD da transicao SDPC!"
            },
            {
                "..........",
                "..........",
                "..........",
                "..........",
                "..........",
                "GGGGG..GGG",
                "GGGG...GGG",
                "GGGGG.GGGG"
            },
            {
                {PieceType::T, 4, BUFFER_ROWS + 17, 2, true, false, false, 2,
                 "SDPC TSD", "Gire T no slot direito para disparar o TSD"}
            }
        },
        {
            "albatross",
            "ALBATROSS SPECIAL",
            "FOUR.LOL OPENER",
            {
                "1. Saco 1: L/J + I/O criam TSD imediato de 2 linhas.",
                "2. Saco 2: Converte direto em TST ou PC de 6 linhas!",
                "3. Uma das aberturas mais agressivas do four.lol.",
                "PRATICA: Encaixe o TSD inicial do Albatross!"
            },
            {
                "..........",
                "..........",
                "..........",
                "..........",
                "..........",
                "GGGGGG..GG",
                "GGGGG...GG",
                "GGGGGG.GGG"
            },
            {
                {PieceType::T, 5, BUFFER_ROWS + 17, 2, true, false, false, 2,
                 "ALBATROSS TSD", "Desca T no teto direito e gire CW/CCW"}
            }
        },
        {
            "stsd",
            "STSD (SUPER T-SPIN DOUBLE)",
            "FOUR.LOL T-SPINS",
            {
                "1. Cria DOIS T-Spin Doubles empilhados no mesmo poco.",
                "2. Usa o kick #5 do SRS+ (mesma mecanica do TST!).",
                "3. Mantem o tabuleiro plano e empilha B2B x2 facil.",
                "PRATICA: Gire T vertical para o kick STSD!"
            },
            {
                "..........",
                "..........",
                "..........",
                "GGG..GGGGG",
                "GG...GGGGG",
                "GGG.GGGGGG",
                "GG..GGGGGG",
                "GGG.GGGGGG"
            },
            {
                {PieceType::T, 2, BUFFER_ROWS + 15, 2, true, false, false, 2,
                 "STSD #1", "Desca T e gire para o primeiro TSD"},
                {PieceType::T, 2, BUFFER_ROWS + 17, 2, true, false, false, 2,
                 "STSD #2", "Repita no segundo slot para B2B TSD!"}
            }
        },
        {
            "imperial-cross",
            "IMPERIAL CROSS",
            "FOUR.LOL T-SPINS",
            {
                "1. Dois TSDs em cruz (vertical) no meio do jogo.",
                "2. Monte 2 linhas com furo central + 2 overhangs opostos.",
                "3. Gera 9+ linhas de ataque com B2B em 2 pecas T.",
                "PRATICA: Execute o TSD superior da cruz!"
            },
            {
                "..........",
                "..........",
                "..........",
                "..........",
                "..........",
                "GGGG..GGGG",
                "GGG...GGGG",
                "GGGG.GGGGG"
            },
            {
                {PieceType::T, 3, BUFFER_ROWS + 17, 2, true, false, false, 2,
                 "IMPERIAL TSD", "Gire T no centro da cruz para T-Spin Double"}
            }
        },
        {
            "stmb-cave",
            "DONATION / STMB CAVE",
            "FOUR.LOL MIDGAME",
            {
                "1. Doacao: coloque um overhang temporario sobre o poco.",
                "2. Limpe o TSD e o pouco original volta intacto embaixo!",
                "3. Essencial no midgame para nao depender so de Quad.",
                "PRATICA: Encaixe T na caverna lateral direita!"
            },
            {
                "..........",
                "..........",
                "..........",
                "..........",
                "..........",
                "GGGGGGG..G",
                "GGGGGG...G",
                "GGGGGGG.GG"
            },
            {
                {PieceType::T, 6, BUFFER_ROWS + 17, 2, true, false, false, 2,
                 "STMB CAVE TSD", "Encaixe T sob o teto da caverna direita"}
            }
        },
        {
            "spin-180",
            "180 DEG T-SPIN (SRS+)",
            "FOUR.LOL 180 TECH",
            {
                "1. O giro 180 (X/Y) pula direto para o slot sem 2 giros.",
                "2. Economiza 1 tecla de Finesse e preserva dano integral!",
                "3. Ideal para encaixes rapidos sob pressao de lixo.",
                "PRATICA: Posicione T sobre o slot e aperte 180!"
            },
            {
                "..........",
                "..........",
                "..........",
                "..........",
                "..........",
                "GGGG..GGGG",
                "GGG...GGGG",
                "GGGG.GGGGG"
            },
            {
                {PieceType::T, 3, BUFFER_ROWS + 17, 2, true, false, false, 2,
                 "180 T-SPIN DOUBLE", "Posicione T sobre o slot e pressione 180 (X/Y)"}
            }
        },
        {
            "z-spin",
            "Z-SPIN DOUBLE (SRS+)",
            "ALL-SPIN MASTERY",
            {
                "1. Regra All-Mini+ / All-Spin: peca Z imovel nas 4 direcoes.",
                "2. Desca Z em pe (rot 3) encostado no overhang direito.",
                "3. Gire CCW para encaixar sob o teto mantendo B2B!",
                "PRATICA: Faca o Z-Spin Double na col 5!"
            },
            {
                "..........",
                "..........",
                "..........",
                "..........",
                "..........",
                "GGGGG..GGG",
                "GGGG..GGGG",
                "GGGGG..GGG"
            },
            {
                {PieceType::Z, 4, BUFFER_ROWS + 17, 2, true, false, false, 2,
                 "Z-SPIN DOUBLE", "Desca Z vertical (rot 3) na col 5 e gire CCW"}
            }
        },
        {
            "s-spin",
            "S-SPIN DOUBLE (SRS+)",
            "ALL-SPIN MASTERY",
            {
                "1. Espelho do Z-Spin: use S vertical (rot 1) na esquerda.",
                "2. Gire CW para encaixar sob o overhang sem deixar buracos.",
                "3. Mantem B2B e limpa 2 linhas no downstack!",
                "PRATICA: Faca o S-Spin Double na col 4!"
            },
            {
                "..........",
                "..........",
                "..........",
                "..........",
                "..........",
                "GGG..GGGGG",
                "GGGG..GGGG",
                "GGG..GGGGG"
            },
            {
                {PieceType::S, 3, BUFFER_ROWS + 17, 2, true, false, false, 2,
                 "S-SPIN DOUBLE", "Desca S vertical (rot 1) na col 3 e gire CW"}
            }
        },
        {
            "i-spin",
            "I-SPIN KICK (HORIZONTAL)",
            "ALL-SPIN MASTERY",
            {
                "1. No SRS+ a peca I tem kicks simetricos para encaixar.",
                "2. Desca I vertical no poco direito e gire CW/CCW.",
                "3. Salva downstacks apertados e mantem B2B vivo!",
                "PRATICA: Desca I vertical na col 8 e gire CW!"
            },
            {
                "..........",
                "..........",
                "..........",
                "..........",
                "..........",
                "GGGGGG....",
                "GGGGGG...G",
                "GGGGGGGG.G"
            },
            {
                {PieceType::I, 6, BUFFER_ROWS + 17, 0, true, false, false, 1,
                 "I-SPIN SINGLE", "Desca I vertical na col 8 e gire CW para chutar"}
            }
        },
        {
            "l-spin",
            "L-SPIN DOUBLE (HOOK)",
            "ALL-SPIN MASTERY",
            {
                "1. L-Spin e J-Spin limpam buracos fundos sem desperdicars T.",
                "2. Desca L vertical (rot 1) alinhado ao teto central.",
                "3. Gire CW para enganchar sob o overhang!",
                "PRATICA: Enganche L para L-Spin Double!"
            },
            {
                "..........",
                "..........",
                "..........",
                "..........",
                "..........",
                "GGGG..GGGG",
                "GGGG...GGG",
                "GGGG.GGGGG"
            },
            {
                {PieceType::L, 4, BUFFER_ROWS + 17, 2, true, false, false, 2,
                 "L-SPIN DOUBLE", "Desca L vertical (rot 1) na col 4 e gire CW"}
            }
        }
    };
    return drills;
}

// ============================================================================
// TetrisEngine Implementation
// ============================================================================
TetrisEngine::TetrisEngine() {
    reset(GameMode::Sprint40, 0x1337420u, 0);
}

void TetrisEngine::setMechanicsConfig(SpinRule spinRule, bool b2bCharging, bool stride7Bag, uint16_t zenithMods) {
    m_spinRule = spinRule;
    m_b2bCharging = b2bCharging;
    m_stride7Bag = stride7Bag;
    m_zenithMods = zenithMods;
}

void TetrisEngine::setZenConfig(const ZenConfig& zcfg) {
    m_zenCfg = zcfg;
    m_zenCheeseTimerMs = std::max(1, m_zenCfg.cheeseTimerSec) * 1000.0;
}

SpinRule TetrisEngine::effectiveSpinRule() const {
    if (m_mode == GameMode::Blitz) {
        return SpinRule::TSpinOnly; // Official TETR.IO Blitz uses 3-corner T-Spin only
    }
    if (m_mode == GameMode::Dojo) {
        return SpinRule::AllSpin;   // Dojo drills teach full All-Spins & T-Spins
    }
    if (m_mode == GameMode::Zen) {
        return m_zenCfg.spinRule;   // Custom Zen sidebar spin rule
    }
    if (m_mode == GameMode::ZenithTower && (m_zenithMods & ZenithMod_AllSpin) != 0) {
        return SpinRule::AllSpin;
    }
    return m_spinRule;
}

bool TetrisEngine::isHoldAllowed() const {
    if (m_mode == GameMode::ZenithTower && (m_zenithMods & ZenithMod_NoHold) != 0) {
        return false;
    }
    return true;
}

bool TetrisEngine::isInvisibleModActive() const {
    return (m_mode == GameMode::ZenithTower) && ((m_zenithMods & ZenithMod_Invisible) != 0);
}

uint32_t TetrisEngine::nextRand() {
    uint32_t x = m_rngState;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    m_rngState = x ? x : 0xA5A55A5Au;
    return m_rngState;
}

void TetrisEngine::refillBag(bool isOpeningBag) {
    std::array<PieceType, 7> bag = {
        PieceType::I, PieceType::O, PieceType::T, PieceType::S,
        PieceType::Z, PieceType::J, PieceType::L
    };
    for (int i = 6; i > 0; --i) {
        int j = static_cast<int>(nextRand() % static_cast<uint32_t>(i + 1));
        std::swap(bag[i], bag[j]);
    }
    // Stride 7-bag option: guarantee first piece is I, J, L, or T (never S, Z, or O)
    if (isOpeningBag && m_stride7Bag) {
        if (bag[0] == PieceType::S || bag[0] == PieceType::Z || bag[0] == PieceType::O) {
            for (int i = 1; i < 7; ++i) {
                if (bag[i] != PieceType::S && bag[i] != PieceType::Z && bag[i] != PieceType::O) {
                    std::swap(bag[0], bag[i]);
                    break;
                }
            }
        }
    }
    for (PieceType p : bag) {
        m_queue.push_back(p);
    }
}

PieceType TetrisEngine::popNextPiece() {
    while (m_queue.size() < 14) {
        refillBag(false);
    }
    PieceType p = m_queue.front();
    m_queue.erase(m_queue.begin());
    return p;
}

std::array<PieceType, 5> TetrisEngine::nextQueue() const {
    std::array<PieceType, 5> out{};
    for (int i = 0; i < 5; ++i) {
        out[i] = (i < static_cast<int>(m_queue.size())) ? m_queue[i] : PieceType::I;
    }
    return out;
}

void TetrisEngine::reset(GameMode mode, uint32_t seed, int dojoDrillIndex) {
    m_mode = mode;
    m_rngState = (seed != 0) ? seed : (m_rngState + 0x9E3779B9u);
    for (auto& row : m_board) {
        row.fill(PieceType::None);
    }
    m_hold = PieceType::None;
    m_holdUsed = false;
    m_queue.clear();
    m_stats = LiveStats{};
    m_stats.targetLines = (mode == GameMode::Sprint40) ? 40 : 0;
    m_stats.timeRemainingMs = (mode == GameMode::Blitz) ? BLITZ_DURATION_MS : 0.0;
    m_finished = false;
    m_topOut = false;
    m_gravityAcc = 0.0;
    m_lockTimerMs = 0.0;
    m_lockResets = 0;
    m_lastMoveWasRotate = false;
    m_lastKickIndex = 0;
    m_usedSoftDropThisTurn = false;
    m_garbageQueue.clear();
    m_lastGarbageHole = static_cast<int>(nextRand() % BOARD_COLS);
    m_solidRows = 0;
    m_zenithAttackTimerMs = ((m_zenithMods & ZenithMod_Expert) != 0) ? 3400.0 : 4800.0;
    m_dojoCompleted = false;
    m_dojoFeedback.clear();

    if (mode == GameMode::Dojo) {
        loadDojoDrill(dojoDrillIndex);
    } else {
        refillBag(true);
        refillBag(false);
        spawnPiece();
    }
}

void TetrisEngine::loadDojoDrill(int drillIndex) {
    const auto& drills = getDojoDrills();
    int n = static_cast<int>(drills.size());
    m_dojoIndex = ((drillIndex % n) + n) % n;
    m_dojoStageIndex = 0;
    m_dojoCompleted = false;
    m_dojoFeedback.clear();
    m_finished = false;
    m_topOut = false;
    m_hold = PieceType::None;
    m_holdUsed = false;
    m_gravityAcc = 0.0;
    m_lockTimerMs = 0.0;
    m_lockResets = 0;
    m_solidRows = 0;
    m_garbageQueue.clear();

    for (auto& row : m_board) {
        row.fill(PieceType::None);
    }

    const DojoDrill& d = drills[m_dojoIndex];
    const int baseRow = TOTAL_ROWS - 8;
    for (int r = 0; r < 8; ++r) {
        const char* line = d.grid[r];
        for (int c = 0; c < BOARD_COLS; ++c) {
            if (line[c] == '\0') break;
            m_board[baseRow + r][c] = (line[c] == 'G' || line[c] == '#') ? PieceType::Garbage : PieceType::None;
        }
    }

    m_queue.clear();
    for (size_t i = 1; i < d.stages.size(); ++i) {
        m_queue.push_back(d.stages[i].piece);
    }
    refillBag(false);
    spawnPiece(d.stages.empty() ? PieceType::T : d.stages[0].piece);
}

void TetrisEngine::reloadCurrentDojoDrill() {
    loadDojoDrill(m_dojoIndex);
}

const DojoDrill& TetrisEngine::currentDojoDrill() const {
    const auto& drills = getDojoDrills();
    return drills[m_dojoIndex % static_cast<int>(drills.size())];
}

const DrillStage* TetrisEngine::currentDojoStage() const {
    const auto& d = currentDojoDrill();
    if (m_dojoStageIndex < 0 || m_dojoStageIndex >= static_cast<int>(d.stages.size())) {
        return nullptr;
    }
    return &d.stages[m_dojoStageIndex];
}

bool TetrisEngine::isValidPosition(PieceType type, int x, int y, int rotation) const {
    return isValidOnBoard(m_board, type, x, y, rotation);
}

int TetrisEngine::getGhostY() const {
    return getGhostYOnBoard(m_board, m_active.type, m_active.x, m_active.y, m_active.rotation);
}

bool TetrisEngine::isOnGround() const {
    return !isValidPosition(m_active.type, m_active.x, m_active.y + 1, m_active.rotation);
}

int TetrisEngine::getMaxStackHeight() const {
    for (int r = BUFFER_ROWS - 4; r < TOTAL_ROWS; ++r) {
        if (r < 0) continue;
        for (int c = 0; c < BOARD_COLS; ++c) {
            if (m_board[r][c] != PieceType::None) {
                return TOTAL_ROWS - r;
            }
        }
    }
    return 0;
}

void TetrisEngine::spawnPiece(PieceType forcedType, bool afterLineClear, bool* outClutchSpawn) {
    if (outClutchSpawn) *outClutchSpawn = false;
    PieceType next = (forcedType != PieceType::None) ? forcedType : popNextPiece();
    m_active.type = next;
    m_active.x = 3;
    m_active.y = BUFFER_ROWS - 2;
    m_active.rotation = 0;
    m_holdUsed = false;
    m_gravityAcc = 0.0;
    m_lockTimerMs = 0.0;
    m_lockResets = 0;
    m_lowestYReached = m_active.y;
    m_lastMoveWasRotate = false;
    m_lastKickIndex = 0;
    m_pieceKeysThisTurn = 0;
    m_usedSoftDropThisTurn = false;

    if (!isValidPosition(m_active.type, m_active.x, m_active.y, m_active.rotation)) {
        // Official TETR.IO Clutch Clear (Beta 1.5.0): if a line clear happened or buffer space exists above stack, push up!
        int maxPushRows = afterLineClear ? 4 : 1;
        bool rescued = false;
        for (int lift = 1; lift <= maxPushRows; ++lift) {
            if (isValidPosition(m_active.type, m_active.x, m_active.y - lift, m_active.rotation)) {
                m_active.y -= lift;
                m_lowestYReached = m_active.y;
                rescued = true;
                if (afterLineClear && outClutchSpawn) {
                    *outClutchSpawn = true;
                }
                break;
            }
        }
        if (!rescued) {
            if (m_mode == GameMode::Zen) {
                for (auto& row : m_board) row.fill(PieceType::None);
            } else {
                m_topOut = true;
                m_finished = true;
            }
        }
    }
}

void TetrisEngine::resetLockDelayIfAllowed() {
    if (isOnGround() && m_lockResets < MAX_LOCK_RESETS) {
        m_lockTimerMs = 0.0;
        ++m_lockResets;
    }
}

bool TetrisEngine::moveHorizontal(int dx) {
    if (m_finished) return false;
    if (isValidPosition(m_active.type, m_active.x + dx, m_active.y, m_active.rotation)) {
        m_active.x += dx;
        m_lastMoveWasRotate = false;
        ++m_pieceKeysThisTurn;
        resetLockDelayIfAllowed();
        return true;
    }
    return false;
}

int TetrisEngine::moveToWall(int dx) {
    int before = m_pieceKeysThisTurn;
    int moved = 0;
    while (moveHorizontal(dx)) {
        ++moved;
    }
    // DAS-to-wall counts as a single optimal horizontal gesture for Finesse
    if (moved > 0) {
        m_pieceKeysThisTurn = before + 1;
    }
    return moved;
}

bool TetrisEngine::softDropStep() {
    if (m_finished) return false;
    if (isValidPosition(m_active.type, m_active.x, m_active.y + 1, m_active.rotation)) {
        m_active.y += 1;
        m_stats.score += 1; // Soft drop = 1 pt/cell (not multiplied by level per TETR.IO manual)
        m_lastMoveWasRotate = false;
        m_usedSoftDropThisTurn = true;
        if (m_active.y > m_lowestYReached) {
            m_lowestYReached = m_active.y;
            m_lockTimerMs = 0.0;
            m_lockResets = 0;
        }
        return true;
    }
    return false;
}

int TetrisEngine::softDropInstant() {
    int steps = 0;
    while (softDropStep()) {
        ++steps;
    }
    return steps;
}

RotateResult TetrisEngine::rotate(RotationDir dir) {
    RotateResult res{};
    if (m_finished) return res;

    int from = m_active.rotation;
    int to = getNextRotation(from, dir);
    KickList kicks = getWallKicks(m_active.type, from, to, dir);

    for (int i = 0; i < kicks.count; ++i) {
        int nx = m_active.x + kicks.offsets[i].first;
        int ny = m_active.y + kicks.offsets[i].second;
        if (isValidPosition(m_active.type, nx, ny, to)) {
            m_active.x = nx;
            m_active.y = ny;
            m_active.rotation = to;
            m_lastMoveWasRotate = true;
            m_lastKickIndex = i;
            m_lastRotateDir = dir;
            if (m_active.y > m_lowestYReached) {
                m_lowestYReached = m_active.y;
                m_lockTimerMs = 0.0;
                m_lockResets = 0;
            } else {
                resetLockDelayIfAllowed();
            }
            ++m_pieceKeysThisTurn;
            res.rotated = true;
            res.used180 = (dir == RotationDir::Rot180);
            res.isSpinSlot = (detectSpin() != SpinKind::None);
            return res;
        }
    }
    return res;
}

bool TetrisEngine::holdPiece() {
    if (m_finished || m_holdUsed || !isHoldAllowed()) return false;
    PieceType current = m_active.type;
    if (m_hold == PieceType::None) {
        m_hold = current;
        spawnPiece();
    } else {
        PieceType swapped = m_hold;
        m_hold = current;
        spawnPiece(swapped);
    }
    m_holdUsed = !(m_mode == GameMode::Zen && m_zenCfg.infiniteHold);
    m_pieceKeysThisTurn = 0;
    m_usedSoftDropThisTurn = false;
    return true;
}

void TetrisEngine::applyIrsIhs(bool holdHeld, bool cwHeld, bool ccwHeld, bool rot180Held,
                               bool& outIhsTriggered, bool& outIrsTriggered) {
    outIhsTriggered = false;
    outIrsTriggered = false;
    if (m_finished) return;

    if (holdHeld && !m_holdUsed && isHoldAllowed()) {
        if (holdPiece()) {
            outIhsTriggered = true;
        }
    }
    if (m_finished) return;

    if (rot180Held) {
        if (rotate(RotationDir::Rot180).rotated) outIrsTriggered = true;
    } else if (cwHeld && !ccwHeld) {
        if (rotate(RotationDir::CW).rotated) outIrsTriggered = true;
    } else if (ccwHeld && !cwHeld) {
        if (rotate(RotationDir::CCW).rotated) outIrsTriggered = true;
    }
}

SpinKind TetrisEngine::detectSpin() const {
    return detectSpinOnBoard(m_board, m_active, m_lastMoveWasRotate, m_lastRotateDir, m_lastKickIndex, effectiveSpinRule());
}

bool TetrisEngine::isAllClearBoard() const {
    return isAllClearOnBoard(m_board, m_solidRows);
}

int TetrisEngine::pickNextGarbageHole(int avoidCol) {
    if (avoidCol >= 0 && avoidCol < BOARD_COLS) {
        int offset = 1 + static_cast<int>(nextRand() % (BOARD_COLS - 1));
        return (avoidCol + offset) % BOARD_COLS;
    }
    return static_cast<int>(nextRand() % BOARD_COLS);
}

int TetrisEngine::pendingGarbage() const {
    int sum = 0;
    for (const auto& pkt : m_garbageQueue) sum += pkt.lines;
    return sum;
}

int TetrisEngine::activeGarbage() const {
    int sum = 0;
    for (const auto& pkt : m_garbageQueue) {
        if (pkt.travelRemainingMs <= 0.0) sum += pkt.lines;
    }
    return sum;
}

int TetrisEngine::travelingGarbage() const {
    int sum = 0;
    for (const auto& pkt : m_garbageQueue) {
        if (pkt.travelRemainingMs > 0.0) sum += pkt.lines;
    }
    return sum;
}

void TetrisEngine::addIncomingGarbage(int lines, double travelDelayMs) {
    if (lines <= 0 || m_finished) return;

    int scaledLines = lines;
    if (m_mode == GameMode::ZenithTower) {
        double mult = 1.0;
        if (m_stats.fatigueStage >= 4) mult = 1.50;
        else if (m_stats.fatigueStage >= 2) mult = 1.25;
        if ((m_zenithMods & ZenithMod_Volatile) != 0) mult *= 2.0;
        scaledLines = std::max(1, static_cast<int>(std::round(scaledLines * mult)));
    }

    int curTotal = pendingGarbage();
    int room = std::max(0, 24 - curTotal);
    int toAdd = std::min(scaledLines, room);
    if (toAdd <= 0) return;

    // Official TETR.IO Change-on-Attack: each incoming attack packet picks a fresh hole column!
    m_lastGarbageHole = pickNextGarbageHole(m_lastGarbageHole);
    int hole2 = -1;
    if (m_mode == GameMode::ZenithTower && (m_zenithMods & ZenithMod_DoubleHole) != 0) {
        hole2 = pickNextGarbageHole(m_lastGarbageHole);
    }

    GarbagePacket pkt{};
    pkt.lines = toAdd;
    pkt.travelRemainingMs = std::max(0.0, travelDelayMs);
    pkt.holeCol = m_lastGarbageHole;
    pkt.holeCol2 = hole2;
    m_garbageQueue.push_back(pkt);
}

void TetrisEngine::addIncomingSurge(int totalSurgeLines, double baseTravelMs) {
    if (totalSurgeLines <= 0 || m_finished) return;
    // TETR.IO Season 2 Surge splits into 3 consecutive attack waves (remainder goes to 1st, then 2nd)
    int base = totalSurgeLines / 3;
    int rem = totalSurgeLines % 3;
    int parts[3] = {
        base + (rem >= 1 ? 1 : 0),
        base + (rem >= 2 ? 1 : 0),
        base
    };
    for (int i = 0; i < 3; ++i) {
        if (parts[i] > 0) {
            addIncomingGarbage(parts[i], baseTravelMs + i * 140.0);
        }
    }
}

bool TetrisEngine::pushGarbageRows(int count, int holeCol, int holeCol2, bool messierPerRow) {
    if (count <= 0) return false;
    const int topPlayableLimit = std::max(0, TOTAL_ROWS - m_solidRows);
    count = std::min(count, topPlayableLimit);
    if (count <= 0) return true;

    bool overflowed = false;
    for (int r = 0; r < count; ++r) {
        for (int c = 0; c < BOARD_COLS; ++c) {
            if (m_board[r][c] != PieceType::None) {
                overflowed = true;
            }
        }
    }
    // Shift playable rows upward above solid fatigue rows
    for (int r = 0; r < topPlayableLimit - count; ++r) {
        m_board[r] = m_board[r + count];
    }

    int h1 = std::clamp(holeCol, 0, BOARD_COLS - 1);
    int h2 = holeCol2;
    for (int r = topPlayableLimit - count; r < topPlayableLimit; ++r) {
        if (messierPerRow && r > topPlayableLimit - count && (nextRand() % 100) < 42) {
            h1 = pickNextGarbageHole(h1);
            if (h2 >= 0) h2 = pickNextGarbageHole(h1);
        }
        m_board[r].fill(PieceType::Garbage);
        m_board[r][h1] = PieceType::None;
        if (h2 >= 0 && h2 < BOARD_COLS) {
            m_board[r][h2] = PieceType::None;
        }
    }
    return overflowed;
}

bool TetrisEngine::pushSolidFatigueRows(int count) {
    if (count <= 0) return false;
    count = std::min(count, TOTAL_ROWS - m_solidRows);
    if (count <= 0) return true;

    bool overflowed = false;
    for (int r = 0; r < count; ++r) {
        for (int c = 0; c < BOARD_COLS; ++c) {
            if (m_board[r][c] != PieceType::None) overflowed = true;
        }
    }
    for (int r = 0; r < TOTAL_ROWS - count; ++r) {
        m_board[r] = m_board[r + count];
    }
    for (int r = TOTAL_ROWS - count; r < TOTAL_ROWS; ++r) {
        m_board[r].fill(PieceType::Garbage);
    }
    m_solidRows += count;
    // Also nudge active piece upward so solid rows don't overlap active piece mid-fall
    while (!isValidPosition(m_active.type, m_active.x, m_active.y, m_active.rotation) && m_active.y > 0) {
        m_active.y -= 1;
    }
    return overflowed;
}

ClearEvent TetrisEngine::applyBotMove(const ActivePiece& target, bool useHold,
                                      SpinKind spin, RotationDir lastRotDir, int kickIndex) {
    if (m_finished) return ClearEvent{};
    if (useHold && !m_holdUsed) {
        holdPiece();
        if (m_finished) return ClearEvent{};
    }
    m_active = target;
    m_lastMoveWasRotate = (spin != SpinKind::None);
    m_lastRotateDir = lastRotDir;
    m_lastKickIndex = kickIndex;
    return lockActivePiece(0);
}

HardDropResult TetrisEngine::hardDrop() {
    HardDropResult res{};
    if (m_finished) return res;

    res.startY = m_active.y;
    int gy = getGhostY();
    res.droppedRows = gy - m_active.y;
    m_active.y = gy;
    if (res.droppedRows > 0) {
        m_lastMoveWasRotate = false;
    }
    res.landedCells = getPieceCells(m_active.type, m_active.x, m_active.y, m_active.rotation);
    res.lockedPiece = m_active.type;
    res.clearEvent = lockActivePiece(res.droppedRows * 2);
    return res;
}

ClearEvent TetrisEngine::lockActivePiece(int dropBonusPoints) {
    ClearEvent ev{};
    if (m_finished) return ev;

    ActivePiece placed = m_active;
    SpinKind spin = detectSpin();
    bool used180 = (m_lastMoveWasRotate && m_lastRotateDir == RotationDir::Rot180);

    auto cells = getPieceCells(placed.type, placed.x, placed.y, placed.rotation);
    ev.lockedCells = cells;
    for (const auto& c : cells) {
        if (c.y >= 0 && c.y < TOTAL_ROWS && c.x >= 0 && c.x < BOARD_COLS) {
            m_board[c.y][c.x] = placed.type;
        }
    }

    // Check if next piece would have blocked out at spawn BEFORE clearing full rows (for Clutch Clear detection!)
    PieceType upcomingType = m_queue.empty() ? PieceType::T : m_queue.front();
    const bool spawnBlockedBeforeClear = !isValidPosition(upcomingType, 3, BUFFER_ROWS - 2, 0);

    // Clear full lines (excluding indestructible Zenith Fatigue solid rows at bottom)
    const int playableBottom = TOTAL_ROWS - m_solidRows;
    ev.clearedRowColorsCount = 0;
    for (int r = 0; r < playableBottom; ++r) {
        bool full = true;
        bool rowHadGarbage = false;
        for (int c = 0; c < BOARD_COLS; ++c) {
            if (m_board[r][c] == PieceType::None) {
                full = false;
                break;
            }
            if (m_board[r][c] == PieceType::Garbage) {
                rowHadGarbage = true;
            }
        }
        if (full) {
            ev.clearedRows.push_back(r);
            if (rowHadGarbage) ev.clearedGarbage = true;
            if (ev.clearedRowColorsCount < 4) {
                ev.clearedRowColors[ev.clearedRowColorsCount] = m_board[r];
                ++ev.clearedRowColorsCount;
            }
        }
    }

    ev.linesCleared = static_cast<int>(ev.clearedRows.size());
    if (ev.linesCleared > 0) {
        int writeRow = playableBottom - 1;
        for (int r = playableBottom - 1; r >= 0; --r) {
            bool isCleared = std::find(ev.clearedRows.begin(), ev.clearedRows.end(), r) != ev.clearedRows.end();
            if (!isCleared) {
                if (writeRow != r) {
                    m_board[writeRow] = m_board[r];
                }
                --writeRow;
            }
        }
        for (int r = writeRow; r >= 0; --r) {
            m_board[r].fill(PieceType::None);
        }
    }

    ev.spin = spin;
    ev.spinPiece = placed.type;
    ev.used180 = used180 && (spin != SpinKind::None);
    ev.isAllClear = (ev.linesCleared > 0) && isAllClearBoard();

    // Update Combo (REN), Back-to-Back (B2B) & Season 2 B2B Surge Charging!
    const int prevB2B = m_stats.b2b;
    const int prevB2BCount = std::max(0, prevB2B - 1);

    if (ev.linesCleared > 0) {
        m_stats.combo += 1;
        m_stats.maxCombo = std::max(m_stats.maxCombo, m_stats.combo);
        // Official TETR.IO Season 2: Quad, ANY Spin clear (including All-Mini+), OR All Clear counts as Difficult!
        bool difficult = (ev.linesCleared >= 4) || (spin != SpinKind::None) || ev.isAllClear;
        if (difficult) {
            if (prevB2B > 0) {
                ev.isB2B = true;
            }
            m_stats.b2b = prevB2B + 1;
            m_stats.maxB2B = std::max(m_stats.maxB2B, m_stats.b2b);
            int curStreak = m_stats.b2b - 1;
            m_stats.surgeCharged = (m_b2bCharging && curStreak >= 4) ? curStreak : 0;
        } else {
            if (prevB2B >= 2) {
                ev.b2bBroken = true;
                // Season 2 B2B Surge Release: breaking a B2B >= 4 chain unleashes the charged Surge!
                if (m_b2bCharging && prevB2BCount >= 4) {
                    ev.surgeLinesReleased = prevB2BCount;
                    m_stats.surgesReleased += 1;
                }
            }
            m_stats.b2b = 0;
            m_stats.surgeCharged = 0;
        }
    } else {
        if (m_stats.combo >= 3) {
            ev.comboBroken = true;
        }
        m_stats.combo = -1;
    }

    ev.combo = m_stats.combo;
    ev.b2bCount = std::max(0, m_stats.b2b - 1);

    // Advance total lines & Blitz Level BEFORE scoring (official TETR.IO manual rule: clear that levels up scores at NEW level!)
    m_stats.pieces += 1;
    m_stats.lines += ev.linesCleared;
    if (m_mode == GameMode::Blitz) {
        int prevLevel = m_stats.level;
        m_stats.level = getBlitzLevelForLines(m_stats.lines);
        if (m_stats.level > prevLevel) {
            ev.leveledUp = true;
        }
    }

    // Official TETR.IO Scoring Formula (B2B multiplies base clear by 1.5x; Combo & All Clear add on top before * level; drops unmultiplied)
    int clearScore = 0;
    if (spin == SpinKind::TSpin || spin == SpinKind::AllSpin || spin == SpinKind::Spin180) {
        static constexpr int ts[5] = {400, 800, 1200, 1600, 2600};
        clearScore = ts[std::min(ev.linesCleared, 4)];
    } else if (spin == SpinKind::TSpinMini || spin == SpinKind::AllSpinMini) {
        static constexpr int tsm[5] = {100, 200, 400, 800, 1600};
        clearScore = tsm[std::min(ev.linesCleared, 4)];
    } else {
        static constexpr int normal[5] = {0, 100, 300, 500, 800};
        clearScore = normal[std::min(ev.linesCleared, 4)];
    }
    if (ev.isB2B && ev.linesCleared > 0) {
        clearScore = (clearScore * 3) / 2;
    }
    int bonusAdd = (ev.combo > 0 ? (50 * ev.combo) : 0) + (ev.isAllClear ? 3500 : 0);
    ev.scoreDelta = (clearScore + bonusAdd) * m_stats.level + dropBonusPoints;

    // Season 2 Attack + Garbage Special Bonus + Surge Release
    int clearAttack = calculateAttackValue(
        ev.linesCleared, spin, ev.isB2B, ev.combo, ev.isAllClear,
        m_b2bCharging, ev.b2bCount, ev.clearedGarbage);
    if (ev.clearedGarbage && ev.linesCleared > 0 &&
        (ev.linesCleared >= 4 || spin == SpinKind::TSpin || spin == SpinKind::AllSpin || spin == SpinKind::Spin180)) {
        ev.garbageSpecialBonus = true;
    }

    int totalAtk = clearAttack + ev.surgeLinesReleased;
    if (m_mode == GameMode::ZenithTower && (m_zenithMods & ZenithMod_Volatile) != 0) {
        totalAtk *= 2;
    }
    ev.attack = totalAtk;
    ev.label = buildCalloutLabel(ev.linesCleared, spin, placed.type, ev.isAllClear, ev.used180);

    // Garbage Cancellation (with Season 2 Opener Phase 2x defense during first 14 pieces!)
    const int queuedBefore = pendingGarbage();
    if (ev.attack > 0 && queuedBefore > 0) {
        bool openerDefense = (m_stats.pieces <= OPENER_PHASE_PIECES) && (queuedBefore > m_stats.attackSent);
        int maxCancelable = openerDefense ? (ev.attack * 2) : ev.attack;
        int canceled = 0;
        while (canceled < maxCancelable && !m_garbageQueue.empty()) {
            auto& front = m_garbageQueue.front();
            int take = std::min(front.lines, maxCancelable - canceled);
            front.lines -= take;
            canceled += take;
            if (front.lines <= 0) {
                m_garbageQueue.erase(m_garbageQueue.begin());
            }
        }
        ev.attackCanceled = canceled;
        int atkSpent = openerDefense ? ((canceled + 1) / 2) : canceled;
        ev.attackOutgoing = std::max(0, ev.attack - atkSpent);
    } else {
        ev.attackOutgoing = ev.attack;
    }

    // Receive active queued garbage ONLY when locking a piece without clearing lines (Combo Blocking + Cap 8!)
    const bool garbageMode = (m_mode == GameMode::VsBot || m_mode == GameMode::Royale99 ||
                              m_mode == GameMode::ZenithTower || m_mode == GameMode::LocalVs2P);
    if (ev.linesCleared == 0 && garbageMode && activeGarbage() > 0) {
        int remainingCap = 8;
        int totalRisen = 0;
        bool messier = (m_mode == GameMode::ZenithTower) && ((m_zenithMods & ZenithMod_Messier) != 0);
        for (auto it = m_garbageQueue.begin(); it != m_garbageQueue.end() && remainingCap > 0;) {
            if (it->travelRemainingMs > 0.0) {
                ++it;
                continue;
            }
            int take = std::min(it->lines, remainingCap);
            it->lines -= take;
            remainingCap -= take;
            totalRisen += take;
            if (pushGarbageRows(take, it->holeCol, it->holeCol2, messier)) {
                m_topOut = true;
                m_finished = true;
            }
            if (it->lines <= 0) {
                it = m_garbageQueue.erase(it);
            } else {
                ++it;
            }
        }
        ev.garbageReceived = totalRisen;
    }

    // Accumulate stats & exact 2-step Finesse accuracy
    m_stats.score += ev.scoreDelta;
    m_stats.attackSent += ev.attack;
    if (spin == SpinKind::TSpin || spin == SpinKind::TSpinMini) m_stats.tspins += 1;
    if (spin == SpinKind::AllSpin || spin == SpinKind::Spin180 || spin == SpinKind::AllSpinMini) m_stats.allSpins += 1;
    if (ev.used180) m_stats.spins180 += 1;
    if (ev.isAllClear) m_stats.allClears += 1;

    int optimalMoves = computeOptimalFinesseKeys(placed.type, placed.x, placed.rotation);
    if (spin == SpinKind::None && !m_usedSoftDropThisTurn && m_pieceKeysThisTurn > optimalMoves) {
        ev.finesseFault = true;
        m_stats.finesseFaults += (m_pieceKeysThisTurn - optimalMoves);
    } else {
        m_stats.perfectPieces += 1;
    }
    m_stats.finessePercent = (m_stats.pieces > 0)
        ? (100.0 * static_cast<double>(m_stats.perfectPieces) / static_cast<double>(m_stats.pieces))
        : 100.0;

    // Zenith Tower Climb Boost on Attacks & Spins
    if (m_mode == GameMode::ZenithTower) {
        int prevFloor = m_stats.zenithFloor;
        if (ev.attack > 0 || ev.linesCleared > 0) {
            double expertMult = ((m_zenithMods & ZenithMod_Expert) != 0) ? 1.35 : 1.0;
            double spinBonusM = ((m_zenithMods & ZenithMod_AllSpin) != 0 && spin != SpinKind::None && ev.linesCleared > 0) ? 3.5 : 0.0;
            m_stats.climbSpeed = std::clamp(m_stats.climbSpeed + 0.14 * ev.attack + 0.05 * ev.linesCleared, 1.0, 12.0);
            // Official Quick Play: each line sent adds ~1s of climb + surge/KO bonus
            double metersGained = (static_cast<double>(ev.attack) * (0.65 + 0.25 * m_stats.climbSpeed) + spinBonusM) * expertMult;
            m_stats.altitudeM += metersGained;
        }
        int newFloor = getZenithFloorFromAltitude(m_stats.altitudeM);
        m_stats.zenithFloor = newFloor;
        m_stats.level = newFloor;
        if (newFloor > prevFloor) {
            ev.floorReached = newFloor;
            ev.leveledUp = true;
        }
    }

    double sec = std::max(0.001, m_stats.elapsedMs / 1000.0);
    m_stats.pps = static_cast<double>(m_stats.pieces) / sec;
    m_stats.kpp = (m_stats.pieces > 0) ? (static_cast<double>(m_stats.keysPressed) / static_cast<double>(m_stats.pieces)) : 0.0;
    m_stats.apm = (static_cast<double>(m_stats.attackSent) / sec) * 60.0;

    if (m_finished) {
        return ev;
    }

    // Mode-specific win / Dojo checks
    if (m_mode == GameMode::Sprint40 && m_stats.lines >= m_stats.targetLines) {
        m_finished = true;
        return ev;
    }

    if (m_mode == GameMode::Dojo) {
        evaluateDojoPlacement(placed, ev);
        return ev;
    }

    // Zen custom garbage modes (Backfire 0.5x/1x/2x & Cheese Layer) + safety auto-clear
    if (m_mode == GameMode::Zen) {
        if (ev.attack > 0) {
            int backfire = 0;
            if (m_zenCfg.garbage == ZenGarbageMode::Backfire05x) backfire = (ev.attack + 1) / 2;
            else if (m_zenCfg.garbage == ZenGarbageMode::Backfire1x) backfire = ev.attack;
            else if (m_zenCfg.garbage == ZenGarbageMode::Backfire2x) backfire = ev.attack * 2;
            if (backfire > 0) addIncomingGarbage(backfire, GARBAGE_TRAVEL_DELAY_MS);
        }
        if (m_zenCfg.garbage == ZenGarbageMode::CheeseLayer) {
            int targetH = std::clamp(m_zenCfg.cheeseLayerHeight, 1, 12);
            int curGarbageRows = 0;
            for (int r = TOTAL_ROWS - 1; r >= TOTAL_ROWS - targetH; --r) {
                bool hasG = false;
                for (int c = 0; c < BOARD_COLS; ++c) {
                    if (m_board[r][c] == PieceType::Garbage) { hasG = true; break; }
                }
                if (hasG) ++curGarbageRows;
            }
            if (curGarbageRows < targetH) {
                int need = targetH - curGarbageRows;
                for (int i = 0; i < need; ++i) {
                    m_lastGarbageHole = pickNextGarbageHole(m_lastGarbageHole);
                    pushGarbageRows(1, m_lastGarbageHole, -1, false);
                }
            }
        }
        if (getMaxStackHeight() >= VISIBLE_ROWS + 2) {
            for (auto& row : m_board) row.fill(PieceType::None);
            m_garbageQueue.clear();
            ev.zenAutoCleared = true;
        }
    }

    bool clutchPush = false;
    spawnPiece(PieceType::None, ev.linesCleared > 0, &clutchPush);
    if (!m_topOut && ev.linesCleared > 0 && (spawnBlockedBeforeClear || clutchPush)) {
        ev.clutchClear = true;
    }
    return ev;
}

void TetrisEngine::evaluateDojoPlacement(const ActivePiece& placed, const ClearEvent& ev) {
    const DrillStage* st = currentDojoStage();
    if (!st) {
        spawnPiece();
        return;
    }

    bool ok = true;
    if (st->requireAllClear && !ev.isAllClear) ok = false;
    if (st->requireSpin && ev.spin == SpinKind::None) ok = false;
    if (ev.linesCleared < st->minLinesToClear) ok = false;
    if (st->requireExactPlacement &&
        (placed.x != st->targetX || placed.y != st->targetY || placed.rotation != st->targetRotation)) {
        ok = false;
    }

    if (ok) {
        ++m_dojoStageIndex;
        const auto& d = currentDojoDrill();
        if (m_dojoStageIndex >= static_cast<int>(d.stages.size())) {
            m_dojoCompleted = true;
            m_dojoFeedback = "DRILL MASTERED! PRESS [-] TO REPEAT OR [ZL/ZR] NEXT DRILL";
            spawnPiece();
        } else {
            m_dojoFeedback = std::string("NICE! NEXT: ") + d.stages[m_dojoStageIndex].label;
            spawnPiece(d.stages[m_dojoStageIndex].piece);
        }
    } else {
        m_dojoFeedback = "RETRY: " + std::string(st->hint);
        reloadCurrentDojoDrill();
    }
}

float TetrisEngine::getEffectiveGravity(float configuredGravityG) const {
    if (m_mode == GameMode::Blitz) {
        return getBlitzGravityForLevel(m_stats.level);
    }
    if (m_mode == GameMode::Dojo) {
        return 0.0f; // Zero gravity in Dojo for clean study & execution
    }
    if (m_mode == GameMode::ZenithTower) {
        if ((m_zenithMods & ZenithMod_Gravity) != 0) {
            float modG = 0.30f * std::pow(1.65f, static_cast<float>(m_stats.zenithFloor - 1));
            return std::min(20.0f, modG);
        }
        // Subtle natural tower gravity progression by floor (0.02G on 1F -> 0.35G on 10F)
        return std::max(configuredGravityG, 0.02f + (m_stats.zenithFloor - 1) * 0.035f);
    }
    if (m_mode == GameMode::Zen) {
        switch (m_zenCfg.gravity) {
            case ZenGravityMode::Off:       return 0.0f;
            case ZenGravityMode::Relaxed:   return 0.02f;
            case ZenGravityMode::Engaging:  return 0.15f;
            case ZenGravityMode::Spicy:     return 0.60f;
            case ZenGravityMode::Static20G: return 20.0f;
        }
    }
    return configuredGravityG;
}

void TetrisEngine::advanceTime(double dtMs, float configuredGravityG, bool& outAutoLocked, ClearEvent& outAutoClear) {
    outAutoLocked = false;
    if (m_finished) return;

    m_stats.elapsedMs += dtMs;

    // Tick 20-frame (333ms) incoming Garbage Travel timers
    for (auto& pkt : m_garbageQueue) {
        if (pkt.travelRemainingMs > 0.0) {
            pkt.travelRemainingMs = std::max(0.0, pkt.travelRemainingMs - dtMs);
        }
    }

    // Zen Cheese Timer: sends 1 messy cheese row every N seconds
    if (m_mode == GameMode::Zen && m_zenCfg.garbage == ZenGarbageMode::CheeseTimer) {
        m_zenCheeseTimerMs -= dtMs;
        if (m_zenCheeseTimerMs <= 0.0) {
            m_zenCheeseTimerMs = std::max(1, m_zenCfg.cheeseTimerSec) * 1000.0;
            m_lastGarbageHole = pickNextGarbageHole(m_lastGarbageHole);
            pushGarbageRows(1, m_lastGarbageHole, -1, false);
        }
    }

    if (m_mode == GameMode::Blitz) {
        m_stats.timeRemainingMs = std::max(0.0, BLITZ_DURATION_MS - m_stats.elapsedMs);
        if (m_stats.timeRemainingMs <= 0.0) {
            m_finished = true;
            return;
        }
    } else if (m_mode == GameMode::ZenithTower) {
        // Passive Climb Speed (+0.25 * rank m/s) & natural Climb Speed decay
        double expertMult = ((m_zenithMods & ZenithMod_Expert) != 0) ? 1.35 : 1.0;
        m_stats.altitudeM += (0.25 * m_stats.climbSpeed * expertMult) * (dtMs / 1000.0);
        m_stats.climbSpeed = std::max(1.0, m_stats.climbSpeed - 0.038 * (dtMs / 1000.0));
        m_stats.zenithFloor = getZenithFloorFromAltitude(m_stats.altitudeM);
        m_stats.level = m_stats.zenithFloor;

        // Official TETR.IO Zenith Tower Fatigue events (8:00 to 12:00)
        const double secElapsed = m_stats.elapsedMs / 1000.0;
        if (m_stats.fatigueStage == 0 && secElapsed >= 480.0) {
            m_stats.fatigueStage = 1; // 8:00 -> +2 permanent solid lines
            if (pushSolidFatigueRows(2)) { m_topOut = true; m_finished = true; return; }
        } else if (m_stats.fatigueStage == 1 && secElapsed >= 540.0) {
            m_stats.fatigueStage = 2; // 9:00 -> +25% garbage received
        } else if (m_stats.fatigueStage == 2 && secElapsed >= 600.0) {
            m_stats.fatigueStage = 3; // 10:00 -> +3 permanent solid lines (5 total)
            if (pushSolidFatigueRows(3)) { m_topOut = true; m_finished = true; return; }
        } else if (m_stats.fatigueStage == 3 && secElapsed >= 660.0) {
            m_stats.fatigueStage = 4; // 11:00 -> +50% garbage received
        } else if (m_stats.fatigueStage == 4 && secElapsed >= 720.0) {
            m_stats.fatigueStage = 5; // 12:00 -> +5 permanent solid lines (10 total)
            if (pushSolidFatigueRows(5)) { m_topOut = true; m_finished = true; return; }
        }

        // 100% Offline Simulated Tower Attackers (Quick Play S2 cadence: ~10 APM F1 -> ~36 APM F10, capped at 4 lines/packet)
        m_zenithAttackTimerMs -= dtMs;
        if (m_zenithAttackTimerMs <= 0.0) {
            int maxBurst = 1 + (m_stats.zenithFloor + 2) / 3 + (((m_zenithMods & ZenithMod_Expert) != 0) ? 1 : 0);
            int lines = 1 + static_cast<int>(nextRand() % static_cast<uint32_t>(std::max(1, maxBurst)));
            int delayOffset = 0;
            while (lines > 0) {
                int chunk = std::min(4, lines);
                addIncomingGarbage(chunk, GARBAGE_TRAVEL_DELAY_MS + delayOffset * 480.0);
                lines -= chunk;
                ++delayOffset;
            }
            double baseInterval = std::max(3800.0, 8200.0 - (m_stats.zenithFloor - 1) * 440.0);
            if ((m_zenithMods & ZenithMod_Expert) != 0) baseInterval *= 0.80;
            m_zenithAttackTimerMs = baseInterval + static_cast<double>(nextRand() % 1600u);
        }
    }

    double sec = std::max(0.001, m_stats.elapsedMs / 1000.0);
    m_stats.pps = static_cast<double>(m_stats.pieces) / sec;
    m_stats.apm = (static_cast<double>(m_stats.attackSent) / sec) * 60.0;

    float g = getEffectiveGravity(configuredGravityG);
    if (g > 0.0f) {
        if (g >= 20.0f) {
            while (isValidPosition(m_active.type, m_active.x, m_active.y + 1, m_active.rotation)) {
                m_active.y += 1;
                m_lastMoveWasRotate = false;
                if (m_active.y > m_lowestYReached) {
                    m_lowestYReached = m_active.y;
                    m_lockTimerMs = 0.0;
                    m_lockResets = 0;
                }
            }
        } else {
            // 1G = 1 cell per 1/60s frame (~16.6667ms)
            m_gravityAcc += static_cast<double>(g) * (dtMs / (1000.0 / 60.0));
            while (m_gravityAcc >= 1.0) {
                m_gravityAcc -= 1.0;
                if (isValidPosition(m_active.type, m_active.x, m_active.y + 1, m_active.rotation)) {
                    m_active.y += 1;
                    m_lastMoveWasRotate = false;
                    if (m_active.y > m_lowestYReached) {
                        m_lowestYReached = m_active.y;
                        m_lockTimerMs = 0.0;
                        m_lockResets = 0;
                    }
                } else {
                    m_gravityAcc = 0.0;
                    break;
                }
            }
        }
    }

    // Lock Delay (30 frames = 500ms with 15 move/rotate resets)
    if (isOnGround()) {
        if (m_mode != GameMode::Dojo) {
            m_lockTimerMs += dtMs;
            if (m_lockTimerMs >= DEFAULT_LOCK_DELAY_MS) {
                outAutoLocked = true;
                outAutoClear = lockActivePiece(0);
            }
        }
    } else {
        m_lockTimerMs = 0.0;
    }
}

void TetrisEngine::registerInputKey() {
    m_stats.keysPressed += 1;
    if (m_stats.pieces > 0) {
        m_stats.kpp = static_cast<double>(m_stats.keysPressed) / static_cast<double>(m_stats.pieces);
    }
}

// ============================================================================
// Visual FX, Attack Beams, Board Bounce Spring Physics & Top-Out Explosion
// ============================================================================
static void spawnRisingDropParticles(BoardVisualFx& fx,
                                     const std::array<CellCoord, 4>& cells,
                                     int startY,
                                     ColorRGB color,
                                     float cellSize) {
    int count = 14 + static_cast<int>(fxRand01() * 7.0f);
    if (count > 20) count = 20;
    size_t slot = 0;
    for (int i = 0; i < count; ++i) {
        while (slot < fx.particles.size() && fx.particles[slot].active) ++slot;
        if (slot >= fx.particles.size()) return;
        const auto& c = cells[i % 4];
        float minRow = static_cast<float>(std::max(0, startY - (BUFFER_ROWS - 2)));
        float maxRow = static_cast<float>(c.y - (BUFFER_ROWS - 2));
        if (maxRow < 0.0f) continue;
        float spawnRow = minRow + fxRand01() * std::max(0.5f, maxRow - minRow + 0.7f);

        auto& p = fx.particles[slot];
        p.active = true;
        p.x = (static_cast<float>(c.x) + 0.15f + fxRand01() * 0.70f) * cellSize;
        p.y = (spawnRow + 0.5f) * cellSize;
        p.vx = (fxRand01() - 0.5f) * 52.0f;
        p.vy = -(68.0f + fxRand01() * 115.0f);
        p.gravity = 48.0f;
        p.size = 3.0f + fxRand01() * 3.4f;
        p.color = (fxRand01() > 0.30f) ? color : ColorRGB{255, 255, 255};
        p.maxLife = 0.32f + fxRand01() * 0.24f;
        p.life = p.maxLife;
        ++slot;
    }
}

static void triggerDamageNumberFx(BoardVisualFx& fx, const ClearEvent& ev, float cellSize) {
    if (ev.attack <= 0) return;

    float avgRow = static_cast<float>(BUFFER_ROWS + 12);
    if (!ev.clearedRows.empty()) {
        float sum = 0.0f;
        for (int r : ev.clearedRows) sum += static_cast<float>(r);
        avgRow = sum / static_cast<float>(ev.clearedRows.size());
    } else {
        float sum = 0.0f;
        for (const auto& c : ev.lockedCells) sum += static_cast<float>(c.y);
        avgRow = sum * 0.25f;
    }

    float avgCol = 0.0f;
    for (const auto& c : ev.lockedCells) avgCol += static_cast<float>(c.x);
    avgCol *= 0.25f;

    float px = (avgCol * 0.35f + 4.5f * 0.65f + 0.5f) * cellSize;
    float drawRow = std::max(2.0f, avgRow - static_cast<float>(BUFFER_ROWS - 2));
    float py = drawRow * cellSize + cellSize * 0.35f;

    if (fx.activeSpikeIdx >= 0 && fx.activeSpikeIdx < static_cast<int>(fx.damageNumbers.size())) {
        auto& existing = fx.damageNumbers[fx.activeSpikeIdx];
        if (existing.active && existing.elapsedSinceHit < 1.5f) {
            existing.value += ev.attack;
            existing.elapsedSinceHit = 0.0f;
            existing.popElapsed = 0.0f;
            existing.x = existing.x * 0.45f + px * 0.55f;
            existing.y = existing.y * 0.45f + py * 0.55f;
            existing.riseOffset = 0.0f;
            return;
        }
    }

    int slot = -1;
    for (int i = 0; i < static_cast<int>(fx.damageNumbers.size()); ++i) {
        if (!fx.damageNumbers[i].active) {
            slot = i;
            break;
        }
    }
    if (slot < 0) {
        slot = 0;
        float oldest = -1.0f;
        for (int i = 0; i < static_cast<int>(fx.damageNumbers.size()); ++i) {
            if (fx.damageNumbers[i].elapsedSinceHit > oldest) {
                oldest = fx.damageNumbers[i].elapsedSinceHit;
                slot = i;
            }
        }
    }

    auto& d = fx.damageNumbers[slot];
    d.active = true;
    d.value = ev.attack;
    d.x = px;
    d.y = py;
    d.elapsedSinceHit = 0.0f;
    d.popElapsed = 0.0f;
    d.riseOffset = 0.0f;
    fx.activeSpikeIdx = slot;
}

void triggerAttackBeamFx(BoardVisualFx& fx, float startX, float startY, float endX, float endY, int strength, bool isSurge) {
    if (strength <= 0) return;
    int slot = -1;
    for (int i = 0; i < static_cast<int>(fx.attackBeams.size()); ++i) {
        if (!fx.attackBeams[i].active) {
            slot = i;
            break;
        }
    }
    if (slot < 0) slot = 0;

    auto& b = fx.attackBeams[slot];
    b.active = true;
    b.startX = startX;
    b.startY = startY;
    b.endX = endX;
    b.endY = endY;
    float midX = 0.5f * (startX + endX);
    float midY = 0.5f * (startY + endY) - (95.0f + fxRand01() * 90.0f);
    b.ctrlX = midX + (fxRand01() - 0.5f) * 60.0f;
    b.ctrlY = midY;
    b.elapsed = 0.0f;
    b.duration = isSurge ? 0.42f : 0.32f;
    b.strength = strength;
    if (isSurge) b.color = {96, 235, 255};
    else if (strength >= 8) b.color = {255, 72, 118};
    else if (strength >= 4) b.color = {255, 186, 56};
    else b.color = {255, 110, 145};
}

void triggerLockFlashFx(BoardVisualFx& fx, const std::array<CellCoord, 4>& cells) {
    int slot = -1;
    for (int i = 0; i < static_cast<int>(fx.lockFlashes.size()); ++i) {
        if (!fx.lockFlashes[i].active) {
            slot = i;
            break;
        }
    }
    if (slot < 0) slot = 0;
    fx.lockFlashes[slot].active = true;
    fx.lockFlashes[slot].cells = cells;
    fx.lockFlashes[slot].elapsed = 0.0f;
}

void triggerHardDropFx(BoardVisualFx& fx, const HardDropResult& drop, ColorPaletteId pal, float cellSize) {
    float clampedRows = std::clamp(static_cast<float>(drop.droppedRows), 0.0f, 20.0f);
    fx.velY += 520.0f + clampedRows * 14.0f;
    fx.trail.active = true;
    fx.trail.cells = drop.landedCells;
    fx.trail.startY = std::max(BUFFER_ROWS - 2, drop.startY);
    fx.trail.color = getPaletteColor(pal, drop.lockedPiece);
    fx.trail.elapsed = 0.0f;
    triggerLockFlashFx(fx, drop.landedCells);
    spawnRisingDropParticles(fx, drop.landedCells, fx.trail.startY, fx.trail.color, cellSize);
}

void triggerBotDropFx(BoardVisualFx& fx, const ActivePiece& target, ColorPaletteId pal, float cellSize) {
    auto landedCells = getPieceCells(target.type, target.x, target.y, target.rotation);
    fx.velY += 460.0f;
    fx.trail.active = true;
    fx.trail.cells = landedCells;
    fx.trail.startY = BUFFER_ROWS - 2;
    fx.trail.color = getPaletteColor(pal, target.type);
    fx.trail.elapsed = 0.0f;
    triggerLockFlashFx(fx, landedCells);
    spawnRisingDropParticles(fx, landedCells, fx.trail.startY, fx.trail.color, cellSize);
}

void triggerWallBumpFx(BoardVisualFx& fx, int dir) {
    fx.velX += static_cast<float>(dir) * 260.0f;
}

void triggerSoftDropBumpFx(BoardVisualFx& fx, float impulse) {
    fx.velY += impulse;
}

void triggerSpinSlotFx(BoardVisualFx& fx) {
    fx.shakeTrauma = std::min(1.0f, fx.shakeTrauma + 0.45f);
}

void triggerGarbageImpactFx(BoardVisualFx& fx) {
    fx.velY -= 240.0f;
    fx.shakeTrauma = std::min(1.0f, fx.shakeTrauma + 0.56f);
}

void triggerClutchCalloutFx(BoardVisualFx& fx) {
    fx.callout.active = true;
    fx.callout.age = 0.0f;
    fx.callout.title = "CLUTCH!";
    fx.callout.b2bText.clear();
    fx.callout.comboText.clear();
    fx.callout.subtext = "BLOCK-OUT SAVED";
    fx.callout.accent = {82, 232, 168};
    fx.callout.duration = 1.45f;
    fx.callout.timer = fx.callout.duration;
}

void triggerBannerFx(BoardVisualFx& fx, const std::string& title, const std::string& sub, float duration) {
    fx.levelUpBannerTimer = duration;
    fx.bannerTitle = title;
    fx.bannerSub = sub;
}

void triggerLineClearFx(BoardVisualFx& fx, const ClearEvent& ev, ColorPaletteId pal, float cellSize) {
    if (ev.zenAutoCleared) {
        fx.zenFlashAlpha = 1.0f;
    }

    if (ev.b2bBroken) {
        fx.b2bBreakFlashElapsed = 0.0f;
    }

    if (ev.garbageReceived > 0) {
        triggerGarbageImpactFx(fx);
    }

    if (ev.linesCleared > 0) {
        // Brief flash of invisible stack on line clear (authentic TETR.IO Invisible mod cue)
        fx.invisibleRevealTimer = 0.42f;

        if (ev.isAllClear || ev.surgeLinesReleased >= 4) {
            fx.shakeTrauma = 0.98f;
            fx.velY += 240.0f;
        } else if (ev.linesCleared >= 4 || ev.spin != SpinKind::None) {
            fx.shakeTrauma = std::min(1.0f, std::max(fx.shakeTrauma, ev.linesCleared >= 3 ? 0.88f : 0.74f));
            fx.velY += 165.0f;
        } else if (ev.linesCleared >= 2) {
            fx.shakeTrauma = std::min(1.0f, fx.shakeTrauma + 0.35f);
        }

        if (ev.attack > 0) {
            triggerDamageNumberFx(fx, ev, cellSize);
        }

        ColorRGB fallbackColor = getPaletteColor(pal, ev.spinPiece);
        int totalParticles = std::clamp(28 + ev.linesCleared * 10, 36, 68);
        int perRow = std::max(10, (totalParticles + ev.linesCleared - 1) / ev.linesCleared);

        size_t pSlot = 0;
        for (size_t rIdx = 0; rIdx < ev.clearedRows.size(); ++rIdx) {
            int row = ev.clearedRows[rIdx];
            for (auto& lf : fx.lineFlashes) {
                if (!lf.active) {
                    lf.active = true;
                    lf.boardRow = row;
                    lf.elapsed = 0.0f;
                    break;
                }
            }

            int drawRow = row - (BUFFER_ROWS - 2);
            if (drawRow >= 0 && drawRow < VISIBLE_ROWS + 2) {
                for (int k = 0; k < perRow; ++k) {
                    while (pSlot < fx.particles.size() && fx.particles[pSlot].active) ++pSlot;
                    if (pSlot >= fx.particles.size()) break;
                    int col = static_cast<int>((static_cast<float>(k) / static_cast<float>(perRow)) * 10.0f + fxRand01() * 0.9f) % BOARD_COLS;
                    ColorRGB minoCol = fallbackColor;
                    if (static_cast<int>(rIdx) < ev.clearedRowColorsCount) {
                        PieceType cellPiece = ev.clearedRowColors[rIdx][col];
                        if (cellPiece != PieceType::None) {
                            minoCol = getPaletteColor(pal, cellPiece);
                        }
                    }

                    auto& p = fx.particles[pSlot];
                    p.active = true;
                    p.x = (static_cast<float>(col) + 0.15f + fxRand01() * 0.70f) * cellSize;
                    p.y = (static_cast<float>(drawRow) + 0.20f + fxRand01() * 0.60f) * cellSize;
                    p.vx = (fxRand01() - 0.5f) * 340.0f;
                    p.vy = -85.0f - fxRand01() * 230.0f;
                    p.gravity = 320.0f;
                    p.size = 4.2f + fxRand01() * 4.4f;
                    p.color = (fxRand01() > 0.16f) ? minoCol : ColorRGB{255, 255, 255};
                    p.maxLife = 0.48f + fxRand01() * 0.28f;
                    p.life = p.maxLife;
                    ++pSlot;
                }
            }
        }
    }

    if (!ev.label.empty() || ev.combo >= 1 || ev.b2bCount >= 1 || ev.b2bBroken || ev.clutchClear) {
        fx.callout.active = true;
        fx.callout.age = 0.0f;
        if (ev.clutchClear && !ev.label.empty()) {
            fx.callout.title = "CLUTCH " + ev.label;
        } else if (!ev.label.empty()) {
            fx.callout.title = ev.label;
        } else if (ev.surgeLinesReleased > 0) {
            fx.callout.title = "SURGE RELEASE";
        } else {
            fx.callout.title = ev.b2bBroken ? "B2B BROKEN" : "";
        }

        if (ev.surgeLinesReleased > 0) {
            fx.callout.b2bText = "B2B SURGE +" + std::to_string(ev.surgeLinesReleased);
        } else if (ev.b2bBroken) {
            fx.callout.b2bText = "B2B BROKEN";
        } else if (ev.b2bCount >= 4) {
            fx.callout.b2bText = "SURGE CHARGED x" + std::to_string(ev.b2bCount);
        } else if (ev.b2bCount >= 1) {
            fx.callout.b2bText = "BACK-TO-BACK x" + std::to_string(ev.b2bCount);
        } else {
            fx.callout.b2bText.clear();
        }

        fx.callout.comboText = (ev.combo >= 1) ? ("COMBO " + std::to_string(ev.combo)) : "";
        if (ev.attack > 0) {
            fx.callout.subtext = "+" + std::to_string(ev.attack) + " ATK";
            if (ev.attackCanceled > 0) {
                fx.callout.subtext += " (" + std::to_string(ev.attackCanceled) + " CANCEL)";
            }
        } else {
            fx.callout.subtext.clear();
        }

        if (ev.isAllClear) fx.callout.accent = {234, 212, 119};
        else if (ev.surgeLinesReleased > 0) fx.callout.accent = {96, 235, 255};
        else if (ev.b2bBroken) fx.callout.accent = {230, 122, 124};
        else if (ev.spin != SpinKind::None) fx.callout.accent = {213, 129, 211};
        else if (ev.linesCleared >= 4) fx.callout.accent = {140, 229, 194};
        else fx.callout.accent = {255, 255, 255};

        fx.callout.duration = (ev.isAllClear || ev.surgeLinesReleased > 0) ? 2.0f : 1.35f;
        fx.callout.timer = fx.callout.duration;
    }
}

void triggerTopOutExplosion(BoardVisualFx& fx, const TetrisEngine& engine, float cellSize) {
    fx.explosion.active = true;
    fx.explosion.elapsed = 0.0f;
    fx.explosion.duration = 1.45f;
    fx.explosion.flashAlpha = 1.0f;
    fx.explosion.shockwaveRadius = 10.0f;
    fx.explosion.shards.clear();
    fx.explosion.sparks.clear();
    fx.shakeTrauma = 1.0f;
    fx.velY += 260.0f;

    const float boardW = BOARD_COLS * cellSize;
    const float boardH = (VISIBLE_ROWS + 2) * cellSize;
    const float cx = boardW * 0.5f;
    const float cy = boardH * 0.46f;

    const auto& brd = engine.board();
    for (int r = BUFFER_ROWS - 2; r < TOTAL_ROWS; ++r) {
        int vr = r - (BUFFER_ROWS - 2);
        for (int c = 0; c < BOARD_COLS; ++c) {
            if (brd[r][c] == PieceType::None) continue;
            float px = (static_cast<float>(c) + 0.5f) * cellSize;
            float py = (static_cast<float>(vr) + 0.5f) * cellSize;
            float dx = px - cx;
            float dy = py - cy;
            float dist = std::max(18.0f, std::sqrt(dx * dx + dy * dy));
            float speed = 180.0f + fxRand01() * 440.0f + (160.0f / (dist * 0.02f + 1.0f));

            ExplosionShard s{};
            s.x = px;
            s.y = py;
            s.vx = (dx / dist) * speed + (fxRand01() - 0.5f) * 160.0f;
            s.vy = (dy / dist) * speed - 180.0f - fxRand01() * 240.0f;
            s.angle = 0.0f;
            s.vAngle = (fxRand01() - 0.5f) * 14.0f;
            s.size = cellSize * (0.85f + fxRand01() * 0.25f);
            s.piece = brd[r][c];
            s.alpha = 1.0f;
            fx.explosion.shards.push_back(s);
        }
    }

    static constexpr ColorRGB sparkCols[4] = {
        {255, 72, 72}, {255, 165, 55}, {255, 240, 140}, {255, 255, 255}
    };
    for (int i = 0; i < 96; ++i) {
        float ang = fxRand01() * 2.0f * PI_F;
        float spd = 140.0f + fxRand01() * 580.0f;
        ExplosionSpark sp{};
        sp.x = cx + (fxRand01() - 0.5f) * 40.0f;
        sp.y = cy + (fxRand01() - 0.5f) * 40.0f;
        sp.vx = std::cos(ang) * spd;
        sp.vy = std::sin(ang) * spd - 90.0f;
        sp.color = sparkCols[i % 4];
        sp.maxLife = 0.45f + fxRand01() * 0.75f;
        sp.life = sp.maxLife;
        sp.size = 3.0f + fxRand01() * 5.0f;
        fx.explosion.sparks.push_back(sp);
    }
}

void stepVisualFx(BoardVisualFx& fx, float dtSec, const TetrisEngine& engine) {
    constexpr float springK = 420.0f;
    constexpr float damping = 20.0f;
    constexpr int subSteps = 4;
    const float h = dtSec / static_cast<float>(subSteps);
    for (int s = 0; s < subSteps; ++s) {
        fx.velX += (-springK * fx.offsetX - damping * fx.velX) * h;
        fx.velY += (-springK * fx.offsetY - damping * fx.velY) * h;
        fx.offsetX += fx.velX * h;
        fx.offsetY += fx.velY * h;
    }

    if (std::abs(fx.offsetX) < 0.02f && std::abs(fx.velX) < 0.05f) { fx.offsetX = 0.0f; fx.velX = 0.0f; }
    if (std::abs(fx.offsetY) < 0.02f && std::abs(fx.velY) < 0.05f) { fx.offsetY = 0.0f; fx.velY = 0.0f; }

    fx.shakeTrauma = std::max(0.0f, fx.shakeTrauma - dtSec * 2.2f);
    fx.zenFlashAlpha = std::max(0.0f, fx.zenFlashAlpha - dtSec * 2.4f);
    fx.invisibleRevealTimer = std::max(0.0f, fx.invisibleRevealTimer - dtSec);
    fx.lockProgress = std::clamp(static_cast<float>(engine.lockTimerMs() / DEFAULT_LOCK_DELAY_MS), 0.0f, 1.0f);
    fx.b2bLevel = engine.stats().b2b;
    fx.surgeCharged = engine.stats().surgeCharged;

    if (fx.b2bBreakFlashElapsed >= 0.0f) {
        fx.b2bBreakFlashElapsed += dtSec;
        if (fx.b2bBreakFlashElapsed >= 0.36f) {
            fx.b2bBreakFlashElapsed = -1.0f;
        }
    }

    if (fx.boardAppearProgress < 1.0f) {
        fx.boardAppearProgress = std::min(1.0f, fx.boardAppearProgress + dtSec * 3.8f);
    }
    if (fx.levelUpBannerTimer > 0.0f) {
        fx.levelUpBannerTimer = std::max(0.0f, fx.levelUpBannerTimer - dtSec);
    }

    fx.maxStackHeight = engine.getMaxStackHeight();

    if (fx.trail.active) {
        fx.trail.elapsed += dtSec;
        if (fx.trail.elapsed >= 0.28f) {
            fx.trail.active = false;
            fx.trail.elapsed = 0.28f;
        }
    }

    for (auto& lf : fx.lockFlashes) {
        if (lf.active) {
            lf.elapsed += dtSec;
            if (lf.elapsed >= 0.18f) lf.active = false;
        }
    }

    for (auto& lf : fx.lineFlashes) {
        if (lf.active) {
            lf.elapsed += dtSec;
            if (lf.elapsed >= 0.26f) lf.active = false;
        }
    }

    for (auto& d : fx.damageNumbers) {
        if (!d.active) continue;
        d.elapsedSinceHit += dtSec;
        d.popElapsed = std::min(0.12f, d.popElapsed + dtSec);
        d.riseOffset -= dtSec * 24.0f;
        if (d.elapsedSinceHit >= 1.5f) {
            d.active = false;
        }
    }

    for (auto& b : fx.attackBeams) {
        if (!b.active) continue;
        b.elapsed += dtSec;
        if (b.elapsed >= b.duration) {
            b.active = false;
        }
    }

    for (auto& p : fx.particles) {
        if (!p.active) continue;
        p.life -= dtSec;
        if (p.life <= 0.0f) {
            p.active = false;
            continue;
        }
        p.vy += p.gravity * dtSec;
        p.x += p.vx * dtSec;
        p.y += p.vy * dtSec;
    }

    if (fx.callout.active) {
        fx.callout.age += dtSec;
        fx.callout.timer -= dtSec;
        if (fx.callout.timer <= 0.0f) {
            fx.callout.active = false;
        }
    }

    if (fx.explosion.active) {
        fx.explosion.elapsed += dtSec;
        fx.explosion.flashAlpha = std::max(0.0f, fx.explosion.flashAlpha - dtSec * 2.1f);
        fx.explosion.shockwaveRadius += dtSec * 920.0f;

        for (auto& s : fx.explosion.shards) {
            s.vy += 1280.0f * dtSec;
            s.x += s.vx * dtSec;
            s.y += s.vy * dtSec;
            s.angle += s.vAngle * dtSec;
            s.alpha = std::max(0.0f, 1.0f - (fx.explosion.elapsed / fx.explosion.duration));
        }
        for (auto& sp : fx.explosion.sparks) {
            sp.life -= dtSec;
            sp.vy += 520.0f * dtSec;
            sp.x += sp.vx * dtSec;
            sp.y += sp.vy * dtSec;
        }
        if (fx.explosion.elapsed >= fx.explosion.duration) {
            fx.explosion.active = false;
        }
    }
}

} // namespace tetrio
