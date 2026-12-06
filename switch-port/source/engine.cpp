#include "engine.hpp"
#include <algorithm>
#include <cmath>

namespace tetrio {

namespace {

constexpr float PI_F = 3.14159265f;

float getBlitzGravityForLevel(int level) {
    static constexpr float table[16] = {
        0.02f, 0.035f, 0.055f, 0.085f, 0.125f,
        0.18f, 0.26f, 0.38f, 0.55f, 0.8f,
        1.15f, 1.6f, 2.2f, 3.2f, 5.0f, 20.0f
    };
    int idx = std::clamp(level - 1, 0, 15);
    return table[idx];
}

} // namespace

int calculateAttackValue(int lines, SpinKind spin, bool isB2B, int combo, bool isAllClear) {
    int atk = 0;
    if (spin == SpinKind::TSpin) {
        if (lines == 1) atk = 2;
        else if (lines == 2) atk = 4;
        else if (lines >= 3) atk = 6;
    } else if (spin == SpinKind::TSpinMini) {
        if (lines == 1) atk = 0;
        else if (lines == 2) atk = 1;
    } else if (spin == SpinKind::AllSpin || spin == SpinKind::Spin180) {
        if (lines == 1) atk = 1;
        else if (lines == 2) atk = 3;
        else if (lines >= 3) atk = 5;
    } else {
        if (lines == 2) atk = 1;
        else if (lines == 3) atk = 2;
        else if (lines >= 4) atk = 4;
    }
    if (isB2B && lines > 0) atk += 1;
    if (combo >= 1) {
        static constexpr int comboTable[12] = {0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4, 5};
        atk += comboTable[std::min(combo, 11)];
    }
    if (isAllClear) atk += 10;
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
                           bool lastMoveWasRotate, RotationDir lastRotateDir, int lastKickIndex) {
    if (!lastMoveWasRotate) return SpinKind::None;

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
            if (x < 0 || x >= BOARD_COLS || y < 0 || y >= TOTAL_ROWS) return true;
            return board[y][x] != PieceType::None;
        };
        int occupied = 0;
        bool cOcc[4]{};
        for (int i = 0; i < 4; ++i) {
            cOcc[i] = isBlocked(corners[i][0], corners[i][1]);
            if (cOcc[i]) ++occupied;
        }
        if (occupied >= 3) {
            if (lastRotateDir == RotationDir::Rot180) return SpinKind::Spin180;
            static constexpr int frontIdx[4][2] = {{0, 1}, {1, 2}, {2, 3}, {3, 0}};
            int fCount = (cOcc[frontIdx[piece.rotation][0]] ? 1 : 0) +
                         (cOcc[frontIdx[piece.rotation][1]] ? 1 : 0);
            if (fCount == 2 || lastKickIndex == 4) {
                return SpinKind::TSpin;
            }
            return SpinKind::TSpinMini;
        }
        return SpinKind::None;
    }

    if (piece.type == PieceType::O) return SpinKind::None;

    bool immobile =
        !isValidOnBoard(board, piece.type, piece.x - 1, piece.y, piece.rotation) &&
        !isValidOnBoard(board, piece.type, piece.x + 1, piece.y, piece.rotation) &&
        !isValidOnBoard(board, piece.type, piece.x, piece.y - 1, piece.rotation);
    if (immobile) {
        return (lastRotateDir == RotationDir::Rot180) ? SpinKind::Spin180 : SpinKind::AllSpin;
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

bool isAllClearOnBoard(const BoardGrid& board) {
    for (int r = 0; r < TOTAL_ROWS; ++r) {
        for (int c = 0; c < BOARD_COLS; ++c) {
            if (board[r][c] != PieceType::None) return false;
        }
    }
    return true;
}

namespace {

std::string buildCalloutLabel(int lines, SpinKind spin, PieceType piece, bool isAllClear) {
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

    if (spin == SpinKind::TSpin) {
        if (lines == 0) return "T-SPIN";
        return std::string("T-SPIN ") + lineWord;
    }
    if (spin == SpinKind::TSpinMini) {
        if (lines == 0) return "T-SPIN MINI";
        return std::string("T-SPIN MINI ") + lineWord;
    }
    if (spin == SpinKind::Spin180) {
        return std::string("180 ") + pName + "-SPIN " + lineWord;
    }
    if (spin == SpinKind::AllSpin) {
        return std::string(pName) + "-SPIN " + lineWord;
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
// Offline four.lol & Competitive Spins Dojo Library
// ============================================================================
const std::vector<DojoDrill>& getDojoDrills() {
    static const std::vector<DojoDrill> drills = {
        {
            "tki3",
            "TKI-3 OPENING (TSD)",
            "FOUR.LOL OPENER",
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
                 "T-SPIN DOUBLE", "Drop T into notch (X=2), rotate CCW/CW into TSD"}
            }
        },
        {
            "dt-cannon",
            "DT CANNON (TSD -> TST)",
            "FOUR.LOL OPENER",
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
                 "STAGE 1: TSD", "Slide T into top overhang and spin for T-Spin Double"},
                {PieceType::T, 2, BUFFER_ROWS + 17, 1, true, false, false, 3,
                 "STAGE 2: TST", "Stand T vertical against column 3 and kick into TST"}
            }
        },
        {
            "z-spin",
            "Z-SPIN DOUBLE (SRS+)",
            "ALL-SPIN MASTERY",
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
                 "Z-SPIN DOUBLE", "Drop Z vertical (rot 3) at col 5, rotate CCW into Z-Spin Double"}
            }
        },
        {
            "s-spin",
            "S-SPIN DOUBLE (SRS+)",
            "ALL-SPIN MASTERY",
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
                 "S-SPIN DOUBLE", "Drop S vertical (rot 1) at col 3, rotate CW into S-Spin Double"}
            }
        },
        {
            "i-spin",
            "I-SPIN KICK (HORIZONTAL)",
            "ALL-SPIN MASTERY",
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
                 "I-SPIN SINGLE", "Drop vertical I at col 8, rotate CW to kick horizontally"}
            }
        },
        {
            "j-spin",
            "J-SPIN DOUBLE (HOOK)",
            "ALL-SPIN MASTERY",
            {
                "..........",
                "..........",
                "..........",
                "..........",
                "..........",
                "GGG...GGGG",
                "GGGGG.GGGG",
                "GGGGG.GGGG"
            },
            {
                {PieceType::J, 3, BUFFER_ROWS + 17, 2, true, false, false, 2,
                 "J-SPIN DOUBLE", "Lower J vertical into pocket, rotate CW to hook under"}
            }
        },
        {
            "l-spin",
            "L-SPIN DOUBLE (HOOK)",
            "ALL-SPIN MASTERY",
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
                 "L-SPIN DOUBLE", "Drop L vertical (rot 1) at col 4, rotate CW to hook into L-Spin Double"}
            }
        },
        {
            "spin-180",
            "180 DEG T-SPIN (SRS+)",
            "180 ROTATION TECH",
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
                 "180 T-SPIN DOUBLE", "Position T upright over slot and press X/Y (180 rot)"}
            }
        },
        {
            "pco-finish",
            "PERFECT CLEAR OPENER (PCO)",
            "ALL CLEAR FOUR.LOL",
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
                 "STEP 1: PLACE I", "Drop vertical I at column 8/9 to build PC box"},
                {PieceType::T, 6, BUFFER_ROWS + 17, 1, false, true, false, 4,
                 "STEP 2: ALL CLEAR!", "Clear remaining lines cleanly for 100% Perfect Clear"}
            }
        },
        {
            "stmb-cave",
            "STMB CAVE (MIDGAME TSD)",
            "MIDGAME FOUR.LOL",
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
                 "STMB CAVE TSD", "Tuck T into right-side cave overhang for TSD"}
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

uint32_t TetrisEngine::nextRand() {
    uint32_t x = m_rngState;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    m_rngState = x ? x : 0xA5A55A5Au;
    return m_rngState;
}

void TetrisEngine::refillBag() {
    std::array<PieceType, 7> bag = {
        PieceType::I, PieceType::O, PieceType::T, PieceType::S,
        PieceType::Z, PieceType::J, PieceType::L
    };
    for (int i = 6; i > 0; --i) {
        int j = static_cast<int>(nextRand() % static_cast<uint32_t>(i + 1));
        std::swap(bag[i], bag[j]);
    }
    for (PieceType p : bag) {
        m_queue.push_back(p);
    }
}

PieceType TetrisEngine::popNextPiece() {
    while (m_queue.size() < 14) {
        refillBag();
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
    m_pendingGarbage = 0;
    m_lastGarbageHole = static_cast<int>(nextRand() % BOARD_COLS);
    m_dojoCompleted = false;
    m_dojoFeedback.clear();

    if (mode == GameMode::Dojo) {
        loadDojoDrill(dojoDrillIndex);
    } else {
        refillBag();
        refillBag();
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
    refillBag();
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

void TetrisEngine::spawnPiece(PieceType forcedType) {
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

    if (!isValidPosition(m_active.type, m_active.x, m_active.y, m_active.rotation)) {
        // Try spawning one row higher inside buffer before topping out
        if (isValidPosition(m_active.type, m_active.x, m_active.y - 1, m_active.rotation)) {
            m_active.y -= 1;
        } else if (m_mode == GameMode::Zen) {
            for (auto& row : m_board) row.fill(PieceType::None);
        } else {
            m_topOut = true;
            m_finished = true;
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
        m_stats.score += 1;
        m_lastMoveWasRotate = false;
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
    if (m_finished || m_holdUsed) return false;
    PieceType current = m_active.type;
    if (m_hold == PieceType::None) {
        m_hold = current;
        spawnPiece();
    } else {
        PieceType swapped = m_hold;
        m_hold = current;
        spawnPiece(swapped);
    }
    m_holdUsed = true;
    m_pieceKeysThisTurn = 0;
    return true;
}

void TetrisEngine::applyIrsIhs(bool holdHeld, bool cwHeld, bool ccwHeld, bool rot180Held,
                               bool& outIhsTriggered, bool& outIrsTriggered) {
    outIhsTriggered = false;
    outIrsTriggered = false;
    if (m_finished) return;

    if (holdHeld && !m_holdUsed) {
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
    return detectSpinOnBoard(m_board, m_active, m_lastMoveWasRotate, m_lastRotateDir, m_lastKickIndex);
}

bool TetrisEngine::isAllClearBoard() const {
    return isAllClearOnBoard(m_board);
}

void TetrisEngine::addIncomingGarbage(int lines) {
    if (lines <= 0 || m_finished) return;
    m_pendingGarbage = std::min(24, m_pendingGarbage + lines);
}

bool TetrisEngine::pushGarbageRows(int count) {
    if (count <= 0) return false;
    bool overflowed = false;
    // Check if top rows overflow above buffer
    for (int r = 0; r < std::min(count, TOTAL_ROWS); ++r) {
        for (int c = 0; c < BOARD_COLS; ++c) {
            if (m_board[r][c] != PieceType::None) {
                overflowed = true;
            }
        }
    }
    // Shift existing rows upward by count
    for (int r = 0; r < TOTAL_ROWS - count; ++r) {
        m_board[r] = m_board[r + count];
    }
    // Keep clean well hole with 30% chance to shift hole per garbage batch (authentic TETR.IO cheese)
    if ((nextRand() % 100) < 30) {
        m_lastGarbageHole = static_cast<int>(nextRand() % BOARD_COLS);
    }
    for (int r = TOTAL_ROWS - count; r < TOTAL_ROWS; ++r) {
        m_board[r].fill(PieceType::Garbage);
        m_board[r][m_lastGarbageHole] = PieceType::None;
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
    bool lockedEntirelyAboveVisible = true;
    for (const auto& c : cells) {
        if (c.y >= 0 && c.y < TOTAL_ROWS && c.x >= 0 && c.x < BOARD_COLS) {
            m_board[c.y][c.x] = placed.type;
        }
        if (c.y >= BUFFER_ROWS) lockedEntirelyAboveVisible = false;
    }

    // Clear full lines & snapshot exact mino colors of each cleared row (zero-allocation fixed array)
    ev.clearedRowColorsCount = 0;
    for (int r = 0; r < TOTAL_ROWS; ++r) {
        bool full = true;
        for (int c = 0; c < BOARD_COLS; ++c) {
            if (m_board[r][c] == PieceType::None) {
                full = false;
                break;
            }
        }
        if (full) {
            ev.clearedRows.push_back(r);
            if (ev.clearedRowColorsCount < 4) {
                ev.clearedRowColors[ev.clearedRowColorsCount] = m_board[r];
                ++ev.clearedRowColorsCount;
            }
        }
    }

    ev.linesCleared = static_cast<int>(ev.clearedRows.size());
    if (ev.linesCleared > 0) {
        int writeRow = TOTAL_ROWS - 1;
        for (int r = TOTAL_ROWS - 1; r >= 0; --r) {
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

    // Update Combo (REN) & Back-to-Back (B2B)
    if (ev.linesCleared > 0) {
        m_stats.combo += 1;
        m_stats.maxCombo = std::max(m_stats.maxCombo, m_stats.combo);
        bool difficult = (ev.linesCleared >= 4) || (spin != SpinKind::None);
        if (difficult) {
            if (m_stats.b2b > 0) {
                ev.isB2B = true;
            }
            m_stats.b2b += 1;
            m_stats.maxB2B = std::max(m_stats.maxB2B, m_stats.b2b);
        } else {
            if (m_stats.b2b >= 2) {
                ev.b2bBroken = true;
            }
            m_stats.b2b = 0;
        }
    } else {
        if (m_stats.combo >= 3) {
            ev.comboBroken = true;
        }
        m_stats.combo = -1;
    }

    ev.combo = m_stats.combo;
    ev.b2bCount = std::max(0, m_stats.b2b - 1);

    // Scoring & Attack
    int baseScore = 0;
    if (spin == SpinKind::TSpin) {
        static constexpr int ts[4] = {400, 800, 1200, 1600};
        baseScore = ts[std::min(ev.linesCleared, 3)];
    } else if (spin == SpinKind::TSpinMini) {
        static constexpr int tsm[3] = {100, 200, 400};
        baseScore = tsm[std::min(ev.linesCleared, 2)];
    } else if (spin == SpinKind::AllSpin || spin == SpinKind::Spin180) {
        baseScore = 300 + ev.linesCleared * 450;
    } else {
        static constexpr int normal[5] = {0, 100, 300, 500, 800};
        baseScore = normal[std::min(ev.linesCleared, 4)];
    }
    if (ev.isB2B && ev.linesCleared > 0) baseScore = (baseScore * 3) / 2;
    if (ev.combo > 0) baseScore += 50 * ev.combo;
    if (ev.isAllClear) baseScore += 3500;

    ev.scoreDelta = baseScore * m_stats.level + dropBonusPoints;
    ev.attack = calculateAttackValue(ev.linesCleared, spin, ev.isB2B, ev.combo, ev.isAllClear);
    ev.label = buildCalloutLabel(ev.linesCleared, spin, placed.type, ev.isAllClear);

    // Garbage Cancellation & Push-Up (Versus / Mode 99)
    if (ev.attack > 0 && m_pendingGarbage > 0) {
        int canceled = std::min(ev.attack, m_pendingGarbage);
        m_pendingGarbage -= canceled;
        ev.attackCanceled = canceled;
        ev.attackOutgoing = ev.attack - canceled;
    } else {
        ev.attackOutgoing = ev.attack;
    }

    // Receive queued garbage when locking a piece without clearing lines (cap 8 per lock like TETR.IO)
    if (ev.linesCleared == 0 && m_pendingGarbage > 0 &&
        (m_mode == GameMode::VsBot || m_mode == GameMode::Royale99)) {
        int rise = std::min(m_pendingGarbage, 8);
        m_pendingGarbage -= rise;
        ev.garbageReceived = rise;
        if (pushGarbageRows(rise)) {
            m_topOut = true;
            m_finished = true;
        }
    }

    // Accumulate stats & Finesse accuracy
    m_stats.pieces += 1;
    m_stats.lines += ev.linesCleared;
    m_stats.score += ev.scoreDelta;
    m_stats.attackSent += ev.attack;
    if (spin == SpinKind::TSpin || spin == SpinKind::TSpinMini) m_stats.tspins += 1;
    if (spin == SpinKind::AllSpin || spin == SpinKind::Spin180) m_stats.allSpins += 1;
    if (ev.used180) m_stats.spins180 += 1;
    if (ev.isAllClear) m_stats.allClears += 1;

    // 2-step Finesse optimal key calculation (horizontal + rotation)
    int dxFromSpawn = std::abs(placed.x - 3);
    int optHorizontal = (dxFromSpawn == 0) ? 0 : ((dxFromSpawn == 1 || placed.x <= 0 || placed.x >= 7) ? 1 : 2);
    int optRotation = (placed.type == PieceType::O || placed.rotation == 0) ? 0 : 1;
    int optimalMoves = optHorizontal + optRotation;
    if (spin == SpinKind::None && m_pieceKeysThisTurn > optimalMoves) {
        ev.finesseFault = true;
        m_stats.finesseFaults += (m_pieceKeysThisTurn - optimalMoves);
    } else {
        m_stats.perfectPieces += 1;
    }
    m_stats.finessePercent = (m_stats.pieces > 0)
        ? (100.0 * static_cast<double>(m_stats.perfectPieces) / static_cast<double>(m_stats.pieces))
        : 100.0;

    if (m_mode == GameMode::Blitz) {
        int prevLevel = m_stats.level;
        m_stats.level = std::min(16, 1 + (m_stats.lines / 5));
        if (m_stats.level > prevLevel) {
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

    // Mode-specific win / top-out / Dojo checks
    if (m_mode == GameMode::Sprint40 && m_stats.lines >= m_stats.targetLines) {
        m_finished = true;
        return ev;
    }

    if (lockedEntirelyAboveVisible) {
        if (m_mode == GameMode::Zen) {
            for (auto& row : m_board) row.fill(PieceType::None);
            ev.zenAutoCleared = true;
        } else {
            m_topOut = true;
            m_finished = true;
            return ev;
        }
    }

    if (m_mode == GameMode::Dojo) {
        evaluateDojoPlacement(placed, ev);
        return ev;
    }

    spawnPiece();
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
            m_dojoFeedback = "DRILL MASTERED! PRESS [-] TO REPEAT OR [L/R] NEXT DRILL";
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
    return configuredGravityG;
}

void TetrisEngine::advanceTime(double dtMs, float configuredGravityG, bool& outAutoLocked, ClearEvent& outAutoClear) {
    outAutoLocked = false;
    if (m_finished) return;

    m_stats.elapsedMs += dtMs;
    if (m_mode == GameMode::Blitz) {
        m_stats.timeRemainingMs = std::max(0.0, BLITZ_DURATION_MS - m_stats.elapsedMs);
        if (m_stats.timeRemainingMs <= 0.0) {
            m_finished = true;
            return;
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

    // Lock Delay (0.5s with 15 move/rotate resets)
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
// Visual FX, Board Bounce Spring Physics & TETR.IO Top-Out Shatter Explosion
// (Matched 1-to-1 with src/App.tsx & src/components/TetrisBoardCanvas.tsx)
// ============================================================================
static void spawnRisingDropParticles(BoardVisualFx& fx,
                                     const std::array<CellCoord, 4>& cells,
                                     int startY,
                                     ColorRGB color,
                                     float cellSize) {
    // Spawn 14 to 20 bright rising micro-particles along the Hard Drop column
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
        p.vy = -(68.0f + fxRand01() * 115.0f); // Energetic rising sparks!
        p.gravity = 48.0f;                    // Ultra-light drag so sparks float upward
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

    // Cumulative Spike Counter (< 1.5s window accumulates into the SAME number!)
    if (fx.activeSpikeIdx >= 0 && fx.activeSpikeIdx < static_cast<int>(fx.damageNumbers.size())) {
        auto& existing = fx.damageNumbers[fx.activeSpikeIdx];
        if (existing.active && existing.elapsedSinceHit < 1.5f) {
            existing.value += ev.attack;
            existing.elapsedSinceHit = 0.0f;
            existing.popElapsed = 0.0f; // Re-trigger 1.6 -> 1.0 pop!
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
    // Crisp TETR.IO Hard Drop thump (+12px..+18px downward push settling smoothly in ~200ms with 4-substep spring)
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
    // Crisp ±6px horizontal wall push on Switch (4-substep spring)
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
    fx.callout.subtext = "DANGER CLEARED";
    fx.callout.accent = {82, 232, 168};
    fx.callout.duration = 1.35f;
    fx.callout.timer = fx.callout.duration;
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
        if (ev.isAllClear) {
            fx.shakeTrauma = 0.98f; // ~8px impact shake
            fx.velY += 240.0f;
        } else if (ev.linesCleared >= 4 || ev.spin != SpinKind::None) {
            fx.shakeTrauma = std::min(1.0f, std::max(fx.shakeTrauma, ev.linesCleared >= 3 ? 0.88f : 0.74f));
            fx.velY += 165.0f;
        } else if (ev.linesCleared >= 2) {
            fx.shakeTrauma = std::min(1.0f, fx.shakeTrauma + 0.35f);
        }

        // Trigger/accumulate TETR.IO Damage Number / Spike Counter over cleared area
        if (ev.attack > 0) {
            triggerDamageNumberFx(fx, ev, cellSize);
        }

        ColorRGB fallbackColor = getPaletteColor(pal, ev.spinPiece);
        int totalParticles = std::clamp(28 + ev.linesCleared * 10, 36, 68); // 36..68 vivid mino-colored square particles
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
                    p.maxLife = 0.48f + fxRand01() * 0.28f; // 480ms..760ms crisp flying embers
                    p.life = p.maxLife;
                    ++pSlot;
                }
            }
        }
    }

    if (!ev.label.empty() || ev.combo >= 1 || ev.b2bCount >= 1 || ev.b2bBroken) {
        fx.callout.active = true;
        fx.callout.age = 0.0f;
        fx.callout.title = ev.label.empty() ? (ev.b2bBroken ? "B2B BROKEN" : "") : ev.label;
        if (ev.b2bBroken) {
            fx.callout.b2bText = "B2B BROKEN";
        } else if (ev.b2bCount >= 1) {
            fx.callout.b2bText = "BACK-TO-BACK x" + std::to_string(ev.b2bCount);
        } else {
            fx.callout.b2bText.clear();
        }
        fx.callout.comboText = (ev.combo >= 1) ? ("COMBO " + std::to_string(ev.combo)) : "";
        fx.callout.subtext = (ev.attack > 0) ? ("+" + std::to_string(ev.attack) + " ATK") : "";
        if (ev.isAllClear) fx.callout.accent = {234, 212, 119};      // #EAD477 gold
        else if (ev.b2bBroken) fx.callout.accent = {230, 122, 124};  // #E67A7C rose
        else if (ev.spin != SpinKind::None) fx.callout.accent = {213, 129, 211}; // #D581D3 violet
        else if (ev.linesCleared >= 4) fx.callout.accent = {140, 229, 194};      // #8CE5C2 emerald
        else fx.callout.accent = {255, 255, 255};
        fx.callout.duration = ev.isAllClear ? 2.0f : 1.35f;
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
    // 4-substep spring-damper physics (prevents 60Hz Euler over-damping so Hard Drop +12..18px & Wall Bump ±6px feel punchy!)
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
    fx.lockProgress = std::clamp(static_cast<float>(engine.lockTimerMs() / DEFAULT_LOCK_DELAY_MS), 0.0f, 1.0f);
    fx.b2bLevel = engine.stats().b2b;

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

    // Compute live stack height for Danger Zone & Top-Out Red X Indicators
    fx.maxStackHeight = engine.getMaxStackHeight();

    // Hard Drop Trail: 280ms bold fade-out
    if (fx.trail.active) {
        fx.trail.elapsed += dtSec;
        if (fx.trail.elapsed >= 0.28f) {
            fx.trail.active = false;
            fx.trail.elapsed = 0.28f;
        }
    }

    // Lock Flash: 180ms bright white additive decay
    for (auto& lf : fx.lockFlashes) {
        if (lf.active) {
            lf.elapsed += dtSec;
            if (lf.elapsed >= 0.18f) lf.active = false;
        }
    }

    // Line Clear white flash: 260ms vertical shrink to zero height
    for (auto& lf : fx.lineFlashes) {
        if (lf.active) {
            lf.elapsed += dtSec;
            if (lf.elapsed >= 0.26f) lf.active = false;
        }
    }

    // Damage Numbers / Spike Counter (120ms pop, 850ms hold, 350ms fade, 1.5s spike window)
    for (auto& d : fx.damageNumbers) {
        if (!d.active) continue;
        d.elapsedSinceHit += dtSec;
        d.popElapsed = std::min(0.12f, d.popElapsed + dtSec);
        d.riseOffset -= dtSec * 24.0f;
        if (d.elapsedSinceHit >= 1.5f) {
            d.active = false;
        }
    }

    // Zero-allocation pooled particles (rising Hard Drop sparks + mino-colored clear particles)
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
