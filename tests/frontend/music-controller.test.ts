import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { MUSIC_TRACKS } from '../../src/config/assets'
import {
  playbackVolume,
  storedVolume,
  TARGET_LUFS,
} from '../../src/features/music/volume'
import {
  buildMusicPlaylist,
  createMusicController,
  createPlayOrder,
  getAdjacentSongIndex,
  normalizeSeekProgress,
  parsePlaybackState,
} from '../../src/features/music/music-controller'

test('construction and disposal do not require a DOM', () => {
  createMusicController().dispose()
})

test('all tracks use equal integrated loudness before applying the user volume', () => {
  for (const { file, integratedLufs } of MUSIC_TRACKS) {
    const gain = playbackVolume(file, 1)
    assert.ok(gain > 0 && gain <= 1, file)
    const normalized = integratedLufs + 20 * Math.log10(gain)
    assert.ok(Math.abs(normalized - TARGET_LUFS) < 0.001, file)
    assert.equal(playbackVolume(file, 0.37), gain * 0.37)
    assert.equal(playbackVolume(file, 0), 0)
  }
  assert.equal(playbackVolume('unknown.mp3', 0.37), 0.37)
})

test('stored volume keeps silence and rejects missing or invalid settings', () => {
  assert.equal(storedVolume('0'), 0)
  assert.equal(storedVolume('0.37'), 0.37)
  for (const value of [null, '', ' ', 'invalid', '-1', '1.1', 'Infinity']) {
    assert.equal(storedVolume(value), 1)
  }
})

describe('music playback order', () => {
  test('keeps the default song first and shuffles the remaining playlist', () => {
    const playlist = buildMusicPlaylist(
      '/music/',
      ['first song.mp3', 'default.mp3', 'last song.mp3'],
      'default.mp3',
      () => 0,
    )

    assert.deepEqual(playlist, [
      '/music/default.mp3',
      '/music/last%20song.mp3',
      '/music/first%20song.mp3',
    ])
  })

  test('keeps route-safe song files separate from their display titles', () => {
    const controller = createMusicController({
      officialMusic: ['default.mp3', 'miss-elf-magical-invitation.mp3'],
      defaultMusic: 'default.mp3',
      displayTitles: {
        'miss-elf-magical-invitation.mp3':
          "妖精小姐的魔法邀约 Miss Elf's Magical Invitation",
      },
    })
    assert.deepEqual(
      buildMusicPlaylist(
        '/music/',
        ['default.mp3', 'miss-elf-magical-invitation.mp3'],
        'default.mp3',
      ),
      ['/music/default.mp3', '/music/miss-elf-magical-invitation.mp3'],
    )
    controller.dispose()
  })

  test('creates sequential or deterministic Fisher-Yates orders', () => {
    assert.deepEqual(createPlayOrder(4, false), [0, 1, 2, 3])
    assert.deepEqual(
      createPlayOrder(4, true, () => 0),
      [1, 2, 3, 0],
    )
  })

  test('wraps next and previous navigation in playback order', () => {
    const order = [2, 0, 1]
    assert.equal(getAdjacentSongIndex(order, 1, 'next'), 2)
    assert.equal(getAdjacentSongIndex(order, 2, 'previous'), 1)
    assert.equal(getAdjacentSongIndex(order, 0, 'next'), 1)
    assert.equal(getAdjacentSongIndex([], 0, 'next'), undefined)
  })
})

describe('music playback persistence', () => {
  test('parses a resumable state and defaults missing paused state to true', () => {
    assert.deepEqual(
      parsePlaybackState(
        JSON.stringify({
          song: 'HOYO-MiX - Elysia.mp3',
          currentTime: 42.5,
          paused: false,
        }),
      ),
      {
        song: 'HOYO-MiX - Elysia.mp3',
        currentTime: 42.5,
        paused: false,
      },
    )
    assert.deepEqual(
      parsePlaybackState('{"song":"track.mp3","currentTime":0}'),
      { song: 'track.mp3', currentTime: 0, paused: true },
    )
  })

  test('rejects malformed or incomplete persisted values', () => {
    assert.equal(parsePlaybackState(null), null)
    assert.equal(parsePlaybackState('{broken'), null)
    assert.equal(parsePlaybackState('{"song":"track.mp3"}'), null)
    assert.equal(
      parsePlaybackState(
        '{"song":"track.mp3","currentTime":"12","paused":false}',
      ),
      null,
    )
    assert.equal(
      parsePlaybackState(
        '{"song":"track.mp3","currentTime":1e999,"paused":false}',
      ),
      null,
    )
  })
})

test('seek progress rejects non-finite input and clamps finite ratios', () => {
  assert.equal(normalizeSeekProgress(Number.NaN), undefined)
  assert.equal(normalizeSeekProgress(Number.POSITIVE_INFINITY), undefined)
  assert.equal(normalizeSeekProgress(Number.NEGATIVE_INFINITY), undefined)
  assert.equal(normalizeSeekProgress(-0.5), 0)
  assert.equal(normalizeSeekProgress(0.25), 0.25)
  assert.equal(normalizeSeekProgress(1.5), 1)
})
