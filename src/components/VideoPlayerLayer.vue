<script setup lang="ts">
import {
  computed,
  inject,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useTemplateRef,
  watch,
} from 'vue'
import type Hls from 'hls.js'
import type { ErrorData, Events } from 'hls.js'
import ImgViewer from './ImgViewer'
import Popups from './Popups'
import ProgressSlider from './controls/ProgressSlider.vue'
import {
  themeControllerKey,
  themeState,
} from '../features/theme/theme-controller'
import { VIDEO_THEMES, type VideoTheme } from '../config/assets'

const injectedTheme = inject(themeControllerKey)
if (!injectedTheme) throw new Error('Theme controller is not provided')
const themeController = injectedTheme

const stage = useTemplateRef<HTMLElement>('stage')
const video = useTemplateRef<HTMLVideoElement>('video')
const progress = ref(0)
const currentTime = ref(0)
const duration = ref(0)
const paused = ref(true)
const muted = ref(false)
const volume = ref(1)
const desktopFullscreenActive = ref(false)
const mobileNativeFullscreenActive = ref(false)
const fullscreenActive = computed(
  () =>
    desktopFullscreenActive.value ||
    mobileNativeFullscreenActive.value ||
    Boolean(getFullscreenElement()),
)
const controlsVisible = ref(true)
const autoplayMutedFallback = ref(false)
const buffering = ref(false)
const errorMessage = ref<{ zh: string; en: string } | null>(null)
let hls: Hls | undefined
let loadVersion = 0
let autoplayAttempted = false
let controlsTimer: number | undefined
let bufferingTimer: number | undefined
let clickToggleTimer: number | undefined
let suppressNextVideoClick = false
let lastProgressPersistAt = 0
let lastObservedPlaybackTime = -1
let keyboardFocusActive = false
let loadedThemeId = ''
let restoredProgressThemeId = ''
let mobileFullscreenKind: 'standard' | 'webkit' | undefined

const VIDEO_PROGRESS_STORAGE_KEY = 'elytrue.video-progress:v1'
const VIDEO_PROGRESS_PERSIST_INTERVAL_MS = 2_000
const VIDEO_BUFFERING_DELAY_MS = 250
const VIDEO_CLICK_TOGGLE_DELAY_MS = 220
const VIDEO_SEEK_STEP_SECONDS = 5
const VIDEO_HISTORY_STATE_KEY = 'elytrue-video-open'
let videoHistoryPushed = false

const HEVC_4K_CODEC_PROBES = [
  'video/mp4; codecs="hvc1.2.4.L153.B0"',
  'video/mp4; codecs="hvc1.2.4.L150.B0"',
  'video/mp4; codecs="hev1.2.4.L153.B0"',
] as const

const HEVC_8BIT_CODEC_PROBES = [
  'video/mp4; codecs="hvc1.1.6.L93.B0"',
  'video/mp4; codecs="hev1.1.6.L93.B0"',
] as const

const ERROR_MESSAGES = {
  hlsUnsupported: {
    zh: '当前浏览器不支持 HLS 视频播放',
    en: 'This browser does not support HLS video playback.',
  },
  hevc4kUnsupported: {
    zh: '当前浏览器不支持 4K HEVC 视频解码，建议使用 Chrome、Edge 或 Safari 观看',
    en: 'This browser does not support 4K HEVC playback. Try Chrome, Edge, or Safari.',
  },
  hevcUnsupported: {
    zh: '当前浏览器不支持 HEVC 视频解码，建议使用 Chrome、Edge 或 Safari 观看',
    en: 'This browser does not support HEVC playback. Try Chrome, Edge, or Safari.',
  },
  loadFailed: {
    zh: '视频加载失败，请稍后重试',
    en: 'Failed to load video. Please try again later.',
  },
  playerLoadFailed: {
    zh: '视频播放器加载失败',
    en: 'Failed to initialize the video player.',
  },
} as const

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element
  mozFullScreenElement?: Element
  msFullscreenElement?: Element
  webkitExitFullscreen?: () => Promise<void>
  mozCancelFullScreen?: () => Promise<void>
  msExitFullscreen?: () => Promise<void>
}

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: (options?: FullscreenOptions) => Promise<void>
  mozRequestFullScreen?: (options?: FullscreenOptions) => Promise<void>
  msRequestFullscreen?: (options?: FullscreenOptions) => Promise<void>
}

type WebkitFullscreenVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void
  webkitExitFullscreen?: () => void
  webkitDisplayingFullscreen?: boolean
}

function getFullscreenElement(): Element | null {
  if (typeof document === 'undefined') return null
  const doc = document as FullscreenDocument
  return (
    doc.fullscreenElement ??
    doc.webkitFullscreenElement ??
    doc.mozFullScreenElement ??
    doc.msFullscreenElement ??
    null
  )
}

function pushVideoHistoryState(): void {
  if (typeof window === 'undefined' || videoHistoryPushed) return
  try {
    const currentState = window.history.state || {}
    if (!currentState[VIDEO_HISTORY_STATE_KEY]) {
      window.history.pushState(
        { ...currentState, [VIDEO_HISTORY_STATE_KEY]: true },
        '',
        window.location.href,
      )
    }
    // Reloading the active video preserves history.state but resets module state.
    videoHistoryPushed = true
  } catch {
    // Ignore history restrictions
  }
}

function clearVideoHistoryState(): void {
  if (typeof window === 'undefined' || !videoHistoryPushed) return
  videoHistoryPushed = false
  try {
    if (window.history.state?.[VIDEO_HISTORY_STATE_KEY]) {
      window.history.back()
    }
  } catch {
    // Ignore
  }
}

function handlePopState(event: PopStateEvent): void {
  if (!activeTheme.value) return
  if (videoHistoryPushed && !event.state?.[VIDEO_HISTORY_STATE_KEY]) {
    videoHistoryPushed = false
    themeController.returnFromVideo()
  }
}

function readVideoProgress(themeId: string): number | undefined {
  try {
    const stored = JSON.parse(
      window.localStorage.getItem(VIDEO_PROGRESS_STORAGE_KEY) || '{}',
    ) as Record<string, unknown>
    const seconds = stored[themeId]
    return typeof seconds === 'number' &&
      Number.isFinite(seconds) &&
      seconds >= 0
      ? seconds
      : undefined
  } catch {
    return undefined
  }
}

function persistCurrentVideoProgress(force = false): void {
  const element = video.value
  if (!element || !loadedThemeId || !Number.isFinite(element.currentTime))
    return
  const now = performance.now()
  if (
    !force &&
    lastProgressPersistAt > 0 &&
    now - lastProgressPersistAt < VIDEO_PROGRESS_PERSIST_INTERVAL_MS
  ) {
    return
  }
  try {
    const stored = JSON.parse(
      window.localStorage.getItem(VIDEO_PROGRESS_STORAGE_KEY) || '{}',
    ) as Record<string, unknown>
    stored[loadedThemeId] = Math.max(0, element.currentTime)
    window.localStorage.setItem(
      VIDEO_PROGRESS_STORAGE_KEY,
      JSON.stringify(stored),
    )
    lastProgressPersistAt = now
  } catch {
    // Playback persistence must never interrupt video controls.
  }
}

function handlePageHide(): void {
  persistCurrentVideoProgress(true)
}

const activeTheme = computed<VideoTheme | undefined>(() =>
  VIDEO_THEMES.find((theme) => theme.id === themeState.activeVideo),
)

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const rounded = Math.floor(seconds)
  const minutes = Math.floor(rounded / 60)
  return `${minutes}:${String(rounded % 60).padStart(2, '0')}`
}

function syncBodyMode(): void {
  const active = Boolean(activeTheme.value)
  document.body.classList.toggle('video-theme-active', active)
  document.body.classList.toggle('video-focus', active)
  document.body.classList.toggle(
    'video-player-fullscreen',
    active && fullscreenActive.value,
  )
}

function clearBuffering(): void {
  if (bufferingTimer !== undefined) {
    window.clearTimeout(bufferingTimer)
    bufferingTimer = undefined
  }
  buffering.value = false
}

function isVideoActuallyBuffering(): boolean {
  const element = video.value
  if (!element || !activeTheme.value || errorMessage.value) return false
  if (element.ended) return false
  if (element.seeking) return element.readyState < 3
  if (element.paused) return !autoplayAttempted && element.readyState < 3
  return element.readyState < 3
}

function scheduleBufferingShow(): void {
  if (errorMessage.value || buffering.value || bufferingTimer !== undefined)
    return
  bufferingTimer = window.setTimeout(() => {
    bufferingTimer = undefined
    if (isVideoActuallyBuffering()) buffering.value = true
  }, VIDEO_BUFFERING_DELAY_MS)
}

function clearClickToggleTimer(): void {
  if (clickToggleTimer === undefined) return
  window.clearTimeout(clickToggleTimer)
  clickToggleTimer = undefined
}

function supportsThemeHevc(theme: VideoTheme | undefined): boolean | undefined {
  const probes =
    theme?.id === 'birthday-video'
      ? HEVC_8BIT_CODEC_PROBES
      : HEVC_4K_CODEC_PROBES
  if (
    typeof MediaSource !== 'undefined' &&
    typeof MediaSource.isTypeSupported === 'function'
  ) {
    return probes.some((mime) => MediaSource.isTypeSupported(mime))
  }
  const element = video.value
  if (element && typeof element.canPlayType === 'function') {
    return probes.some((mime) => element.canPlayType(mime) !== '')
  }
  return undefined
}

function hevcErrorMessage(theme: VideoTheme | undefined): {
  zh: string
  en: string
} {
  return theme?.id === 'birthday-video'
    ? ERROR_MESSAGES.hevcUnsupported
    : ERROR_MESSAGES.hevc4kUnsupported
}

function destroySource(): void {
  loadVersion += 1
  hls?.destroy()
  hls = undefined
  clearBuffering()
  clearClickToggleTimer()
  const element = video.value
  if (element) {
    element.pause()
    element.removeAttribute('src')
    element.load()
  }
  autoplayAttempted = false
  autoplayMutedFallback.value = false
  suppressNextVideoClick = false
  lastProgressPersistAt = 0
  lastObservedPlaybackTime = -1
  progress.value = 0
  currentTime.value = 0
  duration.value = 0
  paused.value = true
  errorMessage.value = null
}

function clearControlsTimer(): void {
  if (controlsTimer === undefined) return
  window.clearTimeout(controlsTimer)
  controlsTimer = undefined
}

function controlsHaveFocus(): boolean {
  const active = document.activeElement
  return Boolean(keyboardFocusActive && active && stage.value?.contains(active))
}

function scheduleControlsHide(): void {
  clearControlsTimer()
  controlsTimer = window.setTimeout(() => {
    controlsTimer = undefined
    if (!controlsHaveFocus()) controlsVisible.value = false
  }, 1_500)
}

function revealControls(): void {
  controlsVisible.value = true
  scheduleControlsHide()
}

function revealControlsFromPointer(): void {
  keyboardFocusActive = false
  revealControls()
}

function handleStageTouchStart(): void {
  if (!controlsVisible.value) suppressNextVideoClick = true
  revealControlsFromPointer()
}

function handleStagePointerDown(event: PointerEvent): void {
  if (event.pointerType === 'touch') {
    if (!controlsVisible.value) suppressNextVideoClick = true
  } else {
    suppressNextVideoClick = false
  }
  revealControlsFromPointer()
}

function revealControlsFromKeyboard(): void {
  keyboardFocusActive = true
  revealControls()
}

function handleFocusOut(): void {
  window.setTimeout(() => {
    if (!controlsHaveFocus()) {
      keyboardFocusActive = false
      scheduleControlsHide()
    }
  })
}

async function attemptAutoplay(): Promise<void> {
  const element = video.value
  if (!element || autoplayAttempted || !activeTheme.value) return
  autoplayAttempted = true
  autoplayMutedFallback.value = false
  element.muted = false
  muted.value = false
  try {
    await element.play()
  } catch {
    element.muted = true
    muted.value = true
    try {
      await element.play()
      autoplayMutedFallback.value = true
    } catch {
      paused.value = true
      autoplayMutedFallback.value = false
      clearBuffering()
    }
  }
}

async function loadTheme(theme: VideoTheme | undefined): Promise<void> {
  persistCurrentVideoProgress(true)
  if (loadedThemeId && theme?.id !== loadedThemeId) {
    void exitPlayerFullscreen()
  }
  loadedThemeId = theme?.id ?? ''
  restoredProgressThemeId = ''
  destroySource()
  controlsVisible.value = true
  syncBodyMode()
  if (!theme) {
    clearControlsTimer()
    clearVideoHistoryState()
    return
  }
  pushVideoHistoryState()
  scheduleControlsHide()
  scheduleBufferingShow()
  await nextTick()
  const element = video.value
  if (!element || activeTheme.value !== theme) return
  const version = ++loadVersion

  if (element.canPlayType('application/vnd.apple.mpegurl')) {
    element.src = theme.playlist
    element.load()
    return
  }

  try {
    const { default: HlsConstructor } = await import('hls.js/light')
    if (version !== loadVersion || !activeTheme.value) return
    if (!HlsConstructor.isSupported()) {
      clearBuffering()
      errorMessage.value = ERROR_MESSAGES.hlsUnsupported
      return
    }
    const instance = new HlsConstructor({
      enableWorker: true,
      startFragPrefetch: false,
    })
    hls = instance
    instance.on(HlsConstructor.Events.MANIFEST_PARSED, () => {
      if (version === loadVersion) void attemptAutoplay()
    })
    instance.on(
      HlsConstructor.Events.ERROR,
      (_event: Events, data: ErrorData) => {
        if (version !== loadVersion) return
        const isCodecError =
          data.details ===
            HlsConstructor.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR ||
          data.details === HlsConstructor.ErrorDetails.BUFFER_ADD_CODEC_ERROR ||
          data.details ===
            HlsConstructor.ErrorDetails.BUFFER_INCOMPATIBLE_CODECS_ERROR
        if (!data.fatal && !isCodecError) return
        clearBuffering()
        if (
          isCodecError ||
          (data.type === HlsConstructor.ErrorTypes.MEDIA_ERROR &&
            supportsThemeHevc(theme) === false)
        ) {
          errorMessage.value = hevcErrorMessage(theme)
          instance.destroy()
          if (hls === instance) hls = undefined
          return
        }
        errorMessage.value = ERROR_MESSAGES.loadFailed
      },
    )
    instance.loadSource(theme.playlist)
    instance.attachMedia(element)
  } catch {
    clearBuffering()
    errorMessage.value = ERROR_MESSAGES.playerLoadFailed
  }
}

function syncPlayback(): void {
  const element = video.value
  if (!element) return
  currentTime.value = Number.isFinite(element.currentTime)
    ? element.currentTime
    : 0
  duration.value = Number.isFinite(element.duration) ? element.duration : 0
  progress.value = duration.value > 0 ? currentTime.value / duration.value : 0
  paused.value = element.paused
  muted.value = element.muted
  volume.value = element.volume
  if (!element.muted && element.volume > 0) {
    autoplayMutedFallback.value = false
  }
}

function handlePlay(): void {
  syncPlayback()
  const element = video.value
  if (element && element.readyState >= 3) clearBuffering()
}

function handlePause(): void {
  clearBuffering()
  syncPlayback()
  persistCurrentVideoProgress(true)
}

function handleCanPlay(): void {
  clearBuffering()
  void attemptAutoplay()
}

function handleWaiting(): void {
  const element = video.value
  if (!element || element.paused || element.readyState >= 3) return
  scheduleBufferingShow()
}

function handleSeeking(): void {
  const element = video.value
  if (!element || element.readyState >= 3) return
  scheduleBufferingShow()
}

function handleVideoError(): void {
  const element = video.value
  if (!activeTheme.value || !element || (!element.getAttribute('src') && !hls))
    return
  clearBuffering()
  const code = element.error?.code
  if (
    (code === 3 || code === 4) &&
    supportsThemeHevc(activeTheme.value) === false
  ) {
    errorMessage.value = hevcErrorMessage(activeTheme.value)
    return
  }
  if (!errorMessage.value) {
    errorMessage.value = ERROR_MESSAGES.loadFailed
  }
}

function restoreVideoProgress(): void {
  const element = video.value
  if (!element || !loadedThemeId || restoredProgressThemeId === loadedThemeId)
    return
  restoredProgressThemeId = loadedThemeId
  const saved = readVideoProgress(loadedThemeId)
  if (saved === undefined) return
  const maximum =
    Number.isFinite(element.duration) && element.duration > 0
      ? element.duration
      : saved
  element.currentTime = Math.min(saved, maximum)
  syncPlayback()
}

function handleTimeUpdate(): void {
  const element = video.value
  if (element && Number.isFinite(element.currentTime)) {
    const advanced =
      lastObservedPlaybackTime >= 0 &&
      Math.abs(element.currentTime - lastObservedPlaybackTime) > 0.01
    lastObservedPlaybackTime = element.currentTime
    if (advanced || (element.readyState >= 3 && !element.seeking)) {
      clearBuffering()
    }
  }
  syncPlayback()
  persistCurrentVideoProgress()
}

function handleEnded(): void {
  clearBuffering()
  const element = video.value
  if (!element) return
  element.currentTime = 0
  persistCurrentVideoProgress(true)
  void element.play()
}

function seek(ratio: number): void {
  const element = video.value
  if (!element || !Number.isFinite(element.duration) || element.duration <= 0)
    return
  element.currentTime = Math.min(
    element.duration,
    Math.max(0, ratio) * element.duration,
  )
  syncPlayback()
  persistCurrentVideoProgress(true)
}

function seekBy(deltaSeconds: number): void {
  const element = video.value
  if (!element || !Number.isFinite(element.duration) || element.duration <= 0)
    return
  element.currentTime = Math.min(
    element.duration,
    Math.max(0, element.currentTime + deltaSeconds),
  )
  syncPlayback()
  persistCurrentVideoProgress(true)
}

function togglePlayback(): void {
  const element = video.value
  if (!element) return
  if (element.paused) void element.play()
  else element.pause()
}

function handleVideoClick(): void {
  if (suppressNextVideoClick) {
    suppressNextVideoClick = false
    return
  }
  clearClickToggleTimer()
  clickToggleTimer = window.setTimeout(() => {
    clickToggleTimer = undefined
    togglePlayback()
  }, VIDEO_CLICK_TOGGLE_DELAY_MS)
}

function handleVideoDoubleClick(): void {
  suppressNextVideoClick = false
  clearClickToggleTimer()
  void toggleFullscreen()
}

function toggleMute(): void {
  const element = video.value
  if (!element) return
  element.muted = !element.muted
  if (!element.muted && element.volume === 0) {
    element.volume = 1
  }
  syncPlayback()
}

function unmuteFromHint(): void {
  const element = video.value
  if (!element) return
  element.muted = false
  if (element.volume === 0) element.volume = 1
  autoplayMutedFallback.value = false
  if (element.paused) void element.play()
  syncPlayback()
  revealControls()
}

function changeVolume(event: Event): void {
  const element = video.value
  if (!element) return
  element.volume = Number((event.currentTarget as HTMLInputElement).value)
  if (element.volume > 0) element.muted = false
  syncPlayback()
}

function isTextEntryTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true
  if (target instanceof HTMLInputElement) {
    return ![
      'range',
      'button',
      'checkbox',
      'radio',
      'submit',
      'reset',
    ].includes(target.type.toLowerCase())
  }
  return false
}

function isKeyboardFocusedButton(target: EventTarget | null): boolean {
  if (!keyboardFocusActive || !(target instanceof HTMLElement)) return false
  return Boolean(
    target.closest('button, a, input:not([type="range"]), select, textarea'),
  )
}

function listenForVideoShortcuts(): () => void {
  function handleKeyDown(event: KeyboardEvent): void {
    if (
      !activeTheme.value ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      Popups.isOpen() ||
      ImgViewer.isOpen()
    ) {
      return
    }
    if (isTextEntryTarget(event.target)) return

    if (event.code === 'Space' || event.key === ' ') {
      if (isKeyboardFocusedButton(event.target)) return
      event.preventDefault()
      if (event.repeat) return
      revealControlsFromKeyboard()
      togglePlayback()
      return
    }

    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      if (
        event.target instanceof HTMLElement &&
        event.target.closest('.videoVolume')
      ) {
        return
      }
      event.preventDefault()
      revealControlsFromKeyboard()
      seekBy(
        event.key === 'ArrowLeft'
          ? -VIDEO_SEEK_STEP_SECONDS
          : VIDEO_SEEK_STEP_SECONDS,
      )
      return
    }

    const lowerKey = event.key.toLowerCase()
    if (lowerKey === 'f') {
      if (event.repeat) return
      event.preventDefault()
      void toggleFullscreen()
      return
    }

    if (lowerKey === 'm') {
      if (event.repeat) return
      event.preventDefault()
      revealControlsFromKeyboard()
      toggleMute()
    }
  }

  document.addEventListener('keydown', handleKeyDown)
  return () => {
    document.removeEventListener('keydown', handleKeyDown)
  }
}

// Listen outside the stage too, so a swipe can start in the video margins.
function listenForVideoSwipes(): () => void {
  let start: Touch | undefined
  function cancel() {
    start = undefined
  }
  function begin(event: TouchEvent) {
    cancel()
    if (event.touches.length !== 1 || Popups.isOpen() || ImgViewer.isOpen())
      return
    if (
      event.target instanceof Element &&
      event.target.closest(
        '.videoPlayerControls, .videoUnmuteHint, #header, .siteLegalLinks',
      )
    )
      return
    start = event.touches[0]
  }
  function end(event: TouchEvent) {
    const first = start
    cancel()
    const last = event.changedTouches[0]
    if (
      !first ||
      !last ||
      event.touches.length ||
      first.identifier !== last.identifier
    )
      return
    const dx = Math.abs(last.clientX - first.clientX)
    const dy = Math.abs(last.clientY - first.clientY)
    if (dx >= 60 && dx > dy * 2) themeController.returnFromVideo()
  }

  const options = { passive: true, capture: true }
  document.addEventListener('touchstart', begin, options)
  document.addEventListener('touchend', end, options)
  document.addEventListener('touchcancel', cancel, options)
  return () => {
    document.removeEventListener('touchstart', begin, true)
    document.removeEventListener('touchend', end, true)
    document.removeEventListener('touchcancel', cancel, true)
  }
}

function handleNativeFullscreenChange(): void {
  const fsEl = getFullscreenElement()
  if (!fsEl) {
    mobileFullscreenKind = undefined
    mobileNativeFullscreenActive.value = false
    desktopFullscreenActive.value = false
  } else if (fsEl === video.value) {
    mobileFullscreenKind = 'standard'
    mobileNativeFullscreenActive.value = true
    desktopFullscreenActive.value = false
  } else if (fsEl === stage.value) {
    mobileFullscreenKind = undefined
    desktopFullscreenActive.value = true
    mobileNativeFullscreenActive.value = false
  } else {
    desktopFullscreenActive.value = true
  }
  syncBodyMode()
  if (!isVideoActuallyBuffering()) clearBuffering()
}

function handleWebkitFullscreenStart(): void {
  mobileFullscreenKind = 'webkit'
  mobileNativeFullscreenActive.value = true
  syncBodyMode()
  if (!isVideoActuallyBuffering()) clearBuffering()
}

function handleWebkitFullscreenEnd(): void {
  mobileFullscreenKind = undefined
  mobileNativeFullscreenActive.value = false
  syncBodyMode()
  if (!isVideoActuallyBuffering()) clearBuffering()
}

function handleX5FullscreenStart(): void {
  mobileFullscreenKind = 'standard'
  mobileNativeFullscreenActive.value = true
  syncBodyMode()
  if (!isVideoActuallyBuffering()) clearBuffering()
}

function handleX5FullscreenEnd(): void {
  mobileFullscreenKind = undefined
  mobileNativeFullscreenActive.value = false
  syncBodyMode()
  if (!isVideoActuallyBuffering()) clearBuffering()
}

async function exitPlayerFullscreen(): Promise<void> {
  const element = video.value as WebkitFullscreenVideo | null
  const doc = document as FullscreenDocument

  if (getFullscreenElement()) {
    if (doc.exitFullscreen) {
      await doc.exitFullscreen().catch(() => undefined)
    } else if (doc.webkitExitFullscreen) {
      await doc.webkitExitFullscreen().catch(() => undefined)
    } else if (doc.mozCancelFullScreen) {
      await doc.mozCancelFullScreen().catch(() => undefined)
    } else if (doc.msExitFullscreen) {
      await doc.msExitFullscreen().catch(() => undefined)
    }
  } else if (
    element &&
    (mobileFullscreenKind === 'webkit' || element.webkitDisplayingFullscreen)
  ) {
    try {
      element.webkitExitFullscreen?.()
    } catch {
      // The native player may already have been dismissed by the system UI.
    }
  }
  mobileFullscreenKind = undefined
  mobileNativeFullscreenActive.value = false
  desktopFullscreenActive.value = false
  syncBodyMode()
  if (!isVideoActuallyBuffering()) clearBuffering()
}

async function toggleFullscreen(): Promise<void> {
  if (!stage.value) return
  revealControls()

  const element = video.value as WebkitFullscreenVideo | null
  const isCurrentlyFullscreen =
    Boolean(getFullscreenElement()) ||
    desktopFullscreenActive.value ||
    mobileNativeFullscreenActive.value ||
    Boolean(element?.webkitDisplayingFullscreen)

  if (isCurrentlyFullscreen) {
    await exitPlayerFullscreen()
    return
  }

  // 1. Attempt real Fullscreen on the stage container so custom controls, title, and buttons stay visible
  const stageEl = stage.value as FullscreenElement
  const requestStageFullscreen =
    stageEl.requestFullscreen?.bind(stageEl) ||
    stageEl.webkitRequestFullscreen?.bind(stageEl) ||
    stageEl.mozRequestFullScreen?.bind(stageEl) ||
    stageEl.msRequestFullscreen?.bind(stageEl)

  if (requestStageFullscreen) {
    try {
      await requestStageFullscreen({ navigationUI: 'hide' })
      desktopFullscreenActive.value = true
      syncBodyMode()
      return
    } catch {
      // Stage requestFullscreen failed or is unsupported (e.g., iPhone Safari)
    }
  }

  // 2. Mobile fallback: try HTMLVideoElement native fullscreen if container fullscreen failed
  if (element) {
    if (element.webkitEnterFullscreen) {
      try {
        element.webkitEnterFullscreen()
        return
      } catch {
        mobileFullscreenKind = undefined
        mobileNativeFullscreenActive.value = false
      }
    }
    const requestVideoFullscreen =
      element.requestFullscreen?.bind(element) ||
      (element as FullscreenElement).webkitRequestFullscreen?.bind(element)
    if (requestVideoFullscreen) {
      try {
        await requestVideoFullscreen({ navigationUI: 'hide' })
        return
      } catch {
        if (mobileFullscreenKind !== 'standard') {
          mobileNativeFullscreenActive.value = false
        }
      }
    }
  }

  // 3. Fallback: CSS fullscreen if native Fullscreen API is unavailable or rejected
  desktopFullscreenActive.value = true
  syncBodyMode()
  if (!isVideoActuallyBuffering()) clearBuffering()
}

// Release the old video before Vue removes it. loadTheme waits for the
// next DOM update before attaching a new source.
watch(
  activeTheme,
  (theme, _, onCleanup) => {
    if (theme) {
      const stopSwipes = listenForVideoSwipes()
      const stopShortcuts = listenForVideoShortcuts()
      onCleanup(() => {
        stopSwipes()
        stopShortcuts()
      })
    }
    void loadTheme(theme)
  },
  { flush: 'sync' },
)
onMounted(() => {
  document.addEventListener('fullscreenchange', handleNativeFullscreenChange)
  document.addEventListener(
    'webkitfullscreenchange',
    handleNativeFullscreenChange,
  )
  window.addEventListener('popstate', handlePopState)
  window.addEventListener('pagehide', handlePageHide)
  syncBodyMode()
})

onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', handleNativeFullscreenChange)
  document.removeEventListener(
    'webkitfullscreenchange',
    handleNativeFullscreenChange,
  )
  window.removeEventListener('popstate', handlePopState)
  window.removeEventListener('pagehide', handlePageHide)
  clearVideoHistoryState()
  persistCurrentVideoProgress(true)
  clearControlsTimer()
  destroySource()
  void exitPlayerFullscreen()
  document.body.classList.remove(
    'video-theme-active',
    'video-focus',
    'video-player-fullscreen',
  )
})
</script>

<template>
  <section
    v-if="activeTheme"
    id="videoPlayerLayer"
    ref="stage"
    :class="{
      'controls-hidden': !controlsVisible,
      'player-fullscreen': fullscreenActive,
      'portrait-video': activeTheme.layout === 'portrait',
    }"
    :aria-label="activeTheme.title.zh"
    @pointermove="revealControlsFromPointer"
    @pointerdown="handleStagePointerDown"
    @touchstart.passive="handleStageTouchStart"
    @keydown.capture="revealControlsFromKeyboard"
    @focusin="revealControls"
    @focusout="handleFocusOut"
  >
    <video
      ref="video"
      :poster="activeTheme.cardPreview"
      playsinline
      webkit-playsinline="true"
      x5-playsinline="true"
      x5-video-player-type="h5-page"
      x5-video-player-fullscreen="true"
      x5-video-orientation="landscape|portrait"
      t7-video-player-type="inline"
      x-webkit-airplay="allow"
      disablePictureInPicture
      disableRemotePlayback
      controlslist="nodownload nofullscreen noremoteplayback"
      preload="metadata"
      loop
      @click="handleVideoClick"
      @dblclick.prevent="handleVideoDoubleClick"
      @play="handlePlay"
      @playing="clearBuffering"
      @pause="handlePause"
      @waiting="handleWaiting"
      @seeking="handleSeeking"
      @seeked="clearBuffering"
      @loadeddata="clearBuffering"
      @canplaythrough="clearBuffering"
      @timeupdate="handleTimeUpdate"
      @durationchange="syncPlayback"
      @loadedmetadata="restoreVideoProgress"
      @volumechange="syncPlayback"
      @canplay="handleCanPlay"
      @ended="handleEnded"
      @error="handleVideoError"
      @webkitbeginfullscreen="handleWebkitFullscreenStart"
      @webkitendfullscreen="handleWebkitFullscreenEnd"
      @x5videoenterfullscreen="handleX5FullscreenStart"
      @x5videoexitfullscreen="handleX5FullscreenEnd"
    ></video>
    <button
      v-if="autoplayMutedFallback && muted && !errorMessage"
      type="button"
      class="videoUnmuteHint"
      @click.stop="unmuteFromHint"
    >
      <span class="ui zh">已静音 · 点击开启声音</span
      ><span class="ui en">Muted · Click to unmute</span>
    </button>
    <div
      v-if="buffering && !errorMessage"
      class="videoBufferingIndicator"
      role="status"
      aria-label="视频缓冲中"
    >
      <span class="videoBufferingSpinner" aria-hidden="true"></span>
    </div>
    <div class="videoPlayerControls" aria-label="视频控制栏">
      <p v-if="errorMessage" class="videoPlayerError">
        <span class="ui zh">{{ errorMessage.zh }}</span
        ><span class="ui en">{{ errorMessage.en }}</span>
      </p>
      <div class="videoTimeline">
        <ProgressSlider
          v-model="progress"
          :on-change="seek"
          aria-label="视频进度"
        />
        <span>{{ formatTime(currentTime) }} / {{ formatTime(duration) }}</span>
      </div>
      <div class="videoControlRow">
        <button type="button" @click="togglePlayback">
          <span class="ui zh">{{ paused ? '播放' : '暂停' }}</span
          ><span class="ui en">{{ paused ? 'Play' : 'Pause' }}</span>
        </button>
        <button type="button" @click="toggleMute">
          <span class="ui zh">{{ muted ? '取消静音' : '静音' }}</span
          ><span class="ui en">{{ muted ? 'Unmute' : 'Mute' }}</span>
        </button>
        <input
          class="videoVolume"
          type="range"
          min="0"
          max="1"
          step="0.05"
          :value="volume"
          aria-label="视频音量"
          @input="changeVolume"
        />
        <button type="button" @click="toggleFullscreen">
          <span class="ui zh">{{ fullscreenActive ? '退出全屏' : '全屏' }}</span
          ><span class="ui en">{{
            fullscreenActive ? 'Exit fullscreen' : 'Fullscreen'
          }}</span>
        </button>
        <button type="button" @click="themeController.returnFromVideo()">
          <span class="ui zh">返回</span><span class="ui en">Back</span>
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped lang="scss">
#videoPlayerLayer {
  position: fixed;
  top: 50%;
  left: 50%;
  z-index: 5;
  width: min(1600px, calc(100vw - 4rem), calc((100vh - 4rem) * 16 / 9));
  aspect-ratio: 16 / 9;
  transform: translate(-50%, -50%);
  overflow: hidden;
  color: white;
  background: #08060a;
  box-shadow: 0 1rem 3rem rgba(0, 0, 0, 0.34);
  transition:
    width 0.25s ease,
    box-shadow 0.25s ease;
}

#videoPlayerLayer.portrait-video {
  width: min(calc(100vw - 4rem), calc((100vh - 4rem) * 9 / 16));
  aspect-ratio: 9 / 16;
}

#videoPlayerLayer.player-fullscreen,
#videoPlayerLayer:fullscreen,
#videoPlayerLayer:-webkit-full-screen {
  inset: 0;
  z-index: 10000;
  width: 100vw;
  width: 100%;
  height: 100vh;
  height: 100%;
  aspect-ratio: auto;
  transform: none;
  box-shadow: none;
  transition: none;
}

video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: #08060a;
  -webkit-touch-callout: none;
}

.videoPlayerControls {
  position: absolute;
  z-index: 1;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  flex-flow: column;
  gap: 0.55rem;
  padding: 0.7rem 0.9rem;
  background: linear-gradient(transparent, rgba(13, 8, 17, 0.88) 38%);
  transition:
    opacity 0.2s ease,
    transform 0.2s ease;
}

.controls-hidden .videoPlayerControls {
  opacity: 0;
  transform: translateY(0.75rem);
  pointer-events: none;
}

.controls-hidden {
  cursor: none;
}

.videoTimeline {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  gap: 0.75rem;
  font-variant-numeric: tabular-nums;
  font-size: 0.82rem;
}

.videoTimeline :deep(.progress-slider) {
  width: 100%;
}

.videoControlRow {
  display: flex;
  justify-content: center;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
}

button {
  border: 0;
  border-radius: 999px;
  padding: 0.45rem 0.85rem;
  color: #3f2338;
  background: #ffd5e7;
  cursor: pointer;
}

.videoVolume {
  width: min(8rem, 22vw);
  accent-color: #ff9cba;
}

.videoPlayerError {
  margin: 0;
  color: #ffd1d1;
  text-align: center;
}

.videoUnmuteHint {
  position: absolute;
  z-index: 2;
  top: 0.85rem;
  left: 0.85rem;
  display: inline-flex;
  align-items: center;
  padding: 0.42rem 0.85rem;
  border: 1px solid rgba(255, 213, 231, 0.48);
  border-radius: 999px;
  color: #fff;
  background: rgba(13, 8, 17, 0.76);
  backdrop-filter: blur(0.5rem);
  font-size: 0.82rem;
  box-shadow: 0 0.25rem 0.85rem rgba(0, 0, 0, 0.28);
  transition:
    background-color 0.15s ease,
    transform 0.15s ease;
}

.videoUnmuteHint:hover {
  background: rgba(25, 15, 32, 0.88);
}

.videoUnmuteHint:active {
  transform: scale(0.97);
}

.videoBufferingIndicator {
  position: absolute;
  z-index: 2;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  justify-content: center;
  width: 3rem;
  height: 3rem;
  border-radius: 50%;
  background: rgba(13, 8, 17, 0.56);
  backdrop-filter: blur(0.35rem);
  pointer-events: none;
}

.videoBufferingSpinner {
  width: 1.55rem;
  height: 1.55rem;
  border: 0.18rem solid rgba(255, 255, 255, 0.28);
  border-top-color: #ffd5e7;
  border-radius: 50%;
  animation: video-spin 0.8s linear infinite;
}

@keyframes video-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 720px) {
  #videoPlayerLayer {
    width: min(calc(100vw - 0.75rem), calc((100vh - 0.75rem) * 16 / 9));
  }

  #videoPlayerLayer.portrait-video {
    width: min(calc(100vw - 0.75rem), calc((100vh - 0.75rem) * 9 / 16));
    aspect-ratio: 9 / 16;
  }

  body.video-focus #videoPlayerLayer {
    width: 100vw;
    width: 100%;
    height: 100vh;
    height: 100%;
    aspect-ratio: auto;
    border-radius: 0;
    box-shadow: none;
  }

  #videoPlayerLayer.player-fullscreen,
  #videoPlayerLayer:fullscreen,
  #videoPlayerLayer:-webkit-full-screen {
    width: 100vw;
    width: 100%;
    height: 100vh;
    height: 100%;
  }

  .videoPlayerControls {
    padding: 0.55rem;
  }

  .videoControlRow {
    gap: 0.35rem;
  }

  button {
    padding: 0.4rem 0.65rem;
  }

  .videoUnmuteHint {
    top: 0.55rem;
    left: 0.55rem;
    padding: 0.36rem 0.72rem;
    font-size: 0.76rem;
  }
}
</style>
