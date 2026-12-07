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

    // Verify official SRS+ I-180 table has exactly 2 tests (no unintended sideways/downward kicks)
    KickList ik = getWallKicks(PieceType::I, 0, 2, RotationDir::Rot180);
    assert(ik.count == 2);
    assert(ik.offsets[0].first == 0 && ik.offsets[0].second == 0);
    assert(ik.offsets[1].first == 0 && ik.offsets[1].second == -1);
    std::cout << "[PASS] SRS+ symmetrical I-kicks & official 180-degree kick tables\n";
}

static void testSeason2SpinDetectionRules() {
    // 1. 4-Way Immobile Fix: airborne piece blocked left/right/up with empty air below MUST NOT be a spin!
    {
        BoardGrid b = makeEmptyBoard();
        int midY = TOTAL_ROWS - 10;
        // Surround Z (rot 0 at x=3, y=midY) on left, right, and top, leaving y+1 open air
        for (int r = midY - 2; r <= midY + 1; ++r) {
            for (int c = 0; c < BOARD_COLS; ++c) b[r][c] = PieceType::Garbage;
        }
        // Carve exact Z rot-0 cells at (3,midY): (3,midY),(4,midY),(4,midY+1),(5,midY+1) AND open air at (3,midY+1) + row midY+2!
        b[midY][3] = PieceType::None;
        b[midY][4] = PieceType::None;
        b[midY + 1][3] = PieceType::None;
        b[midY + 1][4] = PieceType::None;
        b[midY + 1][5] = PieceType::None;
        for (int c = 0; c < BOARD_COLS; ++c) b[midY + 2][c] = PieceType::None;

        ActivePiece airborneZ{PieceType::Z, 3, midY, 0};
        assert(isValidOnBoard(b, PieceType::Z, 3, midY + 1, 0)); // Confirm downward move is free
        SpinKind sp = detectSpinOnBoard(b, airborneZ, true, RotationDir::CW, 1, SpinRule::AllSpin);
        assert(sp == SpinKind::None);
    }

    // 2. 180° T-Spin Double MUST remain a true TSpin (4 base atk), NOT downgraded to Spin180 (3 atk)!
    {
        BoardGrid b = makeEmptyBoard();
        fillPatternBottom(b, {
            "##..######",
            "##...#####",
            "###.######"
        });
        ActivePiece tSlot{PieceType::T, 2, TOTAL_ROWS - 3, 2};
        SpinKind sp = detectSpinOnBoard(b, tSlot, true, RotationDir::Rot180, 1, SpinRule::AllMiniPlus);
        assert(sp == SpinKind::TSpin);
        assert(calculateAttackValue(2, sp, false, 0, false) == 4);
    }

    // 3. All-Mini+ vs All-Spin vs T-Spin Only
    {
        BoardGrid b = makeEmptyBoard();
        fillPatternBottom(b, {
            "#####..###",
            "####..####",
            "#####..###"
        });
        ActivePiece zSlot{PieceType::Z, 4, TOTAL_ROWS - 3, 2};
        assert(detectSpinOnBoard(b, zSlot, true, RotationDir::CCW, 1, SpinRule::AllMiniPlus) == SpinKind::AllSpinMini);
        assert(detectSpinOnBoard(b, zSlot, true, RotationDir::CCW, 1, SpinRule::AllSpin) == SpinKind::AllSpin);
        assert(detectSpinOnBoard(b, zSlot, true, RotationDir::CCW, 1, SpinRule::TSpinOnly) == SpinKind::None);
    }
    std::cout << "[PASS] Season 2 Spin rules (4-way immobile fix, 180 TSD=4 atk, All-Mini+ / All-Spin / T-Spin Only)\n";
}

static void testSeason2CombatSurgeAndGarbageTravel() {
    // 1. Official TETR.IO Multiplier Combo Formula & Single-Combo log curve
    assert(calculateAttackValue(2, SpinKind::TSpin, true, 4, false, true, 2, false) == 10); // (4+1)*(1 + 0.25*4) = 10
    assert(calculateAttackValue(1, SpinKind::None, false, 1, false) == 0);  // 1-combo single = 0
    assert(calculateAttackValue(1, SpinKind::None, false, 2, false) == 1);  // floor(ln(1 + 2.5)) = 1
    assert(calculateAttackValue(1, SpinKind::None, false, 6, false) == 2);  // floor(ln(1 + 7.5)) = 2
    // Garbage Special Bonus (+1 on Quad clearing garbage)
    assert(calculateAttackValue(4, SpinKind::None, false, 0, false, true, 0, true) == 5);
    // Season 2 All Clear (+5 lines)
    assert(calculateAttackValue(2, SpinKind::None, false, 0, true) == 6);

    // 2. Stride 7-bag + All Clear B2B Preservation + B2B Surge Release!
    {
        TetrisEngine eng;
        eng.setMechanicsConfig(SpinRule::AllMiniPlus, true, true, 0);
        // Verify 7-Bag invariant across 100 consecutive bags (700 pieces): every 7 pieces contain I,O,T,S,Z,J,L exactly once!
        eng.reset(GameMode::Zen, 202607u);
        for (int bag = 0; bag < 100; ++bag) {
            uint8_t seenMask = 0;
            for (int k = 0; k < 7; ++k) {
                int pIdx = static_cast<int>(eng.active().type);
                assert(pIdx >= 0 && pIdx < 7);
                uint8_t bit = static_cast<uint8_t>(1u << pIdx);
                assert((seenMask & bit) == 0);
                seenMask |= bit;
                eng.hardDrop();
            }
            assert(seenMask == 0x7Fu);
        }

        // Verify Stride 7-bag opening piece never starts with S, Z, or O
        for (uint32_t s = 1; s <= 30; ++s) {
            eng.reset(GameMode::Sprint40, s * 977u);
            PieceType p = eng.active().type;
            assert(p != PieceType::S && p != PieceType::Z && p != PieceType::O);
        }

        // Verify 5 consecutive All Clears charge B2B to 5 (b2bCount = 4 -> Surge = 4) without breaking B2B!
        eng.reset(GameMode::VsBot, 100u);
        for (int step = 0; step < 5; ++step) {
            // Place 5 horizontal O-pairs / I-bars across bottom 2 rows -> 2-line All Clear!
            eng.applyBotMove({PieceType::O, -1, TOTAL_ROWS - 2, 0}, false, SpinKind::None, RotationDir::CW, 0);
            eng.applyBotMove({PieceType::O,  1, TOTAL_ROWS - 2, 0}, false, SpinKind::None, RotationDir::CW, 0);
            eng.applyBotMove({PieceType::O,  3, TOTAL_ROWS - 2, 0}, false, SpinKind::None, RotationDir::CW, 0);
            eng.applyBotMove({PieceType::O,  5, TOTAL_ROWS - 2, 0}, false, SpinKind::None, RotationDir::CW, 0);
            ClearEvent pcEv = eng.applyBotMove({PieceType::O, 7, TOTAL_ROWS - 2, 0}, false, SpinKind::None, RotationDir::CW, 0);
            assert(pcEv.isAllClear);
            assert(!pcEv.b2bBroken);
        }
        assert(eng.stats().b2b == 5);
        assert(eng.stats().surgeCharged == 4);

        // Now perform a normal non-PC Single (leave 1 extra block on row TOTAL_ROWS-3, clear bottom row with I+I+O) -> breaks B2B & fires SURGE = 4!
        eng.applyBotMove({PieceType::I, 0, TOTAL_ROWS - 2, 0}, false, SpinKind::None, RotationDir::CW, 0); // fills y=TOTAL_ROWS-1 cols 0..3
        eng.applyBotMove({PieceType::I, 4, TOTAL_ROWS - 2, 0}, false, SpinKind::None, RotationDir::CW, 0); // fills y=TOTAL_ROWS-1 cols 4..7
        ClearEvent breakEv = eng.applyBotMove({PieceType::O, 7, TOTAL_ROWS - 2, 0}, false, SpinKind::None, RotationDir::CW, 0); // fills cols 8..9 on bottom 2 rows -> 1-line non-PC clear!
        assert(breakEv.linesCleared == 1);
        assert(!breakEv.isAllClear);
        assert(breakEv.b2bBroken);
        assert(breakEv.surgeLinesReleased == 4);
        assert(breakEv.attack == 4);
    }

    // 3. 20-Frame (333.33ms) Garbage Travel Delay & Surge 3-Wave Change-on-Attack Split
    {
        TetrisEngine vs;
        vs.reset(GameMode::VsBot, 42u);
        vs.addIncomingGarbage(4, GARBAGE_TRAVEL_DELAY_MS);
        assert(vs.pendingGarbage() == 4);
        assert(vs.travelingGarbage() == 4);
        assert(vs.activeGarbage() == 0);

        // Locking BEFORE 333ms travel finishes must NOT push garbage onto the board!
        auto earlyDrop = vs.hardDrop();
        assert(earlyDrop.clearEvent.garbageReceived == 0);
        assert(vs.pendingGarbage() == 4);

        // Advance 350ms -> travel completes -> garbage turns active and enters on next lock!
        bool autoLocked = false;
        ClearEvent autoEv{};
        vs.advanceTime(350.0, 0.02f, autoLocked, autoEv);
        assert(vs.activeGarbage() == 4);
        assert(vs.travelingGarbage() == 0);

        auto lateDrop = vs.hardDrop();
        assert(lateDrop.clearEvent.garbageReceived == 4);
        assert(vs.pendingGarbage() == 0);

        // Surge split into 3 distinct packets with Change-on-Attack holes
        vs.addIncomingSurge(5, 333.0);
        assert(vs.pendingGarbage() == 5);
        assert(vs.garbageQueue().size() == 3);
        assert(vs.garbageQueue()[0].lines == 2);
        assert(vs.garbageQueue()[1].lines == 2);
        assert(vs.garbageQueue()[2].lines == 1);
        assert(vs.garbageQueue()[0].holeCol != vs.garbageQueue()[1].holeCol);
        assert(vs.garbageQueue()[1].holeCol != vs.garbageQueue()[2].holeCol);
    }
    std::cout << "[PASS] Season 2 Combat (Multiplier Combo, Stride 7-Bag, 20F Garbage Travel & 3-Wave Surge)\n";
}

static void testBlitzFinesseRanksAndZenithTower() {
    // 1. Exact 2-step Finesse (O at left wall = 1 key DAS-L; O 1 col from left wall = 2 keys DAS-L + Tap-R)
    assert(computeOptimalFinesseKeys(PieceType::O, 3, 0) == 0);
    assert(computeOptimalFinesseKeys(PieceType::O, -1, 0) == 1);
    assert(computeOptimalFinesseKeys(PieceType::O, 0, 0) == 2);
    assert(computeOptimalFinesseKeys(PieceType::T, 3, 2) == 1); // 180° = 1 key!

    // 2. Complete 18-Rank Ladder (D .. X+)
    assert(std::string(trToRankMeta(0).tier) == "D");
    assert(std::string(trToRankMeta(2500).tier) == "D+");
    assert(std::string(trToRankMeta(22500).tier) == "SS");
    assert(std::string(trToRankMeta(23600).tier) == "U");
    assert(std::string(trToRankMeta(24400).tier) == "X");
    assert(std::string(trToRankMeta(24900).tier) == "X+");

    LiveStats godSprint{};
    godSprint.elapsedMs = 16000.0;
    godSprint.lines = 40;
    assert(std::string(evaluateRunRank(GameMode::Sprint40, true, godSprint).tier) == "X+");

    // 3. Official Blitz cumulative level thresholds (0, 3, 8, 15...) & T-Spin Only rule
    {
        TetrisEngine blitz;
        blitz.setMechanicsConfig(SpinRule::AllSpin, true, true, 0);
        blitz.reset(GameMode::Blitz, 777u);
        assert(blitz.stats().level == 1);
        // Clear 4 lines at once (5 vertical I-bars x 2 or 5 O-blocks x 2):
        // Place 5 O-blocks across bottom 2 rows (2 lines -> still Lv 1), then 5 O-blocks again (4 total lines >= 3 -> Lv 2!)
        for (int c = 0; c < 10; c += 2) {
            blitz.applyBotMove({PieceType::O, c - 1, TOTAL_ROWS - 2, 0}, false, SpinKind::None, RotationDir::CW, 0);
        }
        assert(blitz.stats().lines == 2);
        assert(blitz.stats().level == 1);
        for (int c = 0; c < 10; c += 2) {
            blitz.applyBotMove({PieceType::O, c - 1, TOTAL_ROWS - 2, 0}, false, SpinKind::None, RotationDir::CW, 0);
        }
        assert(blitz.stats().lines == 4);
        assert(blitz.stats().level == 2);
    }

    // 4. Zenith Tower (Quick Play S2): NoHold mod, Expert climb to 10F, and Fatigue indestructible bedrock at 8:00!
    TetrisEngine zenTower;
    zenTower.setMechanicsConfig(SpinRule::AllMiniPlus, true, true, ZenithMod_NoHold);
    zenTower.reset(GameMode::ZenithTower, 2026u);
    assert(!zenTower.isHoldAllowed());
    assert(!zenTower.holdPiece());

    zenTower.setMechanicsConfig(SpinRule::AllMiniPlus, true, true, ZenithMod_Expert);
    zenTower.reset(GameMode::ZenithTower, 2026u);
    assert(zenTower.isHoldAllowed());

    bool autoLocked = false;
    ClearEvent autoEv{};
    // Simulate 8:03 (1610 ticks * 300 ms = 483,000 ms) at X-rank 3.33 PPS (< 500 ms lock delay) on Expert Mod
    for (int step = 0; step < 1610 && !zenTower.isTopOut(); ++step) {
        auto nq = zenTower.nextQueue();
        BotDecision bd = AggressiveBotAI::findBestMove(
            zenTower.board(), zenTower.active().type, zenTower.hold(), nq,
            zenTower.stats().b2b, zenTower.stats().combo, BotDifficulty::Hard, zenTower.pendingGarbage());
        if (bd.valid) {
            zenTower.applyBotMove(bd.piece, bd.useHold, bd.spin, bd.lastRotateDir, bd.kickIndex);
        }
        zenTower.advanceTime(300.0, 0.0f, autoLocked, autoEv);
    }
    assert(!zenTower.isTopOut());
    assert(zenTower.stats().altitudeM > 1650.0);
    assert(zenTower.stats().zenithFloor == 10);
    assert(zenTower.stats().fatigueStage >= 1);
    assert(zenTower.solidFloorRows() == 2);

    std::cout << "[PASS] Blitz thresholds, exact 2-step Finesse, 18 Ranks (D..X+), & Zenith Tower (Floors, Mods, 8:00 Fatigue)\n";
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

    // 4. L-Spin Double hook under overhang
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

    // 5. All Clear (Perfect Clear) detection
    {
        BoardGrid b = makeEmptyBoard();
        fillPatternBottom(b, {
            "####..####",
            "####..####"
        });
        BotDecision d = AggressiveBotAI::findBestMove(b, PieceType::O, PieceType::None, PieceType::T, 0, 0, BotDifficulty::VinceHD);
        assert(d.valid);
        assert(d.isAllClear);
        assert(d.linesCleared == 2);
        std::cout << "[PASS] Aggressive Bot spots All Clear (Perfect Clear)\n";
    }

    // 6. Live 20-piece bot endurance run
    {
        TetrisEngine botEng;
        botEng.reset(GameMode::VsBot, 98765u);
        for (int turn = 0; turn < 20; ++turn) {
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

static void testGarbageQueueAndRoyale99() {
    TetrisEngine vs;
    vs.reset(GameMode::VsBot, 42u);
    vs.addIncomingGarbage(4); // 0ms immediate test mode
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
    std::cout << "[PASS] Immediate Garbage queue & Mode 99 simulation (KOs=" << totalKos << ")\n";
}

static void testSaveConfigRoundtrip() {
    const char* tmpPath = "/tmp/tetrio_nx_test_save.cfg";
    GameConfig cfg{};
    cfg.dasMs = 115;
    cfg.arrMs = 0;
    cfg.dcdMs = 25;
    cfg.sdf = 41;
    cfg.cancelDasOnDirChange = false;
    cfg.preventAccidentalHardDrop = true;
    cfg.spinRule = SpinRule::AllSpin;
    cfg.b2bCharging = true;
    cfg.stride7Bag = true;
    cfg.rumbleIntensity = 85;
    cfg.stickGameplay = true;
    cfg.zenithMods = ZenithMod_Expert | ZenithMod_Volatile;
    cfg.sfxVolume = 65;
    cfg.musicVolume = 45;
    cfg.musicEnabled = true;
    cfg.musicShuffle = false;
    cfg.botDifficulty = BotDifficulty::Hard;
    cfg.royaleDifficulty = RoyaleDifficulty::Extreme;
    cfg.bindings.rotate180 = (1ULL << 2);
    cfg.bindings.pause = (1ULL << 10);

    SaveRecords rec{};
    rec.bestSprintMs = 34567.89;
    rec.bestBlitzScore = 245000;
    rec.vsBotWins = 12;
    rec.bestRoyalePlacement = 1;
    rec.totalAllClears = 7;
    rec.careerTr = 24800;
    rec.bestZenithAltitudeM = 1725.4;
    rec.bestZenithFloor = 10;

    assert(writeSaveData(cfg, rec, tmpPath));

    GameConfig loadedCfg{};
    SaveRecords loadedRec{};
    assert(loadSaveData(loadedCfg, loadedRec, tmpPath));
    assert(loadedCfg.dasMs == 115);
    assert(loadedCfg.arrMs == 0);
    assert(loadedCfg.dcdMs == 25);
    assert(loadedCfg.sdf == 41);
    assert(loadedCfg.cancelDasOnDirChange == false);
    assert(loadedCfg.preventAccidentalHardDrop == true);
    assert(loadedCfg.spinRule == SpinRule::AllSpin);
    assert(loadedCfg.stride7Bag == true);
    assert(loadedCfg.rumbleIntensity == 85);
    assert(loadedCfg.stickGameplay == true);
    assert(loadedCfg.zenithMods == (ZenithMod_Expert | ZenithMod_Volatile));
    assert(loadedCfg.sfxVolume == 65);
    assert(loadedCfg.musicVolume == 45);
    assert(loadedCfg.musicShuffle == false);
    assert(loadedCfg.botDifficulty == BotDifficulty::Hard);
    assert(loadedCfg.royaleDifficulty == RoyaleDifficulty::Extreme);
    assert(loadedCfg.bindings.rotate180 == (1ULL << 2));
    assert(loadedRec.vsBotWins == 12);
    assert(loadedRec.bestRoyalePlacement == 1);
    assert(loadedRec.careerTr == 24800);
    assert(loadedRec.bestZenithFloor == 10);
    assert(loadedRec.bestZenithAltitudeM > 1725.0);
    std::remove(tmpPath);
    std::cout << "[PASS] save.cfg roundtrip persistence (DCD, S2 rules, HD Rumble, Zenith PB, remaps)\n";
}

int main() {
    testSrsAnd180Kicks();
    testSeason2SpinDetectionRules();
    testSeason2CombatSurgeAndGarbageTravel();
    testBlitzFinesseRanksAndZenithTower();
    testAggressiveBotTSpinAndAllSpinsAndAllClear();
    testGarbageQueueAndRoyale99();
    testSaveConfigRoundtrip();
    std::cout << "ALL C++17 SWITCH SEASON 2 CORE TESTS PASSED!\n";
    return 0;
}
