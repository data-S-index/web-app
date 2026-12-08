<script setup lang="ts">
interface GradientBlobsProps {
  class?: string;
}

const props = defineProps<GradientBlobsProps>();
</script>

<template>
  <div
    aria-hidden="true"
    :class="cn('pointer-events-none overflow-hidden', props.class)"
  >
    <div class="blob blob-1" />
    <div class="blob blob-2" />
    <div class="blob blob-3" />
  </div>
</template>

<style scoped>
.blob {
  position: absolute;
  border-radius: 9999px;
  filter: blur(100px);
  opacity: 0.35;
  will-change: transform;
}

.blob-1 {
  top: -10rem;
  left: -10rem;
  width: 40rem;
  height: 40rem;
  background: #6ee7b7; /* emerald-300 */
  animation: drift-1 32s ease-in-out infinite alternate;
}

.blob-2 {
  top: 5rem;
  right: -12rem;
  width: 36rem;
  height: 36rem;
  background: #67e8f9; /* cyan-300 */
  animation: drift-2 38s ease-in-out infinite alternate;
}

.blob-3 {
  top: 30rem;
  left: 30%;
  width: 32rem;
  height: 32rem;
  background: #5eead4; /* teal-300 */
  opacity: 0.25;
  animation: drift-3 44s ease-in-out infinite alternate;
}

@keyframes drift-1 {
  0% {
    transform: translate(0, 0) scale(1);
  }
  50% {
    transform: translate(12rem, 6rem) scale(1.1);
  }
  100% {
    transform: translate(4rem, 14rem) scale(0.95);
  }
}

@keyframes drift-2 {
  0% {
    transform: translate(0, 0) scale(1);
  }
  50% {
    transform: translate(-14rem, 8rem) scale(0.9);
  }
  100% {
    transform: translate(-6rem, -4rem) scale(1.1);
  }
}

@keyframes drift-3 {
  0% {
    transform: translate(0, 0) scale(1);
  }
  50% {
    transform: translate(10rem, -8rem) scale(1.15);
  }
  100% {
    transform: translate(-10rem, 4rem) scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .blob {
    animation: none;
  }
}
</style>
