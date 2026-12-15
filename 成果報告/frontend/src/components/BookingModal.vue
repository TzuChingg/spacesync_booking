<template>
  <div
    class="modal fade show d-block"
    tabindex="-1"
    role="dialog"
    aria-modal="true"
    style="background: rgba(0, 0, 0, 0.65); z-index: 1050;"
    @click.self="onBackdropClick"
  >
    <LoadingSpinner v-if="submitting" modal :text="t('booking.submittingModal')" />
    <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable modal-fullscreen-sm-down">
      <div class="modal-content booking-bs-modal">
        <div class="modal-head">
          <div>
            <span v-if="isStaffMode" class="badge ok" style="margin-bottom: 6px; display: inline-block;">
              {{ t('booking.adminDirectBadge') }}
            </span>
            <h2>{{ t('booking.modalTitle') }}</h2>
          </div>
          <button class="btn secondary sm" :disabled="submitting" @click="$emit('close')">✕</button>
        </div>

        <div v-if="doneResult" class="done-box">
          <div class="badge ok">{{ doneResult.isDirect ? t('booking.doneBadgeDirect') : t('booking.doneBadge') }}</div>
          <div class="apply-id">{{ doneResult.applyId }}</div>
          <p>{{ doneResult.isDirect ? t('booking.doneDescDirect') : t('booking.doneDesc') }}</p>
          <div v-if="doneResult.keyRequired" class="key-alert">
            {{ t('booking.keyAlertDone') }}
          </div>
          <button class="btn" style="margin-top: 14px" @click="$emit('close')">{{ t('booking.doneClose') }}</button>
        </div>

        <form v-else class="booking-form-wrap" @submit.prevent="submit">
        <div class="form-grid">
          <div class="fld">
            <label>{{ t('booking.space') }}</label>
            <select v-model="form.roomId" class="select" required>
              <option v-for="r in availableRooms" :key="r.roomId" :value="r.roomId">{{ r.name }}</option>
            </select>
          </div>
          <div class="fld">
            <label>{{ t('booking.date') }} <span v-if="!isStaffMode" class="lead-hint">{{ t('booking.earliestHint', { date: earliestDate }) }}</span></label>
            <input v-model="form.date" type="date" class="input" :min="effectiveMinDate" required />
          </div>
        </div>

        <div v-if="isTooSoon" class="err-box">
          {{ t('booking.tooSoonErr', { days: minLeadWorkdays, date: earliestDate, ext: contactExt ? '（' + contactExt + '）' : '' }) }}
        </div>

        <!-- 快捷時段預設 -->
        <div class="preset-row">
          <span class="preset-lab">{{ t('booking.presets') }}</span>
          <button type="button" class="btn secondary sm" @click="applyPreset(8, 12)">{{ t('booking.presetMorning') }}</button>
          <button type="button" class="btn secondary sm" @click="applyPreset(13, 17)">{{ t('booking.presetAfternoon') }}</button>
          <button type="button" class="btn secondary sm" @click="applyPreset(17, 21)">{{ t('booking.presetEvening') }}</button>
        </div>

        <div class="form-grid">
          <div class="fld">
            <label>{{ t('booking.startTime') }}</label>
            <select v-model.number="form.startHour" class="select">
              <option v-for="h in startHours" :key="h" :value="h">{{ pad2(h) }}:00</option>
            </select>
          </div>
          <div class="fld">
            <label>{{ t('booking.endTime') }}</label>
            <select v-model.number="form.endHour" class="select">
              <option v-for="h in endHours" :key="h" :value="h">{{ pad2(h) }}:00</option>
            </select>
          </div>
        </div>

        <!-- OSCE 子空間多選 + 衝突即時標示 -->
        <div v-if="selectedRoom?.hasSubRooms" class="subroom-box">
          <div class="sub-head">
            <span class="sub-label">{{ t('booking.subLabel') }}</span>
            <div class="sub-actions">
              <button type="button" class="btn secondary sm" @click="selectAllAvailableSubs">{{ t('booking.selectAllSub') }}</button>
              <button type="button" class="btn secondary sm" @click="form.subRooms = []">{{ t('common.clear') }}</button>
            </div>
          </div>
          <div class="sub-grid">
            <button
              v-for="sub in selectableSubRooms"
              :key="sub.id"
              type="button"
              class="chip"
              :class="{ active: form.subRooms.includes(sub.id) }"
              :disabled="isSubOccupied(sub.id)"
              @click="toggleSub(sub.id)"
            >
              {{ sub.label || (t('detail.subPrefix') + pad2(sub.id)) }}
              <template v-if="!sub.open">{{ t('admin.subOfflineTag') }}</template>
              <template v-if="isSubOccupied(sub.id)">{{ t('booking.occupiedTag') }}</template>
            </button>
          </div>
        </div>

        <div v-if="closedConflict" class="err-box">
          {{ t('booking.closedErr', { reason: closedConflict.reason || t('booking.closedDefault') }) }}
        </div>

        <div v-if="hasRoomConflict" class="err-box">
          {{ t('booking.conflictErr') }}
        </div>

        <div v-if="showKeyAlert" class="key-alert">
          <div>{{ t('booking.keyAlertForm') }}</div>
          <label class="key-confirm-lbl">
            <input v-model="keyConfirmed" type="checkbox" />
            <span>{{ t('booking.keyConfirm') }}</span>
          </label>
        </div>

        <div class="fld" style="margin-bottom: 10px">
          <label>{{ t('booking.empIdLabel') }} <span class="lead-hint">{{ t('booking.empIdHint') }}</span></label>
          <div class="email-lookup-row">
            <input
              v-model="form.empId"
              type="text"
              class="input"
              required
              :readonly="!isStaffMode"
              :placeholder="t('booking.empIdPlaceholder')"
              @blur="onEmpIdBlur"
            />
            <button
              type="button"
              class="btn secondary sm"
              :disabled="lookingUp || !form.empId.trim()"
              @click="lookupProfile(true)"
            >
              {{ lookingUp ? t('booking.lookingUp') : t('booking.lookupBtn') }}
            </button>
            <button
              v-if="isStaffMode && (hasSavedEmpId || form.empId)"
              type="button"
              class="btn secondary sm"
              :disabled="lookingUp"
              @click="clearSavedEmpId"
            >
              {{ t('common.clearSaved') }}
            </button>
          </div>
          <div v-if="staffInfo" class="staff-verified">
            {{ t('booking.verifiedPrefix') }}<strong>{{ staffInfo.name }}</strong>（{{ staffInfo.empId }}<template v-if="staffInfo.unit"> · {{ staffInfo.unit }}</template>）
            <span v-if="lookupMsg">· {{ lookupMsg }}</span>
          </div>
        </div>

        <div class="form-grid">
          <div class="fld">
            <label>{{ t('booking.titleLabel') }}</label>
            <input v-model="form.title" type="text" class="input" required :placeholder="t('booking.titlePlaceholder')" />
          </div>
          <div class="fld">
            <label>{{ t('booking.unitLabel') }}</label>
            <input v-model="form.unit" type="text" class="input" required :placeholder="t('booking.unitPlaceholder')" />
          </div>
          <div class="fld">
            <label>{{ t('booking.phoneLabel') }}</label>
            <input v-model="form.phone" type="text" class="input" required :placeholder="t('booking.phonePlaceholder')" />
          </div>
        </div>

        <div class="fld">
          <label>{{ t('booking.noteLabel') }}</label>
          <textarea v-model="form.note" class="textarea" rows="2"></textarea>
        </div>

        <div v-if="errorMsg" class="err-box">{{ errorMsg }}</div>

        <div class="modal-actions sticky-bottom">
          <button type="button" class="btn secondary" :disabled="submitting" @click="$emit('close')">{{ t('common.cancel') }}</button>
          <button type="submit" class="btn" :disabled="submitting || isTooSoon || Boolean(closedConflict) || hasRoomConflict || (showKeyAlert && !keyConfirmed)">
            {{ submitting ? t('booking.submitting') : t('booking.submit') }}
          </button>
        </div>
      </form>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { gasPost } from '../services/api'
import { addDaysLocal, getTodayStr } from '../utils/date'
import LoadingSpinner from './LoadingSpinner.vue'
import { useAuth } from '../composables/useAuth'
import { useI18n } from '../composables/useI18n'

const { t } = useI18n()
const { token: adminToken, user: adminUser, isScheduler: isStaffMode, refreshMyBookingIds } = useAuth()

const props = defineProps({
  rooms: { type: Array, required: true },
  bookings: { type: Array, default: () => [] },
  holidays: { type: Array, default: () => [] },
  closedPeriods: { type: Array, default: () => [] },
  minLeadWorkdays: { type: Number, default: 0 },
  contactExt: { type: String, default: '' },
  initialSlot: { type: Object, default: () => ({}) }
})

const emit = defineEmits(['close', 'submitted'])

const availableRooms = computed(() =>
  isStaffMode.value ? props.rooms : props.rooms.filter((r) => r.allowOnline)
)
const startHours = Array.from({ length: 17 }, (_, i) => i + 7)
const endHours = computed(() => Array.from({ length: 24 - form.startHour }, (_, i) => form.startHour + i + 1))

const holMap = computed(() => {
  const m = {}
  props.holidays.forEach((h) => { m[String(h.date).slice(0, 10)] = h.isHoliday === true || String(h.isHoliday).toUpperCase() === 'TRUE' })
  return m
})

const earliestDate = computed(() => {
  const todayStr = getTodayStr()
  return props.minLeadWorkdays <= 0 ? todayStr : addDaysLocal(todayStr, props.minLeadWorkdays)
})
const effectiveMinDate = computed(() => (isStaffMode.value ? getTodayStr() : earliestDate.value))

const SAVED_EMPID_KEY = 'ss_saved_empId'
const hasSavedEmpId = ref(Boolean(localStorage.getItem(SAVED_EMPID_KEY)))

const form = reactive({
  roomId: props.initialSlot.roomId || availableRooms.value[0]?.roomId || '',
  date: props.initialSlot.date && props.initialSlot.date >= effectiveMinDate.value ? props.initialSlot.date : effectiveMinDate.value,
  startHour: props.initialSlot.startHour || 9,
  endHour: props.initialSlot.endHour || 11,
  subRooms: [...(props.initialSlot.subRooms || [])],
  title: props.initialSlot.title || '',
  unit: props.initialSlot.unit || '',
  empId: props.initialSlot.empId || adminUser.value?.empId || localStorage.getItem(SAVED_EMPID_KEY) || '',
  phone: props.initialSlot.phone || '',
  note: ''
})

const lookingUp = ref(false)
const staffInfo = ref(null)
const lookupMsg = ref('')
const keyConfirmed = ref(false)

watch(() => form.startHour, (sh) => {
  if (form.endHour <= sh) form.endHour = Math.min(24, sh + 1)
})

watch(() => form.roomId, () => {
  form.subRooms = []
})

watch(() => form.empId, (val) => {
  if (staffInfo.value && staffInfo.value.empId && val.trim().toUpperCase() !== String(staffInfo.value.empId).toUpperCase()) {
    staffInfo.value = null
    lookupMsg.value = ''
  }
})

const submitting = ref(false)
const errorMsg = ref('')
const doneResult = ref(null)

const selectedRoom = computed(() => props.rooms.find((r) => r.roomId === form.roomId))
const parsedSubRooms = computed(() => {
  try { return JSON.parse(selectedRoom.value?.subRoomsJson || '[]') } catch { return [] }
})

const selectableSubRooms = computed(() =>
  isStaffMode.value ? parsedSubRooms.value : parsedSubRooms.value.filter((s) => s.open)
)

const isTooSoon = computed(() => !isStaffMode.value && Boolean(form.date && form.date < earliestDate.value))

const showKeyAlert = computed(() => {
  if (!form.date) return false
  const day = new Date(form.date + 'T00:00:00').getDay()
  return day === 0 || day === 6 || Boolean(holMap.value[form.date]) || form.startHour === 7 || form.endHour > 17
})

const occupiedSubIds = computed(() => {
  if (!selectedRoom.value?.hasSubRooms) return new Set()
  const ids = new Set()
  props.bookings.forEach((b) => {
    if (
      b.roomId === form.roomId &&
      b.date === form.date &&
      b.status !== 'CANCELLED' &&
      b.status !== 'REJECTED' &&
      b.startHour < form.endHour &&
      b.endHour > form.startHour
    ) {
      ;(b.subRooms || []).forEach((id) => ids.add(id))
    }
  })
  return ids
})

const closedConflict = computed(() => {
  if (!form.roomId || !form.date) return null
  return (props.closedPeriods || []).find((c) =>
    (c.roomId === '*' || c.roomId === form.roomId) &&
    form.date >= String(c.startDate).slice(0, 10) &&
    form.date <= String(c.endDate).slice(0, 10) &&
    Number(c.startHour) < form.endHour &&
    Number(c.endHour) > form.startHour
  ) || null
})

const hasRoomConflict = computed(() => {
  if (!form.roomId || !form.date || selectedRoom.value?.hasSubRooms) return false
  return props.bookings.some((b) =>
    b.roomId === form.roomId &&
    b.date === form.date &&
    b.status !== 'CANCELLED' &&
    b.status !== 'REJECTED' &&
    b.startHour < form.endHour &&
    b.endHour > form.startHour
  )
})

watch([() => form.date, () => form.startHour, () => form.endHour, showKeyAlert], () => {
  keyConfirmed.value = false
})

watch(occupiedSubIds, (occ) => {
  if (form.subRooms.length > 0) {
    form.subRooms = form.subRooms.filter((id) => !occ.has(id))
  }
}, { immediate: true })

function isSubOccupied(id) {
  return occupiedSubIds.value.has(id)
}

function selectAllAvailableSubs() {
  form.subRooms = selectableSubRooms.value
    .filter((s) => !isSubOccupied(s.id))
    .map((s) => s.id)
}

function applyPreset(start, end) {
  form.startHour = start
  form.endHour = end
}

function onBackdropClick() {
  if (submitting.value || doneResult.value) return
  emit('close')
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

function toggleSub(id) {
  const idx = form.subRooms.indexOf(id)
  if (idx === -1) form.subRooms.push(id)
  else form.subRooms.splice(idx, 1)
}

function onEmpIdBlur() {
  const target = form.empId.trim()
  if (!target) return
  if (staffInfo.value && String(staffInfo.value.empId).toUpperCase() === target.toUpperCase()) return
  lookupProfile(true)
}

function clearSavedEmpId() {
  localStorage.removeItem(SAVED_EMPID_KEY)
  hasSavedEmpId.value = false
  form.empId = ''
  staffInfo.value = null
  lookupMsg.value = ''
}

async function lookupProfile(overwrite = true) {
  errorMsg.value = ''
  lookupMsg.value = ''
  staffInfo.value = null
  const targetEmpId = form.empId.trim()
  if (!targetEmpId) return

  lookingUp.value = true
  try {
    const res = await gasPost('lookupStaffProfile', { empId: targetEmpId })
    staffInfo.value = res
    localStorage.setItem(SAVED_EMPID_KEY, res.empId)
    hasSavedEmpId.value = true
    const nextUnit = res.lastUnit || res.unit || ''
    const nextPhone = res.lastPhone || ''
    if (overwrite) {
      form.unit = nextUnit
      form.phone = nextPhone
    } else {
      if (!form.unit && nextUnit) form.unit = nextUnit
      if (!form.phone && nextPhone) form.phone = nextPhone
    }
    lookupMsg.value = (nextUnit || nextPhone)
      ? t('booking.lookupFound')
      : t('booking.lookupEmpty')
  } catch (err) {
    errorMsg.value = err.message || t('booking.lookupNotFound')
  } finally {
    lookingUp.value = false
  }
}

onMounted(() => {
  if (form.empId.trim()) {
    lookupProfile(false)
  }
})

function resetForm() {
  form.title = ''
  form.unit = ''
  form.empId = ''
  form.phone = ''
  form.note = ''
  form.subRooms = []
  staffInfo.value = null
  lookupMsg.value = ''
}

async function submit() {
  errorMsg.value = ''
  if (selectedRoom.value?.hasSubRooms && form.subRooms.length === 0) {
    errorMsg.value = t('booking.subRequiredErr')
    return
  }
  submitting.value = true
  try {
    if (isStaffMode.value) {
      const res = await gasPost('saveBooking', {
        roomId: form.roomId,
        subRooms: form.subRooms,
        date: form.date,
        startHour: form.startHour,
        endHour: form.endHour,
        title: form.title,
        unit: form.unit,
        borrowerName: staffInfo.value?.name || adminUser.value?.name || form.empId,
        empId: form.empId,
        phone: form.phone,
        note: form.note
      }, adminToken.value)
      doneResult.value = { applyId: res.bookingId, keyRequired: false, isDirect: true }
    } else {
      const res = await gasPost('submitApply', { ...form }, adminToken.value)
      doneResult.value = res
    }
    await refreshMyBookingIds()
    resetForm()
    emit('submitted')
  } catch (err) {
    errorMsg.value = err.message || t('booking.submitFailed')
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.modal-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 14px;
}
.modal-head h2 {
  margin: 0;
  font-size: 20px;
  color: var(--accent);
}
.lead-hint {
  font-weight: 400;
  font-size: 12px;
  color: var(--accent);
}
.email-lookup-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.email-lookup-row .input {
  flex: 1;
}
.email-lookup-row .btn {
  white-space: nowrap;
}
.staff-verified {
  margin-top: 6px;
  font-size: 12.5px;
  color: var(--ok);
}
.key-confirm-lbl {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  font-weight: 700;
  cursor: pointer;
}
.preset-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 10px;
}
.preset-lab {
  font-size: 13px;
  color: var(--ink-soft);
  font-weight: 700;
}
.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.fld {
  margin-bottom: 12px;
}
.fld label {
  display: block;
  font-size: 13px;
  font-weight: 700;
  margin-bottom: 4px;
  color: var(--ink-soft);
}
.subroom-box {
  border: 1px dashed var(--line);
  border-radius: 8px;
  padding: 10px;
  margin-bottom: 12px;
}
.sub-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;
}
.sub-label {
  font-size: 13px;
  font-weight: 700;
}
.sub-actions {
  display: flex;
  gap: 6px;
}
.sub-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.key-alert {
  background: rgba(255, 204, 113, 0.14);
  border: 1px solid var(--accent);
  color: var(--accent);
  border-radius: 8px;
  padding: 9px 12px;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 12px;
}
.err-box {
  background: rgba(255, 123, 114, 0.14);
  border: 1px solid var(--danger);
  color: var(--danger);
  border-radius: 8px;
  padding: 9px 12px;
  font-size: 13px;
  margin-bottom: 12px;
}
.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.done-box {
  text-align: center;
  padding: 12px 0;
}
.apply-id {
  font-size: 24px;
  font-weight: 800;
  color: var(--accent);
  margin: 10px 0;
}
@media (max-width: 600px) {
  .form-grid {
    grid-template-columns: 1fr;
  }
}
.booking-bs-modal {
  background: var(--surface);
  color: var(--ink);
  border: 1px solid var(--line);
  border-radius: 14px;
  padding: 20px;
}
.preset-row .btn,
.sub-grid .chip {
  min-height: 40px;
}
@media (max-width: 768px) {
  .booking-bs-modal {
    padding: 14px 14px 0;
  }
  .modal-actions.sticky-bottom {
    position: sticky;
    bottom: 0;
    background: var(--surface);
    border-top: 1px solid var(--line);
    padding: 12px 0;
    margin-top: 12px;
    z-index: 5;
  }
  .modal-actions.sticky-bottom .btn {
    flex: 1;
    min-height: 42px;
  }
}
</style>
