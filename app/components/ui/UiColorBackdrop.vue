<script setup lang="ts">
/**
 * A calm page background: soft colour blobs scattered down the whole page,
 * using the same palette as the home page's citation network (emerald
 * datasets, sky citations, violet people, amber mentions). Each blob drifts
 * very slowly on its own long cycle. CSS only.
 */
interface ColorBackdropProps {
  class?: string;
}

const props = defineProps<ColorBackdropProps>();

// Positions are % of the page height so blobs spread out on long and short pages
const blobs = [
  // top
  { color: "16 185 129", opacity: 0.18, size: "70rem", x: "50%", y: "0%" },
  { color: "14 165 233", opacity: 0.12, size: "40rem", x: "90%", y: "4%" },
  // upper middle
  { color: "139 92 246", opacity: 0.09, size: "38rem", x: "5%", y: "28%" },
  { color: "16 185 129", opacity: 0.1, size: "34rem", x: "95%", y: "42%" },
  // lower middle
  { color: "245 158 11", opacity: 0.07, size: "32rem", x: "10%", y: "62%" },
  { color: "14 165 233", opacity: 0.09, size: "36rem", x: "80%", y: "75%" },
  // bottom
  { color: "16 185 129", opacity: 0.1, size: "44rem", x: "35%", y: "95%" },
];
</script>

<template>
  <div
    aria-hidden="true"
    :class="cn('pointer-events-none overflow-hidden', props.class)"
  >
    <div
      v-for="(blob, i) in blobs"
      :key="i"
      :class="[
        'blob absolute -translate-x-1/2 -translate-y-1/2 rounded-full',
        `drift-${i % 3}`,
      ]"
      :style="{
        left: blob.x,
        top: blob.y,
        width: blob.size,
        height: blob.size,
        background: `radial-gradient(circle, rgb(${blob.color} / ${blob.opacity}), transparent 70%)`,
        animationDuration: `${50 + i * 7}s`,
        animationDelay: `${-i * 9}s`,
      }"
    />
  </div>
</template>

<style scoped>
/* Centring uses the `translate` property (Tailwind v4), so these transforms
   add a slow drift on top without fighting it. Durations and delays are set
   per blob inline. */
.blob {
  animation-timing-function: ease-in-out;
  animation-iteration-count: infinite;
  animation-direction: alternate;
  will-change: transform;
}

.drift-0 {
  animation-name: backdrop-drift-0;
}

.drift-1 {
  animation-name: backdrop-drift-1;
}

.drift-2 {
  animation-name: backdrop-drift-2;
}

@keyframes backdrop-drift-0 {
  from {
    transform: translate(0, 0) scale(1);
  }
  to {
    transform: translate(4rem, 3rem) scale(1.08);
  }
}

@keyframes backdrop-drift-1 {
  from {
    transform: translate(0, 0) scale(1.05);
  }
  to {
    transform: translate(-5rem, 2rem) scale(0.95);
  }
}

@keyframes backdrop-drift-2 {
  from {
    transform: translate(0, 0) scale(0.97);
  }
  to {
    transform: translate(3rem, -4rem) scale(1.05);
  }
}

@media (prefers-reduced-motion: reduce) {
  .blob {
    animation: none;
  }
}
</style>
