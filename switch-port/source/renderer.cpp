#include "renderer.hpp"
#include "srs.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <vector>

#ifdef HAVE_SDL2_IMAGE
#include <SDL2/SDL_image.h>
#else
#if defined(__has_include) && __has_include(<png.h>)
#define TETRIO_HAS_LIBPNG 1
#include <png.h>
#endif
#ifdef HAVE_LIBJPEG
#define TETRIO_HAS_LIBJPEG 1
#include <jpeglib.h>
#endif
#endif

namespace tetrio {

namespace {

constexpr int LOGICAL_W = 1280;
constexpr int LOGICAL_H = 720;
constexpr int PEEK_ROWS = 2; // 2 buffer rows peeking above open-top skyline like TETR.IO web
constexpr int MINO_TEX_SIZE = 64;
constexpr float PI_F = 3.14159265f;

// Solo board geometry (10x20 visible + 2 peek rows, centered with room for TetrioBoardFrame footer!)
constexpr int SOLO_CELL = 26;
constexpr int SOLO_BOARD_W = BOARD_COLS * SOLO_CELL;               // 260
constexpr int SOLO_BOARD_H = (VISIBLE_ROWS + PEEK_ROWS) * SOLO_CELL; // 572
constexpr int SOLO_BOARD_X = (LOGICAL_W - SOLO_BOARD_W) / 2;       // 510
constexpr int SOLO_BOARD_Y = 26;                                   // Skyline at y=78, bottom at y=598

uint8_t clampU8(int v) {
    return static_cast<uint8_t>(std::clamp(v, 0, 255));
}

ColorRGB shadeColor(ColorRGB c, float factor) {
    return {
        clampU8(static_cast<int>(c.r * factor)),
        clampU8(static_cast<int>(c.g * factor)),
        clampU8(static_cast<int>(c.b * factor))
    };
}

ColorRGB tintColor(ColorRGB c, float amount) {
    return {
        clampU8(static_cast<int>(c.r + (255 - c.r) * amount)),
        clampU8(static_cast<int>(c.g + (255 - c.g) * amount)),
        clampU8(static_cast<int>(c.b + (255 - c.b) * amount))
    };
}

ColorRGB lerpColor(ColorRGB a, ColorRGB b, float t) {
    t = std::clamp(t, 0.0f, 1.0f);
    return {
        clampU8(static_cast<int>(a.r + (b.r - a.r) * t)),
        clampU8(static_cast<int>(a.g + (b.g - a.g) * t)),
        clampU8(static_cast<int>(a.b + (b.b - a.b) * t))
    };
}

// Exact 3x5 Pixel Monogram glyphs from src/components/TetrioRibbon.tsx
const char* const* getPixelGlyph(char ch) {
    static constexpr const char* G_0[5] = {"111", "101", "101", "101", "111"};
    static constexpr const char* G_1[5] = {"010", "110", "010", "010", "111"};
    static constexpr const char* G_4[5] = {"101", "101", "111", "001", "001"};
    static constexpr const char* G_9[5] = {"111", "101", "111", "001", "111"};
    static constexpr const char* G_B[5] = {"110", "101", "110", "101", "110"};
    static constexpr const char* G_C[5] = {"111", "100", "100", "100", "111"};
    static constexpr const char* G_D[5] = {"110", "101", "101", "101", "110"};
    static constexpr const char* G_E[5] = {"111", "100", "110", "100", "111"};
    static constexpr const char* G_F[5] = {"111", "100", "110", "100", "100"};
    static constexpr const char* G_G[5] = {"111", "100", "101", "101", "111"};
    static constexpr const char* G_J[5] = {"001", "001", "001", "101", "111"};
    static constexpr const char* G_L[5] = {"100", "100", "100", "100", "111"};
    static constexpr const char* G_M[5] = {"101", "111", "101", "101", "101"};
    static constexpr const char* G_N[5] = {"111", "101", "101", "101", "101"};
    static constexpr const char* G_O[5] = {"111", "101", "101", "101", "111"};
    static constexpr const char* G_P[5] = {"111", "101", "111", "100", "100"};
    static constexpr const char* G_T[5] = {"111", "010", "010", "010", "010"};
    static constexpr const char* G_Z[5] = {"111", "001", "010", "100", "111"};

    switch (ch) {
        case '0': return G_0;
        case '1': return G_1;
        case '4': return G_4;
        case '9': return G_9;
        case 'B': return G_B;
        case 'C': return G_C;
        case 'D': return G_D;
        case 'E': return G_E;
        case 'F': return G_F;
        case 'G': return G_G;
        case 'J': return G_J;
        case 'L': return G_L;
        case 'M': return G_M;
        case 'N': return G_N;
        case 'O': return G_O;
        case 'P': return G_P;
        case 'T': return G_T;
        case 'Z': return G_Z;
        default:  return G_O;
    }
}

struct RibbonPalette {
    ColorRGB bg;
    ColorRGB bgHover;
    ColorRGB border;
    ColorRGB title;
    ColorRGB sub;
    ColorRGB glyphMain;
    ColorRGB glyphAccent;
};

// Exact RGB values from src/components/TetrioRibbon.tsx RIBBON_PALETTES
const RibbonPalette kRibbonPalettes[7] = {
    // Magenta
    {{66, 30, 56}, {98, 42, 82}, {232, 92, 152}, {255, 212, 232}, {200, 146, 176}, {255, 79, 135}, {255, 146, 181}},
    // Indigo
    {{30, 32, 68}, {48, 50, 108}, {130, 122, 238}, {220, 216, 255}, {158, 151, 206}, {126, 111, 242}, {183, 173, 255}},
    // Emerald
    {{20, 58, 42}, {30, 92, 66}, {82, 214, 148}, {189, 255, 216}, {126, 196, 160}, {71, 227, 122}, {148, 247, 180}},
    // Cobalt
    {{24, 42, 74}, {36, 66, 118}, {88, 156, 255}, {203, 226, 255}, {137, 169, 214}, {56, 150, 255}, {134, 196, 255}},
    // Amber
    {{62, 46, 20}, {96, 72, 30}, {245, 196, 56}, {255, 240, 184}, {206, 180, 117}, {245, 196, 56}, {255, 226, 133}},
    // Crimson
    {{68, 24, 30}, {108, 36, 46}, {244, 82, 98}, {255, 210, 214}, {208, 139, 146}, {244, 77, 94}, {255, 144, 156}},
    // Slate
    {{38, 40, 46}, {58, 62, 74}, {160, 168, 184}, {230, 233, 240}, {154, 161, 176}, {159, 166, 181}, {210, 215, 226}},
};

} // namespace

const char* getSwitchButtonName(uint64_t mask) {
    if (mask == 0) return "NONE";
    if (mask == (HidNpadButton_X | HidNpadButton_Y)) return "X / Y";
    if (mask == (HidNpadButton_L | HidNpadButton_R | HidNpadButton_ZL | HidNpadButton_ZR)) return "L/R/ZL/ZR";
    if (mask & HidNpadButton_A) return "A";
    if (mask & HidNpadButton_B) return "B";
    if (mask & HidNpadButton_X) return "X";
    if (mask & HidNpadButton_Y) return "Y";
    if (mask & HidNpadButton_L) return "L";
    if (mask & HidNpadButton_R) return "R";
    if (mask & HidNpadButton_ZL) return "ZL";
    if (mask & HidNpadButton_ZR) return "ZR";
    if (mask & HidNpadButton_Plus) return "PLUS (+)";
    if (mask & HidNpadButton_Minus) return "MINUS (-)";
    if (mask & HidNpadButton_Left) return "D-LEFT";
    if (mask & HidNpadButton_Right) return "D-RIGHT";
    if (mask & HidNpadButton_Up) return "D-UP";
    if (mask & HidNpadButton_Down) return "D-DOWN";
    if (mask & HidNpadButton_StickL) return "L-STICK";
    if (mask & HidNpadButton_StickR) return "R-STICK";
    return "CUSTOM";
}

std::string formatTimeMs(double ms) {
    if (ms < 0.0) ms = 0.0;
    int totalMs = static_cast<int>(ms);
    int mins = totalMs / 60000;
    int secs = (totalMs / 1000) % 60;
    int frac = totalMs % 1000;
    char buf[32];
    std::snprintf(buf, sizeof(buf), "%02d:%02d.%03d", mins, secs, frac);
    return std::string(buf);
}

SwitchRenderer::~SwitchRenderer() {
    shutdown();
}

bool SwitchRenderer::init() {
    // 1. Switch Shared System Font via libnx pl service (Zero external .ttf files!)
    Result rc = plInitialize(PlServiceType_User);
    if (R_SUCCEEDED(rc)) {
        m_plInitialized = true;
        rc = plGetSharedFontByType(&m_sharedFont, PlSharedFontType_Standard);
        if (R_FAILED(rc)) {
            m_sharedFont.address = nullptr;
            m_sharedFont.size = 0;
        }
    }

    // 2. Initialize SDL2 Video + Audio + TTF
    if (SDL_Init(SDL_INIT_VIDEO | SDL_INIT_AUDIO) < 0) {
        return false;
    }
    if (TTF_Init() < 0) {
        return false;
    }

    // 3. Detect Handheld (1280x720) vs Docked (1920x1080)
    m_opMode = appletGetOperationMode();
    int winW = (m_opMode == AppletOperationMode_Console) ? 1920 : 1280;
    int winH = (m_opMode == AppletOperationMode_Console) ? 1080 : 720;

    m_window = SDL_CreateWindow("TETR.LAB NX",
                                SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED,
                                winW, winH, SDL_WINDOW_SHOWN | SDL_WINDOW_FULLSCREEN);
    if (!m_window) return false;

    m_renderer = SDL_CreateRenderer(m_window, -1,
                                    SDL_RENDERER_ACCELERATED | SDL_RENDERER_PRESENTVSYNC | SDL_RENDERER_TARGETTEXTURE);
    if (!m_renderer) {
        m_renderer = SDL_CreateRenderer(m_window, -1,
                                        SDL_RENDERER_ACCELERATED | SDL_RENDERER_PRESENTVSYNC);
    }
    if (!m_renderer) return false;

    SDL_SetHint(SDL_HINT_RENDER_SCALE_QUALITY, "1");
    SDL_RenderSetLogicalSize(m_renderer, LOGICAL_W, LOGICAL_H);
    SDL_SetRenderDrawBlendMode(m_renderer, SDL_BLENDMODE_BLEND);

    // 4. Load 5 typography tiers from Switch system shared memory
    auto openMemFont = [&](int ptSize) -> TTF_Font* {
        if (!m_sharedFont.address || m_sharedFont.size == 0) return nullptr;
        SDL_RWops* rw = SDL_RWFromMem(m_sharedFont.address, static_cast<int>(m_sharedFont.size));
        if (!rw) return nullptr;
        return TTF_OpenFontRW(rw, 1, ptSize);
    };

    m_fontTiny   = openMemFont(12);
    m_fontSmall  = openMemFont(14);
    m_fontBody   = openMemFont(18);
    m_fontHeader = openMemFont(24);
    m_fontBig    = openMemFont(34);

    // 5. Build additive glow/beam sprites & load optional sdmc:/switch/tetrio-nx/skin.png or skin.jpg (6x2 grid)
    buildEffectTextures();
    // Load user SD skin override if present, otherwise use embedded official TETR.IO 6x2 skin from romfs:/skin.png!
    if (!tryLoadCustomSkinPng(CUSTOM_SKIN_PATH)) {
        if (!tryLoadCustomSkinPng(CUSTOM_SKIN_JPG_PATH)) {
            tryLoadCustomSkinPng(ROMFS_SKIN_PATH);
        }
    }
    ensureMinoTextures(MinoSkin::TetrioBevel, ColorPaletteId::TetrioOfficial);

    return true;
}

void SwitchRenderer::syncOperationMode() {
    if (!m_window || !m_renderer) return;
    AppletOperationMode current = appletGetOperationMode();
    if (current != m_opMode) {
        m_opMode = current;
        int winW = (m_opMode == AppletOperationMode_Console) ? 1920 : 1280;
        int winH = (m_opMode == AppletOperationMode_Console) ? 1080 : 720;
        SDL_SetWindowSize(m_window, winW, winH);
        SDL_RenderSetLogicalSize(m_renderer, LOGICAL_W, LOGICAL_H);
    }
}

void SwitchRenderer::freeCachedTextures() {
    for (auto*& t : m_minoTex) {
        if (t) { SDL_DestroyTexture(t); t = nullptr; }
    }
    for (auto*& t : m_ghostTex) {
        if (t) { SDL_DestroyTexture(t); t = nullptr; }
    }
    if (m_holdLockedTex) { SDL_DestroyTexture(m_holdLockedTex); m_holdLockedTex = nullptr; }
    if (m_glowTex) { SDL_DestroyTexture(m_glowTex); m_glowTex = nullptr; }
    if (m_beamTex) { SDL_DestroyTexture(m_beamTex); m_beamTex = nullptr; }
    if (m_customSkinSheet) { SDL_DestroyTexture(m_customSkinSheet); m_customSkinSheet = nullptr; }
    for (auto& e : m_textCache) {
        if (e.tex) { SDL_DestroyTexture(e.tex); e.tex = nullptr; }
        e.font = nullptr;
        e.text.clear();
        e.lastUsedFrame = 0;
    }
    m_hasCustomSkin = false;
    m_customSkinIsGrid6x2 = false;
    m_texturesBuilt = false;
}

void SwitchRenderer::shutdown() {
    freeCachedTextures();

    if (m_fontTiny)   { TTF_CloseFont(m_fontTiny);   m_fontTiny = nullptr; }
    if (m_fontSmall)  { TTF_CloseFont(m_fontSmall);  m_fontSmall = nullptr; }
    if (m_fontBody)   { TTF_CloseFont(m_fontBody);   m_fontBody = nullptr; }
    if (m_fontHeader) { TTF_CloseFont(m_fontHeader); m_fontHeader = nullptr; }
    if (m_fontBig)    { TTF_CloseFont(m_fontBig);    m_fontBig = nullptr; }

    if (TTF_WasInit()) TTF_Quit();
    if (m_renderer) { SDL_DestroyRenderer(m_renderer); m_renderer = nullptr; }
    if (m_window)   { SDL_DestroyWindow(m_window);     m_window = nullptr; }
    SDL_Quit();

    if (m_plInitialized) {
        plExit();
        m_plInitialized = false;
    }
}

// ============================================================================
// Low-level SDL2 Drawing Primitives (Normal & Additive Neon Glow)
// ============================================================================
void SwitchRenderer::drawRectFilled(int x, int y, int w, int h, uint8_t r, uint8_t g, uint8_t b, uint8_t a) {
    if (w <= 0 || h <= 0) return;
    SDL_SetRenderDrawColor(m_renderer, r, g, b, a);
    SDL_Rect rc{x, y, w, h};
    SDL_RenderFillRect(m_renderer, &rc);
}

void SwitchRenderer::drawRectFilledAdd(int x, int y, int w, int h, uint8_t r, uint8_t g, uint8_t b, uint8_t a) {
    if (w <= 0 || h <= 0 || a == 0) return;
    SDL_SetRenderDrawBlendMode(m_renderer, SDL_BLENDMODE_ADD);
    SDL_SetRenderDrawColor(m_renderer, r, g, b, a);
    SDL_Rect rc{x, y, w, h};
    SDL_RenderFillRect(m_renderer, &rc);
    SDL_SetRenderDrawBlendMode(m_renderer, SDL_BLENDMODE_BLEND);
}

void SwitchRenderer::drawRectOutline(int x, int y, int w, int h, uint8_t r, uint8_t g, uint8_t b, uint8_t a) {
    if (w <= 0 || h <= 0) return;
    SDL_SetRenderDrawColor(m_renderer, r, g, b, a);
    SDL_Rect rc{x, y, w, h};
    SDL_RenderDrawRect(m_renderer, &rc);
}

void SwitchRenderer::drawThickLine(int x1, int y1, int x2, int y2, int thickness,
                                   uint8_t r, uint8_t g, uint8_t b, uint8_t a) {
    SDL_SetRenderDrawColor(m_renderer, r, g, b, a);
    for (int i = -thickness / 2; i <= thickness / 2; ++i) {
        SDL_RenderDrawLine(m_renderer, x1 + i, y1, x2 + i, y2);
        SDL_RenderDrawLine(m_renderer, x1, y1 + i, x2, y2 + i);
    }
}

void SwitchRenderer::drawDashedRect(int x, int y, int w, int h, uint8_t r, uint8_t g, uint8_t b, uint8_t a) {
    SDL_SetRenderDrawColor(m_renderer, r, g, b, a);
    constexpr int dash = 8;
    constexpr int gap = 5;
    for (int px = x; px < x + w; px += dash + gap) {
        int end = std::min(x + w - 1, px + dash);
        SDL_RenderDrawLine(m_renderer, px, y, end, y);
        SDL_RenderDrawLine(m_renderer, px, y + h - 1, end, y + h - 1);
    }
    for (int py = y; py < y + h; py += dash + gap) {
        int end = std::min(y + h - 1, py + dash);
        SDL_RenderDrawLine(m_renderer, x, py, x, end);
        SDL_RenderDrawLine(m_renderer, x + w - 1, py, x + w - 1, end);
    }
}

void SwitchRenderer::drawCircleOutline(int cx, int cy, int radius, uint8_t r, uint8_t g, uint8_t b, uint8_t a) {
    if (radius <= 0) return;
    SDL_SetRenderDrawColor(m_renderer, r, g, b, a);
    constexpr int SEGMENTS = 48;
    float prevX = static_cast<float>(cx + radius);
    float prevY = static_cast<float>(cy);
    for (int i = 1; i <= SEGMENTS; ++i) {
        float ang = (static_cast<float>(i) / SEGMENTS) * 2.0f * PI_F;
        float nx = static_cast<float>(cx) + std::cos(ang) * static_cast<float>(radius);
        float ny = static_cast<float>(cy) + std::sin(ang) * static_cast<float>(radius);
        SDL_RenderDrawLine(m_renderer, static_cast<int>(prevX), static_cast<int>(prevY),
                           static_cast<int>(nx), static_cast<int>(ny));
        prevX = nx;
        prevY = ny;
    }
}

void SwitchRenderer::drawStarburst(int cx, int cy, float outerR, float innerR, float angleRad,
                                   ColorRGB col, uint8_t alpha) {
    // 12-point rotating starburst drawn cleanly with radial wedges + crisp outline
    constexpr int SPIKES = 12;
    constexpr int PTS = SPIKES * 2;
    SDL_SetRenderDrawColor(m_renderer, col.r, col.g, col.b, alpha);

    // Fill concentric radial rings so the starburst is solid & vibrant on any SDL2 build
    for (int layer = 0; layer < 8; ++layer) {
        float scale = 0.25f + 0.75f * (static_cast<float>(layer) / 7.0f);
        float rOut = outerR * scale;
        float rIn = innerR * scale;
        for (int i = 0; i < PTS; ++i) {
            int next = (i + 1) % PTS;
            float r1 = (i % 2 == 0) ? rOut : rIn;
            float r2 = (next % 2 == 0) ? rOut : rIn;
            float a1 = angleRad + (static_cast<float>(i) * PI_F / SPIKES);
            float a2 = angleRad + (static_cast<float>(next) * PI_F / SPIKES);
            SDL_RenderDrawLine(m_renderer,
                               cx + static_cast<int>(std::cos(a1) * r1),
                               cy + static_cast<int>(std::sin(a1) * r1),
                               cx + static_cast<int>(std::cos(a2) * r2),
                               cy + static_cast<int>(std::sin(a2) * r2));
        }
    }
    // Solid core square for crisp number contrast
    int core = static_cast<int>(innerR * 0.95f);
    drawRectFilled(cx - core / 2, cy - core / 2, core, core, col.r, col.g, col.b, alpha);
}

SwitchRenderer::TextCacheEntry* SwitchRenderer::getOrCreateTextTex(TTF_Font* font, const std::string& text, SDL_Color color) {
    if (!font || text.empty()) return nullptr;
    uint32_t rgb = (static_cast<uint32_t>(color.r) << 16) |
                   (static_cast<uint32_t>(color.g) << 8)  |
                   static_cast<uint32_t>(color.b);

    size_t lruIdx = 0;
    uint64_t oldestFrame = UINT64_MAX;
    for (size_t i = 0; i < TEXT_CACHE_CAPACITY; ++i) {
        auto& e = m_textCache[i];
        if (e.tex && e.font == font && e.rgb == rgb && e.text == text) {
            e.lastUsedFrame = m_frameCounter;
            return &e;
        }
        if (!e.tex) {
            lruIdx = i;
            oldestFrame = 0;
        } else if (e.lastUsedFrame < oldestFrame) {
            oldestFrame = e.lastUsedFrame;
            lruIdx = i;
        }
    }

    auto& slot = m_textCache[lruIdx];
    if (slot.tex) {
        SDL_DestroyTexture(slot.tex);
        slot.tex = nullptr;
    }

    SDL_Color solidCol{color.r, color.g, color.b, 255};
    SDL_Surface* surf = TTF_RenderUTF8_Blended(font, text.c_str(), solidCol);
    if (!surf) return nullptr;
    SDL_Texture* tex = SDL_CreateTextureFromSurface(m_renderer, surf);
    int w = surf->w;
    int h = surf->h;
    SDL_FreeSurface(surf);
    if (!tex) return nullptr;

    SDL_SetTextureBlendMode(tex, SDL_BLENDMODE_BLEND);
    slot.font = font;
    slot.rgb = rgb;
    slot.text = text;
    slot.tex = tex;
    slot.w = w;
    slot.h = h;
    slot.lastUsedFrame = m_frameCounter;
    return &slot;
}

void SwitchRenderer::drawText(TTF_Font* font, const std::string& text, int x, int y, SDL_Color color, int align) {
    if (!font || text.empty() || color.a < 2) return;
    TextCacheEntry* e = getOrCreateTextTex(font, text, color);
    if (!e || !e->tex) return;
    SDL_Rect dst{x, y, e->w, e->h};
    if (align == 1) dst.x = x - e->w / 2;
    else if (align == 2) dst.x = x - e->w;
    SDL_SetTextureAlphaMod(e->tex, color.a);
    SDL_RenderCopy(m_renderer, e->tex, nullptr, &dst);
}

void SwitchRenderer::drawScaledText(TTF_Font* font, const std::string& text, int x, int y,
                                    SDL_Color color, float scale, int align, bool additiveGlow) {
    if (!font || text.empty() || color.a < 4) return;
    TextCacheEntry* e = getOrCreateTextTex(font, text, color);
    if (!e || !e->tex) return;
    int dw = std::max(1, static_cast<int>(std::round(e->w * scale)));
    int dh = std::max(1, static_cast<int>(std::round(e->h * scale)));
    int dx = x;
    if (align == 1) dx = x - dw / 2;
    else if (align == 2) dx = x - dw;
    int dy = y + (e->h - dh) / 2;
    SDL_Rect dst{dx, dy, dw, dh};

    if (additiveGlow) {
        SDL_SetTextureBlendMode(e->tex, SDL_BLENDMODE_ADD);
        SDL_SetTextureAlphaMod(e->tex, clampU8(static_cast<int>(color.a * 0.50f)));
        SDL_Rect glowDst{dx - 2, dy - 1, dw + 4, dh + 2};
        SDL_RenderCopy(m_renderer, e->tex, nullptr, &glowDst);
        SDL_SetTextureBlendMode(e->tex, SDL_BLENDMODE_BLEND);
    }

    SDL_SetTextureAlphaMod(e->tex, color.a);
    SDL_RenderCopy(m_renderer, e->tex, nullptr, &dst);
}

// ============================================================================
// Atmospheric Backdrops (Matched to src/components/TitleScreen.tsx & App.tsx)
// ============================================================================
void SwitchRenderer::drawTwilightBackdrop(float animTimeSec) {
    // 1. Vertical TETR.IO Warm Twilight Gradient (matches 640px-TETR.IO_title.jpg / image.png)
    constexpr int BANDS = 36;
    const int bandH = LOGICAL_H / BANDS + 1;
    for (int i = 0; i < BANDS; ++i) {
        float t = static_cast<float>(i) / static_cast<float>(BANDS - 1);
        ColorRGB c{};
        if (t < 0.42f) {
            c = lerpColor({20, 22, 26}, {32, 26, 26}, t / 0.42f);
        } else if (t < 0.78f) {
            c = lerpColor({32, 26, 26}, {58, 30, 20}, (t - 0.42f) / 0.36f);
        } else {
            c = lerpColor({58, 30, 20}, {10, 10, 12}, (t - 0.78f) / 0.22f);
        }
        drawRectFilled(0, i * bandH, LOGICAL_W, bandH, c.r, c.g, c.b, 255);
    }

    // 2. Warm Amber-Sunset Horizon Glow on lower-left (matching image.png radial sunset glow)
    float pulse = 0.94f + 0.06f * std::sin(animTimeSec * 0.7f);
    for (int r = 6; r >= 1; --r) {
        int gw = static_cast<int>(r * 210);
        int gh = static_cast<int>(r * 98);
        uint8_t a = clampU8(static_cast<int>((20 - r * 2) * pulse));
        drawRectFilled(190 - gw / 2, 500 - gh / 2, gw, gh, 210, 96, 42, a);
    }

    // 3. 3-Layer Mountain & Pine Ridge Silhouette across bottom 46%
    auto drawMountainLayer = [&](const int* xs, const int* ys, int count, uint8_t r, uint8_t g, uint8_t b, uint8_t a) {
        SDL_SetRenderDrawColor(m_renderer, r, g, b, a);
        for (int s = 0; s < count - 1; ++s) {
            int x0 = xs[s], y0 = ys[s];
            int x1 = xs[s + 1], y1 = ys[s + 1];
            int span = std::max(1, x1 - x0);
            for (int x = x0; x < x1; x += 2) {
                float u = static_cast<float>(x - x0) / static_cast<float>(span);
                int topY = static_cast<int>(y0 + (y1 - y0) * u);
                SDL_Rect strip{x, topY, 2, LOGICAL_H - topY};
                SDL_RenderFillRect(m_renderer, &strip);
            }
        }
    };

    static constexpr int m1x[9] = {0, 125, 285, 455, 650, 870, 1085, 1280, 1280};
    static constexpr int m1y[9] = {500, 466, 520, 488, 545, 502, 535, 482, 720};
    drawMountainLayer(m1x, m1y, 8, 22, 16, 16, 185);

    static constexpr int m2x[9] = {0, 100, 215, 375, 570, 765, 995, 1190, 1280};
    static constexpr int m2y[9] = {572, 560, 602, 570, 622, 584, 608, 562, 586};
    drawMountainLayer(m2x, m2y, 9, 10, 10, 12, 238);

    static constexpr int m3x[11] = {0, 95, 185, 295, 430, 580, 745, 910, 1060, 1185, 1280};
    static constexpr int m3y[11] = {638, 622, 646, 618, 652, 632, 654, 626, 646, 622, 638};
    drawMountainLayer(m3x, m3y, 11, 5, 6, 8, 255);
}

void SwitchRenderer::drawGameplayBackdrop(float animTimeSec) {
    (void)animTimeSec;
    // Pure crisp competitive black background like src/App.tsx (#000000 with ultra-subtle architectural grid)
    SDL_SetRenderDrawColor(m_renderer, 0, 0, 0, 255);
    SDL_RenderClear(m_renderer);

    SDL_SetRenderDrawColor(m_renderer, 255, 255, 255, 8);
    for (int x = 0; x < LOGICAL_W; x += 56) SDL_RenderDrawLine(m_renderer, x, 0, x, LOGICAL_H);
    for (int y = 0; y < LOGICAL_H; y += 56) SDL_RenderDrawLine(m_renderer, 0, y, LOGICAL_W, y);
}

// ============================================================================
// Web-Exact UI Primitives (PixelMonogram with Diagonal Shadow, MenuRibbon, Hold/Next, B2B Badge)
// ============================================================================
void SwitchRenderer::drawPixelMonogram(const char* code, int x, int y, int pixelSize,
                                       ColorRGB mainCol, ColorRGB accentCol) {
    // 1. Long 45-degree dark diagonal drop-shadow (signature TETR.IO Home Menu look!)
    int cIdx = 0;
    for (const char* p = code; *p != '\0' && cIdx < 3; ++p, ++cIdx) {
        const char* const* glyph = getPixelGlyph(*p);
        int xOff = x + cIdx * (4 * pixelSize);
        for (int r = 0; r < 5; ++r) {
            for (int c = 0; c < 3; ++c) {
                if (glyph[r][c] != '1') continue;
                int px = xOff + c * pixelSize;
                int py = y + r * pixelSize;
                for (int s = 2; s <= 12; s += 2) {
                    drawRectFilled(px + s, py + s, pixelSize - 1, pixelSize - 1, 0, 0, 0, 42);
                }
            }
        }
    }

    // 2. Crisp foreground pixel-art glyph
    cIdx = 0;
    for (const char* p = code; *p != '\0' && cIdx < 3; ++p, ++cIdx) {
        const char* const* glyph = getPixelGlyph(*p);
        int xOff = x + cIdx * (4 * pixelSize);
        for (int r = 0; r < 5; ++r) {
            for (int c = 0; c < 3; ++c) {
                if (glyph[r][c] != '1') continue;
                int px = xOff + c * pixelSize;
                int py = y + r * pixelSize;
                bool hi = (r < 2) || ((cIdx % 2 == 1) && r == 2);
                ColorRGB col = hi ? accentCol : mainCol;
                drawRectFilled(px, py, pixelSize - 1, pixelSize - 1, col.r, col.g, col.b, 255);
                drawRectFilled(px, py + pixelSize - 2, pixelSize - 1, 1, 0, 0, 0, 70);
            }
        }
    }
}

void SwitchRenderer::drawMenuRibbon(int x, int y, int w, int h,
                                    const char* code, const std::string& title, const std::string& subtitle,
                                    RibbonTone tone, bool selected, const std::string& rightBadge,
                                    ColorRGB rightBadgeColor) {
    const RibbonPalette& pal = kRibbonPalettes[static_cast<int>(tone) % 7];
    const int rx = selected ? (x - 22) : x;
    const int rw = selected ? (w + 22) : w;
    ColorRGB bg = selected ? pal.bgHover : pal.bg;
    ColorRGB bdr = selected ? pal.glyphAccent : pal.border;

    // Subtle dark outer drop-shadow beneath each TETR.IO ribbon bar
    drawRectFilled(rx + 2, y + h, rw, 4, 0, 0, 0, 95);

    // Main translucent TETR.IO ribbon fill + subtle top highlight when hovered/selected
    drawRectFilled(rx, y, rw, h, bg.r, bg.g, bg.b, selected ? 242 : 212);
    if (selected) {
        drawRectFilled(rx, y, rw, h / 2, 255, 255, 255, 14);
    }

    // Crisp 1px top/bottom/left borders (clean TETR.IO Home aesthetic)
    drawRectFilled(rx, y, 1, h, bdr.r, bdr.g, bdr.b, selected ? 220 : 110);
    drawRectFilled(rx, y, rw, selected ? 2 : 1, bdr.r, bdr.g, bdr.b, selected ? 240 : 120);
    drawRectFilled(rx, y + h - (selected ? 2 : 1), rw, selected ? 2 : 1, bdr.r, bdr.g, bdr.b, selected ? 240 : 120);

    // Blocky 5-row Pixel-Art Monogram (MP, 1P, DJ, 40L, BLZ, ZEN, PC, BOT, 99, CFG)
    int pxSize = (h >= 72) ? 8 : 7;
    int monoH = 5 * pxSize;
    drawPixelMonogram(code, rx + 26, y + (h - monoH) / 2, pxSize, pal.glyphMain, pal.glyphAccent);

    // Title & uppercase subtitle
    drawText(m_fontHeader, title, rx + 148, y + (h >= 72 ? 12 : 8),
             {pal.title.r, pal.title.g, pal.title.b, 255});
    drawText(m_fontTiny, subtitle, rx + 148, y + (h >= 72 ? 44 : 38),
             {pal.sub.r, pal.sub.g, pal.sub.b, 255});

    // Right-side meta badge
    if (!rightBadge.empty()) {
        int bw = static_cast<int>(rightBadge.size()) * 9 + 24;
        int bx = rx + rw - bw - 28;
        int by = y + (h - 30) / 2;
        drawRectFilled(bx, by, bw, 30, 0, 0, 0, 155);
        drawRectOutline(bx, by, bw, 30, rightBadgeColor.r, rightBadgeColor.g, rightBadgeColor.b, 195);
        drawText(m_fontSmall, rightBadge, bx + bw / 2, by + 6,
                 {rightBadgeColor.r, rightBadgeColor.g, rightBadgeColor.b, 255}, 1);
    }
}

void SwitchRenderer::drawChamferedHoldBox(int x, int y, int w, int h, PieceType hold, bool canHold,
                                          int miniCell, MinoSkin skin, ColorPaletteId pal) {
    // Solid white header bar with bold black HOLD text (exact TetrioBoardFrame.tsx!)
    constexpr int headerH = 22;
    drawRectFilled(x, y, w, headerH, 255, 255, 255, 255);
    drawText(m_fontSmall, "HOLD", x + 8, y + 3, {0, 0, 0, 255});
    if (!canHold) {
        drawText(m_fontTiny, "LOCK", x + w - 8, y + 4, {80, 80, 88, 255}, 2);
    }

    // Black interior + exact 45-degree chamfered bottom-left corner
    int bodyY = y + headerH;
    int bodyH = h - headerH;
    constexpr int ch = 14;
    drawRectFilled(x, bodyY, w, bodyH - ch, 0, 0, 0, 245);
    for (int dy = 0; dy < ch; ++dy) {
        drawRectFilled(x + dy, bodyY + bodyH - ch + dy, w - dy, 1, 0, 0, 0, 245);
    }

    // Crisp white polyline border: left down -> chamfer diagonal -> bottom across to playfield wall
    drawThickLine(x, bodyY, x, bodyY + bodyH - ch, 2, 255, 255, 255, 245);
    drawThickLine(x, bodyY + bodyH - ch, x + ch, bodyY + bodyH, 2, 255, 255, 255, 245);
    drawThickLine(x + ch, bodyY + bodyH, x + w, bodyY + bodyH, 2, 255, 255, 255, 245);

    drawMiniPiece(hold, x + 6, bodyY + 4, w - 12, bodyH - 8, miniCell, skin, pal, !canHold);
}

void SwitchRenderer::drawChamferedNextBox(int x, int y, int w, int h,
                                          const std::array<PieceType, 5>& queue, int count,
                                          int miniCell, MinoSkin skin, ColorPaletteId pal) {
    // Solid white header bar with bold black NEXT + 7-BAG text (exact TetrioBoardFrame.tsx!)
    constexpr int headerH = 22;
    drawRectFilled(x, y, w, headerH, 255, 255, 255, 255);
    drawText(m_fontSmall, "NEXT", x + 8, y + 3, {0, 0, 0, 255});
    drawText(m_fontTiny, "7-BAG", x + w - 8, y + 4, {85, 85, 95, 255}, 2);

    int bodyY = y + headerH;
    int bodyH = h - headerH;
    constexpr int ch = 14;
    drawRectFilled(x, bodyY, w, bodyH - ch, 0, 0, 0, 245);
    for (int dy = 0; dy < ch; ++dy) {
        drawRectFilled(x, bodyY + bodyH - ch + dy, w - dy, 1, 0, 0, 0, 245);
    }

    // Crisp white polyline border: right down -> chamfer diagonal -> bottom across to playfield wall
    drawThickLine(x + w, bodyY, x + w, bodyY + bodyH - ch, 2, 255, 255, 255, 245);
    drawThickLine(x + w, bodyY + bodyH - ch, x + w - ch, bodyY + bodyH, 2, 255, 255, 255, 245);
    drawThickLine(x, bodyY + bodyH, x + w - ch, bodyY + bodyH, 2, 255, 255, 255, 245);

    int n = std::clamp(count, 1, 5);
    int slotH = (bodyH - 12) / n;
    for (int i = 0; i < n; ++i) {
        int cSize = (i == 0) ? miniCell : std::max(10, miniCell - 1);
        drawMiniPiece(queue[i], x + 6, bodyY + 6 + i * slotH, w - 12, slotH, cSize, skin, pal, false);
    }
}

void SwitchRenderer::drawB2BChargeBadge(int rightEdgeX, int y, int width, int b2bCount, float animTimeSec) {
    if (b2bCount < 1) return;

    int tier = (b2bCount >= 50) ? 6 : (b2bCount >= 24) ? 5 : (b2bCount >= 12) ? 4
             : (b2bCount >= 8)  ? 3 : (b2bCount >= 4)  ? 2 : 1;

    ColorRGB textCol{223, 196, 106};
    ColorRGB starCol{223, 196, 106};
    bool hasCircuit = false;
    float starR = 0.0f;
    int plateH = 30;

    switch (tier) {
        case 2: textCol = {45, 226, 196}; starCol = {31, 169, 149}; starR = 14.0f; plateH = 32; break;
        case 3: textCol = {45, 242, 65};  starCol = {38, 229, 56};  starR = 17.0f; plateH = 36; hasCircuit = true; break;
        case 4: textCol = {246, 232, 43}; starCol = {250, 236, 30}; starR = 20.0f; plateH = 42; break;
        case 5: textCol = {255, 106, 26}; starCol = {255, 94, 14};  starR = 26.0f; plateH = 54; hasCircuit = true; break;
        case 6: textCol = {168, 77, 255}; starCol = {180, 92, 255}; starR = 29.0f; plateH = 58; hasCircuit = true; break;
        default: break;
    }

    int px = rightEdgeX - width;
    // Left-fading dark plate flush against playfield left wall
    drawRectFilled(px, y, width / 3, plateH, 20, 22, 28, 120);
    drawRectFilled(px + width / 3, y, width / 3, plateH, 32, 36, 46, 205);
    drawRectFilled(px + (width * 2) / 3, y, width - (width * 2) / 3, plateH, 46, 50, 62, 238);
    // Glow tint near right wall for tier >= 3
    if (tier >= 3) {
        drawRectFilled(rightEdgeX - 36, y, 36, plateH, starCol.r, starCol.g, starCol.b, 55);
    }
    // Crisp white right border flush against playfield wall
    drawRectFilled(rightEdgeX - 2, y, 2, plateH, 255, 255, 255, 225);

    // Circuit trace lines for Tiers 3, 5, 6
    if (hasCircuit) {
        SDL_SetRenderDrawColor(m_renderer, starCol.r, starCol.g, starCol.b, 175);
        SDL_RenderDrawLine(m_renderer, px + 18, y + 8, px + 62, y + 8);
        SDL_RenderDrawLine(m_renderer, px + 62, y + 8, px + 62, y + 18);
        SDL_RenderDrawLine(m_renderer, px + 32, y + plateH - 9, px + 84, y + plateH - 9);
        drawRectFilled(px + 15, y + 6, 4, 4, starCol.r, starCol.g, starCol.b, 220);
        drawRectFilled(px + 29, y + plateH - 11, 4, 4, starCol.r, starCol.g, starCol.b, 220);
    }

    if (tier == 1) {
        drawText(m_fontBody, "B2B x" + std::to_string(b2bCount), rightEdgeX - 10, y + 5,
                 {textCol.r, textCol.g, textCol.b, 255}, 2);
    } else {
        float pulse = 1.0f + 0.05f * std::sin(animTimeSec * (tier >= 5 ? 9.0f : 5.5f));
        float rNow = starR * pulse;
        int starCx = rightEdgeX - static_cast<int>(starR) - 6;
        int starCy = y + plateH / 2;
        drawText(m_fontBody, "B2B  x", starCx - static_cast<int>(starR) - 8, starCy - 10,
                 {textCol.r, textCol.g, textCol.b, 255}, 2);
        // Outer additive glow behind starburst
        drawStarburst(starCx, starCy, rNow * 1.14f, rNow * 0.84f, animTimeSec * 0.85f, starCol, 85);
        drawStarburst(starCx, starCy, rNow, rNow * 0.76f, animTimeSec * 0.85f, starCol, 250);
        // Bold dark number with crisp bright rim (exact TETR.IO Surge Charge readability)
        TTF_Font* numFont = (tier >= 5) ? m_fontHeader : m_fontBody;
        int numY = starCy - (tier >= 5 ? 14 : 10);
        std::string numStr = std::to_string(b2bCount);
        if (tier >= 5) {
            drawText(numFont, numStr, starCx - 1, numY, {255, 255, 255, 220}, 1);
            drawText(numFont, numStr, starCx + 1, numY, {255, 255, 255, 220}, 1);
            drawText(numFont, numStr, starCx, numY - 1, {255, 255, 255, 220}, 1);
            drawText(numFont, numStr, starCx, numY + 1, {255, 255, 255, 220}, 1);
        }
        drawText(numFont, numStr, starCx, numY, {10, 12, 16, 255}, 1);
    }
}

void SwitchRenderer::drawAnimatedCallout(int rightEdgeX, int y, const SideCallout& callout) {
    if (!callout.active || callout.timer <= 0.0f) return;

    float u = std::clamp(callout.age / std::max(0.05f, callout.duration), 0.0f, 1.0f);
    float alpha = 1.0f;
    float zoom = 1.0f;
    int slideX = 0;

    if (callout.age < 0.18f) {
        float k = callout.age / 0.18f;
        float easeOut = 1.0f - (1.0f - k) * (1.0f - k) * (1.0f - k);
        float overshoot = std::sin(k * PI_F) * 0.16f;
        zoom = 0.52f + 0.48f * easeOut + overshoot;
        alpha = std::min(1.0f, k * 2.2f);
        slideX = static_cast<int>((1.0f - easeOut) * 16.0f);
    } else if (u > 0.78f) {
        float k = (u - 0.78f) / 0.22f;
        alpha = 1.0f - k;
        zoom = 1.0f - k * 0.06f;
        slideX = -static_cast<int>(k * 12.0f);
    }

    uint8_t a = clampU8(static_cast<int>(alpha * 255.0f));
    if (a < 8) return;

    int rx = rightEdgeX - 10 + slideX;
    int cy = y;
    if (!callout.title.empty()) {
        drawScaledText(m_fontHeader, callout.title, rx, cy,
                       {callout.accent.r, callout.accent.g, callout.accent.b, a}, zoom, 2, true);
        cy += 30;
    }
    if (!callout.b2bText.empty()) {
        SDL_Color bc = (callout.b2bText == "B2B BROKEN")
            ? SDL_Color{230, 122, 124, a}
            : (callout.b2bText.rfind("B2B SURGE", 0) == 0 ? SDL_Color{96, 235, 255, a} : SDL_Color{255, 186, 48, a});
        drawScaledText(m_fontSmall, callout.b2bText, rx, cy, bc, 0.95f + (zoom - 1.0f) * 0.6f, 2, true);
        cy += 20;
    }
    if (!callout.comboText.empty()) {
        drawScaledText(m_fontBody, callout.comboText, rx, cy, {140, 229, 194, a}, zoom, 2, true);
        cy += 23;
    }
    if (!callout.subtext.empty()) {
        drawScaledText(m_fontSmall, callout.subtext, rx, cy, {200, 212, 232, a}, 1.0f, 2, false);
    }
}

void SwitchRenderer::drawAttackBeams(const BoardVisualFx& fx) {
    for (const auto& b : fx.attackBeams) {
        if (!b.active || b.duration <= 0.01f) continue;
        float headT = std::clamp(b.elapsed / b.duration, 0.0f, 1.0f);
        auto evalBez = [&](float t, int& ox, int& oy) {
            float u = 1.0f - t;
            ox = static_cast<int>(std::round(u * u * b.startX + 2.0f * u * t * b.ctrlX + t * t * b.endX));
            oy = static_cast<int>(std::round(u * u * b.startY + 2.0f * u * t * b.ctrlY + t * t * b.endY));
        };

        const int thick = std::clamp(2 + b.strength / 3, 3, 6);
        constexpr int TAIL_SEGS = 10;
        for (int s = 0; s < TAIL_SEGS; ++s) {
            float t0 = std::max(0.0f, headT - (TAIL_SEGS - s) * 0.032f);
            float t1 = std::max(0.0f, headT - (TAIL_SEGS - s - 1) * 0.032f);
            if (t1 <= t0) continue;
            int x0 = 0, y0 = 0, x1 = 0, y1 = 0;
            evalBez(t0, x0, y0);
            evalBez(t1, x1, y1);
            float segAlpha = (static_cast<float>(s + 1) / static_cast<float>(TAIL_SEGS)) * (1.0f - 0.35f * headT);
            uint8_t ua = clampU8(static_cast<int>(segAlpha * 235.0f));
            drawThickLine(x0, y0, x1, y1, thick, b.color.r, b.color.g, b.color.b, ua);
            drawThickLine(x0, y0, x1, y1, std::max(1, thick - 2), 255, 255, 255, clampU8(static_cast<int>(segAlpha * 185.0f)));
        }

        int hx = 0, hy = 0;
        evalBez(headT, hx, hy);
        int glowSz = 26 + std::min(36, b.strength * 4);
        drawAdditiveGlow(hx, hy, glowSz, glowSz, b.color, 225);
        drawRectFilledAdd(hx - 4, hy - 4, 8, 8, 255, 255, 255, 245);
    }
}

void SwitchRenderer::drawProgressPips(int centerX, int y, int activePips) {
    // Exact 5 TETR.IO diamond/square progress pips beneath board (◇ ◆ □ □ □)
    constexpr int gap = 14;
    int startX = centerX - (4 * gap) / 2;
    for (int i = 0; i < 5; ++i) {
        int px = startX + i * gap;
        bool active = (i < activePips);
        uint8_t r = active ? 255 : 113;
        uint8_t g = active ? 255 : 113;
        uint8_t b = active ? 255 : 122;
        if (i < 2) {
            // Diamond shape
            if (active) {
                for (int dy = -4; dy <= 4; ++dy) {
                    int span = 4 - std::abs(dy);
                    SDL_SetRenderDrawColor(m_renderer, 255, 255, 255, 255);
                    SDL_RenderDrawLine(m_renderer, px - span, y + 4 + dy, px + span, y + 4 + dy);
                }
            } else {
                SDL_SetRenderDrawColor(m_renderer, r, g, b, 230);
                SDL_RenderDrawLine(m_renderer, px, y, px + 4, y + 4);
                SDL_RenderDrawLine(m_renderer, px + 4, y + 4, px, y + 8);
                SDL_RenderDrawLine(m_renderer, px, y + 8, px - 4, y + 4);
                SDL_RenderDrawLine(m_renderer, px - 4, y + 4, px, y);
            }
        } else {
            if (active) drawRectFilled(px - 4, y, 8, 8, 255, 255, 255, 255);
            else drawRectOutline(px - 4, y, 8, 8, r, g, b, 230);
        }
    }
}

void SwitchRenderer::drawSliderBar(int x, int y, int w, int h, float ratio, ColorRGB fillCol) {
    ratio = std::clamp(ratio, 0.0f, 1.0f);
    drawRectFilled(x, y, w, h, 24, 28, 38, 240);
    drawRectOutline(x, y, w, h, 68, 78, 98, 220);
    int fw = static_cast<int>((w - 4) * ratio);
    if (fw > 0) {
        drawRectFilled(x + 2, y + 2, fw, h - 4, fillCol.r, fillCol.g, fillCol.b, 245);
    }
}

// ============================================================================
// Pre-Rendered 64x64 TETR.IO Mino Textures, Optional skin.png & Additive FX
// ============================================================================
void SwitchRenderer::buildEffectTextures() {
    // 1. Soft radial Gaussian glow sprite (64x64, SDL_BLENDMODE_ADD)
    {
        constexpr int S = 64;
        SDL_Surface* surf = SDL_CreateRGBSurfaceWithFormat(0, S, S, 32, SDL_PIXELFORMAT_RGBA32);
        if (surf) {
            Uint8* pixels = static_cast<Uint8*>(surf->pixels);
            for (int y = 0; y < S; ++y) {
                float dy = (static_cast<float>(y) + 0.5f - S * 0.5f) / (S * 0.5f);
                for (int x = 0; x < S; ++x) {
                    float dx = (static_cast<float>(x) + 0.5f - S * 0.5f) / (S * 0.5f);
                    float r2 = dx * dx + dy * dy;
                    float glow = (r2 >= 1.0f) ? 0.0f : std::exp(-r2 * 4.6f) * (1.0f - r2);
                    Uint8 v = clampU8(static_cast<int>(glow * 255.0f));
                    Uint8* px = pixels + y * surf->pitch + x * 4;
                    px[0] = 255; px[1] = 255; px[2] = 255; px[3] = v;
                }
            }
            m_glowTex = SDL_CreateTextureFromSurface(m_renderer, surf);
            if (m_glowTex) {
                SDL_SetTextureBlendMode(m_glowTex, SDL_BLENDMODE_ADD);
            }
            SDL_FreeSurface(surf);
        }
    }

    // 2. Smooth vertical Hard Drop beam sprite (32x128, SDL_BLENDMODE_ADD)
    {
        constexpr int W = 32;
        constexpr int H = 128;
        SDL_Surface* surf = SDL_CreateRGBSurfaceWithFormat(0, W, H, 32, SDL_PIXELFORMAT_RGBA32);
        if (surf) {
            Uint8* pixels = static_cast<Uint8*>(surf->pixels);
            for (int y = 0; y < H; ++y) {
                float ty = static_cast<float>(y) / static_cast<float>(H - 1); // 0 at top -> 1 at bottom
                float vy = std::pow(ty, 1.55f); // Silky exponential ramp toward impact
                for (int x = 0; x < W; ++x) {
                    float tx = std::fabs((static_cast<float>(x) + 0.5f) / static_cast<float>(W) - 0.5f) * 2.0f;
                    float vx = (tx > 0.78f) ? std::max(0.0f, 1.0f - (tx - 0.78f) / 0.22f) : 1.0f;
                    Uint8 a = clampU8(static_cast<int>(vy * vx * 255.0f));
                    Uint8* px = pixels + y * surf->pitch + x * 4;
                    px[0] = 255; px[1] = 255; px[2] = 255; px[3] = a;
                }
            }
            m_beamTex = SDL_CreateTextureFromSurface(m_renderer, surf);
            if (m_beamTex) {
                SDL_SetTextureBlendMode(m_beamTex, SDL_BLENDMODE_ADD);
            }
            SDL_FreeSurface(surf);
        }
    }
}

bool SwitchRenderer::tryLoadCustomSkinPng(const char* path) {
    if (!path || path[0] == '\0') return false;
    SDL_Surface* volatile surf = nullptr;

#ifdef HAVE_SDL2_IMAGE
    surf = IMG_Load(path);
#elif defined(TETRIO_HAS_LIBPNG)
    FILE* fp = std::fopen(path, "rb");
    if (fp) {
        png_byte header[8];
        if (std::fread(header, 1, 8, fp) == 8 && png_sig_cmp(header, 0, 8) == 0) {
            png_structp pngPtr = png_create_read_struct(PNG_LIBPNG_VER_STRING, nullptr, nullptr, nullptr);
            png_infop infoPtr = pngPtr ? png_create_info_struct(pngPtr) : nullptr;
            if (pngPtr && infoPtr) {
                if (setjmp(png_jmpbuf(pngPtr)) == 0) {
                    png_init_io(pngPtr, fp);
                    png_set_sig_bytes(pngPtr, 8);
                    png_read_info(pngPtr, infoPtr);

                    png_uint_32 width = png_get_image_width(pngPtr, infoPtr);
                    png_uint_32 height = png_get_image_height(pngPtr, infoPtr);
                    png_byte colorType = png_get_color_type(pngPtr, infoPtr);
                    png_byte bitDepth = png_get_bit_depth(pngPtr, infoPtr);

                    if (bitDepth == 16) png_set_strip_16(pngPtr);
                    if (colorType == PNG_COLOR_TYPE_PALETTE) png_set_palette_to_rgb(pngPtr);
                    if (colorType == PNG_COLOR_TYPE_GRAY && bitDepth < 8) png_set_expand_gray_1_2_4_to_8(pngPtr);
                    if (png_get_valid(pngPtr, infoPtr, PNG_INFO_tRNS)) png_set_tRNS_to_alpha(pngPtr);
                    if (colorType == PNG_COLOR_TYPE_RGB || colorType == PNG_COLOR_TYPE_GRAY ||
                        colorType == PNG_COLOR_TYPE_PALETTE) {
                        png_set_filler(pngPtr, 0xFF, PNG_FILLER_AFTER);
                    }
                    if (colorType == PNG_COLOR_TYPE_GRAY || colorType == PNG_COLOR_TYPE_GRAY_ALPHA) {
                        png_set_gray_to_rgb(pngPtr);
                    }
                    png_read_update_info(pngPtr, infoPtr);

                    if (width > 0 && height > 0 && width <= 4096 && height <= 4096) {
                        surf = SDL_CreateRGBSurfaceWithFormat(0, static_cast<int>(width), static_cast<int>(height),
                                                              32, SDL_PIXELFORMAT_RGBA32);
                        if (surf) {
                            std::vector<png_bytep> rows(height);
                            for (png_uint_32 y = 0; y < height; ++y) {
                                rows[y] = static_cast<png_bytep>(surf->pixels) + y * surf->pitch;
                            }
                            png_read_image(pngPtr, rows.data());
                        }
                    }
                }
            }
            if (pngPtr) png_destroy_read_struct(&pngPtr, infoPtr ? &infoPtr : nullptr, nullptr);
        }
        std::fclose(fp);
    }
#endif

#ifdef TETRIO_HAS_LIBJPEG
    if (!surf) {
        FILE* jfp = std::fopen(path, "rb");
        if (jfp) {
            unsigned char magic[2] = {0, 0};
            if (std::fread(magic, 1, 2, jfp) == 2 && magic[0] == 0xFF && magic[1] == 0xD8) {
                std::rewind(jfp);
                jpeg_decompress_struct cinfo{};
                jpeg_error_mgr jerr{};
                cinfo.err = jpeg_std_error(&jerr);
                jpeg_create_decompress(&cinfo);
                jpeg_stdio_src(&cinfo, jfp);
                if (jpeg_read_header(&cinfo, TRUE) == JPEG_HEADER_OK) {
                    cinfo.out_color_space = JCS_RGB;
                    jpeg_start_decompress(&cinfo);
                    if (cinfo.output_width > 0 && cinfo.output_height > 0 &&
                        cinfo.output_width <= 4096 && cinfo.output_height <= 4096) {
                        surf = SDL_CreateRGBSurfaceWithFormat(
                            0, static_cast<int>(cinfo.output_width), static_cast<int>(cinfo.output_height),
                            32, SDL_PIXELFORMAT_RGBA32);
                        if (surf) {
                            std::vector<unsigned char> rowBuf(cinfo.output_width * 3);
                            while (cinfo.output_scanline < cinfo.output_height) {
                                unsigned char* rowPtr = rowBuf.data();
                                JDIMENSION yRow = cinfo.output_scanline;
                                jpeg_read_scanlines(&cinfo, &rowPtr, 1);
                                Uint8* dst = static_cast<Uint8*>(surf->pixels) + yRow * surf->pitch;
                                for (JDIMENSION x = 0; x < cinfo.output_width; ++x) {
                                    dst[x * 4 + 0] = rowBuf[x * 3 + 0];
                                    dst[x * 4 + 1] = rowBuf[x * 3 + 1];
                                    dst[x * 4 + 2] = rowBuf[x * 3 + 2];
                                    dst[x * 4 + 3] = 255;
                                }
                            }
                        }
                    }
                    jpeg_finish_decompress(&cinfo);
                }
                jpeg_destroy_decompress(&cinfo);
            }
            std::fclose(jfp);
        }
    }
#endif

    if (!surf) return false;
    m_customSkinW = surf->w;
    m_customSkinH = surf->h;
    m_customSkinSheet = SDL_CreateTextureFromSurface(m_renderer, surf);
    SDL_FreeSurface(surf);

    if (!m_customSkinSheet) return false;
    SDL_SetTextureBlendMode(m_customSkinSheet, SDL_BLENDMODE_BLEND);
    // Detect standard TETR.IO 6x2 spritesheet (aspect ratio ~3:1, e.g. 1614x558, 1536x512, 384x128)
    float aspect = (m_customSkinH > 0) ? (static_cast<float>(m_customSkinW) / static_cast<float>(m_customSkinH)) : 0.0f;
    m_customSkinIsGrid6x2 = (aspect >= 1.8f && aspect <= 4.5f && m_customSkinW >= 6 * 8 && m_customSkinH >= 2 * 8);
    m_hasCustomSkin = m_customSkinIsGrid6x2 || (m_customSkinW >= 7 * 8 && m_customSkinH >= 8);
    return m_hasCustomSkin;
}

void SwitchRenderer::renderMinoToTarget(SDL_Texture* target, PieceType piece, MinoSkin skin, ColorPaletteId pal) {
    if (!target) return;
    SDL_SetRenderTarget(m_renderer, target);
    SDL_SetRenderDrawBlendMode(m_renderer, SDL_BLENDMODE_BLEND);
    SDL_SetRenderDrawColor(m_renderer, 0, 0, 0, 0);
    SDL_RenderClear(m_renderer);

    constexpr int S = MINO_TEX_SIZE; // 64x64 high-res cached texture

    // If user supplied sdmc:/switch/tetrio-nx/skin.png or skin.jpg and default TETR.IO skin is active, slice from sheet!
    if (m_hasCustomSkin && m_customSkinSheet && skin == MinoSkin::TetrioBevel) {
        if (m_customSkinIsGrid6x2) {
            // Exact TETR.IO 6x2 grid layout (matches src/game/minoAtlas.ts!):
            // Row 0: 0=Z, 1=L, 2=O, 3=S, 4=I, 5=J
            // Row 1: 0=T, 1=Ghost, 2=HoldLocked, 3=Garbage, 4=Solid, 5=TopOutX
            static constexpr int kCol6x2[8] = {4, 2, 0, 3, 0, 5, 1, 3}; // I, O, T, S, Z, J, L, Garbage
            static constexpr int kRow6x2[8] = {0, 0, 1, 0, 0, 0, 0, 1};
            int idx = static_cast<int>(piece);
            int col = (idx >= 0 && idx < 8) ? kCol6x2[idx] : 3;
            int row = (idx >= 0 && idx < 8) ? kRow6x2[idx] : 1;

            int cellW = m_customSkinW / 6;
            int cellH = m_customSkinH / 2;
            int padX = (m_customSkinW == 768 && m_customSkinH == 256) ? 0 : std::max(1, cellW / 32);
            int padY = (m_customSkinW == 768 && m_customSkinH == 256) ? 0 : std::max(1, cellH / 32);
            SDL_Rect src{
                col * cellW + padX,
                row * cellH + padY,
                std::max(1, cellW - padX * 2),
                std::max(1, cellH - padY * 2)
            };
            SDL_Rect dst{0, 0, S, S};
            SDL_RenderCopy(m_renderer, m_customSkinSheet, &src, &dst);
            SDL_SetRenderTarget(m_renderer, nullptr);
            return;
        }

        // Fallback: 1-row horizontal Jstris / strip sheet (0=Z, 1=L, 2=O, 3=S, 4=I, 5=J, 6=T, 7=Garbage)
        static constexpr int kSheetSlotForPiece[8] = {4, 2, 6, 3, 0, 5, 1, 7};
        int idx = static_cast<int>(piece);
        int slot = (idx >= 0 && idx < 8) ? kSheetSlotForPiece[idx] : 7;

        int tileW = m_customSkinH;
        int tileH = m_customSkinH;
        int cols = (tileW > 0) ? (m_customSkinW / tileW) : 0;
        if (cols < 8) {
            int divCols = (m_customSkinW % 12 == 0 && m_customSkinW >= m_customSkinH * 6) ? 12
                        : ((m_customSkinW % 9 == 0) ? 9 : 8);
            tileW = std::max(1, m_customSkinW / divCols);
            tileH = std::min(m_customSkinH, tileW);
        }
        SDL_Rect src{slot * tileW, 0, tileW, tileH};
        SDL_Rect dst{0, 0, S, S};
        SDL_RenderCopy(m_renderer, m_customSkinSheet, &src, &dst);
        SDL_SetRenderTarget(m_renderer, nullptr);
        return;
    }

    ColorRGB base = getPaletteColor(pal, piece);
    if (skin == MinoSkin::Monochrome) {
        int lum = (piece == PieceType::Garbage) ? 80 : 165 + (static_cast<int>(piece) * 11);
        base = {clampU8(lum), clampU8(lum), clampU8(lum + 8)};
    }

    if (skin == MinoSkin::ProMinimal) {
        drawRectFilled(2, 2, S - 4, S - 4, base.r, base.g, base.b, 255);
        ColorRGB hi = tintColor(base, 0.14f);
        drawRectFilled(2, 2, S - 4, 4, hi.r, hi.g, hi.b, 220);
        drawRectOutline(0, 0, S, S, 10, 12, 16, 220);
        drawRectOutline(1, 1, S - 2, S - 2, 0, 0, 0, 140);
        SDL_SetRenderTarget(m_renderer, nullptr);
        return;
    }

    if (skin == MinoSkin::NeonWireframe) {
        drawRectFilled(2, 2, S - 4, S - 4, 6, 8, 14, 250);
        drawRectFilled(4, 4, S - 8, S - 8, base.r, base.g, base.b, 48);
        for (int k = 1; k <= 4; ++k) {
            uint8_t a = (k <= 2) ? 255 : 185;
            drawRectOutline(k, k, S - k * 2, S - k * 2, base.r, base.g, base.b, a);
        }
        ColorRGB bright = tintColor(base, 0.65f);
        drawRectFilled(S / 2 - 5, S / 2 - 5, 10, 10, bright.r, bright.g, bright.b, 255);
        SDL_SetRenderTarget(m_renderer, nullptr);
        return;
    }

    if (skin == MinoSkin::CrystalGlass) {
        ColorRGB hi = tintColor(base, 0.50f);
        ColorRGB lo = shadeColor(base, 0.62f);
        for (int row = 2; row < S - 2; ++row) {
            float t = static_cast<float>(row - 2) / static_cast<float>(S - 4);
            ColorRGB c = (t < 0.35f) ? lerpColor(hi, base, t / 0.35f) : lerpColor(base, lo, (t - 0.35f) / 0.65f);
            drawRectFilled(2, row, S - 4, 1, c.r, c.g, c.b, 232);
        }
        drawRectFilled(6, 6, S - 12, 12, 255, 255, 255, 95);
        drawRectOutline(10, 10, S - 20, S - 20, 255, 255, 255, 145);
        drawRectOutline(2, 2, S - 4, S - 4, 255, 255, 255, 165);
        drawRectOutline(0, 0, S, S, 0, 0, 0, 190);
        SDL_SetRenderTarget(m_renderer, nullptr);
        return;
    }

    if (skin == MinoSkin::Retro8Bit) {
        constexpr int PX = 8;
        ColorRGB hi = tintColor(base, 0.45f);
        ColorRGB lo = shadeColor(base, 0.52f);
        drawRectFilled(0, 0, S, S, base.r, base.g, base.b, 255);
        drawRectFilled(0, 0, S - PX, PX, hi.r, hi.g, hi.b, 255);
        drawRectFilled(0, 0, PX, S - PX, hi.r, hi.g, hi.b, 255);
        drawRectFilled(PX, S - PX, S - PX, PX, lo.r, lo.g, lo.b, 255);
        drawRectFilled(S - PX, PX, PX, S - PX, lo.r, lo.g, lo.b, 255);
        drawRectFilled(PX, PX, PX, PX, 255, 255, 255, 215);
        drawRectOutline(0, 0, S, S, 0, 0, 0, 165);
        SDL_SetRenderTarget(m_renderer, nullptr);
        return;
    }

    // ------------------------------------------------------------------------
    // Default: Classic Layered TETR.IO Beveled Mino (64x64 GPU Texture!)
    // - Vibrant TETR.IO base color
    // - Mitered bright top/left bevel & deep bottom/right shadow bevel
    // - Smoothly shaded inner face square with subtle specular shine
    // - Crisp dark 1px outer contour separating adjacent minos
    // ------------------------------------------------------------------------
    ColorRGB topLight   = tintColor(base, 0.46f);
    ColorRGB leftLight  = tintColor(base, 0.26f);
    ColorRGB rightDark  = shadeColor(base, 0.66f);
    ColorRGB bottomDark = shadeColor(base, 0.46f);
    ColorRGB faceTop    = tintColor(base, 0.14f);
    ColorRGB faceBot    = shadeColor(base, 0.86f);

    // 1. Base fill
    drawRectFilled(1, 1, S - 2, S - 2, base.r, base.g, base.b, 255);

    // 2. Mitered 4-sided 3D bevel bands (9px thick at 64x64 -> crisp 3-4px on screen!)
    constexpr int BEVEL = 9;
    for (int i = 0; i < BEVEL; ++i) {
        float t = static_cast<float>(i) / static_cast<float>(BEVEL);
        ColorRGB tc = lerpColor(topLight, tintColor(base, 0.18f), t);
        ColorRGB lc = lerpColor(leftLight, tintColor(base, 0.10f), t);
        ColorRGB rc = lerpColor(rightDark, shadeColor(base, 0.78f), t);
        ColorRGB bc = lerpColor(bottomDark, shadeColor(base, 0.62f), t);

        int inset = 2 + i;
        int span = S - inset * 2;
        if (span <= 0) break;

        // Top mitered strip
        drawRectFilled(inset, inset, span, 1, tc.r, tc.g, tc.b, 255);
        // Left mitered strip
        drawRectFilled(inset, inset, 1, span, lc.r, lc.g, lc.b, 255);
        // Bottom mitered strip
        drawRectFilled(inset, S - 1 - inset, span, 1, bc.r, bc.g, bc.b, 255);
        // Right mitered strip
        drawRectFilled(S - 1 - inset, inset, 1, span, rc.r, rc.g, rc.b, 255);
    }

    // 3. Inner square face with subtle vertical luminosity gradient
    constexpr int IN = 12;
    constexpr int INNER = S - IN * 2; // 40x40
    for (int row = 0; row < INNER; ++row) {
        float t = static_cast<float>(row) / static_cast<float>(INNER - 1);
        ColorRGB c = lerpColor(faceTop, faceBot, t);
        drawRectFilled(IN, IN + row, INNER, 1, c.r, c.g, c.b, 255);
    }

    // 4. Crisp inner double-bevel rim + subtle glossy top-left sheen
    drawRectOutline(IN, IN, INNER, INNER, bottomDark.r, bottomDark.g, bottomDark.b, 160);
    SDL_SetRenderDrawColor(m_renderer, topLight.r, topLight.g, topLight.b, 215);
    SDL_RenderDrawLine(m_renderer, IN + 1, IN + 1, IN + INNER - 2, IN + 1);
    SDL_RenderDrawLine(m_renderer, IN + 1, IN + 1, IN + 1, IN + INNER - 2);
    // Subtle specular gleam in top-left of inner face
    drawRectFilled(IN + 3, IN + 3, INNER - 6, 5, 255, 255, 255, 42);
    drawRectFilled(IN + 3, IN + 3, 7, 7, 255, 255, 255, 62);

    // 5. Crisp dark outer 1px seam separating every mino cleanly on the board
    drawRectOutline(0, 0, S, S, 0, 0, 0, 215);
    drawRectOutline(1, 1, S - 2, S - 2, 0, 0, 0, 125);

    SDL_SetRenderTarget(m_renderer, nullptr);
}

void SwitchRenderer::renderGhostToTarget(SDL_Texture* target, PieceType piece, ColorPaletteId pal) {
    if (!target) return;
    SDL_SetRenderTarget(m_renderer, target);
    SDL_SetRenderDrawBlendMode(m_renderer, SDL_BLENDMODE_BLEND);
    SDL_SetRenderDrawColor(m_renderer, 0, 0, 0, 0);
    SDL_RenderClear(m_renderer);

    constexpr int S = MINO_TEX_SIZE;
    ColorRGB gc = getPaletteColor(pal, piece);
    ColorRGB bright = tintColor(gc, 0.28f);

    if (m_hasCustomSkin && m_customSkinIsGrid6x2 && m_customSkinSheet) {
        int cellW = m_customSkinW / 6;
        int cellH = m_customSkinH / 2;
        int padX = (m_customSkinW == 768 && m_customSkinH == 256) ? 0 : std::max(1, cellW / 32);
        int padY = (m_customSkinW == 768 && m_customSkinH == 256) ? 0 : std::max(1, cellH / 32);
        SDL_Rect src{1 * cellW + padX, 1 * cellH + padY, std::max(1, cellW - padX * 2), std::max(1, cellH - padY * 2)};
        SDL_Rect dst{0, 0, S, S};
        SDL_SetTextureColorMod(m_customSkinSheet, bright.r, bright.g, bright.b);
        SDL_SetTextureAlphaMod(m_customSkinSheet, 150);
        SDL_RenderCopy(m_renderer, m_customSkinSheet, &src, &dst);
        SDL_SetTextureColorMod(m_customSkinSheet, 255, 255, 255);
        SDL_SetTextureAlphaMod(m_customSkinSheet, 255);
        SDL_SetRenderTarget(m_renderer, nullptr);
        return;
    }

    // Dark translucent interior + subtle colored veil + crisp thin bright colored outline
    drawRectFilled(2, 2, S - 4, S - 4, 8, 8, 12, 140);
    drawRectFilled(3, 3, S - 6, S - 6, gc.r, gc.g, gc.b, 44);
    for (int k = 1; k <= 3; ++k) {
        uint8_t a = (k <= 2) ? 242 : 135;
        drawRectOutline(k, k, S - k * 2, S - k * 2, bright.r, bright.g, bright.b, a);
    }
    drawRectOutline(14, 14, S - 28, S - 28, bright.r, bright.g, bright.b, 64);

    SDL_SetRenderTarget(m_renderer, nullptr);
}

void SwitchRenderer::renderHoldLockedToTarget(SDL_Texture* target) {
    if (!target) return;
    SDL_SetRenderTarget(m_renderer, target);
    SDL_SetRenderDrawBlendMode(m_renderer, SDL_BLENDMODE_BLEND);
    SDL_SetRenderDrawColor(m_renderer, 0, 0, 0, 0);
    SDL_RenderClear(m_renderer);

    constexpr int S = MINO_TEX_SIZE;
    // Slice Row 1 Col 2 (HOLD_LOCKED) when a custom 6x2 TETR.IO skin sheet is loaded!
    if (m_hasCustomSkin && m_customSkinIsGrid6x2 && m_customSkinSheet) {
        int cellW = m_customSkinW / 6;
        int cellH = m_customSkinH / 2;
        int padX = std::max(1, cellW / 32);
        int padY = std::max(1, cellH / 32);
        SDL_Rect src{2 * cellW + padX, 1 * cellH + padY, std::max(1, cellW - padX * 2), std::max(1, cellH - padY * 2)};
        SDL_Rect dst{0, 0, S, S};
        SDL_RenderCopy(m_renderer, m_customSkinSheet, &src, &dst);
        SDL_SetRenderTarget(m_renderer, nullptr);
        return;
    }
    // Authentic TETR.IO locked Hold monochrome dark charcoal beveled mino
    ColorRGB base{48, 48, 54};
    ColorRGB topLight{76, 76, 84};
    ColorRGB botDark{26, 26, 30};

    drawRectFilled(1, 1, S - 2, S - 2, base.r, base.g, base.b, 255);
    constexpr int BEVEL = 8;
    for (int i = 0; i < BEVEL; ++i) {
        int inset = 2 + i;
        int span = S - inset * 2;
        if (span <= 0) break;
        drawRectFilled(inset, inset, span, 1, topLight.r, topLight.g, topLight.b, 225);
        drawRectFilled(inset, inset, 1, span, topLight.r, topLight.g, topLight.b, 195);
        drawRectFilled(inset, S - 1 - inset, span, 1, botDark.r, botDark.g, botDark.b, 240);
        drawRectFilled(S - 1 - inset, inset, 1, span, botDark.r, botDark.g, botDark.b, 220);
    }
    drawRectFilled(12, 12, S - 24, S - 24, 42, 42, 48, 255);
    drawRectOutline(12, 12, S - 24, S - 24, 24, 24, 28, 190);
    drawRectOutline(0, 0, S, S, 0, 0, 0, 225);

    SDL_SetRenderTarget(m_renderer, nullptr);
}

void SwitchRenderer::ensureMinoTextures(MinoSkin skin, ColorPaletteId pal) {
    if (m_texturesBuilt && m_cachedSkin == skin && m_cachedPalette == pal) {
        return;
    }

    for (int i = 0; i < 8; ++i) {
        if (!m_minoTex[i]) {
            m_minoTex[i] = SDL_CreateTexture(m_renderer, SDL_PIXELFORMAT_RGBA32,
                                             SDL_TEXTUREACCESS_TARGET, MINO_TEX_SIZE, MINO_TEX_SIZE);
            if (m_minoTex[i]) SDL_SetTextureBlendMode(m_minoTex[i], SDL_BLENDMODE_BLEND);
        }
        if (!m_ghostTex[i]) {
            m_ghostTex[i] = SDL_CreateTexture(m_renderer, SDL_PIXELFORMAT_RGBA32,
                                              SDL_TEXTUREACCESS_TARGET, MINO_TEX_SIZE, MINO_TEX_SIZE);
            if (m_ghostTex[i]) SDL_SetTextureBlendMode(m_ghostTex[i], SDL_BLENDMODE_BLEND);
        }
        renderMinoToTarget(m_minoTex[i], static_cast<PieceType>(i), skin, pal);
        renderGhostToTarget(m_ghostTex[i], static_cast<PieceType>(i), pal);
    }

    if (!m_holdLockedTex) {
        m_holdLockedTex = SDL_CreateTexture(m_renderer, SDL_PIXELFORMAT_RGBA32,
                                            SDL_TEXTUREACCESS_TARGET, MINO_TEX_SIZE, MINO_TEX_SIZE);
        if (m_holdLockedTex) {
            SDL_SetTextureBlendMode(m_holdLockedTex, SDL_BLENDMODE_BLEND);
            renderHoldLockedToTarget(m_holdLockedTex);
        }
    }

    m_cachedSkin = skin;
    m_cachedPalette = pal;
    m_texturesBuilt = true;
}

void SwitchRenderer::computeBoardMotionOffset(const BoardVisualFx& fx, float animTimeSec, int& outDx, int& outDy) {
    // Spring-damper bounce + 8px..14px impact screen shake + fast board entrance applied to the ENTIRE Board + HUD assembly!
    float shakeAmp = fx.shakeTrauma * fx.shakeTrauma * 14.0f;
    float sx = (shakeAmp > 0.05f) ? (std::sin(animTimeSec * 95.0f) + std::cos(animTimeSec * 142.0f)) * 0.5f * shakeAmp : 0.0f;
    float sy = (shakeAmp > 0.05f) ? (std::cos(animTimeSec * 118.0f) - std::sin(animTimeSec * 78.0f)) * 0.5f * shakeAmp : 0.0f;
    float appearT = std::clamp(fx.boardAppearProgress, 0.0f, 1.0f);
    float invAppear = 1.0f - appearT;
    float appearOffsetY = (invAppear * invAppear * invAppear) * 56.0f;
    outDx = static_cast<int>(std::round(fx.offsetX + sx));
    outDy = static_cast<int>(std::round(fx.offsetY + sy + appearOffsetY));
}

void SwitchRenderer::drawMino(int x, int y, int size, PieceType piece,
                              MinoSkin skin, ColorPaletteId pal, uint8_t alpha) {
    (void)skin;
    (void)pal;
    int idx = static_cast<int>(piece);
    if (idx < 0 || idx >= 8) return;
    SDL_Texture* tex = m_minoTex[idx];
    if (!tex) return;

    SDL_SetTextureAlphaMod(tex, alpha);
    SDL_Rect dst{x, y, size, size};
    SDL_RenderCopy(m_renderer, tex, nullptr, &dst);
}

void SwitchRenderer::drawMinoRotated(int centerX, int centerY, int size, double angleDeg,
                                     PieceType piece, MinoSkin skin, ColorPaletteId pal, uint8_t alpha) {
    (void)skin;
    (void)pal;
    int idx = static_cast<int>(piece);
    if (idx < 0 || idx >= 8) return;
    SDL_Texture* tex = m_minoTex[idx];
    if (!tex) return;

    SDL_SetTextureAlphaMod(tex, alpha);
    SDL_Rect dst{centerX - size / 2, centerY - size / 2, size, size};
    SDL_RenderCopyEx(m_renderer, tex, nullptr, &dst, angleDeg, nullptr, SDL_FLIP_NONE);
}

void SwitchRenderer::drawGhostMino(int x, int y, int size, PieceType piece, ColorPaletteId pal) {
    (void)pal;
    int idx = static_cast<int>(piece);
    if (idx < 0 || idx >= 8) return;
    SDL_Texture* tex = m_ghostTex[idx];
    if (!tex) return;

    SDL_Rect dst{x, y, size, size};
    SDL_RenderCopy(m_renderer, tex, nullptr, &dst);
}

void SwitchRenderer::drawAdditiveGlow(int cx, int cy, int w, int h, ColorRGB col, uint8_t alpha) {
    if (!m_glowTex || alpha == 0 || w <= 0 || h <= 0) return;
    SDL_SetTextureColorMod(m_glowTex, col.r, col.g, col.b);
    SDL_SetTextureAlphaMod(m_glowTex, alpha);
    SDL_Rect dst{cx - w / 2, cy - h / 2, w, h};
    SDL_RenderCopy(m_renderer, m_glowTex, nullptr, &dst);
}

void SwitchRenderer::drawDangerX(int x, int y, int size, uint8_t alpha) {
    int m = std::max(4, size / 5);
    drawAdditiveGlow(x + size / 2, y + size / 2, size + 10, size + 10, {255, 65, 80}, clampU8(alpha / 2));
    drawThickLine(x + m, y + m, x + size - m, y + size - m, 3, 255, 92, 102, alpha);
    drawThickLine(x + size - m, y + m, x + m, y + size - m, 3, 255, 92, 102, alpha);
}

void SwitchRenderer::drawMiniPiece(PieceType piece, int boxX, int boxY, int boxW, int boxH, int cellSize,
                                   MinoSkin skin, ColorPaletteId pal, bool dimmed) {
    if (piece == PieceType::None) return;
    auto cells = getPieceCells(piece, 0, 0, 0);
    int minX = 99, maxX = -99, minY = 99, maxY = -99;
    for (const auto& c : cells) {
        minX = std::min(minX, c.x); maxX = std::max(maxX, c.x);
        minY = std::min(minY, c.y); maxY = std::max(maxY, c.y);
    }
    int pw = (maxX - minX + 1) * cellSize;
    int ph = (maxY - minY + 1) * cellSize;
    int ox = boxX + (boxW - pw) / 2;
    int oy = boxY + (boxH - ph) / 2;
    for (const auto& c : cells) {
        int px = ox + (c.x - minX) * cellSize;
        int py = oy + (c.y - minY) * cellSize;
        if (dimmed && m_holdLockedTex) {
            SDL_Rect dst{px, py, cellSize, cellSize};
            SDL_RenderCopy(m_renderer, m_holdLockedTex, nullptr, &dst);
        } else {
            drawMino(px, py, cellSize, piece, skin, pal, dimmed ? 110 : 255);
        }
    }
}

void SwitchRenderer::drawGarbageMeter(int x, int y, int height, int cellSize,
                                      int activeLines, int travelingLines, float animTimeSec) {
    const int totalPending = activeLines + travelingLines;
    if (totalPending <= 0) return;

    int clampedActive = std::clamp(activeLines, 0, VISIBLE_ROWS);
    int clampedTravel = std::clamp(travelingLines, 0, VISIBLE_ROWS - clampedActive);
    int totalClamped = clampedActive + clampedTravel;

    float pulse = 0.78f + 0.22f * std::sin(animTimeSec * 15.0f);
    drawRectFilled(x, y, 7, height, 20, 10, 12, 235);

    // 1. Active Garbage (Ready to rise on next non-clear lock -> Pulsing Scarlet Red!)
    if (clampedActive > 0) {
        int activeH = clampedActive * cellSize;
        uint8_t r = (totalPending >= 8) ? 255 : 239;
        uint8_t g = (totalPending >= 8) ? 52  : 68;
        uint8_t b = (totalPending >= 8) ? 76  : 68;
        drawRectFilled(x + 1, y + height - activeH, 5, activeH, r, g, b, clampU8(static_cast<int>(pulse * 255.0f)));
        drawRectFilledAdd(x - 2, y + height - activeH, 11, activeH, r, g, b, clampU8(static_cast<int>(pulse * 85.0f)));
    }

    // 2. Traveling Garbage (20F / 333ms travel window -> Translucent Amber-Yellow stacked above active!)
    if (clampedTravel > 0) {
        int travelH = clampedTravel * cellSize;
        int travelTop = y + height - (clampedActive + clampedTravel) * cellSize;
        drawRectFilled(x + 1, travelTop, 5, travelH, 250, 204, 21, 195);
        drawRectFilledAdd(x - 1, travelTop, 9, travelH, 250, 204, 21, 48);
    }

    // Cell segmentation lines
    for (int i = 1; i < totalClamped; ++i) {
        drawRectFilled(x + 1, y + height - i * cellSize, 5, 2, 0, 0, 0, 155);
    }

    // Official TETR.IO 8-Line Garbage Cap Marker
    int capY = y + height - 8 * cellSize;
    drawRectFilled(x - 2, capY - 1, 11, 2, 140, 229, 255, 220);
}

void SwitchRenderer::drawBoardMatrix(const TetrisEngine& engine, const BoardVisualFx& fx,
                                     int boardX, int boardY, int cellSize,
                                     const GameConfig& cfg, bool drawDojoTarget, float animTimeSec) {
    const int boardW = BOARD_COLS * cellSize;
    const int skylineOff = PEEK_ROWS * cellSize;
    const int totalH = (VISIBLE_ROWS + PEEK_ROWS) * cellSize;
    const int visH = VISIBLE_ROWS * cellSize;

    // Motion offset (bounce + shake) is applied at the full assembly level by caller
    const int bx = boardX;
    const int by = boardY;
    const int skylineY = by + skylineOff;

    // 1. Rapid Red B2B Break Border Flash (360ms) OR Pulsing Golden/Orange B2B Aura (b2b >= 2)
    float b2bBreakRatio = (fx.b2bBreakFlashElapsed >= 0.0f)
        ? std::clamp(1.0f - (fx.b2bBreakFlashElapsed / 0.36f), 0.0f, 1.0f)
        : 0.0f;

    if (b2bBreakRatio > 0.01f && !fx.explosion.active) {
        ColorRGB redFlash{255, 42, 68};
        for (int g = 6; g >= 1; --g) {
            uint8_t ga = clampU8(static_cast<int>((22 + (7 - g) * 22) * b2bBreakRatio));
            int pad = g * 4;
            drawRectFilledAdd(bx - pad, skylineY, pad, visH + pad, redFlash.r, redFlash.g, redFlash.b, ga);
            drawRectFilledAdd(bx + boardW, skylineY, pad, visH + pad, redFlash.r, redFlash.g, redFlash.b, ga);
            drawRectFilledAdd(bx - pad, by + totalH, boardW + pad * 2, pad, redFlash.r, redFlash.g, redFlash.b, ga);
        }
    } else if (fx.b2bLevel >= 2 && !fx.explosion.active) {
        float pulse = 0.65f + 0.35f * std::sin(animTimeSec * 7.5f);
        float intensity = std::min(1.45f, 0.85f + 0.14f * static_cast<float>(fx.b2bLevel - 2));
        ColorRGB aura = (fx.b2bLevel >= 4)
            ? ColorRGB{255, 166, 43}   // Blazing golden-orange
            : ColorRGB{255, 204, 56};  // Warm TETR.IO gold

        for (int g = 6; g >= 1; --g) {
            uint8_t ga = clampU8(static_cast<int>((18 + (7 - g) * 18) * pulse * intensity));
            int pad = g * 4;
            drawRectFilledAdd(bx - pad, skylineY, pad, visH + pad, aura.r, aura.g, aura.b, ga);
            drawRectFilledAdd(bx + boardW, skylineY, pad, visH + pad, aura.r, aura.g, aura.b, ga);
            drawRectFilledAdd(bx - pad, by + totalH, boardW + pad * 2, pad, aura.r, aura.g, aura.b, ga);
        }
        uint8_t ca = clampU8(static_cast<int>(175.0f * pulse * intensity));
        drawAdditiveGlow(bx, by + totalH, 86, 86, aura, ca);
        drawAdditiveGlow(bx + boardW, by + totalH, 86, 86, aura, ca);
    } else if (fx.b2bLevel == 1 && !fx.explosion.active) {
        // Subtle cyan-white armed B2B sheen after 1st Quad/T-Spin
        float pulse = 0.55f + 0.45f * std::sin(animTimeSec * 5.0f);
        uint8_t ga = clampU8(static_cast<int>(42.0f * pulse));
        drawRectFilledAdd(bx - 6, skylineY, 6, visH + 6, 140, 229, 255, ga);
        drawRectFilledAdd(bx + boardW, skylineY, 6, visH + 6, 140, 229, 255, ga);
        drawRectFilledAdd(bx - 6, by + totalH, boardW + 12, 6, 140, 229, 255, ga);
    }

    // 2. Pure Black Playfield Surface (#000000) & Ultra-Subtle Grid (rgba(255,255,255,0.06) -> alpha 15)
    drawRectFilled(bx, skylineY, boardW, visH, 0, 0, 0, 255);
    SDL_SetRenderDrawColor(m_renderer, 255, 255, 255, 15);
    for (int c = 1; c < BOARD_COLS; ++c) {
        SDL_RenderDrawLine(m_renderer, bx + c * cellSize, skylineY, bx + c * cellSize, by + totalH);
    }
    for (int r = 1; r < VISIBLE_ROWS; ++r) {
        SDL_RenderDrawLine(m_renderer, bx, skylineY + r * cellSize, bx + boardW, skylineY + r * cellSize);
    }
    // Faint open-top skyline hairline
    SDL_SetRenderDrawColor(m_renderer, 255, 255, 255, 36);
    SDL_RenderDrawLine(m_renderer, bx, skylineY, bx + boardW, skylineY);

    // 3. Danger Zone Top + Upper Side Red Border Pulse & Top-Out Red X Indicators (height >= 15, hyper >= 17)
    const bool isDangerNow = fx.inDanger || fx.maxStackHeight >= 15;
    const bool isHyperNow = fx.hyperDanger || fx.maxStackHeight >= 17;
    if (isDangerNow && !fx.explosion.active) {
        float pulseFreq = isHyperNow ? 16.0f : 9.5f;
        float warnPulse = 0.45f + 0.55f * (0.5f + 0.5f * std::sin(animTimeSec * pulseFreq));
        uint8_t topGlowA = clampU8(static_cast<int>(warnPulse * (isHyperNow ? 155.0f : 96.0f)));
        uint8_t edgeA = clampU8(static_cast<int>(warnPulse * (isHyperNow ? 245.0f : 210.0f)));
        int sideSpan = cellSize * 5;
        // Pulsing red top-edge glow + upper side-wall alert bars (SDL_BLENDMODE_ADD)
        drawRectFilledAdd(bx, skylineY, boardW, isHyperNow ? 24 : 14, 239, 45, 68, topGlowA);
        drawRectFilledAdd(bx - 4, skylineY, 4, sideSpan, 255, 45, 68, clampU8(static_cast<int>(warnPulse * 140.0f)));
        drawRectFilledAdd(bx + boardW, skylineY, 4, sideSpan, 255, 45, 68, clampU8(static_cast<int>(warnPulse * 140.0f)));
        drawThickLine(bx, skylineY, bx + boardW, skylineY, isHyperNow ? 3 : 2, 255, 64, 82, edgeA);
        drawThickLine(bx, skylineY, bx, skylineY + sideSpan, isHyperNow ? 3 : 2, 255, 64, 82, edgeA);
        drawThickLine(bx + boardW, skylineY, bx + boardW, skylineY + sideSpan, isHyperNow ? 3 : 2, 255, 64, 82, edgeA);
        uint8_t wa = clampU8(static_cast<int>(warnPulse * 225.0f));
        for (int sc = 3; sc <= 6; ++sc) {
            drawDangerX(bx + sc * cellSize, skylineY, cellSize, wa);
        }
    }

    // 4. Hard Drop Vertical Trail (280ms bold fading column + glowing core + landing flare, SDL_BLENDMODE_ADD!)
    if (fx.trail.active && fx.trail.elapsed < 0.28f) {
        const float tNorm = std::clamp(1.0f - (fx.trail.elapsed / 0.28f), 0.0f, 1.0f);
        const float easeFade = tNorm * (0.45f + 0.55f * tNorm);
        const ColorRGB col = fx.trail.color;
        for (const auto& c : fx.trail.cells) {
            int topRow = std::max(0, fx.trail.startY - (BUFFER_ROWS - PEEK_ROWS));
            int botRow = c.y - (BUFFER_ROWS - PEEK_ROWS);
            if (botRow < 0) continue;
            int yTop = by + topRow * cellSize;
            int yBot = by + (botRow + 1) * cellSize;
            int trailH = std::max(cellSize, yBot - yTop);
            int cx = bx + c.x * cellSize;

            // Direct stepped vertical gradient bars (guaranteed vibrant on Switch even without beam texture!)
            constexpr int BANDS = 6;
            for (int b = 0; b < BANDS; ++b) {
                float frac = static_cast<float>(b + 1) / static_cast<float>(BANDS);
                int by0 = yTop + (trailH * b) / BANDS;
                int by1 = yTop + (trailH * (b + 1)) / BANDS;
                int bh = std::max(1, by1 - by0);
                uint8_t ba = clampU8(static_cast<int>(easeFade * frac * frac * 150.0f));
                drawRectFilledAdd(cx + 1, by0, std::max(2, cellSize - 2), bh, col.r, col.g, col.b, ba);
            }

            if (m_beamTex) {
                SDL_SetTextureColorMod(m_beamTex, col.r, col.g, col.b);
                SDL_SetTextureAlphaMod(m_beamTex, clampU8(static_cast<int>(easeFade * 205.0f)));
                SDL_Rect dst{cx, yTop, cellSize, trailH};
                SDL_RenderCopy(m_renderer, m_beamTex, nullptr, &dst);

                SDL_SetTextureColorMod(m_beamTex, 255, 255, 255);
                SDL_SetTextureAlphaMod(m_beamTex, clampU8(static_cast<int>(easeFade * tNorm * 195.0f)));
                int coreH = std::max(cellSize, (trailH * 2) / 3);
                SDL_Rect coreDst{cx + 3, yBot - coreH, std::max(2, cellSize - 6), coreH};
                SDL_RenderCopy(m_renderer, m_beamTex, nullptr, &coreDst);
            }
            // Bright horizontal impact flash right at landing edge
            drawRectFilledAdd(cx - 2, yBot - 4, cellSize + 4, 6, 255, 255, 255,
                              clampU8(static_cast<int>(tNorm * tNorm * 185.0f)));
            drawAdditiveGlow(cx + cellSize / 2, yBot - 2, cellSize * 2 + 8, cellSize + 8, col,
                             clampU8(static_cast<int>(easeFade * 165.0f)));
        }
    }

    // 5. Locked Blocks, Solid Fatigue Bedrock, Dojo Target Pocket, Ghost Piece & Active Piece
    if (!fx.explosion.active) {
        const auto& brd = engine.board();
        const int solidStartRow = TOTAL_ROWS - engine.solidFloorRows();
        const bool invisActive = engine.isInvisibleModActive();
        const uint8_t invisAlpha = (fx.invisibleRevealTimer > 0.0f)
            ? clampU8(static_cast<int>((fx.invisibleRevealTimer / 0.42f) * 165.0f))
            : 0;

        for (int r = BUFFER_ROWS - PEEK_ROWS; r < TOTAL_ROWS; ++r) {
            int drawY = r - (BUFFER_ROWS - PEEK_ROWS);
            int cellPy = by + drawY * cellSize;
            if (r >= solidStartRow) {
                for (int c = 0; c < BOARD_COLS; ++c) {
                    int cellPx = bx + c * cellSize;
                    drawRectFilled(cellPx, cellPy, cellSize, cellSize, 38, 40, 52, 255);
                    drawRectOutline(cellPx + 1, cellPy + 1, cellSize - 2, cellSize - 2, 239, 68, 68, 120);
                }
                continue;
            }
            if (invisActive && invisAlpha == 0) continue;
            uint8_t minoA = invisActive ? invisAlpha : 255;
            for (int c = 0; c < BOARD_COLS; ++c) {
                if (brd[r][c] != PieceType::None) {
                    drawMino(bx + c * cellSize, cellPy, cellSize, brd[r][c], cfg.skin, cfg.palette, minoA);
                }
            }
        }

        // Spin / Opener Dojo golden target blueprint
        if (drawDojoTarget && engine.mode() == GameMode::Dojo) {
            const DrillStage* st = engine.currentDojoStage();
            if (st) {
                auto tCells = getPieceCells(st->piece, st->targetX, st->targetY, st->targetRotation);
                float pulse = 0.55f + 0.40f * std::sin(animTimeSec * 8.0f);
                uint8_t fa = clampU8(static_cast<int>((0.16f + pulse * 0.14f) * 255.0f));
                uint8_t oa = clampU8(static_cast<int>((0.72f + pulse * 0.28f) * 255.0f));
                for (const auto& tc : tCells) {
                    int drawY = tc.y - (BUFFER_ROWS - PEEK_ROWS);
                    if (drawY >= 0 && drawY < VISIBLE_ROWS + PEEK_ROWS) {
                        drawRectFilledAdd(bx + tc.x * cellSize + 1, by + drawY * cellSize + 1,
                                          cellSize - 2, cellSize - 2, 250, 204, 21, fa);
                        drawDashedRect(bx + tc.x * cellSize + 2, by + drawY * cellSize + 2,
                                       cellSize - 4, cellSize - 4, 250, 204, 21, oa);
                    }
                }
            }
        }

        // Pre-Rendered Translucent Ghost Piece
        if (cfg.showGhost && !engine.isFinished()) {
            int gy = engine.getGhostY();
            if (gy != engine.active().y) {
                auto gCells = getPieceCells(engine.active().type, engine.active().x, gy, engine.active().rotation);
                for (const auto& c : gCells) {
                    int drawY = c.y - (BUFFER_ROWS - PEEK_ROWS);
                    if (drawY >= 0 && drawY < VISIBLE_ROWS + PEEK_ROWS) {
                        drawGhostMino(bx + c.x * cellSize, by + drawY * cellSize, cellSize, engine.active().type, cfg.palette);
                    }
                }
            }
        }

        // Active Falling Piece (with subtle lock-delay darkening)
        if (!engine.isFinished()) {
            uint8_t activeA = clampU8(static_cast<int>((1.0f - fx.lockProgress * 0.22f) * 255.0f));
            auto aCells = getPieceCells(engine.active().type, engine.active().x, engine.active().y, engine.active().rotation);
            for (const auto& c : aCells) {
                int drawY = c.y - (BUFFER_ROWS - PEEK_ROWS);
                if (drawY >= 0 && drawY < VISIBLE_ROWS + PEEK_ROWS) {
                    drawMino(bx + c.x * cellSize, by + drawY * cellSize, cellSize, engine.active().type, cfg.skin, cfg.palette, activeA);
                }
            }
        }
    }

    // 5b. Additive White Lock Flash on 4 locked cells (alpha 0.92 -> 0 in 180ms, SDL_BLENDMODE_ADD!)
    for (const auto& lkf : fx.lockFlashes) {
        if (!lkf.active || lkf.elapsed >= 0.18f) continue;
        float tNorm = std::clamp(1.0f - (lkf.elapsed / 0.18f), 0.0f, 1.0f);
        float a = 0.92f * tNorm * tNorm;
        uint8_t ua = clampU8(static_cast<int>(a * 255.0f));
        uint8_t rimA = clampU8(static_cast<int>(tNorm * 135.0f));
        for (const auto& c : lkf.cells) {
            int drawY = c.y - (BUFFER_ROWS - PEEK_ROWS);
            if (drawY >= 0 && drawY < VISIBLE_ROWS + PEEK_ROWS) {
                int lx = bx + c.x * cellSize;
                int ly = by + drawY * cellSize;
                drawRectFilledAdd(lx - 2, ly - 2, cellSize + 4, cellSize + 4, 255, 255, 255, rimA);
                drawRectFilledAdd(lx, ly, cellSize, cellSize, 255, 255, 255, ua);
            }
        }
    }

    // 6. Blazing White Line-Clear Flash Bars (shrinks vertically 100% -> 0% in 260ms, SDL_BLENDMODE_ADD!)
    for (const auto& lf : fx.lineFlashes) {
        if (!lf.active || lf.elapsed >= 0.26f) continue;
        int drawY = lf.boardRow - (BUFFER_ROWS - PEEK_ROWS);
        if (drawY >= 0 && drawY < VISIBLE_ROWS + PEEK_ROWS) {
            float progress = std::clamp(lf.elapsed / 0.26f, 0.0f, 1.0f);
            float hRatio = std::max(0.0f, 1.0f - progress * progress);
            int rowTop = by + drawY * cellSize;
            int coreH = std::max(2, static_cast<int>(cellSize * hRatio));
            int coreY = rowTop + (cellSize - coreH) / 2;

            // Wide blazing additive bloom halo around cleared line
            drawRectFilledAdd(bx - 18, rowTop - 6, boardW + 36, cellSize + 12,
                              255, 255, 255, clampU8(static_cast<int>(hRatio * 145.0f)));
            // Pure white vertically shrinking flash strip
            drawRectFilledAdd(bx - 4, coreY, boardW + 8, coreH,
                              255, 255, 255, clampU8(static_cast<int>((0.35f + 0.65f * hRatio) * 255.0f)));
        }
    }

    // 7. ZEN Auto-Clear White Veil
    if (fx.zenFlashAlpha > 0.01f) {
        drawRectFilledAdd(bx, skylineY, boardW, visH, 255, 255, 255, clampU8(static_cast<int>(fx.zenFlashAlpha * 75.0f)));
    }

    // 8. 192-Pool Bright Glowing Square Particles (Solid crisp square + SDL_BLENDMODE_ADD bloom + hot core!)
    for (const auto& p : fx.particles) {
        if (!p.active) continue;
        float frac = std::clamp(p.life / std::max(0.01f, p.maxLife), 0.0f, 1.0f);
        uint8_t a = clampU8(static_cast<int>(frac * 255.0f));
        int sz = std::max(3, static_cast<int>(p.size * (0.50f + 0.50f * frac)));
        int px = bx + static_cast<int>(p.x);
        int py = by + static_cast<int>(p.y);

        drawAdditiveGlow(px, py, sz * 5, sz * 5, p.color, clampU8(static_cast<int>(frac * 200.0f)));
        drawRectFilled(px - sz / 2, py - sz / 2, sz, sz, p.color.r, p.color.g, p.color.b, a);
        drawRectFilledAdd(px - sz / 2, py - sz / 2, sz, sz, p.color.r, p.color.g, p.color.b, clampU8(static_cast<int>(frac * 215.0f)));
        if (sz >= 4) {
            drawRectFilledAdd(px - sz / 4, py - sz / 4, std::max(2, sz / 2), std::max(2, sz / 2),
                              255, 255, 255, clampU8(static_cast<int>(frac * 230.0f)));
        }
    }

    // 9. Incoming 2-Stage (Amber Traveling -> Crimson Active) Garbage Gauge + 8-Cap Line on Outer-Left Edge
    drawGarbageMeter(bx - 9, skylineY, visH, cellSize, engine.activeGarbage(), engine.travelingGarbage(), animTimeSec);

    // 10. Iconic TETR.IO Open-Top 2px Border (red on B2B break, electric teal on Surge>=4, golden during B2B>=2!)
    ColorRGB borderCol{255, 255, 255};
    uint8_t borderA = 255;
    if (fx.explosion.active) {
        borderCol = {239, 68, 68};
        borderA = clampU8(static_cast<int>(std::max(0.25f, 1.0f - fx.explosion.elapsed * 0.65f) * 255.0f));
    } else if (b2bBreakRatio > 0.05f) {
        borderCol = {255, 42, 68};
    } else if (fx.surgeCharged >= 4) {
        borderCol = {72, 235, 224}; // Season 2 Surge Charged Electric Teal
    } else if (fx.b2bLevel >= 2) {
        borderCol = {255, 212, 59}; // Warm TETR.IO Gold
    }
    drawThickLine(bx, skylineY, bx, by + totalH, 2, borderCol.r, borderCol.g, borderCol.b, borderA);
    drawThickLine(bx, by + totalH, bx + boardW, by + totalH, 2, borderCol.r, borderCol.g, borderCol.b, borderA);
    drawThickLine(bx + boardW, skylineY, bx + boardW, by + totalH, 2, borderCol.r, borderCol.g, borderCol.b, borderA);

    // 10b. TETR.IO Damage Numbers / Cumulative Spike Counter directly over cleared lines!
    for (size_t di = 0; di < fx.damageNumbers.size(); ++di) {
        const auto& d = fx.damageNumbers[di];
        if (!d.active) continue;

        // Visible alpha: 1.0 during 120ms pop + 850ms hold, smooth fade over 350ms
        float alpha = 1.0f;
        if (d.elapsedSinceHit > 0.97f) {
            float fadeT = (d.elapsedSinceHit - 0.97f) / 0.35f;
            if (fadeT >= 1.0f) continue;
            alpha = std::max(0.0f, 1.0f - fadeT);
        }
        uint8_t ua = clampU8(static_cast<int>(alpha * 255.0f));
        if (ua < 6) continue;

        // Big TETR.IO pop scale 1.65 -> 1.0 in 120ms
        float popT = std::clamp(d.popElapsed / 0.12f, 0.0f, 1.0f);
        float easedPop = 1.0f - (1.0f - popT) * (1.0f - popT);
        float popScale = 1.65f - 0.65f * easedPop;

        // Tier color, size growth & progressive jitter as spike climbs
        ColorRGB col{255, 255, 255};
        float jitterPx = 0.0f;
        if (d.value >= 11) {
            col = {255, 49, 75}; // Blazing Crimson Red
            jitterPx = std::min(6.5f, 3.0f + static_cast<float>(d.value - 10) * 0.45f);
        } else if (d.value >= 7) {
            col = {255, 138, 30}; // Fiery Orange
            jitterPx = 1.8f + static_cast<float>(d.value - 7) * 0.38f;
        } else if (d.value >= 4) {
            col = {255, 225, 53}; // Bright Yellow
            jitterPx = 0.9f + static_cast<float>(d.value - 4) * 0.28f;
        }

        float sizeBoost = 1.48f + std::min(1.05f, static_cast<float>(std::max(0, d.value - 1)) * 0.085f);
        float cellScale = static_cast<float>(cellSize) / 26.0f;
        float finalScale = popScale * sizeBoost * cellScale;

        int jx = 0, jy = 0;
        if (jitterPx > 0.05f) {
            float phase = animTimeSec * 88.0f + static_cast<float>(di) * 2.1f;
            jx = static_cast<int>(std::round((std::sin(phase) + std::cos(phase * 1.47f)) * 0.5f * jitterPx * alpha));
            jy = static_cast<int>(std::round((std::cos(phase * 1.21f) - std::sin(phase * 0.83f)) * 0.5f * jitterPx * alpha));
        }

        int drawX = bx + std::clamp(static_cast<int>(d.x), cellSize * 2, boardW - cellSize * 2) + jx;
        int drawY = by + std::clamp(static_cast<int>(d.y + d.riseOffset), skylineOff + cellSize, totalH - cellSize) + jy;
        std::string txt = std::to_string(d.value);

        // Bold additive aura behind damage numbers
        drawAdditiveGlow(drawX, drawY + 12,
                         static_cast<int>(78.0f * finalScale),
                         static_cast<int>(64.0f * finalScale),
                         col, clampU8(static_cast<int>(alpha * (d.value >= 7 ? 210.0f : 155.0f))));
        // Thick black outline + massive scaled bold number with additive bloom
        drawScaledText(m_fontBig, txt, drawX - 3, drawY - 12, {4, 4, 8, ua}, finalScale, 1, false);
        drawScaledText(m_fontBig, txt, drawX + 3, drawY - 12, {4, 4, 8, ua}, finalScale, 1, false);
        drawScaledText(m_fontBig, txt, drawX, drawY - 15, {4, 4, 8, ua}, finalScale, 1, false);
        drawScaledText(m_fontBig, txt, drawX, drawY - 9, {4, 4, 8, ua}, finalScale, 1, false);
        drawScaledText(m_fontBig, txt, drawX, drawY - 12, {col.r, col.g, col.b, ua}, finalScale, 1, true);
    }

    // 10c. Blitz LEVEL UP / Zenith Tower FLOOR UP / Fatigue Alert Banner
    if (fx.levelUpBannerTimer > 0.0f && !fx.explosion.active) {
        float alpha = std::clamp(fx.levelUpBannerTimer / 0.30f, 0.0f, 1.0f);
        float age = std::max(0.0f, 1.45f - fx.levelUpBannerTimer);
        float popScale = (age < 0.16f) ? (1.35f - 0.35f * (age / 0.16f)) : 1.0f;
        uint8_t ua = clampU8(static_cast<int>(alpha * 255.0f));
        int ly = skylineY + cellSize * 3;
        std::string bTitle = fx.bannerTitle.empty() ? "LEVEL UP" : fx.bannerTitle;
        std::string bSub = fx.bannerSub.empty() ? ("BLITZ LEVEL " + std::to_string(fx.levelUpNumber)) : fx.bannerSub;
        ColorRGB bCol = (bTitle.rfind("FATIGUE", 0) == 0) ? ColorRGB{255, 78, 92} : ColorRGB{250, 204, 21};
        drawAdditiveGlow(bx + boardW / 2, ly + 16, boardW - 12, 48, bCol, clampU8(static_cast<int>(alpha * 135.0f)));
        drawScaledText(m_fontHeader, bTitle, bx + boardW / 2, ly, {bCol.r, bCol.g, bCol.b, ua}, popScale, 1, true);
        drawText(m_fontTiny, bSub, bx + boardW / 2, ly + 30, {255, 255, 255, ua}, 1);
    }

    // 11. Lock Delay Bar underneath open-top bottom border
    if (fx.lockProgress > 0.02f && !engine.isFinished() && !fx.explosion.active) {
        int barW = static_cast<int>(boardW * (1.0f - fx.lockProgress));
        drawRectFilled(bx, by + totalH + 4, barW, 3, 250, 204, 21, 245);
        drawRectFilledAdd(bx, by + totalH + 3, barW, 5, 255, 196, 36, 95);
    }

    // 12. Authentic TETR.IO Top-Out Shatter Explosion (Additive Glow + Spinning Mino Shards!)
    if (fx.explosion.active) {
        if (fx.explosion.flashAlpha > 0.01f) {
            drawRectFilledAdd(bx - 24, by - 14, boardW + 48, totalH + 28,
                              255, 72, 72, clampU8(static_cast<int>(fx.explosion.flashAlpha * 185.0f)));
            drawAdditiveGlow(bx + boardW / 2, by + static_cast<int>(totalH * 0.46f),
                             boardW * 2, totalH, {255, 235, 220},
                             clampU8(static_cast<int>(fx.explosion.flashAlpha * 210.0f)));
        }
        uint8_t ringA = clampU8(static_cast<int>((1.0f - fx.explosion.elapsed / fx.explosion.duration) * 235.0f));
        drawCircleOutline(bx + boardW / 2, by + static_cast<int>(totalH * 0.46f),
                          static_cast<int>(fx.explosion.shockwaveRadius), 255, 220, 200, ringA);
        for (const auto& s : fx.explosion.shards) {
            uint8_t a = clampU8(static_cast<int>(s.alpha * 255.0f));
            int sz = std::max(6, static_cast<int>(s.size));
            double deg = static_cast<double>(s.angle) * (180.0 / 3.14159265);
            drawMinoRotated(bx + static_cast<int>(s.x), by + static_cast<int>(s.y),
                            sz, deg, s.piece, cfg.skin, cfg.palette, a);
        }
        for (const auto& sp : fx.explosion.sparks) {
            if (sp.life <= 0.0f) continue;
            float frac = std::clamp(sp.life / sp.maxLife, 0.0f, 1.0f);
            uint8_t a = clampU8(static_cast<int>(frac * 255.0f));
            int sz = std::max(2, static_cast<int>(sp.size));
            int sxp = bx + static_cast<int>(sp.x);
            int syp = by + static_cast<int>(sp.y);
            drawAdditiveGlow(sxp, syp, sz * 4, sz * 4, sp.color, clampU8(static_cast<int>(frac * 190.0f)));
            drawRectFilledAdd(sxp - sz / 2, syp - sz / 2, sz, sz, sp.color.r, sp.color.g, sp.color.b, a);
        }
    }
}

// ============================================================================
// 3-2-1-GO! Fast Zoom-Out Countdown Overlay Centered on Playfield
// ============================================================================
void SwitchRenderer::drawCountdownOverlay(int centerX, int centerY, const UiState& ui) {
    std::string label;
    float localT = 0.0f;
    float alpha = 1.0f;
    bool isGo = false;

    if (ui.screen == AppScreen::Countdown) {
        float t = ui.countdownTimerSec;
        if (t < 0.60f) {
            label = "3";
            localT = t / 0.60f;
        } else if (t < 1.20f) {
            label = "2";
            localT = (t - 0.60f) / 0.60f;
        } else if (t < 1.80f) {
            label = "1";
            localT = (t - 1.20f) / 0.60f;
        } else {
            label = "GO!";
            localT = (t - 1.80f) / 0.30f;
            isGo = true;
        }
        alpha = (localT > 0.80f && !isGo) ? std::max(0.0f, 1.0f - (localT - 0.80f) / 0.20f) : 1.0f;
    } else if (ui.goFlashTimerSec > 0.0f) {
        label = "GO!";
        isGo = true;
        localT = 1.0f;
        alpha = std::clamp(ui.goFlashTimerSec / 0.35f, 0.0f, 1.0f);
    } else {
        return;
    }

    float easeOut = 1.0f - (1.0f - std::clamp(localT * 2.4f, 0.0f, 1.0f)) * (1.0f - std::clamp(localT * 2.4f, 0.0f, 1.0f));
    float scale = (isGo ? 2.15f : 2.35f) - (isGo ? 0.55f : 0.75f) * easeOut;
    ColorRGB col = isGo ? ColorRGB{82, 232, 168} : ColorRGB{255, 255, 255};
    uint8_t ua = clampU8(static_cast<int>(alpha * 255.0f));
    if (ua < 6) return;

    drawAdditiveGlow(centerX, centerY, static_cast<int>(130.0f * scale), static_cast<int>(100.0f * scale),
                     col, clampU8(static_cast<int>(alpha * (isGo ? 160.0f : 110.0f))));
    int ty = centerY - static_cast<int>(18.0f * scale);
    drawScaledText(m_fontBig, label, centerX - 2, ty, {0, 0, 0, ua}, scale, 1, false);
    drawScaledText(m_fontBig, label, centerX + 2, ty, {0, 0, 0, ua}, scale, 1, false);
    drawScaledText(m_fontBig, label, centerX, ty - 2, {0, 0, 0, ua}, scale, 1, false);
    drawScaledText(m_fontBig, label, centerX, ty + 2, {0, 0, 0, ua}, scale, 1, false);
    drawScaledText(m_fontBig, label, centerX, ty, {col.r, col.g, col.b, ua}, scale, 1, true);
}

// ============================================================================
// Solo Gameplay (Exact TetrioBoardFrame.tsx Layout!)
// ============================================================================
void SwitchRenderer::drawSoloGameplay(const TetrisEngine& engine, const BoardVisualFx& fx,
                                      const GameConfig& cfg, const SaveRecords& rec, const UiState& ui, float animTimeSec) {
    (void)rec;
    // Apply spring-damper Board Bounce + Impact Shake to the ENTIRE Board + HOLD + NEXT + HUD assembly!
    int ox = 0, oy = 0;
    computeBoardMotionOffset(fx, animTimeSec, ox, oy);
    const int bx = SOLO_BOARD_X + ox;
    const int by = SOLO_BOARD_Y + oy;
    const int skylineY = by + PEEK_ROWS * SOLO_CELL;
    const int bottomY  = by + SOLO_BOARD_H;
    const int centerX  = bx + SOLO_BOARD_W / 2;
    const int sideW = 112;

    // 1. Center Playfield Canvas
    drawBoardMatrix(engine, fx, bx, by, SOLO_CELL, cfg, true, animTimeSec);
    if (ui.screen == AppScreen::Countdown || ui.goFlashTimerSec > 0.0f) {
        drawCountdownOverlay(centerX, skylineY + (VISIBLE_ROWS * SOLO_CELL) / 2, ui);
    }

    // 2. Attached Flush Left Wing: Chamfered HOLD + Animated Callout + B2B Charge Badge + Bottom-Left Telemetry
    drawChamferedHoldBox(bx - sideW, skylineY, sideW, 92, engine.hold(),
                         !engine.holdUsed() && engine.isHoldAllowed(), 16, cfg.skin, cfg.palette);

    drawAnimatedCallout(bx - 4, skylineY + 112, fx.callout);

    if (engine.stats().b2b >= 2) {
        drawB2BChargeBadge(bx, skylineY + 230, 146, engine.stats().b2b - 1, animTimeSec);
    }

    const auto& st = engine.stats();
    char buf[128];

    int lx = bx - 16;
    drawText(m_fontTiny, "INPUTS", lx, bottomY - 178, {161, 161, 170, 255}, 2);
    std::snprintf(buf, sizeof(buf), "%d  %.2f/P", st.keysPressed, st.kpp);
    drawText(m_fontBody, buf, lx, bottomY - 162, {255, 255, 255, 255}, 2);

    drawText(m_fontTiny, "FINESSE", lx, bottomY - 134, {161, 161, 170, 255}, 2);
    std::snprintf(buf, sizeof(buf), "%.1f%%  %dF", st.finessePercent, st.finesseFaults);
    SDL_Color finCol = (st.finesseFaults == 0) ? SDL_Color{82, 232, 168, 255} : SDL_Color{250, 204, 21, 255};
    drawText(m_fontSmall, buf, lx, bottomY - 118, finCol, 2);

    drawText(m_fontTiny, "PPS", lx, bottomY - 90, {161, 161, 170, 255}, 2);
    std::snprintf(buf, sizeof(buf), "%.2f", st.pps);
    drawText(m_fontHeader, buf, lx, bottomY - 76, {82, 189, 147, 255}, 2);

    drawText(m_fontTiny, "SPINS / PC", lx, bottomY - 42, {161, 161, 170, 255}, 2);
    std::snprintf(buf, sizeof(buf), "%dT  %dA  %dPC", st.tspins, st.allSpins, st.allClears);
    drawText(m_fontSmall, buf, lx, bottomY - 26, {213, 129, 211, 255}, 2);

    // 3. Attached Flush Right Wing: Chamfered NEXT 5 + Bottom-Right APM / PIECES
    auto q = engine.nextQueue();
    drawChamferedNextBox(bx + SOLO_BOARD_W, skylineY, sideW, 336, q, 5, 16, cfg.skin, cfg.palette);

    int rx = bx + SOLO_BOARD_W + 16;
    drawText(m_fontTiny, "APM", rx, bottomY - 134, {161, 161, 170, 255});
    std::snprintf(buf, sizeof(buf), "%.1f", st.apm);
    drawText(m_fontHeader, buf, rx, bottomY - 118, {255, 255, 255, 255});

    drawText(m_fontTiny, "PIECES", rx, bottomY - 80, {161, 161, 170, 255});
    drawText(m_fontBody, std::to_string(st.pieces), rx, bottomY - 64, {228, 228, 231, 255});

    drawText(m_fontTiny, "MAX COMBO", rx, bottomY - 36, {161, 161, 170, 255});
    drawText(m_fontSmall, std::to_string(st.maxCombo), rx, bottomY - 20, {140, 229, 194, 255});

    // 4. Centered Bottom Footer Directly Under Board
    std::string topStat;
    std::string bigVal;
    std::string bigLabel;
    int pips = 0;

    if (engine.mode() == GameMode::Sprint40) {
        topStat = formatTimeMs(st.elapsedMs);
        bigVal = std::to_string(std::max(0, st.targetLines - st.lines));
        bigLabel = "40L LEFT";
        pips = std::clamp((st.lines * 5) / 40, 0, 5);
    } else if (engine.mode() == GameMode::Blitz) {
        std::snprintf(buf, sizeof(buf), "%lld PTS · LV %d", static_cast<long long>(st.score), st.level);
        topStat = buf;
        bigVal = formatTimeMs(st.timeRemainingMs);
        bigLabel = "BLITZ";
        pips = std::clamp((st.level + 2) / 3, 0, 5);
    } else if (engine.mode() == GameMode::ZenithTower) {
        topStat = getZenithFloorName(st.zenithFloor);
        std::snprintf(buf, sizeof(buf), "%.1fm", st.altitudeM);
        bigVal = buf;
        bigLabel = "ZENITH ALTITUDE";
        pips = std::clamp((st.zenithFloor + 1) / 2, 0, 5);
    } else if (engine.mode() == GameMode::AllClear) {
        topStat = formatTimeMs(st.elapsedMs);
        bigVal = std::to_string(st.allClears);
        bigLabel = "ALL CLEARS";
        pips = std::clamp(st.allClears, 0, 5);
    } else if (engine.mode() == GameMode::Dojo) {
        topStat = engine.currentDojoDrill().title;
        bigVal = std::to_string(engine.dojoIndex() + 1) + "/10";
        bigLabel = "DOJO";
        pips = std::clamp(engine.dojoStageIndex() + 1, 0, 5);
    } else {
        std::snprintf(buf, sizeof(buf), "%lld PTS", static_cast<long long>(st.score));
        topStat = buf;
        bigVal = std::to_string(st.lines);
        bigLabel = "ZEN LINES";
        pips = std::clamp((st.lines / 10) % 6, 0, 5);
    }

    drawText(m_fontSmall, topStat, centerX, bottomY + 12, {212, 212, 216, 255}, 1);
    drawText(m_fontBig, bigVal, centerX, bottomY + 30, {255, 255, 255, 255}, 1);
    drawText(m_fontTiny, bigLabel, centerX, bottomY + 68, {161, 161, 170, 255}, 1);
    drawProgressPips(centerX, bottomY + 88, pips);

    // Dojo four.lol Interactive Manual & Practice Card (right side panel when in Dojo mode)
    if (engine.mode() == GameMode::Dojo) {
        const auto& d = engine.currentDojoDrill();
        int dx = SOLO_BOARD_X + SOLO_BOARD_W + sideW + 18;
        int dy = SOLO_BOARD_Y + PEEK_ROWS * SOLO_CELL;
        int dw = 326;
        int dh = 338;
        drawRectFilled(dx, dy, dw, dh, 10, 12, 18, 244);
        drawRectFilled(dx, dy, dw, 3, 82, 189, 147, 255);
        drawRectOutline(dx, dy, dw, dh, 54, 62, 78, 225);

        std::snprintf(buf, sizeof(buf), "%s  (%d/%d)", d.category,
                      engine.dojoIndex() + 1, static_cast<int>(getDojoDrills().size()));
        drawText(m_fontTiny, buf, dx + 14, dy + 12, {82, 189, 147, 255});
        drawText(m_fontBody, d.title, dx + 14, dy + 30, {255, 255, 255, 255});

        // four.lol Step-by-Step Manual Guide
        drawText(m_fontTiny, "MANUAL FOUR.LOL (COMO MONTAR & PRATICAR):", dx + 14, dy + 60, {250, 204, 21, 255});
        for (int i = 0; i < 4; ++i) {
            if (d.manualSteps[i] && d.manualSteps[i][0] != '\0') {
                drawText(m_fontTiny, d.manualSteps[i], dx + 14, dy + 80 + i * 20, {218, 224, 238, 255});
            }
        }

        drawRectFilled(dx + 14, dy + 168, dw - 28, 1, 56, 64, 82, 180);
        const DrillStage* stg = engine.currentDojoStage();
        if (stg) {
            drawText(m_fontSmall, stg->label, dx + 14, dy + 178, {234, 212, 119, 255});
            drawText(m_fontTiny, stg->hint, dx + 14, dy + 202, {186, 198, 218, 255});
        }
        if (!engine.dojoFeedback().empty()) {
            drawText(m_fontSmall, engine.dojoFeedback(), dx + 14, dy + 244, {140, 229, 194, 255});
        }
        drawText(m_fontTiny, "[ZL/ZR] PROXIMO DRILL (14)   [-] REPETIR", dx + 14, dy + 310, {150, 160, 180, 255});
    } else if (engine.mode() == GameMode::ZenithTower) {
        // Zenith Tower Season 2 Telemetry Card (Altitude, Floor Progress, Climb Speed, Mods & Fatigue)
        int zx = SOLO_BOARD_X + SOLO_BOARD_W + sideW + 22;
        int zy = SOLO_BOARD_Y + PEEK_ROWS * SOLO_CELL;
        int zw = 296;
        int zh = 294;
        drawRectFilled(zx, zy, zw, zh, 10, 12, 18, 242);
        drawRectFilled(zx, zy, zw, 3, 250, 204, 21, 255);
        drawRectOutline(zx, zy, zw, zh, 62, 68, 86, 225);

        drawText(m_fontTiny, "ZENITH TOWER · QUICK PLAY S2", zx + 14, zy + 12, {250, 204, 21, 255});
        drawText(m_fontSmall, getZenithFloorName(st.zenithFloor), zx + 14, zy + 32, {255, 255, 255, 255});

        double nextAlt = getZenithNextFloorAltitude(st.zenithFloor);
        double prevAlt = (st.zenithFloor <= 1) ? 0.0 : getZenithNextFloorAltitude(st.zenithFloor - 1);
        float floorRatio = static_cast<float>(std::clamp((st.altitudeM - prevAlt) / std::max(1.0, nextAlt - prevAlt), 0.0, 1.0));
        drawSliderBar(zx + 14, zy + 58, zw - 28, 12, floorRatio, {250, 204, 21});
        std::snprintf(buf, sizeof(buf), "%.1f m  /  %.0f m", st.altitudeM, nextAlt);
        drawText(m_fontTiny, buf, zx + 14, zy + 76, {200, 210, 226, 255});

        std::snprintf(buf, sizeof(buf), "CLIMB SPEED: %.2fx (+%.2f m/s)", st.climbSpeed, 0.25 * st.climbSpeed);
        drawText(m_fontSmall, buf, zx + 14, zy + 104, {82, 232, 168, 255});

        std::snprintf(buf, sizeof(buf), "TEMPO: %s", formatTimeMs(st.elapsedMs).c_str());
        drawText(m_fontTiny, buf, zx + 14, zy + 130, {180, 188, 205, 255});
        if (st.fatigueStage > 0) {
            std::snprintf(buf, sizeof(buf), "FATIGUE NV.%d ATIVA (%d SOLID)", st.fatigueStage, engine.solidFloorRows());
            drawText(m_fontTiny, buf, zx + 14, zy + 148, {255, 92, 110, 255});
        } else {
            drawText(m_fontTiny, "FATIGUE EM 08:00.00", zx + 14, zy + 148, {120, 130, 148, 255});
        }

        drawText(m_fontTiny, "TAROT MODS ATIVOS:", zx + 14, zy + 178, {234, 212, 119, 255});
        static constexpr const char* modShort[8] = {
            "EXPERT", "NOHOLD", "MESSY", "GRAV", "VOLAT", "2-HOLE", "INVIS", "ALLSPIN"
        };
        uint16_t mask = engine.zenithMods();
        if (mask == 0) {
            drawText(m_fontTiny, "NENHUM (ESCALADA PADRAO)", zx + 14, zy + 198, {150, 158, 175, 255});
        } else {
            for (int m = 0; m < 8; ++m) {
                bool on = (mask & (1u << m)) != 0;
                int mx = zx + 14 + (m % 4) * 68;
                int my = zy + 198 + (m / 4) * 32;
                drawRectFilled(mx, my, 64, 24, on ? 46 : 16, on ? 36 : 18, on ? 14 : 24, 235);
                drawRectOutline(mx, my, 64, 24, on ? 250 : 48, on ? 204 : 52, on ? 21 : 64, 220);
                drawText(m_fontTiny, modShort[m], mx + 32, my + 5,
                         on ? SDL_Color{250, 204, 21, 255} : SDL_Color{100, 108, 124, 255}, 1);
            }
        }
    }

    // Subtle top-left mode badge & top-right pause hint
    drawText(m_fontSmall, getModeName(engine.mode()), 28, 20, {82, 189, 147, 255});
    drawText(m_fontTiny, "[+] PAUSA / MUSICA   [-] REINICIAR", LOGICAL_W - 28, 22, {120, 128, 145, 255}, 2);
}

// ============================================================================
// VS Bot & Local 2-Player Split Arena (Authentic Dual TetrioBoardFrame Layout!)
// ============================================================================
void SwitchRenderer::drawVsBotGameplay(const TetrisEngine& playerEngine, const BoardVisualFx& playerFx,
                                       const TetrisEngine& botEngine, const BoardVisualFx& botFx,
                                       const GameConfig& cfg, const UiState& ui, float animTimeSec) {
    constexpr int VS_CELL = 24;
    constexpr int VS_W = BOARD_COLS * VS_CELL;               // 240
    constexpr int VS_H = (VISIBLE_ROWS + PEEK_ROWS) * VS_CELL; // 528
    constexpr int P_BX = 186;
    constexpr int B_BX = 854;
    constexpr int BY = 68;
    constexpr int SIDE_W = 96;
    const bool isLocal2P = (playerEngine.mode() == GameMode::LocalVs2P);

    // Top Versus Match Bar
    drawRectFilled(0, 0, LOGICAL_W, 48, 8, 10, 16, 235);
    drawRectFilled(0, 47, LOGICAL_W, 1, 39, 39, 42, 255);
    std::string topHeader = isLocal2P
        ? "DUELO LOCAL 2 JOGADORES  ·  SEASON 2 OFFLINE (P1 vs P2)"
        : ("DUELO 1V1  ·  " + std::string(getBotDifficultyName(cfg.botDifficulty)));
    drawText(m_fontBody, topHeader, 640, 12, {255, 110, 145, 255}, 1);
    drawText(m_fontTiny, "[+] PAUSA / MUSICA", LOGICAL_W - 24, 16, {150, 158, 175, 255}, 2);

    // --- PLAYER 1 SIDE ---
    int pox = 0, poy = 0;
    computeBoardMotionOffset(playerFx, animTimeSec, pox, poy);
    const int pbx = P_BX + pox;
    const int pby = BY + poy;
    const int pSky = pby + PEEK_ROWS * VS_CELL;

    drawText(m_fontSmall, isLocal2P ? "JOGADOR 1 (P1)" : "YOU", pbx + VS_W / 2, pby - 14, {140, 229, 194, 255}, 1);
    drawBoardMatrix(playerEngine, playerFx, pbx, pby, VS_CELL, cfg, false, animTimeSec);
    if (ui.screen == AppScreen::Countdown || ui.goFlashTimerSec > 0.0f) {
        drawCountdownOverlay(pbx + VS_W / 2, pSky + (VISIBLE_ROWS * VS_CELL) / 2, ui);
    }
    drawChamferedHoldBox(pbx - SIDE_W, pSky, SIDE_W, 82, playerEngine.hold(),
                         !playerEngine.holdUsed() && playerEngine.isHoldAllowed(), 14, cfg.skin, cfg.palette);
    drawChamferedNextBox(pbx + VS_W, pSky, SIDE_W, 286, playerEngine.nextQueue(), 5, 14, cfg.skin, cfg.palette);
    drawAnimatedCallout(pbx - 4, pSky + 98, playerFx.callout);
    if (playerEngine.stats().b2b >= 2) {
        drawB2BChargeBadge(pbx, pSky + 210, 118, playerEngine.stats().b2b - 1, animTimeSec);
    }

    char buf[96];
    std::snprintf(buf, sizeof(buf), "PPS %.2f   |   APM %.1f   |   ATK %d",
                  playerEngine.stats().pps, playerEngine.stats().apm, playerEngine.stats().attackSent);
    drawText(m_fontSmall, buf, pbx + VS_W / 2, pby + VS_H + 16, {228, 228, 231, 255}, 1);

    // Center VS emblem & live tech / rules display
    drawText(m_fontBig, "VS", 640, 270, {255, 79, 135, 255}, 1);
    drawText(m_fontTiny, isLocal2P ? "SEASON 2 SURGE" : "LAST BOT TECH", 640, 326, {161, 161, 170, 255}, 1);
    std::string midSub = isLocal2P
        ? (cfg.b2bCharging ? "SURGE ON" : "CLASSIC B2B")
        : (ui.botLastAction.empty() ? "STACK" : ui.botLastAction);
    drawText(m_fontBody, midSub, 640, 346, {234, 212, 119, 255}, 1);

    // --- OPPONENT SIDE (BOT OR PLAYER 2) ---
    int box = 0, boy = 0;
    computeBoardMotionOffset(botFx, animTimeSec, box, boy);
    const int bbx = B_BX + box;
    const int bby = BY + boy;
    const int bSky = bby + PEEK_ROWS * VS_CELL;

    drawText(m_fontSmall, isLocal2P ? "JOGADOR 2 (P2)" : "VINCEHD BOT AI", bbx + VS_W / 2, bby - 14, {255, 146, 181, 255}, 1);
    drawBoardMatrix(botEngine, botFx, bbx, bby, VS_CELL, cfg, false, animTimeSec);
    if (isLocal2P && (ui.screen == AppScreen::Countdown || ui.goFlashTimerSec > 0.0f)) {
        drawCountdownOverlay(bbx + VS_W / 2, bSky + (VISIBLE_ROWS * VS_CELL) / 2, ui);
    }
    drawChamferedHoldBox(bbx - SIDE_W, bSky, SIDE_W, 82, botEngine.hold(),
                         !botEngine.holdUsed() && botEngine.isHoldAllowed(), 14, cfg.skin, cfg.palette);
    drawChamferedNextBox(bbx + VS_W, bSky, SIDE_W, 286, botEngine.nextQueue(), 5, 14, cfg.skin, cfg.palette);
    drawAnimatedCallout(bbx - 4, bSky + 98, botFx.callout);
    if (botEngine.stats().b2b >= 2) {
        drawB2BChargeBadge(bbx, bSky + 210, 118, botEngine.stats().b2b - 1, animTimeSec);
    }

    std::snprintf(buf, sizeof(buf), "PPS %.2f   |   APM %.1f   |   ATK %d",
                  botEngine.stats().pps, botEngine.stats().apm, botEngine.stats().attackSent);
    drawText(m_fontSmall, buf, bbx + VS_W / 2, bby + VS_H + 16, {255, 200, 210, 255}, 1);

    // Curved Additive TETR.IO Attack Projectile Beams flying across arena!
    drawAttackBeams(playerFx);
    drawAttackBeams(botFx);
}

// ============================================================================
// Mode 99 Battle Royale (Center TetrioBoardFrame + 98 Live CPU Mini-Boards)
// ============================================================================
void SwitchRenderer::drawRoyale99Gameplay(const TetrisEngine& engine, const BoardVisualFx& fx,
                                          const Royale99Sim& royale, const GameConfig& cfg, const UiState& ui, float animTimeSec) {
    constexpr int R_CELL = 25;
    constexpr int R_W = BOARD_COLS * R_CELL;                 // 250
    constexpr int R_H = (VISIBLE_ROWS + PEEK_ROWS) * R_CELL; // 550
    constexpr int R_BX = (LOGICAL_W - R_W) / 2;              // 515
    constexpr int R_BY = 54;
    constexpr int SIDE_W = 98;

    // Top Royale HUD Bar
    drawRectFilled(0, 0, LOGICAL_W, 46, 8, 10, 16, 240);
    drawRectFilled(0, 45, LOGICAL_W, 1, 39, 39, 42, 255);
    char buf[128];
    std::snprintf(buf, sizeof(buf), "VIVOS: %d / 99    |    K.O.s: %d    |    BADGES: %d (%.2fx)    |    ATACANTES: %d",
                  royale.aliveCount(), royale.playerKos(), royale.playerBadges(),
                  Royale99Sim::getBadgeMultiplier(royale.playerBadges()), royale.attackersCount());
    drawText(m_fontBody, buf, 640, 11, {234, 212, 119, 255}, 1);

    // Center Player Board + Flush HOLD & NEXT
    int ox = 0, oy = 0;
    computeBoardMotionOffset(fx, animTimeSec, ox, oy);
    const int rbx = R_BX + ox;
    const int rby = R_BY + oy;
    const int rSky = rby + PEEK_ROWS * R_CELL;

    drawBoardMatrix(engine, fx, rbx, rby, R_CELL, cfg, false, animTimeSec);
    if (ui.screen == AppScreen::Countdown || ui.goFlashTimerSec > 0.0f) {
        drawCountdownOverlay(rbx + R_W / 2, rSky + (VISIBLE_ROWS * R_CELL) / 2, ui);
    }
    drawChamferedHoldBox(rbx - SIDE_W, rSky, SIDE_W, 84, engine.hold(), !engine.holdUsed(), 14, cfg.skin, cfg.palette);
    drawChamferedNextBox(rbx + R_W, rSky, SIDE_W, 290, engine.nextQueue(), 5, 14, cfg.skin, cfg.palette);
    drawAnimatedCallout(rbx - 4, rSky + 98, fx.callout);

    if (engine.stats().b2b >= 2) {
        drawB2BChargeBadge(rbx, rSky + 190, 118, engine.stats().b2b - 1, animTimeSec);
    }

    // Target Mode Card underneath HOLD / B2B Charge Badge
    drawRectFilled(rbx - SIDE_W, rSky + 244, SIDE_W - 4, 68, 12, 15, 24, 240);
    drawRectOutline(rbx - SIDE_W, rSky + 244, SIDE_W - 4, 68, 245, 196, 56, 225);
    drawText(m_fontTiny, "ALVO [ZL/ZR]", rbx - SIDE_W / 2 - 2, rSky + 252, {161, 161, 170, 255}, 1);
    drawText(m_fontSmall, getRoyaleTargetName(royale.targetMode()), rbx - SIDE_W / 2 - 2, rSky + 276, {250, 204, 21, 255}, 1);

    // 98 Live CPU Mini-Boards (49 left 7x7, 49 right 7x7)
    const auto& bots = royale.bots();
    constexpr int MW = 36;
    constexpr int MH = 54;
    constexpr int GX = 6;
    constexpr int GY = 8;

    auto drawMiniWall = [&](int startIdx, int originX) {
        for (int i = 0; i < 49; ++i) {
            const RoyaleBot& b = bots[startIdx + i];
            int x = originX + (i % 7) * (MW + GX);
            int y = 92 + (i / 7) * (MH + GY);
            if (!b.alive) {
                drawRectFilled(x, y, MW, MH, 10, 12, 16, 130);
                drawRectOutline(x, y, MW, MH, 36, 40, 50, 120);
                continue;
            }
            drawRectFilled(x, y, MW, MH, 14, 18, 26, 235);
            int sh = std::clamp(static_cast<int>((b.height / 20.0f) * (MH - 6)), 2, MH - 4);
            ColorRGB fc = (b.height >= 15.0f) ? ColorRGB{244, 77, 94} : ColorRGB{82, 189, 147};
            if (b.flashTimer > 0.0f && b.flashKind == 1) fc = {250, 204, 21};
            drawRectFilled(x + 2, y + MH - 2 - sh, MW - 4, sh, fc.r, fc.g, fc.b, 230);
            if (b.targetingPlayer) {
                drawRectOutline(x, y, MW, MH, 250, 204, 21, 255);
                drawRectOutline(x + 1, y + 1, MW - 2, MH - 2, 250, 204, 21, 180);
            } else {
                drawRectOutline(x, y, MW, MH, 56, 66, 84, 190);
            }
        }
    };

    drawMiniWall(0, 22);
    drawMiniWall(49, 968);

    drawAttackBeams(fx);
    drawText(m_fontSmall, royale.lastFeedText(), 640, R_BY + R_H + 22, {140, 229, 194, 255}, 1);
}

// ============================================================================
// Title Screen (Season 2 TETR.IO Ribbons + Touch Ready + Offline Music Player)
// ============================================================================
void SwitchRenderer::drawTitleScreen(const UiState& ui, const SaveRecords& rec, const GameConfig& cfg,
                                     const AudioManager& audio, float animTimeSec) {
    (void)animTimeSec;

    // 1. Top TETR.IO Header Bar (compact 46px bar matching image.png)
    drawRectFilled(0, 0, LOGICAL_W, 46, 0, 0, 0, 215);
    drawRectFilled(0, 45, LOGICAL_W, 1, 44, 44, 48, 255);

    drawText(m_fontBody, "HOME", 22, 12, {228, 228, 231, 255});
    if (ui.titleView != TitleSubView::Home) {
        drawText(m_fontBody, ">", 88, 12, {113, 113, 122, 255});
        drawText(m_fontBody, ui.titleView == TitleSubView::Solo ? "SOLO & ZENITH" : "MULTIPLAYER OFFLINE",
                 108, 12, {82, 189, 147, 255});
    } else {
        drawText(m_fontTiny, "SEASON 2  ·  ALL-MINI+  ·  B2B SURGE  ·  ZENITH TOWER  ·  100% OFFLINE",
                 100, 16, {124, 124, 134, 255});
    }

    // Top-Right TETR.IO Profile / Career Rank Plate (matches TETRISWIKI / ANONYMOUS card in image.png)
    const RankMeta& rm = trToRankMeta(rec.careerTr);
    drawRectFilled(1018, 5, 246, 36, 18, 18, 22, 245);
    drawRectOutline(1018, 5, 246, 36, 56, 56, 64, 240);
    drawText(m_fontTiny, "TETR.LAB NX", 1208, 7, {255, 255, 255, 255}, 2);
    drawText(m_fontTiny, "OFFLINE · " + std::to_string(rec.careerTr) + " TR", 1208, 22, {220, 88, 88, 255}, 2);
    drawRectFilled(1216, 8, 42, 30, rm.color.r / 4, rm.color.g / 4, rm.color.b / 4, 255);
    drawRectOutline(1216, 8, 42, 30, rm.color.r, rm.color.g, rm.color.b, 255);
    drawText(m_fontBody, rm.tier, 1237, 13, {rm.color.r, rm.color.g, rm.color.b, 255}, 1);

    // 2. Top-Left EXIT / BACK Button + Golden Dashed Notice Banner with Top Star (exact image.png!)
    if (ui.titleView != TitleSubView::Home) {
        drawRectFilled(18, 66, 98, 32, 0, 0, 0, 210);
        drawRectOutline(18, 66, 98, 32, 113, 113, 122, 230);
        drawText(m_fontSmall, "[B] BACK", 67, 73, {244, 244, 245, 255}, 1);
    } else {
        drawRectFilled(18, 66, 82, 32, 0, 0, 0, 200);
        drawRectOutline(18, 66, 82, 32, 72, 72, 80, 210);
        drawText(m_fontSmall, "EXIT [-]", 59, 73, {205, 205, 212, 255}, 1);
    }

    char bannerBuf[210];
    std::snprintf(bannerBuf, sizeof(bannerBuf),
                  "RANK: %s   ·   ZENITH PB: %.0fm (%dF)   ·   40L PB: %s   ·   BLITZ PB: %lld   ·   99 BEST: #%d",
                  rm.tier, rec.bestZenithAltitudeM, rec.bestZenithFloor,
                  rec.bestSprintMs > 0.0 ? formatTimeMs(rec.bestSprintMs).c_str() : "--:--.---",
                  static_cast<long long>(rec.bestBlitzScore), rec.bestRoyalePlacement);
    drawRectFilled(250, 66, 780, 40, 12, 10, 8, 175);
    drawDashedRect(250, 66, 780, 40, 234, 152, 68, 220);
    // Golden 5-point starburst centered on top border of the dashed banner
    drawStarburst(640, 66, 13.0f, 6.0f, 0.0f, {255, 210, 110}, 255);
    drawText(m_fontTiny, bannerBuf, 640, 82, {234, 205, 148, 255}, 1);

    // 3. Right-Aligned Full-Width Horizontal Stacked TETR.IO Menu Ribbons!
    constexpr int RIB_X = 248;
    constexpr int RIB_W = LOGICAL_W - RIB_X;

    if (ui.titleView == TitleSubView::Home) {
        drawMenuRibbon(RIB_X, 144, RIB_W, 84, "MP", "MULTIPLAYER OFFLINE",
                       "MODO 99 VS 98 CPUS  ·  DUELO VS BOT VINCEHD  ·  DUELO LOCAL 2 JOGADORES (2 JOY-CONS)",
                       RibbonTone::Magenta, ui.titleCursor == 0, "99 · BOT · 2P", {255, 146, 181});

        drawMenuRibbon(RIB_X, 244, RIB_W, 84, "1P", "SOLO & ZENITH TOWER",
                       "ZENITH TOWER (10 ANDARES + MODS)  ·  40 LINES  ·  BLITZ 2:00  ·  ZEN  ·  ALL CLEAR",
                       RibbonTone::Indigo, ui.titleCursor == 1,
                       rec.bestZenithAltitudeM > 0.0 ? ("QP " + std::to_string(static_cast<int>(rec.bestZenithAltitudeM)) + "m") : "5 MODOS",
                       {183, 173, 255});

        drawMenuRibbon(RIB_X, 344, RIB_W, 84, "DJ", "DOJO FOUR.LOL & SPINS",
                       "TREINE TSD, DT CANNON, Z / S / I / L / J-SPINS, 180° E PERFECT CLEAR",
                       RibbonTone::Emerald, ui.titleCursor == 2, "10 DRILLS", {148, 247, 180});

        drawMenuRibbon(RIB_X, 444, RIB_W, 84, "CFG", "CONFIGURACOES, HANDLING & HD RUMBLE",
                       "DAS / ARR / DCD / SDF EM FRAMES  ·  ALL-MINI+  ·  B2B SURGE  ·  REMAPEAR & AUDIO SD",
                       RibbonTone::Cobalt, ui.titleCursor == 3, "SAVE.CFG", {134, 196, 255});
    } else if (ui.titleView == TitleSubView::Multiplayer) {
        drawMenuRibbon(RIB_X, 126, RIB_W, 76, "99", "MODO 99  ·  BATTLE ROYALE CPU",
                       "ENFRENTE 98 CPUS EM TEMPO REAL  ·  ALVOS [ZL/ZR]  ·  BADGES & K.O.s",
                       RibbonTone::Magenta, ui.titleCursor == 0, "JOGAR 99", {255, 255, 255});

        drawRectFilled(RIB_X, 206, RIB_W, 38, 0, 0, 0, 198);
        drawRectFilled(RIB_X, 206, 4, 38, 255, 79, 135, 230);
        drawText(m_fontTiny, "DIFICULDADE DOS 98 CPUS [ESQ / DIR]:", RIB_X + 20, 218, {212, 212, 216, 255});
        static constexpr const char* rNames[5] = {"FACIL", "NORMAL", "DIFICIL", "PRO", "EXTREMO"};
        static constexpr ColorRGB rCols[5] = {{71,227,122}, {56,150,255}, {245,196,56}, {255,106,26}, {244,77,94}};
        for (int i = 0; i < 5; ++i) {
            int cx = 560 + i * 116;
            bool act = (static_cast<int>(cfg.royaleDifficulty) == i);
            drawRectFilled(cx, 212, 106, 26, act ? rCols[i].r : 16, act ? rCols[i].g : 18, act ? rCols[i].b : 24, 240);
            drawRectOutline(cx, 212, 106, 26, act ? 255 : 63, act ? 255 : 63, act ? 255 : 70, 240);
            drawText(m_fontTiny, rNames[i], cx + 53, 218, act ? SDL_Color{0, 0, 0, 255} : SDL_Color{212, 212, 216, 255}, 1);
        }

        drawMenuRibbon(RIB_X, 258, RIB_W, 76, "BOT", "VS BOT  ·  VINCEHD AI",
                       "DUELO 1V1 PRO  ·  BFS T-SPINS, B2B SURGE, GARBAGE TRAVEL 20F E DOWNSTACK",
                       RibbonTone::Indigo, ui.titleCursor == 1, "DESAFIAR", {255, 255, 255});

        drawRectFilled(RIB_X, 338, RIB_W, 38, 0, 0, 0, 198);
        drawRectFilled(RIB_X, 338, 4, 38, 126, 111, 242, 230);
        drawText(m_fontTiny, "NIVEL DO BOT [ESQ / DIR]:", RIB_X + 20, 350, {212, 212, 216, 255});
        static constexpr const char* bNames[4] = {"FACIL 1.0", "MEDIO 1.8", "DIFICIL 2.8", "PRO 4.2"};
        static constexpr ColorRGB bCols[4] = {{71,227,122}, {56,150,255}, {245,196,56}, {255,79,135}};
        for (int i = 0; i < 4; ++i) {
            int cx = 560 + i * 144;
            bool act = (static_cast<int>(cfg.botDifficulty) == i);
            drawRectFilled(cx, 344, 134, 26, act ? bCols[i].r : 16, act ? bCols[i].g : 18, act ? bCols[i].b : 24, 240);
            drawRectOutline(cx, 344, 134, 26, act ? 255 : 63, act ? 255 : 63, act ? 255 : 70, 240);
            drawText(m_fontTiny, bNames[i], cx + 67, 350, act ? SDL_Color{0, 0, 0, 255} : SDL_Color{212, 212, 216, 255}, 1);
        }

        drawMenuRibbon(RIB_X, 392, RIB_W, 82, "2P", "DUELO LOCAL 2P  ·  MESMO CONSOLE",
                       "CONECTE 2 PRO CONTROLLERS OU 2 JOY-CONS NA HORIZONTAL PARA 1V1 OFFLINE COM HD RUMBLE!",
                       RibbonTone::Emerald, ui.titleCursor == 2, "P1 VS P2", {148, 247, 180});
    } else {
        // SOLO & ZENITH view (5 Official TETR.IO Solo Modes!)
        char zBadge[48];
        if (rec.bestZenithAltitudeM > 0.0) {
            std::snprintf(zBadge, sizeof(zBadge), "PB %.0fm (%dF)", rec.bestZenithAltitudeM, rec.bestZenithFloor);
        } else {
            std::snprintf(zBadge, sizeof(zBadge), "10 ANDARES");
        }
        drawMenuRibbon(RIB_X, 124, RIB_W, 70, "QP", "ZENITH TOWER  ·  QUICK PLAY S2",
                       "ESCALADA ATE 1650M+  ·  [ESQ/DIR] ESCOLHER TAROT MOD  ·  [ZL/ZR] LIGAR/DESLIGAR MOD",
                       RibbonTone::Amber, ui.titleCursor == 0, zBadge, {255, 240, 184});

        // Inline Tarot Mod Strip under Zenith Tower
        drawRectFilled(RIB_X, 196, RIB_W, 34, 0, 0, 0, 204);
        drawRectFilled(RIB_X, 196, 4, 34, 250, 204, 21, 235);
        drawText(m_fontTiny, "MODS [ESQ/DIR + ZL/ZR]:", RIB_X + 16, 206, {212, 212, 216, 255});
        static constexpr const char* mNames[8] = {
            "EXPERT", "NO HOLD", "MESSIER", "GRAVITY", "VOLATILE", "2-HOLE", "INVIS", "ALL-SPIN"
        };
        for (int m = 0; m < 8; ++m) {
            int cx = 420 + m * 104;
            bool on = (cfg.zenithMods & (1u << m)) != 0;
            bool cur = (ui.titleCursor == 0 && ui.zenithModCursor == m);
            drawRectFilled(cx, 201, 96, 24, on ? 234 : 18, on ? 179 : 20, on ? 8 : 28, 240);
            drawRectOutline(cx, 201, 96, 24, cur ? 255 : (on ? 250 : 58), cur ? 255 : (on ? 204 : 62), cur ? 255 : (on ? 21 : 74), 245);
            drawText(m_fontTiny, mNames[m], cx + 48, 206, on ? SDL_Color{0, 0, 0, 255} : SDL_Color{212, 212, 216, 255}, 1);
        }

        drawMenuRibbon(RIB_X, 240, RIB_W, 72, "40L", "40 LINES",
                       "LIMPE 40 LINHAS NO MENOR TEMPO POSSIVEL COM CRONOMETRO EM MS E RANK D..X+",
                       RibbonTone::Cobalt, ui.titleCursor == 1,
                       rec.bestSprintMs > 0.0 ? ("PB " + formatTimeMs(rec.bestSprintMs)) : "SPRINT", {184, 224, 255});

        drawMenuRibbon(RIB_X, 322, RIB_W, 72, "BLZ", "BLITZ",
                       "2 MINUTOS DE PONTUACAO MAXIMA COM CURVA OFICIAL DE 15 NIVEIS ATE 20G",
                       RibbonTone::Crimson, ui.titleCursor == 2,
                       rec.bestBlitzScore > 0 ? ("PB " + std::to_string(rec.bestBlitzScore)) : "2:00", {255, 210, 214});

        drawMenuRibbon(RIB_X, 404, RIB_W, 72, "ZEN", "ZEN",
                       "TREINO INFINITO SEM GAME OVER COM GRAVIDADE E FINESSE EM TEMPO REAL",
                       RibbonTone::Indigo, ui.titleCursor == 3, "INFINITO", {220, 216, 255});

        drawMenuRibbon(RIB_X, 486, RIB_W, 72, "PC", "ALL CLEAR",
                       "ENCADEIE PERFECT CLEARS SEGUIDOS COM BONUS S2 (+5 ATK & MANTEM B2B)",
                       RibbonTone::Emerald, ui.titleCursor == 4,
                       std::to_string(rec.totalAllClears) + " PCS", {189, 255, 216});
    }

    // 4. Bottom-Left TETR.NX Watermark + Centered Bottom Offline Music Card (matches image.png!)
    drawText(m_fontHeader, "TETR.LAB", 22, 628, {255, 255, 255, 42});

    drawRectFilled(440, 586, 400, 68, 16, 16, 22, 226);
    drawRectOutline(440, 586, 400, 68, 130, 132, 152, 215);
    drawText(m_fontTiny, "BGM OFFLINE (/music/)", 640, 594, {160, 175, 195, 255}, 1);
    drawText(m_fontSmall, audio.currentTrackName(), 640, 612, {255, 255, 255, 255}, 1);
    char musBuf[128];
    std::snprintf(musBuf, sizeof(musBuf), "[L/R] Faixa (%d)  ·  [X] Shuffle:%s  ·  [Y] %s",
                  audio.trackCount(), cfg.musicShuffle ? "ON" : "OFF",
                  cfg.musicEnabled ? "ON" : "OFF");
    drawText(m_fontTiny, musBuf, 640, 634, {175, 185, 205, 255}, 1);

    // 5. Bottom TETR.IO Footer Bar
    drawRectFilled(0, 676, LOGICAL_W, 44, 0, 0, 0, 232);
    drawRectFilled(0, 676, LOGICAL_W, 1, 42, 42, 46, 255);
    drawText(m_fontSmall, "WELCOME TO TETR.LAB NX!   ·   100% OFFLINE", 22, 690, {228, 228, 232, 255});
    drawText(m_fontTiny, "[A / TOQUE] CONFIRMAR   ·   [B] VOLTAR   ·   [+] CONFIG   ·   [-] SAIR",
             LOGICAL_W - 22, 692, {161, 161, 170, 255}, 2);
}

// ============================================================================
// Stylish Pause Overlay (Translucent Dark Modal + Music & Volume Sliders)
// ============================================================================
void SwitchRenderer::drawPauseOverlay(const UiState& ui, const GameConfig& cfg, const AudioManager& audio) {
    drawRectFilled(0, 0, LOGICAL_W, LOGICAL_H, 0, 0, 0, 195);

    constexpr int MX = 320;
    constexpr int MY = 92;
    constexpr int MW = 640;
    constexpr int MH = 536;
    drawRectFilled(MX, MY, MW, MH, 11, 13, 20, 248);
    drawRectFilled(MX, MY, MW, 4, 82, 189, 147, 255);
    drawRectOutline(MX, MY, MW, MH, 63, 63, 70, 240);

    drawText(m_fontHeader, "PAUSADO", MX + 28, MY + 20, {255, 255, 255, 255});
    drawText(m_fontTiny, "CONTROLES RAPIDOS · PLAYER OFFLINE SD", MX + MW - 28, MY + 28, {82, 189, 147, 255}, 2);
    drawRectFilled(MX + 24, MY + 58, MW - 48, 1, 39, 39, 42, 255);

    const std::string labels[9] = {
        "CONTINUAR PARTIDA",
        "REINICIAR PARTIDA",
        "FAIXA SD (/music/)",
        "MODO ALEATORIO (SHUFFLE)",
        "VOLUME DA MUSICA (SD)",
        "VOLUME DOS EFEITOS (SFX)",
        "CONFIGURACOES & REMAPEAR BOTOES",
        "VOLTAR AO MENU PRINCIPAL",
        "SAIR PARA O HOMEBREW MENU"
    };

    for (int i = 0; i < 9; ++i) {
        int ry = MY + 74 + i * 46;
        bool sel = (ui.pauseCursor == i);
        drawRectFilled(MX + 24, ry, MW - 48, 40, sel ? 26 : 16, sel ? 38 : 19, sel ? 48 : 28, 240);
        if (sel) drawRectFilled(MX + 24, ry, 4, 40, 82, 189, 147, 255);
        drawRectOutline(MX + 24, ry, MW - 48, 40, sel ? 82 : 42, sel ? 189 : 46, sel ? 147 : 58, 235);

        drawText(m_fontSmall, labels[i], MX + 42, ry + 11,
                 sel ? SDL_Color{255, 255, 255, 255} : SDL_Color{185, 192, 208, 255});

        if (i == 2) {
            drawText(m_fontTiny, "< " + audio.currentTrackName() + " >", MX + MW - 38, ry + 13, {234, 212, 119, 255}, 2);
        } else if (i == 3) {
            drawText(m_fontSmall, cfg.musicShuffle ? "ON" : "OFF", MX + MW - 38, ry + 11,
                     cfg.musicShuffle ? SDL_Color{82, 214, 148, 255} : SDL_Color{161, 161, 170, 255}, 2);
        } else if (i == 4) {
            drawSliderBar(MX + 370, ry + 13, 150, 14, cfg.musicVolume / 100.0f, {82, 189, 147});
            drawText(m_fontSmall, std::to_string(cfg.musicVolume) + "%", MX + MW - 38, ry + 11, {255, 255, 255, 255}, 2);
        } else if (i == 5) {
            drawSliderBar(MX + 370, ry + 13, 150, 14, cfg.sfxVolume / 100.0f, {126, 111, 242});
            drawText(m_fontSmall, std::to_string(cfg.sfxVolume) + "%", MX + MW - 38, ry + 11, {255, 255, 255, 255}, 2);
        }
    }

    drawText(m_fontTiny, "[ESQ/DIR] Ajustar Musica e Volumes   ·   [A / TOQUE] Selecionar   ·   [B / +] Retomar",
             640, MY + MH - 26, {161, 161, 170, 255}, 1);
}

// ============================================================================
// Stylish Settings Screen (Frames+ms Handling, Season 2 Rules, HD Rumble & Remaps)
// ============================================================================
void SwitchRenderer::drawSettingsScreen(const UiState& ui, const GameConfig& cfg, const AudioManager& audio) {
    drawRectFilled(0, 0, LOGICAL_W, 64, 0, 0, 0, 225);
    drawRectFilled(0, 63, LOGICAL_W, 2, 56, 150, 255, 230);
    drawText(m_fontHeader, "CONFIGURACOES  ·  MANUAL TETR.IO S2, HD RUMBLE & CONTROLES", 42, 16, {255, 255, 255, 255});
    drawText(m_fontTiny, "sdmc:/switch/tetrio-nx/save.cfg", LOGICAL_W - 42, 24, {82, 189, 147, 255}, 2);

    struct Row { std::string label; std::string value; float slider = -1.0f; ColorRGB sliderCol{82, 189, 147}; };
    char dasBuf[48], arrBuf[48], dcdBuf[48], gBuf[32];
    std::snprintf(dasBuf, sizeof(dasBuf), "%.1fF (%d ms)", cfg.dasMs / (1000.0f / 60.0f), cfg.dasMs);
    if (cfg.arrMs == 0) std::snprintf(arrBuf, sizeof(arrBuf), "0.0F (0 ms INSTANT)");
    else std::snprintf(arrBuf, sizeof(arrBuf), "%.1fF (%d ms)", cfg.arrMs / (1000.0f / 60.0f), cfg.arrMs);
    std::snprintf(dcdBuf, sizeof(dcdBuf), "%.1fF (%d ms)", cfg.dcdMs / (1000.0f / 60.0f), cfg.dcdMs);
    std::snprintf(gBuf, sizeof(gBuf), "%.2f G", cfg.gravityG);

    const std::vector<Row> rows = {
        {"DAS (Delayed Auto Shift · Padrao 10F)", dasBuf, (cfg.dasMs - 17) / 316.0f, {56, 150, 255}},
        {"ARR (Auto Repeat Rate · Padrao 2F)", arrBuf, cfg.arrMs / 83.0f, {56, 150, 255}},
        {"DCD (DAS Cut Delay · Padrao 1F)", dcdBuf, cfg.dcdMs / 333.0f, {56, 150, 255}},
        {"SDF (Soft Drop Factor · Padrao 6x)", cfg.sdf >= 41 ? "INFINITO (20G)" : (std::to_string(cfg.sdf) + "x"), (cfg.sdf - 5) / 36.0f, {56, 150, 255}},
        {"Cancelar DAS ao Inverter Direcao", cfg.cancelDasOnDirChange ? "ON" : "OFF", -1.0f, {56, 150, 255}},
        {"Proteger Hard Drop Acidental (Janela 6F)", cfg.preventAccidentalHardDrop ? "ON" : "OFF", -1.0f, {56, 150, 255}},
        {"Regra de Spins (Manual TETR.IO)", getSpinRuleName(cfg.spinRule), -1.0f, {213, 129, 211}},
        {"B2B Surge Charging (Season 2 · x4+)", cfg.b2bCharging ? "ON (SURGE)" : "OFF (CLASSIC)", -1.0f, {72, 235, 224}},
        {"7-Bag Stride (Evitar S/Z/O na 1a Peca)", cfg.stride7Bag ? "ON" : "OFF", -1.0f, {250, 204, 21}},
        {"Gravidade Base", gBuf, -1.0f, {56, 150, 255}},
        {"Vibracao Switch HD Rumble", cfg.rumbleIntensity == 0 ? "OFF" : (std::to_string(cfg.rumbleIntensity) + "%"), cfg.rumbleIntensity / 100.0f, {255, 106, 26}},
        {"Analogico Esquerdo Durante a Partida", cfg.stickGameplay ? "ON (DEADZONE SEGURA)" : "OFF (SO D-PAD)", -1.0f, {255, 106, 26}},
        {"Volume Efeitos Sonoros (SFX) · " + audio.audioStatusText(), std::to_string(cfg.sfxVolume) + "%", cfg.sfxVolume / 100.0f, {126, 111, 242}},
        {"Volume Musica Local (SD)", std::to_string(cfg.musicVolume) + "%", cfg.musicVolume / 100.0f, {82, 189, 147}},
        {"Musica Local SD (ON/OFF)", cfg.musicEnabled ? "LIGADA" : "DESLIGADA", -1.0f, {82, 189, 147}},
        {"Modo Aleatorio (Shuffle)", cfg.musicShuffle ? "ON" : "OFF", -1.0f, {82, 189, 147}},
        {"Faixa Atual (/music/)", "< " + audio.currentTrackName() + " >", -1.0f, {234, 212, 119}},
        {"Ghost Piece", cfg.showGhost ? "ON" : "OFF", -1.0f, {82, 189, 147}},
        {"Som de Finesse Fault", cfg.finesseFaultSfx ? "ON" : "OFF", -1.0f, {250, 204, 21}},
        {"Skin dos Minos", getSkinName(cfg.skin), -1.0f, {234, 212, 119}},
        {"Paleta de Cores", getPaletteName(cfg.palette), -1.0f, {234, 212, 119}},
        {"Dificuldade VS Bot", getBotDifficultyName(cfg.botDifficulty), -1.0f, {255, 79, 135}},
        {"Dificuldade Modo 99", getRoyaleDifficultyName(cfg.royaleDifficulty), -1.0f, {255, 79, 135}},
        {"Botao: Mover Esquerda", getSwitchButtonName(cfg.bindings.moveLeft)},
        {"Botao: Mover Direita", getSwitchButtonName(cfg.bindings.moveRight)},
        {"Botao: Soft Drop", getSwitchButtonName(cfg.bindings.softDrop)},
        {"Botao: Hard Drop", getSwitchButtonName(cfg.bindings.hardDrop)},
        {"Botao: Girar Horario (CW)", getSwitchButtonName(cfg.bindings.rotateCW)},
        {"Botao: Girar Anti-Horario (CCW)", getSwitchButtonName(cfg.bindings.rotateCCW)},
        {"Botao: Rotacao 180 (SRS+)", getSwitchButtonName(cfg.bindings.rotate180)},
        {"Botao: Hold", getSwitchButtonName(cfg.bindings.hold)},
        {"Botao: Reiniciar Rapido", getSwitchButtonName(cfg.bindings.restart)},
        {"Botao: Pausa / Menu", getSwitchButtonName(cfg.bindings.pause)},
        {"RESTAURAR PADROES TETR.IO (SEASON 2)", "[PRESSIONE A]"}
    };

    drawRectFilled(48, 82, 1184, 574, 10, 12, 18, 232);
    drawRectOutline(48, 82, 1184, 574, 48, 54, 68, 225);

    constexpr int VISIBLE = 12;
    for (int i = 0; i < VISIBLE; ++i) {
        int idx = ui.settingsScroll + i;
        if (idx >= static_cast<int>(rows.size())) break;
        int y = 96 + i * 46;
        bool sel = (ui.settingsCursor == idx);
        bool waiting = (ui.awaitingRemap && ui.remapActionIdx == idx);

        drawRectFilled(68, y, 1144, 40, sel ? 24 : 14, sel ? 34 : 17, sel ? 50 : 25, 240);
        if (sel || waiting) {
            drawRectFilled(68, y, 4, 40, waiting ? 250 : 56, waiting ? 204 : 150, waiting ? 21 : 255, 255);
        }
        drawRectOutline(68, y, 1144, 40, waiting ? 250 : (sel ? 88 : 38), waiting ? 204 : (sel ? 156 : 42), waiting ? 21 : (sel ? 255 : 52), 230);

        drawText(m_fontBody, rows[idx].label, 90, y + 9,
                 sel ? SDL_Color{255, 255, 255, 255} : SDL_Color{185, 195, 212, 255});

        if (rows[idx].slider >= 0.0f) {
            drawSliderBar(780, y + 13, 190, 14, rows[idx].slider, rows[idx].sliderCol);
        }

        drawText(m_fontBody, waiting ? "PRESSIONE UM BOTAO..." : rows[idx].value, 1192, y + 9,
                 waiting ? SDL_Color{250, 204, 21, 255} : SDL_Color{140, 229, 194, 255}, 2);
    }

    drawText(m_fontSmall, "[ESQ/DIR] Ajustar   ·   [A / TOQUE] Remapear / Alternar   ·   [B / +] Salvar e Voltar",
             640, 676, {161, 161, 170, 255}, 1);
}

// ============================================================================
// Result Overlay with Glowing 18-Rank (D..X+) Card & Zenith / TR Summary
// ============================================================================
void SwitchRenderer::drawResultOverlay(const TetrisEngine& engine, const Royale99Sim& royale, const UiState& ui) {
    float slideT = std::clamp(ui.resultSlideElapsed / 0.36f, 0.0f, 1.0f);
    float invSlide = 1.0f - slideT;
    int slideOffsetY = static_cast<int>(std::round(invSlide * invSlide * invSlide * 68.0f));
    drawRectFilled(0, 0, LOGICAL_W, LOGICAL_H, 0, 0, 0, clampU8(static_cast<int>(205.0f * (0.35f + 0.65f * slideT))));

    constexpr int RX = 300;
    const int RY = 104 + slideOffsetY;
    constexpr int RW = 680;
    constexpr int RH = 512;
    const ColorRGB rc = ui.lastRunRank.color;

    drawRectFilled(RX, RY, RW, RH, 10, 12, 18, 250);
    drawRectFilled(RX, RY, RW, 4, rc.r, rc.g, rc.b, 255);
    drawRectOutline(RX, RY, RW, RH, rc.r, rc.g, rc.b, 220);

    std::string heading = "FIM DE JOGO";
    if (engine.mode() == GameMode::VsBot) {
        heading = ui.playerWonMatch ? "VITORIA VS BOT!" : "DERROTA VS BOT";
    } else if (engine.mode() == GameMode::LocalVs2P) {
        heading = ui.playerWonMatch ? "JOGADOR 1 (P1) VENCEU!" : "JOGADOR 2 (P2) VENCEU!";
    } else if (engine.mode() == GameMode::Royale99) {
        heading = (royale.playerPlacement() == 1)
            ? "TETRIS MAXIMUS (#1 / 99)!"
            : ("MODO 99  ·  POSICAO #" + std::to_string(royale.playerPlacement()));
    } else if (engine.mode() == GameMode::ZenithTower) {
        heading = std::string("ZENITH TOWER  ·  ") + getZenithFloorName(engine.stats().zenithFloor);
    } else if (!engine.isTopOut()) {
        heading = "CORRIDA CONCLUIDA!";
    }

    drawText(m_fontHeader, heading, 640, RY + 24, {255, 255, 255, 255}, 1);

    // Glowing Rank Box (D .. X+)
    drawRectFilled(555, RY + 72, 170, 74, rc.r / 5, rc.g / 5, rc.b / 5, 255);
    drawRectOutline(555, RY + 72, 170, 74, rc.r, rc.g, rc.b, 255);
    drawText(m_fontBig, std::string("RANK ") + ui.lastRunRank.tier, 640, RY + 86, {rc.r, rc.g, rc.b, 255}, 1);

    std::string deltaStr = (ui.trDelta >= 0 ? "+" : "") + std::to_string(ui.trDelta) + " TR";
    if (ui.rankPromoted) deltaStr += "  ·  RANK UP!";
    if (ui.newPersonalBest) {
        drawRectFilled(456, RY + 153, 368, 26, 60, 44, 8, 245);
        drawRectOutline(456, RY + 153, 368, 26, 250, 204, 21, 255);
        drawText(m_fontSmall, "NEW PERSONAL BEST!  ·  " + std::to_string(ui.lastRunRank.tr) + " TR (" + deltaStr + ")",
                 640, RY + 157, {250, 204, 21, 255}, 1);
    } else {
        drawText(m_fontTiny, std::to_string(ui.lastRunRank.tr) + " TR  (" + deltaStr + ")",
                 640, RY + 158, ui.rankPromoted ? SDL_Color{82, 232, 168, 255} : SDL_Color{161, 161, 170, 255}, 1);
    }

    const auto& st = engine.stats();
    auto drawStatTile = [&](int x, int y, int w, const char* label, const std::string& val, SDL_Color vc) {
        drawRectFilled(x, y, w, 66, 16, 19, 28, 240);
        drawRectOutline(x, y, w, 66, 48, 54, 68, 220);
        drawText(m_fontTiny, label, x + 14, y + 10, {161, 161, 170, 255});
        drawText(m_fontHeader, val, x + 14, y + 30, vc);
    };

    char buf[96];
    drawStatTile(RX + 36, RY + 196, 294, "TEMPO", formatTimeMs(st.elapsedMs), {255, 255, 255, 255});
    if (engine.mode() == GameMode::ZenithTower) {
        std::snprintf(buf, sizeof(buf), "%.1f m (%dF)", st.altitudeM, st.zenithFloor);
        drawStatTile(RX + 350, RY + 196, 294, "ALTITUDE MAXIMA", buf, {250, 204, 21, 255});
    } else {
        drawStatTile(RX + 350, RY + 196, 294, "SCORE", std::to_string(st.score), {234, 212, 119, 255});
    }
    std::snprintf(buf, sizeof(buf), "%.2f PPS  ·  %.1f APM", st.pps, st.apm);
    drawStatTile(RX + 36, RY + 276, 294, "VELOCIDADE & ATAQUE", buf, {82, 189, 147, 255});
    std::snprintf(buf, sizeof(buf), "%dT %dA %dPC · F:%.0f%%", st.tspins, st.allSpins, st.allClears, st.finessePercent);
    drawStatTile(RX + 350, RY + 276, 294, "SPINS · PC · FINESSE", buf, {213, 129, 211, 255});

    if (engine.mode() == GameMode::Royale99) {
        std::snprintf(buf, sizeof(buf), "K.O.s: %d   |   BADGES: %d   |   DIFICULDADE: %s",
                      royale.playerKos(), royale.playerBadges(), getRoyaleDifficultyName(royale.difficulty()));
        drawText(m_fontSmall, buf, 640, RY + 368, {250, 204, 21, 255}, 1);
    } else if (st.surgesReleased > 0 || st.maxB2B >= 2) {
        std::snprintf(buf, sizeof(buf), "MAX B2B: x%d   |   SURGES LIBERADOS: %d   |   MAX COMBO: %d",
                      std::max(0, st.maxB2B - 1), st.surgesReleased, st.maxCombo);
        drawText(m_fontSmall, buf, 640, RY + 368, {96, 235, 255, 255}, 1);
    }

    drawRectFilled(RX + 90, RY + 432, 230, 44, 82, 189, 147, 255);
    drawText(m_fontBody, "[A] JOGAR NOVAMENTE", RX + 205, RY + 444, {0, 0, 0, 255}, 1);

    drawRectFilled(RX + 360, RY + 432, 230, 44, 24, 28, 38, 245);
    drawRectOutline(RX + 360, RY + 432, 230, 44, 113, 113, 122, 240);
    drawText(m_fontBody, "[B] MENU PRINCIPAL", RX + 475, RY + 444, {255, 255, 255, 255}, 1);
}

void SwitchRenderer::drawZenSidebar(const UiState& ui, const GameConfig& cfg) {
    // Always draw compact "ZEN [ZL]" tab at top-left so player knows they can customize Zen live!
    if (!ui.zenSidebarOpen) {
        drawRectFilled(0, 56, 112, 34, 18, 22, 30, 228);
        drawRectOutline(0, 56, 112, 34, 82, 189, 147, 210);
        drawText(m_fontSmall, "ZEN  [ZL]", 14, 65, {235, 245, 240, 255});
        return;
    }

    // Exact TETR.IO ZEN dark translucent left customization sidebar!
    const int pw = 320;
    drawRectFilled(0, 0, pw, LOGICAL_H, 12, 14, 18, 242);
    drawRectFilled(pw - 2, 0, 2, LOGICAL_H, 82, 189, 147, 220);

    drawText(m_fontHeader, "ZEN CUSTOM", 20, 18, {255, 255, 255, 255});
    drawText(m_fontTiny, "[ZL/B] FECHAR   [UP/DN] ESCOLHER   [L/R] MUDAR", 20, 50, {160, 175, 195, 255});

    auto spinName = [](SpinRule r) -> const char* {
        if (r == SpinRule::AllMiniPlus) return "ALL-MINI+";
        if (r == SpinRule::AllSpin) return "ALL-SPINS";
        return "T-SPINS";
    };
    auto gravName = [](ZenGravityMode g) -> const char* {
        switch (g) {
            case ZenGravityMode::Off:       return "OFF (0G)";
            case ZenGravityMode::Relaxed:   return "RELAXED (0.02G)";
            case ZenGravityMode::Engaging:  return "ENGAGING (0.15G)";
            case ZenGravityMode::Spicy:     return "SPICY (0.60G)";
            case ZenGravityMode::Static20G: return "STATIC (20G)";
        }
        return "RELAXED";
    };
    auto dispName = [](ZenDisplayMode d) -> const char* {
        switch (d) {
            case ZenDisplayMode::Off:        return "OFF";
            case ZenDisplayMode::Versus:     return "VERSUS (APM/PPS)";
            case ZenDisplayMode::Time:       return "TIME";
            case ZenDisplayMode::Speed:      return "SPEED (PPS)";
            case ZenDisplayMode::Efficiency: return "EFFICIENCY";
        }
        return "VERSUS";
    };
    auto garName = [](ZenGarbageMode g) -> const char* {
        switch (g) {
            case ZenGarbageMode::Off:         return "OFF";
            case ZenGarbageMode::Backfire05x: return "BACKFIRE 0.5X";
            case ZenGarbageMode::Backfire1x:  return "BACKFIRE 1X";
            case ZenGarbageMode::Backfire2x:  return "BACKFIRE 2X";
            case ZenGarbageMode::CheeseLayer: return "CHEESE LAYER";
            case ZenGarbageMode::CheeseTimer: return "CHEESE TIMER";
        }
        return "OFF";
    };

    struct ZenRow {
        const char* section;
        const char* label;
        std::string value;
    };
    ZenRow rows[7] = {
        {"MISC",    "INFINITE HOLD",   cfg.zen.infiniteHold ? "ON" : "OFF"},
        {"SPINS",   "SPIN RULE",       spinName(cfg.zen.spinRule)},
        {"GRAVITY", "GRAVITY PRESET",  gravName(cfg.zen.gravity)},
        {"DISPLAY", "HUD DISPLAY",     dispName(cfg.zen.display)},
        {"GARBAGE", "GARBAGE MODE",    garName(cfg.zen.garbage)},
        {"GARBAGE", "CHEESE HEIGHT",   std::to_string(cfg.zen.cheeseLayerHeight) + " LINHAS"},
        {"GARBAGE", "CHEESE TIMER",    std::to_string(cfg.zen.cheeseTimerSec) + " SEG"}
    };

    int y = 84;
    const char* lastSec = "";
    for (int i = 0; i < 7; ++i) {
        if (std::strcmp(lastSec, rows[i].section) != 0) {
            lastSec = rows[i].section;
            drawText(m_fontSmall, rows[i].section, 20, y, {120, 226, 185, 255});
            y += 22;
        }
        bool sel = (ui.zenSidebarCursor == i);
        drawRectFilled(14, y, pw - 28, 42, sel ? 34 : 20, sel ? 48 : 24, sel ? 56 : 32, sel ? 245 : 190);
        if (sel) {
            drawRectOutline(14, y, pw - 28, 42, 82, 225, 175, 255);
            drawRectFilled(14, y, 4, 42, 82, 225, 175, 255);
        }
        drawText(m_fontTiny, rows[i].label, 26, y + 6, sel ? SDL_Color{255, 255, 255, 255} : SDL_Color{170, 180, 196, 255});
        drawText(m_fontSmall, "< " + rows[i].value + " >", 26, y + 21, sel ? SDL_Color{110, 240, 195, 255} : SDL_Color{226, 232, 240, 255});
        y += 48;
    }
}

void SwitchRenderer::renderFrame(const TetrisEngine& playerEngine,
                                 const BoardVisualFx& playerFx,
                                 const TetrisEngine& botEngine,
                                 const BoardVisualFx& botFx,
                                 const Royale99Sim& royale,
                                 const AudioManager& audio,
                                 const GameConfig& cfg,
                                 const SaveRecords& rec,
                                 const UiState& ui,
                                 float animTimeSec) {
    ++m_frameCounter;
    ensureMinoTextures(cfg.skin, cfg.palette);

    if (ui.screen == AppScreen::Title || ui.screen == AppScreen::Settings) {
        drawTwilightBackdrop(animTimeSec);
    } else {
        drawGameplayBackdrop(animTimeSec);
    }

    if (ui.screen == AppScreen::Title) {
        drawTitleScreen(ui, rec, cfg, audio, animTimeSec);
    } else if (ui.screen == AppScreen::Settings) {
        drawSettingsScreen(ui, cfg, audio);
    } else {
        if (playerEngine.mode() == GameMode::VsBot || playerEngine.mode() == GameMode::LocalVs2P) {
            drawVsBotGameplay(playerEngine, playerFx, botEngine, botFx, cfg, ui, animTimeSec);
        } else if (playerEngine.mode() == GameMode::Royale99) {
            drawRoyale99Gameplay(playerEngine, playerFx, royale, cfg, ui, animTimeSec);
        } else {
            drawSoloGameplay(playerEngine, playerFx, cfg, rec, ui, animTimeSec);
            if (playerEngine.mode() == GameMode::Zen && ui.screen == AppScreen::Playing) {
                drawZenSidebar(ui, cfg);
            }
        }

        if (ui.screen == AppScreen::Paused) {
            drawPauseOverlay(ui, cfg, audio);
        } else if (ui.screen == AppScreen::Result) {
            drawResultOverlay(playerEngine, royale, ui);
        }
    }

    SDL_RenderPresent(m_renderer);
}

} // namespace tetrio

