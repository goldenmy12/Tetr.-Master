#pragma once

#include <switch.h>
#include <algorithm>
#include <cmath>
#include <cstring>

namespace tetrio {

// Lightweight, zero-allocation Nintendo Switch HD Rumble controller (100% Offline via libnx HID)
class SwitchRumble {
public:
    void init() {
        std::memset(m_handheld, 0, sizeof(m_handheld));
        std::memset(m_p1Dual, 0, sizeof(m_p1Dual));
        std::memset(m_p1Full, 0, sizeof(m_p1Full));
        std::memset(m_p1Left, 0, sizeof(m_p1Left));
        std::memset(m_p1Right, 0, sizeof(m_p1Right));
        std::memset(m_p2Dual, 0, sizeof(m_p2Dual));
        std::memset(m_p2Full, 0, sizeof(m_p2Full));
        std::memset(m_p2Left, 0, sizeof(m_p2Left));
        std::memset(m_p2Right, 0, sizeof(m_p2Right));

        m_hasHandheld = R_SUCCEEDED(hidInitializeVibrationDevices(m_handheld, 2, HidNpadIdType_Handheld, HidNpadStyleTag_NpadHandheld));
        m_hasP1Dual   = R_SUCCEEDED(hidInitializeVibrationDevices(m_p1Dual,   2, HidNpadIdType_No1,      HidNpadStyleTag_NpadJoyDual));
        m_hasP1Full   = R_SUCCEEDED(hidInitializeVibrationDevices(m_p1Full,   1, HidNpadIdType_No1,      HidNpadStyleTag_NpadFullKey));
        m_hasP1Left   = R_SUCCEEDED(hidInitializeVibrationDevices(m_p1Left,   1, HidNpadIdType_No1,      HidNpadStyleTag_NpadJoyLeft));
        m_hasP1Right  = R_SUCCEEDED(hidInitializeVibrationDevices(m_p1Right,  1, HidNpadIdType_No1,      HidNpadStyleTag_NpadJoyRight));

        m_hasP2Dual   = R_SUCCEEDED(hidInitializeVibrationDevices(m_p2Dual,   2, HidNpadIdType_No2,      HidNpadStyleTag_NpadJoyDual));
        m_hasP2Full   = R_SUCCEEDED(hidInitializeVibrationDevices(m_p2Full,   1, HidNpadIdType_No2,      HidNpadStyleTag_NpadFullKey));
        m_hasP2Left   = R_SUCCEEDED(hidInitializeVibrationDevices(m_p2Left,   1, HidNpadIdType_No2,      HidNpadStyleTag_NpadJoyLeft));
        m_hasP2Right  = R_SUCCEEDED(hidInitializeVibrationDevices(m_p2Right,  1, HidNpadIdType_No2,      HidNpadStyleTag_NpadJoyRight));

        m_ready = true;
        stopAll();
    }

    void setIntensity(int percent) {
        m_scale = std::clamp(percent, 0, 100) / 100.0f;
        if (m_scale <= 0.001f) {
            stopAll();
        }
    }

    void stopAll() {
        for (int p = 0; p < 2; ++p) {
            m_timerSec[p] = 0.0f;
            m_active[p] = false;
            sendToPlayer(p, makeZeroValue());
        }
    }

    void update(float dtSec) {
        if (!m_ready) return;
        for (int p = 0; p < 2; ++p) {
            if (!m_active[p]) continue;
            m_timerSec[p] -= dtSec;
            if (m_timerSec[p] <= 0.0f) {
                m_timerSec[p] = 0.0f;
                m_active[p] = false;
                sendToPlayer(p, makeZeroValue());
            }
        }
    }

    void pulseHardDrop(int playerIdx = 0) {
        trigger(playerIdx, 0.036f, 150.0f, 0.36f, 310.0f, 0.20f);
    }

    void pulseSpinSlot(int playerIdx = 0) {
        trigger(playerIdx, 0.028f, 220.0f, 0.18f, 480.0f, 0.44f);
    }

    void pulseClear(int playerIdx, int lines, bool isSpin, int surgeLines, bool isAllClear) {
        if (isAllClear || surgeLines >= 4) {
            trigger(playerIdx, 0.145f, 130.0f, 0.72f, 380.0f, 0.62f);
        } else if (lines >= 4 || isSpin) {
            trigger(playerIdx, 0.088f, 145.0f, 0.54f, 340.0f, 0.46f);
        } else if (lines >= 2) {
            trigger(playerIdx, 0.048f, 165.0f, 0.28f, 320.0f, 0.22f);
        }
    }

    void pulseGarbageRise(int playerIdx, int lines) {
        float amp = std::clamp(0.28f + lines * 0.05f, 0.28f, 0.68f);
        trigger(playerIdx, 0.075f, 108.0f, amp, 215.0f, amp * 0.55f);
    }

    void pulseTopOut(int playerIdx = 0) {
        trigger(playerIdx, 0.240f, 92.0f, 0.78f, 235.0f, 0.52f);
    }

private:
    static HidVibrationValue makeZeroValue() {
        HidVibrationValue v{};
        v.freq_low = 160.0f;
        v.amp_low = 0.0f;
        v.freq_high = 320.0f;
        v.amp_high = 0.0f;
        return v;
    }

    void trigger(int playerIdx, float durationSec, float freqL, float ampL, float freqH, float ampH) {
        if (!m_ready || m_scale <= 0.001f) return;
        int p = std::clamp(playerIdx, 0, 1);

        HidVibrationValue v{};
        v.freq_low  = freqL;
        v.amp_low   = std::clamp(ampL * m_scale, 0.0f, 1.0f);
        v.freq_high = freqH;
        v.amp_high  = std::clamp(ampH * m_scale, 0.0f, 1.0f);

        m_timerSec[p] = std::max(m_timerSec[p], durationSec);
        m_active[p] = true;
        sendToPlayer(p, v);
    }

    void sendToPlayer(int p, const HidVibrationValue& val) {
        if (!m_ready) return;
        HidVibrationValue pair[2] = {val, val};
        if (p == 0) {
            if (m_hasHandheld) hidSendVibrationValues(m_handheld, pair, 2);
            if (m_hasP1Dual)   hidSendVibrationValues(m_p1Dual,   pair, 2);
            if (m_hasP1Full)   hidSendVibrationValues(m_p1Full,   &val, 1);
            if (m_hasP1Left)   hidSendVibrationValues(m_p1Left,   &val, 1);
            if (m_hasP1Right)  hidSendVibrationValues(m_p1Right,  &val, 1);
        } else {
            if (m_hasP2Dual)   hidSendVibrationValues(m_p2Dual,   pair, 2);
            if (m_hasP2Full)   hidSendVibrationValues(m_p2Full,   &val, 1);
            if (m_hasP2Left)   hidSendVibrationValues(m_p2Left,   &val, 1);
            if (m_hasP2Right)  hidSendVibrationValues(m_p2Right,  &val, 1);
        }
    }

    bool m_ready = false;
    float m_scale = 0.75f;
    float m_timerSec[2] = {0.0f, 0.0f};
    bool m_active[2] = {false, false};

    bool m_hasHandheld = false;
    bool m_hasP1Dual = false, m_hasP1Full = false, m_hasP1Left = false, m_hasP1Right = false;
    bool m_hasP2Dual = false, m_hasP2Full = false, m_hasP2Left = false, m_hasP2Right = false;

    HidVibrationDeviceHandle m_handheld[2]{};
    HidVibrationDeviceHandle m_p1Dual[2]{};
    HidVibrationDeviceHandle m_p1Full[1]{};
    HidVibrationDeviceHandle m_p1Left[1]{};
    HidVibrationDeviceHandle m_p1Right[1]{};
    HidVibrationDeviceHandle m_p2Dual[2]{};
    HidVibrationDeviceHandle m_p2Full[1]{};
    HidVibrationDeviceHandle m_p2Left[1]{};
    HidVibrationDeviceHandle m_p2Right[1]{};
};

} // namespace tetrio
