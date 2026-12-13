<script setup lang="ts">
import { DOWNLOAD_IMAGE_GROUPS } from '../../config/assets'

function loaded(event: Event): void {
  if (event.currentTarget instanceof HTMLImageElement) {
    event.currentTarget.style.removeProperty('min-height')
  }
}
</script>

<template>
  <div>
    <h2>
      <span class="ui zh">保存背景图片</span
      ><span class="ui en">Download backgrounds</span>
    </h2>
    <div class="artPermissionNotice">
      <p>
        <span class="ui zh"
          >感谢画师 nami、roena、合悟昂、喵咕君QAQ(KH3) 的创作与许可</span
        >
        <span class="ui en"
          >Special thanks to nami, roena, 合悟昂, and 喵咕君QAQ(KH3) for their
          artwork and permission.</span
        >
      </p>
    </div>
    <h4>
      <span class="ui zh"
        >预览使用 AI 超分 WebP，每张小于 1
        MB。可下载超分版或未经处理的原图。</span
      >
      <span class="ui en"
        >Each AI-upscaled WebP is under 1 MB. Download the upscaled preview or
        the original file.</span
      >
    </h4>
    <section
      v-for="group in DOWNLOAD_IMAGE_GROUPS"
      :key="group.id"
      class="backgroundDownloadGroup"
      :data-layout="group.id"
    >
      <h3 class="backgroundGroupTitle">
        <span class="ui zh">{{ group.title.zh }}</span
        ><span class="ui en">{{ group.title.en }}</span>
      </h3>
      <template v-for="background in group.images" :key="background.id">
        <img
          loading="lazy"
          decoding="async"
          :src="background.preview"
          :data-layout="background.layout"
          style="min-height: 40vh"
          @load="loaded"
        />
        <p class="backgroundDownloadMeta">
          <span class="downloadCredit">
            <span v-if="background.creditUrl" class="authorizedRepost">
              <span class="ui zh">经作者许可转载</span
              ><span class="ui en">Reposted with permission</span> ·
            </span>
            <span class="ui zh">{{ background.credit.zh }}</span
            ><span class="ui en">{{ background.credit.en }}</span>
            <a
              v-if="background.creditUrl"
              :href="background.creditUrl"
              target="_blank"
              rel="noopener noreferrer"
              >图源↗</a
            >
          </span>
          <span class="downloadActions">
            <a
              class="downloadWebp"
              :href="background.preview"
              :download="`${background.id}-sr.webp`"
            >
              <span class="ui zh">下载超分 WebP</span
              ><span class="ui en">Download upscaled WebP</span> ↓
            </a>
            <a class="downloadOriginal" :href="background.original" download>
              <span class="ui zh">下载原图</span
              ><span class="ui en">Download original</span> ↓
            </a>
          </span>
        </p>
        <br />
      </template>
    </section>
  </div>
</template>
