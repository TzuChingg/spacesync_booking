<template>
  <section class="card">
    <div class="room-tabs">
      <button
        v-for="r in rooms"
        :key="r.roomId"
        class="chip"
        :class="{ active: r.roomId === activeRoomId }"
        @click="selectRoom(r.roomId)"
      >
        {{ r.name }}
      </button>
    </div>

    <div v-if="activeRoom?.hasSubRooms" class="sub-filter">
      <span class="sub-flab">{{ t('week.allSub') }}：</span>
      <button class="chip sm-chip" :class="{ active: activeSubRoomId === null }" @click="activeSubRoomId = null">{{ t('week.allSub') }}</button>
      <button
        v-for="sub in parsedSubRooms"
        :key="sub.id"
        class="chip sm-chip"
        :class="{ active: activeSubRoomId === sub.id }"
        @click="activeSubRoomId = sub.id"
      >
        {{ sub.label }}
      </button>
    </div>

    <div class="week-nav">
      <button class="btn secondary sm" :disabled="anchorDate <= todayStr" @click="shiftWeek(-7)">{{ t('common.prev7') }}</button>
      <span class="week-label">{{ weekDays[0].date }} ～ {{ weekDays[6].date }}</span>
      <button class="btn secondary sm" @click="resetToThisWeek">{{ t('common.thisWeek') }}</button>
      <button class="btn secondary sm" @click="shiftWeek(7)">{{ t('common.next7') }}</button>
    </div>

    <div class="week-wrap">
      <table class="week-table">
        <thead>
          <tr>
            <th class="hour-hd">{{ t('week.timeCol') }}</th>
            <th v-for="day in weekDays" :key="day.date" :class="{ weekend: day.isWeekend }">
              {{ day.date.slice(5) }} ({{ day.weekdayLabel }})
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="h in hours" :key="h">
            <td class="hour-hd">{{ pad2(h) }}:00</td>
            <template v-for="day in weekDays" :key="day.date + '-' + h">
              <template v-if="cellInfo(day.date, h).render">
                <td
                  v-if="cellInfo(day.date, h).booking"
                  :rowspan="cellInfo(day.date, h).rowspan"
                  class="week-cell bk-merged"
                  :class="{
                    'pending-stripe': cellInfo(day.date, h).hasPending || cellInfo(day.date, h).booking.status === 'PENDING',
                    'bk-approved': !(cellInfo(day.date, h).hasPending || cellInfo(day.date, h).booking.status === 'PENDING') && !cellInfo(day.date, h).hasMine && activeRoom?.restrictedUnit !== 'SP_ONLY',
                    'sp-cell': activeRoom?.restrictedUnit === 'SP_ONLY' && !cellInfo(day.date, h).hasMine && !(cellInfo(day.date, h).hasPending || cellInfo(day.date, h).booking.status === 'PENDING'),
                    'my-cell': cellInfo(day.date, h).hasMine
                  }"
                  @click="$emit('view-booking', cellInfo(day.date, h).booking)"
                >
                  <div class="wk-title">
                    <template v-if="activeRoom?.hasSubRooms && cellInfo(day.date, h).overlapCount > 1">{{ t('timeline.multiFull') }}</template>
                    <template v-else>{{ cellInfo(day.date, h).booking.title }}</template>
                    <span v-if="cellInfo(day.date, h).booking.status === 'PENDING'">{{ t('timeline.pendingTag') }}</span>
                  </div>
                  <div class="wk-meta">
                    {{ cellInfo(day.date, h).booking.unit }} · {{ cellInfo(day.date, h).booking.borrowerName }}
                  </div>
                </td>
                <td
                  v-else
                  class="week-cell"
                  :class="((isStaffMode || activeRoom?.allowOnline) && (isStaffMode || day.date >= earliestDate) && !closedReasonAt(activeRoomId, day.date, h)) ? 'slot-open' : 'slot-closed'"
                  :title="closedReasonAt(activeRoomId, day.date, h) ? t('week.closedTooltip', { reason: closedReasonAt(activeRoomId, day.date, h) }) : (!isStaffMode && day.date < earliestDate ? t('week.leadTooltip', { days: minLeadWorkdays }) : '')"
                  @click="handleEmptyClick(day.date, h)"
                >
                  <span v-if="closedReasonAt(activeRoomId, day.date, h)" class="closed-mini">{{ t('week.closedMini') }}</span>
                </td>
              </template>
            </template>
          </tr>
        </tbody>
      </table>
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
  selectedDate: { type: String, required: true },
  earliestDate: { type: String, default: () => getTodayStr() },
  minLeadWorkdays: { type: Number, default: 0 }
})

const emit = defineEmits(['select-slot', 'view-booking'])

const hours = Array.from({ length: 17 }, (_, i) => i + 7)
const todayStr = getTodayStr()
const activeRoomId = ref(props.rooms[0]?.roomId || '')
const activeSubRoomId = ref(null)
const anchorDate = ref(props.selectedDate >= todayStr ? props.selectedDate : todayStr)

watch(() => props.rooms, (list) => {
  if (!activeRoomId.value && list.length > 0) activeRoomId.value = list[0].roomId
})

const activeRoom = computed(() => props.rooms.find((r) => r.roomId === activeRoomId.value))
const parsedSubRooms = computed(() => {
  try { return JSON.parse(activeRoom.value?.subRoomsJson || '[]') } catch { return [] }
})

const weekdayNames = computed(() => t('common.weekdays'))

const weekDays = computed(() => {
  const base = anchorDate.value >= todayStr ? anchorDate.value : todayStr
  return Array.from({ length: 7 }, (_, i) => {
    const ds = addDaysLocal(base, i)
    const wd = new Date(ds + 'T00:00:00').getDay()
    return {
      date: ds,
      weekdayLabel: weekdayNames.value[wd],
      isWeekend: wd === 0 || wd === 6
    }
  })
})

function selectRoom(roomId) {
  activeRoomId.value = roomId
  activeSubRoomId.value = null
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

function shiftWeek(days) {
  const next = addDaysLocal(anchorDate.value, days)
  anchorDate.value = next < todayStr ? todayStr : next
}

function resetToThisWeek() {
  anchorDate.value = todayStr
}

function dayBookings(dateStr) {
  return props.bookings.filter((b) => {
    if (b.roomId !== activeRoomId.value || b.date !== dateStr) return false
    if (activeSubRoomId.value !== null && Array.isArray(b.subRooms) && b.subRooms.length > 0) {
      return b.subRooms.includes(activeSubRoomId.value)
    }
    return true
  })
}

function cellInfo(dateStr, hour) {
  const list = dayBookings(dateStr)
  const matches = list.filter((b) => b.startHour <= hour && b.endHour > hour)
  if (matches.length === 0) return { render: true, booking: null, rowspan: 1, overlapCount: 0, hasPending: false, hasMine: false }

  const prevMatches = hour > 7 ? list.filter((b) => b.startHour <= hour - 1 && b.endHour > hour - 1) : []
  const sameSet =
    prevMatches.length === matches.length &&
    matches.every((m, idx) => prevMatches[idx]?.bookingId === m.bookingId)
  if (sameSet) {
    return { render: false, booking: null, rowspan: 1, overlapCount: 0, hasPending: false, hasMine: false }
  }

  let nextChange = 24
  matches.forEach((m) => {
    if (m.endHour > hour && m.endHour < nextChange) nextChange = m.endHour
  })
  list.forEach((b) => {
    if (b.startHour > hour && b.startHour < nextChange) nextChange = b.startHour
  })
  const pendingMatch = matches.find((m) => m.status === 'PENDING')
  const myMatch = matches.find((m) => myBookingIds.value.has(m.bookingId))
  const displayBooking = myMatch || pendingMatch || matches[0]
  return {
    render: true,
    booking: displayBooking,
    rowspan: Math.max(1, nextChange - hour),
    overlapCount: matches.length,
    hasPending: matches.some((m) => m.status === 'PENDING'),
    hasMine: matches.some((m) => myBookingIds.value.has(m.bookingId))
  }
}

function closedReasonAt(roomId, dateStr, hour) {
  const hit = (props.closedPeriods || []).find((c) =>
    (c.roomId === '*' || c.roomId === roomId) &&
    dateStr >= String(c.startDate).slice(0, 10) &&
    dateStr <= String(c.endDate).slice(0, 10) &&
    Number(c.startHour) <= hour &&
    Number(c.endHour) > hour
  )
  return hit ? (hit.reason || t('week.closedMini')) : ''
}

const { isScheduler: isStaffMode, myBookingIds } = useAuth()

function handleEmptyClick(dateStr, hour) {
  if (!(isStaffMode.value || activeRoom.value?.allowOnline)) return
  if (!isStaffMode.value && dateStr < props.earliestDate) return
  if (closedReasonAt(activeRoomId.value, dateStr, hour)) return
  emit('select-slot', {
    roomId: activeRoomId.value,
    date: dateStr,
    startHour: hour,
    endHour: Math.min(24, hour + 2),
    subRooms: activeSubRoomId.value ? [activeSubRoomId.value] : []
  })
}
</script>

<style scoped>
.room-tabs, .sub-filter {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}
.sub-flab {
  font-size: 13px;
  color: var(--ink-soft);
  font-weight: 700;
}
.sm-chip {
  padding: 4px 10px;
  font-size: 12px;
}
.week-nav {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 12px;
}
.week-label {
  font-weight: 700;
  color: var(--accent);
}
.week-wrap {
  overflow-x: auto;
  border: 1px solid var(--line);
  border-radius: 8px;
}
.week-table {
  width: 100%;
  min-width: 780px;
  border-collapse: separate;
  border-spacing: 0;
  table-layout: fixed;
}
th, td {
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  padding: 5px;
  text-align: center;
  font-size: 12.5px;
}
thead th {
  background: var(--surface-elevated);
  color: var(--ink);
}
thead th.weekend {
  color: var(--danger);
}
.hour-hd {
  position: sticky;
  left: 0;
  z-index: 2;
  width: 72px;
  background: var(--surface-elevated);
  color: var(--accent);
  font-weight: 700;
  box-shadow: 2px 0 6px rgba(0, 0, 0, 0.25);
}
thead th.hour-hd {
  z-index: 3;
}
.week-cell {
  height: 34px;
}
.slot-open {
  cursor: pointer;
  background: var(--bg);
}
.slot-open:hover {
  background: rgba(255, 204, 113, 0.18);
}
.slot-closed {
  background: repeating-linear-gradient(
    -45deg,
    var(--disabled-bg),
    var(--disabled-bg) 5px,
    var(--disabled-stripe) 5px,
    var(--disabled-stripe) 7px
  );
  cursor: not-allowed;
}
.bk-merged {
  cursor: pointer;
  vertical-align: middle;
}
.bk-approved {
  background: var(--booked-bg);
  color: var(--booked-ink);
}
.bk-merged.sp-cell {
  background: var(--sp-bg);
  color: var(--sp-ink);
}
.bk-merged.my-cell:not(.pending-stripe) {
  background: var(--my-bg);
  color: var(--my-ink);
}
.bk-merged.my-cell.pending-stripe {
  box-shadow: inset 4px 0 0 var(--my-line);
}
.multi-badge {
  display: inline-block;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 800;
  padding: 0 5px;
  border-radius: 4px;
  margin-right: 4px;
}
.wk-title {
  font-size: 12px;
  font-weight: 700;
}
.wk-meta {
  font-size: 11px;
  opacity: 0.85;
}
.closed-mini {
  font-size: 10px;
  color: var(--danger);
  font-weight: 700;
}
</style>
