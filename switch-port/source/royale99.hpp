#pragma once

#include "types.hpp"
#include <array>
#include <string>
#include <vector>

namespace tetrio {

struct RoyaleBot {
    int id = 0;
    std::string name;
    bool alive = true;
    float height = 2.0f; // 0..20
    std::array<int, 10> cols{};
    int badges = 0;
    int kos = 0;
    float skill = 1.0f;
    bool targetingPlayer = false;
    double nextActionMs = 1500.0;
    float flashTimer = 0.0f;
    int flashKind = 0; // 0=none, 1=hit, 2=attack, 3=ko
};

struct RoyaleStepResult {
    int incomingGarbage = 0;
    bool stageChanged = false;
    bool playerWon = false;
    int newKos = 0;
};

class Royale99Sim {
public:
    void reset(RoyaleDifficulty difficulty, uint32_t seed = 0x9999ABCDu);
    void cycleTargetMode(int delta = 1);
    void setTargetMode(RoyaleTargetMode mode);

    RoyaleStepResult step(double dtMs);
    int applyPlayerAttack(int rawAttack);
    void markPlayerEliminated();

    RoyaleDifficulty difficulty() const { return m_difficulty; }
    RoyaleTargetMode targetMode() const { return m_targetMode; }
    const std::array<RoyaleBot, 98>& bots() const { return m_bots; }
    int aliveCount() const { return m_aliveCount; }
    int playerKos() const { return m_playerKos; }
    int playerBadges() const { return m_playerBadges; }
    int playerPlacement() const { return m_playerPlacement; }
    int stage() const { return m_stage; } // 0=TOP99, 1=TOP50, 2=TOP10
    int attackersCount() const { return m_attackersCount; }
    const std::string& lastFeedText() const { return m_lastFeedText; }
    bool isFinished() const { return m_finished; }

    static float getBadgeMultiplier(int badgeTier);
    static int getAttackerBonus(int attackers);

private:
    uint32_t nextRand();
    float rand01();
    void selectTargets(std::vector<int>& outIds) const;
    void updateStageAndCounts();

    RoyaleDifficulty m_difficulty = RoyaleDifficulty::Normal;
    RoyaleTargetMode m_targetMode = RoyaleTargetMode::Random;
    std::array<RoyaleBot, 98> m_bots{};
    int m_aliveCount = 99;
    int m_playerKos = 0;
    int m_playerBadgePoints = 0;
    int m_playerBadges = 0;
    int m_playerPlacement = 99;
    int m_stage = 0; // 0=top99, 1=top50, 2=top10
    int m_attackersCount = 2;
    bool m_finished = false;
    std::string m_lastFeedText;
    uint32_t m_rng = 0x9999ABCDu;
};

} // namespace tetrio
