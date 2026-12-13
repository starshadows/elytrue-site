<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'
import { musicController } from '../../features/music/music-controller'
import { lang } from '../../settings/lang'

const button = useTemplateRef('button')
const open = ref(false)
const label = lang === 'zh' ? '音量' : 'Volume'
const percent = computed({
  get: () => Math.round(musicController.volume * 100),
  set: (value: number) => musicController.setVolume(value / 100),
})

function toggle() {
  button.value?.focus({ preventScroll: true })
  open.value = !open.value
}

function closeOnBlur(event: FocusEvent) {
  if (!(
    event.relatedTarget instanceof Node &&
    button.value?.parentElement?.contains(event.relatedTarget)
  )) {
    open.value = false
  }
}

function escape(event: KeyboardEvent) {
  if (!open.value) return
  event.stopPropagation()
  toggle()
}
</script>

<template>
  <div id="musicVolume" @focusout="closeOnBlur" @keydown.esc="escape">
    <button
      ref="button"
      type="button"
      :aria-label="label"
      :aria-expanded="open"
      aria-controls="volumePanel"
      :title="`${label} ${percent}%`"
      @click="toggle"
    >
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M3 9h4l5-4v14l-5-4H3z" />
        <g fill="none" stroke="currentColor" stroke-width="2">
          <path v-if="percent === 0" d="m15 9 6 6m0-6-6 6" />
          <path v-else d="M15 8.5a4.5 4.5 0 0 1 0 7" />
          <path v-if="percent > 50" d="M17.5 5a9 9 0 0 1 0 14" />
        </g>
      </svg>
    </button>
    <div v-show="open" id="volumePanel">
      <input
        v-model.number="percent"
        type="range"
        min="0"
        max="100"
        :aria-label="label"
        :aria-valuetext="`${percent}%`"
      />
      <output>{{ percent }}%</output>
    </div>
  </div>
</template>
