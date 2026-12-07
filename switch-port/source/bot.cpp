#include "bot.hpp"
#include "srs.hpp"
#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstring>

namespace tetrio {

namespace {

// ============================================================================
// Compact 10-Bit Row Bitboard & Precomputed Piece Shapes (Zero Allocations!)
// ============================================================================

constexpr uint16_t FULL_ROW_MASK = (1u << BOARD_COLS) - 1u; // 0x03FF (10 bits)
constexpr int BFS_MAX_STATES = 2560;
constexpr int BFS_X_MIN = -2;
constexpr int BFS_X_SPAN = 14; // x in [-2 .. 11]
constexpr int BFS_VISIT_SIZE = BFS_X_SPAN * TOTAL_ROWS * 4;
constexpr int SPIN_KIND_COUNT = 6; // None, TSpin, TSpinMini, AllSpin, AllSpinMini, Spin180
constexpr int CAND_SEEN_SIZE = BFS_X_SPAN * TOTAL_ROWS * 4 * SPIN_KIND_COUNT;
constexpr int MAX_CANDIDATES = 160;
constexpr int MAX_BEAM_WIDTH = 12;
constexpr int MAX_BEAM_POOL = 144;

struct BitBoard {
    uint16_t rows[TOTAL_ROWS];
};

struct ShapeInfo {
    int8_t dx[4];
    int8_t dy[4];
    int8_t minX;
    int8_t maxX;
};

ShapeInfo gShapeLut[7][4];
bool gShapeLutReady = false;

void initShapeLut() {
    if (gShapeLutReady) return;
    for (int p = 0; p < 7; ++p) {
        for (int r = 0; r < 4; ++r) {
            int8_t mn = 99;
            int8_t mx = -99;
            for (int i = 0; i < 4; ++i) {
                int8_t cx = static_cast<int8_t>(PIECE_SHAPES[p][r][i][0]);
                int8_t cy = static_cast<int8_t>(PIECE_SHAPES[p][r][i][1]);
                gShapeLut[p][r].dx[i] = cx;
                gShapeLut[p][r].dy[i] = cy;
                if (cx < mn) mn = cx;
                if (cx > mx) mx = cx;
            }
            gShapeLut[p][r].minX = mn;
            gShapeLut[p][r].maxX = mx;
        }
    }
    gShapeLutReady = true;
}

inline int popcount10(uint16_t mask) {
    int c = 0;
    while (mask != 0) {
        mask &= static_cast<uint16_t>(mask - 1u);
        ++c;
    }
    return c;
}

inline void boardGridToBitBoard(const BoardGrid& board, BitBoard& out) {
    for (int r = 0; r < TOTAL_ROWS; ++r) {
        uint16_t m = 0;
        for (int c = 0; c < BOARD_COLS; ++c) {
            if (board[r][c] != PieceType::None) {
                m |= static_cast<uint16_t>(1u << c);
            }
        }
        out.rows[r] = m;
    }
}

inline int getTopOccupiedRowBits(const BitBoard& b) {
    for (int r = 0; r < TOTAL_ROWS; ++r) {
        if (b.rows[r] != 0) return r;
    }
    return TOTAL_ROWS;
}

inline bool isValidBits(const BitBoard& b, int pieceIdx, int x, int y, int rot) {
    const ShapeInfo& s = gShapeLut[pieceIdx][rot];
    if (x + s.minX < 0 || x + s.maxX >= BOARD_COLS) return false;
    for (int i = 0; i < 4; ++i) {
        const int cy = y + s.dy[i];
        if (cy >= TOTAL_ROWS) return false;
        if (cy >= 0) {
            const int cx = x + s.dx[i];
            if ((b.rows[cy] & static_cast<uint16_t>(1u << cx)) != 0) return false;
        }
    }
    return true;
}

inline int getDropYBits(const BitBoard& b, int pieceIdx, int x, int startY, int rot) {
    int y = startY;
    while (isValidBits(b, pieceIdx, x, y + 1, rot)) {
        ++y;
    }
    return y;
}

inline bool isSolidCellBits(const BitBoard& b, int x, int y) {
    if (x < 0 || x >= BOARD_COLS || y >= TOTAL_ROWS) return true;
    if (y < 0) return false;
    return (b.rows[y] & static_cast<uint16_t>(1u << x)) != 0;
}

// Fast SRS+ / All-Spin / 180° Spin detection directly on BitBoard
SpinKind detectSpinBits(const BitBoard& b,
                        PieceType type,
                        int x,
                        int y,
                        int rot,
                        bool lastMoveWasRotate,
                        RotationDir rotDir,
                        int kickIndex) {
    if (!lastMoveWasRotate || type == PieceType::O) return SpinKind::None;
    const int pIdx = static_cast<int>(type);

    const bool blockedUp    = !isValidBits(b, pIdx, x, y - 1, rot);
    const bool blockedDown  = !isValidBits(b, pIdx, x, y + 1, rot);
    const bool blockedLeft  = !isValidBits(b, pIdx, x - 1, y, rot);
    const bool blockedRight = !isValidBits(b, pIdx, x + 1, y, rot);
    const bool immobile = blockedUp && blockedDown && blockedLeft && blockedRight;

    if (type == PieceType::T) {
        const int cx = x + 1;
        const int cy = y + 1;
        const bool nw = isSolidCellBits(b, cx - 1, cy - 1);
        const bool ne = isSolidCellBits(b, cx + 1, cy - 1);
        const bool sw = isSolidCellBits(b, cx - 1, cy + 1);
        const bool se = isSolidCellBits(b, cx + 1, cy + 1);
        const int corners = (nw ? 1 : 0) + (ne ? 1 : 0) + (sw ? 1 : 0) + (se ? 1 : 0);
        if (corners < 3) {
            return immobile ? SpinKind::TSpinMini : SpinKind::None;
        }

        int frontCorners = 0;
        if (rot == 0) frontCorners = (nw ? 1 : 0) + (ne ? 1 : 0);
        else if (rot == 1) frontCorners = (ne ? 1 : 0) + (se ? 1 : 0);
        else if (rot == 2) frontCorners = (sw ? 1 : 0) + (se ? 1 : 0);
        else frontCorners = (nw ? 1 : 0) + (sw ? 1 : 0);

        if (frontCorners == 2 || kickIndex >= 4 || rotDir == RotationDir::Rot180) {
            return SpinKind::TSpin;
        }
        return SpinKind::TSpinMini;
    }

    // Immobile rule for All-Spin / All-Mini+ (L, J, S, Z, I) and 180° Spins
    if (immobile) {
        return (rotDir == RotationDir::Rot180) ? SpinKind::Spin180 : SpinKind::AllSpin;
    }
    return SpinKind::None;
}

struct LockResult {
    int linesCleared = 0;
    bool isAllClear = false;
};

inline LockResult lockAndClearBits(const BitBoard& b,
                                   int pieceIdx,
                                   int x,
                                   int y,
                                   int rot,
                                   BitBoard& out) {
    std::memcpy(out.rows, b.rows, sizeof(out.rows));
    const ShapeInfo& s = gShapeLut[pieceIdx][rot];
    for (int i = 0; i < 4; ++i) {
        const int cy = y + s.dy[i];
        const int cx = x + s.dx[i];
        if (cy >= 0 && cy < TOTAL_ROWS && cx >= 0 && cx < BOARD_COLS) {
            out.rows[cy] |= static_cast<uint16_t>(1u << cx);
        }
    }

    int playableBottom = TOTAL_ROWS;
    while (playableBottom > 0 && b.rows[playableBottom - 1] == FULL_ROW_MASK) {
        --playableBottom;
    }

    int writeRow = playableBottom - 1;
    int cleared = 0;
    uint16_t nonEmptyMask = 0;
    for (int r = playableBottom - 1; r >= 0; --r) {
        const uint16_t m = out.rows[r];
        if (m == FULL_ROW_MASK) {
            ++cleared;
        } else {
            out.rows[writeRow] = m;
            nonEmptyMask |= m;
            --writeRow;
        }
    }
    while (writeRow >= 0) {
        out.rows[writeRow] = 0;
        --writeRow;
    }
    return {cleared, (cleared > 0) && (nonEmptyMask == 0)};
}

// ============================================================================
// Competitive TETR.IO Board Metrics & Evaluation (Upstack vs Downstack)
// ============================================================================

struct BitBoardMetrics {
    int8_t colHeights[BOARD_COLS];
    int maxHeight = 0;
    float avgHeight = 0.0f;
    int filledCells = 0;
    int holes = 0;
    int buriedCells = 0;
    int topHoleCover = 0;
    int wellCol = 9;
    int wellDepth = 0;
    int nonWellBumpiness = 0;
    int nonWellBumpSq = 0;
    int extraPillars = 0;
    int rowTransitions = 0;
    int colTransitions = 0;
    int tSpinSlots = 0;
    int allSpinPockets = 0;
};

BitBoardMetrics analyzeBitBoard(const BitBoard& b, bool scanSpins) {
    BitBoardMetrics m{};
    const int topRow = getTopOccupiedRowBits(b);
    int sumHeight = 0;
    int highestHoleRow = TOTAL_ROWS;

    for (int c = 0; c < BOARD_COLS; ++c) {
        const uint16_t bit = static_cast<uint16_t>(1u << c);
        int colH = 0;
        int solidAbove = 0;
        bool prevFilled = false;

        for (int r = topRow; r < TOTAL_ROWS; ++r) {
            const bool filled = (b.rows[r] & bit) != 0;
            if (filled != prevFilled) {
                ++m.colTransitions;
                prevFilled = filled;
            }
            if (filled) {
                ++m.filledCells;
                if (colH == 0) colH = TOTAL_ROWS - r;
                ++solidAbove;
            } else if (solidAbove > 0) {
                ++m.holes;
                m.buriedCells += (solidAbove < 6 ? solidAbove : 6);
                if (r < highestHoleRow) {
                    highestHoleRow = r;
                    m.topHoleCover = solidAbove;
                }
            }
        }
        if (!prevFilled && colH > 0) ++m.colTransitions;

        m.colHeights[c] = static_cast<int8_t>(colH);
        sumHeight += colH;
        if (colH > m.maxHeight) m.maxHeight = colH;
    }
    m.avgHeight = static_cast<float>(sumHeight) / static_cast<float>(BOARD_COLS);

    // Row transitions in occupied region
    for (int r = topRow; r < TOTAL_ROWS; ++r) {
        const uint16_t row = b.rows[r];
        if ((row & 1u) == 0) ++m.rowTransitions;
        if ((row & static_cast<uint16_t>(1u << (BOARD_COLS - 1))) == 0) ++m.rowTransitions;
        const uint16_t xored = static_cast<uint16_t>((row ^ (row >> 1)) & ((1u << (BOARD_COLS - 1)) - 1u));
        m.rowTransitions += popcount10(xored);
    }

    // Primary well detection (prefer 9-0 col 9, 6-3 col 6, or 0-9 col 0 on ties)
    int wellCol = 9;
    int minH = 99;
    for (int c = 0; c < BOARD_COLS; ++c) {
        const int h = m.colHeights[c];
        const bool prefer = (h < minH) ||
            (h == minH && (c == 9 || c == 6 || c == 0) && wellCol != 9 && wellCol != 6);
        if (prefer) {
            minH = h;
            wellCol = c;
        }
    }
    m.wellCol = wellCol;
    const int leftWall = (wellCol > 0) ? m.colHeights[wellCol - 1] : 40;
    const int rightWall = (wellCol < BOARD_COLS - 1) ? m.colHeights[wellCol + 1] : 40;
    const int minWall = (leftWall < rightWall) ? leftWall : rightWall;
    m.wellDepth = (minWall > m.colHeights[wellCol]) ? (minWall - m.colHeights[wellCol]) : 0;

    // Surface bumpiness EXCLUDING the well column so the bot preserves its 9-0/6-3 well!
    int prevColH = -1;
    for (int c = 0; c < BOARD_COLS; ++c) {
        if (c == wellCol) continue;
        const int h = m.colHeights[c];
        if (prevColH >= 0) {
            const int diff = (h > prevColH) ? (h - prevColH) : (prevColH - h);
            m.nonWellBumpiness += diff;
            m.nonWellBumpSq += diff * diff;
        }
        prevColH = h;
    }

    // Unwanted extra 1-wide pillars (>= 3 deep outside main well)
    for (int c = 0; c < BOARD_COLS; ++c) {
        if (c == wellCol) continue;
        const int l = (c > 0) ? m.colHeights[c - 1] : 40;
        const int r = (c < BOARD_COLS - 1) ? m.colHeights[c + 1] : 40;
        const int depth = ((l < r) ? l : r) - m.colHeights[c];
        if (depth >= 3) {
            m.extraPillars += depth - 2;
        }
    }

    // T-Spin Double Cavity & All-Spin Overhang Scanner
    if (scanSpins && m.maxHeight <= 14 && m.holes <= 3) {
        const int scanStart = (topRow > BUFFER_ROWS - 2) ? topRow : (BUFFER_ROWS - 2);
        for (int r = scanStart; r < TOTAL_ROWS - 1; ++r) {
            const uint16_t rowMid = b.rows[r];
            const uint16_t rowBot = b.rows[r + 1];
            const uint16_t rowTop = (r > 0) ? b.rows[r - 1] : 0;
            const int midFilled = popcount10(rowMid);
            const int botFilled = popcount10(rowBot);

            if (midFilled >= 5 && botFilled >= 7) {
                for (int c = 1; c < BOARD_COLS - 1; ++c) {
                    const uint16_t bL = static_cast<uint16_t>(1u << (c - 1));
                    const uint16_t bC = static_cast<uint16_t>(1u << c);
                    const uint16_t bR = static_cast<uint16_t>(1u << (c + 1));
                    if ((rowMid & (bL | bC | bR)) == 0 &&
                        (rowBot & bC) == 0 &&
                        (rowBot & bL) != 0 &&
                        (rowBot & bR) != 0 &&
                        m.colHeights[c] <= TOTAL_ROWS - (r + 1)) {
                        const bool leftRoof = (rowTop & bL) != 0 && (rowTop & bC) == 0 && (rowTop & bR) == 0;
                        const bool rightRoof = (rowTop & bR) != 0 && (rowTop & bC) == 0 && (rowTop & bL) == 0;
                        if (leftRoof || rightRoof) {
                            m.tSpinSlots += (midFilled >= 7 && botFilled >= 9) ? 2 : 1;
                        }
                    }
                }
            }

            if (midFilled >= 6 && r > 0) {
                for (int c = 1; c < BOARD_COLS - 1; ++c) {
                    const uint16_t bL = static_cast<uint16_t>(1u << (c - 1));
                    const uint16_t bC = static_cast<uint16_t>(1u << c);
                    const uint16_t bR = static_cast<uint16_t>(1u << (c + 1));
                    if ((rowTop & bC) != 0 && (rowMid & bC) == 0) {
                        const bool openLeft = (rowMid & bL) == 0 && (rowTop & bL) == 0;
                        const bool openRight = (rowMid & bR) == 0 && (rowTop & bR) == 0;
                        if (openLeft != openRight) {
                            ++m.allSpinPockets;
                        }
                    }
                }
            }
        }
        if (m.tSpinSlots > 4) m.tSpinSlots = 4;
        if (m.allSpinPockets > 3) m.allSpinPockets = 3;
    }

    return m;
}

struct IntelligenceProfile {
    int depth;
    int beamWidth;
    bool allowHold;
    bool allowTSpins;
    bool quadFocus;
    bool isCasual;
    float mistakeRate;
    int64_t timeBudgetUs;
};

IntelligenceProfile getProfile(BotDifficulty d) {
    switch (d) {
        case BotDifficulty::Easy:
            return {1, 1, false, false, false, true,  0.16f, 2000};
        case BotDifficulty::Normal:
            return {1, 1, true,  false, true,  false, 0.03f, 2500};
        case BotDifficulty::Hard:
            return {2, 8, true,  true,  false, false, 0.00f, 4200};
        case BotDifficulty::VinceHD:
        default:
            return {3, 10, true, true,  false, false, 0.00f, 5600};
    }
}

inline bool isDownstackMode(const BitBoardMetrics& before, int incomingGarbage) {
    if (before.maxHeight >= 10) return true;
    if (incomingGarbage >= 3) return true;
    if (before.holes >= 1 && (before.maxHeight >= 6 || incomingGarbage >= 1)) return true;
    return false;
}

struct PlacementEval {
    float actionScore;
    float boardScore;
    float totalScore;
    int attack;
    int nextB2B;
    int nextCombo;
    bool downstacking;
};

PlacementEval evaluateTransition(const BitBoardMetrics& before,
                                 const BitBoardMetrics& after,
                                 int linesCleared,
                                 SpinKind spin,
                                 bool isAllClear,
                                 int currentB2B,
                                 int currentCombo,
                                 bool useHold,
                                 int incomingGarbage,
                                 bool upcomingHasT,
                                 bool upcomingHasI,
                                 const IntelligenceProfile& prof) {
    const bool downstacking = isDownstackMode(before, incomingGarbage);
    const bool isDifficult = (linesCleared == 4) || (spin != SpinKind::None && linesCleared > 0);
    const int nextB2B = (linesCleared > 0) ? (isDifficult ? currentB2B + 1 : 0) : currentB2B;
    const bool isB2BActive = (nextB2B >= 2) && (linesCleared > 0);
    const int nextCombo = (linesCleared > 0) ? (currentCombo + 1) : -1;
    const int attack = calculateAttackValue(linesCleared, spin, isB2BActive, nextCombo, isAllClear);

    float actionScore = 0.0f;

    // 1. All Clear (Perfect Clear) — always top priority
    if (isAllClear) {
        actionScore += 48000.0f;
    }

    // 2. Attack & Efficiency Rewards (TETR.IO Competitive Meta)
    const bool isPro = prof.allowTSpins;
    const float attackWeight = downstacking ? 260.0f : (isPro ? 295.0f : 230.0f);
    if (isDifficult || isAllClear || downstacking || nextCombo >= 2 || prof.isCasual) {
        actionScore += static_cast<float>(attack) * attackWeight;
    }

    if (spin == SpinKind::TSpin && linesCleared >= 3) {
        actionScore += 2850.0f;
    } else if (spin == SpinKind::TSpin && linesCleared == 2) {
        actionScore += 2150.0f;
    } else if (spin == SpinKind::TSpin && linesCleared == 1) {
        actionScore += 880.0f;
    } else if (spin == SpinKind::TSpinMini && linesCleared >= 1) {
        actionScore += 320.0f * static_cast<float>(linesCleared);
    } else if ((spin == SpinKind::AllSpin || spin == SpinKind::Spin180) && linesCleared >= 1) {
        actionScore += (isPro ? 760.0f : 520.0f) * static_cast<float>(linesCleared)
                     + ((spin == SpinKind::Spin180) ? 140.0f : 0.0f);
    }

    if (linesCleared == 4) {
        actionScore += prof.quadFocus ? 2150.0f : 1780.0f;
    }

    // 3. Back-to-Back (B2B) Discipline
    if (isB2BActive) {
        actionScore += 420.0f + static_cast<float>(std::min(nextB2B, 8)) * 65.0f;
    } else if (currentB2B >= 2 && linesCleared > 0 && !isDifficult && !downstacking) {
        actionScore -= prof.isCasual ? 120.0f : 720.0f;
    }

    // 4. Anti-Skim Penalty (Upstack) vs Aggressive Combo Chaining (Downstack)
    if (downstacking) {
        if (linesCleared > 0) {
            actionScore += static_cast<float>(linesCleared) * 145.0f;
            if (nextCombo >= 1) {
                actionScore += static_cast<float>(nextCombo) * 230.0f
                             + static_cast<float>(std::min(nextCombo, 8) * nextCombo) * 42.0f;
            }
        }
        if (incomingGarbage > 0 && linesCleared > 0) {
            // TETR.IO Combo Blocking: ANY line clear blocks incoming garbage from rising on this lock!
            actionScore += static_cast<float>(std::min(8, incomingGarbage)) * 240.0f;
            if (attack > 0) {
                actionScore += static_cast<float>(std::min(incomingGarbage, attack)) * 210.0f;
            }
        }
    } else {
        const bool uncoveredAny = (before.holes - after.holes) > 0;
        if (linesCleared >= 1 && linesCleared <= 3 && spin == SpinKind::None) {
            if (nextCombo >= 2 && uncoveredAny) {
                actionScore += static_cast<float>(nextCombo) * 140.0f;
            } else if (!prof.isCasual) {
                static constexpr float skimPenalties[4] = {0.0f, 620.0f, 560.0f, 440.0f};
                float penalty = skimPenalties[linesCleared];
                if (uncoveredAny && before.holes >= 2) {
                    penalty *= 0.35f;
                }
                actionScore -= penalty;
            }
        } else if (nextCombo >= 1 && linesCleared > 0) {
            actionScore += static_cast<float>(nextCombo) * 165.0f;
        }
    }

    if (useHold) {
        actionScore -= 14.0f;
    }

    // 5. Structural Board Evaluation
    float boardScore = 0.0f;

    const float holePenalty = downstacking ? 260.0f : 320.0f;
    const float buriedPenalty = downstacking ? 68.0f : 56.0f;
    boardScore -= static_cast<float>(after.holes) * holePenalty;
    boardScore -= static_cast<float>(after.buriedCells) * buriedPenalty;

    const int holesUncovered = before.holes - after.holes;
    if (holesUncovered > 0) {
        boardScore += static_cast<float>(holesUncovered) * (downstacking ? 360.0f : 195.0f);
    }
    if (downstacking && before.holes > 0) {
        const int coverReduced = before.topHoleCover - after.topHoleCover;
        if (coverReduced > 0) {
            boardScore += static_cast<float>(coverReduced) * 165.0f;
        }
        boardScore -= static_cast<float>(after.topHoleCover) * 48.0f;
    }

    const float bumpW = downstacking ? 18.0f : (prof.quadFocus ? 28.0f : 23.0f);
    boardScore -= static_cast<float>(after.nonWellBumpiness) * bumpW;
    boardScore -= static_cast<float>(after.nonWellBumpSq) * (downstacking ? 3.0f : 5.0f);
    boardScore -= static_cast<float>(after.extraPillars) * (downstacking ? 60.0f : 95.0f);
    boardScore -= static_cast<float>(after.rowTransitions) * (downstacking ? 14.0f : 18.0f);
    boardScore -= static_cast<float>(after.colTransitions) * (downstacking ? 16.0f : 20.0f);

    if (downstacking) {
        boardScore -= static_cast<float>(after.maxHeight) * 72.0f;
        boardScore -= after.avgHeight * 38.0f;
    } else {
        const int excessH = (after.maxHeight > 8) ? (after.maxHeight - 8) : 0;
        boardScore -= static_cast<float>(after.maxHeight) * 10.0f
                    + static_cast<float>(excessH * excessH) * 14.0f;
    }
    if (after.maxHeight > 14) {
        boardScore -= static_cast<float>(after.maxHeight - 14) * 340.0f;
    }
    if (after.maxHeight > 17) {
        boardScore -= static_cast<float>(after.maxHeight - 17) * 620.0f;
    }

    // TETR.IO V-Shape Spawn Survival: protect center spawn columns (3..6) against imminent garbage block-out!
    // Applied to actionScore as well so multi-ply beam search never picks a ply-1 spawn suicide!
    const int pendingRise = (linesCleared == 0)
        ? std::min(8, incomingGarbage)
        : std::max(0, std::min(8, incomingGarbage - attack));
    int centerMaxH = 0;
    for (int c = 3; c <= 6; ++c) {
        if (after.colHeights[c] > centerMaxH) centerMaxH = after.colHeights[c];
    }
    const int projectedSpawnH = centerMaxH + pendingRise;
    if (projectedSpawnH >= 15) {
        boardScore -= static_cast<float>(projectedSpawnH - 14) * 520.0f;
    }
    if (projectedSpawnH >= 19) {
        const float deathPenalty = 24000.0f + static_cast<float>(projectedSpawnH - 18) * 9000.0f;
        actionScore -= deathPenalty;
        boardScore -= deathPenalty;
    }

    // Well Preservation Bonus (9-0, 0-9, or 6-3) during Upstack
    if (!downstacking && after.holes <= 1 && after.maxHeight <= 12) {
        const bool isPrefWell = (after.wellCol == 9 || after.wellCol == 0 ||
                                 after.wellCol == 6 || after.wellCol == 3);
        if (isPrefWell && after.wellDepth >= 2) {
            const int cappedDepth = std::min(after.wellDepth, 6);
            const float wellBonusPerRow = prof.quadFocus ? 68.0f : 48.0f;
            boardScore += static_cast<float>(cappedDepth) * wellBonusPerRow;
            if (after.wellDepth >= 4 && upcomingHasI) {
                boardScore += 130.0f;
            }
        }
    }

    // T-Spin Double Slot Sculpting & Preservation
    if (prof.allowTSpins && !downstacking && after.maxHeight <= 12 && after.holes <= 2) {
        if (after.tSpinSlots > 0) {
            const float tBonus = 350.0f + (upcomingHasT ? 145.0f : 0.0f);
            boardScore += static_cast<float>(after.tSpinSlots) * tBonus;
        }
        if (after.allSpinPockets > 0) {
            boardScore += static_cast<float>(after.allSpinPockets) * 72.0f;
        }
    }

    // Perfect Clear parity preservation when ultra-low
    if (after.maxHeight <= 4 && after.holes == 0 && after.filledCells > 0 && after.filledCells <= 16) {
        if ((after.filledCells % 4) == 0) {
            boardScore += 170.0f;
        }
    }

    return {
        actionScore,
        boardScore,
        actionScore + boardScore,
        attack,
        nextB2B,
        nextCombo,
        downstacking
    };
}

// ============================================================================
// Zero-Allocation Static Workspace for Reachability BFS & Beam Search
// ============================================================================

struct ReachableCand {
    ActivePiece piece{};
    bool useHold = false;
    SpinKind spin = SpinKind::None;
    RotationDir lastRotateDir = RotationDir::CW;
    int kickIndex = 0;
    BitBoard nextBoard{};
    int linesCleared = 0;
    bool isAllClear = false;
    int attack = 0;
    int nextB2B = 0;
    int nextCombo = -1;
    bool downstacking = false;
    float actionScore = 0.0f;
    float boardScore = 0.0f;
    float totalScore = -1e9f;
    std::array<BotInput, 64> movePath{};
    int movePathLen = 0;
};

struct BeamNode {
    BitBoard board{};
    PieceType holdPiece = PieceType::None;
    int queueIdx = 0;
    int b2b = 0;
    int combo = -1;
    float accumActionScore = 0.0f;
    float totalEval = -1e9f;
    int rootIdx = 0;
};

struct SearchScratch {
    // BFS ring buffers (zero heap alloc)
    int8_t bfsX[BFS_MAX_STATES];
    int8_t bfsY[BFS_MAX_STATES];
    uint8_t bfsRot[BFS_MAX_STATES];
    int16_t bfsParent[BFS_MAX_STATES];
    uint8_t bfsAction[BFS_MAX_STATES]; // 0=none, 1=L, 2=R, 3=SD, 4=CW, 5=CCW, 6=180
    int8_t bfsKick[BFS_MAX_STATES];
    uint16_t bfsVisited[BFS_VISIT_SIZE];
    uint16_t bfsEpoch = 1;

    // Candidate deduplication table
    uint16_t candSeen[CAND_SEEN_SIZE];
    uint16_t candEpoch = 1;

    // Ply-1 full candidates (kept so final winner retains exact movePath & metadata)
    ReachableCand ply1[MAX_CANDIDATES];
    int ply1Count = 0;

    // Reusable per-expansion candidate buffer for deeper plies (depth 2..3)
    ReachableCand tempCands[MAX_CANDIDATES];
    int tempCandCount = 0;

    // Beam buffers
    BeamNode beamCurr[MAX_BEAM_WIDTH];
    int beamCurrCount = 0;
    BeamNode beamPool[MAX_BEAM_POOL];
    int beamPoolCount = 0;

    // Lightweight deterministic PRNG for Easy/Normal mistake rate
    uint32_t rngState = 0xA341316Cu;
};

static SearchScratch gScratch;

inline float nextRand01() {
    uint32_t x = gScratch.rngState;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    gScratch.rngState = x ? x : 0xA341316Cu;
    return static_cast<float>(x & 0xFFFFu) / 65536.0f;
}

inline void nextBfsEpoch() {
    ++gScratch.bfsEpoch;
    if (gScratch.bfsEpoch == 0) {
        std::memset(gScratch.bfsVisited, 0, sizeof(gScratch.bfsVisited));
        gScratch.bfsEpoch = 1;
    }
}

inline void nextCandEpoch() {
    ++gScratch.candEpoch;
    if (gScratch.candEpoch == 0) {
        std::memset(gScratch.candSeen, 0, sizeof(gScratch.candSeen));
        gScratch.candEpoch = 1;
    }
}

inline bool markCandSeen(int x, int y, int rot, SpinKind sp) {
    const int ix = x - BFS_X_MIN;
    const int isp = static_cast<int>(sp);
    if (ix < 0 || ix >= BFS_X_SPAN || y < 0 || y >= TOTAL_ROWS || isp < 0 || isp >= SPIN_KIND_COUNT) return false;
    const int idx = (((ix * TOTAL_ROWS + y) * 4 + (rot & 3)) * SPIN_KIND_COUNT) + isp;
    if (gScratch.candSeen[idx] == gScratch.candEpoch) return false;
    gScratch.candSeen[idx] = gScratch.candEpoch;
    return true;
}

void reconstructMovePath(int stateIdx, std::array<BotInput, 64>& outPath, int& outLen) {
    BotInput rev[64];
    int count = 0;
    int cur = stateIdx;
    while (cur > 0 && count < 63) {
        const uint8_t act = gScratch.bfsAction[cur];
        if (act >= 1 && act <= 6) {
            rev[count++] = static_cast<BotInput>(act);
        }
        cur = gScratch.bfsParent[cur];
    }
    int len = 0;
    for (int i = count - 1; i >= 0; --i) {
        outPath[len++] = rev[i];
    }
    outPath[len++] = BotInput::HardDrop;
    outLen = len;
}

// ============================================================================
// Reachability BFS & Fast Drop-Only Generator (Zero Heap Allocations!)
// ============================================================================

void generateCandidatesForPiece(const BitBoard& board,
                                const BitBoardMetrics& diagBefore,
                                PieceType pieceType,
                                bool useHold,
                                int currentB2B,
                                int currentCombo,
                                int incomingGarbage,
                                bool upcomingHasT,
                                bool upcomingHasI,
                                const IntelligenceProfile& prof,
                                bool buildMovePath,
                                ReachableCand* outBuf,
                                int& outCount) {
    if (pieceType == PieceType::None || pieceType == PieceType::Garbage) return;
    const int pIdx = static_cast<int>(pieceType);
    const int spawnX = 3;
    int spawnY = BUFFER_ROWS - 2;

    if (!isValidBits(board, pIdx, spawnX, spawnY, 0)) {
        bool lifted = false;
        for (int lift = 1; lift <= 4; ++lift) {
            if (isValidBits(board, pIdx, spawnX, spawnY - lift, 0)) {
                spawnY -= lift;
                lifted = true;
                break;
            }
        }
        if (!lifted) return;
    }

    nextCandEpoch();

    auto pushCandidate = [&](int x, int y, int rot, SpinKind spin,
                             RotationDir rotDir, int kickIdx, int bfsStateIdx) {
        if (outCount >= MAX_CANDIDATES) return;
        if (!markCandSeen(x, y, rot, spin)) return;

        ReachableCand& c = outBuf[outCount];
        const LockResult lr = lockAndClearBits(board, pIdx, x, y, rot, c.nextBoard);
        const BitBoardMetrics diagAfter = analyzeBitBoard(c.nextBoard, prof.allowTSpins);
        const PlacementEval ev = evaluateTransition(
            diagBefore, diagAfter, lr.linesCleared, spin, lr.isAllClear,
            currentB2B, currentCombo, useHold, incomingGarbage,
            upcomingHasT, upcomingHasI, prof
        );

        c.piece = ActivePiece{pieceType, x, y, rot};
        c.useHold = useHold;
        c.spin = spin;
        c.lastRotateDir = rotDir;
        c.kickIndex = kickIdx;
        c.linesCleared = lr.linesCleared;
        c.isAllClear = lr.isAllClear;
        c.attack = ev.attack;
        c.nextB2B = ev.nextB2B;
        c.nextCombo = ev.nextCombo;
        c.downstacking = ev.downstacking;
        c.actionScore = ev.actionScore;
        c.boardScore = ev.boardScore;
        c.totalScore = ev.totalScore;
        c.movePathLen = 0;

        if (buildMovePath) {
            if (bfsStateIdx >= 0) {
                reconstructMovePath(bfsStateIdx, c.movePath, c.movePathLen);
            } else {
                int len = 0;
                if (rot == 1) c.movePath[len++] = BotInput::CW;
                else if (rot == 2) c.movePath[len++] = BotInput::Rot180;
                else if (rot == 3) c.movePath[len++] = BotInput::CCW;
                int dx = x - spawnX;
                while (dx < 0 && len < 63) { c.movePath[len++] = BotInput::Left; ++dx; }
                while (dx > 0 && len < 63) { c.movePath[len++] = BotInput::Right; --dx; }
                c.movePath[len++] = BotInput::HardDrop;
                c.movePathLen = len;
            }
        }
        ++outCount;
    };

    // Fast Path (Easy & Normal, or O-piece): direct hard-drop from top across all rotations & columns
    if (!prof.allowTSpins || pieceType == PieceType::O) {
        const int rotCount = (pieceType == PieceType::O) ? 1 : 4;
        for (int rot = 0; rot < rotCount; ++rot) {
            const ShapeInfo& sh = gShapeLut[pIdx][rot];
            const int minX = -sh.minX;
            const int maxX = BOARD_COLS - 1 - sh.maxX;
            for (int x = minX; x <= maxX; ++x) {
                if (!isValidBits(board, pIdx, x, spawnY, rot)) continue;
                const int gy = getDropYBits(board, pIdx, x, spawnY, rot);
                pushCandidate(x, gy, rot, SpinKind::None, RotationDir::CW, 0, -1);
            }
        }
        return;
    }

    // Full Reachability BFS (Hard & VinceHD): Soft Drop + Overhang Tucks + SRS+ CW/CCW/180° Wall Kicks!
    nextBfsEpoch();
    const uint16_t epoch = gScratch.bfsEpoch;
    const int topRow = getTopOccupiedRowBits(board);
    // Safe sky ceiling where any piece can freely rotate/shift before entering the stack surface
    const int skyCeiling = std::max(spawnY, std::min(TOTAL_ROWS - 5, topRow - 4));

    int head = 0;
    int tail = 0;

    auto enqueue = [&](int x, int y, int rot, int parent, uint8_t action, int kick) {
        if (tail >= BFS_MAX_STATES) return;
        const int ix = x - BFS_X_MIN;
        if (ix < 0 || ix >= BFS_X_SPAN || y < 0 || y >= TOTAL_ROWS) return;
        const int vIdx = (ix * TOTAL_ROWS + y) * 4 + (rot & 3);
        if (gScratch.bfsVisited[vIdx] == epoch) return;
        gScratch.bfsVisited[vIdx] = epoch;
        gScratch.bfsX[tail] = static_cast<int8_t>(x);
        gScratch.bfsY[tail] = static_cast<int8_t>(y);
        gScratch.bfsRot[tail] = static_cast<uint8_t>(rot);
        gScratch.bfsParent[tail] = static_cast<int16_t>(parent);
        gScratch.bfsAction[tail] = action;
        gScratch.bfsKick[tail] = static_cast<int8_t>(kick);
        ++tail;
    };

    // Seed BFS in open sky: every rotation & column dropped directly to the surface (skyCeiling or ground)
    // This makes BFS 4x faster while remaining 100% physically reachable from spawn!
    for (int rot = 0; rot < 4; ++rot) {
        const ShapeInfo& sh = gShapeLut[pIdx][rot];
        const int minX = -sh.minX;
        const int maxX = BOARD_COLS - 1 - sh.maxX;
        // Start from spawnX and walk left/right in open air so blocked high stacks stay accurate
        int startDropY = spawnY;
        if (!isValidBits(board, pIdx, spawnX, startDropY, rot)) continue;

        auto seedColumn = [&](int x) {
            int gy = getDropYBits(board, pIdx, x, startDropY, rot);
            // Enqueue landing spot AND overhang entry height (skyCeiling) if above landing
            int entryY = (skyCeiling < gy) ? skyCeiling : gy;
            enqueue(x, entryY, rot, -1, 0, 0);
            if (gy > entryY) {
                enqueue(x, gy, rot, -1, 3, 0);
            }
        };

        seedColumn(spawnX);
        for (int x = spawnX - 1; x >= minX; --x) {
            if (!isValidBits(board, pIdx, x, startDropY, rot)) break;
            seedColumn(x);
        }
        for (int x = spawnX + 1; x <= maxX; ++x) {
            if (!isValidBits(board, pIdx, x, startDropY, rot)) break;
            seedColumn(x);
        }
    }

    static constexpr RotationDir rotDirs[3] = {RotationDir::CW, RotationDir::CCW, RotationDir::Rot180};
    static constexpr uint8_t rotActs[3] = {4, 5, 6};

    while (head < tail) {
        const int cur = head++;
        const int cx = gScratch.bfsX[cur];
        const int cy = gScratch.bfsY[cur];
        const int crot = gScratch.bfsRot[cur];
        const uint8_t act = gScratch.bfsAction[cur];
        const int kick = gScratch.bfsKick[cur];

        // 1. Check if this state rests on ground -> valid placement!
        const bool canFall = isValidBits(board, pIdx, cx, cy + 1, crot);
        if (!canFall) {
            const bool lastWasRot = (act >= 4 && act <= 6);
            RotationDir rDir = RotationDir::CW;
            if (act == 5) rDir = RotationDir::CCW;
            else if (act == 6) rDir = RotationDir::Rot180;
            const SpinKind sp = lastWasRot
                ? detectSpinBits(board, pieceType, cx, cy, crot, true, rDir, kick)
                : SpinKind::None;
            pushCandidate(cx, cy, crot, sp, rDir, lastWasRot ? kick : 0, cur);
        } else {
            // Soft Drop (y + 1)
            enqueue(cx, cy + 1, crot, cur, 3, 0);
        }

        // 2. Horizontal slides (tucks under overhangs!)
        if (isValidBits(board, pIdx, cx - 1, cy, crot)) {
            enqueue(cx - 1, cy, crot, cur, 1, 0);
        }
        if (isValidBits(board, pIdx, cx + 1, cy, crot)) {
            enqueue(cx + 1, cy, crot, cur, 2, 0);
        }

        // 3. SRS+ Rotations (CW, CCW, 180°) with exact first-valid wallkick semantics
        for (int di = 0; di < 3; ++di) {
            const RotationDir d = rotDirs[di];
            const int toRot = getNextRotation(crot, d);
            const KickList kl = getWallKicks(pieceType, crot, toRot, d);
            for (int k = 0; k < kl.count; ++k) {
                const int kx = cx + kl.offsets[k].first;
                const int ky = cy + kl.offsets[k].second;
                if (isValidBits(board, pIdx, kx, ky, toRot)) {
                    enqueue(kx, ky, toRot, cur, rotActs[di], k);
                    break; // First valid SRS+ kick wins
                }
            }
        }
    }
}

bool queueHasPiece(const std::array<PieceType, 5>& q, int fromIdx, PieceType holdP, PieceType target) {
    if (holdP == target) return true;
    const int end = std::min(5, fromIdx + 3);
    for (int i = fromIdx; i < end; ++i) {
        if (q[i] == target) return true;
    }
    return false;
}

const char* buildReasonText(const ReachableCand& c) {
    if (c.isAllClear) return "ALL CLEAR!";
    if (c.spin == SpinKind::TSpin) {
        if (c.linesCleared >= 3) return "T-SPIN TRIPLE";
        if (c.linesCleared == 2) return "T-SPIN DOUBLE";
        return "T-SPIN SINGLE";
    }
    if (c.spin == SpinKind::TSpinMini) return "T-SPIN MINI";
    if (c.spin == SpinKind::AllSpin || c.spin == SpinKind::Spin180) {
        switch (c.piece.type) {
            case PieceType::L: return "L-SPIN";
            case PieceType::J: return "J-SPIN";
            case PieceType::S: return "S-SPIN";
            case PieceType::Z: return "Z-SPIN";
            case PieceType::I: return "I-SPIN";
            default:           return "ALL-SPIN";
        }
    }
    if (c.linesCleared >= 4) return "QUAD";
    if (c.downstacking && c.linesCleared > 0) return "DOWNSTACK";
    if (c.downstacking) return "DIG";
    return "UPSTACK";
}

} // namespace

double AggressiveBotAI::getMoveIntervalMs(BotDifficulty difficulty) {
    switch (difficulty) {
        case BotDifficulty::Easy:    return 1000.0; // 1.0 PPS (Fácil)
        case BotDifficulty::Normal:  return 555.0;  // 1.8 PPS (Médio)
        case BotDifficulty::Hard:    return 355.0;  // 2.8 PPS (Difícil S/SS)
        case BotDifficulty::VinceHD: return 238.0;  // 4.2 PPS (Pro VinceHD X)
    }
    return 355.0;
}

BotDecision AggressiveBotAI::findBestMove(const BoardGrid& board,
                                          PieceType currentPiece,
                                          PieceType holdPiece,
                                          const std::array<PieceType, 5>& nextQueue,
                                          int currentB2B,
                                          int currentCombo,
                                          BotDifficulty difficulty,
                                          int incomingGarbage) {
    initShapeLut();
    const auto startTime = std::chrono::steady_clock::now();

    BotDecision best{};
    const IntelligenceProfile prof = getProfile(difficulty);

    BitBoard rootBoard{};
    boardGridToBitBoard(board, rootBoard);
    const BitBoardMetrics diagRoot = analyzeBitBoard(rootBoard, prof.allowTSpins);

    const bool hasT = queueHasPiece(nextQueue, 0, holdPiece, PieceType::T);
    const bool hasI = queueHasPiece(nextQueue, 0, holdPiece, PieceType::I);

    // ------------------------------------------------------------------------
    // PLY 1: Expand Current Piece + Hold Option (if allowed by difficulty)
    // ------------------------------------------------------------------------
    gScratch.ply1Count = 0;

    generateCandidatesForPiece(
        rootBoard, diagRoot, currentPiece, false,
        currentB2B, currentCombo, incomingGarbage, hasT, hasI,
        prof, true, gScratch.ply1, gScratch.ply1Count
    );

    if (prof.allowHold) {
        const PieceType altPiece = (holdPiece != PieceType::None) ? holdPiece : nextQueue[0];
        if (altPiece != PieceType::None && altPiece != currentPiece) {
            generateCandidatesForPiece(
                rootBoard, diagRoot, altPiece, true,
                currentB2B, currentCombo, incomingGarbage, hasT, hasI,
                prof, true, gScratch.ply1, gScratch.ply1Count
            );
        }
    }

    if (gScratch.ply1Count == 0) {
        return best;
    }

    // Sort Ply-1 candidates descending by immediate totalScore
    std::sort(gScratch.ply1, gScratch.ply1 + gScratch.ply1Count,
              [](const ReachableCand& a, const ReachableCand& b) {
                  return a.totalScore > b.totalScore;
              });

    // Immediate 1-Ply All Clear takes absolute priority!
    if (gScratch.ply1[0].isAllClear) {
        const ReachableCand& c = gScratch.ply1[0];
        best.valid = true;
        best.piece = c.piece;
        best.useHold = c.useHold;
        best.spin = c.spin;
        best.lastRotateDir = c.lastRotateDir;
        best.kickIndex = c.kickIndex;
        best.linesCleared = c.linesCleared;
        best.attack = c.attack;
        best.isAllClear = true;
        best.downstackMode = c.downstacking;
        best.score = c.totalScore;
        best.movePath = c.movePath;
        best.movePathLen = c.movePathLen;
        best.reason = "ALL CLEAR!";
        return best;
    }

    int chosenRootIdx = 0;
    float chosenScore = gScratch.ply1[0].totalScore;

    // ------------------------------------------------------------------------
    // DEPTH 1 (Easy / Normal): Apply realistic human mistake rate if configured
    // ------------------------------------------------------------------------
    if (prof.depth <= 1 || nextQueue[0] == PieceType::None) {
        if (prof.mistakeRate > 0.0f && gScratch.ply1Count > 1 && nextRand01() < prof.mistakeRate) {
            const int maxPick = std::min(gScratch.ply1Count - 1, prof.isCasual ? 4 : 2);
            chosenRootIdx = 1 + static_cast<int>(nextRand01() * static_cast<float>(maxPick));
            if (chosenRootIdx >= gScratch.ply1Count) chosenRootIdx = gScratch.ply1Count - 1;
            chosenScore = gScratch.ply1[chosenRootIdx].totalScore;
        }
    } else {
        // --------------------------------------------------------------------
        // DEPTH 2..3 BEAM SEARCH (Hard K=8 Depth 2, VinceHD K=10 Depth 3)
        // Zero dynamic heap allocations + strict microsecond 60 FPS time guard!
        // --------------------------------------------------------------------
        const int K = std::min(prof.beamWidth, std::min(gScratch.ply1Count, MAX_BEAM_WIDTH));
        gScratch.beamCurrCount = K;

        for (int i = 0; i < K; ++i) {
            const ReachableCand& c1 = gScratch.ply1[i];
            BeamNode& node = gScratch.beamCurr[i];
            node.board = c1.nextBoard;
            if (c1.useHold) {
                node.holdPiece = currentPiece;
                node.queueIdx = (holdPiece != PieceType::None) ? 0 : 1;
            } else {
                node.holdPiece = holdPiece;
                node.queueIdx = 0;
            }
            node.b2b = c1.nextB2B;
            node.combo = c1.nextCombo;
            node.accumActionScore = c1.actionScore;
            node.totalEval = c1.totalScore;
            node.rootIdx = i;
        }

        // Discount deeper plies slightly so immediate guaranteed TSD/Quads beat uncertain future lines
        static constexpr float plyDiscount[4] = {1.0f, 1.0f, 0.92f, 0.84f};

        for (int ply = 2; ply <= prof.depth; ++ply) {
            // 60 FPS Switch time budget check before launching deeper ply
            const auto elapsedUs = std::chrono::duration_cast<std::chrono::microseconds>(
                std::chrono::steady_clock::now() - startTime
            ).count();
            if (elapsedUs > prof.timeBudgetUs) {
                break;
            }

            gScratch.beamPoolCount = 0;
            const float disc = plyDiscount[ply];
            bool abortedMidPly = false;

            for (int bi = 0; bi < gScratch.beamCurrCount; ++bi) {
                // Re-check time budget inside ply 3 loop to guarantee < 6ms worst-case on Switch
                if (ply >= 3 && (bi & 1) == 1) {
                    const auto nowUs = std::chrono::duration_cast<std::chrono::microseconds>(
                        std::chrono::steady_clock::now() - startTime
                    ).count();
                    if (nowUs > prof.timeBudgetUs) {
                        abortedMidPly = true;
                        break;
                    }
                }

                const BeamNode& parent = gScratch.beamCurr[bi];
                if (parent.queueIdx >= 5 || nextQueue[parent.queueIdx] == PieceType::None) {
                    continue;
                }

                const PieceType activeP = nextQueue[parent.queueIdx];
                const PieceType nextP = (parent.queueIdx + 1 < 5) ? nextQueue[parent.queueIdx + 1] : PieceType::None;
                const BitBoardMetrics diagParent = analyzeBitBoard(parent.board, prof.allowTSpins);
                const bool pHasT = queueHasPiece(nextQueue, parent.queueIdx + 1, parent.holdPiece, PieceType::T);
                const bool pHasI = queueHasPiece(nextQueue, parent.queueIdx + 1, parent.holdPiece, PieceType::I);

                gScratch.tempCandCount = 0;

                // Expand active piece at this ply
                generateCandidatesForPiece(
                    parent.board, diagParent, activeP, false,
                    parent.b2b, parent.combo, incomingGarbage, pHasT, pHasI,
                    prof, false, gScratch.tempCands, gScratch.tempCandCount
                );

                // Expand Hold swap at this ply (only on ply 2 to stay blazingly fast at 60 FPS)
                if (prof.allowHold && ply == 2) {
                    const PieceType altP = (parent.holdPiece != PieceType::None) ? parent.holdPiece : nextP;
                    if (altP != PieceType::None && altP != activeP) {
                        generateCandidatesForPiece(
                            parent.board, diagParent, altP, true,
                            parent.b2b, parent.combo, incomingGarbage, pHasT, pHasI,
                            prof, false, gScratch.tempCands, gScratch.tempCandCount
                        );
                    }
                }

                if (gScratch.tempCandCount == 0) continue;

                // Keep top 4 children from each beam parent (zero-alloc partial sort)
                const int keepPerParent = std::min(4, gScratch.tempCandCount);
                std::partial_sort(
                    gScratch.tempCands,
                    gScratch.tempCands + keepPerParent,
                    gScratch.tempCands + gScratch.tempCandCount,
                    [](const ReachableCand& a, const ReachableCand& b) {
                        return a.totalScore > b.totalScore;
                    }
                );

                for (int ci = 0; ci < keepPerParent && gScratch.beamPoolCount < MAX_BEAM_POOL; ++ci) {
                    const ReachableCand& c = gScratch.tempCands[ci];
                    BeamNode& child = gScratch.beamPool[gScratch.beamPoolCount++];
                    child.board = c.nextBoard;
                    if (c.useHold) {
                        child.holdPiece = activeP;
                        child.queueIdx = parent.queueIdx + ((parent.holdPiece != PieceType::None) ? 1 : 2);
                    } else {
                        child.holdPiece = parent.holdPiece;
                        child.queueIdx = parent.queueIdx + 1;
                    }
                    child.b2b = c.nextB2B;
                    child.combo = c.nextCombo;
                    child.accumActionScore = parent.accumActionScore + c.actionScore * disc;
                    child.totalEval = child.accumActionScore + c.boardScore;
                    child.rootIdx = parent.rootIdx;
                }
            }

            if (gScratch.beamPoolCount == 0 || abortedMidPly) {
                break;
            }

            const int nextK = std::min(K, gScratch.beamPoolCount);
            std::partial_sort(
                gScratch.beamPool,
                gScratch.beamPool + nextK,
                gScratch.beamPool + gScratch.beamPoolCount,
                [](const BeamNode& a, const BeamNode& b) {
                    return a.totalEval > b.totalEval;
                }
            );

            gScratch.beamCurrCount = nextK;
            for (int i = 0; i < nextK; ++i) {
                gScratch.beamCurr[i] = gScratch.beamPool[i];
            }
        }

        if (gScratch.beamCurrCount > 0) {
            chosenRootIdx = gScratch.beamCurr[0].rootIdx;
            chosenScore = gScratch.beamCurr[0].totalEval;
        }
    }

    const ReachableCand& chosen = gScratch.ply1[chosenRootIdx];
    best.valid = true;
    best.piece = chosen.piece;
    best.useHold = chosen.useHold;
    best.spin = chosen.spin;
    best.lastRotateDir = chosen.lastRotateDir;
    best.kickIndex = chosen.kickIndex;
    best.linesCleared = chosen.linesCleared;
    best.attack = chosen.attack;
    best.isAllClear = chosen.isAllClear;
    best.downstackMode = chosen.downstacking;
    best.score = chosenScore;
    best.movePath = chosen.movePath;
    best.movePathLen = chosen.movePathLen;
    best.reason = buildReasonText(chosen);
    return best;
}

} // namespace tetrio
