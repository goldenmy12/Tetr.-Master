#pragma once

#include <array>
#include <cstdint>
#include <string>
#include <vector>

namespace tetrio {

constexpr int BOARD_COLS = 10;
constexpr int VISIBLE_ROWS = 20;
constexpr int BUFFER_ROWS = 20;
constexpr int TOTAL_ROWS = VISIBLE_ROWS + BUFFER_ROWS; // 10x40 competitive matrix
constexpr double BLITZ_DURATION_MS = 120000.0;         // 2:00 minutes
constexpr int MAX_LOCK_RESETS = 15;
constexpr double DEFAULT_LOCK_DELAY_MS = 500.0;

enum class PieceType : int8_t {
    None = -1,
    I = 0,
    O = 1,
    T = 2,
    S = 3,
    Z = 4,
    J = 5,
    L = 6,
    Garbage = 7
};

enum class RotationDir : uint8_t {
    CW = 0,
    CCW = 1,
    Rot180 = 2
};

enum class SpinKind : uint8_t {
    None = 0,
    TSpin = 1,
    TSpinMini = 2,
    AllSpin = 3,
    Spin180 = 4
};

enum class GameMode : uint8_t {
    Sprint40 = 0,
    Blitz = 1,
    VsBot = 2,
    Royale99 = 3,
    Zen = 4,
    Dojo = 5,
    AllClear = 6
};

enum class BotDifficulty : uint8_t {
    Easy = 0,     // 1.0 PPS · Depth 1, no Hold, no T-Spins
    Normal = 1,   // 1.8 PPS · Depth 1 + Hold, 9-0/6-3 Quads
    Hard = 2,     // 2.8 PPS · Depth 2 (K=8) + Hold + BFS T-Spins & B2B
    VinceHD = 3   // 4.2 PPS · Depth 3 (K=10) + Full BFS + Downstack/Combo
};

enum class RoyaleDifficulty : uint8_t {
    Easy = 0,
    Normal = 1,
    Hard = 2,
    Pro = 3,
    Extreme = 4
};

enum class RoyaleTargetMode : uint8_t {
    Random = 0,
    KOs = 1,
    Badges = 2,
    Attackers = 3
};

enum class AppScreen : uint8_t {
    Title = 0,
    Playing = 1,
    Paused = 2,
    Settings = 3,
    Dying = 4,
    Result = 5,
    Countdown = 6
};

enum class MinoSkin : uint8_t {
    TetrioBevel = 0,
    CrystalGlass = 1,
    ProMinimal = 2,
    NeonWireframe = 3,
    Retro8Bit = 4,
    Monochrome = 5
};

enum class ColorPaletteId : uint8_t {
    TetrioOfficial = 0,
    GuidelineVibrant = 1,
    CyberIce = 2,
    InfernoForge = 3,
    PastelPop = 4,
    ColorblindSafe = 5
};

struct ColorRGB {
    uint8_t r;
    uint8_t g;
    uint8_t b;
};

struct ActivePiece {
    PieceType type = PieceType::T;
    int x = 3;
    int y = BUFFER_ROWS - 2;
    int rotation = 0; // 0=Spawn, 1=CW, 2=180, 3=CCW
};

struct CellCoord {
    int x;
    int y;
};

// Switch HidNpadButton bitmasks stored directly as uint64_t for zero-dependency portability
struct ButtonBindings {
    uint64_t moveLeft   = (1ULL << 12); // HidNpadButton_Left
    uint64_t moveRight  = (1ULL << 14); // HidNpadButton_Right
    uint64_t softDrop   = (1ULL << 15); // HidNpadButton_Down
    uint64_t hardDrop   = (1ULL << 13); // HidNpadButton_Up
    uint64_t rotateCW   = (1ULL << 0);  // HidNpadButton_A
    uint64_t rotateCCW  = (1ULL << 1);  // HidNpadButton_B
    uint64_t rotate180  = (1ULL << 2) | (1ULL << 3); // HidNpadButton_X | HidNpadButton_Y
    uint64_t hold       = (1ULL << 6) | (1ULL << 7) | (1ULL << 8) | (1ULL << 9); // L | R | ZL | ZR
    uint64_t restart    = (1ULL << 11); // HidNpadButton_Minus
    uint64_t pause      = (1ULL << 10); // HidNpadButton_Plus
};

struct GameConfig {
    int dasMs = 133;             // 40..300 ms
    int arrMs = 10;              // 0..80 ms (0 = instant wall teleport)
    int sdf = 20;                // 1..41 (41 = Infinity / Instant)
    float gravityG = 0.02f;      // 0.0, 0.02, 0.08, 0.25, 0.5, 1.0, 5.0, 20.0
    int sfxVolume = 80;          // 0..100 (independent from music volume)
    int musicVolume = 60;        // 0..100 (local SD card music via SDL2_mixer)
    bool musicEnabled = true;    // Play local SD card tracks (.ogg/.mp3/.wav)
    bool musicShuffle = true;    // Fisher-Yates shuffle bag without immediate repeats
    bool showGhost = true;
    bool finesseFaultSfx = true; // Play finessefault.ogg when piece uses suboptimal keys
    BotDifficulty botDifficulty = BotDifficulty::VinceHD;
    RoyaleDifficulty royaleDifficulty = RoyaleDifficulty::Normal;
    MinoSkin skin = MinoSkin::TetrioBevel;
    ColorPaletteId palette = ColorPaletteId::TetrioOfficial;
    ButtonBindings bindings{};
};

struct SaveRecords {
    double bestSprintMs = 0.0;   // 0.0 = no record yet
    int64_t bestBlitzScore = 0;
    int vsBotWins = 0;
    int bestRoyalePlacement = 99;
    int totalAllClears = 0;
    int careerTr = 10000;        // Career Tetra Rating (5000..25000 -> C-..SS)
    uint32_t dojoMasteredMask = 0;
};

struct ClearEvent {
    int linesCleared = 0;
    std::vector<int> clearedRows;
    std::array<std::array<PieceType, BOARD_COLS>, 4> clearedRowColors{};
    int clearedRowColorsCount = 0;
    std::array<CellCoord, 4> lockedCells{};
    SpinKind spin = SpinKind::None;
    PieceType spinPiece = PieceType::None;
    bool isAllClear = false;
    bool isB2B = false;
    int b2bCount = 0;
    bool b2bBroken = false;
    int combo = -1;
    bool comboBroken = false;
    int attack = 0;
    int attackCanceled = 0;
    int attackOutgoing = 0;
    int garbageReceived = 0;
    int scoreDelta = 0;
    std::string label;
    bool used180 = false;
    bool zenAutoCleared = false;
    bool finesseFault = false;
    bool leveledUp = false;
};

struct LiveStats {
    double elapsedMs = 0.0;
    double timeRemainingMs = 0.0;
    int64_t score = 0;
    int level = 1;
    int lines = 0;
    int targetLines = 40;
    int pieces = 0;
    int keysPressed = 0;
    double pps = 0.0;
    double kpp = 0.0;
    int combo = -1;
    int maxCombo = 0;
    int b2b = 0;
    int maxB2B = 0;
    int tspins = 0;
    int allSpins = 0;
    int spins180 = 0;
    int allClears = 0;
    int attackSent = 0;
    double apm = 0.0;
    int finesseFaults = 0;
    int perfectPieces = 0;
    double finessePercent = 100.0;
};

struct DrillStage {
    PieceType piece;
    int targetX;
    int targetY;
    int targetRotation;
    bool requireSpin;
    bool requireAllClear;
    bool requireExactPlacement;
    int minLinesToClear;
    const char* label;
    const char* hint;
};

struct DojoDrill {
    const char* id;
    const char* title;
    const char* category;
    std::array<const char*, 8> grid;
    std::vector<DrillStage> stages;
};

struct ExplosionShard {
    float x, y;
    float vx, vy;
    float angle, vAngle;
    float size;
    PieceType piece;
    float alpha;
};

struct ExplosionSpark {
    float x, y;
    float vx, vy;
    ColorRGB color;
    float life;
    float maxLife;
    float size;
};

struct TopOutExplosion {
    bool active = false;
    float elapsed = 0.0f;
    float duration = 1.45f;
    float flashAlpha = 0.0f;
    float shockwaveRadius = 0.0f;
    std::vector<ExplosionShard> shards;
    std::vector<ExplosionSpark> sparks;
};

struct Particle {
    bool active = false;
    float x = 0, y = 0;
    float vx = 0, vy = 0;
    float gravity = 240.0f;
    float size = 4.0f;
    ColorRGB color{255, 255, 255};
    float life = 0.0f;
    float maxLife = 0.4f;
};

struct HardDropTrail {
    bool active = false;
    std::array<CellCoord, 4> cells{};
    int startY = 0;
    ColorRGB color{255, 255, 255};
    float elapsed = 0.0f; // 0 .. 0.16s (alpha 0.35 -> 0)
};

struct LockFlash {
    bool active = false;
    std::array<CellCoord, 4> cells{};
    float elapsed = 0.0f; // 0 .. 0.10s (alpha 0.60 -> 0)
};

struct LineFlash {
    bool active = false;
    int boardRow = 0;
    float elapsed = 0.0f; // 0 .. 0.12s (vertical height 100% -> 0%)
};

struct DamageNumber {
    bool active = false;
    int value = 0;
    float x = 0.0f;
    float y = 0.0f;
    float elapsedSinceHit = 0.0f; // Spike accumulation window < 1.5s
    float popElapsed = 0.10f;     // 0 .. 0.10s (scale 1.6 -> 1.0)
    float riseOffset = 0.0f;
};

struct SideCallout {
    bool active = false;
    std::string title;
    std::string b2bText;
    std::string comboText;
    std::string subtext;
    ColorRGB accent{82, 189, 147};
    float age = 0.0f;
    float timer = 0.0f;
    float duration = 1.45f;
};

struct BoardVisualFx {
    float offsetX = 0.0f, offsetY = 0.0f;
    float velX = 0.0f, velY = 0.0f;
    float shakeTrauma = 0.0f;
    float zenFlashAlpha = 0.0f;
    float lockProgress = 0.0f;
    float b2bBreakFlashElapsed = -1.0f; // < 0 inactive, 0..0.24s red border flash
    int b2bLevel = 0;
    int maxStackHeight = 0;
    bool inDanger = false;
    bool hyperDanger = false;
    float boardAppearProgress = 1.0f;
    float levelUpBannerTimer = 0.0f;
    int levelUpNumber = 1;
    HardDropTrail trail{};
    // Pre-allocated zero-allocation 60 FPS pools
    std::array<LockFlash, 4> lockFlashes{};
    std::array<LineFlash, 8> lineFlashes{};
    std::array<DamageNumber, 6> damageNumbers{};
    int activeSpikeIdx = -1;
    std::array<Particle, 192> particles{};
    TopOutExplosion explosion{};
    SideCallout callout{};
};

inline ColorRGB getPaletteColor(ColorPaletteId pal, PieceType p) {
    static constexpr ColorRGB palettes[6][8] = {
        // 0: TETR.IO Official (exact vibrant colors: I #31C7EF, O #F7D308, T #AD4D9C, S #42B642, Z #EF2029, J #5A65AD, L #EF7921)
        {{49,199,239}, {247,211,8}, {173,77,156}, {66,182,66}, {239,32,41}, {90,101,173}, {239,121,33}, {110,115,125}},
        // 1: Guideline Vibrant
        {{0,229,255}, {255,214,0}, {170,0,255}, {0,230,118}, {255,23,68}, {41,98,255}, {255,145,0}, {107,114,128}},
        // 2: Cyber Ice
        {{103,232,249}, {224,242,254}, {192,132,252}, {45,212,191}, {244,63,94}, {99,102,241}, {56,189,248}, {71,85,105}},
        // 3: Inferno Forge
        {{253,224,71}, {250,204,21}, {225,29,72}, {249,115,22}, {220,38,38}, {194,65,12}, {251,146,60}, {87,83,78}},
        // 4: Pastel Pop
        {{125,211,252}, {253,230,138}, {216,180,254}, {134,239,172}, {253,164,175}, {147,197,253}, {253,186,116}, {148,163,184}},
        // 5: Colorblind Safe (Okabe-Ito)
        {{86,180,233}, {240,228,66}, {204,121,167}, {0,158,115}, {213,94,0}, {0,114,178}, {230,159,0}, {113,113,122}},
    };
    int idx = static_cast<int>(p);
    if (idx < 0 || idx > 7) return {100, 100, 105};
    return palettes[static_cast<int>(pal) % 6][idx];
}

inline const char* getModeName(GameMode m) {
    switch (m) {
        case GameMode::Sprint40: return "40 LINES";
        case GameMode::Blitz:    return "BLITZ (2:00)";
        case GameMode::VsBot:    return "VS BOT (VINCEHD)";
        case GameMode::Royale99: return "MODO 99 (98 CPUS)";
        case GameMode::Zen:      return "ZEN";
        case GameMode::Dojo:     return "DOJO FOUR.LOL";
        case GameMode::AllClear: return "ALL CLEAR";
    }
    return "40 LINES";
}

inline const char* getBotDifficultyName(BotDifficulty d) {
    switch (d) {
        case BotDifficulty::Easy:    return "FACIL (1.0 PPS)";
        case BotDifficulty::Normal:  return "MEDIO (1.8 PPS)";
        case BotDifficulty::Hard:    return "DIFICIL (2.8 PPS)";
        case BotDifficulty::VinceHD: return "PRO VINCEHD (4.2 PPS)";
    }
    return "PRO VINCEHD (4.2 PPS)";
}

inline const char* getRoyaleDifficultyName(RoyaleDifficulty d) {
    switch (d) {
        case RoyaleDifficulty::Easy:    return "FACIL";
        case RoyaleDifficulty::Normal:  return "NORMAL";
        case RoyaleDifficulty::Hard:    return "DIFICIL";
        case RoyaleDifficulty::Pro:     return "PRO (SS)";
        case RoyaleDifficulty::Extreme: return "EXTREMO (X)";
    }
    return "NORMAL";
}

inline const char* getRoyaleTargetName(RoyaleTargetMode m) {
    switch (m) {
        case RoyaleTargetMode::Random:    return "ALEATORIO";
        case RoyaleTargetMode::KOs:       return "K.O.s";
        case RoyaleTargetMode::Badges:    return "BADGES";
        case RoyaleTargetMode::Attackers: return "ATACANTES";
    }
    return "ALEATORIO";
}

inline const char* getSkinName(MinoSkin s) {
    switch (s) {
        case MinoSkin::TetrioBevel:   return "TETR.IO BEVEL";
        case MinoSkin::CrystalGlass:  return "CRYSTAL GLASS";
        case MinoSkin::ProMinimal:    return "PRO MINIMAL";
        case MinoSkin::NeonWireframe: return "NEON WIREFRAME";
        case MinoSkin::Retro8Bit:     return "RETRO 8-BIT";
        case MinoSkin::Monochrome:    return "MONOCHROME PRO";
    }
    return "TETR.IO BEVEL";
}

inline const char* getPaletteName(ColorPaletteId p) {
    switch (p) {
        case ColorPaletteId::TetrioOfficial:   return "TETR.IO OFFICIAL";
        case ColorPaletteId::GuidelineVibrant: return "GUIDELINE VIBRANT";
        case ColorPaletteId::CyberIce:         return "CYBER ICE";
        case ColorPaletteId::InfernoForge:     return "INFERNO FORGE";
        case ColorPaletteId::PastelPop:        return "PASTEL POP";
        case ColorPaletteId::ColorblindSafe:   return "COLORBLIND SAFE";
    }
    return "TETR.IO OFFICIAL";
}

} // namespace tetrio
