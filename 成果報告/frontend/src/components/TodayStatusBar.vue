<template>
  <section class="card today-box">
    <div class="today-head" @click="expanded = !expanded">
      <div class="today-title">
        <strong>{{ t('today.title', { date: todayStr }) }}</strong>
        <span class="badge ok" v-if="activeCount > 0">{{ t('today.activeCount', { count: activeCount }) }}</span>
        <span class="muted">{{ t('today.totalCount', { count: todayBookings.length }) }}</span>
      </div>
      <button class="btn secondary sm">{{ expanded ? t('today.collapse') : t('today.expand') }}</button>
    </div>

    <div v-if="expanded" class="today-list">
      <div v-if="todayBookings.length === 0" class="muted">{{ t('today.empty') }}</div>
      <div
        v-for="bk in todayBookings"
        :key="bk.bookingId"
        class="today-item"
        :class="{ 'is-past': bk.endHour <= currentHour }"
        @click="$emit('view-booking', bk)"
      >
        <span class="badge" :class="badgeClass(bk)">{{ badgeText(bk) }}</span>
        <span class="t-time">{{ pad2(bk.startHour) }}:00-{{ pad2(bk.endHour) }}:00</span>
        <span class="t-room">{{ roomName(bk.roomId) }}</span>
        <strong class="t-title">{{ bk.title }}</strong>
        <span class="muted">{{ bk.unit }}</span>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { getTodayStr } from '../utils/date'
import { useI18n } from '../composables/useI18n'

const { t } = useI18n()

const props = defineProps({
  rooms: { type: Array, required: true },
  bookings: { type: Array, required: true }
})

defineEmits(['view-booking'])

const expanded = ref(false)
const todayStr = getTodayStr()
const currentHour = new Date().getHours()

const todayBookings = computed(() =>
  props.bookings
    .filter((b) => b.date === todayStr)
    .sort((a, b) => a.startHour - b.startHour)
)

const activeCount = computed(() =>
  todayBookings.value.filter((b) => b.startHour <= currentHour && b.endHour > currentHour && b.status === 'APPROVED').length
)

function pad2(n) {
  return String(n).padStart(2, '0')
}

function roomName(roomId) {
  return props.rooms.find((r) => r.roomId === roomId)?.name || roomId
}

function badgeText(bk) {
  if (bk.status === 'PENDING') return t('today.pending')
  if (bk.startHour <= currentHour && bk.endHour > currentHour) return t('today.active')
  if (bk.endHour <= currentHour) return t('today.ended')
  return t('today.upcoming')
}

function badgeClass(bk) {
  if (bk.status === 'PENDING') return 'warn'
  if (bk.startHour <= currentHour && bk.endHour > currentHour) return 'ok'
  return 'danger'
}
</script>

<style scoped>
.today-box {
  margin-bottom: 14px;
  padding: 12px 16px;
}
.today-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  cursor: pointer;
}
.today-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.today-list {
  margin-top: 10px;
  border-top: 1px solid var(--line);
  padding-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.today-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--bg);
  cursor: pointer;
  font-size: 13px;
}
.today-item:hover {
  background: var(--surface-elevated);
}
.today-item.is-past {
  opacity: 0.55;
}
.t-time {
  color: var(--accent);
  font-weight: 700;
}
.t-room {
  color: var(--ink-soft);
}
.muted {
  color: var(--ink-soft);
  font-size: 12.5px;
}
</style>
