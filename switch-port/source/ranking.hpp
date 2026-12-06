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

inline constexpr RankMeta RANK_TABLE[13] = {
    {"C-", 5000,  {147, 98,  198}, "Challenger I"},
    {"C",  6800,  {167, 116, 218}, "Challenger II"},
    {"C+", 8400,  {188, 138, 237}, "Challenger III"},
    {"B-", 10000, {91,  136, 230}, "Bronze Tactician"},
    {"B",  11500, {108, 162, 248}, "Blue Striker"},
    {"B+", 13000, {77,  196, 240}, "Rising Ace"},
    {"A-", 14500, {70,  201, 148}, "Apex I"},
    {"A",  16000, {88,  218, 136}, "Apex II"},
    {"A+", 17500, {124, 232, 106}, "Apex III"},
    {"S-", 19000, {229, 202, 78},  "Master I"},
    {"S",  20500, {245, 196, 56},  "Master II"},
    {"S+", 22000, {255, 158, 44},  "Grandmaster"},
    {"SS", 23500, {255, 93,  126}, "TETR.IO Legend"},
};

inline const RankMeta& trToRankMeta(int tr) {
    int chosen = 0;
    for (int i = 0; i < 13; ++i) {
        if (tr >= RANK_TABLE[i].minTr) {
            chosen = i;
        }
    }
    return RANK_TABLE[chosen];
}

struct RunRankResult {
    int tr = 10000;
    const char* tier = "B-";
    ColorRGB color{91, 136, 230};
};

inline RunRankResult evaluateRunRank(GameMode mode,
                                     bool completed,
                                     const LiveStats& st,
                                     bool wonVsBot = false,
                                     int royalePlacement = 50,
                                     int royaleKos = 0,
                                     RoyaleDifficulty royaleDiff = RoyaleDifficulty::Normal) {
    double tr = 7500.0;

    if (mode == GameMode::Sprint40) {
        double secs = std::max(12.0, st.elapsedMs / 1000.0);
        if (completed) {
            tr = std::max(5000.0, 24800.0 - std::max(0.0, secs - 24.0) * 285.0);
        } else {
            tr = std::min(10800.0, 5400.0 + st.lines * 115.0 + st.pps * 900.0);
        }
    } else if (mode == GameMode::Blitz) {
        double scoreTr = 5200.0 + std::min(19800.0, (static_cast<double>(st.score) / 370000.0) * 19500.0);
        double ppsBonus = std::min(1200.0, st.pps * 380.0);
        tr = scoreTr + ppsBonus;
    } else if (mode == GameMode::VsBot) {
        double base = wonVsBot ? 16800.0 : 9400.0;
        double apmBonus = std::min(6800.0, st.apm * 52.0);
        double ppsBonus = std::min(2200.0, st.pps * 650.0);
        tr = base + apmBonus + ppsBonus;
    } else if (mode == GameMode::Royale99) {
        int place = std::clamp(royalePlacement, 1, 99);
        double diffMult = 0.96;
        switch (royaleDiff) {
            case RoyaleDifficulty::Easy:    diffMult = 0.88; break;
            case RoyaleDifficulty::Normal:  diffMult = 0.96; break;
            case RoyaleDifficulty::Hard:    diffMult = 1.03; break;
            case RoyaleDifficulty::Pro:     diffMult = 1.10; break;
            case RoyaleDifficulty::Extreme: diffMult = 1.18; break;
        }
        double curve = std::pow(static_cast<double>(99 - place) / 98.0, 0.78);
        double base = 5400.0 + curve * 17400.0;
        double koBonus = std::min(2400.0, royaleKos * 260.0);
        double apmBonus = std::min(1400.0, st.apm * 18.0);
        tr = (base + koBonus + apmBonus) * diffMult;
    } else {
        tr = 8800.0 + std::min(12000.0, st.pps * 3200.0 + st.allClears * 1800.0 + st.tspins * 450.0);
    }

    int finalTr = std::clamp(static_cast<int>(std::round(tr)), 5000, 25000);
    const RankMeta& meta = trToRankMeta(finalTr);
    return {finalTr, meta.tier, meta.color};
}

} // namespace tetrio
