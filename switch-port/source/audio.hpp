#pragma once

#include <SDL2/SDL.h>
#include <SDL2/SDL_mixer.h>
#include <array>
#include <cstdint>
#include <string>
#include <vector>

namespace tetrio {

constexpr const char* SFX_DIR_PATH = "sdmc:/switch/tetrio-nx/sfx";

enum class MusicZone : uint8_t {
    Menu = 0,   // Title / Menus (music/menu/)
    Calm = 1,   // Zen / Dojo (music/calm/)
    Battle = 2, // Sprint / Blitz / VsBot / Royale99 / 2P (music/battle/)
    Zenith = 3  // Zenith Tower (music/zenith/)
};

struct LocalTrack {
    std::string fullPath;
    std::string displayName;
};

class AudioManager {
public:
    AudioManager() = default;
    ~AudioManager();

    bool init(const char* musicDirPath = "sdmc:/switch/tetrio-nx/music",
              const char* sfxDirPath = SFX_DIR_PATH);
    void shutdown();

    // Call once per frame to auto-advance finished music tracks
    void update();

    // Independent SFX & Zone-based RomFS/SD Music controls
    void setSfxVolume(int percent);
    void setMusicVolume(int percent);
    void setMusicEnabled(bool enabled);
    void setShuffle(bool shuffle);
    void setMusicZone(MusicZone zone);
    MusicZone currentMusicZone() const { return m_musicZone; }
    void nextTrack();
    void prevTrack();
    void rescanMusicFolder(const char* musicDirPath = "sdmc:/switch/tetrio-nx/music");

    // Music & SFX status for HUD / Pause / Settings UI
    int trackCount() const { return static_cast<int>(m_tracks.size()); }
    int currentTrackIndex() const { return m_currentTrackIdx; }
    std::string currentTrackName() const;
    bool isMusicEnabled() const { return m_musicEnabled; }
    bool isShuffleEnabled() const { return m_shuffle; }
    bool isMusicPlaying() const;
    bool isAudioReady() const { return m_initialized; }
    int customSfxCount() const { return m_customSfxLoaded; }
    std::string audioStatusText() const;

    // Gameplay SFX (Loads official .ogg/.wav pack from sdmc:/switch/tetrio-nx/sfx/; silently ignores missing optional files)
    void playMove();
    void playSoftDrop();
    void playRotate(bool is180, bool isSpinSlot);
    void playHardDrop();
    void playFloorHit();
    void playPieceLock();
    void playWallHit();
    void playHold();
    void playIrs();
    void playIhs();
    void playFinesseFault();
    void playLineClear(int lines, bool isSpin, int combo, int b2bCount, bool isAllClear);
    void playB2BBreak();
    void playComboBreak();
    void playGarbageRise();
    void playGarbageSmash();
    void playDamageAlert();
    void playGarbageCancel(bool fullOffset);
    void playSurgeRelease(int surgeLines);
    void playSpikeThunder(int attack);
    void playRankChange(bool promoted);
    void playZenithFloorUp();
    void playKO();
    void playWarning(bool hyper = false);
    void playClutch();
    void playTopOutExplosion();
    void playLevelUp();
    void playTimerTick(bool urgent);
    void playBoardAppear();
    void playCountdownStep(int step); // 3, 2, 1
    void playCountdown();
    void playGo();
    void playComplete();
    void playResultsSequence(bool completed, bool isPersonalBest);

    // UI, Pause & Volume SFX
    void playMenuMove();
    void playMenuConfirm();
    void playMenuBack();
    void playPauseStart();
    void playPauseContinue();
    void playPauseRetry();
    void playPauseExit();
    void playVolBlip();

private:
    enum class SfxId : int {
        Move = 0,
        SoftDrop,
        WallHit,
        FloorHit,
        PieceLock,
        Rotate,
        Rotate180,
        SpinSlot,
        Hold,
        Irs,
        Ihs,
        HardDrop,
        FinesseFault,
        ClearSingle,
        ClearDouble,
        ClearTriple,
        ClearQuad,
        ClearSpin,
        ClearBtb,
        Btb1,
        Btb2,
        Btb3,
        BtbBreak,
        ComboBreak,
        AllClear,
        GarbageRise,
        GarbageSmash,
        DamageAlert,
        Counter,
        Offset,
        SurgeFire,
        ThunderSmall,
        ThunderBig,
        RankRaise,
        RankLower,
        ZenithWhirl,
        KO,
        Warning,
        HyperAlert,
        Clutch,
        TopOut,
        GameOver,
        LevelUp,
        Timer1,
        Timer2,
        BoardAppear,
        Countdown3,
        Countdown2,
        Countdown1,
        Go,
        Finish,
        ScoreSlideIn,
        ShowScore,
        PersonalBest,
        Applause,
        MenuMove,
        MenuConfirm,
        MenuBack,
        PauseStart,
        PauseContinue,
        PauseRetry,
        PauseExit,
        SeVolBlip,
        Count
    };

    Mix_Chunk* tryLoadCustomSfx(const std::string& dir, const char* baseName);
    void loadAndSynthesizeAllSfx(const char* sfxDirPath);
    void freeAllSfx();
    void playChunk(Mix_Chunk* chunk, float gainScale = 1.0f);
    void playTrackByIndex(int index);
    int pickNextTrackIndex();
    void refillShuffleBag(int avoidIdx);
    uint32_t nextRand();

    bool m_initialized = false;
    int m_specFreq = 44100;
    Uint16 m_specFormat = AUDIO_S16SYS;
    int m_specChannels = 2;

    int m_sfxVolume = 85;
    int m_musicVolume = 60;
    bool m_musicEnabled = true;
    bool m_shuffle = true;
    int m_customSfxLoaded = 0;

    // Anti-spam cooldown timestamps (ms) so fast ARR / sliders stay crisp
    uint32_t m_lastMoveMs = 0;
    uint32_t m_lastSoftDropMs = 0;
    uint32_t m_lastWallHitMs = 0;
    uint32_t m_lastVolBlipMs = 0;
    uint32_t m_lastDamageAlertMs = 0;

    // SFX chunks (loaded from SD sfx/, romfs:/, or clean 48kHz WAV synthesis fallback)
    std::vector<std::string> m_sfxSearchDirs;
    std::string m_initError;
    std::array<Mix_Chunk*, static_cast<size_t>(SfxId::Count)> m_sfx{};
    std::array<Mix_Chunk*, 16> m_comboChunks{};
    std::array<Mix_Chunk*, 16> m_comboPowerChunks{};

    // Local RomFS + SD card zone-based music playlist (100% offline, zero network)
    MusicZone m_musicZone = MusicZone::Menu;
    std::string m_musicBaseDir = "sdmc:/switch/tetrio-nx/music";
    std::vector<LocalTrack> m_tracks;
    std::vector<int> m_shuffleBag;
    int m_currentTrackIdx = -1;
    Mix_Music* m_currentMusic = nullptr;
    uint32_t m_rng = 0x51A7F00Du;
};

} // namespace tetrio
