#pragma once

#include "types.hpp"
#include <array>
#include <utility>

namespace tetrio {

// SRS+ local cell offsets [x, y] (y increases downward) for I, O, T, S, Z, J, L across 4 rotations
inline constexpr int PIECE_SHAPES[7][4][4][2] = {
    // I (0)
    {
        {{0,1}, {1,1}, {2,1}, {3,1}},
        {{2,0}, {2,1}, {2,2}, {2,3}},
        {{0,2}, {1,2}, {2,2}, {3,2}},
        {{1,0}, {1,1}, {1,2}, {1,3}},
    },
    // O (1)
    {
        {{1,0}, {2,0}, {1,1}, {2,1}},
        {{1,0}, {2,0}, {1,1}, {2,1}},
        {{1,0}, {2,0}, {1,1}, {2,1}},
        {{1,0}, {2,0}, {1,1}, {2,1}},
    },
    // T (2)
    {
        {{1,0}, {0,1}, {1,1}, {2,1}},
        {{1,0}, {1,1}, {2,1}, {1,2}},
        {{0,1}, {1,1}, {2,1}, {1,2}},
        {{1,0}, {0,1}, {1,1}, {1,2}},
    },
    // S (3)
    {
        {{1,0}, {2,0}, {0,1}, {1,1}},
        {{1,0}, {1,1}, {2,1}, {2,2}},
        {{1,1}, {2,1}, {0,2}, {1,2}},
        {{0,0}, {0,1}, {1,1}, {1,2}},
    },
    // Z (4)
    {
        {{0,0}, {1,0}, {1,1}, {2,1}},
        {{2,0}, {1,1}, {2,1}, {1,2}},
        {{0,1}, {1,1}, {1,2}, {2,2}},
        {{1,0}, {0,1}, {1,1}, {0,2}},
    },
    // J (5)
    {
        {{0,0}, {0,1}, {1,1}, {2,1}},
        {{1,0}, {2,0}, {1,1}, {1,2}},
        {{0,1}, {1,1}, {2,1}, {2,2}},
        {{1,0}, {1,1}, {0,2}, {1,2}},
    },
    // L (6)
    {
        {{2,0}, {0,1}, {1,1}, {2,1}},
        {{1,0}, {1,1}, {1,2}, {2,2}},
        {{0,1}, {1,1}, {2,1}, {0,2}},
        {{0,0}, {1,0}, {1,1}, {1,2}},
    },
};

inline std::array<CellCoord, 4> getPieceCells(PieceType type, int x, int y, int rotation) {
    std::array<CellCoord, 4> out{};
    int p = static_cast<int>(type);
    if (p < 0 || p > 6) return out;
    int r = ((rotation % 4) + 4) % 4;
    for (int i = 0; i < 4; ++i) {
        out[i] = {x + PIECE_SHAPES[p][r][i][0], y + PIECE_SHAPES[p][r][i][1]};
    }
    return out;
}

inline int getNextRotation(int current, RotationDir dir) {
    if (dir == RotationDir::CW) return (current + 1) % 4;
    if (dir == RotationDir::CCW) return (current + 3) % 4;
    return (current + 2) % 4;
}

struct KickList {
    std::array<std::pair<int, int>, 6> offsets{};
    int count = 1;
};

// TETR.IO SRS+ Wallkick tables (screen coordinates: +dx right, +dy down)
inline KickList getWallKicks(PieceType type, int from, int to, RotationDir dir) {
    KickList kl{};
    kl.offsets[0] = {0, 0};
    kl.count = 1;
    if (type == PieceType::O) return kl;

    if (dir == RotationDir::Rot180) {
        if (type == PieceType::I) {
            // Official TETR.IO SRS+ I-piece 180° kicks (screen coords: +dx right, +dy down)
            if (from == 0 && to == 2)      { kl.offsets = {{{0,0},{0,-1},{0,0},{0,0},{0,0},{0,0}}}; kl.count = 2; }
            else if (from == 2 && to == 0) { kl.offsets = {{{0,0},{0, 1},{0,0},{0,0},{0,0},{0,0}}}; kl.count = 2; }
            else if (from == 1 && to == 3) { kl.offsets = {{{0,0},{1, 0},{0,0},{0,0},{0,0},{0,0}}}; kl.count = 2; }
            else                           { kl.offsets = {{{0,0},{-1,0},{0,0},{0,0},{0,0},{0,0}}}; kl.count = 2; }
            return kl;
        }
        // SRS+ 180° kicks for J, L, S, T, Z
        if (from == 0 && to == 2)      { kl.offsets = {{{0,0},{0,-1},{1,-1},{-1,-1},{1,0},{-1,0}}}; kl.count = 6; }
        else if (from == 2 && to == 0) { kl.offsets = {{{0,0},{0,1},{-1,1},{1,1},{-1,0},{1,0}}}; kl.count = 6; }
        else if (from == 1 && to == 3) { kl.offsets = {{{0,0},{1,0},{1,-2},{1,-1},{0,-2},{0,-1}}}; kl.count = 6; }
        else                           { kl.offsets = {{{0,0},{-1,0},{-1,-2},{-1,-1},{0,-2},{0,-1}}}; kl.count = 6; }
        return kl;
    }

    if (type == PieceType::I) {
        // TETR.IO SRS+ symmetrical I-piece kicks
        if (from == 0 && to == 1)      { kl.offsets = {{{0,0},{1,0},{-2,0},{-2,1},{1,-2},{0,0}}}; kl.count = 5; }
        else if (from == 1 && to == 0) { kl.offsets = {{{0,0},{-1,0},{2,0},{-1,2},{2,-1},{0,0}}}; kl.count = 5; }
        else if (from == 1 && to == 2) { kl.offsets = {{{0,0},{-1,0},{2,0},{-1,-2},{2,1},{0,0}}}; kl.count = 5; }
        else if (from == 2 && to == 1) { kl.offsets = {{{0,0},{-2,0},{1,0},{-2,-1},{1,2},{0,0}}}; kl.count = 5; }
        else if (from == 2 && to == 3) { kl.offsets = {{{0,0},{2,0},{-1,0},{2,-1},{-1,2},{0,0}}}; kl.count = 5; }
        else if (from == 3 && to == 2) { kl.offsets = {{{0,0},{1,0},{-2,0},{1,-2},{-2,1},{0,0}}}; kl.count = 5; }
        else if (from == 3 && to == 0) { kl.offsets = {{{0,0},{1,0},{-2,0},{1,2},{-2,-1},{0,0}}}; kl.count = 5; }
        else                           { kl.offsets = {{{0,0},{-1,0},{2,0},{2,1},{-1,-2},{0,0}}}; kl.count = 5; }
        return kl;
    }

    // Standard SRS JLSTZ kicks (y-down)
    if (from == 0 && to == 1)      { kl.offsets = {{{0,0},{-1,0},{-1,-1},{0,2},{-1,2},{0,0}}}; kl.count = 5; }
    else if (from == 1 && to == 0) { kl.offsets = {{{0,0},{1,0},{1,1},{0,-2},{1,-2},{0,0}}}; kl.count = 5; }
    else if (from == 1 && to == 2) { kl.offsets = {{{0,0},{1,0},{1,1},{0,-2},{1,-2},{0,0}}}; kl.count = 5; }
    else if (from == 2 && to == 1) { kl.offsets = {{{0,0},{-1,0},{-1,-1},{0,2},{-1,2},{0,0}}}; kl.count = 5; }
    else if (from == 2 && to == 3) { kl.offsets = {{{0,0},{1,0},{1,-1},{0,2},{1,2},{0,0}}}; kl.count = 5; }
    else if (from == 3 && to == 2) { kl.offsets = {{{0,0},{-1,0},{-1,1},{0,-2},{-1,-2},{0,0}}}; kl.count = 5; }
    else if (from == 3 && to == 0) { kl.offsets = {{{0,0},{-1,0},{-1,1},{0,-2},{-1,-2},{0,0}}}; kl.count = 5; }
    else                           { kl.offsets = {{{0,0},{1,0},{1,-1},{0,2},{1,2},{0,0}}}; kl.count = 5; }
    return kl;
}

} // namespace tetrio
