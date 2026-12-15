<template>
  <div class="modal-backdrop" @click.self="!submitting && $emit('close')">
    <div class="modal-panel detail-panel">
      <LoadingSpinner v-if="submitting" modal :text="loadingText" />

      <div class="modal-head">
        <div>
          <span class="badge" :class="statusClass">{{ statusLabel }}</span>
          <h2>{{ booking.title }}</h2>
        </div>
        <button class="btn secondary sm" :disabled="submitting" @click="$emit('close')">✕</button>
      </div>

      <div class="detail-grid">
        <div class="d-row">
          <span class="d-label">{{ t('detail.space') }}</span>
          <span>{{ roomName }}</span>
        </div>
        <div v-if="booking.subRooms && booking.subRooms.length" class="d-row">
          <span class="d-label">{{ t('detail.subRooms') }}</span>
          <span>{{ formatSubRooms(booking.subRooms) }}</span>
        </div>
        <div class="d-row">
          <span class="d-label">{{ t('detail.dateTime') }}</span>
          <span>{{ booking.date }} ｜ {{ pad2(booking.startHour) }}:00 - {{ pad2(booking.endHour) }}:00</span>
        </div>
        <div class="d-row">
          <span class="d-label">{{ t('detail.unit') }}</span>
          <span>{{ booking.unit || '—' }}</span>
        </div>
        <div class="d-row">
          <span class="d-label">{{ t('detail.borrower') }}</span>
          <span>{{ booking.borrowerName || '—' }}</span>
        </div>
      </div>

      <div v-if="booking.keyRequired" class="key-alert">
        {{ t('detail.keyAlert') }}
      </div>
      <div v-if="booking.isUnused" class="unused-alert">
        {{ t('detail.unusedAlert') }}
      </div>

      <div v-if="errMsg" class="unused-alert">{{ errMsg }}</div>

      <!-- 內嵌確認／操作區（取代原生彈窗） -->
      <form v-if="actionMode === 'reject'" class="action-box" @submit.prevent="submitReject">
        <label class="action-label">{{ t('admin.modalReasonLabel') }}</label>
        <textarea v-model="rejectReason" class="textarea" rows="2" required :placeholder="t('admin.modalReasonRequired')"></textarea>
        <div class="action-btns">
          <button type="button" class="btn secondary sm" :disabled="submitting" @click="actionMode = ''">{{ t('common.cancel') }}</button>
          <button type="submit" class="btn danger sm" :disabled="submitting || !rejectReason.trim()">{{ t('admin.modalConfirmReject') }}</button>
        </div>
      </form>

      <div v-else-if="actionMode === 'delete'" class="action-box">
        <div class="action-label">{{ t('detail.confirmDeletePrompt') }}</div>
        <div class="action-btns">
          <button type="button" class="btn secondary sm" :disabled="submitting" @click="actionMode = ''">{{ t('common.cancel') }}</button>
          <button type="button" class="btn danger sm" :disabled="submitting" @click="submitDelete">{{ t('admin.modalConfirmDelete') }}</button>
        </div>
      </div>

      <div v-else-if="actionMode === 'cancel'" class="action-box">
        <div class="action-label">{{ t('detail.confirmSelfCancelPrompt') }}</div>
        <div class="action-btns">
          <button type="button" class="btn secondary sm" :disabled="submitting" @click="actionMode = ''">{{ t('common.cancel') }}</button>
          <button type="button" class="btn danger sm" :disabled="submitting" @click="submitSelfCancel">{{ t('detail.confirmCancelBtn') }}</button>
        </div>
      </div>

      <div class="modal-actions">
        <div class="action-group">
          <template v-if="isAdmin && booking.status === 'PENDING'">
            <button type="button" class="btn sm" :disabled="submitting" @click="submitApprove">{{ t('admin.approve') }}</button>
            <button type="button" class="btn danger sm" :disabled="submitting" @click="openReject">{{ t('admin.reject') }}</button>
          </template>
          <button
            v-if="isStaff && booking.status === 'APPROVED'"
            type="button"
            class="btn danger sm"
            :disabled="submitting"
            @click="openDelete"
          >
            {{ t('detail.deleteScheduleBtn') }}
          </button>
          <button
            v-if="!isStaff && booking.status === 'APPROVED' && isMyBooking"
            type="button"
            class="btn danger sm"
            :disabled="submitting"
            @click="openSelfCancel"
          >
            {{ t('detail.cancelMyBooking') }}
          </button>
          <span v-if="!isStaff && booking.status === 'PENDING' && isMyBooking" class="pending-hint">
            {{ t('status.pendingNoCancel') }}
          </span>
        </div>
        <button class="btn secondary" :disabled="submitting" @click="$emit('close')">{{ t('common.close') }}</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { gasPost } from '../services/api'
import LoadingSpinner from './LoadingSpinner.vue'
import { useAuth } from '../composables/useAuth'
import { useI18n } from '../composables/useI18n'

const { t } = useI18n()
const { token: adminToken, isScheduler: isStaff, isAdmin, myBookingIds, refreshMyBookingIds } = useAuth()

const props = defineProps({
  booking: { type: Object, required: true },
  rooms: { type: Array, required: true }
})

const emit = defineEmits(['close', 'updated'])

const isMyBooking = computed(() => myBookingIds.value.has(props.booking.bookingId))

const submitting = ref(false)
const loadingText = ref('')
const errMsg = ref('')
const actionMode = ref('')
const rejectReason = ref('')

function openReject() {
  errMsg.value = ''
  rejectReason.value = t('admin.defaultRejectReason')
  actionMode.value = 'reject'
}

function openDelete() {
  errMsg.value = ''
  actionMode.value = 'delete'
}

function openSelfCancel() {
  errMsg.value = ''
  actionMode.value = 'cancel'
}

async function submitApprove() {
  errMsg.value = ''
  loadingText.value = t('admin.loadingPending')
  submitting.value = true
  try {
    await gasPost('approveApply', { bookingId: props.booking.bookingId }, adminToken.value)
    await refreshMyBookingIds()
    emit('updated')
    emit('close')
  } catch (err) {
    errMsg.value = err.message
  } finally {
    submitting.value = false
  }
}

async function submitReject() {
  if (!rejectReason.value.trim()) return
  errMsg.value = ''
  loadingText.value = t('admin.loadingReject')
  submitting.value = true
  try {
    await gasPost('rejectApply', { bookingId: props.booking.bookingId, reason: rejectReason.value.trim() }, adminToken.value)
    await refreshMyBookingIds()
    emit('updated')
    emit('close')
  } catch (err) {
    errMsg.value = err.message
  } finally {
    submitting.value = false
  }
}

async function submitDelete() {
  errMsg.value = ''
  loadingText.value = t('admin.loadingDeleteSchedule')
  submitting.value = true
  try {
    await gasPost('deleteBooking', { bookingId: props.booking.bookingId }, adminToken.value)
    await refreshMyBookingIds()
    emit('updated')
    emit('close')
  } catch (err) {
    errMsg.value = err.message
  } finally {
    submitting.value = false
  }
}

async function submitSelfCancel() {
  errMsg.value = ''
  loadingText.value = t('detail.cancelling')
  submitting.value = true
  try {
    await gasPost('requestCancel', { bookingId: props.booking.bookingId }, adminToken.value)
    await refreshMyBookingIds()
    emit('updated')
    emit('close')
  } catch (err) {
    errMsg.value = err.message || t('status.cancelFailed')
  } finally {
    submitting.value = false
  }
}

const roomName = computed(() =>
  props.rooms.find((r) => r.roomId === props.booking.roomId)?.name || props.booking.roomId
)

const statusLabel = computed(() => {
  const map = {
    APPROVED: t('status.stApproved'),
    PENDING: t('status.stPending'),
    REJECTED: t('status.stRejected'),
    CANCELLED: t('status.stCancelled')
  }
  return map[props.booking.status] || props.booking.status
})

const statusClass = computed(() => {
  if (props.booking.status === 'APPROVED') return 'ok'
  if (props.booking.status === 'PENDING') return 'warn'
  return 'danger'
})

function pad2(n) {
  return String(n).padStart(2, '0')
}

function formatSubRooms(ids) {
  return ids.map((id) => `${t('detail.subPrefix')}${pad2(id)}`).join(', ')
}
</script>

<style scoped>
.detail-panel {
  max-width: 500px;
}
.modal-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 16px;
}
.modal-head h2 {
  margin: 6px 0 0;
  font-size: 20px;
  color: var(--accent);
}
.detail-grid {
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 14px;
  margin-bottom: 14px;
}
.d-row {
  display: grid;
  grid-template-columns: 88px 1fr;
  gap: 10px;
  font-size: 14px;
}
.d-label {
  color: var(--ink-soft);
  font-weight: 700;
}
.key-alert {
  background: rgba(255, 204, 113, 0.14);
  border: 1px solid var(--accent);
  color: var(--accent);
  border-radius: 8px;
  padding: 9px 12px;
  font-size: 13px;
  margin-bottom: 12px;
}
.unused-alert {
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
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}
.action-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.action-box {
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 12px;
  margin-bottom: 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.action-label {
  font-size: 13px;
  font-weight: 700;
}
.action-btns {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.pending-hint {
  font-size: 12px;
  color: var(--ink-soft);
}
</style>
