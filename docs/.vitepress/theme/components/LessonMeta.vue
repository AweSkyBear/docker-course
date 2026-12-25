<script setup lang="ts">
// Injected above every lesson (layout slot `doc-before`).
import { computed } from 'vue'
import { useProgress } from '../progress'
import { levels } from '../../course'

const { current, isDone } = useProgress()
const info = computed(() => {
  const c = current.value
  if (!c) return undefined
  const idx = c.module.lessons.indexOf(c.lesson)
  const level = levels.find((l) => l.id === c.module.level)!
  return {
    level: `${level.icon} ${level.label}`,
    module: `Module ${c.module.id} · ${c.module.title}`,
    pos: `${idx + 1} of ${c.module.lessons.length}`,
    minutes: c.lesson.minutes,
    done: isDone(c.path),
  }
})
</script>

<template>
  <div v-if="info" class="lm">
    <span>{{ info.level }}</span>
    <span class="mod">{{ info.module }}</span>
    <span>Lesson {{ info.pos }}</span>
    <span>⏱ ~{{ info.minutes }} min</span>
    <span v-if="info.done" class="done">✔ Completed</span>
  </div>
</template>

<style scoped>
.lm {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  font-size: 13px;
  color: var(--vp-c-text-2);
  margin-bottom: 18px;
}
.mod {
  color: var(--vp-c-brand-1);
  font-weight: 600;
}
.done {
  color: var(--vp-c-success-1);
  font-weight: 600;
}
</style>
