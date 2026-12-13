<script setup lang="ts">
import { onBeforeUnmount, onMounted, provide } from 'vue'
import AppShell from '../components/AppShell.vue'
import BackgroundLayer from '../components/BackgroundLayer.vue'
import ImageViewer from '../components/ImgViewer/ImgViewer.vue'
import LegalLinks from '../components/LegalLinks.vue'
import PopupHost from '../components/Popups/Popups.vue'
import ImgViewer from '../components/ImgViewer'
import Popups from '../components/Popups'
import { musicController } from '../features/music/music-controller'
import {
  createThemeController,
  themeControllerKey,
} from '../features/theme/theme-controller'
import Settings from '../settings'
import { logFrontendError } from './app-events'
import { markPerformanceEvent } from '../lib/performance'

const theme = createThemeController({
  logError: logFrontendError,
  onVideoThemeChanged(video) {
    try {
      if (video) musicController.suspendForVideo()
      else musicController.resumeFromVideo()
    } catch {
      // The persistent music player can still be mounting during initial setup.
    }
  },
})
provide(themeControllerKey, theme)

let previousWallpaperListener: Window['wallpaperPropertyListener']

function handleKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || event.defaultPrevented || event.repeat) return
  if (ImgViewer.isOpen()) ImgViewer.close()
  else if (Popups.isOpen()) Popups.close()
  else theme.returnFromVideo()
}

onMounted(() => {
  markPerformanceEvent('app-mounted')
  theme.init()
  previousWallpaperListener = window.wallpaperPropertyListener
  window.wallpaperPropertyListener = {
    applyUserProperties(properties) {
      if (properties.ui_scale) {
        Settings.pageScale = properties.ui_scale.value / 100
      }
      if (properties.ui_volume) {
        musicController.setVolume(properties.ui_volume.value / 100)
      }
    },
  }
  document.addEventListener('keydown', handleKeyDown)
  document.documentElement.dataset.appReady = 'true'
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleKeyDown)
  window.wallpaperPropertyListener = previousWallpaperListener
  theme.dispose()
  delete document.documentElement.dataset.appReady
})
</script>

<template>
  <BackgroundLayer />
  <AppShell />
  <LegalLinks />
  <div id="popups"><PopupHost /></div>
  <ImageViewer />
</template>
