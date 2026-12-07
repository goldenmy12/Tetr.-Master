#include "storage.hpp"

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <sys/stat.h>

namespace tetrio {

static void ensureSaveDirs() {
    mkdir(SAVE_DIR_ROOT, 0777);
    mkdir(SAVE_DIR_APP, 0777);
    mkdir(MUSIC_DIR_PATH, 0777);
    mkdir("sdmc:/switch/tetrio-nx/sfx", 0777);
}

bool loadSaveData(GameConfig& cfg, SaveRecords& rec, const char* customPath) {
    const char* path = customPath ? customPath : SAVE_FILE_PATH;
    FILE* f = std::fopen(path, "r");
    if (!f) return false;

    char line[256];
    while (std::fgets(line, sizeof(line), f)) {
        char* eq = std::strchr(line, '=');
        if (!eq) continue;
        *eq = '\0';
        const char* key = line;
        const char* val = eq + 1;

        if (std::strcmp(key, "dasMs") == 0) cfg.dasMs = std::atoi(val);
        else if (std::strcmp(key, "arrMs") == 0) cfg.arrMs = std::atoi(val);
        else if (std::strcmp(key, "dcdMs") == 0) cfg.dcdMs = std::atoi(val);
        else if (std::strcmp(key, "sdf") == 0) cfg.sdf = std::atoi(val);
        else if (std::strcmp(key, "cancelDasOnDirChange") == 0) cfg.cancelDasOnDirChange = std::atoi(val) != 0;
        else if (std::strcmp(key, "preventAccidentalHardDrop") == 0) cfg.preventAccidentalHardDrop = std::atoi(val) != 0;
        else if (std::strcmp(key, "spinRule") == 0) cfg.spinRule = static_cast<SpinRule>(std::clamp(std::atoi(val), 0, 2));
        else if (std::strcmp(key, "b2bCharging") == 0) cfg.b2bCharging = std::atoi(val) != 0;
        else if (std::strcmp(key, "stride7Bag") == 0) cfg.stride7Bag = std::atoi(val) != 0;
        else if (std::strcmp(key, "gravityG") == 0) cfg.gravityG = static_cast<float>(std::atof(val));
        else if (std::strcmp(key, "sfxVolume") == 0 || std::strcmp(key, "masterVolume") == 0) cfg.sfxVolume = std::atoi(val);
        else if (std::strcmp(key, "musicVolume") == 0 || std::strcmp(key, "bgmVolume") == 0) cfg.musicVolume = std::atoi(val);
        else if (std::strcmp(key, "rumbleIntensity") == 0) cfg.rumbleIntensity = std::atoi(val);
        else if (std::strcmp(key, "stickGameplay") == 0) cfg.stickGameplay = std::atoi(val) != 0;
        else if (std::strcmp(key, "musicEnabled") == 0 || std::strcmp(key, "bgmEnabled") == 0) cfg.musicEnabled = std::atoi(val) != 0;
        else if (std::strcmp(key, "musicShuffle") == 0) cfg.musicShuffle = std::atoi(val) != 0;
        else if (std::strcmp(key, "showGhost") == 0) cfg.showGhost = std::atoi(val) != 0;
        else if (std::strcmp(key, "finesseFaultSfx") == 0) cfg.finesseFaultSfx = std::atoi(val) != 0;
        else if (std::strcmp(key, "zenithMods") == 0) cfg.zenithMods = static_cast<uint16_t>(std::strtoul(val, nullptr, 10) & 0xFFu);
        else if (std::strcmp(key, "botDifficulty") == 0) cfg.botDifficulty = static_cast<BotDifficulty>(std::clamp(std::atoi(val), 0, 3));
        else if (std::strcmp(key, "royaleDifficulty") == 0) cfg.royaleDifficulty = static_cast<RoyaleDifficulty>(std::clamp(std::atoi(val), 0, 4));
        else if (std::strcmp(key, "skin") == 0) cfg.skin = static_cast<MinoSkin>(std::clamp(std::atoi(val), 0, 5));
        else if (std::strcmp(key, "palette") == 0) cfg.palette = static_cast<ColorPaletteId>(std::clamp(std::atoi(val), 0, 5));
        else if (std::strcmp(key, "btn_left") == 0) cfg.bindings.moveLeft = std::strtoull(val, nullptr, 10);
        else if (std::strcmp(key, "btn_right") == 0) cfg.bindings.moveRight = std::strtoull(val, nullptr, 10);
        else if (std::strcmp(key, "btn_soft") == 0) cfg.bindings.softDrop = std::strtoull(val, nullptr, 10);
        else if (std::strcmp(key, "btn_hard") == 0) cfg.bindings.hardDrop = std::strtoull(val, nullptr, 10);
        else if (std::strcmp(key, "btn_cw") == 0) cfg.bindings.rotateCW = std::strtoull(val, nullptr, 10);
        else if (std::strcmp(key, "btn_ccw") == 0) cfg.bindings.rotateCCW = std::strtoull(val, nullptr, 10);
        else if (std::strcmp(key, "btn_180") == 0) cfg.bindings.rotate180 = std::strtoull(val, nullptr, 10);
        else if (std::strcmp(key, "btn_hold") == 0) cfg.bindings.hold = std::strtoull(val, nullptr, 10);
        else if (std::strcmp(key, "btn_restart") == 0) cfg.bindings.restart = std::strtoull(val, nullptr, 10);
        else if (std::strcmp(key, "btn_pause") == 0) cfg.bindings.pause = std::strtoull(val, nullptr, 10);
        else if (std::strcmp(key, "bestSprintMs") == 0) rec.bestSprintMs = std::atof(val);
        else if (std::strcmp(key, "bestBlitzScore") == 0) rec.bestBlitzScore = std::strtoll(val, nullptr, 10);
        else if (std::strcmp(key, "vsBotWins") == 0) rec.vsBotWins = std::atoi(val);
        else if (std::strcmp(key, "bestRoyalePlacement") == 0) rec.bestRoyalePlacement = std::clamp(std::atoi(val), 1, 99);
        else if (std::strcmp(key, "totalAllClears") == 0) rec.totalAllClears = std::atoi(val);
        else if (std::strcmp(key, "careerTr") == 0) rec.careerTr = std::clamp(std::atoi(val), 0, 25000);
        else if (std::strcmp(key, "dojoMasteredMask") == 0) rec.dojoMasteredMask = static_cast<uint32_t>(std::strtoul(val, nullptr, 10));
        else if (std::strcmp(key, "bestZenithAltitudeM") == 0) rec.bestZenithAltitudeM = std::max(0.0, std::atof(val));
        else if (std::strcmp(key, "bestZenithFloor") == 0) rec.bestZenithFloor = std::clamp(std::atoi(val), 1, 10);
    }

    std::fclose(f);

    // Clamp loaded values to official TETR.IO Handling & Switch ranges
    cfg.dasMs = std::clamp(cfg.dasMs, 17, 333);
    cfg.arrMs = std::clamp(cfg.arrMs, 0, 83);
    cfg.dcdMs = std::clamp(cfg.dcdMs, 0, 333);
    cfg.sdf = std::clamp(cfg.sdf, 5, 41);
    cfg.sfxVolume = std::clamp(cfg.sfxVolume, 0, 100);
    cfg.musicVolume = std::clamp(cfg.musicVolume, 0, 100);
    cfg.rumbleIntensity = std::clamp(cfg.rumbleIntensity, 0, 100);
    if (cfg.bindings.pause == 0) cfg.bindings.pause = (1ULL << 10); // Always keep Pause accessible
    return true;
}

bool writeSaveData(const GameConfig& cfg, const SaveRecords& rec, const char* customPath) {
    if (!customPath) {
        ensureSaveDirs();
    }
    const char* path = customPath ? customPath : SAVE_FILE_PATH;
    FILE* f = std::fopen(path, "w");
    if (!f) return false;

    std::fprintf(f, "dasMs=%d\n", cfg.dasMs);
    std::fprintf(f, "arrMs=%d\n", cfg.arrMs);
    std::fprintf(f, "dcdMs=%d\n", cfg.dcdMs);
    std::fprintf(f, "sdf=%d\n", cfg.sdf);
    std::fprintf(f, "cancelDasOnDirChange=%d\n", cfg.cancelDasOnDirChange ? 1 : 0);
    std::fprintf(f, "preventAccidentalHardDrop=%d\n", cfg.preventAccidentalHardDrop ? 1 : 0);
    std::fprintf(f, "spinRule=%d\n", static_cast<int>(cfg.spinRule));
    std::fprintf(f, "b2bCharging=%d\n", cfg.b2bCharging ? 1 : 0);
    std::fprintf(f, "stride7Bag=%d\n", cfg.stride7Bag ? 1 : 0);
    std::fprintf(f, "gravityG=%.3f\n", cfg.gravityG);
    std::fprintf(f, "sfxVolume=%d\n", cfg.sfxVolume);
    std::fprintf(f, "musicVolume=%d\n", cfg.musicVolume);
    std::fprintf(f, "rumbleIntensity=%d\n", cfg.rumbleIntensity);
    std::fprintf(f, "stickGameplay=%d\n", cfg.stickGameplay ? 1 : 0);
    std::fprintf(f, "musicEnabled=%d\n", cfg.musicEnabled ? 1 : 0);
    std::fprintf(f, "musicShuffle=%d\n", cfg.musicShuffle ? 1 : 0);
    std::fprintf(f, "showGhost=%d\n", cfg.showGhost ? 1 : 0);
    std::fprintf(f, "finesseFaultSfx=%d\n", cfg.finesseFaultSfx ? 1 : 0);
    std::fprintf(f, "zenithMods=%u\n", static_cast<unsigned int>(cfg.zenithMods));
    std::fprintf(f, "botDifficulty=%d\n", static_cast<int>(cfg.botDifficulty));
    std::fprintf(f, "royaleDifficulty=%d\n", static_cast<int>(cfg.royaleDifficulty));
    std::fprintf(f, "skin=%d\n", static_cast<int>(cfg.skin));
    std::fprintf(f, "palette=%d\n", static_cast<int>(cfg.palette));

    std::fprintf(f, "btn_left=%llu\n", static_cast<unsigned long long>(cfg.bindings.moveLeft));
    std::fprintf(f, "btn_right=%llu\n", static_cast<unsigned long long>(cfg.bindings.moveRight));
    std::fprintf(f, "btn_soft=%llu\n", static_cast<unsigned long long>(cfg.bindings.softDrop));
    std::fprintf(f, "btn_hard=%llu\n", static_cast<unsigned long long>(cfg.bindings.hardDrop));
    std::fprintf(f, "btn_cw=%llu\n", static_cast<unsigned long long>(cfg.bindings.rotateCW));
    std::fprintf(f, "btn_ccw=%llu\n", static_cast<unsigned long long>(cfg.bindings.rotateCCW));
    std::fprintf(f, "btn_180=%llu\n", static_cast<unsigned long long>(cfg.bindings.rotate180));
    std::fprintf(f, "btn_hold=%llu\n", static_cast<unsigned long long>(cfg.bindings.hold));
    std::fprintf(f, "btn_restart=%llu\n", static_cast<unsigned long long>(cfg.bindings.restart));
    std::fprintf(f, "btn_pause=%llu\n", static_cast<unsigned long long>(cfg.bindings.pause));

    std::fprintf(f, "bestSprintMs=%.2f\n", rec.bestSprintMs);
    std::fprintf(f, "bestBlitzScore=%lld\n", static_cast<long long>(rec.bestBlitzScore));
    std::fprintf(f, "vsBotWins=%d\n", rec.vsBotWins);
    std::fprintf(f, "bestRoyalePlacement=%d\n", rec.bestRoyalePlacement);
    std::fprintf(f, "totalAllClears=%d\n", rec.totalAllClears);
    std::fprintf(f, "careerTr=%d\n", rec.careerTr);
    std::fprintf(f, "dojoMasteredMask=%u\n", rec.dojoMasteredMask);
    std::fprintf(f, "bestZenithAltitudeM=%.1f\n", rec.bestZenithAltitudeM);
    std::fprintf(f, "bestZenithFloor=%d\n", rec.bestZenithFloor);

    std::fclose(f);
    return true;
}

} // namespace tetrio
