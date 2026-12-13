import {
  ASSET_ROOT,
  IMAGE_THEMES,
  VIDEO_THEMES,
  type BackgroundAsset,
  type VideoTheme,
} from './background-manifest'

export * from './background-manifest'

export interface DownloadableImage {
  readonly id: string
  readonly layout: 'landscape' | 'portrait'
  readonly preview: `/assets/${string}.webp`
  readonly original: `/assets/${string}.${'jpg' | 'png'}`
  readonly credit: BackgroundAsset['credit']
  readonly creditUrl?: BackgroundAsset['creditUrl']
}

export interface DownloadImageGroup {
  readonly id: string
  readonly title: { readonly zh: string; readonly en: string }
  readonly images: readonly DownloadableImage[]
}

function collectDownloadImages(): DownloadableImage[] {
  const images = new Map<string, DownloadableImage>()
  for (const theme of IMAGE_THEMES) {
    for (const image of theme.backgrounds) {
      if (!images.has(image.original)) images.set(image.original, image)
    }
  }
  // Posters may also be backgrounds. Preserve the original image and its credit.
  for (const theme of VIDEO_THEMES as readonly VideoTheme[]) {
    if (images.has(theme.posterOriginal)) continue
    images.set(theme.posterOriginal, {
      id: `${theme.id}-poster`,
      layout: theme.layout ?? 'landscape',
      preview: theme.cardPreview,
      original: theme.posterOriginal,
      credit: { zh: '官方美术', en: 'Official art' },
    })
  }
  return [...images.values()]
}

const downloadImages = collectDownloadImages()

export const DOWNLOAD_IMAGE_GROUPS: readonly DownloadImageGroup[] = [
  {
    id: 'landscape',
    title: { zh: '横屏背景', en: 'Landscape backgrounds' },
    images: downloadImages.filter((image) => image.layout === 'landscape'),
  },
  {
    id: 'portrait',
    title: { zh: '竖屏背景', en: 'Portrait backgrounds' },
    images: downloadImages.filter((image) => image.layout === 'portrait'),
  },
]

export interface MusicTrack {
  readonly file: `${string}.mp3`
  readonly title: string
  readonly integratedLufs: number
}

export const MUSIC_TRACKS = [
  { file: '黄龄 HOYO-MiX - TruE.mp3', integratedLufs: -9.3, title: 'TruE' },
  { file: 'HOYO-MiX - Conflict.mp3', integratedLufs: -12.3, title: 'Conflict' },
  { file: 'HOYO-MiX - Elysia.mp3', integratedLufs: -18.5, title: 'Elysia' },
  {
    file: 'HOYO-MiX - Elysian Realm.mp3',
    integratedLufs: -11.4,
    title: 'Elysian Realm',
  },
  { file: 'HOYO-MiX - Erupt.mp3', integratedLufs: -12.3, title: 'Erupt' },
  { file: 'HOYO-MiX - ForEly.mp3', integratedLufs: -16.9, title: 'ForEly' },
  {
    file: 'HOYO-MiX - Last Waltz.mp3',
    integratedLufs: -12.6,
    title: 'Last Waltz',
  },
  { file: 'HOYO-MiX - Subtle.mp3', integratedLufs: -16.8, title: 'Subtle' },
  {
    file: 'HOYO-MiX - Sweet Trap.mp3',
    integratedLufs: -11,
    title: 'Sweet Trap',
  },
  {
    file: 'HOYO-MiX - The Flawless Human.mp3',
    integratedLufs: -10.7,
    title: 'The Flawless Human',
  },
  {
    file: 'miss-elf-magical-invitation.mp3',
    integratedLufs: -8,
    title: "妖精小姐的魔法邀约 Miss Elf's Magical Invitation",
  },
] as const satisfies readonly MusicTrack[]

export const OFFICIAL_MUSIC = MUSIC_TRACKS.map((track) => track.file)
export const MUSIC_DISPLAY_TITLES: Readonly<Record<string, string>> =
  Object.fromEntries(MUSIC_TRACKS.map((track) => [track.file, track.title]))

export const DEFAULT_MUSIC = 'HOYO-MiX - Elysian Realm.mp3'
export const MUSIC_ROOT = `${ASSET_ROOT}/bgm/`
