import { shuffle } from '../../lib/shuffle'
import { reactive, readonly, type InjectionKey } from 'vue'
import { markPerformanceEvent } from '../../lib/performance'
import {
  IMAGE_THEMES,
  DESKTOP_THEME_SELECTIONS,
  imageThemeForSelection,
  videoThemeForSelection,
  type ImageTheme,
  type ImageThemeId,
  type MediaTheme,
  type ThemeAudience,
  type ThemeSelectionId,
  type VideoTheme,
  type VideoThemeId,
} from '../../config/assets'

const THEME_SELECTION_STORAGE_KEY = 'elytrue.theme-selection:v1'

const PREVIOUS_IMAGE_KEY = 'elytrue.previous-image-theme:v1'

function readPersistedThemeSelection(
  key = THEME_SELECTION_STORAGE_KEY,
): ThemeSelectionId | undefined {
  try {
    const selection = window.localStorage.getItem(key)
    return DESKTOP_THEME_SELECTIONS.includes(selection as ThemeSelectionId)
      ? (selection as ThemeSelectionId)
      : undefined
  } catch {
    return undefined
  }
}

function persistThemeSelection(
  selection: ThemeSelectionId,
  key = THEME_SELECTION_STORAGE_KEY,
): void {
  try {
    window.localStorage.setItem(key, selection)
  } catch {
    // Theme selection persistence must never block rendering.
  }
}

interface ThemeControllerDependencies {
  logError(error: unknown, message: string): void
  onVideoThemeChanged(video: VideoTheme | undefined): void
  now?: () => Date
  loadImage?: (source: string) => Promise<void>
}

const mutableThemeState = reactive({
  backgroundId: '',
  theme: 'auto-landscape' as ImageThemeId | VideoThemeId,
  selection: 'auto' as ThemeSelectionId,
  activeVideo: '' as '' | VideoThemeId,
})

export const themeState = readonly(mutableThemeState)

const shanghaiDate = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Shanghai',
  month: 'numeric',
  day: 'numeric',
})

function shanghaiMonthAndDay(date: Date): { month: number; day: number } {
  const parts = shanghaiDate.formatToParts(date)
  return {
    month: Number(parts.find((part) => part.type === 'month')?.value),
    day: Number(parts.find((part) => part.type === 'day')?.value),
  }
}

export function isShanghaiBirthday(date: Date): boolean {
  const { month, day } = shanghaiMonthAndDay(date)
  return month === 11 && day === 11
}

export function resolveThemeSelection(
  selection: ThemeSelectionId | undefined,
  audience: ThemeAudience,
  date: Date,
): MediaTheme {
  const requested = selection ?? 'auto'
  const video = videoThemeForSelection(requested)
  if (video) return video

  if (requested === 'auto' && isShanghaiBirthday(date)) {
    if (audience === 'mobile') {
      const birthdayVideo = videoThemeForSelection('birthday-video')
      if (birthdayVideo) return birthdayVideo
    }
    const compatible = imageThemeForSelection('birthday', audience)
    return (
      compatible ?? imageThemeForSelection('auto', audience) ?? IMAGE_THEMES[0]
    )
  }

  const compatible = imageThemeForSelection(requested, audience)
  return (
    compatible ?? imageThemeForSelection('auto', audience) ?? IMAGE_THEMES[0]
  )
}

class TimerCollection {
  private readonly pending = new Set<number>()

  setTimeout(callback: () => void, timeout: number): void {
    const id = window.setTimeout(() => {
      this.pending.delete(id)
      callback()
    }, timeout)
    this.pending.add(id)
  }

  clear(): void {
    this.pending.forEach((id) => window.clearTimeout(id))
    this.pending.clear()
  }
}

export interface ThemeController {
  dispose(): void
  init(): void
  returnFromVideo(): void
  set(theme: ThemeSelectionId): void
}

class ThemeControllerImpl implements ThemeController {
  private readonly dependencies: ThemeControllerDependencies
  private backgrounds: HTMLElement[] = []
  private currentBackground = -1
  private orderedBackgrounds: HTMLElement[] = []
  private readonly timers = new TimerCollection()
  private readonly hashThemes: Record<string, ThemeSelectionId> = {
    '#default-theme': 'auto',
    '#birthday': 'birthday',
    '#mainline': 'mainline',
    '#summer': 'summer',
    '#youth': 'youth',
    '#for-elysia': 'for-elysia',
  }
  private lastAutoTheme: ImageThemeId | VideoThemeId | undefined
  private layoutQuery?: MediaQueryList
  private relayout?: () => void
  private autoThemeInterval?: number
  private firstBackgroundTracked = false
  private themeVersion = 0
  private backgroundAdvance: Promise<void> | undefined
  private readonly backgroundLoads = new Map<string, Promise<boolean>>()
  private previousImageSelection: Exclude<ThemeSelectionId, VideoThemeId> =
    'auto'
  private randomizeRestoredImageOrder = false

  constructor(dependencies: ThemeControllerDependencies) {
    this.dependencies = dependencies
  }

  private audience(): ThemeAudience {
    return window.matchMedia('(max-width: 720px)').matches
      ? 'mobile'
      : 'desktop'
  }

  private now(): Date {
    return this.dependencies.now?.() ?? new Date()
  }

  init(): void {
    this.backgrounds = Array.from(
      document.querySelectorAll<HTMLElement>('.mainbg'),
    )
    const hashSelection = this.hashThemes[location.hash]
    const persistedSelection = readPersistedThemeSelection()
    const initialSelection = hashSelection ?? persistedSelection ?? 'auto'
    const initialTheme = resolveThemeSelection(
      initialSelection,
      this.audience(),
      this.now(),
    )
    if (
      initialTheme.kind === 'video' &&
      videoThemeForSelection(initialSelection)
    ) {
      const previous = readPersistedThemeSelection(PREVIOUS_IMAGE_KEY)
      if (previous && !videoThemeForSelection(previous)) {
        this.previousImageSelection = previous as ImageTheme['selection']
      }
    }
    this.randomizeRestoredImageOrder =
      !hashSelection &&
      Boolean(persistedSelection) &&
      initialTheme.kind === 'image'
    this.setTheme(initialSelection, 'initial')
    this.layoutQuery = window.matchMedia('(max-width: 720px)')
    this.relayout = () => this.setTheme(mutableThemeState.selection, 'layout')
    if (this.layoutQuery.addEventListener) {
      this.layoutQuery.addEventListener('change', this.relayout)
    } else {
      this.layoutQuery.addListener(this.relayout)
    }
    this.lastAutoTheme = this.getAutoTheme()
    this.autoThemeInterval = window.setInterval(() => {
      const newAutoTheme = this.getAutoTheme()
      if (
        mutableThemeState.selection === 'auto' &&
        this.lastAutoTheme &&
        this.lastAutoTheme !== newAutoTheme
      ) {
        this.setTheme('auto', 'auto')
      }
      this.lastAutoTheme = newAutoTheme
    }, 1_000)
  }

  dispose(): void {
    this.timers.clear()
    if (this.autoThemeInterval !== undefined) {
      window.clearInterval(this.autoThemeInterval)
      this.autoThemeInterval = undefined
    }
    this.themeVersion += 1
    this.backgroundAdvance = undefined
    this.backgroundLoads.clear()
    if (this.layoutQuery && this.relayout) {
      if (this.layoutQuery.removeEventListener) {
        this.layoutQuery.removeEventListener('change', this.relayout)
      } else {
        this.layoutQuery.removeListener(this.relayout)
      }
    }
    this.layoutQuery = undefined
    this.relayout = undefined
    this.lastAutoTheme = undefined
    this.dependencies.onVideoThemeChanged(undefined)
  }

  private prepareBackgroundOrder(
    theme: ImageTheme,
    randomizeFirst: boolean,
  ): void {
    const backgrounds = this.backgrounds.filter(
      (bg) => bg.dataset.themeId === theme.id,
    )
    let visitOrder: HTMLElement[]
    if (theme.automatic) {
      const layout = theme.backgrounds[0]?.layout
      const firstBackgroundId = layout
        ? window.__ELY_VISIT_ASSETS__?.backgroundByLayout[layout]?.id
        : undefined
      const first = backgrounds.find(
        (background) => background.dataset.backgroundId === firstBackgroundId,
      )
      const remaining = backgrounds.filter((background) => background !== first)
      shuffle(remaining)
      visitOrder = first ? [first, ...remaining] : remaining
    } else if (!randomizeFirst) {
      const [cover, ...remaining] = backgrounds
      shuffle(remaining)
      visitOrder = cover ? [cover, ...remaining] : remaining
    } else {
      shuffle(backgrounds)
      visitOrder = backgrounds
    }
    // Keep stacking order consistent with the crossfade order.
    visitOrder.forEach((background) =>
      background.parentElement?.appendChild(background),
    )
    this.orderedBackgrounds = visitOrder
  }

  private isCurrentBackground(
    background: HTMLElement,
    version: number,
    themeId: ImageThemeId,
  ): boolean {
    return (
      version === this.themeVersion &&
      mutableThemeState.theme === themeId &&
      background.dataset.themeId === themeId
    )
  }

  private clearInactiveBackgroundState(themeId: ImageThemeId): void {
    this.backgrounds.forEach((element) => {
      if (element.dataset.themeId !== themeId) {
        element.classList.remove(
          'ready',
          'animating',
          'visible',
          'bgzoom',
          'theme-switching-in',
          'theme-switching-out',
        )
      }
    })
  }

  private getAutoTheme(): ImageThemeId | VideoThemeId {
    const resolved = resolveThemeSelection('auto', this.audience(), this.now())
    return resolved.id
  }

  set(theme: ThemeSelectionId): void {
    this.setTheme(theme, 'user')
  }

  returnFromVideo(): void {
    if (!mutableThemeState.activeVideo) return
    const returnSelection =
      this.previousImageSelection === 'auto' &&
      isShanghaiBirthday(this.now()) &&
      this.audience() === 'mobile'
        ? 'birthday'
        : this.previousImageSelection
    this.setTheme(returnSelection, 'user')
  }

  private setTheme(
    selection: ThemeSelectionId,
    reason: 'initial' | 'user' | 'layout' | 'auto',
  ): void {
    const resolved = resolveThemeSelection(
      selection,
      this.audience(),
      this.now(),
    )
    if (reason === 'user') persistThemeSelection(selection)
    const version = ++this.themeVersion
    const wasShowingVideo = mutableThemeState.activeVideo !== ''
    const outgoingBackgrounds = this.backgrounds.filter((element) =>
      element.classList.contains('visible'),
    )
    this.backgrounds.forEach((element) => {
      element.classList.remove('theme-switching-in', 'theme-switching-out')
      if (!outgoingBackgrounds.includes(element)) {
        element.classList.remove('ready', 'animating', 'visible', 'bgzoom')
      }
    })
    this.timers.clear()
    this.backgroundAdvance = undefined
    mutableThemeState.selection = selection
    mutableThemeState.theme = resolved.id
    this.currentBackground = -1

    if (resolved.kind === 'video') {
      if (reason === 'user' && !wasShowingVideo) {
        persistThemeSelection(this.previousImageSelection, PREVIOUS_IMAGE_KEY)
      }
      mutableThemeState.activeVideo = resolved.id
      this.dependencies.onVideoThemeChanged(resolved)
      return
    }

    this.previousImageSelection = selection as Exclude<
      ThemeSelectionId,
      VideoThemeId
    >
    mutableThemeState.activeVideo = ''
    if (wasShowingVideo) {
      this.dependencies.onVideoThemeChanged(undefined)
      // Resume the same slide and order if the layout still matches.
      const index = this.orderedBackgrounds.findIndex(
        (background) =>
          background.dataset.themeId === resolved.id &&
          background.classList.contains('visible'),
      )
      if (index >= 0) {
        const current = this.orderedBackgrounds[index]
        this.currentBackground = index
        if (current) {
          current.classList.remove('animating', 'bgzoom')
          const layer = current.firstElementChild
          if (layer instanceof HTMLElement) void layer.offsetWidth
          else void current.offsetWidth
          current.classList.add('ready', 'bgzoom', 'animating', 'visible')
          mutableThemeState.backgroundId = current.dataset.backgroundId ?? ''
        }
        if (this.orderedBackgrounds.length > 1) {
          void this.preloadNextBackground(version, resolved.id)
          this.scheduleBackgroundAdvance(version, resolved.id)
        }
        return
      }
    }
    this.prepareBackgroundOrder(resolved, this.randomizeRestoredImageOrder)
    this.randomizeRestoredImageOrder = false
    void this.showFirstBackground(resolved, version, outgoingBackgrounds)
  }

  private nextImg(): void {
    if (this.backgroundAdvance) return
    const version = this.themeVersion
    const advance = this.advanceBackground(version).finally(() => {
      if (this.backgroundAdvance === advance) this.backgroundAdvance = undefined
    })
    this.backgroundAdvance = advance
  }

  private async showFirstBackground(
    theme: ImageTheme,
    version: number,
    outgoingBackgrounds: HTMLElement[],
  ): Promise<void> {
    const backgrounds = this.orderedBackgrounds
    for (let index = 0; index < backgrounds.length; index += 1) {
      const current = backgrounds[index]
      if (!current || !(await this.prepareBackground(current, version)))
        continue
      if (!this.isCurrentBackground(current, version, theme.id)) return
      this.currentBackground = index
      current.classList.add(
        'bgzoom',
        'theme-switching-in',
        'animating',
        'visible',
      )
      mutableThemeState.backgroundId = current.dataset.backgroundId ?? ''
      const outgoing = outgoingBackgrounds.filter(
        (background) => background !== current,
      )
      outgoing.forEach((background) => {
        background.classList.add('theme-switching-out')
        background.classList.remove('ready', 'animating', 'visible', 'bgzoom')
      })
      this.clearInactiveBackgroundState(theme.id)
      requestAnimationFrame(() => {
        if (!this.isCurrentBackground(current, version, theme.id)) return
        current.classList.remove('theme-switching-in')
        outgoing.forEach((background) =>
          background.classList.remove('theme-switching-out'),
        )
        this.clearInactiveBackgroundState(theme.id)
      })
      this.trackFirstBackground(current, current.dataset.src || '')
      if (theme.backgrounds.length > 1) {
        this.scheduleBackgroundAdvance(version, theme.id)
      }
      return
    }
    this.dependencies.logError(
      new Error(`No background could be decoded for ${theme.id}`),
      'failed to show first image',
    )
  }

  private async advanceBackground(version: number): Promise<void> {
    const themeId = mutableThemeState.theme
    const count = this.orderedBackgrounds.length
    if (
      count <= 1 ||
      version !== this.themeVersion ||
      !IMAGE_THEMES.some((theme) => theme.id === themeId)
    )
      return
    const imageThemeId = themeId as ImageThemeId
    const previous = this.currentBackground
    const backgrounds = this.orderedBackgrounds
    try {
      for (let offset = 1; offset < count; offset += 1) {
        const currentIndex = (previous + offset) % count
        const current = backgrounds[currentIndex]
        if (
          !current ||
          !(await this.prepareBackground(current, version, imageThemeId))
        ) {
          continue
        }
        if (!this.isCurrentBackground(current, version, imageThemeId)) return
        const outgoing = backgrounds[previous]
        current.classList.add('animating')
        current.classList.remove('bgzoom')
        void current.offsetWidth
        outgoing?.classList.remove('visible')
        current.classList.add('visible')
        mutableThemeState.backgroundId = current.dataset.backgroundId ?? ''
        this.currentBackground = currentIndex
        this.timers.setTimeout(() => {
          if (!this.isCurrentBackground(current, version, imageThemeId)) return
          outgoing?.classList.remove('ready', 'animating', 'bgzoom')
          this.clearInactiveBackgroundState(imageThemeId)
        }, 2_500)
        void this.preloadNextBackground(version, imageThemeId)
        this.scheduleBackgroundAdvance(version, imageThemeId)
        return
      }
      this.scheduleBackgroundAdvance(version, imageThemeId)
    } catch (error) {
      this.dependencies.logError(error, 'failed to show next image')
      if (
        version === this.themeVersion &&
        mutableThemeState.theme === themeId
      ) {
        this.scheduleBackgroundAdvance(version, imageThemeId)
      }
    }
  }

  private scheduleBackgroundAdvance(
    version: number,
    themeId: ImageThemeId,
  ): void {
    this.timers.setTimeout(() => {
      if (
        version === this.themeVersion &&
        mutableThemeState.theme === themeId
      ) {
        this.nextImg()
      }
    }, 8_000)
  }

  private async preloadNextBackground(
    version: number,
    themeId: ImageThemeId,
  ): Promise<void> {
    const count = this.orderedBackgrounds.length
    if (
      count <= 1 ||
      version !== this.themeVersion ||
      mutableThemeState.theme !== themeId
    )
      return
    const next = (this.currentBackground + 1) % count
    const background = this.orderedBackgrounds[next]
    if (background) await this.prepareBackground(background, version, themeId)
  }

  private prepareBackground(
    background: HTMLElement,
    version: number,
    themeId: ImageThemeId = mutableThemeState.theme as ImageThemeId,
  ): Promise<boolean> {
    const source = background.dataset.src || ''
    if (!source || !this.isCurrentBackground(background, version, themeId)) {
      return Promise.resolve(false)
    }
    let load = this.backgroundLoads.get(source)
    if (!load) {
      load = this.loadBackgroundSource(source)
      this.backgroundLoads.set(source, load)
    }
    return load.then((loaded) => {
      if (!loaded || !this.isCurrentBackground(background, version, themeId))
        return false
      const layer = background.firstElementChild
      if (!(layer instanceof HTMLElement)) return false
      layer.style.backgroundImage = `url("${source}")`
      background.classList.add('ready')
      return true
    })
  }

  private async loadBackgroundSource(source: string): Promise<boolean> {
    try {
      if (this.dependencies.loadImage) {
        await this.dependencies.loadImage(source)
        return true
      }
      const image = new Image()
      image.decoding = 'async'
      image.src = source
      await image.decode()
      return true
    } catch (error) {
      this.dependencies.logError(error, `failed to decode background ${source}`)
      return false
    }
  }

  private trackFirstBackground(background: HTMLElement, source: string): void {
    if (this.firstBackgroundTracked || !source) return
    this.firstBackgroundTracked = true
    markPerformanceEvent('first-background-requested', {
      id: background.dataset.backgroundId,
      source,
    })
    markPerformanceEvent('first-background-ready', {
      id: background.dataset.backgroundId,
      source,
    })
    document.getElementById('initialBackground')?.remove()
    document.documentElement.style.removeProperty('--ely-initial-background')
    document.documentElement.style.removeProperty('--ely-initial-position')
  }
}

export function createThemeController(
  dependencies: ThemeControllerDependencies,
): ThemeController {
  return new ThemeControllerImpl(dependencies)
}

export const themeControllerKey: InjectionKey<ThemeController> =
  Symbol('theme-controller')
