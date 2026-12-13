<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ImgViewer from './ImgViewer'
import Popups from './Popups'
import { themeState } from '../features/theme/theme-controller'
import { mediaThemeTitle } from '../config/assets'

const IDLE_CLEAN_DELAY_MS = 3_000

const currentThemeTitle = computed(() => mediaThemeTitle(themeState.theme))
const homeUrl = `${window.location.origin}${window.location.pathname}`
const cleanMode = ref(false)
let idleTimer: number | undefined
let pointerInsideHeader = false
let headerFocused = false
let lastInputWasKeyboard = false
let lastPointerX: number | undefined
let lastPointerY: number | undefined

function clearIdleTimer(): void {
  if (idleTimer === undefined) return
  window.clearTimeout(idleTimer)
  idleTimer = undefined
}

function canEnterCleanMode(): boolean {
  return (
    !themeState.activeVideo &&
    !Popups.isOpen() &&
    !ImgViewer.isOpen() &&
    !pointerInsideHeader &&
    !headerFocused
  )
}

function syncCleanBodyClass(): void {
  document.body.classList.toggle(
    'clean-mode',
    cleanMode.value && !themeState.activeVideo,
  )
}

function scheduleIdleClean(): void {
  clearIdleTimer()
  if (!canEnterCleanMode()) return
  idleTimer = window.setTimeout(() => {
    idleTimer = undefined
    if (!canEnterCleanMode()) return
    cleanMode.value = true
    syncCleanBodyClass()
  }, IDLE_CLEAN_DELAY_MS)
}

function wakeFromIdle(): void {
  if (themeState.activeVideo) return
  if (cleanMode.value) {
    cleanMode.value = false
    syncCleanBodyClass()
  }
  scheduleIdleClean()
}

function handlePointerActivity(): void {
  lastInputWasKeyboard = false
  wakeFromIdle()
}

function handlePointerMove(event: PointerEvent): void {
  if (event.clientX === lastPointerX && event.clientY === lastPointerY) return
  lastPointerX = event.clientX
  lastPointerY = event.clientY
  lastInputWasKeyboard = false
  wakeFromIdle()
}

function handleKeyDown(): void {
  lastInputWasKeyboard = true
  wakeFromIdle()
}

function handleHeaderPointerEnter(): void {
  lastInputWasKeyboard = false
  pointerInsideHeader = true
  wakeFromIdle()
}

function handleHeaderPointerLeave(): void {
  pointerInsideHeader = false
  scheduleIdleClean()
}

function handleHeaderFocusIn(event: FocusEvent): void {
  if (!lastInputWasKeyboard) return
  const target = event.target
  if (!(target instanceof HTMLElement) || !target.matches(':focus-visible')) {
    return
  }
  headerFocused = true
  wakeFromIdle()
}

function handleHeaderFocusOut(event: FocusEvent): void {
  const header = event.currentTarget
  const next = event.relatedTarget
  if (header instanceof HTMLElement && next instanceof Node) {
    if (header.contains(next)) return
  }
  headerFocused = false
  scheduleIdleClean()
}

watch(
  [
    () => themeState.activeVideo,
    () => themeState.theme,
    () => Popups.popups.length,
    () => ImgViewer.state.showing,
  ],
  ([activeVideo, _theme, popupCount, viewerOpen]) => {
    if (activeVideo || popupCount > 0 || viewerOpen) {
      clearIdleTimer()
      pointerInsideHeader = false
      headerFocused = false
      cleanMode.value = false
      syncCleanBodyClass()
      return
    }
    cleanMode.value = false
    syncCleanBodyClass()
    scheduleIdleClean()
  },
)

onMounted(() => {
  window.addEventListener('pointermove', handlePointerMove, { passive: true })
  window.addEventListener('pointerdown', handlePointerActivity, {
    passive: true,
  })
  window.addEventListener('touchstart', handlePointerActivity, {
    passive: true,
  })
  window.addEventListener('wheel', handlePointerActivity, { passive: true })
  document.addEventListener('keydown', handleKeyDown)
  syncCleanBodyClass()
  scheduleIdleClean()
})

onBeforeUnmount(() => {
  window.removeEventListener('pointermove', handlePointerMove)
  window.removeEventListener('pointerdown', handlePointerActivity)
  window.removeEventListener('touchstart', handlePointerActivity)
  window.removeEventListener('wheel', handlePointerActivity)
  document.removeEventListener('keydown', handleKeyDown)
  clearIdleTimer()
  document.body.classList.remove('clean-mode')
})
</script>

<template>
  <header
    id="header"
    @focusin="handleHeaderFocusIn"
    @focusout="handleHeaderFocusOut"
  >
    <div
      id="mainTitle"
      @pointerenter="handleHeaderPointerEnter"
      @pointerleave="handleHeaderPointerLeave"
    >
      <a :href="homeUrl">
        <span style="color: #ff80c0">星花</span>
        <span style="color: #c074ff">札记</span>
      </a>
    </div>
    <br />
    <div
      class="mainTitleUnder"
      role="button"
      tabindex="0"
      @pointerenter="handleHeaderPointerEnter"
      @pointerleave="handleHeaderPointerLeave"
      @click="Popups.show('themeSelectorPopup')"
      @keydown.enter="Popups.show('themeSelectorPopup')"
      @keydown.space.prevent="Popups.show('themeSelectorPopup')"
    >
      <img class="musicPlayingIndicator" src="/res/music_note.svg" alt="" />
      <div id="themeIndicator">
        <div class="currentSong"></div>
        <span
          ><span class="ui zh">主题:</span
          ><span class="ui en">Theme:</span></span
        >
        <span id="currentTheme">
          <span :id="`themeTxt-${themeState.theme}`" class="visible">
            <span class="ui zh">{{ currentThemeTitle.zh }}</span
            ><span class="ui en">{{ currentThemeTitle.en }}</span>
          </span>
        </span>
      </div>
      <img src="/res/arrow_right.svg" alt="" />
    </div>
  </header>
</template>
