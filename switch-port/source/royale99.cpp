#include "royale99.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>

namespace tetrio {

namespace {

struct DiffParams {
    double minIntervalMs;
    double maxIntervalMs;
    int minAtk;
    int maxAtk;
    int maxAttackers;
    float elimRate;
    float hpScale;
};

DiffParams getDiffParams(RoyaleDifficulty d) {
    switch (d) {
        case RoyaleDifficulty::Easy:    return {5200.0, 8200.0, 1, 2, 3, 0.75f, 0.85f};
        case RoyaleDifficulty::Normal:  return {3600.0, 5800.0, 1, 4, 5, 0.95f, 1.00f};
        case RoyaleDifficulty::Hard:    return {2400.0, 4200.0, 2, 5, 6, 1.10f, 1.18f};
        case RoyaleDifficulty::Pro:     return {1650.0, 3100.0, 2, 7, 8, 1.25f, 1.38f};
        case RoyaleDifficulty::Extreme: return {1100.0, 2300.0, 3, 9, 10, 1.45f, 1.60f};
    }
    return {3600.0, 5800.0, 1, 4, 5, 0.95f, 1.00f};
}

int badgeTierFromPoints(int pts) {
    if (pts >= 30) return 4;
    if (pts >= 14) return 3;
    if (pts >= 6)  return 2;
    if (pts >= 2)  return 1;
    return 0;
}

const char* BOT_PREFIXES[20] = {
    "KAZU", "VNC", "DORE", "FIRE", "CZ", "TKI", "SDPC", "MKO", "B2B", "ZSPN",
    "APEX", "NOVA", "AERO", "KICK", "QUAD", "HYPR", "SYNC", "NEON", "FLUX", "ZEN"
};

} // namespace

uint32_t Royale99Sim::nextRand() {
    uint32_t x = m_rng;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    m_rng = x ? x : 0x5EED9999u;
    return m_rng;
}

float Royale99Sim::rand01() {
    return static_cast<float>(nextRand() & 0xFFFFu) / 65535.0f;
}

float Royale99Sim::getBadgeMultiplier(int badgeTier) {
    int c = std::clamp(badgeTier, 0, 4);
    return 1.0f + static_cast<float>(c) * 0.25f;
}

int Royale99Sim::getAttackerBonus(int attackers) {
    if (attackers <= 1) return 0;
    if (attackers == 2) return 1;
    if (attackers == 3) return 3;
    if (attackers == 4) return 5;
    if (attackers == 5) return 7;
    return 9;
}

void Royale99Sim::reset(RoyaleDifficulty difficulty, uint32_t seed) {
    m_difficulty = difficulty;
    m_targetMode = RoyaleTargetMode::Random;
    m_rng = seed ? seed : 0x9999ABCDu;
    m_aliveCount = 99;
    m_playerKos = 0;
    m_playerBadgePoints = 0;
    m_playerBadges = 0;
    m_playerPlacement = 99;
    m_stage = 0;
    m_attackersCount = 2;
    m_finished = false;
    m_lastFeedText = std::string("MODO 99 INICIADO · ") + getRoyaleDifficultyName(difficulty);

    const DiffParams p = getDiffParams(difficulty);
    for (int i = 0; i < 98; ++i) {
        RoyaleBot& b = m_bots[i];
        b.id = i;
        char buf[24];
        std::snprintf(buf, sizeof(buf), "%s_%02d", BOT_PREFIXES[i % 20], (i * 37 + 11) % 99);
        b.name = buf;
        b.alive = true;
        b.height = 1.0f + rand01() * 4.5f;
        int well = static_cast<int>(nextRand() % 10);
        for (int c = 0; c < 10; ++c) {
            int jitter = static_cast<int>(nextRand() % 3) - 1;
            int h = (c == well) ? std::max(0, static_cast<int>(b.height) - 2) : (static_cast<int>(b.height) + jitter);
            b.cols[c] = std::clamp(h, 0, 20);
        }
        b.badges = 0;
        b.kos = 0;
        b.skill = 0.55f + rand01() * 0.95f;
        b.targetingPlayer = (i < 2);
        b.nextActionMs = 900.0 + rand01() * (p.maxIntervalMs - p.minIntervalMs);
        b.flashTimer = 0.0f;
        b.flashKind = 0;
    }
}

void Royale99Sim::cycleTargetMode(int delta) {
    int cur = static_cast<int>(m_targetMode);
    m_targetMode = static_cast<RoyaleTargetMode>((cur + 4 + delta) % 4);
}

void Royale99Sim::setTargetMode(RoyaleTargetMode mode) {
    m_targetMode = mode;
}

void Royale99Sim::selectTargets(std::vector<int>& outIds) const {
    outIds.clear();
    std::vector<const RoyaleBot*> alive;
    alive.reserve(98);
    for (const auto& b : m_bots) {
        if (b.alive) alive.push_back(&b);
    }
    if (alive.empty()) return;

    if (m_targetMode == RoyaleTargetMode::Attackers) {
        for (const auto* b : alive) {
            if (b->targetingPlayer) outIds.push_back(b->id);
        }
        if (!outIds.empty()) return;
    }

    if (m_targetMode == RoyaleTargetMode::KOs) {
        const RoyaleBot* best = alive[0];
        for (const auto* b : alive) {
            if (b->height > best->height) best = b;
        }
        outIds.push_back(best->id);
        return;
    }

    if (m_targetMode == RoyaleTargetMode::Badges) {
        const RoyaleBot* best = alive[0];
        for (const auto* b : alive) {
            if (b->badges > best->badges || (b->badges == best->badges && b->height > best->height)) {
                best = b;
            }
        }
        outIds.push_back(best->id);
        return;
    }

    // Random
    int idx = static_cast<int>((m_rng * 2654435761u) % alive.size());
    outIds.push_back(alive[idx]->id);
}

void Royale99Sim::updateStageAndCounts() {
    int aliveBots = 0;
    int attackers = 0;
    for (const auto& b : m_bots) {
        if (b.alive) {
            ++aliveBots;
            if (b.targetingPlayer) ++attackers;
        }
    }
    m_aliveCount = aliveBots + (m_finished && m_playerPlacement > 1 ? 0 : 1);
    m_attackersCount = attackers;

    if (m_aliveCount <= 10 && m_stage < 2) {
        m_stage = 2;
        m_lastFeedText = "TOP 10! VELOCIDADE MAXIMA!";
    } else if (m_aliveCount <= 50 && m_stage < 1) {
        m_stage = 1;
        m_lastFeedText = "TOP 50 RESTANTES!";
    }

    if (!m_finished && aliveBots == 0) {
        m_finished = true;
        m_playerPlacement = 1;
        m_aliveCount = 1;
        m_lastFeedText = "TETRIS MAXIMUS! #1 DE 99!";
    }
}

RoyaleStepResult Royale99Sim::step(double dtMs) {
    RoyaleStepResult res{};
    if (m_finished) return res;

    const DiffParams p = getDiffParams(m_difficulty);
    const float stagePace = (m_stage == 2) ? 1.55f : ((m_stage == 1) ? 1.22f : 1.0f);
    const int prevStage = m_stage;
    const float dtSec = static_cast<float>(dtMs / 1000.0);

    int currentAttackers = 0;
    for (const auto& b : m_bots) {
        if (b.alive && b.targetingPlayer) ++currentAttackers;
    }

    for (auto& b : m_bots) {
        if (!b.alive) continue;
        if (b.flashTimer > 0.0f) {
            b.flashTimer = std::max(0.0f, b.flashTimer - dtSec);
            if (b.flashTimer <= 0.0f) b.flashKind = 0;
        }

        b.nextActionMs -= dtMs * stagePace;
        if (b.nextActionMs > 0.0) continue;

        double span = p.maxIntervalMs - p.minIntervalMs;
        b.nextActionMs = p.minIntervalMs + rand01() * span;

        // Bot stack fluctuates naturally + CPU vs CPU skirmishes
        float pressure = (rand01() * 2.4f - 0.85f) * p.elimRate / std::max(0.5f, b.skill * p.hpScale);
        b.height = std::clamp(b.height + pressure, 0.5f, 21.0f);

        // Refresh visual columns
        int well = (b.id + static_cast<int>(nextRand() % 3)) % 10;
        for (int c = 0; c < 10; ++c) {
            int jitter = static_cast<int>(nextRand() % 3) - 1;
            int ch = (c == well) ? std::max(0, static_cast<int>(b.height) - 2) : (static_cast<int>(b.height) + jitter);
            b.cols[c] = std::clamp(ch, 0, 20);
        }

        // Occasional target retargeting toward/away from player
        if (!b.targetingPlayer && currentAttackers < p.maxAttackers && rand01() < 0.055f) {
            b.targetingPlayer = true;
            ++currentAttackers;
        } else if (b.targetingPlayer && currentAttackers > 1 && rand01() < 0.14f) {
            b.targetingPlayer = false;
            --currentAttackers;
        }

        // Bot attacks player if targeting
        if (b.targetingPlayer && rand01() < (0.38f * stagePace)) {
            int atk = p.minAtk + static_cast<int>(nextRand() % static_cast<uint32_t>(std::max(1, p.maxAtk - p.minAtk + 1)));
            res.incomingGarbage += atk;
            b.flashTimer = 0.45f;
            b.flashKind = 2;
        }

        // CPU vs CPU knockout check
        if (b.height >= 20.0f) {
            b.alive = false;
            b.targetingPlayer = false;
            b.flashTimer = 0.6f;
            b.flashKind = 3;
            // Award a random surviving bot a badge point
            for (int tries = 0; tries < 5; ++tries) {
                int kIdx = static_cast<int>(nextRand() % 98);
                if (m_bots[kIdx].alive) {
                    m_bots[kIdx].kos += 1;
                    m_bots[kIdx].badges = std::min(4, m_bots[kIdx].kos / 2);
                    break;
                }
            }
        }
    }

    updateStageAndCounts();
    res.stageChanged = (m_stage != prevStage);
    res.playerWon = (m_finished && m_playerPlacement == 1);
    return res;
}

int Royale99Sim::applyPlayerAttack(int rawAttack) {
    if (m_finished || rawAttack <= 0) return 0;

    int atkBonus = (m_targetMode == RoyaleTargetMode::Attackers) ? getAttackerBonus(m_attackersCount) : 0;
    float mult = getBadgeMultiplier(m_playerBadges);
    int totalAtk = std::max(1, static_cast<int>(std::round((rawAttack + atkBonus) * mult)));

    std::vector<int> targets;
    selectTargets(targets);
    if (targets.empty()) return 0;

    const DiffParams p = getDiffParams(m_difficulty);
    int newKos = 0;

    for (int tid : targets) {
        RoyaleBot& b = m_bots[tid];
        if (!b.alive) continue;
        float dmg = static_cast<float>(totalAtk) / std::max(0.75f, p.hpScale * 0.9f);
        b.height += dmg;
        b.flashTimer = 0.55f;
        b.flashKind = 1;
        for (int c = 0; c < 10; ++c) {
            b.cols[c] = std::clamp(static_cast<int>(b.height), 0, 20);
        }
        if (b.height >= 20.0f) {
            b.alive = false;
            b.targetingPlayer = false;
            b.flashKind = 3;
            b.flashTimer = 0.9f;
            ++newKos;
            ++m_playerKos;
            m_playerBadgePoints += 2 + b.badges * 2;
            m_playerBadges = badgeTierFromPoints(m_playerBadgePoints);
            m_lastFeedText = "K.O.! ELIMINOU " + b.name + " (BADGES: " + std::to_string(m_playerBadges) + ")";
        }
    }

    updateStageAndCounts();
    return newKos;
}

void Royale99Sim::markPlayerEliminated() {
    if (m_finished) return;
    int aliveBots = 0;
    for (const auto& b : m_bots) {
        if (b.alive) ++aliveBots;
    }
    m_playerPlacement = std::clamp(aliveBots + 1, 2, 99);
    m_finished = true;
    m_lastFeedText = "ELIMINADO EM #" + std::to_string(m_playerPlacement) + " DE 99";
}

} // namespace tetrio
