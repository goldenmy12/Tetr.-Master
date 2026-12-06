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
#include "storage.hpp"
#include "renderer.hpp"

using namespace tetrio;

namespace {

constexpr float SOLO_CELL_F = 26.0f;
constexpr float VS_CELL_F = 24.0f;
constexpr float ROYALE_CELL_F = 25.0f;
constexpr int SETTINGS_ROW_COUNT = 26;
constexpr int SETTINGS_VISIBLE_ROWS = 12;

inline float getActiveCellSize(GameMode mode) {
    if (mode == GameMode::VsBot) return VS_CELL_F;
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

struct HandlingState {
    int dir = 0;
    double dasTimerMs = 0.0;
    double arrTimerMs = 0.0;
    double sdfTimerMs = 0.0;
    bool wallHitPlayed = false;
    bool wasOnGround = false;
    bool inDanger = false;
    bool hyperDanger = false;
    float warningCooldownSec = 0.0f;
    float hyperCooldownSec = 0.0f;
    int lastBlitzBeepSec = -1;

    void reset() {
        dir = 0;
        dasTimerMs = 0.0;
        arrTimerMs = 0.0;
        sdfTimerMs = 0.0;
        wallHitPlayed = false;
        wasOnGround = false;
        inDanger = false;
        hyperDanger = false;
        warningCooldownSec = 0.0f;
        hyperCooldownSec = 0.0f;
        lastBlitzBeepSec = -1;
    }

    void resetMovementOnly() {
        dir = 0;
        dasTimerMs = 0.0;
        arrTimerMs = 0.0;
        sdfTimerMs = 0.0;
        wallHitPlayed = false;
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
                          UiState& ui,
                          bool wonVsBot) {
    ui.newPersonalBest = false;
    ui.playerWonMatch = wonVsBot;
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
    } else if (playerEngine.mode() == GameMode::VsBot && wonVsBot) {
        rec.vsBotWins += 1;
        changed = true;
    } else if (playerEngine.mode() == GameMode::Royale99) {
        if (royale.playerPlacement() < rec.bestRoyalePlacement) {
            rec.bestRoyalePlacement = royale.playerPlacement();
            ui.newPersonalBest = true;
            changed = true;
        }
    }

    // Evaluate C- to SS Run Rank & update weighted career TR
    ui.lastRunRank = evaluateRunRank(playerEngine.mode(), completed, st, wonVsBot,
                                     royale.playerPlacement(), royale.playerKos(), royale.difficulty());
    int blendedTr = static_cast<int>(std::round(rec.careerTr * 0.72 + ui.lastRunRank.tr * 0.28));
    if (blendedTr != rec.careerTr) {
        rec.careerTr = std::clamp(blendedTr, 5000, 25000);
        changed = true;
    }

    if (changed) {
        writeSaveData(cfg, rec);
    }
}

void handlePlayerClear(TetrisEngine& playerEngine,
                       BoardVisualFx& playerFx,
                       TetrisEngine& botEngine,
                       Royale99Sim& royale,
                       HandlingState& handling,
                       AudioManager& audio,
                       const GameConfig& cfg,
                       SaveRecords& rec,
                       UiState& ui,
                       const ClearEvent& ev) {
    float cellF = getActiveCellSize(playerEngine.mode());
    triggerLineClearFx(playerFx, ev, cfg.palette, cellF);

    if (ev.b2bBroken) audio.playB2BBreak();
    if (ev.comboBroken) audio.playComboBreak();
    if (ev.linesCleared > 0 || ev.spin != SpinKind::None) {
        audio.playLineClear(ev.linesCleared, ev.spin != SpinKind::None, ev.combo, ev.b2bCount, ev.isAllClear);
    }
    if (ev.leveledUp && playerEngine.mode() == GameMode::Blitz) {
        audio.playLevelUp();
        playerFx.levelUpBannerTimer = 1.30f;
        playerFx.levelUpNumber = playerEngine.stats().level;
    }
    if (cfg.finesseFaultSfx && ev.finesseFault && playerEngine.mode() != GameMode::Dojo) {
        audio.playFinesseFault();
    }
    if (ev.garbageReceived > 0) {
        audio.playGarbageRise();
    }

    // Danger Zone / Hyperalert / Clutch evaluation
    evaluateDangerZone(playerEngine, playerFx, handling, audio, ev.linesCleared);

    // Route outgoing attack to Bot or Mode 99 CPUs
    if (ev.attackOutgoing > 0) {
        if (playerEngine.mode() == GameMode::VsBot) {
            botEngine.addIncomingGarbage(ev.attackOutgoing);
        } else if (playerEngine.mode() == GameMode::Royale99) {
            int kos = royale.applyPlayerAttack(ev.attackOutgoing);
            if (kos > 0) audio.playKO();
            if (royale.isFinished() && royale.playerPlacement() == 1) {
                finalizeMatchAndSave(playerEngine, royale, rec, cfg, ui, true);
                ui.resultSlideElapsed = 0.0f;
                audio.playResultsSequence(true, ui.newPersonalBest);
                ui.screen = AppScreen::Result;
                return;
            }
        }
    }

    if (playerEngine.mode() == GameMode::Dojo && playerEngine.dojoDrillCompleted()) {
        uint32_t bit = (1u << (playerEngine.dojoIndex() % 31));
        if ((rec.dojoMasteredMask & bit) == 0) {
            rec.dojoMasteredMask |= bit;
            writeSaveData(cfg, rec);
        }
        audio.playComplete();
    }

    if (playerEngine.isFinished()) {
        if (playerEngine.mode() == GameMode::Royale99 && playerEngine.isTopOut()) {
            royale.markPlayerEliminated();
        }
        finalizeMatchAndSave(playerEngine, royale, rec, cfg, ui, false);
        if (playerEngine.isTopOut()) {
            triggerTopOutExplosion(playerFx, playerEngine, cellF);
            audio.playTopOutExplosion();
            ui.screen = AppScreen::Dying;
        } else {
            ui.resultSlideElapsed = 0.0f;
            audio.playResultsSequence(true, ui.newPersonalBest);
            ui.screen = AppScreen::Result;
        }
    }
}

} // namespace

int main(int argc, char** argv) {
    (void)argc;
    (void)argv;

    // 0. Mount optional embedded RomFS (official .ogg SFX bundled inside .nro when built from project repo)
    bool romfsMounted = R_SUCCEEDED(romfsInit());

    // 1. Modern libnx Pad API (Npad Standard: Handheld + Pro Controller + Dual Joy-Con)
    padConfigureInput(1, HidNpadStyleSet_NpadStandard);
    PadState pad{};
    padInitializeDefault(&pad);

    // 2. Load persistent settings & records from sdmc:/switch/tetrio-nx/save.cfg
    GameConfig cfg{};
    SaveRecords rec{};
    loadSaveData(cfg, rec);

    // 3. Initialize SDL2 Video + Switch Shared Font Renderer
    SwitchRenderer renderer;
    if (!renderer.init()) {
        renderer.shutdown();
        return 1;
    }

    // 4. Initialize 100% Offline SDL2_mixer (Local SD Card Music + Procedural PCM SFX)
    AudioManager audio;
    audio.setSfxVolume(cfg.sfxVolume);
    audio.setMusicVolume(cfg.musicVolume);
    audio.setMusicEnabled(cfg.musicEnabled);
    audio.setShuffle(cfg.musicShuffle);
    audio.init(MUSIC_DIR_PATH);

    // 5. Core Engines (Player, Aggressive Bot, Mode 99)
    TetrisEngine playerEngine;
    TetrisEngine botEngine;
    BoardVisualFx playerFx{};
    BoardVisualFx botFx{};
    Royale99Sim royale;
    HandlingState handling{};
    UiState ui{};
    double botMoveTimerMs = 0.0;

    auto applyIrsIhsForPlayer = [&](u64 heldButtons) {
        u64 holdMask = (playerEngine.mode() == GameMode::Dojo || playerEngine.mode() == GameMode::Royale99)
            ? (cfg.bindings.hold & ~(HidNpadButton_ZL | HidNpadButton_ZR))
            : cfg.bindings.hold;
        if (holdMask == 0) holdMask = HidNpadButton_L | HidNpadButton_R;

        bool holdHeld   = (heldButtons & holdMask) != 0;
        bool cwHeld     = (heldButtons & cfg.bindings.rotateCW) != 0;
        bool ccwHeld    = (heldButtons & cfg.bindings.rotateCCW) != 0;
        bool rot180Held = (heldButtons & cfg.bindings.rotate180) != 0;

        bool ihsTriggered = false;
        bool irsTriggered = false;
        playerEngine.applyIrsIhs(holdHeld, cwHeld, ccwHeld, rot180Held, ihsTriggered, irsTriggered);
        if (ihsTriggered) audio.playIhs();
        if (irsTriggered) audio.playIrs();
    };

    auto startRun = [&](GameMode mode, int dojoIdx = 0) {
        uint32_t seed = static_cast<uint32_t>(SDL_GetPerformanceCounter() & 0xFFFFFFFFu);
        playerEngine.reset(mode, seed, dojoIdx);
        playerFx = BoardVisualFx{};
        botFx = BoardVisualFx{};
        playerFx.boardAppearProgress = 0.0f;
        botFx.boardAppearProgress = 0.0f;
        handling.reset();
        ui.newPersonalBest = false;
        ui.playerWonMatch = false;
        ui.botLastAction.clear();
        ui.countdownTimerSec = 0.0f;
        ui.countdownLastStep = 3;
        ui.goFlashTimerSec = 0.0f;
        ui.resultSlideElapsed = 0.0f;
        botMoveTimerMs = 450.0;

        if (mode == GameMode::VsBot) {
            botEngine.reset(GameMode::VsBot, seed ^ 0x5A5A1337u, 0);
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

        // Sync 720p Handheld <-> 1080p Docked live & auto-advance local SD music
        renderer.syncOperationMode();
        audio.update();

        // Modern libnx Pad Poll
        padUpdate(&pad);
        const u64 kDown = padGetButtonsDown(&pad);
        const u64 kHeld = padGetButtons(&pad);

        // Precise clamped delta time
        uint64_t nowCounter = SDL_GetPerformanceCounter();
        double dtMs = (static_cast<double>(nowCounter - lastCounter) * 1000.0) / perfFreq;
        lastCounter = nowCounter;
        dtMs = std::clamp(dtMs, 0.1, 50.0);
        float dtSec = static_cast<float>(dtMs / 1000.0);
        animTimeSec += dtSec;

        const bool navUp    = (kDown & (HidNpadButton_Up | HidNpadButton_StickLUp)) != 0;
        const bool navDown  = (kDown & (HidNpadButton_Down | HidNpadButton_StickLDown)) != 0;
        const bool navLeft  = (kDown & (HidNpadButton_Left | HidNpadButton_StickLLeft)) != 0;
        const bool navRight = (kDown & (HidNpadButton_Right | HidNpadButton_StickLRight)) != 0;

        // ====================================================================
        // SCREEN: TITLE MENU (HOME / MULTIPLAYER / SOLO SUBVIEWS)
        // ====================================================================
        if (ui.screen == AppScreen::Title) {
            const int itemCount = (ui.titleView == TitleSubView::Multiplayer) ? 2 : 4;
            if (ui.titleCursor >= itemCount) ui.titleCursor = 0;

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
            } else if (kDown & HidNpadButton_B) {
                if (ui.titleView != TitleSubView::Home) {
                    ui.titleView = TitleSubView::Home;
                    ui.titleCursor = 0;
                    audio.playMenuBack();
                }
            } else if (kDown & HidNpadButton_L) {
                audio.prevTrack();
                audio.playMenuMove();
            } else if (kDown & HidNpadButton_R) {
                audio.nextTrack();
                audio.playMenuMove();
            } else if (kDown & HidNpadButton_X) {
                cfg.musicShuffle = !cfg.musicShuffle;
                audio.setShuffle(cfg.musicShuffle);
                writeSaveData(cfg, rec);
                audio.playMenuConfirm();
            } else if (kDown & HidNpadButton_Y) {
                cfg.musicEnabled = !cfg.musicEnabled;
                audio.setMusicEnabled(cfg.musicEnabled);
                writeSaveData(cfg, rec);
                audio.playMenuConfirm();
            } else if (kDown & HidNpadButton_Plus) {
                ui.settingsReturnScreen = AppScreen::Title;
                ui.screen = AppScreen::Settings;
                audio.playMenuConfirm();
            } else if (kDown & HidNpadButton_Minus) {
                running = false;
            } else if (kDown & HidNpadButton_A) {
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
                    else startRun(GameMode::VsBot);
                } else {
                    switch (ui.titleCursor) {
                        case 0: startRun(GameMode::Sprint40); break;
                        case 1: startRun(GameMode::Blitz); break;
                        case 2: startRun(GameMode::Zen); break;
                        case 3: startRun(GameMode::AllClear); break;
                    }
                }
            }
        }
        // ====================================================================
        // SCREEN: PAUSE OVERLAY (WITH QUICK LOCAL MUSIC & VOLUME CONTROLS)
        // ====================================================================
        else if (ui.screen == AppScreen::Paused) {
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
            } else if (kDown & (HidNpadButton_B | cfg.bindings.pause)) {
                ui.screen = AppScreen::Playing;
                handling.resetMovementOnly();
                audio.playPauseContinue();
            } else if (kDown & HidNpadButton_A) {
                switch (ui.pauseCursor) {
                    case 0:
                        audio.playPauseContinue();
                        ui.screen = AppScreen::Playing;
                        handling.resetMovementOnly();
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
        // SCREEN: SETTINGS, AUDIO OFFLINE & BUTTON REMAPPING
        // ====================================================================
        else if (ui.screen == AppScreen::Settings) {
            if (ui.awaitingRemap) {
                uint64_t pressed = extractSingleRemappableButton(kDown);
                if (pressed != 0) {
                    switch (ui.remapActionIdx) {
                        case 15: cfg.bindings.moveLeft  = pressed; break;
                        case 16: cfg.bindings.moveRight = pressed; break;
                        case 17: cfg.bindings.softDrop  = pressed; break;
                        case 18: cfg.bindings.hardDrop  = pressed; break;
                        case 19: cfg.bindings.rotateCW  = pressed; break;
                        case 20: cfg.bindings.rotateCCW = pressed; break;
                        case 21: cfg.bindings.rotate180 = pressed; break;
                        case 22: cfg.bindings.hold      = pressed; break;
                        case 23: cfg.bindings.restart   = pressed; break;
                        case 24: cfg.bindings.pause     = pressed; break;
                        default: break;
                    }
                    ui.awaitingRemap = false;
                    ui.remapActionIdx = -1;
                    writeSaveData(cfg, rec);
                    audio.playMenuConfirm();
                }
            } else {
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
                    bool playedVolBlip = false;
                    switch (ui.settingsCursor) {
                        case 0: cfg.dasMs = std::clamp(cfg.dasMs + delta * 5, 40, 300); break;
                        case 1: cfg.arrMs = std::clamp(cfg.arrMs + delta * 2, 0, 80); break;
                        case 2: cfg.sdf   = std::clamp(cfg.sdf + delta * 2, 1, 41); break;
                        case 3: {
                            int gi = std::clamp(findNearestGravityIdx(cfg.gravityG) + delta, 0, 7);
                            cfg.gravityG = GRAVITY_PRESETS[gi];
                            break;
                        }
                        case 4:
                            cfg.sfxVolume = std::clamp(cfg.sfxVolume + delta * 5, 0, 100);
                            audio.setSfxVolume(cfg.sfxVolume);
                            audio.playVolBlip();
                            playedVolBlip = true;
                            break;
                        case 5:
                            cfg.musicVolume = std::clamp(cfg.musicVolume + delta * 5, 0, 100);
                            audio.setMusicVolume(cfg.musicVolume);
                            break;
                        case 6:
                            cfg.musicEnabled = !cfg.musicEnabled;
                            audio.setMusicEnabled(cfg.musicEnabled);
                            break;
                        case 7:
                            cfg.musicShuffle = !cfg.musicShuffle;
                            audio.setShuffle(cfg.musicShuffle);
                            break;
                        case 8:
                            if (delta > 0) audio.nextTrack(); else audio.prevTrack();
                            break;
                        case 9: cfg.showGhost = !cfg.showGhost; break;
                        case 10: cfg.finesseFaultSfx = !cfg.finesseFaultSfx; break;
                        case 11: cfg.skin = static_cast<MinoSkin>((static_cast<int>(cfg.skin) + 6 + delta) % 6); break;
                        case 12: cfg.palette = static_cast<ColorPaletteId>((static_cast<int>(cfg.palette) + 6 + delta) % 6); break;
                        case 13: cfg.botDifficulty = static_cast<BotDifficulty>((static_cast<int>(cfg.botDifficulty) + 4 + delta) % 4); break;
                        case 14: cfg.royaleDifficulty = static_cast<RoyaleDifficulty>((static_cast<int>(cfg.royaleDifficulty) + 5 + delta) % 5); break;
                        default: modified = false; break;
                    }
                    if (modified && !playedVolBlip) {
                        audio.playMenuMove();
                    }
                }

                if (kDown & HidNpadButton_A) {
                    if (ui.settingsCursor == 6) {
                        cfg.musicEnabled = !cfg.musicEnabled;
                        audio.setMusicEnabled(cfg.musicEnabled);
                        audio.playMenuConfirm();
                    } else if (ui.settingsCursor == 7) {
                        cfg.musicShuffle = !cfg.musicShuffle;
                        audio.setShuffle(cfg.musicShuffle);
                        audio.playMenuConfirm();
                    } else if (ui.settingsCursor == 8) {
                        audio.nextTrack();
                        audio.playMenuConfirm();
                    } else if (ui.settingsCursor == 9) {
                        cfg.showGhost = !cfg.showGhost;
                        audio.playMenuConfirm();
                    } else if (ui.settingsCursor == 10) {
                        cfg.finesseFaultSfx = !cfg.finesseFaultSfx;
                        audio.playMenuConfirm();
                    } else if (ui.settingsCursor >= 15 && ui.settingsCursor <= 24) {
                        ui.awaitingRemap = true;
                        ui.remapActionIdx = ui.settingsCursor;
                        audio.playMenuConfirm();
                    } else if (ui.settingsCursor == 25) {
                        cfg = GameConfig{};
                        audio.setSfxVolume(cfg.sfxVolume);
                        audio.setMusicVolume(cfg.musicVolume);
                        audio.setMusicEnabled(cfg.musicEnabled);
                        audio.setShuffle(cfg.musicShuffle);
                        writeSaveData(cfg, rec);
                        audio.playMenuConfirm();
                    }
                } else if (kDown & (HidNpadButton_B | HidNpadButton_Plus)) {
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
            if (kDown & cfg.bindings.restart) {
                audio.playPauseRetry();
                startRun(playerEngine.mode(), playerEngine.dojoIndex());
            } else if (kDown & HidNpadButton_B) {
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
                    applyIrsIhsForPlayer(kHeld);
                    handling.wasOnGround = playerEngine.isOnGround();
                }
            }
        }
        // ====================================================================
        // SCREEN: TOP-OUT SHATTER EXPLOSION CINEMATIC
        // ====================================================================
        else if (ui.screen == AppScreen::Dying) {
            stepVisualFx(playerFx, dtSec, playerEngine);
            stepVisualFx(botFx, dtSec, botEngine);
            if ((!playerFx.explosion.active && !botFx.explosion.active) || (kDown & (HidNpadButton_A | HidNpadButton_B))) {
                ui.resultSlideElapsed = 0.0f;
                audio.playResultsSequence(ui.playerWonMatch, ui.newPersonalBest);
                ui.screen = AppScreen::Result;
            }
        }
        // ====================================================================
        // SCREEN: RESULT OVERLAY
        // ====================================================================
        else if (ui.screen == AppScreen::Result) {
            ui.resultSlideElapsed += dtSec;
            stepVisualFx(playerFx, dtSec, playerEngine);
            stepVisualFx(botFx, dtSec, botEngine);
            if (kDown & (HidNpadButton_A | cfg.bindings.restart)) {
                audio.playPauseRetry();
                startRun(playerEngine.mode(), playerEngine.dojoIndex());
            } else if (kDown & HidNpadButton_B) {
                audio.playPauseExit();
                ui.screen = AppScreen::Title;
            }
        }
        // ====================================================================
        // SCREEN: ACTIVE GAMEPLAY
        // ====================================================================
        else if (ui.screen == AppScreen::Playing) {
            if (ui.goFlashTimerSec > 0.0f) {
                ui.goFlashTimerSec = std::max(0.0f, ui.goFlashTimerSec - dtSec);
            }
            if (handling.warningCooldownSec > 0.0f) {
                handling.warningCooldownSec = std::max(0.0f, handling.warningCooldownSec - dtSec);
            }
            if (handling.hyperCooldownSec > 0.0f) {
                handling.hyperCooldownSec = std::max(0.0f, handling.hyperCooldownSec - dtSec);
            }

            if (kDown & cfg.bindings.pause) {
                ui.pauseCursor = 0;
                ui.screen = AppScreen::Paused;
                audio.playPauseStart();
            } else if (kDown & cfg.bindings.restart) {
                audio.playPauseRetry();
                if (playerEngine.mode() == GameMode::Dojo) {
                    playerEngine.reloadCurrentDojoDrill();
                    playerFx = BoardVisualFx{};
                    handling.reset();
                } else {
                    startRun(playerEngine.mode(), playerEngine.dojoIndex());
                }
            } else {
                // Mode-specific shoulder actions (Dojo drill switch or Royale 99 target cycling)
                if (playerEngine.mode() == GameMode::Dojo) {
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

                // Hold Piece (L / R / ZL / ZR by default; keep L/R clean in Dojo & Mode 99)
                u64 holdMask = (playerEngine.mode() == GameMode::Dojo || playerEngine.mode() == GameMode::Royale99)
                    ? (cfg.bindings.hold & ~(HidNpadButton_ZL | HidNpadButton_ZR))
                    : cfg.bindings.hold;
                if (holdMask == 0) holdMask = HidNpadButton_L | HidNpadButton_R;

                if (kDown & holdMask) {
                    playerEngine.registerInputKey();
                    if (playerEngine.holdPiece()) {
                        audio.playHold();
                    }
                }

                // Rotations (CW / CCW / 180° SRS+)
                if (kDown & cfg.bindings.rotateCW) {
                    playerEngine.registerInputKey();
                    auto r = playerEngine.rotate(RotationDir::CW);
                    if (r.rotated) {
                        audio.playRotate(false, r.isSpinSlot);
                        if (r.isSpinSlot) triggerSpinSlotFx(playerFx);
                    }
                }
                if (kDown & cfg.bindings.rotateCCW) {
                    playerEngine.registerInputKey();
                    auto r = playerEngine.rotate(RotationDir::CCW);
                    if (r.rotated) {
                        audio.playRotate(false, r.isSpinSlot);
                        if (r.isSpinSlot) triggerSpinSlotFx(playerFx);
                    }
                }
                if (kDown & cfg.bindings.rotate180) {
                    playerEngine.registerInputKey();
                    auto r = playerEngine.rotate(RotationDir::Rot180);
                    if (r.rotated) {
                        audio.playRotate(true, r.isSpinSlot);
                        if (r.isSpinSlot) triggerSpinSlotFx(playerFx);
                    }
                }

                // Horizontal Movement with Precision DAS / ARR
                const bool leftDown  = (kDown & cfg.bindings.moveLeft) != 0;
                const bool rightDown = (kDown & cfg.bindings.moveRight) != 0;
                const bool leftHeld  = (kHeld & cfg.bindings.moveLeft) != 0;
                const bool rightHeld = (kHeld & cfg.bindings.moveRight) != 0;

                if (leftDown) {
                    playerEngine.registerInputKey();
                    handling.dir = -1;
                    handling.dasTimerMs = 0.0;
                    handling.arrTimerMs = 0.0;
                    handling.wallHitPlayed = false;
                    if (playerEngine.moveHorizontal(-1)) {
                        audio.playMove();
                    } else {
                        triggerWallBumpFx(playerFx, -1);
                        audio.playWallHit();
                        handling.wallHitPlayed = true;
                    }
                } else if (rightDown) {
                    playerEngine.registerInputKey();
                    handling.dir = 1;
                    handling.dasTimerMs = 0.0;
                    handling.arrTimerMs = 0.0;
                    handling.wallHitPlayed = false;
                    if (playerEngine.moveHorizontal(1)) {
                        audio.playMove();
                    } else {
                        triggerWallBumpFx(playerFx, 1);
                        audio.playWallHit();
                        handling.wallHitPlayed = true;
                    }
                }

                if (handling.dir == -1 && !leftHeld) {
                    handling.dir = rightHeld ? 1 : 0;
                    handling.dasTimerMs = 0.0;
                    handling.arrTimerMs = 0.0;
                    handling.wallHitPlayed = false;
                } else if (handling.dir == 1 && !rightHeld) {
                    handling.dir = leftHeld ? -1 : 0;
                    handling.dasTimerMs = 0.0;
                    handling.arrTimerMs = 0.0;
                    handling.wallHitPlayed = false;
                }

                if (handling.dir != 0) {
                    handling.dasTimerMs += dtMs;
                    if (handling.dasTimerMs >= static_cast<double>(cfg.dasMs)) {
                        if (cfg.arrMs == 0) {
                            int moved = playerEngine.moveToWall(handling.dir);
                            if (moved > 0) audio.playMove();
                            if (!handling.wallHitPlayed) {
                                triggerWallBumpFx(playerFx, handling.dir);
                                audio.playWallHit();
                                handling.wallHitPlayed = true;
                            }
                        } else {
                            handling.arrTimerMs += dtMs;
                            double arrStep = static_cast<double>(cfg.arrMs);
                            while (handling.arrTimerMs >= arrStep) {
                                handling.arrTimerMs -= arrStep;
                                if (playerEngine.moveHorizontal(handling.dir)) {
                                    audio.playMove();
                                } else {
                                    if (!handling.wallHitPlayed) {
                                        triggerWallBumpFx(playerFx, handling.dir);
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

                // Soft Drop (SDF up to Infinity)
                if (kDown & cfg.bindings.softDrop) {
                    playerEngine.registerInputKey();
                }
                if (kHeld & cfg.bindings.softDrop) {
                    if (cfg.sdf >= 41) {
                        int dropped = playerEngine.softDropInstant();
                        if (dropped > 0) {
                            triggerSoftDropBumpFx(playerFx, 62.0f);
                        }
                    } else {
                        float baseG = std::max(0.05f, playerEngine.getEffectiveGravity(cfg.gravityG));
                        double sdCellsPerFrame = static_cast<double>(baseG) * static_cast<double>(cfg.sdf);
                        handling.sdfTimerMs += sdCellsPerFrame * (dtMs / (1000.0 / 60.0));
                        bool steppedAny = false;
                        while (handling.sdfTimerMs >= 1.0) {
                            handling.sdfTimerMs -= 1.0;
                            if (playerEngine.softDropStep()) {
                                steppedAny = true;
                            } else {
                                handling.sdfTimerMs = 0.0;
                                break;
                            }
                        }
                        if (steppedAny) {
                            audio.playSoftDrop();
                            if (playerEngine.isOnGround()) {
                                triggerSoftDropBumpFx(playerFx, 42.0f);
                            }
                        }
                    }
                } else {
                    handling.sdfTimerMs = 0.0;
                }

                // Hard Drop
                if (kDown & cfg.bindings.hardDrop) {
                    playerEngine.registerInputKey();
                    HardDropResult drop = playerEngine.hardDrop();
                    audio.playHardDrop();
                    triggerHardDropFx(playerFx, drop, cfg.palette, getActiveCellSize(playerEngine.mode()));
                    handlePlayerClear(playerEngine, playerFx, botEngine, royale, handling, audio, cfg, rec, ui, drop.clearEvent);
                    if (ui.screen == AppScreen::Playing) {
                        applyIrsIhsForPlayer(kHeld);
                        handling.wasOnGround = playerEngine.isOnGround();
                        handling.wallHitPlayed = false;
                    }
                }

                // Advance Player Gravity / Lock Delay / Blitz Timer
                if (ui.screen == AppScreen::Playing) {
                    bool autoLocked = false;
                    ClearEvent autoClear{};
                    playerEngine.advanceTime(dtMs, cfg.gravityG, autoLocked, autoClear);
                    if (autoLocked) {
                        audio.playPieceLock();
                        triggerLockFlashFx(playerFx, autoClear.lockedCells);
                        triggerSoftDropBumpFx(playerFx, 130.0f);
                        handlePlayerClear(playerEngine, playerFx, botEngine, royale, handling, audio, cfg, rec, ui, autoClear);
                        if (ui.screen == AppScreen::Playing) {
                            applyIrsIhsForPlayer(kHeld);
                            handling.wasOnGround = playerEngine.isOnGround();
                            handling.wallHitPlayed = false;
                        }
                    } else if (playerEngine.isFinished()) {
                        finalizeMatchAndSave(playerEngine, royale, rec, cfg, ui, false);
                        ui.resultSlideElapsed = 0.0f;
                        audio.playResultsSequence(true, ui.newPersonalBest);
                        ui.screen = AppScreen::Result;
                    } else {
                        // Edge-triggered Floor Touch SFX (plays once on airborne -> grounded transition)
                        bool onGroundNow = playerEngine.isOnGround();
                        if (onGroundNow && !handling.wasOnGround) {
                            audio.playFloorHit();
                        }
                        handling.wasOnGround = onGroundNow;

                        // Blitz final 10s / 3s urgent countdown ticks
                        if (playerEngine.mode() == GameMode::Blitz) {
                            int secLeft = static_cast<int>(std::ceil(playerEngine.stats().timeRemainingMs / 1000.0));
                            if (secLeft >= 1 && secLeft <= 10 && secLeft != handling.lastBlitzBeepSec) {
                                handling.lastBlitzBeepSec = secLeft;
                                audio.playTimerTick(secLeft <= 3);
                            }
                        }
                    }
                }

                // Advance Aggressive Bot AI (VS BOT Mode)
                if (ui.screen == AppScreen::Playing && playerEngine.mode() == GameMode::VsBot) {
                    bool botAutoLocked = false;
                    ClearEvent botAutoClear{};
                    botEngine.advanceTime(dtMs, 0.0f, botAutoLocked, botAutoClear);

                    botMoveTimerMs -= dtMs;
                    if (botMoveTimerMs <= 0.0 && !botEngine.isFinished()) {
                        botMoveTimerMs = AggressiveBotAI::getMoveIntervalMs(cfg.botDifficulty);
                        auto q = botEngine.nextQueue();
                        BotDecision dec = AggressiveBotAI::findBestMove(
                            botEngine.board(),
                            botEngine.active().type,
                            botEngine.hold(),
                            q,
                            botEngine.stats().b2b,
                            botEngine.stats().combo,
                            cfg.botDifficulty,
                            botEngine.pendingGarbage()
                        );
                        if (dec.valid) {
                            ui.botLastAction = dec.reason;
                            ClearEvent bev = botEngine.applyBotMove(
                                dec.piece, dec.useHold, dec.spin, dec.lastRotateDir, dec.kickIndex);
                            triggerBotDropFx(botFx, dec.piece, cfg.palette, VS_CELL_F);
                            triggerLineClearFx(botFx, bev, cfg.palette, VS_CELL_F);
                            if (bev.attackOutgoing > 0) {
                                playerEngine.addIncomingGarbage(bev.attackOutgoing);
                                triggerGarbageImpactFx(playerFx);
                                audio.playGarbageSmash();
                            }
                            if (botEngine.isFinished() && botEngine.isTopOut()) {
                                finalizeMatchAndSave(playerEngine, royale, rec, cfg, ui, true);
                                triggerTopOutExplosion(botFx, botEngine, VS_CELL_F);
                                audio.playTopOutExplosion();
                                ui.screen = AppScreen::Dying;
                            }
                        }
                    }
                }

                // Advance Mode 99 Battle Royale Simulation
                if (ui.screen == AppScreen::Playing && playerEngine.mode() == GameMode::Royale99) {
                    RoyaleStepResult rRes = royale.step(dtMs);
                    if (rRes.incomingGarbage > 0) {
                        playerEngine.addIncomingGarbage(rRes.incomingGarbage);
                        triggerGarbageImpactFx(playerFx);
                        audio.playGarbageSmash();
                    }
                    if (rRes.playerWon) {
                        finalizeMatchAndSave(playerEngine, royale, rec, cfg, ui, true);
                        ui.resultSlideElapsed = 0.0f;
                        audio.playResultsSequence(true, ui.newPersonalBest);
                        ui.screen = AppScreen::Result;
                    }
                }

                stepVisualFx(playerFx, dtSec, playerEngine);
                stepVisualFx(botFx, dtSec, botEngine);
            }
        }

        // Render VSync-locked 60 FPS frame
        renderer.renderFrame(playerEngine, playerFx, botEngine, botFx, royale, audio, cfg, rec, ui, animTimeSec);
    }

    // Clean exit back to Homebrew Menu (hbmenu)
    writeSaveData(cfg, rec);
    audio.shutdown();
    renderer.shutdown();
    if (romfsMounted) {
        romfsExit();
    }
    return 0;
}
