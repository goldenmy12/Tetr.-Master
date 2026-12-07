#pragma once

#include "types.hpp"
#include "engine.hpp"
#include "royale99.hpp"
#include "ranking.hpp"
#include "audio.hpp"
#include <SDL2/SDL.h>
#include <SDL2/SDL_ttf.h>
#include <switch.h>
#include <array>
#include <string>

namespace tetrio {

constexpr const char* CUSTOM_SKIN_PATH = "sdmc:/switch/tetrio-nx/skin.png";
constexpr const char* CUSTOM_SKIN_JPG_PATH = "sdmc:/switch/tetrio-nx/skin.jpg";
constexpr const char* ROMFS_SKIN_PATH = "romfs:/skin.png";

enum class TitleSubView : uint8_t {
    Home = 0,
    Multiplayer = 1,
    Solo = 2
};

struct UiState {
    AppScreen screen = AppScreen::Title;
    AppScreen settingsReturnScreen = AppScreen::Title;
    TitleSubView titleView = TitleSubView::Home;
    int titleCursor = 0;    // Home: 0..3, Multiplayer: 0..2, Solo: 0..4
    int pauseCursor = 0;    // 0..8
    int settingsCursor = 0; // 0..33
    int settingsScroll = 0;
    bool awaitingRemap = false;
    int remapActionIdx = -1;
    bool newPersonalBest = false;
    bool playerWonMatch = false;
    int trDelta = 0;
    bool rankPromoted = false;
    bool rankDemoted = false;
    int zenithModCursor = 0; // 0..7 quick mod selector on Solo -> Zenith Tower
    bool zenSidebarOpen = false;
    int zenSidebarCursor = 0; // 0..6 Zen sidebar customization options
    float countdownTimerSec = 0.0f;
    int countdownLastStep = 3;
    float goFlashTimerSec = 0.0f;
    float resultSlideElapsed = 0.0f;
    RunRankResult lastRunRank{};
    std::string botLastAction;
};

const char* getSwitchButtonName(uint64_t mask);
std::string formatTimeMs(double ms);

class SwitchRenderer {
public:
    SwitchRenderer() = default;
    ~SwitchRenderer();

    bool init();
    void syncOperationMode();
    void shutdown();

    void renderFrame(const TetrisEngine& playerEngine,
                     const BoardVisualFx& playerFx,
                     const TetrisEngine& botEngine,
                     const BoardVisualFx& botFx,
                     const Royale99Sim& royale,
                     const AudioManager& audio,
                     const GameConfig& cfg,
                     const SaveRecords& rec,
                     const UiState& ui,
                     float animTimeSec);

private:
    enum class RibbonTone : uint8_t {
        Magenta = 0,
        Indigo = 1,
        Emerald = 2,
        Cobalt = 3,
        Amber = 4,
        Crimson = 5,
        Slate = 6
    };

    // Pre-rendered GPU textures (64x64 TETR.IO Minos, Ghost Minos, skin.png, Additive Glow/Beam sprites)
    void buildEffectTextures();
    bool tryLoadCustomSkinPng(const char* path);
    void ensureMinoTextures(MinoSkin skin, ColorPaletteId pal);
    void renderMinoToTarget(SDL_Texture* target, PieceType piece, MinoSkin skin, ColorPaletteId pal);
    void renderGhostToTarget(SDL_Texture* target, PieceType piece, ColorPaletteId pal);
    void renderHoldLockedToTarget(SDL_Texture* target);
    void freeCachedTextures();
    static void computeBoardMotionOffset(const BoardVisualFx& fx, float animTimeSec, int& outDx, int& outDy);

    // Atmospheric backdrops
    void drawTwilightBackdrop(float animTimeSec);
    void drawGameplayBackdrop(float animTimeSec);

    // Web-exact UI primitives (Ribbons, Pixel Monograms, Chamfered Boxes, B2B Badge, Sliders)
    void drawPixelMonogram(const char* code, int x, int y, int pixelSize, ColorRGB mainCol, ColorRGB accentCol);
    void drawMenuRibbon(int x, int y, int w, int h,
                        const char* code, const std::string& title, const std::string& subtitle,
                        RibbonTone tone, bool selected, const std::string& rightBadge,
                        ColorRGB rightBadgeColor = {255, 255, 255});
    void drawDashedRect(int x, int y, int w, int h, uint8_t r, uint8_t g, uint8_t b, uint8_t a);
    void drawChamferedHoldBox(int x, int y, int w, int h, PieceType hold, bool canHold,
                              int miniCell, MinoSkin skin, ColorPaletteId pal);
    void drawChamferedNextBox(int x, int y, int w, int h, const std::array<PieceType, 5>& queue, int count,
                              int miniCell, MinoSkin skin, ColorPaletteId pal);
    void drawB2BChargeBadge(int rightEdgeX, int y, int width, int b2bCount, float animTimeSec);
    void drawAnimatedCallout(int rightEdgeX, int y, const SideCallout& callout);
    void drawAttackBeams(const BoardVisualFx& fx);
    void drawProgressPips(int centerX, int y, int activePips);
    void drawSliderBar(int x, int y, int w, int h, float ratio, ColorRGB fillCol);

    // Pre-rendered Texture Minos, Ghost, Additive Glow, Danger X & Open-Top Playfield Matrix
    void drawMino(int x, int y, int size, PieceType piece, MinoSkin skin, ColorPaletteId pal, uint8_t alpha = 255);
    void drawMinoRotated(int centerX, int centerY, int size, double angleDeg,
                         PieceType piece, MinoSkin skin, ColorPaletteId pal, uint8_t alpha);
    void drawGhostMino(int x, int y, int size, PieceType piece, ColorPaletteId pal);
    void drawAdditiveGlow(int cx, int cy, int w, int h, ColorRGB col, uint8_t alpha);
    void drawDangerX(int x, int y, int size, uint8_t alpha);
    void drawMiniPiece(PieceType piece, int boxX, int boxY, int boxW, int boxH, int cellSize,
                       MinoSkin skin, ColorPaletteId pal, bool dimmed);
    void drawBoardMatrix(const TetrisEngine& engine, const BoardVisualFx& fx,
                         int boardX, int boardY, int cellSize,
                         const GameConfig& cfg, bool drawDojoTarget, float animTimeSec);
    void drawGarbageMeter(int x, int y, int height, int cellSize,
                          int activeLines, int travelingLines, float animTimeSec);

    // Gameplay & Screen Layouts
    void drawCountdownOverlay(int centerX, int centerY, const UiState& ui);
    void drawSoloGameplay(const TetrisEngine& engine, const BoardVisualFx& fx,
                          const GameConfig& cfg, const SaveRecords& rec, const UiState& ui, float animTimeSec);
    void drawVsBotGameplay(const TetrisEngine& playerEngine, const BoardVisualFx& playerFx,
                           const TetrisEngine& botEngine, const BoardVisualFx& botFx,
                           const GameConfig& cfg, const UiState& ui, float animTimeSec);
    void drawRoyale99Gameplay(const TetrisEngine& engine, const BoardVisualFx& fx,
                              const Royale99Sim& royale, const GameConfig& cfg, const UiState& ui, float animTimeSec);

    void drawTitleScreen(const UiState& ui, const SaveRecords& rec, const GameConfig& cfg,
                         const AudioManager& audio, float animTimeSec);
    void drawZenSidebar(const UiState& ui, const GameConfig& cfg);
    void drawPauseOverlay(const UiState& ui, const GameConfig& cfg, const AudioManager& audio);
    void drawSettingsScreen(const UiState& ui, const GameConfig& cfg, const AudioManager& audio);
    void drawResultOverlay(const TetrisEngine& engine, const Royale99Sim& royale, const UiState& ui);

    // 60 FPS GPU Text Texture Cache (eliminates per-frame FreeType rasterization & texture churn on Switch!)
    struct TextCacheEntry {
        TTF_Font* font = nullptr;
        uint32_t rgb = 0;
        std::string text;
        SDL_Texture* tex = nullptr;
        int w = 0;
        int h = 0;
        uint64_t lastUsedFrame = 0;
    };
    TextCacheEntry* getOrCreateTextTex(TTF_Font* font, const std::string& text, SDL_Color color);

    // Low-level SDL2 helpers
    void drawText(TTF_Font* font, const std::string& text, int x, int y, SDL_Color color, int align = 0);
    void drawScaledText(TTF_Font* font, const std::string& text, int x, int y,
                        SDL_Color color, float scale, int align, bool additiveGlow = false);
    void drawRectFilled(int x, int y, int w, int h, uint8_t r, uint8_t g, uint8_t b, uint8_t a = 255);
    void drawRectFilledAdd(int x, int y, int w, int h, uint8_t r, uint8_t g, uint8_t b, uint8_t a);
    void drawRectOutline(int x, int y, int w, int h, uint8_t r, uint8_t g, uint8_t b, uint8_t a = 255);
    void drawThickLine(int x1, int y1, int x2, int y2, int thickness, uint8_t r, uint8_t g, uint8_t b, uint8_t a);
    void drawCircleOutline(int cx, int cy, int radius, uint8_t r, uint8_t g, uint8_t b, uint8_t a);
    void drawStarburst(int cx, int cy, float outerR, float innerR, float angleRad, ColorRGB col, uint8_t alpha);

    SDL_Window* m_window = nullptr;
    SDL_Renderer* m_renderer = nullptr;
    AppletOperationMode m_opMode = AppletOperationMode_Handheld;

    bool m_plInitialized = false;
    PlFontData m_sharedFont{};
    TTF_Font* m_fontTiny = nullptr;   // 12px
    TTF_Font* m_fontSmall = nullptr;  // 14px
    TTF_Font* m_fontBody = nullptr;   // 18px
    TTF_Font* m_fontHeader = nullptr; // 24px
    TTF_Font* m_fontBig = nullptr;    // 36px

    // Pre-rendered GPU Mino, Additive FX & 60 FPS Text Texture Cache
    std::array<SDL_Texture*, 8> m_minoTex{};
    std::array<SDL_Texture*, 8> m_ghostTex{};
    SDL_Texture* m_holdLockedTex = nullptr;
    SDL_Texture* m_glowTex = nullptr;
    SDL_Texture* m_beamTex = nullptr;
    SDL_Texture* m_customSkinSheet = nullptr;
    int m_customSkinW = 0;
    int m_customSkinH = 0;
    bool m_hasCustomSkin = false;
    bool m_customSkinIsGrid6x2 = false;
    bool m_texturesBuilt = false;
    MinoSkin m_cachedSkin = MinoSkin::TetrioBevel;
    ColorPaletteId m_cachedPalette = ColorPaletteId::TetrioOfficial;

    static constexpr size_t TEXT_CACHE_CAPACITY = 256;
    std::array<TextCacheEntry, TEXT_CACHE_CAPACITY> m_textCache{};
    uint64_t m_frameCounter = 0;
};

} // namespace tetrio
