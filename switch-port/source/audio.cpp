#include "audio.hpp"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <dirent.h>
#include <sys/stat.h>

namespace tetrio {

namespace {

constexpr float TWO_PI = 6.28318530718f;

// Clean 16-step ascending musical scale (C major pentatonic across 3+ octaves, TETR.IO style)
constexpr float COMBO_SCALE_HZ[16] = {
    523.25f, 587.33f, 659.25f, 783.99f, 880.00f,
    1046.50f, 1174.66f, 1318.51f, 1567.98f, 1760.00f,
    2093.00f, 2349.32f, 2637.02f, 3135.96f, 3520.00f, 4186.01f
};

enum class Wave : uint8_t {
    Sine = 0,
    Triangle = 1,
    SoftSaw = 2,
    Noise = 3
};

enum class FilterMode : uint8_t {
    None = 0,
    HighPass = 1,
    LowPass = 2,
    BandPass = 3
};

struct SynthLayer {
    Wave wave = Wave::Sine;
    float fStart = 440.0f;
    float fEnd = 440.0f;
    float gain = 0.7f;
    float duration = 0.06f;
    float delay = 0.0f;
    float attack = 0.001f;
    float decayExp = 2.0f;          // Exponential decay sharpness
    float pitchCurve = 1.0f;        // <1.0 drops pitch faster initially (snappy percussive thump!)
    FilterMode filter = FilterMode::None;
    float filterCutoff = 2000.0f;
    float filterQ = 0.707f;
    float pan = 0.0f;               // -1..+1
};

// Simple crisp biquad filter for real HPF / LPF / BPF percussive sound design
struct BiquadFilter {
    float b0 = 1.0f, b1 = 0.0f, b2 = 0.0f;
    float a1 = 0.0f, a2 = 0.0f;
    float z1 = 0.0f, z2 = 0.0f;

    void configure(FilterMode mode, float cutoffHz, float q, float sampleRate) {
        if (mode == FilterMode::None) {
            b0 = 1.0f; b1 = b2 = a1 = a2 = 0.0f;
            return;
        }
        float fc = std::clamp(cutoffHz, 35.0f, sampleRate * 0.45f);
        float w0 = TWO_PI * fc / sampleRate;
        float cosW = std::cos(w0);
        float sinW = std::sin(w0);
        float alpha = sinW / (2.0f * std::max(0.25f, q));

        float a0 = 1.0f + alpha;
        if (mode == FilterMode::LowPass) {
            b0 = (1.0f - cosW) * 0.5f / a0;
            b1 = (1.0f - cosW) / a0;
            b2 = (1.0f - cosW) * 0.5f / a0;
        } else if (mode == FilterMode::HighPass) {
            b0 = (1.0f + cosW) * 0.5f / a0;
            b1 = -(1.0f + cosW) / a0;
            b2 = (1.0f + cosW) * 0.5f / a0;
        } else { // BandPass
            b0 = alpha / a0;
            b1 = 0.0f;
            b2 = -alpha / a0;
        }
        a1 = (-2.0f * cosW) / a0;
        a2 = (1.0f - alpha) / a0;
        z1 = z2 = 0.0f;
    }

    inline float process(float x) {
        float y = b0 * x + z1;
        z1 = b1 * x - a1 * y + z2;
        z2 = b2 * x - a2 * y;
        return y;
    }
};

inline float evalWave(Wave w, float phase, uint32_t& noiseState) {
    switch (w) {
        case Wave::Sine:
            return std::sin(phase * TWO_PI);
        case Wave::Triangle:
            return 1.0f - 4.0f * std::fabs(phase - 0.5f);
        case Wave::SoftSaw: {
            // Smooth band-softened sawtooth (warm synth pad/chord, zero harsh aliasing)
            float p = phase * TWO_PI;
            return 0.62f * std::sin(p) + 0.30f * std::sin(2.0f * p) + 0.16f * std::sin(3.0f * p) + 0.08f * std::sin(4.0f * p);
        }
        case Wave::Noise: {
            uint32_t x = noiseState;
            x ^= x << 13;
            x ^= x >> 17;
            x ^= x << 5;
            noiseState = x ? x : 0x7F4A7C15u;
            return (static_cast<float>(noiseState & 0xFFFFu) / 32767.5f) - 1.0f;
        }
    }
    return 0.0f;
}

/**
 * Synthesizes a clean, percussive, studio-normalized 16-bit stereo PCM buffer
 * directly in RAM at the exact hardware frequency opened by SDL2_mixer (Mix_QuerySpec)
 * and loads it via Mix_QuickLoad_RAW.
 */
Mix_Chunk* buildPercussiveChunk(const std::vector<SynthLayer>& layers,
                                int targetFreq,
                                Uint16 targetFormat,
                                int targetChannels,
                                float masterPeak = 0.90f) {
    const int sr = std::max(22050, targetFreq);
    float maxTime = 0.018f;
    for (const auto& l : layers) {
        maxTime = std::max(maxTime, l.delay + l.duration + 0.014f);
    }
    const int frames = std::max(128, static_cast<int>(maxTime * static_cast<float>(sr)));
    std::vector<float> bufL(frames, 0.0f);
    std::vector<float> bufR(frames, 0.0f);

    uint32_t noiseState = 0x2468ACE1u;
    const float invSr = 1.0f / static_cast<float>(sr);

    for (const auto& l : layers) {
        const int startFrame = std::max(0, static_cast<int>(l.delay * static_cast<float>(sr)));
        const int durFrames = std::max(1, static_cast<int>(l.duration * static_cast<float>(sr)));
        const int tailFrames = (l.filter != FilterMode::None) ? std::min(256, frames - std::min(frames, startFrame + durFrames)) : 0;
        const int endFrame = std::min(frames, startFrame + durFrames + tailFrames);

        const float p = std::clamp(l.pan, -1.0f, 1.0f);
        const float leftScale = (p <= 0.0f) ? 1.0f : (1.0f - p * 0.60f);
        const float rightScale = (p >= 0.0f) ? 1.0f : (1.0f + p * 0.60f);

        BiquadFilter flt;
        flt.configure(l.filter, l.filterCutoff, l.filterQ, static_cast<float>(sr));

        float phase = 0.0f;
        for (int i = startFrame; i < endFrame; ++i) {
            float t = static_cast<float>(i - startFrame) * invSr;
            float env = 0.0f;
            float raw = 0.0f;

            if (t <= l.duration) {
                float prog = std::clamp(t / std::max(0.0005f, l.duration), 0.0f, 1.0f);
                float curved = std::pow(prog, std::max(0.15f, l.pitchCurve));

                float f0 = std::max(20.0f, l.fStart);
                float f1 = std::max(20.0f, l.fEnd);
                float freq = f0 * std::pow(f1 / f0, curved);

                if (t < l.attack) {
                    env = t / std::max(0.00025f, l.attack);
                } else {
                    float dProg = (t - l.attack) / std::max(0.0005f, l.duration - l.attack);
                    // Smooth natural exponential decay + micro fade at end to prevent clicks
                    env = std::exp(-dProg * l.decayExp * 3.2f) * (1.0f - std::pow(dProg, 8.0f));
                }

                phase += freq * invSr;
                if (phase >= 1.0f) phase -= std::floor(phase);
                raw = evalWave(l.wave, phase, noiseState) * env;
            }

            if (l.filter != FilterMode::None) {
                raw = flt.process(raw);
            }

            float s = raw * l.gain;
            bufL[i] += s * leftScale;
            bufR[i] += s * rightScale;
        }
    }

    // Subtle DC-removal & peak normalization so SFX are loud, crisp, and punchy on Switch speakers
    float peak = 0.0001f;
    for (int i = 0; i < frames; ++i) {
        peak = std::max(peak, std::max(std::fabs(bufL[i]), std::fabs(bufR[i])));
    }
    const float normScale = std::clamp(masterPeak, 0.10f, 0.98f) / peak;

    const Uint32 pcmByteLen = static_cast<Uint32>(frames * 2 * sizeof(int16_t));
    constexpr Uint32 wavHeaderLen = 44;
    std::vector<Uint8> wav(wavHeaderLen + pcmByteLen, 0);

    auto writeU32LE = [&](size_t off, uint32_t v) {
        wav[off + 0] = static_cast<Uint8>(v & 0xFFu);
        wav[off + 1] = static_cast<Uint8>((v >> 8) & 0xFFu);
        wav[off + 2] = static_cast<Uint8>((v >> 16) & 0xFFu);
        wav[off + 3] = static_cast<Uint8>((v >> 24) & 0xFFu);
    };
    auto writeU16LE = [&](size_t off, uint16_t v) {
        wav[off + 0] = static_cast<Uint8>(v & 0xFFu);
        wav[off + 1] = static_cast<Uint8>((v >> 8) & 0xFFu);
    };

    // Standard 44-byte RIFF/WAVE PCM header so SDL2_mixer decodes & resamples cleanly on Switch audout!
    std::memcpy(wav.data() + 0,  "RIFF", 4);
    writeU32LE(4, 36u + pcmByteLen);
    std::memcpy(wav.data() + 8,  "WAVE", 4);
    std::memcpy(wav.data() + 12, "fmt ", 4);
    writeU32LE(16, 16u);                           // PCM chunk size
    writeU16LE(20, 1u);                            // AudioFormat = 1 (PCM)
    writeU16LE(22, 2u);                            // NumChannels = 2 (Stereo)
    writeU32LE(24, static_cast<uint32_t>(sr));     // SampleRate
    writeU32LE(28, static_cast<uint32_t>(sr * 4)); // ByteRate = sr * 2ch * 2bytes
    writeU16LE(32, 4u);                            // BlockAlign = 4
    writeU16LE(34, 16u);                           // BitsPerSample = 16
    std::memcpy(wav.data() + 36, "data", 4);
    writeU32LE(40, pcmByteLen);

    int16_t* pcm = reinterpret_cast<int16_t*>(wav.data() + wavHeaderLen);
    for (int i = 0; i < frames; ++i) {
        // Gentle soft-clip warmth (no harsh digital distortion)
        float l = std::tanh(bufL[i] * normScale * 1.08f);
        float r = std::tanh(bufR[i] * normScale * 1.08f);
        pcm[i * 2]     = static_cast<int16_t>(std::clamp(l * 32100.0f, -32767.0f, 32767.0f));
        pcm[i * 2 + 1] = static_cast<int16_t>(std::clamp(r * 32100.0f, -32767.0f, 32767.0f));
    }

    (void)targetFormat;
    (void)targetChannels;

    SDL_RWops* rw = SDL_RWFromConstMem(wav.data(), static_cast<int>(wav.size()));
    if (!rw) return nullptr;
    Mix_Chunk* chunk = Mix_LoadWAV_RW(rw, 1);
    if (!chunk) return nullptr;
    Mix_VolumeChunk(chunk, MIX_MAX_VOLUME);
    return chunk;
}

bool fileExists(const std::string& path) {
    struct stat st{};
    return (stat(path.c_str(), &st) == 0 && S_ISREG(st.st_mode));
}

bool hasSupportedAudioExt(const std::string& filename) {
    size_t dot = filename.rfind('.');
    if (dot == std::string::npos) return false;
    std::string ext = filename.substr(dot + 1);
    for (char& ch : ext) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
    return (ext == "ogg" || ext == "mp3" || ext == "wav");
}

std::string makePrettyTrackName(const std::string& filename) {
    size_t dot = filename.rfind('.');
    std::string base = (dot == std::string::npos) ? filename : filename.substr(0, dot);
    for (char& ch : base) {
        if (ch == '_') ch = ' ';
    }
    if (base.size() > 34) {
        base = base.substr(0, 31) + "...";
    }
    return base;
}

} // namespace

AudioManager::~AudioManager() {
    shutdown();
}

uint32_t AudioManager::nextRand() {
    uint32_t x = m_rng;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    m_rng = x ? x : 0xA5A5C3C3u;
    return m_rng;
}

bool AudioManager::init(const char* musicDirPath, const char* sfxDirPath) {
    if (m_initialized) return true;
    m_initError.clear();

    // Ensure SDL audio subsystem is active before opening SDL2_mixer
    if ((SDL_WasInit(SDL_INIT_AUDIO) & SDL_INIT_AUDIO) == 0) {
        if (SDL_InitSubSystem(SDL_INIT_AUDIO) < 0) {
            m_initError = SDL_GetError();
            return false;
        }
    }

    // Initialize OGG (Tremor/Vorbis) & MP3 codecs cleanly
    Mix_Init(MIX_INIT_OGG);
    Mix_Init(MIX_INIT_MP3);

    // 100% SDL2_mixer ONLY — open natively at Nintendo Switch audout 48000 Hz stereo S16!
    bool opened = (Mix_OpenAudioDevice(48000, AUDIO_S16SYS, 2, 2048, nullptr,
                                       SDL_AUDIO_ALLOW_FREQUENCY_CHANGE | SDL_AUDIO_ALLOW_SAMPLES_CHANGE) == 0);
    if (!opened) {
        opened = (Mix_OpenAudioDevice(48000, MIX_DEFAULT_FORMAT, 2, 4096, nullptr,
                                      SDL_AUDIO_ALLOW_ANY_CHANGE) == 0);
    }
    if (!opened) {
        opened = (Mix_OpenAudio(48000, MIX_DEFAULT_FORMAT, 2, 2048) == 0);
    }
    if (!opened) {
        opened = (Mix_OpenAudio(44100, MIX_DEFAULT_FORMAT, 2, 2048) == 0);
    }
    if (!opened) {
        m_initError = Mix_GetError();
        return false;
    }

    Mix_AllocateChannels(32);
    Mix_ReserveChannels(0);

    // Query actual Switch hardware spec (48000 Hz S16 stereo)
    m_specFreq = 48000;
    m_specFormat = AUDIO_S16SYS;
    m_specChannels = 2;
    Mix_QuerySpec(&m_specFreq, &m_specFormat, &m_specChannels);

    // Build ordered SFX search list: SD user overrides first, then local ./sfx, then embedded romfs:/!
    m_sfxSearchDirs.clear();
    if (sfxDirPath && sfxDirPath[0] != '\0') {
        m_sfxSearchDirs.emplace_back(sfxDirPath);
    }
    m_sfxSearchDirs.emplace_back("sdmc:/switch/tetrio-nx/sfx");
    m_sfxSearchDirs.emplace_back("./sfx");
    m_sfxSearchDirs.emplace_back("sdmc:/switch/sfx");
    m_sfxSearchDirs.emplace_back("romfs:");

    m_initialized = true;

    loadAndSynthesizeAllSfx(sfxDirPath ? sfxDirPath : SFX_DIR_PATH);
    setSfxVolume(m_sfxVolume);
    setMusicVolume(m_musicVolume);

    // Scan local SD card music folder gracefully (never crashes if empty or missing)
    rescanMusicFolder(musicDirPath);
    if (m_tracks.empty()) rescanMusicFolder("./music");
    if (m_tracks.empty()) rescanMusicFolder("sdmc:/switch/music");
    if (m_musicEnabled && !m_tracks.empty()) {
        nextTrack();
    }
    return true;
}

void AudioManager::shutdown() {
    if (!m_initialized) return;

    Mix_HaltMusic();
    Mix_HaltChannel(-1);

    if (m_currentMusic) {
        Mix_FreeMusic(m_currentMusic);
        m_currentMusic = nullptr;
    }

    freeAllSfx();
    Mix_CloseAudio();
    Mix_Quit();
    m_initialized = false;
}

void AudioManager::freeAllSfx() {
    for (auto*& c : m_sfx) {
        if (c) { Mix_FreeChunk(c); c = nullptr; }
    }
    for (auto*& c : m_comboChunks) {
        if (c) { Mix_FreeChunk(c); c = nullptr; }
    }
    for (auto*& c : m_comboPowerChunks) {
        if (c) { Mix_FreeChunk(c); c = nullptr; }
    }
    m_customSfxLoaded = 0;
}

Mix_Chunk* AudioManager::tryLoadCustomSfx(const std::string& dir, const char* baseName) {
    (void)dir;
    if (!baseName || baseName[0] == '\0') return nullptr;
    static constexpr const char* exts[4] = {".ogg", ".wav", ".OGG", ".WAV"};
    for (const std::string& candidateDir : m_sfxSearchDirs) {
        if (candidateDir.empty()) continue;
        for (const char* ext : exts) {
            std::string full = candidateDir;
            if (full.back() != '/' && full.back() != ':') full.push_back('/');
            else if (full.back() == ':') full.push_back('/');
            full += baseName;
            full += ext;

            // For romfs:/ paths, fopen/Mix_LoadWAV works directly even when stat() differs
            bool isRomfs = (candidateDir.rfind("romfs:", 0) == 0);
            if (!isRomfs && !fileExists(full)) continue;

            Mix_Chunk* loaded = Mix_LoadWAV(full.c_str());
            if (loaded) {
                Mix_VolumeChunk(loaded, MIX_MAX_VOLUME);
                m_customSfxLoaded++;
                return loaded;
            }
        }
    }
    return nullptr;
}

void AudioManager::loadAndSynthesizeAllSfx(const char* sfxDirPath) {
    freeAllSfx();
    const std::string sfxDir = (sfxDirPath && sfxDirPath[0] != '\0') ? std::string(sfxDirPath) : std::string();

    // Helper: tries SD soundpack names first (.ogg/.wav); falls back to percussive TETR.IO synthesis
    auto loadOrSynth = [&](SfxId id,
                           std::initializer_list<const char*> sdNames,
                           const std::vector<SynthLayer>& fallbackLayers,
                           float peak = 0.90f) {
        Mix_Chunk* chunk = nullptr;
        for (const char* name : sdNames) {
            chunk = tryLoadCustomSfx(sfxDir, name);
            if (chunk) break;
        }
        if (!chunk) {
            chunk = buildPercussiveChunk(fallbackLayers, m_specFreq, m_specFormat, m_specChannels, peak);
        }
        m_sfx[static_cast<size_t>(id)] = chunk;
    };

    // Helper: tries SD soundpack names ONLY (.ogg/.wav); silently leaves nullptr if absent
    auto loadOptionalSd = [&](SfxId id, std::initializer_list<const char*> sdNames) {
        Mix_Chunk* chunk = nullptr;
        for (const char* name : sdNames) {
            chunk = tryLoadCustomSfx(sfxDir, name);
            if (chunk) break;
        }
        m_sfx[static_cast<size_t>(id)] = chunk;
    };

    // ------------------------------------------------------------------------
    // 1. MOVE: Ultra-short 12ms crisp tactile click with High-Pass filter (zero beep!)
    // ------------------------------------------------------------------------
    loadOrSynth(SfxId::Move, {"move", "se_game_move"}, {
        {Wave::Noise,    1000.0f, 1000.0f, 0.90f, 0.012f, 0.0f, 0.0003f, 3.2f, 1.0f, FilterMode::HighPass, 3400.0f, 0.9f, 0.0f},
        {Wave::Sine,     260.0f,  95.0f,   0.40f, 0.010f, 0.0f, 0.0003f, 2.8f, 0.6f, FilterMode::HighPass, 180.0f,  0.7f, 0.0f}
    }, 0.62f);

    // ------------------------------------------------------------------------
    // 2. SOFT DROP: Ultra-short 14ms damped mechanical micro-tick
    // ------------------------------------------------------------------------
    loadOrSynth(SfxId::SoftDrop, {"softdrop", "se_game_softdrop"}, {
        {Wave::Noise,    800.0f,  800.0f,  0.65f, 0.014f, 0.0f, 0.0004f, 2.9f, 1.0f, FilterMode::BandPass, 1450.0f, 1.1f, 0.0f},
        {Wave::Sine,     195.0f,  82.0f,   0.50f, 0.014f, 0.0f, 0.0004f, 2.6f, 0.7f, FilterMode::LowPass,  900.0f,  0.7f, 0.0f}
    }, 0.54f);

    // ------------------------------------------------------------------------
    // 3. WALL HIT (sidehit.ogg): Dry woody side-bump knock
    // ------------------------------------------------------------------------
    loadOrSynth(SfxId::WallHit, {"sidehit", "wallhit"}, {
        {Wave::Sine,     160.0f,  62.0f,   0.92f, 0.032f, 0.0f, 0.0004f, 2.5f, 0.55f, FilterMode::LowPass,  650.0f,  0.8f, 0.0f},
        {Wave::Noise,    1000.0f, 1000.0f, 0.45f, 0.014f, 0.0f, 0.0003f, 3.0f, 1.0f,  FilterMode::BandPass, 950.0f,  1.2f, 0.0f}
    }, 0.74f);

    // ------------------------------------------------------------------------
    // 4. FLOOR HIT (floor.ogg) & PIECE LOCK (hit.ogg)
    // ------------------------------------------------------------------------
    loadOrSynth(SfxId::FloorHit, {"floor", "floorhit"}, {
        {Wave::Sine,     128.0f,  48.0f,   0.95f, 0.044f, 0.0f, 0.0004f, 2.4f, 0.5f,  FilterMode::LowPass,  500.0f,  0.8f, 0.0f},
        {Wave::Noise,    1000.0f, 1000.0f, 0.35f, 0.012f, 0.0f, 0.0003f, 3.2f, 1.0f,  FilterMode::BandPass, 1200.0f, 1.0f, 0.0f}
    }, 0.76f);

    loadOrSynth(SfxId::PieceLock, {"hit", "lock"}, {
        {Wave::Sine,     112.0f,  44.0f,   0.98f, 0.052f, 0.0f, 0.0004f, 2.2f, 0.48f, FilterMode::LowPass,  460.0f,  0.8f, 0.0f},
        {Wave::Noise,    1000.0f, 1000.0f, 0.45f, 0.016f, 0.0f, 0.0003f, 2.9f, 1.0f,  FilterMode::BandPass, 920.0f,  1.1f, 0.0f}
    }, 0.82f);

    // IRS / IHS & Finesse Fault
    loadOrSynth(SfxId::Irs, {"irs"}, {
        {Wave::Triangle, 1400.0f, 1980.0f, 0.65f, 0.032f, 0.0f, 0.0004f, 2.6f, 0.8f, FilterMode::HighPass, 900.0f, 0.8f, 0.0f}
    }, 0.78f);
    loadOrSynth(SfxId::Ihs, {"ihs"}, {
        {Wave::Sine,     420.0f,  740.0f,  0.68f, 0.045f, 0.0f, 0.0005f, 2.2f, 0.8f, FilterMode::LowPass,  1600.0f, 0.7f, 0.0f}
    }, 0.78f);
    loadOrSynth(SfxId::FinesseFault, {"finessefault"}, {
        {Wave::SoftSaw,  320.0f,  210.0f,  0.76f, 0.095f, 0.0f, 0.0010f, 2.1f, 0.85f, FilterMode::LowPass, 1500.0f, 0.9f, 0.0f}
    }, 0.82f);

    // ------------------------------------------------------------------------
    // 5. ROTATE: Crisp 20ms sharp high mechanical snap
    // ------------------------------------------------------------------------
    loadOrSynth(SfxId::Rotate, {"rotate", "se_game_rotate"}, {
        {Wave::Noise,    1000.0f, 1000.0f, 0.85f, 0.018f, 0.0f, 0.0003f, 3.0f, 1.0f,  FilterMode::HighPass, 2900.0f, 1.1f, 0.0f},
        {Wave::Triangle, 1650.0f, 920.0f,  0.55f, 0.020f, 0.0f, 0.0003f, 2.9f, 0.65f, FilterMode::HighPass, 1100.0f, 0.8f, 0.0f}
    }, 0.72f);

    // ------------------------------------------------------------------------
    // 6. ROTATE 180: Fast double-snap mechanical flip (or custom rotate180)
    // ------------------------------------------------------------------------
    loadOrSynth(SfxId::Rotate180, {"rotate180", "spin180"}, {
        {Wave::Noise,    1000.0f, 1000.0f, 0.80f, 0.016f, 0.000f, 0.0003f, 3.0f, 1.0f, FilterMode::HighPass, 2600.0f, 1.0f, -0.15f},
        {Wave::Triangle, 1480.0f, 880.0f,  0.48f, 0.018f, 0.000f, 0.0003f, 2.8f, 0.7f, FilterMode::HighPass, 1000.0f, 0.8f, -0.15f},
        {Wave::Noise,    1000.0f, 1000.0f, 0.85f, 0.016f, 0.015f, 0.0003f, 3.0f, 1.0f, FilterMode::HighPass, 3400.0f, 1.1f,  0.15f},
        {Wave::Triangle, 1980.0f, 1180.0f, 0.52f, 0.018f, 0.015f, 0.0003f, 2.8f, 0.7f, FilterMode::HighPass, 1200.0f, 0.8f,  0.15f}
    }, 0.76f);

    // ------------------------------------------------------------------------
    // 7. SPIN (T-Spin / All-Spin lock-in): Metallic / crystalline harmonic chime!
    // ------------------------------------------------------------------------
    loadOrSynth(SfxId::SpinSlot, {"spin", "se_game_spin"}, {
        {Wave::Noise,    1000.0f, 1000.0f, 0.55f, 0.016f, 0.000f, 0.0003f, 3.2f, 1.0f, FilterMode::HighPass, 4200.0f, 1.2f,  0.00f},
        {Wave::Sine,     1046.5f, 1054.0f, 0.82f, 0.145f, 0.000f, 0.0006f, 1.9f, 1.0f, FilterMode::None,     0.0f,    0.7f, -0.18f},
        {Wave::Sine,     2093.0f, 2102.0f, 0.56f, 0.130f, 0.005f, 0.0006f, 2.1f, 1.0f, FilterMode::None,     0.0f,    0.7f,  0.18f},
        // Inharmonic metallic bell partials (2.756x & 4.07x) for true crystalline ring!
        {Wave::Sine,     2884.0f, 2860.0f, 0.42f, 0.115f, 0.002f, 0.0005f, 2.4f, 1.0f, FilterMode::None,     0.0f,    0.7f, -0.25f},
        {Wave::Sine,     4259.0f, 4210.0f, 0.24f, 0.085f, 0.004f, 0.0005f, 2.8f, 1.0f, FilterMode::None,     0.0f,    0.7f,  0.25f}
    }, 0.92f);

    // ------------------------------------------------------------------------
    // 8. HOLD: Crisp mechanical swap + airy filtered swoosh
    // ------------------------------------------------------------------------
    loadOrSynth(SfxId::Hold, {"hold", "se_game_hold"}, {
        {Wave::Noise,    1000.0f, 1000.0f, 0.72f, 0.052f, 0.000f, 0.0015f, 2.1f, 1.0f, FilterMode::BandPass, 1850.0f, 1.4f, 0.0f},
        {Wave::Noise,    1000.0f, 1000.0f, 0.55f, 0.012f, 0.000f, 0.0003f, 3.2f, 1.0f, FilterMode::HighPass, 3600.0f, 1.0f, 0.0f},
        {Wave::Sine,     380.0f,  590.0f,  0.48f, 0.048f, 0.003f, 0.0010f, 2.3f, 0.8f, FilterMode::LowPass,  1400.0f, 0.7f, 0.0f}
    }, 0.82f);

    // ------------------------------------------------------------------------
    // 9. HARD DROP: Dry percussive "thump" (exact 140Hz -> 45Hz fast pitch drop
    //    + sharp initial impact click transient!)
    // ------------------------------------------------------------------------
    loadOrSynth(SfxId::HardDrop, {"harddrop", "se_game_harddrop"}, {
        // Primary dry bass thump: fast curved drop 140Hz -> 45Hz
        {Wave::Sine,     140.0f,  45.0f,   1.00f, 0.088f, 0.000f, 0.0004f, 2.0f, 0.42f, FilterMode::LowPass,  420.0f,  0.75f, 0.0f},
        // Warm woody punch body
        {Wave::Triangle, 140.0f,  45.0f,   0.45f, 0.055f, 0.000f, 0.0004f, 2.4f, 0.45f, FilterMode::LowPass,  620.0f,  0.80f, 0.0f},
        // Initial crisp impact click transient (5ms HPF + 14ms knock)
        {Wave::Noise,    1000.0f, 1000.0f, 0.78f, 0.006f, 0.000f, 0.0002f, 3.4f, 1.00f, FilterMode::HighPass, 2600.0f, 0.95f, 0.0f},
        {Wave::Noise,    1000.0f, 1000.0f, 0.52f, 0.018f, 0.000f, 0.0002f, 2.8f, 1.00f, FilterMode::BandPass, 780.0f,  1.20f, 0.0f}
    }, 0.96f);

    // ------------------------------------------------------------------------
    // 10. LINE CLEARS: Clean, full-bodied synthesized chords with smooth decay
    // ------------------------------------------------------------------------
    Mix_Chunk* sharedClearLine = tryLoadCustomSfx(sfxDir, "clearline");

    auto loadClearLine = [&](SfxId id, const char* specificName,
                             const std::vector<SynthLayer>& fallback, float peak) {
        Mix_Chunk* specific = tryLoadCustomSfx(sfxDir, specificName);
        if (specific) {
            m_sfx[static_cast<size_t>(id)] = specific;
        } else if (sharedClearLine) {
            // Point to freshly loaded independent copy so freeAllSfx never double-frees
            Mix_Chunk* copy = tryLoadCustomSfx(sfxDir, "clearline");
            m_sfx[static_cast<size_t>(id)] = copy ? copy : buildPercussiveChunk(fallback, m_specFreq, m_specFormat, m_specChannels, peak);
            if (copy) m_customSfxLoaded--; // don't double-count the same file
        } else {
            m_sfx[static_cast<size_t>(id)] = buildPercussiveChunk(fallback, m_specFreq, m_specFormat, m_specChannels, peak);
        }
    };
    if (sharedClearLine) {
        Mix_FreeChunk(sharedClearLine);
        m_customSfxLoaded--; // will be counted cleanly once below if present
    }

    // Single: warm C-major dyad + crisp air sweep
    loadClearLine(SfxId::ClearSingle, "clearsingle", {
        {Wave::SoftSaw,  523.25f, 523.25f, 0.65f, 0.165f, 0.000f, 0.002f, 1.6f, 1.0f, FilterMode::LowPass,  2600.0f, 0.75f, -0.15f},
        {Wave::Sine,     659.25f, 659.25f, 0.58f, 0.180f, 0.008f, 0.002f, 1.6f, 1.0f, FilterMode::None,     0.0f,    0.70f,  0.15f},
        {Wave::Sine,     261.63f, 261.63f, 0.42f, 0.150f, 0.000f, 0.002f, 1.8f, 1.0f, FilterMode::None,     0.0f,    0.70f,  0.00f},
        {Wave::Noise,    1000.0f, 1000.0f, 0.30f, 0.055f, 0.000f, 0.001f, 2.4f, 1.0f, FilterMode::HighPass, 3800.0f, 0.90f,  0.00f}
    }, 0.88f);

    // Double: fuller C-E-G triad + light sub punch
    loadClearLine(SfxId::ClearDouble, "cleardouble", {
        {Wave::Sine,     130.0f,  52.0f,   0.52f, 0.095f, 0.000f, 0.001f, 2.0f, 0.5f, FilterMode::LowPass,  450.0f,  0.75f,  0.00f},
        {Wave::SoftSaw,  523.25f, 523.25f, 0.64f, 0.190f, 0.000f, 0.002f, 1.5f, 1.0f, FilterMode::LowPass,  3000.0f, 0.75f, -0.22f},
        {Wave::SoftSaw,  659.25f, 659.25f, 0.58f, 0.195f, 0.012f, 0.002f, 1.5f, 1.0f, FilterMode::LowPass,  3000.0f, 0.75f,  0.00f},
        {Wave::Sine,     783.99f, 783.99f, 0.62f, 0.215f, 0.024f, 0.002f, 1.4f, 1.0f, FilterMode::None,     0.0f,    0.70f,  0.22f},
        {Wave::Noise,    1000.0f, 1000.0f, 0.32f, 0.065f, 0.000f, 0.001f, 2.3f, 1.0f, FilterMode::HighPass, 4000.0f, 0.90f,  0.00f}
    }, 0.91f);

    // Triple: lush C-E-G-B chord + energetic shimmer
    loadClearLine(SfxId::ClearTriple, "cleartriple", {
        {Wave::Sine,     135.0f,  48.0f,   0.64f, 0.115f, 0.000f, 0.001f, 1.9f, 0.5f, FilterMode::LowPass,  460.0f,  0.75f,  0.00f},
        {Wave::SoftSaw,  523.25f, 523.25f, 0.64f, 0.215f, 0.000f, 0.002f, 1.4f, 1.0f, FilterMode::LowPass,  3400.0f, 0.75f, -0.28f},
        {Wave::SoftSaw,  659.25f, 659.25f, 0.60f, 0.220f, 0.015f, 0.002f, 1.4f, 1.0f, FilterMode::LowPass,  3400.0f, 0.75f, -0.08f},
        {Wave::SoftSaw,  783.99f, 783.99f, 0.60f, 0.230f, 0.028f, 0.002f, 1.4f, 1.0f, FilterMode::LowPass,  3600.0f, 0.75f,  0.14f},
        {Wave::Sine,     987.77f, 987.77f, 0.58f, 0.250f, 0.040f, 0.002f, 1.3f, 1.0f, FilterMode::None,     0.0f,    0.70f,  0.28f},
        {Wave::Noise,    1000.0f, 1000.0f, 0.34f, 0.075f, 0.000f, 0.001f, 2.2f, 1.0f, FilterMode::HighPass, 4200.0f, 0.90f,  0.00f}
    }, 0.93f);

    // Quad (TETRIS!): Massive rich Major-add9 synth chord + deep sub impact + sparkle decay
    loadOrSynth(SfxId::ClearQuad, {"clearquad", "quad", "se_game_quad"}, {
        {Wave::Sine,     145.0f,  42.0f,    0.95f, 0.180f, 0.000f, 0.0008f, 1.6f, 0.42f, FilterMode::LowPass,  420.0f,  0.75f,  0.00f},
        {Wave::SoftSaw,  523.25f, 523.25f,  0.72f, 0.290f, 0.000f, 0.0025f, 1.25f, 1.0f, FilterMode::LowPass,  3800.0f, 0.75f, -0.35f},
        {Wave::SoftSaw,  659.25f, 659.25f,  0.68f, 0.295f, 0.016f, 0.0025f, 1.25f, 1.0f, FilterMode::LowPass,  3800.0f, 0.75f, -0.12f},
        {Wave::SoftSaw,  783.99f, 783.99f,  0.68f, 0.310f, 0.032f, 0.0025f, 1.25f, 1.0f, FilterMode::LowPass,  4000.0f, 0.75f,  0.12f},
        {Wave::Sine,     1046.50f, 1046.50f, 0.74f, 0.350f, 0.048f, 0.0025f, 1.20f, 1.0f, FilterMode::None,     0.0f,    0.70f,  0.35f},
        {Wave::Sine,     1174.66f, 1174.66f, 0.45f, 0.320f, 0.062f, 0.0025f, 1.25f, 1.0f, FilterMode::None,     0.0f,    0.70f,  0.00f},
        {Wave::Noise,    1000.0f, 1000.0f,  0.40f, 0.110f, 0.000f, 0.0010f, 2.0f,  1.0f, FilterMode::HighPass, 4400.0f, 0.90f,  0.00f}
    }, 0.96f);

    // Clear Spin (T-Spin / All-Spin clear): Crystalline metallic power chord + punchy sub
    loadOrSynth(SfxId::ClearSpin, {"clearspin", "se_game_tspin"}, {
        {Wave::Sine,     150.0f,  46.0f,    0.85f, 0.155f, 0.000f, 0.0008f, 1.7f, 0.45f, FilterMode::LowPass,  440.0f,  0.75f,  0.00f},
        {Wave::SoftSaw,  587.33f, 587.33f,  0.72f, 0.250f, 0.000f, 0.0020f, 1.35f, 1.0f, FilterMode::LowPass,  3800.0f, 0.75f, -0.30f},
        {Wave::SoftSaw,  880.00f, 880.00f,  0.70f, 0.270f, 0.020f, 0.0020f, 1.30f, 1.0f, FilterMode::LowPass,  4200.0f, 0.75f,  0.30f},
        {Wave::Sine,     1318.51f, 1324.0f, 0.68f, 0.300f, 0.036f, 0.0020f, 1.25f, 1.0f, FilterMode::None,     0.0f,    0.70f,  0.00f},
        {Wave::Sine,     2637.02f, 2610.0f, 0.30f, 0.180f, 0.012f, 0.0010f, 2.00f, 1.0f, FilterMode::None,     0.0f,    0.70f,  0.20f}
    }, 0.96f);

    // Clear B2B: Radiant harmonic shimmer chord
    loadOrSynth(SfxId::ClearBtb, {"clearbtb", "btb_clear"}, {
        {Wave::SoftSaw,  659.25f, 659.25f,  0.68f, 0.210f, 0.000f, 0.002f, 1.4f, 1.0f, FilterMode::LowPass, 3800.0f, 0.75f, -0.22f},
        {Wave::Sine,     987.77f, 987.77f,  0.66f, 0.240f, 0.022f, 0.002f, 1.35f, 1.0f, FilterMode::None,   0.0f,    0.70f,  0.22f},
        {Wave::Sine,     1318.51f, 1318.51f, 0.56f, 0.260f, 0.044f, 0.002f, 1.30f, 1.0f, FilterMode::None,   0.0f,    0.70f,  0.00f}
    }, 0.92f);

    // ------------------------------------------------------------------------
    // 11. B2B Escalation Chimes & Breaks
    // ------------------------------------------------------------------------
    loadOrSynth(SfxId::Btb1, {"btb_1"}, {
        {Wave::Sine, 880.00f,  1174.66f, 0.76f, 0.16f, 0.015f, 0.002f, 1.5f, 0.8f, FilterMode::None, 0.0f, 0.7f, 0.0f}
    }, 0.80f);
    loadOrSynth(SfxId::Btb2, {"btb_2"}, {
        {Wave::Sine, 1046.50f, 1318.51f, 0.78f, 0.17f, 0.012f, 0.002f, 1.45f, 0.8f, FilterMode::None, 0.0f, 0.7f, -0.22f},
        {Wave::Sine, 1318.51f, 1567.98f, 0.70f, 0.20f, 0.036f, 0.002f, 1.45f, 0.8f, FilterMode::None, 0.0f, 0.7f,  0.22f}
    }, 0.86f);
    loadOrSynth(SfxId::Btb3, {"btb_3"}, {
        {Wave::Sine, 1174.66f, 1567.98f, 0.82f, 0.18f, 0.008f, 0.002f, 1.40f, 0.8f, FilterMode::None, 0.0f, 0.7f, -0.28f},
        {Wave::Sine, 1567.98f, 2093.00f, 0.80f, 0.22f, 0.034f, 0.002f, 1.35f, 0.8f, FilterMode::None, 0.0f, 0.7f,  0.28f}
    }, 0.90f);

    loadOrSynth(SfxId::BtbBreak, {"btb_break", "btbbreak"}, {
        {Wave::SoftSaw,  310.0f, 68.0f, 0.88f, 0.26f, 0.00f, 0.002f, 1.5f, 0.75f, FilterMode::LowPass, 1400.0f, 0.85f,  0.0f},
        {Wave::Triangle, 215.0f, 54.0f, 0.60f, 0.22f, 0.01f, 0.002f, 1.6f, 0.75f, FilterMode::LowPass, 950.0f,  0.75f,  0.0f}
    }, 0.90f);

    loadOrSynth(SfxId::ComboBreak, {"combobreak", "combo_break"}, {
        {Wave::Triangle, 280.0f, 112.0f, 0.84f, 0.16f, 0.0f, 0.002f, 1.7f, 0.8f, FilterMode::LowPass, 1100.0f, 0.75f, 0.0f}
    }, 0.76f);

    // ------------------------------------------------------------------------
    // 12. ALL CLEAR: Radiant 6-note Major-9 sparkling bell arpeggio
    // ------------------------------------------------------------------------
    loadOrSynth(SfxId::AllClear, {"allclear", "all_clear", "perfectclear"}, {
        {Wave::Sine,     523.25f,  525.0f,  0.78f, 0.40f, 0.000f, 0.002f, 1.20f, 1.0f, FilterMode::None, 0.0f, 0.7f, -0.45f},
        {Wave::Sine,     659.25f,  661.0f,  0.74f, 0.40f, 0.042f, 0.002f, 1.20f, 1.0f, FilterMode::None, 0.0f, 0.7f, -0.22f},
        {Wave::Sine,     783.99f,  786.0f,  0.78f, 0.42f, 0.084f, 0.002f, 1.20f, 1.0f, FilterMode::None, 0.0f, 0.7f,  0.05f},
        {Wave::Sine,     987.77f,  990.0f,  0.74f, 0.44f, 0.126f, 0.002f, 1.15f, 1.0f, FilterMode::None, 0.0f, 0.7f,  0.25f},
        {Wave::Sine,     1174.66f, 1178.0f, 0.84f, 0.50f, 0.168f, 0.002f, 1.15f, 1.0f, FilterMode::None, 0.0f, 0.7f,  0.45f},
        {Wave::Sine,     1567.98f, 1572.0f, 0.62f, 0.52f, 0.210f, 0.002f, 1.15f, 1.0f, FilterMode::None, 0.0f, 0.7f,  0.00f}
    }, 0.96f);

    // ------------------------------------------------------------------------
    // 13. Garbage Rise, Garbage Smash, KO, Game Over Explosion, Complete
    // ------------------------------------------------------------------------
    loadOrSynth(SfxId::GarbageRise, {"damage_medium", "damage_small", "garbagerise", "garbage_rise"}, {
        {Wave::SoftSaw,  118.0f, 205.0f, 0.84f, 0.18f, 0.0f, 0.002f, 1.6f, 0.8f, FilterMode::LowPass, 1100.0f, 0.9f, 0.0f},
        {Wave::Sine,     85.0f,  145.0f, 0.60f, 0.16f, 0.0f, 0.002f, 1.7f, 0.8f, FilterMode::None,    0.0f,    0.7f, 0.0f}
    }, 0.86f);

    loadOrSynth(SfxId::GarbageSmash, {"impact", "damage_large", "garbagesmash", "garbage_in"}, {
        {Wave::Sine,     130.0f, 40.0f,   0.92f, 0.19f, 0.0f, 0.0008f, 1.7f, 0.45f, FilterMode::LowPass,  500.0f,  0.8f, 0.0f},
        {Wave::Noise,    1000.0f, 1000.0f, 0.68f, 0.12f, 0.0f, 0.0005f, 2.2f, 1.00f, FilterMode::BandPass, 1050.0f, 1.1f, 0.0f}
    }, 0.92f);

    loadOrSynth(SfxId::DamageAlert, {"damage_alert"}, {
        {Wave::Triangle, 660.0f, 880.0f,  0.76f, 0.085f, 0.0f,  0.001f, 1.8f, 0.8f, FilterMode::None, 0.0f, 0.7f, 0.0f},
        {Wave::Sine,     880.0f, 1174.7f, 0.70f, 0.095f, 0.05f, 0.001f, 1.8f, 0.8f, FilterMode::None, 0.0f, 0.7f, 0.0f}
    }, 0.84f);

    loadOrSynth(SfxId::Counter, {"counter"}, {
        {Wave::SoftSaw,  440.0f, 784.0f,  0.74f, 0.11f, 0.0f, 0.001f, 1.7f, 0.75f, FilterMode::LowPass, 3200.0f, 0.8f, 0.0f}
    }, 0.85f);

    loadOrSynth(SfxId::Offset, {"offset", "counter"}, {
        {Wave::Sine,     587.33f, 1046.5f, 0.78f, 0.13f, 0.0f, 0.001f, 1.6f, 0.80f, FilterMode::None, 0.0f, 0.7f, 0.0f}
    }, 0.86f);

    loadOrSynth(SfxId::SurgeFire, {"fire", "detonated"}, {
        {Wave::SoftSaw,  180.0f, 520.0f,  0.86f, 0.28f, 0.00f, 0.002f, 1.4f, 0.7f, FilterMode::LowPass, 2800.0f, 0.85f, -0.2f},
        {Wave::Noise,    1000.0f, 1000.0f, 0.65f, 0.24f, 0.00f, 0.001f, 1.6f, 1.0f, FilterMode::BandPass, 1600.0f, 1.1f,  0.2f}
    }, 0.94f);

    loadOrSynth(SfxId::ThunderSmall, {"thunder2", "thunder1"}, {
        {Wave::Sine,     125.0f, 38.0f,   0.90f, 0.26f, 0.0f, 0.001f, 1.5f, 0.5f, FilterMode::LowPass,  450.0f, 0.8f, 0.0f},
        {Wave::Noise,    1000.0f, 1000.0f, 0.60f, 0.22f, 0.0f, 0.001f, 1.8f, 1.0f, FilterMode::BandPass, 1100.0f, 1.0f, 0.0f}
    }, 0.92f);

    loadOrSynth(SfxId::ThunderBig, {"thunder6", "thunder5"}, {
        {Wave::Sine,     140.0f, 30.0f,   0.98f, 0.38f, 0.0f, 0.001f, 1.4f, 0.45f, FilterMode::LowPass,  420.0f, 0.8f, 0.0f},
        {Wave::Noise,    1000.0f, 1000.0f, 0.78f, 0.34f, 0.0f, 0.001f, 1.6f, 1.0f,  FilterMode::BandPass, 920.0f, 0.9f, 0.0f}
    }, 0.96f);

    loadOrSynth(SfxId::RankRaise, {"rankraise", "ratingraise"}, {
        {Wave::Sine,     523.25f, 1046.5f, 0.82f, 0.32f, 0.00f, 0.002f, 1.3f, 0.8f, FilterMode::None, 0.0f, 0.7f, -0.2f},
        {Wave::Sine,     659.25f, 1318.5f, 0.84f, 0.36f, 0.08f, 0.002f, 1.3f, 0.8f, FilterMode::None, 0.0f, 0.7f,  0.2f}
    }, 0.94f);

    loadOrSynth(SfxId::RankLower, {"ranklower", "ratinglower"}, {
        {Wave::Triangle, 440.0f, 220.0f,  0.76f, 0.28f, 0.0f, 0.002f, 1.5f, 0.8f, FilterMode::LowPass, 1200.0f, 0.8f, 0.0f}
    }, 0.84f);

    loadOrSynth(SfxId::ZenithWhirl, {"speed_tick_whirl", "levelup"}, {
        {Wave::Sine,     440.0f, 1320.0f, 0.82f, 0.26f, 0.0f, 0.002f, 1.4f, 0.8f, FilterMode::None, 0.0f, 0.7f, 0.0f}
    }, 0.92f);

    loadOrSynth(SfxId::KO, {"elim", "ko", "eliminated"}, {
        {Wave::SoftSaw,  523.25f, 1046.50f, 0.84f, 0.18f, 0.00f, 0.0015f, 1.5f, 0.7f, FilterMode::LowPass, 3400.0f, 0.75f, -0.25f},
        {Wave::Sine,     783.99f, 1567.98f, 0.88f, 0.24f, 0.04f, 0.0015f, 1.4f, 0.7f, FilterMode::None,    0.0f,    0.70f,  0.25f}
    }, 0.94f);

    loadOrSynth(SfxId::Warning, {"warning"}, {
        {Wave::Sine,     740.0f, 680.0f, 0.76f, 0.14f, 0.0f, 0.002f, 1.9f, 0.9f, FilterMode::None, 0.0f, 0.7f, 0.0f}
    }, 0.80f);
    loadOrSynth(SfxId::HyperAlert, {"hyperalert"}, {
        {Wave::SoftSaw,  960.0f, 820.0f, 0.84f, 0.16f, 0.0f, 0.001f, 1.8f, 0.9f, FilterMode::HighPass, 400.0f, 0.8f, 0.0f}
    }, 0.86f);
    loadOrSynth(SfxId::Clutch, {"clutch"}, {
        {Wave::Sine,     659.25f, 1046.50f, 0.82f, 0.20f, 0.00f, 0.0015f, 1.4f, 0.75f, FilterMode::None, 0.0f, 0.7f, -0.15f},
        {Wave::Sine,     987.77f, 1318.51f, 0.78f, 0.24f, 0.03f, 0.0015f, 1.35f, 0.8f, FilterMode::None, 0.0f, 0.7f,  0.15f}
    }, 0.92f);

    loadOrSynth(SfxId::TopOut, {"topout", "shatter"}, {
        {Wave::Sine,     150.0f,  26.0f,   1.00f, 0.50f, 0.00f, 0.0010f, 1.45f, 0.45f, FilterMode::LowPass,  380.0f,  0.8f,  0.00f},
        {Wave::Noise,    1000.0f, 1000.0f, 0.82f, 0.42f, 0.00f, 0.0008f, 1.75f, 1.00f, FilterMode::BandPass, 850.0f,  0.9f,  0.00f}
    }, 0.96f);
    loadOrSynth(SfxId::GameOver, {"gameover", "failure"}, {
        {Wave::SoftSaw,  310.0f,  125.0f,  0.68f, 0.48f, 0.14f, 0.0050f, 1.50f, 0.85f, FilterMode::LowPass,  1200.0f, 0.8f,  0.00f}
    }, 0.88f);

    loadOrSynth(SfxId::LevelUp, {"levelup"}, {
        {Wave::SoftSaw,  587.33f, 587.33f, 0.68f, 0.16f, 0.00f, 0.0015f, 1.5f, 1.0f, FilterMode::LowPass, 3400.0f, 0.75f, -0.20f},
        {Wave::Sine,     880.00f, 880.00f, 0.74f, 0.20f, 0.05f, 0.0015f, 1.4f, 1.0f, FilterMode::None,    0.0f,    0.70f,  0.20f},
        {Wave::Sine,     1174.66f,1174.66f,0.82f, 0.26f, 0.10f, 0.0015f, 1.3f, 1.0f, FilterMode::None,    0.0f,    0.70f,  0.00f}
    }, 0.92f);

    loadOrSynth(SfxId::Timer1, {"timer1"}, {
        {Wave::Sine,     880.0f, 870.0f, 0.74f, 0.055f, 0.0f, 0.0008f, 2.2f, 1.0f, FilterMode::None, 0.0f, 0.7f, 0.0f}
    }, 0.76f);
    loadOrSynth(SfxId::Timer2, {"timer2"}, {
        {Wave::Sine,     1318.5f, 1300.0f, 0.86f, 0.075f, 0.0f, 0.0008f, 2.0f, 1.0f, FilterMode::None, 0.0f, 0.7f, 0.0f}
    }, 0.84f);

    // ------------------------------------------------------------------------
    // 14. BOARD APPEAR, COUNTDOWN 3-2-1-GO! & RESULTS / PERSONAL BEST
    // ------------------------------------------------------------------------
    loadOrSynth(SfxId::BoardAppear, {"boardappear"}, {
        {Wave::Noise,    1000.0f, 1000.0f, 0.58f, 0.095f, 0.0f, 0.002f, 1.8f, 1.0f, FilterMode::BandPass, 1400.0f, 1.1f, 0.0f},
        {Wave::Sine,     220.0f,  440.0f,  0.55f, 0.110f, 0.0f, 0.002f, 1.9f, 0.8f, FilterMode::LowPass,  1200.0f, 0.7f, 0.0f}
    }, 0.78f);

    loadOrSynth(SfxId::Countdown3, {"countdown3", "countdown"}, {
        {Wave::Sine,     523.25f, 515.0f, 0.82f, 0.095f, 0.0f, 0.001f, 2.0f, 1.0f, FilterMode::None,     0.0f,    0.7f, 0.0f},
        {Wave::Noise,    1000.0f, 1000.0f,0.32f, 0.012f, 0.0f, 0.0003f,3.0f, 1.0f, FilterMode::HighPass, 2800.0f, 1.0f, 0.0f}
    }, 0.84f);
    loadOrSynth(SfxId::Countdown2, {"countdown2", "countdown"}, {
        {Wave::Sine,     659.25f, 650.0f, 0.82f, 0.095f, 0.0f, 0.001f, 2.0f, 1.0f, FilterMode::None,     0.0f,    0.7f, 0.0f},
        {Wave::Noise,    1000.0f, 1000.0f,0.32f, 0.012f, 0.0f, 0.0003f,3.0f, 1.0f, FilterMode::HighPass, 3000.0f, 1.0f, 0.0f}
    }, 0.85f);
    loadOrSynth(SfxId::Countdown1, {"countdown1", "countdown"}, {
        {Wave::Sine,     783.99f, 775.0f, 0.84f, 0.095f, 0.0f, 0.001f, 2.0f, 1.0f, FilterMode::None,     0.0f,    0.7f, 0.0f},
        {Wave::Noise,    1000.0f, 1000.0f,0.35f, 0.012f, 0.0f, 0.0003f,3.0f, 1.0f, FilterMode::HighPass, 3200.0f, 1.0f, 0.0f}
    }, 0.86f);

    loadOrSynth(SfxId::Go, {"go", "rsg_go", "start"}, {
        {Wave::SoftSaw,  523.25f, 523.25f,  0.65f, 0.22f, 0.000f, 0.0015f, 1.4f, 1.0f, FilterMode::LowPass, 3600.0f, 0.75f, -0.20f},
        {Wave::SoftSaw,  783.99f, 783.99f,  0.68f, 0.24f, 0.012f, 0.0015f, 1.4f, 1.0f, FilterMode::LowPass, 3800.0f, 0.75f,  0.20f},
        {Wave::Sine,     1046.50f, 1046.50f, 0.82f, 0.28f, 0.024f, 0.0015f, 1.3f, 1.0f, FilterMode::None,   0.0f,    0.70f,  0.00f}
    }, 0.90f);

    loadOrSynth(SfxId::Finish, {"finish", "victory", "complete"}, {
        {Wave::SoftSaw,  523.25f,  523.25f,  0.74f, 0.22f, 0.00f, 0.002f, 1.4f, 1.0f, FilterMode::LowPass, 3400.0f, 0.75f, -0.25f},
        {Wave::SoftSaw,  659.25f,  659.25f,  0.74f, 0.22f, 0.07f, 0.002f, 1.4f, 1.0f, FilterMode::LowPass, 3400.0f, 0.75f,  0.00f},
        {Wave::SoftSaw,  783.99f,  783.99f,  0.78f, 0.25f, 0.14f, 0.002f, 1.4f, 1.0f, FilterMode::LowPass, 3600.0f, 0.75f,  0.25f},
        {Wave::Sine,     1046.50f, 1046.50f, 0.88f, 0.36f, 0.21f, 0.002f, 1.3f, 1.0f, FilterMode::None,    0.0f,    0.70f,  0.00f}
    }, 0.94f);

    // Optional rich results SFX (loaded if present in SD sfx/ folder, silently skipped if missing)
    loadOptionalSd(SfxId::ScoreSlideIn, {"scoreslide_in"});
    loadOptionalSd(SfxId::ShowScore, {"showscore"});
    loadOrSynth(SfxId::PersonalBest, {"personalbest"}, {
        {Wave::Sine,     783.99f,  783.99f,  0.76f, 0.24f, 0.00f, 0.002f, 1.3f, 1.0f, FilterMode::None, 0.0f, 0.7f, -0.20f},
        {Wave::Sine,     1046.50f, 1046.50f, 0.84f, 0.32f, 0.08f, 0.002f, 1.2f, 1.0f, FilterMode::None, 0.0f, 0.7f,  0.20f}
    }, 0.92f);
    loadOptionalSd(SfxId::Applause, {"applause"});

    // ------------------------------------------------------------------------
    // 15. Clean Tactile UI, Pause & Volume Slider SFX
    // ------------------------------------------------------------------------
    loadOrSynth(SfxId::MenuMove, {"menuhover", "menumove", "hover"}, {
        {Wave::Noise,    1000.0f, 1000.0f, 0.75f, 0.014f, 0.0f, 0.0003f, 3.2f, 1.0f, FilterMode::HighPass, 3200.0f, 1.0f, 0.0f},
        {Wave::Sine,     980.0f,  780.0f,  0.42f, 0.022f, 0.0f, 0.0005f, 2.6f, 0.8f, FilterMode::None,     0.0f,    0.7f, 0.0f}
    }, 0.64f);

    loadOrSynth(SfxId::MenuConfirm, {"menuconfirm", "confirm"}, {
        {Wave::Sine,     783.99f, 1046.50f, 0.76f, 0.085f, 0.000f, 0.001f, 1.8f, 0.75f, FilterMode::None, 0.0f, 0.7f, 0.0f},
        {Wave::Sine,     1567.98f, 1567.98f, 0.36f, 0.075f, 0.018f, 0.001f, 2.0f, 1.00f, FilterMode::None, 0.0f, 0.7f, 0.0f}
    }, 0.78f);

    loadOrSynth(SfxId::MenuBack, {"menuback", "back"}, {
        {Wave::Sine,     587.33f, 392.00f, 0.74f, 0.075f, 0.0f, 0.001f, 1.9f, 0.8f, FilterMode::None, 0.0f, 0.7f, 0.0f}
    }, 0.72f);

    loadOrSynth(SfxId::PauseStart, {"pause_start", "menuback"}, {
        {Wave::Sine,     620.0f, 440.0f, 0.72f, 0.085f, 0.0f, 0.001f, 1.9f, 0.8f, FilterMode::None, 0.0f, 0.7f, 0.0f}
    }, 0.78f);
    loadOrSynth(SfxId::PauseContinue, {"pause_continue", "menuconfirm"}, {
        {Wave::Sine,     440.0f, 660.0f, 0.72f, 0.085f, 0.0f, 0.001f, 1.9f, 0.8f, FilterMode::None, 0.0f, 0.7f, 0.0f}
    }, 0.78f);
    loadOrSynth(SfxId::PauseRetry, {"pause_retry", "menuconfirm"}, {
        {Wave::Sine,     523.25f, 783.99f, 0.76f, 0.095f, 0.0f, 0.001f, 1.8f, 0.8f, FilterMode::None, 0.0f, 0.7f, 0.0f}
    }, 0.82f);
    loadOrSynth(SfxId::PauseExit, {"pause_exit", "menuback"}, {
        {Wave::Sine,     480.0f, 260.0f, 0.74f, 0.11f, 0.0f, 0.001f, 1.8f, 0.8f, FilterMode::None, 0.0f, 0.7f, 0.0f}
    }, 0.78f);
    loadOrSynth(SfxId::SeVolBlip, {"se_vol_blip", "menuhover"}, {
        {Wave::Sine,     880.0f, 880.0f, 0.78f, 0.040f, 0.0f, 0.0005f, 2.4f, 1.0f, FilterMode::None, 0.0f, 0.7f, 0.0f}
    }, 0.78f);

    // ------------------------------------------------------------------------
    // 16. COMBO 1..16: Loads combo_1..combo_16 (.ogg/.wav) from SD or builds
    //     crystal-clear musical bell/marimba ascending scale notes!
    // ------------------------------------------------------------------------
    for (int i = 0; i < 16; ++i) {
        char nameBuf[32];
        char pwrNameBuf[32];
        std::snprintf(nameBuf, sizeof(nameBuf), "combo_%d", i + 1);
        std::snprintf(pwrNameBuf, sizeof(pwrNameBuf), "combo_%d_power", i + 1);

        Mix_Chunk* customCombo = tryLoadCustomSfx(sfxDir, nameBuf);
        Mix_Chunk* customPower = tryLoadCustomSfx(sfxDir, pwrNameBuf);

        float hz = COMBO_SCALE_HZ[i];
        float hiGain = (i >= 6) ? 0.34f : 0.22f;

        if (customCombo) {
            m_comboChunks[i] = customCombo;
        } else {
            m_comboChunks[i] = buildPercussiveChunk({
                // Crisp marimba/kalimba pluck transient + pure musical bell body
                {Wave::Noise,    1000.0f, 1000.0f, 0.22f, 0.008f, 0.004f, 0.0003f, 3.2f, 1.0f, FilterMode::BandPass, std::min(6000.0f, hz * 2.5f), 1.4f, 0.0f},
                {Wave::Sine,     hz,        hz * 1.002f, 0.94f, 0.21f, 0.005f, 0.0012f, 1.45f, 1.0f, FilterMode::None, 0.0f, 0.7f, 0.0f},
                {Wave::Sine,     hz * 2.0f, hz * 2.0f,   hiGain, 0.14f, 0.008f, 0.0012f, 1.95f, 1.0f, FilterMode::None, 0.0f, 0.7f, 0.0f},
                {Wave::Sine,     hz * 0.5f, hz * 0.5f,   0.20f,  0.14f, 0.005f, 0.0015f, 1.90f, 1.0f, FilterMode::None, 0.0f, 0.7f, 0.0f}
            }, m_specFreq, m_specFormat, m_specChannels, 0.92f);
        }

        if (customPower) {
            m_comboPowerChunks[i] = customPower;
        } else if (customCombo) {
            // If user provided combo_N without combo_N_power, load independent copy so power combos use their pack!
            Mix_Chunk* dup = tryLoadCustomSfx(sfxDir, nameBuf);
            if (dup) {
                m_customSfxLoaded--;
                m_comboPowerChunks[i] = dup;
            } else {
                m_comboPowerChunks[i] = buildPercussiveChunk({
                    {Wave::Sine, hz, hz * 1.003f, 0.92f, 0.24f, 0.004f, 0.001f, 1.35f, 1.0f, FilterMode::None, 0.0f, 0.7f, -0.18f},
                    {Wave::Sine, hz * 1.5f, hz * 1.5f, 0.48f, 0.21f, 0.012f, 0.001f, 1.45f, 1.0f, FilterMode::None, 0.0f, 0.7f, 0.18f},
                    {Wave::Sine, hz * 0.5f, hz * 0.5f, 0.45f, 0.19f, 0.003f, 0.001f, 1.55f, 1.0f, FilterMode::None, 0.0f, 0.7f, 0.00f}
                }, m_specFreq, m_specFormat, m_specChannels, 0.95f);
            }
        } else {
            m_comboPowerChunks[i] = buildPercussiveChunk({
                {Wave::Noise,    1000.0f, 1000.0f, 0.26f, 0.010f, 0.003f, 0.0003f, 3.0f, 1.0f, FilterMode::BandPass, std::min(6500.0f, hz * 3.0f), 1.3f, 0.0f},
                {Wave::Sine,     hz,        hz * 1.003f, 0.92f, 0.24f, 0.004f, 0.0010f, 1.35f, 1.0f, FilterMode::None, 0.0f, 0.7f, -0.18f},
                {Wave::Sine,     hz * 1.5f, hz * 1.5f,   0.48f, 0.21f, 0.012f, 0.0010f, 1.45f, 1.0f, FilterMode::None, 0.0f, 0.7f,  0.18f},
                {Wave::Sine,     hz * 0.5f, hz * 0.5f,   0.45f, 0.19f, 0.003f, 0.0010f, 1.55f, 1.0f, FilterMode::None, 0.0f, 0.7f,  0.00f}
            }, m_specFreq, m_specFormat, m_specChannels, 0.95f);
        }
    }
}

void AudioManager::rescanMusicFolder(const char* musicDirPath) {
    m_tracks.clear();
    m_shuffleBag.clear();
    m_currentTrackIdx = -1;

    auto scanDirIntoTracks = [&](const std::string& dirPath) {
        DIR* d = opendir(dirPath.c_str());
        if (!d) return;
        struct dirent* ent = nullptr;
        while ((ent = readdir(d)) != nullptr) {
            const char* name = ent->d_name;
            if (!name || name[0] == '.') continue;
            std::string fname(name);
            if (!hasSupportedAudioExt(fname)) continue;

            std::string full = dirPath;
            if (!full.empty() && full.back() != '/' && full.back() != ':') full.push_back('/');
            full += fname;

            bool isRomfs = (dirPath.rfind("romfs:", 0) == 0);
            if (!isRomfs) {
                struct stat st{};
                if (stat(full.c_str(), &st) != 0 || !S_ISREG(st.st_mode)) continue;
            }
            m_tracks.push_back({full, makePrettyTrackName(fname)});
        }
        closedir(d);
    };

    const char* zoneSub = "menu";
    switch (m_musicZone) {
        case MusicZone::Menu:   zoneSub = "menu";   break;
        case MusicZone::Calm:   zoneSub = "calm";   break;
        case MusicZone::Battle: zoneSub = "battle"; break;
        case MusicZone::Zenith: zoneSub = "zenith"; break;
    }

    if (musicDirPath && musicDirPath[0] != '\0') {
        m_musicBaseDir = musicDirPath;
    }

    // 1. Scan zone-specific tracks first: embedded romfs:/music/<zone> + SD sdmc:/switch/tetrio-nx/music/<zone>
    scanDirIntoTracks(std::string("romfs:/music/") + zoneSub);
    if (!m_musicBaseDir.empty()) {
        scanDirIntoTracks(m_musicBaseDir + "/" + zoneSub);
    }

    // 2. Fallback to root music folders if zone folder has no tracks yet
    if (m_tracks.empty()) {
        scanDirIntoTracks("romfs:/music");
        if (!m_musicBaseDir.empty()) {
            scanDirIntoTracks(m_musicBaseDir);
        }
    }

    std::sort(m_tracks.begin(), m_tracks.end(), [](const LocalTrack& a, const LocalTrack& b) {
        return a.displayName < b.displayName;
    });
}

void AudioManager::setMusicZone(MusicZone zone) {
    if (m_musicZone == zone && !m_tracks.empty()) return;
    m_musicZone = zone;
    if (!m_initialized) return;

    std::string prevPath = (m_currentTrackIdx >= 0 && m_currentTrackIdx < static_cast<int>(m_tracks.size()))
        ? m_tracks[m_currentTrackIdx].fullPath : std::string();

    rescanMusicFolder(m_musicBaseDir.c_str());

    if (m_tracks.empty()) {
        Mix_HaltMusic();
        return;
    }

    if (!prevPath.empty() && Mix_PlayingMusic() != 0) {
        for (size_t i = 0; i < m_tracks.size(); ++i) {
            if (m_tracks[i].fullPath == prevPath) {
                m_currentTrackIdx = static_cast<int>(i);
                return;
            }
        }
    }

    if (m_musicEnabled) {
        int nextIdx = pickNextTrackIndex();
        if (nextIdx >= 0) playTrackByIndex(nextIdx);
    }
}

void AudioManager::refillShuffleBag(int avoidIdx) {
    m_shuffleBag.clear();
    int n = static_cast<int>(m_tracks.size());
    for (int i = 0; i < n; ++i) m_shuffleBag.push_back(i);
    for (int i = n - 1; i > 0; --i) {
        int j = static_cast<int>(nextRand() % static_cast<uint32_t>(i + 1));
        std::swap(m_shuffleBag[i], m_shuffleBag[j]);
    }
    if (n > 1 && m_shuffleBag.back() == avoidIdx) {
        std::swap(m_shuffleBag.back(), m_shuffleBag.front());
    }
}

int AudioManager::pickNextTrackIndex() {
    int n = static_cast<int>(m_tracks.size());
    if (n <= 0) return -1;
    if (n == 1) return 0;

    if (m_shuffle) {
        if (m_shuffleBag.empty()) refillShuffleBag(m_currentTrackIdx);
        int nextIdx = m_shuffleBag.back();
        m_shuffleBag.pop_back();
        return nextIdx;
    }
    return (m_currentTrackIdx + 1) % n;
}

void AudioManager::playTrackByIndex(int index) {
    if (!m_initialized || m_tracks.empty()) return;
    int n = static_cast<int>(m_tracks.size());
    index = ((index % n) + n) % n;

    Mix_HaltMusic();
    if (m_currentMusic) {
        Mix_FreeMusic(m_currentMusic);
        m_currentMusic = nullptr;
    }

    m_currentTrackIdx = index;
    if (!m_musicEnabled) return;

    m_currentMusic = Mix_LoadMUS(m_tracks[index].fullPath.c_str());
    if (!m_currentMusic) return;

    // Keep music slightly below full-scale so SFX punch cleanly over BGM
    int musVol = static_cast<int>(std::round((m_musicVolume / 100.0f) * 0.78f * MIX_MAX_VOLUME));
    Mix_VolumeMusic(std::clamp(musVol, 0, MIX_MAX_VOLUME));
    Mix_PlayMusic(m_currentMusic, (n == 1) ? -1 : 0);
}

void AudioManager::update() {
    if (!m_initialized || !m_musicEnabled || m_tracks.empty()) return;
    if (Mix_PlayingMusic() == 0 && Mix_PausedMusic() == 0) {
        int nextIdx = pickNextTrackIndex();
        if (nextIdx >= 0) playTrackByIndex(nextIdx);
    }
}

void AudioManager::setSfxVolume(int percent) {
    m_sfxVolume = std::clamp(percent, 0, 100);
    if (m_initialized) {
        Mix_Volume(-1, (m_sfxVolume * MIX_MAX_VOLUME) / 100);
    }
}

void AudioManager::setMusicVolume(int percent) {
    m_musicVolume = std::clamp(percent, 0, 100);
    if (m_initialized) {
        int musVol = static_cast<int>(std::round((m_musicVolume / 100.0f) * 0.78f * MIX_MAX_VOLUME));
        Mix_VolumeMusic(std::clamp(musVol, 0, MIX_MAX_VOLUME));
    }
}

void AudioManager::setMusicEnabled(bool enabled) {
    m_musicEnabled = enabled;
    if (!m_initialized) return;
    if (!enabled) {
        Mix_HaltMusic();
    } else if (!m_tracks.empty()) {
        if (m_currentTrackIdx >= 0) playTrackByIndex(m_currentTrackIdx);
        else nextTrack();
    }
}

void AudioManager::setShuffle(bool shuffle) {
    m_shuffle = shuffle;
    m_shuffleBag.clear();
}

void AudioManager::nextTrack() {
    if (m_tracks.empty()) return;
    int nextIdx = pickNextTrackIndex();
    if (nextIdx >= 0) playTrackByIndex(nextIdx);
}

void AudioManager::prevTrack() {
    if (m_tracks.empty()) return;
    int n = static_cast<int>(m_tracks.size());
    int prevIdx = (m_currentTrackIdx <= 0) ? (n - 1) : (m_currentTrackIdx - 1);
    playTrackByIndex(prevIdx);
}

std::string AudioManager::currentTrackName() const {
    if (m_tracks.empty()) {
        return "Sem faixas em /music/ (SFX ativo)";
    }
    if (m_currentTrackIdx < 0 || m_currentTrackIdx >= static_cast<int>(m_tracks.size())) {
        return m_tracks[0].displayName;
    }
    return m_tracks[m_currentTrackIdx].displayName;
}

bool AudioManager::isMusicPlaying() const {
    return m_initialized && m_musicEnabled && !m_tracks.empty() && Mix_PlayingMusic() != 0;
}

std::string AudioManager::audioStatusText() const {
    if (!m_initialized) {
        return m_initError.empty() ? "AUDIO INATIVO" : ("ERRO: " + m_initError.substr(0, 22));
    }
    char buf[64];
    if (m_customSfxLoaded > 0) {
        std::snprintf(buf, sizeof(buf), "%dHz · %d OGG/WAV", m_specFreq, m_customSfxLoaded);
    } else {
        std::snprintf(buf, sizeof(buf), "%dHz · SYNTH WAV", m_specFreq);
    }
    return std::string(buf);
}

void AudioManager::playChunk(Mix_Chunk* chunk, float gainScale) {
    if (!m_initialized || !chunk || m_sfxVolume <= 0) return;
    int ch = Mix_PlayChannel(-1, chunk, 0);
    if (ch < 0) {
        // Steal oldest channel if all 32 are busy during ultra-fast ARR / spins
        ch = Mix_PlayChannel(0, chunk, 0);
    }
    if (ch >= 0) {
        int vol = static_cast<int>(std::round((m_sfxVolume / 100.0f) * gainScale * MIX_MAX_VOLUME));
        Mix_Volume(ch, std::clamp(vol, 0, MIX_MAX_VOLUME));
    }
}

// ============================================================================
// Gameplay & UI SFX Triggers
// ============================================================================
void AudioManager::playMove() {
    uint32_t now = SDL_GetTicks();
    if (now - m_lastMoveMs < 30) return;
    m_lastMoveMs = now;
    playChunk(m_sfx[static_cast<size_t>(SfxId::Move)], 0.88f);
}

void AudioManager::playSoftDrop() {
    uint32_t now = SDL_GetTicks();
    if (now - m_lastSoftDropMs < 35) return;
    m_lastSoftDropMs = now;
    playChunk(m_sfx[static_cast<size_t>(SfxId::SoftDrop)], 0.80f);
}

void AudioManager::playWallHit() {
    uint32_t now = SDL_GetTicks();
    if (now - m_lastWallHitMs < 65) return;
    m_lastWallHitMs = now;
    playChunk(m_sfx[static_cast<size_t>(SfxId::WallHit)], 0.90f);
}

void AudioManager::playFloorHit() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::FloorHit)], 0.90f);
}

void AudioManager::playPieceLock() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::PieceLock)], 0.94f);
}

void AudioManager::playRotate(bool is180, bool isSpinSlot) {
    if (isSpinSlot) {
        playChunk(m_sfx[static_cast<size_t>(SfxId::SpinSlot)], 1.0f);
    } else if (is180) {
        playChunk(m_sfx[static_cast<size_t>(SfxId::Rotate180)], 0.94f);
    } else {
        playChunk(m_sfx[static_cast<size_t>(SfxId::Rotate)], 0.90f);
    }
}

void AudioManager::playHold() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::Hold)], 0.94f);
}

void AudioManager::playIrs() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::Irs)], 0.94f);
}

void AudioManager::playIhs() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::Ihs)], 0.94f);
}

void AudioManager::playFinesseFault() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::FinesseFault)], 0.90f);
}

void AudioManager::playHardDrop() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::HardDrop)], 1.0f);
}

void AudioManager::playLineClear(int lines, bool isSpin, int combo, int b2bCount, bool isAllClear) {
    if (isAllClear) {
        playChunk(m_sfx[static_cast<size_t>(SfxId::AllClear)], 1.0f);
    }
    if (lines <= 0 && !isSpin) return;

    float lineGain = (combo >= 1) ? 0.74f : 0.98f;
    if (isSpin) {
        playChunk(m_sfx[static_cast<size_t>(SfxId::ClearSpin)], 1.0f);
    } else if (lines >= 4) {
        playChunk(m_sfx[static_cast<size_t>(SfxId::ClearQuad)], 1.0f);
    } else if (b2bCount <= 0) {
        if (lines == 3) {
            playChunk(m_sfx[static_cast<size_t>(SfxId::ClearTriple)], lineGain);
        } else if (lines == 2) {
            playChunk(m_sfx[static_cast<size_t>(SfxId::ClearDouble)], lineGain);
        } else {
            playChunk(m_sfx[static_cast<size_t>(SfxId::ClearSingle)], lineGain);
        }
    }

    // Layered B2B: clearbtb.ogg TOGETHER WITH btb_1 (1-3), btb_2 (4-7), or btb_3 (8+)
    if (b2bCount >= 1) {
        playChunk(m_sfx[static_cast<size_t>(SfxId::ClearBtb)], 0.92f);
        SfxId bId = (b2bCount >= 8) ? SfxId::Btb3 : ((b2bCount >= 4) ? SfxId::Btb2 : SfxId::Btb1);
        playChunk(m_sfx[static_cast<size_t>(bId)], 0.90f);
    }

    // Normal vs Power combos: combo_N_power.ogg when Quad (4+) or Spin
    if (combo >= 1) {
        int idx = std::clamp(combo - 1, 0, 15);
        bool usePower = (lines >= 4) || isSpin;
        playChunk(usePower ? m_comboPowerChunks[idx] : m_comboChunks[idx], 1.0f);
    }
}

void AudioManager::playB2BBreak() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::BtbBreak)], 0.95f);
}

void AudioManager::playComboBreak() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::ComboBreak)], 0.88f);
}

void AudioManager::playGarbageRise() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::GarbageRise)], 0.95f);
}

void AudioManager::playGarbageSmash() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::GarbageSmash)], 0.96f);
}

void AudioManager::playDamageAlert() {
    uint32_t now = SDL_GetTicks();
    if (now - m_lastDamageAlertMs < 95) return;
    m_lastDamageAlertMs = now;
    playChunk(m_sfx[static_cast<size_t>(SfxId::DamageAlert)], 0.88f);
}

void AudioManager::playGarbageCancel(bool fullOffset) {
    playChunk(m_sfx[static_cast<size_t>(fullOffset ? SfxId::Offset : SfxId::Counter)], 0.92f);
}

void AudioManager::playSurgeRelease(int surgeLines) {
    playChunk(m_sfx[static_cast<size_t>(SfxId::SurgeFire)], 0.98f);
    SfxId th = (surgeLines >= 8) ? SfxId::ThunderBig : SfxId::ThunderSmall;
    playChunk(m_sfx[static_cast<size_t>(th)], 0.96f);
}

void AudioManager::playSpikeThunder(int attack) {
    if (attack < 6) return;
    SfxId th = (attack >= 10) ? SfxId::ThunderBig : SfxId::ThunderSmall;
    playChunk(m_sfx[static_cast<size_t>(th)], 0.92f);
}

void AudioManager::playRankChange(bool promoted) {
    playChunk(m_sfx[static_cast<size_t>(promoted ? SfxId::RankRaise : SfxId::RankLower)], 0.95f);
}

void AudioManager::playZenithFloorUp() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::ZenithWhirl)], 0.96f);
    playChunk(m_sfx[static_cast<size_t>(SfxId::LevelUp)], 0.88f);
}

void AudioManager::playKO() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::KO)], 0.98f);
}

void AudioManager::playWarning(bool hyper) {
    playChunk(m_sfx[static_cast<size_t>(hyper ? SfxId::HyperAlert : SfxId::Warning)], hyper ? 0.94f : 0.86f);
}

void AudioManager::playClutch() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::Clutch)], 0.96f);
}

void AudioManager::playTopOutExplosion() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::TopOut)], 1.0f);
    playChunk(m_sfx[static_cast<size_t>(SfxId::GameOver)], 0.90f);
}

void AudioManager::playLevelUp() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::LevelUp)], 0.96f);
}

void AudioManager::playTimerTick(bool urgent) {
    playChunk(m_sfx[static_cast<size_t>(urgent ? SfxId::Timer2 : SfxId::Timer1)], urgent ? 0.92f : 0.82f);
}

void AudioManager::playBoardAppear() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::BoardAppear)], 0.86f);
}

void AudioManager::playCountdownStep(int step) {
    SfxId id = (step >= 3) ? SfxId::Countdown3 : ((step == 2) ? SfxId::Countdown2 : SfxId::Countdown1);
    playChunk(m_sfx[static_cast<size_t>(id)], 0.92f);
}

void AudioManager::playCountdown() {
    playCountdownStep(1);
}

void AudioManager::playGo() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::Go)], 0.96f);
}

void AudioManager::playComplete() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::Finish)], 0.98f);
}

void AudioManager::playResultsSequence(bool completed, bool isPersonalBest) {
    if (completed) {
        playChunk(m_sfx[static_cast<size_t>(SfxId::Finish)], 0.98f);
    }
    playChunk(m_sfx[static_cast<size_t>(SfxId::ScoreSlideIn)], 0.88f);
    playChunk(m_sfx[static_cast<size_t>(SfxId::ShowScore)], 0.90f);
    if (isPersonalBest) {
        playChunk(m_sfx[static_cast<size_t>(SfxId::PersonalBest)], 0.98f);
        playChunk(m_sfx[static_cast<size_t>(SfxId::Applause)], 0.92f);
    }
}

void AudioManager::playMenuMove() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::MenuMove)], 0.84f);
}

void AudioManager::playMenuConfirm() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::MenuConfirm)], 0.92f);
}

void AudioManager::playMenuBack() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::MenuBack)], 0.88f);
}

void AudioManager::playPauseStart() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::PauseStart)], 0.90f);
}

void AudioManager::playPauseContinue() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::PauseContinue)], 0.90f);
}

void AudioManager::playPauseRetry() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::PauseRetry)], 0.92f);
}

void AudioManager::playPauseExit() {
    playChunk(m_sfx[static_cast<size_t>(SfxId::PauseExit)], 0.90f);
}

void AudioManager::playVolBlip() {
    uint32_t now = SDL_GetTicks();
    if (now - m_lastVolBlipMs < 45) return;
    m_lastVolBlipMs = now;
    playChunk(m_sfx[static_cast<size_t>(SfxId::SeVolBlip)], 0.90f);
}

} // namespace tetrio
