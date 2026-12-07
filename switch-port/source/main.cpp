#include <switch.h>
#include <SDL2/SDL.h>
#include <algorithm>
#include <cmath>
#include <cstdint>

#include "types.hpp"
#include "srs.hpp"
#include "engine.hpp"
#include "bot.hpp"
#include "royale99.hpp"
#include "ranking.hpp"
#include "audio.hpp"
#include "rumble.hpp"
#include "storage.hpp"
#include "renderer.hpp"

using namespace tetrio;

namespace {

constexpr float SOLO_CELL_F = 26.0f;
constexpr float VS_CELL_F = 24.0f;
constexpr float ROYALE_CELL_F = 25.0f;
constexpr int SETTINGS_ROW_COUNT = 34;
constexpr int SETTINGS_VISIBLE_ROWS = 12;

inline float getActiveCellSize(GameMode mode) {
    if (mode == GameMode::VsBot || mode == GameMode::LocalVs2P) return VS_CELL_F;
    if (mode == GameMode::Royale99) return ROYALE_CELL_F;
    return SOLO_CELL_F;
}

constexpr float GRAVITY_PRESETS[8] = {
    0.0f, 0.02f, 0.08f, 0.25f, 0.5f, 1.0f, 5.0f, 20.0f
};

int findNearestGravityIdx(float g) {
    int best = 1;
    float bestDiff = 1e9f;
    for (int i = 0; i < 8; ++i) {
        float d = std::fabs(GRAVITY_PRESETS[i] - g);
        if (d < bestDiff) {
            bestDiff = d;
            best = i;
        }
    }
    return best;
}

uint64_t extractSingleRemappableButton(uint64_t kDown) {
    static constexpr uint64_t kCandidates[16] = {
        HidNpadButton_A, HidNpadButton_B, HidNpadButton_X, HidNpadButton_Y,
        HidNpadButton_L, HidNpadButton_R, HidNpadButton_ZL, HidNpadButton_ZR,
        HidNpadButton_Left, HidNpadButton_Right, HidNpadButton_Up, HidNpadButton_Down,
        HidNpadButton_Minus, HidNpadButton_StickL, HidNpadButton_StickR, HidNpadButton_Plus
    };
    for (uint64_t b : kCandidates) {
        if (kDown & b) return b;
    }
    return 0;
}

struct TouchInputState {
    bool down = false;
    bool justTapped = false;
    int x = 0;
    int y = 0;

    void poll() {
        HidTouchScreenState st{};
        bool touchingNow = (hidGetTouchScreenStates(&st, 1) > 0) && (st.count > 0);
        if (touchingNow) {
            x = std::clamp(static_cast<int>(st.touches[0].x), 0, 1279);
            y = std::clamp(static_cast<int>(st.touches[0].y), 0, 719);
            justTapped = !down;
            down = true;
        } else {
            justTapped = false;
            down = false;
        }
    }
};

struct HandlingState {
    int dir = 0;
    double dasTimerMs = 0.0;
    double arrTimerMs = 0.0;
    double dcdRemainingMs = 0.0;
    double sdfTimerMs = 0.0;
    double accidentalHdLockoutMs = 0.0;
    bool dasCharged = false;
    bool wallHitPlayed = false;
    bool wasOnGround = false;
    bool stickLeftPrev = false;
    bool stickRightPrev = false;
    bool stickDownPrev = false;
    bool inDanger = false;
    bool hyperDanger = false;
    float warningCooldownSec = 0.0f;
    float hyperCooldownSec = 0.0f;
    int lastBlitzBeepSec = -1;
    int lastZenithFloor = 1;
    int lastFatigueStage = 0;

    void reset() {
        dir = 0;
        dasTimerMs = 0.0;
        arrTimerMs = 0.0;
        dcdRemainingMs = 0.0;
        sdfTimerMs = 0.0;
        accidentalHdLockoutMs = 0.0;
        dasCharged = false;
        wallHitPlayed = false;
        wasOnGround = false;
        stickLeftPrev = false;
        stickRightPrev = false;
        stickDownPrev = false;
        inDanger = false;
        hyperDanger = false;
        warningCooldownSec = 0.0f;
        hyperCooldownSec = 0.0f;
        lastBlitzBeepSec = -1;
        lastZenithFloor = 1;
        lastFatigueStage = 0;
    }

    void resetMovementOnly() {
        dir = 0;
        dasTimerMs = 0.0;
        arrTimerMs = 0.0;
        dcdRemainingMs = 0.0;
        sdfTimerMs = 0.0;
        dasCharged = false;
        wallHitPlayed = false;
    }

    void triggerDcdCut(const GameConfig& cfg) {
        if (dasCharged && cfg.dcdMs > 0) {
            dcdRemainingMs = static_cast<double>(cfg.dcdMs);
        }
    }
};

void evaluateDangerZone(const TetrisEngine& engine,
                        BoardVisualFx& fx,
                        HandlingState& handling,
                        AudioManager& audio,
                        int linesCleared) {
    if (engine.mode() == GameMode::Dojo || engine.mode() == GameMode::Zen) {
        handling.inDanger = false;
        handling.hyperDanger = false;
        fx.inDanger = false;
        fx.hyperDanger = false;
        return;
    }
    int maxH = engine.getMaxStackHeight();
    if (maxH >= 17) {
        bool shouldPlay = !handling.hyperDanger || handling.hyperCooldownSec <= 0.0f;
        handling.inDanger = true;
        handling.hyperDanger = true;
        if (shouldPlay) {
            audio.playWarning(true);
            handling.hyperCooldownSec = 4.5f;
        }
    } else if (maxH >= 15) {
        bool shouldPlay = !handling.inDanger || handling.warningCooldownSec <= 0.0f;
        handling.inDanger = true;
        handling.hyperDanger = false;
        if (shouldPlay) {
            audio.playWarning(false);
            handling.warningCooldownSec = 5.0f;
        }
    } else if (handling.inDanger && linesCleared > 0 && maxH < 13) {
        handling.inDanger = false;
        handling.hyperDanger = false;
        audio.playClutch();
        triggerClutchCalloutFx(fx);
    } else if (maxH < 13) {
        handling.inDanger = false;
        handling.hyperDanger = false;
    }
    fx.inDanger = handling.inDanger;
    fx.hyperDanger = handling.hyperDanger;
}

void finalizeMatchAndSave(const TetrisEngine& playerEngine,
                          const Royale99Sim& royale,
                          SaveRecords& rec,
                          const GameConfig& cfg,
                          AudioManager& audio,
                          UiState& ui,
                          bool wonVsMatch) {
    ui.newPersonalBest = false;
    ui.playerWonMatch = wonVsMatch;
    ui.trDelta = 0;
    ui.rankPromoted = false;
    ui.rankDemoted = false;

    const auto& st = playerEngine.stats();
    bool changed = false;

    if (st.allClears > 0) {
        rec.totalAllClears += st.allClears;
        changed = true;
    }

    bool completed = !playerEngine.isTopOut();
    if (playerEngine.mode() == GameMode::Sprint40 && completed && st.lines >= 40) {
        if (rec.bestSprintMs <= 0.0 || st.elapsedMs < rec.bestSprintMs) {
            rec.bestSprintMs = st.elapsedMs;
            ui.newPersonalBest = true;
            changed = true;
        }
    } else if (playerEngine.mode() == GameMode::Blitz && completed) {
        if (st.score > rec.bestBlitzScore) {
            rec.bestBlitzScore = st.score;
            ui.newPersonalBest = true;
            changed = true;
        }
    } else if (playerEngine.mode() == GameMode::VsBot && wonVsMatch) {
        rec.vsBotWins += 1;
        changed = true;
    } else if (playerEngine.mode() == GameMode::Royale99) {
        if (royale.playerPlacement() < rec.bestRoyalePlacement) {
            rec.bestRoyalePlacement = royale.playerPlacement();
            ui.newPersonalBest = true;
            changed = true;
        }
    } else if (playerEngine.mode() == GameMode::ZenithTower) {
        if (st.altitudeM > rec.bestZenithAltitudeM) {
            rec.bestZenithAltitudeM = st.altitudeM;
            rec.bestZenithFloor = std::max(rec.bestZenithFloor, st.zenithFloor);
            ui.newPersonalBest = true;
            changed = true;
        }
    }

    // Evaluate 18-Rank (D..X+) Run Rank & update weighted career TR
    int prevRankIdx = trToRankIndex(rec.careerTr);
    ui.lastRunRank = evaluateRunRank(playerEngine.mode(), completed, st, wonVsMatch,
                                     royale.playerPlacement(), royale.playerKos(), royale.difficulty());
    if (playerEngine.mode() != GameMode::LocalVs2P) {
        int blendedTr = std::clamp(static_cast<int>(std::round(rec.careerTr * 0.74 + ui.lastRunRank.tr * 0.26)), 0, 25000);
        ui.trDelta = blendedTr - rec.careerTr;
        if (blendedTr != rec.careerTr) {
            rec.careerTr = blendedTr;
            changed = true;
        }
        int newRankIdx = trToRankIndex(rec.careerTr);
        if (newRankIdx > prevRankIdx) {
            ui.rankPromoted = true;
            audio.playRankChange(true);
        } else if (newRankIdx < prevRankIdx) {
            ui.rankDemoted = true;
            audio.playRankChange(false);
        }
    }

    if (changed) {
        writeSaveData(cfg, rec);
    }
}

void routeOutgoingAttack(TetrisEngine& targetEngine, int totalOutgoing, int surgeReleased) {
    if (totalOutgoing <= 0) return;
    if (surgeReleased > 0) {
        int surgePortion = std::min(totalOutgoing, surgeReleased);
        int normalPortion = totalOutgoing - surgePortion;
        if (normalPortion > 0) {
            targetEngine.addIncomingGarbage(normalPortion, GARBAGE_TRAVEL_DELAY_MS);
        }
        targetEngine.addIncomingSurge(surgePortion, GARBAGE_TRAVEL_DELAY_MS + 70.0);
    } else {
        targetEngine.addIncomingGarbage(totalOutgoing, GARBAGE_TRAVEL_DELAY_MS);
    }
}

void handleHumanClear(int playerIdx,
                      TetrisEngine& ownEngine,
                      BoardVisualFx& ownFx,
                      TetrisEngine& oppEngine,
                      BoardVisualFx& oppFx,
                      Royale99Sim& royale,
                      HandlingState& handling,
                      AudioManager& audio,
                      SwitchRumble& rumble,
                      const GameConfig& cfg,
                      SaveRecords& rec,
                      UiState& ui,
                      const ClearEvent& ev) {
    float cellF = getActiveCellSize(ownEngine.mode());
    triggerLineClearFx(ownFx, ev, cfg.palette, cellF);

    if (ev.surgeLinesReleased > 0) {
        audio.playSurgeRelease(ev.surgeLinesReleased);
    } else if (ev.b2bBroken) {
        audio.playB2BBreak();
    }
    if (ev.comboBroken) {
        audio.playComboBreak();
    }
    if (ev.linesCleared > 0 || ev.spin != SpinKind::None) {
        audio.playLineClear(ev.linesCleared, ev.spin != SpinKind::None, ev.combo, ev.b2bCount, ev.isAllClear);
        rumble.pulseClear(playerIdx, ev.linesCleared, ev.spin != SpinKind::None, ev.surgeLinesReleased, ev.isAllClear);
    }
    if (ev.attack >= 6 && ev.surgeLinesReleased == 0) {
        audio.playSpikeThunder(ev.attack);
    }
    if (ev.attackCanceled > 0) {
        audio.playGarbageCancel(ev.attackOutgoing > 0);
    }
    if (ev.clutchClear) {
        audio.playClutch();
    }

    if (ev.leveledUp) {
        if (ownEngine.mode() == GameMode::Blitz) {
            audio.playLevelUp();
            ownFx.levelUpNumber = ownEngine.stats().level;
            triggerBannerFx(ownFx, "LEVEL UP", "BLITZ LEVEL " + std::to_string(ownEngine.stats().level), 1.35f);
        } else if (ownEngine.mode() == GameMode::ZenithTower && ev.floorReached > 0) {
            handling.lastZenithFloor = ev.floorReached;
            audio.playZenithFloorUp();
            triggerBannerFx(ownFx, "FLOOR " + std::to_string(ev.floorReached),
                            getZenithFloorName(ev.floorReached), 1.65f);
        }
    }

    if (cfg.finesseFaultSfx && ev.finesseFault && ownEngine.mode() != GameMode::Dojo) {
        audio.playFinesseFault();
    }
    if (ev.garbageReceived > 0) {
        audio.playGarbageRise();
        rumble.pulseGarbageRise(playerIdx, ev.garbageReceived);
    }

    evaluateDangerZone(ownEngine, ownFx, handling, audio, ev.linesCleared);

    // Route outgoing attack to Bot, Player 2, or Mode 99 CPUs (with 20F Travel Delay + Attack Beams!)
    if (ev.attackOutgoing > 0) {
        if (ownEngine.mode() == GameMode::VsBot || ownEngine.mode() == GameMode::LocalVs2P) {
            routeOutgoingAttack(oppEngine, ev.attackOutgoing, ev.surgeLinesReleased);
            audio.playDamageAlert();
            if (playerIdx == 0) {
                triggerAttackBeamFx(ownFx, 306.0f, 340.0f, 848.0f, 480.0f, ev.attackOutgoing, ev.surgeLinesReleased > 0);
            } else {
                triggerAttackBeamFx(ownFx, 974.0f, 340.0f, 180.0f, 480.0f, ev.attackOutgoing, ev.surgeLinesReleased > 0);
            }
        } else if (ownEngine.mode() == GameMode::Royale99) {
            float targetX = (ev.attackOutgoing % 2 == 0) ? 160.0f : 1120.0f;
            triggerAttackBeamFx(ownFx, 640.0f, 330.0f, targetX, 300.0f, ev.attackOutgoing, ev.surgeLinesReleased > 0);
            int kos = royale.applyPlayerAttack(ev.attackOutgoing);
            if (kos > 0) audio.playKO();
            if (royale.isFinished() && royale.playerPlacement() == 1) {
                rumble.stopAll();
                finalizeMatchAndSave(ownEngine, royale, rec, cfg, audio, ui, true);
                ui.resultSlideElapsed = 0.0f;
                audio.playResultsSequence(true, ui.newPersonalBest);
                ui.screen = AppScreen::Result;
                return;
            }
        }
    }

    if (ownEngine.mode() == GameMode::Dojo && ownEngine.dojoDrillCompleted()) {
        uint32_t bit = (1u << (ownEngine.dojoIndex() % 31));
        if ((rec.dojoMasteredMask & bit) == 0) {
            rec.dojoMasteredMask |= bit;
            writeSaveData(cfg, rec);
        }
        audio.playComplete();
    }

    if (ownEngine.isFinished()) {
        if (ownEngine.mode() == GameMode::Royale99 && ownEngine.isTopOut()) {
            royale.markPlayerEliminated();
        }
        // In Local 2P, if playerIdx==0 tops out, P2 won (playerWonMatch=false); if playerIdx==1 tops out, P1 won (playerWonMatch=true)!
        bool p1Won = (ownEngine.mode() == GameMode::LocalVs2P) ? (playerIdx == 1) : false;
        const TetrisEngine& rankRef = (playerIdx == 0) ? ownEngine : oppEngine;
        finalizeMatchAndSave(rankRef, royale, rec, cfg, audio, ui, p1Won);
        if (ownEngine.isTopOut()) {
            triggerTopOutExplosion(ownFx, ownEngine, cellF);
            audio.playTopOutExplosion();
            rumble.pulseTopOut(playerIdx);
            ui.screen = AppScreen::Dying;
        } else {
            rumble.stopAll();
            ui.resultSlideElapsed = 0.0f;
            audio.playResultsSequence(true, ui.newPersonalBest);
            ui.screen = AppScreen::Result;
        }
    } else {
        (void)oppFx;
    }
}

void applyIrsIhsForHuman(TetrisEngine& engine,
                         HandlingState& handling,
                         AudioManager& audio,
                         const GameConfig& cfg,
                         u64 heldButtons) {
    u64 holdMask = (engine.mode() == GameMode::Dojo || engine.mode() == GameMode::Royale99)
        ? (cfg.bindings.hold & ~(HidNpadButton_ZL | HidNpadButton_ZR))
        : cfg.bindings.hold;
    if (holdMask == 0) holdMask = HidNpadButton_L | HidNpadButton_R;
    holdMask |= HidNpadButton_AnySL;

    bool holdHeld   = (heldButtons & holdMask) != 0;
    bool cwHeld     = (heldButtons & cfg.bindings.rotateCW) != 0;
    bool ccwHeld    = (heldButtons & cfg.bindings.rotateCCW) != 0;
    bool rot180Held = (heldButtons & (cfg.bindings.rotate180 | HidNpadButton_AnySR)) != 0;

    bool ihsTriggered = false;
    bool irsTriggered = false;
    engine.applyIrsIhs(holdHeld, cwHeld, ccwHeld, rot180Held, ihsTriggered, irsTriggered);
    if (ihsTriggered) audio.playIhs();
    if (irsTriggered) audio.playIrs();
    handling.triggerDcdCut(cfg);
}

// Shared Season 2 TETR.IO Handling & Gravity step for Player 1 and Player 2!
void stepHumanPlayer(int playerIdx,
                     PadState& pad,
                     u64 kDown,
                     u64 kHeld,
                     double dtMs,
                     float dtSec,
                     TetrisEngine& ownEngine,
                     BoardVisualFx& ownFx,
                     TetrisEngine& oppEngine,
                     BoardVisualFx& oppFx,
                     Royale99Sim& royale,
                     HandlingState& handling,
                     AudioManager& audio,
                     SwitchRumble& rumble,
                     const GameConfig& cfg,
                     SaveRecords& rec,
                     UiState& ui) {
    if (ui.screen != AppScreen::Playing) return;

    if (handling.warningCooldownSec > 0.0f) handling.warningCooldownSec = std::max(0.0f, handling.warningCooldownSec - dtSec);
    if (handling.hyperCooldownSec > 0.0f) handling.hyperCooldownSec = std::max(0.0f, handling.hyperCooldownSec - dtSec);
    if (handling.accidentalHdLockoutMs > 0.0) handling.accidentalHdLockoutMs = std::max(0.0, handling.accidentalHdLockoutMs - dtMs);
    if (handling.dcdRemainingMs > 0.0) handling.dcdRemainingMs = std::max(0.0, handling.dcdRemainingMs - dtMs);

    // Optional Left Analog Stick with strict angular cone (prevents accidental diagonal drops!)
    bool stickLeftDown = false, stickRightDown = false, stickLeftHeld = false, stickRightHeld = false;
    bool stickSoftDown = false, stickSoftHeld = false;
    if (cfg.stickGameplay) {
        HidAnalogStickState st = padGetStickPos(&pad, 0);
        const int ax = std::abs(st.x);
        const int ay = std::abs(st.y);
        stickLeftHeld  = (st.x < -15500) && (ax * 10 > ay * 13);
        stickRightHeld = (st.x >  15500) && (ax * 10 > ay * 13);
        stickSoftHeld  = (st.y < -17500) && (ay * 10 > ax * 12);

        stickLeftDown  = stickLeftHeld && !handling.stickLeftPrev;
        stickRightDown = stickRightHeld && !handling.stickRightPrev;
        stickSoftDown  = stickSoftHeld && !handling.stickDownPrev;

        handling.stickLeftPrev  = stickLeftHeld;
        handling.stickRightPrev = stickRightHeld;
        handling.stickDownPrev  = stickSoftHeld;
    } else {
        handling.stickLeftPrev = handling.stickRightPrev = handling.stickDownPrev = false;
    }

    // Hold Piece (also supports lone Joy-Con SL)
    u64 holdMask = (ownEngine.mode() == GameMode::Dojo || ownEngine.mode() == GameMode::Royale99)
        ? (cfg.bindings.hold & ~(HidNpadButton_ZL | HidNpadButton_ZR))
        : cfg.bindings.hold;
    if (holdMask == 0) holdMask = HidNpadButton_L | HidNpadButton_R;
    holdMask |= HidNpadButton_AnySL;

    if (kDown & holdMask) {
        ownEngine.registerInputKey();
        if (ownEngine.holdPiece()) {
            audio.playHold();
            handling.triggerDcdCut(cfg);
            handling.wallHitPlayed = false;
        }
    }

    // Rotations (CW / CCW / 180° SRS+ + lone Joy-Con SR for 180°) with DCD cut!
    if (kDown & cfg.bindings.rotateCW) {
        ownEngine.registerInputKey();
        auto r = ownEngine.rotate(RotationDir::CW);
        if (r.rotated) {
            handling.triggerDcdCut(cfg);
            audio.playRotate(false, r.isSpinSlot);
            if (r.isSpinSlot) {
                triggerSpinSlotFx(ownFx);
                rumble.pulseSpinSlot(playerIdx);
            }
        }
    }
    if (kDown & cfg.bindings.rotateCCW) {
        ownEngine.registerInputKey();
        auto r = ownEngine.rotate(RotationDir::CCW);
        if (r.rotated) {
            handling.triggerDcdCut(cfg);
            audio.playRotate(false, r.isSpinSlot);
            if (r.isSpinSlot) {
                triggerSpinSlotFx(ownFx);
                rumble.pulseSpinSlot(playerIdx);
            }
        }
    }
    if (kDown & (cfg.bindings.rotate180 | HidNpadButton_AnySR)) {
        ownEngine.registerInputKey();
        auto r = ownEngine.rotate(RotationDir::Rot180);
        if (r.rotated) {
            handling.triggerDcdCut(cfg);
            audio.playRotate(true, r.isSpinSlot);
            if (r.isSpinSlot) {
                triggerSpinSlotFx(ownFx);
                rumble.pulseSpinSlot(playerIdx);
            }
        }
    }

    // Horizontal Movement with Official TETR.IO Precision DAS / ARR / DCD (1st auto-repeat fires AT DAS!)
    const bool leftDown  = ((kDown & cfg.bindings.moveLeft) != 0) || stickLeftDown;
    const bool rightDown = ((kDown & cfg.bindings.moveRight) != 0) || stickRightDown;
    const bool leftHeld  = ((kHeld & cfg.bindings.moveLeft) != 0) || stickLeftHeld;
    const bool rightHeld = ((kHeld & cfg.bindings.moveRight) != 0) || stickRightHeld;

    auto onFreshDirectionTap = [&](int newDir) {
        ownEngine.registerInputKey();
        bool changedDir = (handling.dir != 0 && handling.dir != newDir);
        handling.dir = newDir;
        if (cfg.cancelDasOnDirChange || !changedDir) {
            handling.dasTimerMs = 0.0;
            handling.dasCharged = false;
            handling.arrTimerMs = 0.0;
        }
        handling.dcdRemainingMs = 0.0;
        handling.wallHitPlayed = false;
        if (ownEngine.moveHorizontal(newDir)) {
            audio.playMove();
        } else {
            triggerWallBumpFx(ownFx, newDir);
            audio.playWallHit();
            handling.wallHitPlayed = true;
        }
    };

    if (leftDown) {
        onFreshDirectionTap(-1);
    } else if (rightDown) {
        onFreshDirectionTap(1);
    }

    if (handling.dir == -1 && !leftHeld) {
        handling.dir = rightHeld ? 1 : 0;
        if (handling.dir == 0 || cfg.cancelDasOnDirChange) {
            handling.dasTimerMs = 0.0;
            handling.dasCharged = false;
            handling.arrTimerMs = 0.0;
        }
        handling.wallHitPlayed = false;
    } else if (handling.dir == 1 && !rightHeld) {
        handling.dir = leftHeld ? -1 : 0;
        if (handling.dir == 0 || cfg.cancelDasOnDirChange) {
            handling.dasTimerMs = 0.0;
            handling.dasCharged = false;
            handling.arrTimerMs = 0.0;
        }
        handling.wallHitPlayed = false;
    }

    if (handling.dir != 0) {
        handling.dasTimerMs += dtMs;
        if (!handling.dasCharged && handling.dasTimerMs >= static_cast<double>(cfg.dasMs)) {
            handling.dasCharged = true;
            // Official TETR.IO: first auto-repeat step triggers immediately at DAS (not DAS + ARR)!
            double excessMs = handling.dasTimerMs - static_cast<double>(cfg.dasMs);
            handling.arrTimerMs = static_cast<double>(cfg.arrMs) + excessMs;
        } else if (handling.dasCharged && handling.dcdRemainingMs <= 0.0) {
            handling.arrTimerMs += dtMs;
        }

        if (handling.dasCharged && handling.dcdRemainingMs <= 0.0) {
            if (cfg.arrMs == 0) {
                int moved = ownEngine.moveToWall(handling.dir);
                if (moved > 0) audio.playMove();
                if (!handling.wallHitPlayed) {
                    triggerWallBumpFx(ownFx, handling.dir);
                    audio.playWallHit();
                    handling.wallHitPlayed = true;
                }
            } else {
                double arrStep = static_cast<double>(cfg.arrMs);
                while (handling.arrTimerMs >= arrStep) {
                    handling.arrTimerMs -= arrStep;
                    if (ownEngine.moveHorizontal(handling.dir)) {
                        audio.playMove();
                    } else {
                        if (!handling.wallHitPlayed) {
                            triggerWallBumpFx(ownFx, handling.dir);
                            audio.playWallHit();
                            handling.wallHitPlayed = true;
                        }
                        handling.arrTimerMs = 0.0;
                        break;
                    }
                }
            }
        }
    }

    // Soft Drop (SDF 5x..40x + Infinity 20G)
    if ((kDown & cfg.bindings.softDrop) || stickSoftDown) {
        ownEngine.registerInputKey();
    }
    if ((kHeld & cfg.bindings.softDrop) || stickSoftHeld) {
        if (cfg.sdf >= 41) {
            int dropped = ownEngine.softDropInstant();
            if (dropped > 0) {
                audio.playSoftDrop();
                triggerSoftDropBumpFx(ownFx, 62.0f);
            }
        } else {
            float baseG = std::max(0.05f, ownEngine.getEffectiveGravity(cfg.gravityG));
            double sdCellsPerFrame = static_cast<double>(baseG) * static_cast<double>(cfg.sdf);
            handling.sdfTimerMs += sdCellsPerFrame * (dtMs / (1000.0 / 60.0));
            bool steppedAny = false;
            while (handling.sdfTimerMs >= 1.0) {
                handling.sdfTimerMs -= 1.0;
                if (ownEngine.softDropStep()) {
                    steppedAny = true;
                } else {
                    handling.sdfTimerMs = 0.0;
                    break;
                }
            }
            if (steppedAny) {
                audio.playSoftDrop();
                if (ownEngine.isOnGround()) {
                    triggerSoftDropBumpFx(ownFx, 42.0f);
                }
            }
        }
    } else {
        handling.sdfTimerMs = 0.0;
    }

    // Hard Drop (with Official TETR.IO Prevent Accidental Hard Drops window!)
    if ((kDown & cfg.bindings.hardDrop) && handling.accidentalHdLockoutMs <= 0.0) {
        ownEngine.registerInputKey();
        HardDropResult drop = ownEngine.hardDrop();
        audio.playHardDrop();
        rumble.pulseHardDrop(playerIdx);
        triggerHardDropFx(ownFx, drop, cfg.palette, getActiveCellSize(ownEngine.mode()));
        handleHumanClear(playerIdx, ownEngine, ownFx, oppEngine, oppFx, royale,
                         handling, audio, rumble, cfg, rec, ui, drop.clearEvent);
        if (ui.screen == AppScreen::Playing) {
            applyIrsIhsForHuman(ownEngine, handling, audio, cfg, kHeld);
            handling.wasOnGround = ownEngine.isOnGround();
            handling.wallHitPlayed = false;
        }
    }

    // Advance Gravity / Lock Delay / Garbage Travel / Blitz & Zenith Timers
    if (ui.screen == AppScreen::Playing) {
        bool autoLocked = false;
        ClearEvent autoClear{};
        ownEngine.advanceTime(dtMs, cfg.gravityG, autoLocked, autoClear);

        // Check passive Zenith Tower Floor-Up or Fatigue transitions during advanceTime
        if (ownEngine.mode() == GameMode::ZenithTower) {
            int curFloor = ownEngine.stats().zenithFloor;
            if (curFloor > handling.lastZenithFloor) {
                handling.lastZenithFloor = curFloor;
                audio.playZenithFloorUp();
                triggerBannerFx(ownFx, "FLOOR " + std::to_string(curFloor), getZenithFloorName(curFloor), 1.65f);
            }
            int curFatigue = ownEngine.stats().fatigueStage;
            if (curFatigue > handling.lastFatigueStage) {
                handling.lastFatigueStage = curFatigue;
                audio.playWarning(true);
                rumble.pulseGarbageRise(playerIdx, 4);
                triggerBannerFx(ownFx, "FATIGUE!", "PERMANENT TOWER PRESSURE INCREASED", 1.80f);
            }
        }

        if (autoLocked) {
            if (cfg.preventAccidentalHardDrop) {
                handling.accidentalHdLockoutMs = ACCIDENTAL_HD_WINDOW_MS;
            }
            audio.playPieceLock();
            triggerLockFlashFx(ownFx, autoClear.lockedCells);
            triggerSoftDropBumpFx(ownFx, 130.0f);
            handleHumanClear(playerIdx, ownEngine, ownFx, oppEngine, oppFx, royale,
                             handling, audio, rumble, cfg, rec, ui, autoClear);
            if (ui.screen == AppScreen::Playing) {
                applyIrsIhsForHuman(ownEngine, handling, audio, cfg, kHeld);
                handling.wasOnGround = ownEngine.isOnGround();
                handling.wallHitPlayed = false;
            }
        } else if (ownEngine.isFinished()) {
            if (ownEngine.isTopOut()) {
                if (ownEngine.mode() == GameMode::Royale99) royale.markPlayerEliminated();
                bool p1Won = (ownEngine.mode() == GameMode::LocalVs2P) ? (playerIdx == 1) : false;
                finalizeMatchAndSave((playerIdx == 0) ? ownEngine : oppEngine, royale, rec, cfg, audio, ui, p1Won);
                triggerTopOutExplosion(ownFx, ownEngine, getActiveCellSize(ownEngine.mode()));
                audio.playTopOutExplosion();
                rumble.pulseTopOut(playerIdx);
                ui.screen = AppScreen::Dying;
            } else {
                rumble.stopAll();
                finalizeMatchAndSave(ownEngine, royale, rec, cfg, audio, ui, false);
                ui.resultSlideElapsed = 0.0f;
                audio.playResultsSequence(true, ui.newPersonalBest);
                ui.screen = AppScreen::Result;
            }
        } else {
            bool onGroundNow = ownEngine.isOnGround();
            if (onGroundNow && !handling.wasOnGround) {
                audio.playFloorHit();
            }
            handling.wasOnGround = onGroundNow;

            if (ownEngine.mode() == GameMode::Blitz) {
                int secLeft = static_cast<int>(std::ceil(ownEngine.stats().timeRemainingMs / 1000.0));
                if (secLeft >= 1 && secLeft <= 10 && secLeft != handling.lastBlitzBeepSec) {
                    handling.lastBlitzBeepSec = secLeft;
                    audio.playTimerTick(secLeft <= 3);
                }
            }
        }
    }
}

} // namespace

int main(int argc, char** argv) {
    (void)argc;
    (void)argv;

    // 0. Mount embedded RomFS (official .ogg SFX bundled 100% offline inside .nro)
    bool romfsMounted = R_SUCCEEDED(romfsInit());

    // 1. Modern libnx Input: 2 Controllers (Handheld + Pro + Dual/Single Horizontal Joy-Con) + Touch + HD Rumble!
    padConfigureInput(2, HidNpadStyleSet_NpadStandard);
    hidSetNpadJoyHoldType(HidNpadJoyHoldType_Horizontal);
    hidInitializeTouchScreen();

    PadState padP1{};
    PadState padP2{};
    padInitializeDefault(&padP1);
    padInitialize(&padP2, HidNpadIdType_No2);

    // 2. Load persistent settings & records from sdmc:/switch/tetrio-nx/save.cfg
    GameConfig cfg{};
    SaveRecords rec{};
    loadSaveData(cfg, rec);

    // 3. Initialize Switch HD Rumble
    SwitchRumble rumble;
    rumble.init();
    rumble.setIntensity(cfg.rumbleIntensity);

    // 4. Initialize SDL2 Video + Switch Shared Font Renderer
    SwitchRenderer renderer;
    if (!renderer.init()) {
        rumble.stopAll();
        renderer.shutdown();
        if (romfsMounted) romfsExit();
        return 1;
    }

    // 5. Initialize 100% Offline SDL2_mixer (Local SD Card Music + RomFS / Procedural PCM SFX)
    AudioManager audio;
    audio.setSfxVolume(cfg.sfxVolume);
    audio.setMusicVolume(cfg.musicVolume);
    audio.setMusicEnabled(cfg.musicEnabled);
    audio.setShuffle(cfg.musicShuffle);
    audio.init(MUSIC_DIR_PATH);

    // 6. Core Engines (Player 1, Bot / Player 2, Mode 99)
    TetrisEngine playerEngine;
    TetrisEngine botEngine;
    BoardVisualFx playerFx{};
    BoardVisualFx botFx{};
    Royale99Sim royale;
    HandlingState handlingP1{};
    HandlingState handlingP2{};
    TouchInputState touch{};
    UiState ui{};
    double botMoveTimerMs = 0.0;

    auto syncEngineMechanics = [&]() {
        playerEngine.setMechanicsConfig(cfg.spinRule, cfg.b2bCharging, cfg.stride7Bag, cfg.zenithMods);
        playerEngine.setZenConfig(cfg.zen);
        botEngine.setMechanicsConfig(cfg.spinRule, cfg.b2bCharging, cfg.stride7Bag, 0);
    };
    syncEngineMechanics();

    auto startRun = [&](GameMode mode, int dojoIdx = 0) {
        syncEngineMechanics();
        uint32_t seed = static_cast<uint32_t>(SDL_GetPerformanceCounter() & 0xFFFFFFFFu);
        playerEngine.reset(mode, seed, dojoIdx);
        playerFx = BoardVisualFx{};
        botFx = BoardVisualFx{};
        playerFx.boardAppearProgress = 0.0f;
        botFx.boardAppearProgress = 0.0f;
        handlingP1.reset();
        handlingP2.reset();
        rumble.stopAll();
        ui.newPersonalBest = false;
        ui.playerWonMatch = false;
        ui.trDelta = 0;
        ui.rankPromoted = false;
        ui.rankDemoted = false;
        ui.botLastAction.clear();
        ui.countdownTimerSec = 0.0f;
        ui.countdownLastStep = 3;
        ui.goFlashTimerSec = 0.0f;
        ui.resultSlideElapsed = 0.0f;
        botMoveTimerMs = 450.0;

        if (mode == GameMode::VsBot) {
            botEngine.reset(GameMode::VsBot, seed ^ 0x5A5A1337u, 0);
        } else if (mode == GameMode::LocalVs2P) {
            // Fair competitive 1v1: identical 7-bag seed for both local players!
            botEngine.reset(GameMode::LocalVs2P, seed, 0);
        } else if (mode == GameMode::Royale99) {
            royale.reset(cfg.royaleDifficulty, seed ^ 0x99991234u);
        }
        ui.screen = AppScreen::Countdown;
        audio.playBoardAppear();
        audio.playCountdownStep(3);
    };

    const double perfFreq = static_cast<double>(SDL_GetPerformanceFrequency());
    uint64_t lastCounter = SDL_GetPerformanceCounter();
    float animTimeSec = 0.0f;
    bool running = true;

    while (appletMainLoop() && running) {
        SDL_Event sdlEv;
        while (SDL_PollEvent(&sdlEv)) {
            if (sdlEv.type == SDL_QUIT) running = false;
        }

        renderer.syncOperationMode();
        // Sync RomFS/SD music zone automatically by game area (Menu, Calm for Zen/Dojo, Zenith, Battle)
        MusicZone desiredZone = MusicZone::Menu;
        if (ui.screen == AppScreen::Playing || ui.screen == AppScreen::Countdown || ui.screen == AppScreen::Paused) {
            GameMode gm = playerEngine.mode();
            if (gm == GameMode::Zen || gm == GameMode::Dojo) desiredZone = MusicZone::Calm;
            else if (gm == GameMode::ZenithTower) desiredZone = MusicZone::Zenith;
            else desiredZone = MusicZone::Battle;
        }
        audio.setMusicZone(desiredZone);
        audio.update();

        // Poll Player 1, Player 2, and Handheld Touch Screen
        padUpdate(&padP1);
        padUpdate(&padP2);
        touch.poll();

        const u64 kDown = padGetButtonsDown(&padP1);
        const u64 kHeld = padGetButtons(&padP1);
        const u64 kDownP2 = padGetButtonsDown(&padP2);
        const u64 kHeldP2 = padGetButtons(&padP2);
        const u64 menuDown = kDown | kDownP2;

        uint64_t nowCounter = SDL_GetPerformanceCounter();
        double dtMs = (static_cast<double>(nowCounter - lastCounter) * 1000.0) / perfFreq;
        lastCounter = nowCounter;
        dtMs = std::clamp(dtMs, 0.1, 50.0);
        float dtSec = static_cast<float>(dtMs / 1000.0);
        animTimeSec += dtSec;
        rumble.update(dtSec);

        const bool navUp    = (menuDown & (HidNpadButton_Up | HidNpadButton_StickLUp)) != 0;
        const bool navDown  = (menuDown & (HidNpadButton_Down | HidNpadButton_StickLDown)) != 0;
        const bool navLeft  = (menuDown & (HidNpadButton_Left | HidNpadButton_StickLLeft)) != 0;
        const bool navRight = (menuDown & (HidNpadButton_Right | HidNpadButton_StickLRight)) != 0;

        // ====================================================================
        // SCREEN: TITLE MENU (HOME / MULTIPLAYER / SOLO + CAPACITIVE TOUCH!)
        // ====================================================================
        if (ui.screen == AppScreen::Title) {
            const int itemCount = (ui.titleView == TitleSubView::Home) ? 4
                                : (ui.titleView == TitleSubView::Multiplayer) ? 3 : 5;
            if (ui.titleCursor >= itemCount) ui.titleCursor = 0;

            bool confirmTriggered = (menuDown & HidNpadButton_A) != 0;

            // Touch Screen interaction on Handheld Title Screen (1280x720 1:1 logical coords)
            if (touch.justTapped) {
                if (ui.titleView != TitleSubView::Home && touch.x >= 28 && touch.x <= 158 && touch.y >= 76 && touch.y <= 112) {
                    ui.titleView = TitleSubView::Home;
                    ui.titleCursor = 0;
                    audio.playMenuBack();
                } else if (touch.x >= 678 && touch.x <= 1254 && touch.y >= 578 && touch.y <= 650) {
                    if (touch.x < 870) {
                        audio.nextTrack();
                        audio.playMenuMove();
                    } else if (touch.x < 1060) {
                        cfg.musicShuffle = !cfg.musicShuffle;
                        audio.setShuffle(cfg.musicShuffle);
                        writeSaveData(cfg, rec);
                        audio.playMenuConfirm();
                    } else {
                        cfg.musicEnabled = !cfg.musicEnabled;
                        audio.setMusicEnabled(cfg.musicEnabled);
                        writeSaveData(cfg, rec);
                        audio.playMenuConfirm();
                    }
                } else if (touch.y >= 668 && touch.x >= 880 && touch.x < 1090) {
                    ui.settingsReturnScreen = AppScreen::Title;
                    ui.screen = AppScreen::Settings;
                    audio.playMenuConfirm();
                } else if (touch.x >= 186) {
                    if (ui.titleView == TitleSubView::Home) {
                        for (int i = 0; i < 4; ++i) {
                            int ry = 144 + i * 100;
                            if (touch.y >= ry && touch.y <= ry + 84) {
                                ui.titleCursor = i;
                                confirmTriggered = true;
                            }
                        }
                    } else if (ui.titleView == TitleSubView::Multiplayer) {
                        if (touch.y >= 126 && touch.y <= 202) { ui.titleCursor = 0; confirmTriggered = true; }
                        else if (touch.y >= 206 && touch.y <= 244 && touch.x >= 560) {
                            int di = std::clamp((touch.x - 560) / 116, 0, 4);
                            cfg.royaleDifficulty = static_cast<RoyaleDifficulty>(di);
                            writeSaveData(cfg, rec);
                            audio.playMenuMove();
                        } else if (touch.y >= 258 && touch.y <= 334) { ui.titleCursor = 1; confirmTriggered = true; }
                        else if (touch.y >= 338 && touch.y <= 376 && touch.x >= 560) {
                            int bi = std::clamp((touch.x - 560) / 144, 0, 3);
                            cfg.botDifficulty = static_cast<BotDifficulty>(bi);
                            writeSaveData(cfg, rec);
                            audio.playMenuMove();
                        } else if (touch.y >= 392 && touch.y <= 474) { ui.titleCursor = 2; confirmTriggered = true; }
                    } else {
                        if (touch.y >= 124 && touch.y <= 194) { ui.titleCursor = 0; confirmTriggered = true; }
                        else if (touch.y >= 196 && touch.y <= 232 && touch.x >= 420) {
                            int mi = std::clamp((touch.x - 420) / 104, 0, 7);
                            ui.zenithModCursor = mi;
                            cfg.zenithMods ^= static_cast<uint16_t>(1u << mi);
                            writeSaveData(cfg, rec);
                            audio.playMenuConfirm();
                        } else {
                            for (int i = 1; i < 5; ++i) {
                                int ry = 240 + (i - 1) * 82;
                                if (touch.y >= ry && touch.y <= ry + 72) {
                                    ui.titleCursor = i;
                                    confirmTriggered = true;
                                }
                            }
                        }
                    }
                }
            }

            if (navUp) {
                ui.titleCursor = (ui.titleCursor + itemCount - 1) % itemCount;
                audio.playMenuMove();
            } else if (navDown) {
                ui.titleCursor = (ui.titleCursor + 1) % itemCount;
                audio.playMenuMove();
            } else if ((navLeft || navRight) && ui.titleView == TitleSubView::Multiplayer) {
                int delta = navRight ? 1 : -1;
                if (ui.titleCursor == 0) {
                    int next = (static_cast<int>(cfg.royaleDifficulty) + 5 + delta) % 5;
                    cfg.royaleDifficulty = static_cast<RoyaleDifficulty>(next);
                    writeSaveData(cfg, rec);
                    audio.playMenuMove();
                } else if (ui.titleCursor == 1) {
                    int next = (static_cast<int>(cfg.botDifficulty) + 4 + delta) % 4;
                    cfg.botDifficulty = static_cast<BotDifficulty>(next);
                    writeSaveData(cfg, rec);
                    audio.playMenuMove();
                }
            } else if ((navLeft || navRight) && ui.titleView == TitleSubView::Solo && ui.titleCursor == 0) {
                int delta = navRight ? 1 : -1;
                ui.zenithModCursor = (ui.zenithModCursor + 8 + delta) % 8;
                audio.playMenuMove();
            } else if ((menuDown & (HidNpadButton_ZL | HidNpadButton_ZR)) &&
                       ui.titleView == TitleSubView::Solo && ui.titleCursor == 0) {
                cfg.zenithMods ^= static_cast<uint16_t>(1u << ui.zenithModCursor);
                writeSaveData(cfg, rec);
                audio.playMenuConfirm();
            } else if (menuDown & HidNpadButton_B) {
                if (ui.titleView != TitleSubView::Home) {
                    ui.titleView = TitleSubView::Home;
                    ui.titleCursor = 0;
                    audio.playMenuBack();
                }
            } else if (menuDown & HidNpadButton_L) {
                audio.prevTrack();
                audio.playMenuMove();
            } else if (menuDown & HidNpadButton_R) {
                audio.nextTrack();
                audio.playMenuMove();
            } else if (menuDown & HidNpadButton_X) {
                cfg.musicShuffle = !cfg.musicShuffle;
                audio.setShuffle(cfg.musicShuffle);
                writeSaveData(cfg, rec);
                audio.playMenuConfirm();
            } else if (menuDown & HidNpadButton_Y) {
                cfg.musicEnabled = !cfg.musicEnabled;
                audio.setMusicEnabled(cfg.musicEnabled);
                writeSaveData(cfg, rec);
                audio.playMenuConfirm();
            } else if (menuDown & HidNpadButton_Plus) {
                ui.settingsReturnScreen = AppScreen::Title;
                ui.screen = AppScreen::Settings;
                audio.playMenuConfirm();
            } else if (menuDown & HidNpadButton_Minus) {
                running = false;
            } else if (confirmTriggered) {
                audio.playMenuConfirm();
                if (ui.titleView == TitleSubView::Home) {
                    switch (ui.titleCursor) {
                        case 0:
                            ui.titleView = TitleSubView::Multiplayer;
                            ui.titleCursor = 0;
                            break;
                        case 1:
                            ui.titleView = TitleSubView::Solo;
                            ui.titleCursor = 0;
                            break;
                        case 2:
                            startRun(GameMode::Dojo, 0);
                            break;
                        case 3:
                            ui.settingsReturnScreen = AppScreen::Title;
                            ui.screen = AppScreen::Settings;
                            break;
                    }
                } else if (ui.titleView == TitleSubView::Multiplayer) {
                    if (ui.titleCursor == 0) startRun(GameMode::Royale99);
                    else if (ui.titleCursor == 1) startRun(GameMode::VsBot);
                    else startRun(GameMode::LocalVs2P);
                } else {
                    switch (ui.titleCursor) {
                        case 0: startRun(GameMode::ZenithTower); break;
                        case 1: startRun(GameMode::Sprint40); break;
                        case 2: startRun(GameMode::Blitz); break;
                        case 3: startRun(GameMode::Zen); break;
                        case 4: startRun(GameMode::AllClear); break;
                    }
                }
            }
        }
        // ====================================================================
        // SCREEN: PAUSE OVERLAY (WITH TOUCH + QUICK LOCAL MUSIC & VOLUMES)
        // ====================================================================
        else if (ui.screen == AppScreen::Paused) {
            bool pauseActivate = (menuDown & HidNpadButton_A) != 0;

            if (touch.down && touch.x >= 344 && touch.x <= 936) {
                for (int i = 0; i < 9; ++i) {
                    int ry = 166 + i * 46;
                    if (touch.y >= ry && touch.y <= ry + 40) {
                        ui.pauseCursor = i;
                        if ((i == 4 || i == 5) && touch.x >= 690 && touch.x <= 840) {
                            int pct = std::clamp(((touch.x - 690) * 100) / 150, 0, 100);
                            if (i == 4 && pct != cfg.musicVolume) {
                                cfg.musicVolume = pct;
                                audio.setMusicVolume(cfg.musicVolume);
                            } else if (i == 5 && pct != cfg.sfxVolume) {
                                cfg.sfxVolume = pct;
                                audio.setSfxVolume(cfg.sfxVolume);
                                audio.playVolBlip();
                            }
                        } else if (touch.justTapped) {
                            pauseActivate = true;
                        }
                    }
                }
            }

            if (navUp) {
                ui.pauseCursor = (ui.pauseCursor + 8) % 9;
                audio.playMenuMove();
            } else if (navDown) {
                ui.pauseCursor = (ui.pauseCursor + 1) % 9;
                audio.playMenuMove();
            } else if (navLeft || navRight) {
                int delta = navRight ? 1 : -1;
                if (ui.pauseCursor == 2) {
                    if (delta > 0) audio.nextTrack(); else audio.prevTrack();
                    audio.playMenuMove();
                } else if (ui.pauseCursor == 3) {
                    cfg.musicShuffle = !cfg.musicShuffle;
                    audio.setShuffle(cfg.musicShuffle);
                    writeSaveData(cfg, rec);
                    audio.playMenuMove();
                } else if (ui.pauseCursor == 4) {
                    cfg.musicVolume = std::clamp(cfg.musicVolume + delta * 5, 0, 100);
                    audio.setMusicVolume(cfg.musicVolume);
                    writeSaveData(cfg, rec);
                    audio.playMenuMove();
                } else if (ui.pauseCursor == 5) {
                    cfg.sfxVolume = std::clamp(cfg.sfxVolume + delta * 5, 0, 100);
                    audio.setSfxVolume(cfg.sfxVolume);
                    writeSaveData(cfg, rec);
                    audio.playVolBlip();
                }
            } else if (menuDown & (HidNpadButton_B | cfg.bindings.pause)) {
                writeSaveData(cfg, rec);
                ui.screen = AppScreen::Playing;
                handlingP1.resetMovementOnly();
                handlingP2.resetMovementOnly();
                audio.playPauseContinue();
            } else if (pauseActivate) {
                switch (ui.pauseCursor) {
                    case 0:
                        audio.playPauseContinue();
                        ui.screen = AppScreen::Playing;
                        handlingP1.resetMovementOnly();
                        handlingP2.resetMovementOnly();
                        break;
                    case 1:
                        audio.playPauseRetry();
                        startRun(playerEngine.mode(), playerEngine.dojoIndex());
                        break;
                    case 2:
                        audio.playMenuConfirm();
                        audio.nextTrack();
                        break;
                    case 3:
                        audio.playMenuConfirm();
                        cfg.musicShuffle = !cfg.musicShuffle;
                        audio.setShuffle(cfg.musicShuffle);
                        writeSaveData(cfg, rec);
                        break;
                    case 6:
                        audio.playMenuConfirm();
                        ui.settingsReturnScreen = AppScreen::Paused;
                        ui.screen = AppScreen::Settings;
                        break;
                    case 7:
                        audio.playPauseExit();
                        ui.screen = AppScreen::Title;
                        break;
                    case 8:
                        audio.playPauseExit();
                        running = false;
                        break;
                    default:
                        audio.playMenuConfirm();
                        break;
                }
            }
        }
        // ====================================================================
        // SCREEN: SETTINGS (FRAMES+MS HANDLING, S2 RULES, HD RUMBLE, REMAPS & TOUCH)
        // ====================================================================
        else if (ui.screen == AppScreen::Settings) {
            if (ui.awaitingRemap) {
                uint64_t pressed = extractSingleRemappableButton(menuDown);
                if (pressed != 0) {
                    switch (ui.remapActionIdx) {
                        case 23: cfg.bindings.moveLeft  = pressed; break;
                        case 24: cfg.bindings.moveRight = pressed; break;
                        case 25: cfg.bindings.softDrop  = pressed; break;
                        case 26: cfg.bindings.hardDrop  = pressed; break;
                        case 27: cfg.bindings.rotateCW  = pressed; break;
                        case 28: cfg.bindings.rotateCCW = pressed; break;
                        case 29: cfg.bindings.rotate180 = pressed; break;
                        case 30: cfg.bindings.hold      = pressed; break;
                        case 31: cfg.bindings.restart   = pressed; break;
                        case 32: cfg.bindings.pause     = pressed; break;
                        default: break;
                    }
                    ui.awaitingRemap = false;
                    ui.remapActionIdx = -1;
                    writeSaveData(cfg, rec);
                    audio.playMenuConfirm();
                }
            } else {
                bool rowTapToggle = false;
                if (touch.justTapped && touch.y >= 660) {
                    syncEngineMechanics();
                    writeSaveData(cfg, rec);
                    ui.screen = ui.settingsReturnScreen;
                    audio.playMenuBack();
                    continue;
                }
                if (touch.down && touch.x >= 68 && touch.x <= 1212) {
                    for (int i = 0; i < SETTINGS_VISIBLE_ROWS; ++i) {
                        int idx = ui.settingsScroll + i;
                        if (idx >= SETTINGS_ROW_COUNT) break;
                        int ry = 96 + i * 46;
                        if (touch.y >= ry && touch.y <= ry + 40) {
                            ui.settingsCursor = idx;
                            if (touch.x >= 780 && touch.x <= 970) {
                                float r = std::clamp((touch.x - 780) / 190.0f, 0.0f, 1.0f);
                                if (idx == 0) cfg.dasMs = std::clamp(17 + static_cast<int>(std::round(r * 316.0f)), 17, 333);
                                else if (idx == 1) cfg.arrMs = std::clamp(static_cast<int>(std::round(r * 83.0f)), 0, 83);
                                else if (idx == 2) cfg.dcdMs = std::clamp(static_cast<int>(std::round(r * 333.0f)), 0, 333);
                                else if (idx == 3) cfg.sdf = std::clamp(5 + static_cast<int>(std::round(r * 36.0f)), 5, 41);
                                else if (idx == 10) {
                                    cfg.rumbleIntensity = std::clamp(static_cast<int>(std::round(r * 100.0f)), 0, 100);
                                    rumble.setIntensity(cfg.rumbleIntensity);
                                } else if (idx == 12) {
                                    cfg.sfxVolume = std::clamp(static_cast<int>(std::round(r * 100.0f)), 0, 100);
                                    audio.setSfxVolume(cfg.sfxVolume);
                                    audio.playVolBlip();
                                } else if (idx == 13) {
                                    cfg.musicVolume = std::clamp(static_cast<int>(std::round(r * 100.0f)), 0, 100);
                                    audio.setMusicVolume(cfg.musicVolume);
                                }
                            } else if (touch.justTapped) {
                                rowTapToggle = true;
                            }
                        }
                    }
                }

                if (navUp) {
                    ui.settingsCursor = (ui.settingsCursor + SETTINGS_ROW_COUNT - 1) % SETTINGS_ROW_COUNT;
                    audio.playMenuMove();
                } else if (navDown) {
                    ui.settingsCursor = (ui.settingsCursor + 1) % SETTINGS_ROW_COUNT;
                    audio.playMenuMove();
                }

                if (ui.settingsCursor < ui.settingsScroll) {
                    ui.settingsScroll = ui.settingsCursor;
                } else if (ui.settingsCursor >= ui.settingsScroll + SETTINGS_VISIBLE_ROWS) {
                    ui.settingsScroll = ui.settingsCursor - SETTINGS_VISIBLE_ROWS + 1;
                }

                int delta = navRight ? 1 : (navLeft ? -1 : 0);
                if (delta != 0) {
                    bool modified = true;
                    bool playedSpecial = false;
                    switch (ui.settingsCursor) {
                        case 0: cfg.dasMs = std::clamp(cfg.dasMs + delta * 8, 17, 333); break;
                        case 1: cfg.arrMs = std::clamp(cfg.arrMs + delta * 4, 0, 83); break;
                        case 2: cfg.dcdMs = std::clamp(cfg.dcdMs + delta * 8, 0, 333); break;
                        case 3: cfg.sdf   = std::clamp(cfg.sdf + delta * 2, 5, 41); break;
                        case 4: cfg.cancelDasOnDirChange = !cfg.cancelDasOnDirChange; break;
                        case 5: cfg.preventAccidentalHardDrop = !cfg.preventAccidentalHardDrop; break;
                        case 6: cfg.spinRule = static_cast<SpinRule>((static_cast<int>(cfg.spinRule) + 3 + delta) % 3); break;
                        case 7: cfg.b2bCharging = !cfg.b2bCharging; break;
                        case 8: cfg.stride7Bag = !cfg.stride7Bag; break;
                        case 9: {
                            int gi = std::clamp(findNearestGravityIdx(cfg.gravityG) + delta, 0, 7);
                            cfg.gravityG = GRAVITY_PRESETS[gi];
                            break;
                        }
                        case 10:
                            cfg.rumbleIntensity = std::clamp(cfg.rumbleIntensity + delta * 5, 0, 100);
                            rumble.setIntensity(cfg.rumbleIntensity);
                            rumble.pulseHardDrop(0);
                            break;
                        case 11:
                            cfg.stickGameplay = !cfg.stickGameplay;
                            break;
                        case 12:
                            cfg.sfxVolume = std::clamp(cfg.sfxVolume + delta * 5, 0, 100);
                            audio.setSfxVolume(cfg.sfxVolume);
                            audio.playVolBlip();
                            playedSpecial = true;
                            break;
                        case 13:
                            cfg.musicVolume = std::clamp(cfg.musicVolume + delta * 5, 0, 100);
                            audio.setMusicVolume(cfg.musicVolume);
                            break;
                        case 14:
                            cfg.musicEnabled = !cfg.musicEnabled;
                            audio.setMusicEnabled(cfg.musicEnabled);
                            break;
                        case 15:
                            cfg.musicShuffle = !cfg.musicShuffle;
                            audio.setShuffle(cfg.musicShuffle);
                            break;
                        case 16:
                            if (delta > 0) audio.nextTrack(); else audio.prevTrack();
                            break;
                        case 17: cfg.showGhost = !cfg.showGhost; break;
                        case 18: cfg.finesseFaultSfx = !cfg.finesseFaultSfx; break;
                        case 19: cfg.skin = static_cast<MinoSkin>((static_cast<int>(cfg.skin) + 6 + delta) % 6); break;
                        case 20: cfg.palette = static_cast<ColorPaletteId>((static_cast<int>(cfg.palette) + 6 + delta) % 6); break;
                        case 21: cfg.botDifficulty = static_cast<BotDifficulty>((static_cast<int>(cfg.botDifficulty) + 4 + delta) % 4); break;
                        case 22: cfg.royaleDifficulty = static_cast<RoyaleDifficulty>((static_cast<int>(cfg.royaleDifficulty) + 5 + delta) % 5); break;
                        default: modified = false; break;
                    }
                    if (modified) {
                        syncEngineMechanics();
                        if (!playedSpecial) audio.playMenuMove();
                    }
                }

                if ((menuDown & HidNpadButton_A) || rowTapToggle) {
                    int c = ui.settingsCursor;
                    if (c == 4) { cfg.cancelDasOnDirChange = !cfg.cancelDasOnDirChange; audio.playMenuConfirm(); }
                    else if (c == 5) { cfg.preventAccidentalHardDrop = !cfg.preventAccidentalHardDrop; audio.playMenuConfirm(); }
                    else if (c == 6) { cfg.spinRule = static_cast<SpinRule>((static_cast<int>(cfg.spinRule) + 1) % 3); audio.playMenuConfirm(); }
                    else if (c == 7) { cfg.b2bCharging = !cfg.b2bCharging; audio.playMenuConfirm(); }
                    else if (c == 8) { cfg.stride7Bag = !cfg.stride7Bag; audio.playMenuConfirm(); }
                    else if (c == 11) { cfg.stickGameplay = !cfg.stickGameplay; audio.playMenuConfirm(); }
                    else if (c == 14) { cfg.musicEnabled = !cfg.musicEnabled; audio.setMusicEnabled(cfg.musicEnabled); audio.playMenuConfirm(); }
                    else if (c == 15) { cfg.musicShuffle = !cfg.musicShuffle; audio.setShuffle(cfg.musicShuffle); audio.playMenuConfirm(); }
                    else if (c == 16) { audio.nextTrack(); audio.playMenuConfirm(); }
                    else if (c == 17) { cfg.showGhost = !cfg.showGhost; audio.playMenuConfirm(); }
                    else if (c == 18) { cfg.finesseFaultSfx = !cfg.finesseFaultSfx; audio.playMenuConfirm(); }
                    else if (c == 19) { cfg.skin = static_cast<MinoSkin>((static_cast<int>(cfg.skin) + 1) % 6); audio.playMenuConfirm(); }
                    else if (c == 20) { cfg.palette = static_cast<ColorPaletteId>((static_cast<int>(cfg.palette) + 1) % 6); audio.playMenuConfirm(); }
                    else if (c == 21) { cfg.botDifficulty = static_cast<BotDifficulty>((static_cast<int>(cfg.botDifficulty) + 1) % 4); audio.playMenuConfirm(); }
                    else if (c == 22) { cfg.royaleDifficulty = static_cast<RoyaleDifficulty>((static_cast<int>(cfg.royaleDifficulty) + 1) % 5); audio.playMenuConfirm(); }
                    else if (c >= 23 && c <= 32) {
                        ui.awaitingRemap = true;
                        ui.remapActionIdx = c;
                        audio.playMenuConfirm();
                    } else if (c == 33) {
                        cfg = GameConfig{};
                        rumble.setIntensity(cfg.rumbleIntensity);
                        audio.setSfxVolume(cfg.sfxVolume);
                        audio.setMusicVolume(cfg.musicVolume);
                        audio.setMusicEnabled(cfg.musicEnabled);
                        audio.setShuffle(cfg.musicShuffle);
                        syncEngineMechanics();
                        writeSaveData(cfg, rec);
                        audio.playMenuConfirm();
                    }
                    syncEngineMechanics();
                } else if (menuDown & (HidNpadButton_B | HidNpadButton_Plus)) {
                    syncEngineMechanics();
                    writeSaveData(cfg, rec);
                    ui.screen = ui.settingsReturnScreen;
                    audio.playMenuBack();
                }
            }
        }
        // ====================================================================
        // SCREEN: 3-2-1-GO COUNTDOWN + BOARD ENTRANCE + IRS / IHS
        // ====================================================================
        else if (ui.screen == AppScreen::Countdown) {
            if (menuDown & cfg.bindings.restart) {
                audio.playPauseRetry();
                startRun(playerEngine.mode(), playerEngine.dojoIndex());
            } else if (menuDown & HidNpadButton_B) {
                audio.playMenuBack();
                ui.screen = AppScreen::Title;
            } else {
                ui.countdownTimerSec += dtSec;
                stepVisualFx(playerFx, dtSec, playerEngine);
                stepVisualFx(botFx, dtSec, botEngine);

                if (ui.countdownTimerSec >= 0.60f && ui.countdownLastStep > 2) {
                    ui.countdownLastStep = 2;
                    audio.playCountdownStep(2);
                }
                if (ui.countdownTimerSec >= 1.20f && ui.countdownLastStep > 1) {
                    ui.countdownLastStep = 1;
                    audio.playCountdownStep(1);
                }
                if (ui.countdownTimerSec >= 1.80f && ui.countdownLastStep > 0) {
                    ui.countdownLastStep = 0;
                    audio.playGo();
                }
                if (ui.countdownTimerSec >= 2.10f) {
                    ui.screen = AppScreen::Playing;
                    ui.goFlashTimerSec = 0.35f;
                    applyIrsIhsForHuman(playerEngine, handlingP1, audio, cfg, kHeld);
                    handlingP1.wasOnGround = playerEngine.isOnGround();
                    if (playerEngine.mode() == GameMode::LocalVs2P) {
                        applyIrsIhsForHuman(botEngine, handlingP2, audio, cfg, kHeldP2);
                        handlingP2.wasOnGround = botEngine.isOnGround();
                    }
                }
            }
        }
        // ====================================================================
        // SCREEN: TOP-OUT SHATTER EXPLOSION CINEMATIC
        // ====================================================================
        else if (ui.screen == AppScreen::Dying) {
            stepVisualFx(playerFx, dtSec, playerEngine);
            stepVisualFx(botFx, dtSec, botEngine);
            if ((!playerFx.explosion.active && !botFx.explosion.active) ||
                (menuDown & (HidNpadButton_A | HidNpadButton_B)) || touch.justTapped) {
                rumble.stopAll();
                ui.resultSlideElapsed = 0.0f;
                audio.playResultsSequence(ui.playerWonMatch, ui.newPersonalBest);
                ui.screen = AppScreen::Result;
            }
        }
        // ====================================================================
        // SCREEN: RESULT OVERLAY (WITH TOUCH BUTTONS)
        // ====================================================================
        else if (ui.screen == AppScreen::Result) {
            ui.resultSlideElapsed += dtSec;
            stepVisualFx(playerFx, dtSec, playerEngine);
            stepVisualFx(botFx, dtSec, botEngine);

            bool touchRetry = touch.justTapped && touch.x >= 390 && touch.x <= 620 && touch.y >= 530 && touch.y <= 588;
            bool touchMenu  = touch.justTapped && touch.x >= 660 && touch.x <= 890 && touch.y >= 530 && touch.y <= 588;

            if ((menuDown & (HidNpadButton_A | cfg.bindings.restart)) || touchRetry) {
                audio.playPauseRetry();
                startRun(playerEngine.mode(), playerEngine.dojoIndex());
            } else if ((menuDown & HidNpadButton_B) || touchMenu) {
                audio.playPauseExit();
                ui.screen = AppScreen::Title;
            }
        }
        // ====================================================================
        // SCREEN: ACTIVE GAMEPLAY (SOLO, ZENITH, DOJO, VS BOT, 99 & LOCAL 2P!)
        // ====================================================================
        else if (ui.screen == AppScreen::Playing) {
            if (ui.goFlashTimerSec > 0.0f) {
                ui.goFlashTimerSec = std::max(0.0f, ui.goFlashTimerSec - dtSec);
            }

            if (menuDown & cfg.bindings.pause) {
                rumble.stopAll();
                ui.pauseCursor = 0;
                ui.screen = AppScreen::Paused;
                audio.playPauseStart();
            } else if (menuDown & cfg.bindings.restart) {
                rumble.stopAll();
                audio.playPauseRetry();
                if (playerEngine.mode() == GameMode::Dojo) {
                    playerEngine.reloadCurrentDojoDrill();
                    playerFx = BoardVisualFx{};
                    handlingP1.reset();
                } else {
                    startRun(playerEngine.mode(), playerEngine.dojoIndex());
                }
            } else {
                // Mode-specific shoulder actions (Zen Custom Sidebar, Dojo drill switch, or Royale 99 target cycling)
                if (playerEngine.mode() == GameMode::Zen) {
                    bool tappedZenTab = touch.justTapped && touch.x <= 120 && touch.y >= 48 && touch.y <= 98;
                    if ((kDown & HidNpadButton_ZL) || tappedZenTab || (ui.zenSidebarOpen && (menuDown & HidNpadButton_B))) {
                        ui.zenSidebarOpen = !ui.zenSidebarOpen;
                        audio.playMenuConfirm();
                    }
                    if (ui.zenSidebarOpen) {
                        if (menuDown & (HidNpadButton_Up | HidNpadButton_StickLUp)) {
                            ui.zenSidebarCursor = (ui.zenSidebarCursor + 6) % 7;
                            audio.playMenuMove();
                        } else if (menuDown & (HidNpadButton_Down | HidNpadButton_StickLDown)) {
                            ui.zenSidebarCursor = (ui.zenSidebarCursor + 1) % 7;
                            audio.playMenuMove();
                        }
                        int delta = 0;
                        if (menuDown & (HidNpadButton_Left | HidNpadButton_StickLLeft)) delta = -1;
                        else if (menuDown & (HidNpadButton_Right | HidNpadButton_StickLRight | HidNpadButton_A)) delta = 1;
                        if (delta != 0) {
                            switch (ui.zenSidebarCursor) {
                                case 0: cfg.zen.infiniteHold = !cfg.zen.infiniteHold; break;
                                case 1: cfg.zen.spinRule = static_cast<SpinRule>((static_cast<int>(cfg.zen.spinRule) + 3 + delta) % 3); break;
                                case 2: cfg.zen.gravity = static_cast<ZenGravityMode>((static_cast<int>(cfg.zen.gravity) + 5 + delta) % 5); break;
                                case 3: cfg.zen.display = static_cast<ZenDisplayMode>((static_cast<int>(cfg.zen.display) + 5 + delta) % 5); break;
                                case 4: cfg.zen.garbage = static_cast<ZenGarbageMode>((static_cast<int>(cfg.zen.garbage) + 6 + delta) % 6); break;
                                case 5: cfg.zen.cheeseLayerHeight = std::clamp(cfg.zen.cheeseLayerHeight + delta, 1, 12); break;
                                case 6: cfg.zen.cheeseTimerSec = std::clamp(cfg.zen.cheeseTimerSec + delta, 1, 15); break;
                            }
                            playerEngine.setZenConfig(cfg.zen);
                            audio.playVolBlip();
                        }
                    }
                } else if (playerEngine.mode() == GameMode::Dojo) {
                    if (kDown & HidNpadButton_ZL) {
                        playerEngine.loadDojoDrill(playerEngine.dojoIndex() - 1);
                        playerFx = BoardVisualFx{};
                        audio.playMenuMove();
                    } else if (kDown & HidNpadButton_ZR) {
                        playerEngine.loadDojoDrill(playerEngine.dojoIndex() + 1);
                        playerFx = BoardVisualFx{};
                        audio.playMenuMove();
                    }
                } else if (playerEngine.mode() == GameMode::Royale99) {
                    if (kDown & HidNpadButton_ZL) {
                        royale.cycleTargetMode(-1);
                        audio.playMenuMove();
                    } else if (kDown & HidNpadButton_ZR) {
                        royale.cycleTargetMode(1);
                        audio.playMenuMove();
                    }
                }

                // Skip gameplay piece step while Zen customization sidebar is open
                if (!(playerEngine.mode() == GameMode::Zen && ui.zenSidebarOpen)) {
                // Step Player 1
                stepHumanPlayer(0, padP1, kDown, kHeld, dtMs, dtSec,
                                playerEngine, playerFx, botEngine, botFx, royale,
                                handlingP1, audio, rumble, cfg, rec, ui);

                // Step Opponent: either Local Player 2 (2nd Joy-Con / Pro Controller) OR VinceHD Bot AI
                if (ui.screen == AppScreen::Playing && playerEngine.mode() == GameMode::LocalVs2P) {
                    stepHumanPlayer(1, padP2, kDownP2, kHeldP2, dtMs, dtSec,
                                    botEngine, botFx, playerEngine, playerFx, royale,
                                    handlingP2, audio, rumble, cfg, rec, ui);
                } else if (ui.screen == AppScreen::Playing && playerEngine.mode() == GameMode::VsBot) {
                    bool botAutoLocked = false;
                    ClearEvent botAutoClear{};
                    botEngine.advanceTime(dtMs, 0.0f, botAutoLocked, botAutoClear);

                    botMoveTimerMs -= dtMs;
                    if (botMoveTimerMs <= 0.0 && !botEngine.isFinished()) {
                        botMoveTimerMs = AggressiveBotAI::getMoveIntervalMs(cfg.botDifficulty);

                        auto bq = botEngine.nextQueue();
                        BotDecision dec = AggressiveBotAI::findBestMove(
                            botEngine.board(),
                            botEngine.active().type,
                            botEngine.hold(),
                            bq,
                            botEngine.stats().b2b,
                            botEngine.stats().combo,
                            cfg.botDifficulty,
                            botEngine.pendingGarbage()
                        );
                        if (dec.valid) {
                            ui.botLastAction = dec.reason;
                            triggerBotDropFx(botFx, dec.piece, cfg.palette, VS_CELL_F);
                            ClearEvent bev = botEngine.applyBotMove(
                                dec.piece, dec.useHold, dec.spin, dec.lastRotateDir, dec.kickIndex);
                            triggerLineClearFx(botFx, bev, cfg.palette, VS_CELL_F);
                            if (bev.attackOutgoing > 0) {
                                routeOutgoingAttack(playerEngine, bev.attackOutgoing, bev.surgeLinesReleased);
                                audio.playDamageAlert();
                                triggerAttackBeamFx(botFx, 974.0f, 340.0f, 180.0f, 480.0f,
                                                    bev.attackOutgoing, bev.surgeLinesReleased > 0);
                            }
                        } else {
                            botEngine.hardDrop();
                        }

                        if (botEngine.isTopOut() || botEngine.isFinished()) {
                            finalizeMatchAndSave(playerEngine, royale, rec, cfg, audio, ui, true);
                            triggerTopOutExplosion(botFx, botEngine, VS_CELL_F);
                            audio.playKO();
                            audio.playTopOutExplosion();
                            rumble.pulseClear(0, 4, true, 4, true);
                            ui.screen = AppScreen::Dying;
                        }
                    }
                }

                // Advance Mode 99 CPU Battle Royale Simulation
                if (ui.screen == AppScreen::Playing && playerEngine.mode() == GameMode::Royale99) {
                    RoyaleStepResult rRes = royale.step(dtMs);
                    if (rRes.incomingGarbage > 0) {
                        playerEngine.addIncomingGarbage(rRes.incomingGarbage, GARBAGE_TRAVEL_DELAY_MS);
                        audio.playDamageAlert();
                        triggerAttackBeamFx(playerFx, 160.0f, 260.0f, 506.0f, 470.0f, rRes.incomingGarbage, false);
                    }
                    if (rRes.playerWon) {
                        rumble.stopAll();
                        finalizeMatchAndSave(playerEngine, royale, rec, cfg, audio, ui, true);
                        ui.resultSlideElapsed = 0.0f;
                        audio.playResultsSequence(true, ui.newPersonalBest);
                        ui.screen = AppScreen::Result;
                    }
                }

                stepVisualFx(playerFx, dtSec, playerEngine);
                if (playerEngine.mode() == GameMode::VsBot || playerEngine.mode() == GameMode::LocalVs2P) {
                    stepVisualFx(botFx, dtSec, botEngine);
                }
                }
            }
        }

        // Render 60 FPS VSync frame
        renderer.renderFrame(playerEngine, playerFx, botEngine, botFx, royale, audio, cfg, rec, ui, animTimeSec);
    }

    rumble.stopAll();
    audio.shutdown();
    renderer.shutdown();
    if (romfsMounted) {
        romfsExit();
    }
    return 0;
}
