<script setup lang="ts">
import { computed } from 'vue'
import BackgroundCaptions from './BackgroundCaptions.vue'
import { themeState } from '../features/theme/theme-controller'
import { IMAGE_THEMES } from '../config/assets'
import VideoPlayerLayer from './VideoPlayerLayer.vue'
import Settings from '../settings'

const current = computed(() =>
  IMAGE_THEMES.find((theme) => theme.id === themeState.theme)?.backgrounds.find(
    (background) => background.id === themeState.backgroundId,
  ),
)
</script>

<template>
  <div id="bgContainer">
    <template v-for="theme in IMAGE_THEMES" :key="theme.id">
      <div
        v-for="background in theme.backgrounds"
        :key="`${theme.id}:${background.id}`"
        class="mainbg"
        :data-theme-id="theme.id"
        :data-background-id="background.id"
        :data-layout="background.layout"
        :data-src="background.preview.slice(1)"
      >
        <div :style="{ backgroundPosition: background.focus }"></div>
      </div>
    </template>

    <div class="backgroundCreditLayer">
      <span
        v-if="current"
        :key="current.id"
        class="backgroundCredit"
        :data-theme-id="themeState.theme"
        :data-background-id="current.id"
      >
        <span class="backgroundCreditText">
          <span class="ui zh">{{ current.credit.zh }}</span>
          <span class="ui en">{{ current.credit.en }}</span>
        </span>
      </span>
    </div>
    <div class="videoBackgroundBlur" aria-hidden="true"></div>
    <BackgroundCaptions
      v-if="!Settings.hideBackgroundCaptions && !themeState.activeVideo"
    />
  </div>
  <Teleport to="body">
    <VideoPlayerLayer />
  </Teleport>
</template>
