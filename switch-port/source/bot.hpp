#pragma once

#include "types.hpp"
#include "engine.hpp"
#include <array>
#include <cstdint>
#include <string>

namespace tetrio {

enum class BotInput : uint8_t {
    None     = 0,
    Left     = 1,
    Right    = 2,
    SoftDrop = 3,
    CW       = 4,
    CCW      = 5,
    Rot180   = 6,
    HardDrop = 7
};

struct BotDecision {
    bool valid = false;
    ActivePiece piece{};
    bool useHold = false;
    SpinKind spin = SpinKind::None;
    RotationDir lastRotateDir = RotationDir::CW;
    int kickIndex = 0;
    int linesCleared = 0;
    int attack = 0;
    bool isAllClear = false;
    bool downstackMode = false;
    float score = -1e9f;
    std::array<BotInput, 64> movePath{};
    int movePathLen = 0;
    std::string reason;
};

class AggressiveBotAI {
public:
    // Full competitive Beam Search (Depth 1..3 + Hold + Reachability BFS + Incoming Garbage awareness)
    static BotDecision findBestMove(const BoardGrid& board,
                                    PieceType currentPiece,
                                    PieceType holdPiece,
                                    const std::array<PieceType, 5>& nextQueue,
                                    int currentB2B,
                                    int currentCombo,
                                    BotDifficulty difficulty,
                                    int incomingGarbage = 0);

    // Convenience overload for single-next callers
    static BotDecision findBestMove(const BoardGrid& board,
                                    PieceType currentPiece,
                                    PieceType holdPiece,
                                    PieceType nextPiece,
                                    int currentB2B,
                                    int currentCombo,
                                    BotDifficulty difficulty,
                                    int incomingGarbage = 0) {
        std::array<PieceType, 5> q = {
            nextPiece, PieceType::None, PieceType::None, PieceType::None, PieceType::None
        };
        return findBestMove(board, currentPiece, holdPiece, q,
                            currentB2B, currentCombo, difficulty, incomingGarbage);
    }

    static double getMoveIntervalMs(BotDifficulty difficulty);
};

} // namespace tetrio
