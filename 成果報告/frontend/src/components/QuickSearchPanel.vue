<template>
  <section class="card qs-panel">
    <div class="qs-row">
      <label class="qs-label">{{ t('quickSearch.dateRange') }}</label>
      <input v-model="startDate" type="date" class="input sm-w" :min="effectiveMinDate" />
      <span class="qs-tilde">～</span>
      <input v-model="endDate" type="date" class="input sm-w" :min="startDate || effectiveMinDate" />
      <label class="qs-label">{{ t('quickSearch.period') }}</label>
      <select v-model="periodPreset" class="select sm-w">
        <option value="morning">{{ t('quickSearch.morning') }}</option>
        <option value="afternoon">{{ t('quickSearch.afternoon') }}</option>
        <option value="evening">{{ t('quickSearch.evening') }}</option>
        <option value="allday">{{ t('quickSearch.allday') }}</option>
      </select>
    </div>

    <div class="qs-row">
      <label class="qs-label">{{ t('quickSearch.findEvent') }}</label>
      <input v-model="keyword" type="text" class="input kw-input" :placeholder="t('quickSearch.keywordPlaceholder')" />
    </div>

    <div v-if="keyword.trim()" class="qs-results">
      <div class="res-head">{{ t('quickSearch.searchResults', { count: matchedBookings.length }) }}</div>
      <div v-if="matchedBookings.length === 0" class="empty-msg">{{ t('quickSearch.emptyEvent', { keyword }) }}</div>
      <div v-for="bk in matchedBookings" :key="bk.bookingId" class="hit-item">
        <span>{{ bk.date }}</span>
        <span>{{ pad2(bk.startHour) }}:00-{{ pad2(bk.endHour) }}:00</span>
        <strong>{{ bk.title }}</strong>
        <span class="muted">{{ roomName(bk.roomId) }} · {{ bk.unit }}</span>
      </div>
    </div>

    <div v-else class="qs-results">
      <div class="res-head">{{ t('quickSearch.freeResults', { start: startDate, end: endDate }) }}</div>
      <div v-for="day in availableResults" :key="day.date" class="day-row">
        <div class="day-col">{{ day.date.slice(5) }}</div>
        <div class="rooms-col">
          <button
            v-for="item in day.freeRooms"
            :key="item.roomId"
            class="btn sm"
            @click="$emit('select-slot', { roomId: item.roomId, date: day.date, startHour: rangeHours.start, endHour: rangeHours.end, subRooms: [] })"
          >
            {{ t('quickSearch.canApply', { name: item.name }) }}
          </button>
          <span v-if="day.freeRooms.length === 0" class="muted">{{ t('quickSearch.noFullSlot') }}</span>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { addDaysLocal, getTodayStr } from '../utils/date'
import { useAuth } from '../composables/useAuth'
import { useI18n } from '../composables/useI18n'

const { t } = useI18n()

const props = defineProps({
  rooms: { type: Array, required: true },
  bookings: { type: Array, required: true },
  closedPeriods: { type: Array, default: () => [] },
  earliestDate: { type: String, default: () => getTodayStr() }
})

defineEmits(['select-slot'])

const { isScheduler: isStaffMode } = useAuth()
const effectiveMinDate = computed(() => (isStaffMode.value ? getTodayStr() : props.earliestDate))

const startDate = ref(effectiveMinDate.value)
const endDate = ref(addDaysLocal(effectiveMinDate.value, 4))

watch(effectiveMinDate, (minDate) => {
  if (startDate.value < minDate) startDate.value = minDate
  if (endDate.value < startDate.value) endDate.value = addDaysLocal(startDate.value, 4)
})
const periodPreset = ref('morning')
const keyword = ref('')

const rangeHours = computed(() => {
  const map = {
    morning: { start: 8, end: 12 },
    afternoon: { start: 13, end: 17 },
    evening: { start: 17, end: 21 },
    allday: { start: 7, end: 24 }
  }
  return map[periodPreset.value]
})

const matchedBookings = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  if (!kw) return []
  return props.bookings.filter((b) =>
    b.title.toLowerCase().includes(kw) || b.unit.toLowerCase().includes(kw)
  )
})

function isClosedAtRange(roomId, dateStr, startHour, endHour) {
  return (props.closedPeriods || []).some((c) =>
    (c.roomId === '*' || c.roomId === roomId) &&
    dateStr >= String(c.startDate).slice(0, 10) &&
    dateStr <= String(c.endDate).slice(0, 10) &&
    Number(c.startHour) < endHour &&
    Number(c.endHour) > startHour
  )
}

function getOpenSubRooms(room) {
  try {
    return JSON.parse(room.subRoomsJson || '[]').filter((s) => s.open)
  } catch {
    return []
  }
}

const availableResults = computed(() => {
  const res = []
  const openRooms = isStaffMode.value ? props.rooms : props.rooms.filter((r) => r.allowOnline)

  for (let idx = 0; idx < 14; idx++) {
    const ds = addDaysLocal(startDate.value, idx)
    if (ds > endDate.value) break
    const freeRooms = openRooms.filter((r) => {
      if (isClosedAtRange(r.roomId, ds, rangeHours.value.start, rangeHours.value.end)) {
        return false
      }
      const hits = props.bookings.filter((b) =>
        b.roomId === r.roomId &&
        b.date === ds &&
        b.status !== 'CANCELLED' &&
        b.status !== 'REJECTED' &&
        b.startHour < rangeHours.value.end &&
        b.endHour > rangeHours.value.start
      )
      if (!r.hasSubRooms) return hits.length === 0
      const openSubs = getOpenSubRooms(r)
      if (openSubs.length === 0) return hits.length === 0
      const occSet = new Set()
      let hasWholeRoom = false
      hits.forEach((b) => {
        if (!b.subRooms || b.subRooms.length === 0) hasWholeRoom = true
        else b.subRooms.forEach((id) => occSet.add(id))
      })
      if (hasWholeRoom) return false
      return openSubs.some((s) => !occSet.has(s.id))
    })
    res.push({ date: ds, freeRooms })
  }
  return res
})

function roomName(roomId) {
  return props.rooms.find((r) => r.roomId === roomId)?.name || roomId
}

function pad2(n) {
  return String(n).padStart(2, '0')
}
</script>

<style scoped>
.qs-panel {
  margin-bottom: 16px;
}
.qs-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}
.qs-label {
  font-size: 13px;
  font-weight: 700;
  color: var(--accent);
}
.sm-w {
  width: auto;
}
.kw-input {
  flex: 1;
  min-width: 220px;
}
.qs-results {
  border-top: 1px solid var(--line);
  padding-top: 12px;
  margin-top: 8px;
}
.res-head {
  font-size: 13px;
  font-weight: 700;
  color: var(--ink-soft);
  margin-bottom: 8px;
}
.day-row {
  display: flex;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px dashed var(--line);
  align-items: center;
}
.day-col {
  width: 64px;
  font-weight: 700;
  color: var(--accent);
}
.rooms-col {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.hit-item {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding: 6px 0;
  border-bottom: 1px dashed var(--line);
  font-size: 13.5px;
}
.muted, .empty-msg {
  color: var(--ink-soft);
  font-size: 13px;
}
@media (max-width: 768px) {
  .qs-row {
    display: grid;
    grid-template-columns: 1fr;
    gap: 8px;
  }
  .qs-tilde {
    display: none;
  }
  .sm-w, .kw-input {
    width: 100%;
    min-width: 0;
  }
  .day-row {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
  }
  .rooms-col {
    display: grid;
    grid-template-columns: 1fr;
    gap: 6px;
  }
  .rooms-col .btn {
    width: 100%;
    min-height: 40px;
    justify-content: center;
  }
}
</style>
