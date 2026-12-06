#pragma once

#include "types.hpp"

namespace tetrio {

constexpr const char* SAVE_DIR_ROOT  = "sdmc:/switch";
constexpr const char* SAVE_DIR_APP   = "sdmc:/switch/tetrio-nx";
constexpr const char* MUSIC_DIR_PATH = "sdmc:/switch/tetrio-nx/music";
constexpr const char* SAVE_FILE_PATH = "sdmc:/switch/tetrio-nx/save.cfg";

bool loadSaveData(GameConfig& cfg, SaveRecords& rec, const char* customPath = nullptr);
bool writeSaveData(const GameConfig& cfg, const SaveRecords& rec, const char* customPath = nullptr);

} // namespace tetrio
