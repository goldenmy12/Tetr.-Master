#include "../source/types.hpp"
#include "../source/srs.hpp"
#include "../source/engine.hpp"
#include "../source/bot.hpp"
#include "../source/royale99.hpp"
#include "../source/ranking.hpp"
#include "../source/storage.hpp"

#include <cassert>
#include <cstdio>
#include <iostream>

using namespace tetrio;

static BoardGrid makeEmptyBoard() {
    BoardGrid b{};
    for (auto& r : b) r.fill(PieceType::None);
    return b;
}

static void fillPatternBottom(BoardGrid& b, const std::vector<const char*>& rows) {
    int startRow = TOTAL_ROWS - static_cast<int>(rows.size());
    for (size_t i = 0; i < rows.size(); ++i) {
        for (int c = 0; c < BOARD_COLS; ++c) {
            b[startRow + static_cast<int>(i)][c] = (rows[i][c] == '#') ? PieceType::Garbage : PieceType::None;
        }
    }
}

static void testSrsAnd180Kicks() {
    TetrisEngine eng;
    eng.reset(GameMode::Zen, 12345u);
    int r0 = eng.active().rotation;
    auto res180 = eng.rotate(RotationDir::Rot180);
    assert(res180.rotated);
    assert(res180.used180);
    assert(eng.active().rotation == ((r0 + 2) % 4));
    std::cout << "[PASS] SRS+ 180-degree rotation & kicks\n";
}

static void testAggressiveBotTSpinAndAllSpinsAndAllClear() {
    // 1. T-Spin Double detection & execution
    {
        BoardGrid b = makeEmptyBoard();
        fillPatternBottom(b, {
            "##..######",
            "##...#####",
            "###.######"
        });
        BotDecision d = AggressiveBotAI::findBestMove(b, PieceType::T, PieceType::None, PieceType::I, 1, 0, BotDifficulty::VinceHD);
        assert(d.valid);
        assert(d.spin == SpinKind::TSpin);
        assert(d.linesCleared == 2);
        std::cout << "[PASS] Aggressive Bot finds & executes T-Spin Double (" << d.reason << ")\n";
    }

    // 2. Z-Spin Double via SRS+ 3->2 kick under overhang
    {
        BoardGrid b = makeEmptyBoard();
        fillPatternBottom(b, {
            "#####..###",
            "####..####",
            "#####..###"
        });
        BotDecision d = AggressiveBotAI::findBestMove(b, PieceType::Z, PieceType::None, PieceType::I, 1, 0, BotDifficulty::VinceHD);
        assert(d.valid);
        assert(d.spin == SpinKind::AllSpin || d.spin == SpinKind::Spin180);
        assert(d.linesCleared == 2);
        std::cout << "[PASS] Aggressive Bot finds & executes Z-Spin Double (" << d.reason << ")\n";
    }

    // 3. S-Spin Double via SRS+ 1->2 kick under overhang
    {
        BoardGrid b = makeEmptyBoard();
        fillPatternBottom(b, {
            "###..#####",
            "####..####",
            "###..#####"
        });
        BotDecision d = AggressiveBotAI::findBestMove(b, PieceType::S, PieceType::None, PieceType::I, 1, 0, BotDifficulty::VinceHD);
        assert(d.valid);
        assert(d.spin == SpinKind::AllSpin || d.spin == SpinKind::Spin180);
        assert(d.linesCleared == 2);
        std::cout << "[PASS] Aggressive Bot finds & executes S-Spin Double (" << d.reason << ")\n";
    }

    // 4. L-Spin Double via SRS+ 1->2 hook under overhang
    {
        BoardGrid b = makeEmptyBoard();
        fillPatternBottom(b, {
            "####..####",
            "####...###",
            "####.#####"
        });
        BotDecision d = AggressiveBotAI::findBestMove(b, PieceType::L, PieceType::None, PieceType::I, 1, 0, BotDifficulty::VinceHD);
        assert(d.valid);
        assert(d.spin == SpinKind::AllSpin || d.spin == SpinKind::Spin180);
        assert(d.linesCleared == 2);
        std::cout << "[PASS] Aggressive Bot finds & executes L-Spin Double (" << d.reason << ")\n";
    }

    // 5. 1-Ply All Clear (Perfect Clear)
    {
        BoardGrid b = makeEmptyBoard();
        fillPatternBottom(b, {
            "######...."
        });
        BotDecision d = AggressiveBotAI::findBestMove(b, PieceType::I, PieceType::None, PieceType::O, 0, 0, BotDifficulty::VinceHD);
        assert(d.valid);
        assert(d.isAllClear);
        assert(d.linesCleared == 1);
        std::cout << "[PASS] Aggressive Bot spots All Clear (Perfect Clear)\n";
    }

    // 6. 20 consecutive live moves via TetrisEngine::applyBotMove without stalling
    {
        TetrisEngine botEng;
        botEng.reset(GameMode::VsBot, 0x7777u);
        for (int i = 0; i < 20; ++i) {
            auto q = botEng.nextQueue();
            BotDecision d = AggressiveBotAI::findBestMove(
                botEng.board(), botEng.active().type, botEng.hold(), q[0],
                botEng.stats().b2b, botEng.stats().combo, BotDifficulty::VinceHD);
            assert(d.valid);
            botEng.applyBotMove(d.piece, d.useHold, d.spin, d.lastRotateDir, d.kickIndex);
            assert(!botEng.isTopOut());
        }
        assert(botEng.stats().pieces == 20);
        std::cout << "[PASS] Aggressive Bot plays 20 consecutive live pieces cleanly\n";
    }
}

static void testGarbageQueueAndRoyale99AndRanking() {
    TetrisEngine vs;
    vs.reset(GameMode::VsBot, 42u);
    vs.addIncomingGarbage(4);
    assert(vs.pendingGarbage() == 4);
    auto drop = vs.hardDrop();
    assert(drop.clearEvent.garbageReceived == 4);
    assert(vs.pendingGarbage() == 0);

    Royale99Sim r99;
    r99.reset(RoyaleDifficulty::Hard, 99u);
    assert(r99.aliveCount() == 99);
    r99.setTargetMode(RoyaleTargetMode::KOs);
    int totalKos = 0;
    for (int i = 0; i < 40; ++i) {
        r99.step(250.0);
        totalKos += r99.applyPlayerAttack(6);
    }
    assert(r99.aliveCount() < 99);
    assert(totalKos >= 1);

    LiveStats fastSprint{};
    fastSprint.elapsedMs = 24000.0;
    fastSprint.lines = 40;
    auto ss = evaluateRunRank(GameMode::Sprint40, true, fastSprint);
    assert(std::string(ss.tier) == "SS");

    std::cout << "[PASS] Garbage queue, Mode 99 simulation (KOs=" << totalKos << "), & Rank C-..SS\n";
}

static void testSaveConfigRoundtrip() {
    const char* tmpPath = "/tmp/tetrio_nx_test_save.cfg";
    GameConfig cfg{};
    cfg.dasMs = 95;
    cfg.arrMs = 0;
    cfg.sdf = 41;
    cfg.sfxVolume = 65;
    cfg.musicVolume = 45;
    cfg.musicEnabled = true;
    cfg.musicShuffle = false;
    cfg.botDifficulty = BotDifficulty::Hard;
    cfg.royaleDifficulty = RoyaleDifficulty::Extreme;
    cfg.bindings.rotate180 = (1ULL << 2); // X only
    cfg.bindings.pause = (1ULL << 10);

    SaveRecords rec{};
    rec.bestSprintMs = 34567.89;
    rec.bestBlitzScore = 245000;
    rec.vsBotWins = 12;
    rec.bestRoyalePlacement = 1;
    rec.totalAllClears = 7;
    rec.careerTr = 21200;

    assert(writeSaveData(cfg, rec, tmpPath));

    GameConfig loadedCfg{};
    SaveRecords loadedRec{};
    assert(loadSaveData(loadedCfg, loadedRec, tmpPath));
    assert(loadedCfg.dasMs == 95);
    assert(loadedCfg.arrMs == 0);
    assert(loadedCfg.sdf == 41);
    assert(loadedCfg.sfxVolume == 65);
    assert(loadedCfg.musicVolume == 45);
    assert(loadedCfg.musicShuffle == false);
    assert(loadedCfg.botDifficulty == BotDifficulty::Hard);
    assert(loadedCfg.royaleDifficulty == RoyaleDifficulty::Extreme);
    assert(loadedCfg.bindings.rotate180 == (1ULL << 2));
    assert(loadedRec.vsBotWins == 12);
    assert(loadedRec.bestRoyalePlacement == 1);
    assert(loadedRec.careerTr == 21200);
    std::remove(tmpPath);
    std::cout << "[PASS] save.cfg roundtrip persistence (independent volumes, shuffle, remaps, records)\n";
}

int main() {
    testSrsAnd180Kicks();
    testAggressiveBotTSpinAndAllSpinsAndAllClear();
    testGarbageQueueAndRoyale99AndRanking();
    testSaveConfigRoundtrip();
    std::cout << "ALL C++17 SWITCH CORE TESTS PASSED!\n";
    return 0;
}
