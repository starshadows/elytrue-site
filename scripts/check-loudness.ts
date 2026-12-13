import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { MUSIC_ROOT, MUSIC_TRACKS } from '../src/config/assets'
import { playbackVolume, TARGET_LUFS } from '../src/features/music/volume'

// Decode the whole track using the same linear gain as the player at 100%.
for (const { file, title } of MUSIC_TRACKS) {
  const gain = playbackVolume(file, 1)
  const result = spawnSync(
    'ffmpeg',
    [
      '-nostdin',
      '-hide_banner',
      '-nostats',
      '-i',
      resolve('public', MUSIC_ROOT.slice(1), file),
      '-map',
      '0:a:0',
      '-af',
      `volume=${gain},ebur128=peak=true:framelog=verbose`,
      '-f',
      'null',
      '-',
    ],
    { encoding: 'utf8' },
  )
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(result.stderr)
  const summary = result.stderr.split('Summary:').at(-1) ?? ''
  const loudness = Number(summary.match(/I:\s+(-?[\d.]+) LUFS/u)?.[1])
  const peak = Number(summary.match(/Peak:\s+(-?[\d.]+) dBFS/u)?.[1])
  console.log(`${title}  ${loudness} LUFS  ${peak} dBTP`)
  if (!(Math.abs(loudness - TARGET_LUFS) <= 0.3 && peak <= -1)) {
    console.error(
      `Check integratedLufs for ${file} (target ${TARGET_LUFS} LUFS)`,
    )
    process.exitCode = 1
  }
}
