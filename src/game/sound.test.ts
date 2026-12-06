import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ALL_USED_SFX_KEYS, getSfxUrl } from './sound.ts';

const ROOT = process.cwd();
const SFX_DIR = path.join(ROOT, 'public', 'sfx');

test('every SFX key in sound.ts corresponds to a real .ogg file in public/sfx/', () => {
  assert.ok(ALL_USED_SFX_KEYS.length >= 90, 'Expected rich mapping of real .ogg SFX keys');
  const missing: string[] = [];
  for (const key of ALL_USED_SFX_KEYS) {
    const filePath = path.join(SFX_DIR, `${key}.ogg`);
    if (!fs.existsSync(filePath)) {
      missing.push(key);
    }
    assert.equal(getSfxUrl(key), `/sfx/${key}.ogg`);
  }
  assert.deepEqual(missing, [], `Missing .ogg SFX files: ${missing.join(', ')}`);

  const requiredKeys = [
    'boardappear', 'countdown3', 'countdown2', 'countdown1', 'go',
    'irs', 'ihs', 'sidehit', 'floor', 'hit', 'harddrop',
    'warning', 'hyperalert', 'clutch', 'topout', 'gameover',
    'levelup', 'timer1', 'timer2',
    'clearbtb', 'btb_1', 'btb_2', 'btb_3', 'btb_break',
    'combo_1', 'combo_16', 'combo_1_power', 'combo_16_power', 'combobreak',
    'scoreslide_in', 'showscore', 'finish', 'personalbest', 'applause',
    'finessefault', 'menuhover', 'menuconfirm', 'menuback',
    'pause_start', 'pause_continue', 'pause_retry', 'pause_exit', 'se_vol_blip',
  ];
  for (const req of requiredKeys) {
    assert.ok(
      (ALL_USED_SFX_KEYS as readonly string[]).includes(req),
      `Expected required SFX key "${req}" in ALL_USED_SFX_KEYS`
    );
  }
});

test('public/sfx/ contains exclusively the 184 user .ogg files and zero legacy .mp3 files', () => {
  const entries = fs.readdirSync(SFX_DIR);
  const mp3s = entries.filter((f) => f.toLowerCase().endsWith('.mp3'));
  const oggs = entries.filter((f) => f.toLowerCase().endsWith('.ogg'));
  assert.equal(mp3s.length, 0, `Expected 0 .mp3 files in public/sfx/, found: ${mp3s.join(', ')}`);
  assert.equal(oggs.length, 184, `Expected 184 .ogg files in public/sfx/, found ${oggs.length}`);
});

test('sound.ts uses zero synthesized Web Audio oscillators or legacy .mp3 paths', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'game', 'sound.ts'), 'utf8');
  assert.equal(src.includes('createOscillator'), false, 'sound.ts must not synthesize oscillators');
  assert.equal(src.includes('playTone'), false, 'sound.ts must not contain playTone');
  assert.equal(src.includes('playFilteredNoise'), false, 'sound.ts must not synthesize noise');
  assert.equal(src.includes('.mp3'), false, 'sound.ts must not reference legacy .mp3 files');
});

test('MusicPlayerBar.tsx contains zero YouTube links or iframe API integration', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'components', 'MusicPlayerBar.tsx'), 'utf8');
  assert.equal(/youtube/i.test(src), false, 'MusicPlayerBar.tsx must not reference YouTube');
  assert.equal(src.includes('iframe_api'), false, 'MusicPlayerBar.tsx must not load YouTube IFrame API');
});
