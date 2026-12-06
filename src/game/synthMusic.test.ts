import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BUNDLED_AUDIO_TRACKS,
  SYNTH_TRACKS,
  pickNextFromShuffleBag,
  synthMusic,
} from './synthMusic';

test('all synthetic AI-created music tracks are completely removed', () => {
  assert.equal(SYNTH_TRACKS.length, 0);
  for (const ctx of ['menu', 'calm', 'battle', 'gameover'] as const) {
    assert.equal(synthMusic.getTracksForContext(ctx).synth.length, 0);
  }
});

test('all 30 user-uploaded offline MP3 tracks exist on disk under public/assets/aistudio/', () => {
  assert.equal(BUNDLED_AUDIO_TRACKS.length, 30);

  const uniqueUrls = new Set(BUNDLED_AUDIO_TRACKS.map((t) => t.url));
  assert.equal(uniqueUrls.size, 30);

  assert.equal(BUNDLED_AUDIO_TRACKS.filter((t) => t.context === 'menu').length, 1);
  assert.equal(BUNDLED_AUDIO_TRACKS.filter((t) => t.context === 'calm').length, 11);
  assert.equal(BUNDLED_AUDIO_TRACKS.filter((t) => t.context === 'battle').length, 17);
  assert.equal(BUNDLED_AUDIO_TRACKS.filter((t) => t.context === 'gameover').length, 1);

  for (const track of BUNDLED_AUDIO_TRACKS) {
    assert.equal(track.bundled, true);
    assert.ok(track.url.startsWith('/assets/aistudio/'), `Expected local path, got ${track.url}`);
    const diskPath = path.resolve(process.cwd(), 'public', track.url.replace(/^\//, ''));
    assert.ok(fs.existsSync(diskPath), `Missing offline MP3 file on disk: ${diskPath}`);
    const stat = fs.statSync(diskPath);
    assert.ok(stat.size > 100_000, `MP3 file unexpectedly small: ${diskPath}`);
  }
});

test('menu, calm, and gameover play the exact user Tetra League / Calm MP3 tracks', () => {
  synthMusic.playRandomForContext('menu');
  assert.equal(synthMusic.getActiveTrackInfo().title, 'The Great Eastern Expedition');
  assert.equal(synthMusic.getActiveTrackInfo().isBundled, true);

  const calmTitles = new Set(
    BUNDLED_AUDIO_TRACKS.filter((t) => t.context === 'calm').map((t) => t.title)
  );
  synthMusic.playRandomForContext('calm');
  assert.ok(calmTitles.has(synthMusic.getActiveTrackInfo().title));
  assert.equal(synthMusic.getActiveTrackInfo().isBundled, true);

  synthMusic.playRandomForContext('gameover');
  assert.equal(synthMusic.getActiveTrackInfo().title, 'In Sorrow And Pains');
  assert.equal(synthMusic.getActiveTrackInfo().isBundled, true);

  synthMusic.stop();
});

test('shuffle-bag visits all 11 calm tracks and all 17 battle tracks before repeating', () => {
  for (const [context, expectedCount] of [
    ['calm', 11],
    ['battle', 17],
  ] as const) {
    const pool = BUNDLED_AUDIO_TRACKS.filter((t) => t.context === context);
    assert.equal(pool.length, expectedCount);

    let bag: string[] = [];
    let lastId: string | undefined;

    let seed = context === 'calm' ? 4242 : 1337;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const firstPass = new Set<string>();
    for (let i = 0; i < pool.length; i++) {
      const res = pickNextFromShuffleBag(pool, bag, lastId, rng);
      firstPass.add(res.chosen.id);
      if (lastId) {
        assert.notEqual(res.chosen.id, lastId);
      }
      lastId = res.chosen.id;
      bag = res.nextBag;
    }
    assert.equal(firstPass.size, expectedCount);
    assert.equal(bag.length, 0);

    const boundaryDraw = pickNextFromShuffleBag(pool, bag, lastId, rng);
    assert.notEqual(boundaryDraw.chosen.id, lastId);
  }
});
