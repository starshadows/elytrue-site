<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { shuffle } from '../lib/shuffle'

// Shuffle passages together so that consecutive parts of one story stay in order.
const captions = shuffle([
  [['云想衣裳花想容，', '春风拂槛露华浓。']],
  [['愿我如星君如月，', '夜夜流光相皎洁。']],
  [
    [
      '星月落下，编织温柔的童话。',
      '大地丰饶，养育初生的新芽。',
      '无瑕的少女自人群间穿行，将人之美尽收眼底。',
    ],
    [
      '真我的英桀在末世中起舞，将善与爱贯彻始终。',
      '人类的律者化作新生的种子，在细枝上绽放人性的飞花。',
      '那花名为爱莉希雅……人之律者，爱莉希雅。',
    ],
  ],
  [
    [
      '此后，将有群星闪耀，因为我如今来过。',
      '此后，将有百花绽放，因为我从未离去。',
    ],
  ],
  [
    [
      '愿你前行的道路有群星闪耀。',
      '愿你留下的足迹有百花绽放。',
      '你即是上帝的馈赠，世界因你而瑰丽。',
    ],
  ],
  [
    [
      '执拗的花朵永远不会因暴雨而褪去颜色，',
      '你的决心也一定能在绝境中绽放真我。',
    ],
  ],
]).flat()
const index = ref(0)
const duration = 8000
let timer: number

onMounted(() => {
  timer = window.setInterval(() => {
    index.value = (index.value + 1) % captions.length
  }, duration)
})
onBeforeUnmount(() => window.clearInterval(timer))
</script>

<template>
  <div
    id="mainCaptions"
    :key="index"
    :style="{ animationDuration: duration + 'ms' }"
  >
    <div class="defaultCaption" :class="{ alternate: index % 2 === 1 }">
      <p v-for="line in captions[index]" :key="line">{{ line }}</p>
    </div>
  </div>
</template>
