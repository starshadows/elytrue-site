<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue'
import { lang } from '../settings/lang'
import { musicController } from '../features/music/music-controller'
import MusicVolume from './controls/MusicVolume.vue'
import ProgressSlider from './controls/ProgressSlider.vue'
import ImgViewer from './ImgViewer'

const audio = useTemplateRef<HTMLAudioElement>('audio')
const image = useTemplateRef<HTMLImageElement>('image')
const play = useTemplateRef<HTMLElement>('play')
const list = useTemplateRef<HTMLOListElement>('list')
const shuffle = useTemplateRef<HTMLInputElement>('shuffle')
const progress = useTemplateRef<InstanceType<typeof ProgressSlider>>('progress')
const playlistButton = useTemplateRef<HTMLElement>('playlistButton')

function viewArtwork(): void {
  const source = image.value
  if (source?.dataset.artwork === 'true' && source.src) {
    ImgViewer.view(source.src)
  }
}

onMounted(() => {
  if (
    !audio.value ||
    !image.value ||
    !play.value ||
    !list.value ||
    !shuffle.value ||
    !progress.value
  ) {
    throw new Error('Music player elements are missing')
  }
  musicController.init({
    player: audio.value,
    playerImg: image.value,
    playBtn: play.value,
    playingIndicators: document.getElementsByClassName('musicPlayingIndicator'),
    titles: document.getElementsByClassName('currentSong'),
    progressSlider: progress.value,
    list: list.value,
    shuffleBtn: shuffle.value,
    ...(playlistButton.value ? { playlistButton: playlistButton.value } : {}),
  })
})

onBeforeUnmount(() => musicController.dispose())
</script>

<template>
  <div id="musicPlayer">
    <audio id="musicAudio" ref="audio" preload="none"></audio>
    <img id="musicImg" ref="image" @click="viewArtwork" />
    <div>
      <div class="currentSong">No Music Playing</div>
      <ProgressSlider
        id="nowPlayingProgress"
        ref="progress"
        :on-change="(value) => musicController.seek(value)"
      />
    </div>
    <MusicVolume />
    <button
      id="musicPlayBtn"
      :aria-label="lang === 'zh' ? '播放或暂停' : 'Play or pause'"
      ref="play"
      class="musicPlayingIndicator"
    ></button>
    <div id="musicPlayerList">
      <button
        ref="playlistButton"
        :aria-label="lang === 'zh' ? '播放列表' : 'Playlist'"
      >
        <img src="/res/playlist_play.svg" alt="" />
      </button>
      <div>
        <div>
          <b
            ><span class="ui zh">播放列表</span
            ><span class="ui en">Playlist</span></b
          >
          <label class="setting-switch">
            <span
              ><span class="ui zh">随机播放</span
              ><span class="ui en">Shuffle</span></span
            >
            <input id="musicShuffleBtn" ref="shuffle" type="checkbox" checked />
          </label>
        </div>
        <ol id="songList" ref="list"></ol>
      </div>
    </div>
  </div>
</template>
