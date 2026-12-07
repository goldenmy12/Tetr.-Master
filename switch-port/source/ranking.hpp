#pragma once

#include "types.hpp"
#include <algorithm>
#include <cmath>

namespace tetrio {

struct RankMeta {
    const char* tier;
    int minTr;
    ColorRGB color;
    const char* title;
};

// Complete 18-Rank Official TETR.IO Season 2 Tetra League Ladder (D to X+)
inline constexpr int RANK_COUNT = 18;
inline constexpr RankMeta RANK_TABLE[RANK_COUNT] = {
    {"D",  0,     {128, 124, 140}, "Iron Initiate"},
    {"D+", 2200,  {144, 136, 164}, "Iron Vanguard"},
    {"C-", 4000,  {147, 98,  198}, "Challenger I"},
    {"C",  5600,  {167, 116, 218}, "Challenger II"},
    {"C+", 7200,  {188, 138, 237}, "Challenger III"},
    {"B-", 8800,  {91,  136, 230}, "Bronze Tactician"},
    {"B",  10400, {108, 162, 248}, "Blue Striker"},
    {"B+", 12000, {77,  196, 240}, "Rising Ace"},
    {"A-", 13600, {70,  201, 148}, "Apex I"},
    {"A",  15200, {88,  218, 136}, "Apex II"},
    {"A+", 16800, {124, 232, 106}, "Apex III"},
    {"S-", 18200, {229, 202, 78},  "Master I"},
    {"S",  19600, {245, 196, 56},  "Master II"},
    {"S+", 21000, {255, 158, 44},  "Grandmaster"},
    {"SS", 22400, {255, 192, 62},  "Starlight Sovereign"},
    {"U",  23400, {255, 88,  74},  "Ultra Titan"},
    {"X",  24200, {230, 104, 255}, "Overlord X"},
    {"X+", 24750, {255, 150, 255}, "Celestial X+"}
};

inline int trToRankIndex(int tr) {
    int chosen = 0;
    for (int i = 0; i < RANK_COUNT; ++i) {
        if (tr >= RANK_TABLE[i].minTr) {
            chosen = i;
        }
    }
    return chosen;
}

inline const RankMeta& trToRankMeta(int tr) {
    return RANK_TABLE[trToRankIndex(tr)];
}

struct RunRankResult {
    int tr = 10000;
    const char* tier = "B";
    ColorRGB color{108, 162, 248};
};

inline RunRankResult evaluateRunRank(GameMode mode,
                                     bool completed,
                                     const LiveStats& st,
                                     bool wonVsMatch = false,
                                     int royalePlacement = 50,
                                     int royaleKos = 0,
                                     RoyaleDifficulty royaleDiff = RoyaleDifficulty::Normal) {
    double tr = 6500.0;

    if (mode == GameMode::Sprint40) {
        double secs = std::max(10.0, st.elapsedMs / 1000.0);
        if (completed) {
            // <17s -> X+, ~20s -> X, ~23s -> U, ~26s -> SS, ~45s -> S-, ~60s -> A, ~90s -> B
            if (secs <= 26.0) {
                tr = 25000.0 - std::max(0.0, secs - 15.5) * 245.0;
            } else {
                tr = std::max(1200.0, 22400.0 - (secs - 26.0) * 195.0);
            }
        } else {
            tr = std::min(10800.0, 2200.0 + st.lines * 190.0 + st.pps * 950.0);
        }
    } else if (mode == GameMode::Blitz) {
        double scoreTr = 1800.0 + std::min(22400.0, std::pow(std::min(1.0, static_cast<double>(st.score) / 650000.0), 0.72) * 22400.0);
        double ppsBonus = std::min(1200.0, st.pps * 340.0);
        tr = scoreTr + ppsBonus;
    } else if (mode == GameMode::VsBot || mode == GameMode::LocalVs2P) {
        double base = wonVsMatch ? 15800.0 : 8200.0;
        double apmBonus = std::min(7400.0, st.apm * 56.0);
        double ppsBonus = std::min(2200.0, st.pps * 620.0);
        tr = base + apmBonus + ppsBonus;
    } else if (mode == GameMode::Royale99) {
        int place = std::clamp(royalePlacement, 1, 99);
        double diffMult = 0.96;
        switch (royaleDiff) {
            case RoyaleDifficulty::Easy:    diffMult = 0.86; break;
            case RoyaleDifficulty::Normal:  diffMult = 0.95; break;
            case RoyaleDifficulty::Hard:    diffMult = 1.03; break;
            case RoyaleDifficulty::Pro:     diffMult = 1.10; break;
            case RoyaleDifficulty::Extreme: diffMult = 1.18; break;
        }
        double curve = std::pow(static_cast<double>(99 - place) / 98.0, 0.76);
        double base = 2400.0 + curve * 19400.0;
        double koBonus = std::min(2600.0, royaleKos * 260.0);
        double apmBonus = std::min(1400.0, st.apm * 18.0);
        tr = (base + koBonus + apmBonus) * diffMult;
    } else if (mode == GameMode::ZenithTower) {
        // 1650m+ (Floor 10) -> U / X / X+, 850m (Floor 7) -> S, 300m (Floor 4) -> A-
        double altRatio = std::min(1.15, st.altitudeM / 1650.0);
        tr = 2500.0 + std::pow(altRatio, 0.78) * 20800.0 + std::min(1800.0, st.apm * 20.0);
    } else {
        tr = 7200.0 + std::min(14500.0, st.pps * 3200.0 + st.allClears * 1800.0 + st.tspins * 450.0);
    }

    int finalTr = std::clamp(static_cast<int>(std::round(tr)), 0, 25000);
    const RankMeta& meta = trToRankMeta(finalTr);
    return {finalTr, meta.tier, meta.color};
}

} // namespace tetrio
