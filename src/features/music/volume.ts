import { MUSIC_TRACKS } from '../../config/assets'

// Match the quietest master by attenuation only, preserving dynamics and headroom.
export const TARGET_LUFS = Math.min(
  ...MUSIC_TRACKS.map((track) => track.integratedLufs),
)
const trackGains = new Map<string, number>(
  MUSIC_TRACKS.map(({ file, integratedLufs }) => [
    file,
    10 ** ((TARGET_LUFS - integratedLufs) / 20),
  ]),
)

export function storedVolume(value: string | null): number {
  if (!value?.trim()) return 1
  const volume = Number(value)
  return volume >= 0 && volume <= 1 ? volume : 1
}

export function playbackVolume(file: string, volume: number): number {
  return volume * (trackGains.get(file) ?? 1)
}
