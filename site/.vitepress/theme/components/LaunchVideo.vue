<script setup lang="ts">
// Server-render a playable video, then enhance it with the responsive poster.
import { nextTick, onMounted, ref } from 'vue'
import { withBase } from 'vitepress'
import media from '../../../media.json'

declare const __MEDIA_VERSIONS__: Record<string, string>
const props = defineProps<{
  cut?: string
  recording?: { src: string; poster: string; width: number; height: number; seconds: number }
  alt?: string
  recordedIn?: string
}>()

// Each choice mounts a fresh player, so switching examples stops playback.
const file = props.recording?.src.replace(/^\/media\//, '')
const clip = props.recording && file
  ? { ...props.recording, file, poster: props.recording.poster.replace(/^\/media\//, ''), webp: [], sha256: __MEDIA_VERSIONS__[file] ?? '' }
  : props.cut ? media.cuts.find(c => c.name === props.cut) : media.launch
if (!clip) throw new Error('No recording for ' + props.cut)

const { width, height } = clip
const seconds = Math.round(clip.seconds)
const description = props.alt ?? media.launch.description
const small = clip === media.launch ? media.launch.small : undefined
const version = clip.sha256.slice(0, 12)
const src = (file: string) => withBase('/media/' + file + '?v=' + version)
const posterName = clip.poster.replace(/\.jpg$/, '')
const srcset = clip.webp.map(w => src('p/' + posterName + '-' + w + '.webp') + ' ' + w + 'w').join(', ')
const poster = clip.webp.length ? src('p/' + posterName + '-' + clip.webp[0] + '.webp') : src(clip.poster)
const video = ref<HTMLVideoElement>()
const hydrated = ref(false)
const started = ref(false)
const failed = ref(false)

onMounted(() => (hydrated.value = true))

const playButton = ref<HTMLButtonElement>()

async function play() {
  const player = video.value
  if (!player) return
  if (player.error) player.load()
  try {
    await player.play()
  } catch {
    if (video.value === player) playbackFailed()
  }
}

async function playing() {
  const moveFocus = playButton.value === document.activeElement
  failed.value = false
  started.value = true
  if (moveFocus) {
    await nextTick()
    video.value?.focus({ preventScroll: true })
  }
}

function playbackFailed() {
  failed.value = true
  started.value = false
}
</script>

<template>
  <figure class="ap-launch">
    <div class="frame" :style="{ aspectRatio: `${width} / ${height}` }">
      <video
        ref="video"
        :controls="!hydrated || started"
        :poster="hydrated ? undefined : poster"
        playsinline
        preload="none"
        :width="width"
        :height="height"
        :aria-label="`AgentPolyfill demo. ${description}`"
        @playing="playing"
        @error="playbackFailed"
      >
        <source v-if="small" :src="src(small.file)" type="video/mp4" media="(max-width: 799px)" />
        <source :src="src(clip.file)" type="video/mp4" @error="playbackFailed" />
      </video>
      <img
        v-if="hydrated && !started"
        class="poster"
        :srcset="srcset"
        sizes="(min-width: 1680px) 945px, (min-width: 900px) 55vw, 90vw"
        :src="poster"
        :width="width"
        :height="height"
        alt=""
        loading="lazy"
        decoding="async"
      />
      <button v-if="hydrated && !started" ref="playButton" type="button" class="play" :aria-label="`${failed ? 'Retry' : 'Play'} the demo${recordedIn ? ' recorded in ' + recordedIn : ''}, ${seconds} seconds`" @click="play">
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <path d="M4.5 2.9v10.2a.6.6 0 0 0 .92.5l8.03-5.1a.6.6 0 0 0 0-1L5.42 2.4a.6.6 0 0 0-.92.5z" />
        </svg>
        <span aria-hidden="true">{{ failed ? 'Retry' : 'Play' }}<span v-if="!recordedIn" class="long"> the demo</span></span>
        <span class="len" aria-hidden="true">{{ seconds }} s</span>
      </button>
    </div>
    <figcaption v-if="recordedIn && !failed" class="recording-agent">Recorded in {{ recordedIn }}</figcaption>
    <figcaption v-if="failed" role="status">Unable to play this recording. <a :href="src(clip.file)">Open the MP4</a></figcaption>
  </figure>
</template>

<style scoped>
.ap-launch {
  margin: 0;
}
.frame {
  position: relative;
  overflow: hidden;
  border-radius: 10px;
  background: var(--ap-screen);
}
figcaption { margin-top: 12px; }
.recording-agent { margin-top: .5em; font-size: .85em; color: var(--vp-c-text-2); }
figcaption a { color: var(--vp-c-brand-1); text-decoration: underline; }
.poster {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
}
video {
  display: block;
  width: 100%;
  height: 100%;
  background: var(--ap-screen);
}
.play {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 12px 18px 12px 16px;
  border-radius: 8px;
  font-size: 15px;
  font-weight: 600;
  color: #e7ece9;
  background: rgba(10, 12, 11, 0.78);
  border: 1px solid #fff7;
  white-space: nowrap;

  transition: background-color 0.15s;
}
.play:hover {
  background: rgba(10, 12, 11, 0.92);
  border-color: var(--ap-safety);
}
.play svg {
  width: 16px;
  height: 16px;
}
.play .len {
  font-weight: 500;
  color: rgba(231, 236, 233, 0.7);
}
@media (max-width: 479px) {
  .play {
    font-size: 13px;
    padding: 9px 14px 9px 12px;
  }
  .play .long {
    display: none;
  }
}
</style>
