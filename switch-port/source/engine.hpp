#pragma once

#include "types.hpp"
#include "srs.hpp"
#include <array>
#include <vector>

namespace tetrio {

using BoardGrid = std::array<std::array<PieceType, BOARD_COLS>, TOTAL_ROWS>;

// Pure board utilities shared between TetrisEngine and AggressiveBotAI
bool isValidOnBoard(const BoardGrid& board, PieceType type, int x, int y, int rotation);
int getGhostYOnBoard(const BoardGrid& board, PieceType type, int x, int y, int rotation);
SpinKind detectSpinOnBoard(const BoardGrid& board, const ActivePiece& piece,
                           bool lastMoveWasRotate, RotationDir lastRotateDir, int lastKickIndex,
                           SpinRule rule = SpinRule::AllMiniPlus);
int lockAndClearOnBoard(const BoardGrid& board, const ActivePiece& piece, BoardGrid& outBoard);
bool isAllClearOnBoard(const BoardGrid& board, int solidRows = 0);
int calculateAttackValue(int lines,
                         SpinKind spin,
                         bool isB2B,
                         int combo,
                         bool isAllClear,
                         bool b2bCharging = true,
                         int b2bStreak = 1,
                         bool clearedGarbage = false);
int computeOptimalFinesseKeys(PieceType type, int targetX, int targetRot);

struct RotateResult {
    bool rotated = false;
    bool isSpinSlot = false;
    bool used180 = false;
};

struct HardDropResult {
    int droppedRows = 0;
    int startY = 0;
    std::array<CellCoord, 4> landedCells{};
    PieceType lockedPiece = PieceType::None;
    ClearEvent clearEvent{};
};

class TetrisEngine {
public:
    TetrisEngine();

    void setMechanicsConfig(SpinRule spinRule, bool b2bCharging, bool stride7Bag, uint16_t zenithMods = 0);
    void setZenConfig(const ZenConfig& zcfg);
    void reset(GameMode mode, uint32_t seed = 0, int dojoDrillIndex = 0);
    void loadDojoDrill(int drillIndex);
    void reloadCurrentDojoDrill();

    // Board queries
    bool isValidPosition(PieceType type, int x, int y, int rotation) const;
    int getGhostY() const;
    bool isOnGround() const;
    int getMaxStackHeight() const;
    SpinRule effectiveSpinRule() const;
    bool isHoldAllowed() const;
    bool isInvisibleModActive() const;

    // Movement & actions
    bool moveHorizontal(int dx);
    int moveToWall(int dx);
    bool softDropStep();
    int softDropInstant();
    RotateResult rotate(RotationDir dir);
    bool holdPiece();
    void applyIrsIhs(bool holdHeld, bool cwHeld, bool ccwHeld, bool rot180Held,
                     bool& outIhsTriggered, bool& outIrsTriggered);
    HardDropResult hardDrop();
    ClearEvent lockActivePiece(int dropBonusPoints = 0);

    // Direct bot execution (uses exact SRS+ spin metadata, Hold, B2B, Combo, All Clear & Garbage!)
    ClearEvent applyBotMove(const ActivePiece& target, bool useHold,
                            SpinKind spin, RotationDir lastRotDir, int kickIndex);

    // Versus / Mode 99 / Zenith Tower Garbage Queue (with 20F / 333ms Travel Delay & Change-on-Attack!)
    void addIncomingGarbage(int lines, double travelDelayMs = 0.0);
    void addIncomingSurge(int totalSurgeLines, double baseTravelMs = GARBAGE_TRAVEL_DELAY_MS);
    int pendingGarbage() const;
    int activeGarbage() const;
    int travelingGarbage() const;
    const std::vector<GarbagePacket>& garbageQueue() const { return m_garbageQueue; }
    int solidFloorRows() const { return m_solidRows; }

    // Timing & simulation
    void advanceTime(double dtMs, float configuredGravityG, bool& outAutoLocked, ClearEvent& outAutoClear);
    void registerInputKey();
    float getEffectiveGravity(float configuredGravityG) const;

    // Accessors
    const BoardGrid& board() const { return m_board; }
    const ActivePiece& active() const { return m_active; }
    PieceType hold() const { return m_hold; }
    bool holdUsed() const { return m_holdUsed; }
    std::array<PieceType, 5> nextQueue() const;
    const LiveStats& stats() const { return m_stats; }
    GameMode mode() const { return m_mode; }
    uint16_t zenithMods() const { return m_zenithMods; }
    bool isFinished() const { return m_finished; }
    bool isTopOut() const { return m_topOut; }
    double lockTimerMs() const { return m_lockTimerMs; }
    int lockResets() const { return m_lockResets; }

    // Dojo drill state
    int dojoIndex() const { return m_dojoIndex; }
    int dojoStageIndex() const { return m_dojoStageIndex; }
    const DojoDrill& currentDojoDrill() const;
    const DrillStage* currentDojoStage() const;
    const std::string& dojoFeedback() const { return m_dojoFeedback; }
    bool dojoDrillCompleted() const { return m_dojoCompleted; }

private:
    void refillBag(bool isOpeningBag = false);
    PieceType popNextPiece();
    void spawnPiece(PieceType forcedType = PieceType::None, bool afterLineClear = false, bool* outClutchSpawn = nullptr);
    void resetLockDelayIfAllowed();
    SpinKind detectSpin() const;
    bool isAllClearBoard() const;
    bool pushGarbageRows(int count, int holeCol, int holeCol2 = -1, bool messierPerRow = false);
    bool pushSolidFatigueRows(int count);
    int pickNextGarbageHole(int avoidCol = -1);
    void evaluateDojoPlacement(const ActivePiece& placed, const ClearEvent& ev);
    uint32_t nextRand();

    BoardGrid m_board{};
    ActivePiece m_active{};
    PieceType m_hold = PieceType::None;
    bool m_holdUsed = false;
    std::vector<PieceType> m_queue;
    uint32_t m_rngState = 0x5EED1234u;

    GameMode m_mode = GameMode::Sprint40;
    SpinRule m_spinRule = SpinRule::AllMiniPlus;
    bool m_b2bCharging = true;
    bool m_stride7Bag = false;
    uint16_t m_zenithMods = 0;

    LiveStats m_stats{};
    bool m_finished = false;
    bool m_topOut = false;

    double m_gravityAcc = 0.0;
    double m_lockTimerMs = 0.0;
    int m_lockResets = 0;
    int m_lowestYReached = 0;

    bool m_lastMoveWasRotate = false;
    int m_lastKickIndex = 0;
    RotationDir m_lastRotateDir = RotationDir::CW;
    int m_pieceKeysThisTurn = 0;
    bool m_usedSoftDropThisTurn = false;

    std::vector<GarbagePacket> m_garbageQueue;
    int m_lastGarbageHole = 4;
    int m_solidRows = 0;              // Indestructible Zenith Fatigue floor rows
    double m_zenithAttackTimerMs = 4500.0;
    ZenConfig m_zenCfg{};
    double m_zenCheeseTimerMs = 5000.0;

    // Dojo state
    int m_dojoIndex = 0;
    int m_dojoStageIndex = 0;
    bool m_dojoCompleted = false;
    std::string m_dojoFeedback;
};

// Offline curated four.lol & Spin Dojo library
const std::vector<DojoDrill>& getDojoDrills();

// Visual FX, Attack Beams & TETR.IO Top-Out Shatter Explosion physics
void triggerLockFlashFx(BoardVisualFx& fx, const std::array<CellCoord, 4>& cells);
void triggerHardDropFx(BoardVisualFx& fx, const HardDropResult& drop, ColorPaletteId pal, float cellSize = 28.0f);
void triggerBotDropFx(BoardVisualFx& fx, const ActivePiece& target, ColorPaletteId pal, float cellSize = 24.0f);
void triggerLineClearFx(BoardVisualFx& fx, const ClearEvent& ev, ColorPaletteId pal, float cellSize);
void triggerAttackBeamFx(BoardVisualFx& fx, float startX, float startY, float endX, float endY, int strength, bool isSurge);
void triggerWallBumpFx(BoardVisualFx& fx, int dir);
void triggerSoftDropBumpFx(BoardVisualFx& fx, float impulse = 130.0f);
void triggerSpinSlotFx(BoardVisualFx& fx);
void triggerGarbageImpactFx(BoardVisualFx& fx);
void triggerClutchCalloutFx(BoardVisualFx& fx);
void triggerBannerFx(BoardVisualFx& fx, const std::string& title, const std::string& sub, float duration = 1.55f);
void triggerTopOutExplosion(BoardVisualFx& fx, const TetrisEngine& engine, float cellSize);
void stepVisualFx(BoardVisualFx& fx, float dtSec, const TetrisEngine& engine);

} // namespace tetrio
