<template>
  <div>
    <LoadingSpinner v-if="loading" modal :text="loadingText" />

    <!-- 無權限畫面（一般員工不可進入管理後台） -->
    <section v-if="!isScheduler" class="card login-box">
      <div class="err-text">{{ t('admin.noPermission') }}</div>
    </section>

    <!-- 已登入控制台 -->
    <section v-else class="card">
      <div class="admin-head">
        <div>
          <strong>{{ user.name }}</strong>（{{ user.role }}）
        </div>
        <div class="admin-tabs">
          <button v-if="isAdmin" class="btn sm" :class="tab === 'pending' ? '' : 'secondary'" @click="loadPending">{{ t('admin.pendingTab') }}</button>
          <button class="btn sm" :class="tab === 'schedule' ? '' : 'secondary'" @click="loadSchedule">{{ t('admin.scheduleTab') }}</button>
          <button v-if="isAdmin" class="btn sm" :class="tab === 'import' ? '' : 'secondary'" @click="tab = 'import'">{{ t('admin.importTab') }}</button>
          <button v-if="isAdmin" class="btn sm" :class="tab === 'closed' ? '' : 'secondary'" @click="loadClosed">{{ t('admin.closedTab') }}</button>
          <button class="btn sm" :class="tab === 'stats' ? '' : 'secondary'" @click="loadStats">{{ t('admin.statsTab') }}</button>
          <button v-if="isAdmin" class="btn sm" :class="tab === 'settings' ? '' : 'secondary'" @click="loadSettings">{{ t('admin.settingsTab') }}</button>
          <button v-if="isSuperAdmin" class="btn sm" :class="tab === 'staff' ? '' : 'secondary'" @click="loadStaff">{{ t('admin.staffTab') }}</button>
          <!-- 後續再開放：同步 Google 日曆
          <button class="btn sm ghost" :disabled="loading" @click="syncCalendar">{{ t('admin.syncCal') }}</button>
          -->
          <button class="btn sm danger" @click="logout">{{ t('admin.logout') }}</button>
        </div>
      </div>

      <div v-if="msg" class="badge ok" style="margin-bottom: 12px">{{ msg }}</div>
      <div v-if="errMsg" class="badge danger" style="margin-bottom: 12px">{{ errMsg }}</div>

      <!-- 1. 待審核案件 -->
      <div v-if="tab === 'pending'">
        <div v-if="expiredPendingCount > 0" class="expired-toolbar">
          <span class="muted">{{ t('admin.expiredCountText', { count: expiredPendingCount }) }}</span>
          <button class="btn danger sm" :disabled="loading" @click="rejectAllExpired">
            {{ t('admin.rejectAllExpired', { count: expiredPendingCount }) }}
          </button>
        </div>
        <div v-if="pendingList.length === 0" class="muted">{{ t('admin.noPending') }}</div>
        <div v-for="item in pendingList" :key="item.applyId" class="pending-row" :class="{ 'expired-row': isPendingExpired(item) }">
          <div>
            <strong>{{ item.applyId }}</strong>
            <span v-if="isPendingExpired(item)" class="badge danger" style="margin-left: 6px">{{ t('admin.expiredBadge') }}</span>
            · {{ item.title }}（{{ item.unit }}）
            <div class="muted">{{ item.date }} {{ item.startHour }}:00-{{ item.endHour }}:00 · {{ t('admin.spacePrefix') }}{{ item.roomId }}</div>
          </div>
          <div class="row-actions">
            <button class="btn sm" @click="approve(item.applyId)">{{ t('admin.approve') }}</button>
            <button class="btn sm danger" @click="reject(item)">{{ t('admin.reject') }}</button>
          </div>
        </div>
      </div>

      <!-- 2. 排程管理（管理員直接登記與維護） -->
      <div v-if="tab === 'schedule'">
        <form class="schedule-form-card" @submit.prevent="createDirectBooking">
          <div class="inline-form" style="margin-bottom: 10px; padding: 0; border: none; background: transparent">
            <select v-model="newBk.roomId" class="select sm-w" required>
              <option v-for="r in roomsList" :key="r.roomId" :value="r.roomId">{{ r.name }}</option>
            </select>
            <input v-model="newBk.date" type="date" class="input sm-w" required />
            <select v-model="newBk.startHour" class="select sm-w" :aria-label="t('admin.startTimeAria')">
              <option :value="null" disabled>{{ t('admin.startTimePlaceholder') }}</option>
              <option v-for="h in HOURS" :key="h" :value="h" :disabled="!getHourStatus(h).clickable">{{ pad2(h) }}:00</option>
            </select>
            <span>～</span>
            <select v-model="newBk.endHour" class="select sm-w" :aria-label="t('admin.endTimeAria')" :disabled="!Number.isInteger(newBk.startHour)">
              <option :value="null" disabled>{{ t('admin.endTimePlaceholder') }}</option>
              <option v-for="h in endHoursOptions" :key="h" :value="h" :disabled="isEndHourDisabled(h)">{{ pad2(h) }}:00</option>
            </select>
            <input v-model="newBk.title" type="text" class="input md-w" :placeholder="t('admin.titlePlaceholder')" required />
            <input v-model="newBk.unit" type="text" class="input sm-w" :placeholder="t('admin.unitPlaceholder')" required />
            <input v-model="newBk.borrowerName" type="text" class="input sm-w" :placeholder="t('admin.borrowerPlaceholder')" required />
            <button class="btn sm" type="submit" :disabled="!canSubmitDirectBooking">{{ t('admin.directBookBtn') }}</button>
          </div>

          <!-- 當日空間即時狀態條（07:00-23:00） -->
          <div class="strip-wrap">
            <div class="strip-meta">
              <span class="muted">
                <strong>{{ selectedScheduleRoom?.name || newBk.roomId }}</strong> · {{ newBk.date }} {{ t('admin.stripHint') }}
              </span>
              <span class="strip-legend">
                <span><i class="lg lg-free"></i> {{ t('admin.stFree') }}</span>
                <span><i class="lg lg-approved"></i> {{ t('admin.stApproved') }}</span>
                <span><i class="lg lg-pending"></i> {{ t('admin.stPending') }}</span>
                <span><i class="lg lg-closed"></i> {{ t('admin.stClosed') }}</span>
              </span>
            </div>
            <div class="admin-hour-strip">
              <button
                v-for="h in HOURS"
                :key="h"
                type="button"
                class="ah-cell"
                :class="[
                  'st-' + getHourStatus(h).type,
                  { 'is-picked': hasScheduleTimePicked && h >= newBk.startHour && h < newBk.endHour }
                ]"
                :disabled="!getHourStatus(h).clickable"
                :title="getHourStatus(h).title || ''"
                @click="onAdminHourClick(h)"
              >
                <span class="ah-hour">{{ pad2(h) }}</span>
                <span class="ah-lbl">{{ getHourStatus(h).label }}</span>
              </button>
            </div>
            <div v-if="hasScheduleSlotConflict" class="muted" style="color: var(--danger); margin-top: 6px; font-weight: 700">
              {{ t('admin.slotConflictWarn') }}
            </div>
          </div>

          <!-- 子空間多選列 -->
          <div v-if="selectedScheduleRoom?.hasSubRooms" class="subroom-box">
            <div class="sub-head">
              <span class="muted"><strong>{{ t('admin.subSelectLabel') }}</strong></span>
              <div class="row-actions">
                <button type="button" class="btn secondary sm" @click="selectAllAvailableScheduleSubs">{{ t('admin.selectAllSub') }}</button>
                <button type="button" class="btn secondary sm" @click="newBk.subRooms = []">{{ t('common.clear') }}</button>
              </div>
            </div>
            <div class="sub-grid">
              <button
                v-for="sub in parsedScheduleSubRooms"
                :key="sub.id"
                type="button"
                class="chip"
                :class="{ active: newBk.subRooms.includes(sub.id) }"
                :disabled="occupiedScheduleSubIds.has(sub.id)"
                @click="toggleScheduleSub(sub.id)"
              >
                {{ sub.label || (t('admin.subDefaultPrefix') + pad2(sub.id)) }}
                <template v-if="!sub.open">{{ t('admin.subOfflineTag') }}</template>
                <template v-if="occupiedScheduleSubIds.has(sub.id)">{{ t('admin.subOccupiedTag') }}</template>
              </button>
            </div>
          </div>
        </form>

        <div class="filter-row">
          <label class="muted">{{ t('admin.filterDate') }}</label>
          <input v-model="scheduleDateFilter" type="date" class="input sm-w" />
          <button class="btn secondary sm" @click="scheduleDateFilter = ''">{{ t('admin.showAll') }}</button>
        </div>

        <div v-for="bk in filteredBookings" :key="bk.bookingId" class="pending-row">
          <div>
            <strong>{{ bk.date }} {{ bk.startHour }}:00-{{ bk.endHour }}:00</strong> · {{ bk.title }}
            <div class="muted">{{ bk.roomId }} · {{ bk.unit }} · {{ bk.borrowerName }}</div>
          </div>
          <div class="row-actions">
            <button class="btn sm secondary" @click="toggleUnused(bk)">
              {{ bk.isUnused ? t('admin.unmarkUnused') : t('admin.markUnused') }}
            </button>
            <button class="btn sm danger" @click="removeBooking(bk)">{{ t('admin.remove') }}</button>
          </div>
        </div>
      </div>

      <!-- 3. 批次匯入 (CSV) -->
      <div v-if="tab === 'import'">
        <p class="muted">{{ t('admin.csvFormatHint') }}</p>
        <textarea v-model="csvText" class="textarea" rows="5" placeholder="R01,2026-12-28,9,12,Event,Unit,Borrower,"></textarea>
        <div class="row-actions" style="margin-top: 10px">
          <button class="btn secondary sm" :disabled="loading" @click="checkImport">{{ t('admin.checkImport') }}</button>
          <button class="btn sm" :disabled="loading || importRows.length === 0" @click="commitImport">{{ t('admin.commitImport') }}</button>
        </div>
        <div v-if="importChecks.length > 0" class="import-preview">
          <div v-for="c in importChecks" :key="c.index" class="pending-row">
            <span>{{ t('admin.importRowLabel', { index: c.index + 1, title: importRows[c.index]?.title || '', date: importRows[c.index]?.date || '' }) }}</span>
            <span class="badge" :class="c.ok ? 'ok' : 'danger'">{{ c.ok ? t('admin.canImport') : c.message }}</span>
          </div>
        </div>
      </div>

      <!-- 4. 休館維護 -->
      <div v-if="tab === 'closed'">
        <form class="inline-form" @submit.prevent="addClosed">
          <select v-model="newClosed.roomId" class="select sm-w">
            <option value="*">{{ t('admin.allSpaces') }}</option>
            <option v-for="r in roomsList" :key="r.roomId" :value="r.roomId">{{ r.name }}</option>
          </select>
          <input v-model="newClosed.startDate" type="date" class="input sm-w" required />
          <input v-model="newClosed.endDate" type="date" class="input sm-w" required />
          <input v-model.number="newClosed.startHour" type="number" min="7" max="23" class="input xs-w" required />
          <input v-model.number="newClosed.endHour" type="number" min="8" max="24" class="input xs-w" required />
          <input v-model="newClosed.reason" type="text" class="input md-w" :placeholder="t('admin.closedReasonPlaceholder')" required />
          <button class="btn sm" type="submit" :disabled="loading">{{ t('admin.addClosed') }}</button>
        </form>
        <div v-for="c in closedList" :key="c.closedId" class="pending-row">
          <div>
            <strong>{{ c.roomId }}</strong> · {{ String(c.startDate).slice(0, 10) }} ～ {{ String(c.endDate).slice(0, 10) }} ({{ c.startHour }}:00-{{ c.endHour }}:00)
            <div class="muted">{{ c.reason }}</div>
          </div>
          <div class="row-actions">
            <button class="btn sm danger" :disabled="loading" @click="deleteClosed(c)">{{ t('admin.remove') }}</button>
          </div>
        </div>
      </div>

      <!-- 5. 使用率統計 -->
      <div v-if="tab === 'stats'">
        <div class="row-actions" style="margin-bottom: 10px">
          <button class="btn secondary sm" @click="exportStatsCsv">{{ t('admin.exportCsv') }}</button>
        </div>
        <div v-for="s in statsList" :key="s.roomId" class="pending-row">
          <strong>{{ s.roomId }}</strong>
          <span>{{ t('admin.statsRow', { count: s.count, hours: s.totalHours, unused: s.unusedCount }) }}</span>
        </div>
      </div>

      <!-- 6. 系統規則設定 -->
      <div v-if="tab === 'settings'">
        <form class="form-col" style="max-width: 520px" @submit.prevent="saveSystemSettings">
          <div class="fld">
            <label>{{ t('admin.leadDaysLabel') }}</label>
            <input
              v-model.number="settingsForm.minLeadWorkdays"
              type="number"
              min="0"
              max="30"
              class="input"
              required
            />
            <div class="muted" style="margin-top: 4px">
              {{ t('admin.leadDaysHint') }}
            </div>
          </div>

          <div class="fld">
            <label>{{ t('admin.contactExtLabel') }}</label>
            <input
              v-model="settingsForm.contactExt"
              type="text"
              class="input"
              :placeholder="t('admin.contactExtPlaceholder')"
            />
            <div class="muted" style="margin-top: 4px">
              {{ t('admin.contactExtHint') }}
            </div>
          </div>

          <div>
            <button class="btn" type="submit" :disabled="loading">{{ t('admin.saveSettings') }}</button>
          </div>
        </form>
      </div>

      <!-- 7. 人員權限管理 (僅 superadmin) -->
      <div v-if="tab === 'staff'">
        <form class="inline-form mb-3" @submit.prevent="addStaff">
          <input v-model="newStaff.empId" class="input" :placeholder="t('admin.staffEmpIdPlaceholder')" required />
          <input v-model="newStaff.name" class="input" :placeholder="t('admin.staffNamePlaceholder')" required />
          <input v-model="newStaff.unit" class="input" :placeholder="t('admin.staffUnitPlaceholder')" />
          <input v-model="newStaff.email" type="email" class="input" :placeholder="t('admin.staffEmailPlaceholder')" />
          <select v-model="newStaff.role" class="select">
            <option value="user">{{ t('profile.roles.user') }}</option>
            <option value="staff">{{ t('profile.roles.staff') }}</option>
            <option value="admin">{{ t('profile.roles.admin') }}</option>
            <option value="superadmin">{{ t('profile.roles.superadmin') }}</option>
          </select>
          <input v-model="newStaff.password" type="password" class="input" :placeholder="t('admin.staffPasswordPlaceholder')" />
          <button class="btn sm" type="submit" :disabled="loading">{{ t('admin.staffAddBtn') }}</button>
        </form>

        <div class="muted mb-2">{{ t('admin.staffListTitle', { count: staffList.length }) }}</div>
        <div class="list">
          <div v-for="s in staffList" :key="s.empId" class="list-row">
            <div>
              <strong>{{ s.empId }} · {{ s.name }}</strong>
              <span v-if="s.empId === user?.empId" class="muted"> {{ t('admin.staffSelfTag') }}</span>
              <span class="badge ms-2" :class="s.isActive ? 'ok' : 'danger'">
                {{ s.isActive ? t('admin.staffActive') : t('admin.staffDisabled') }}
              </span>
              <div class="muted">{{ s.unit || '-' }} · {{ s.email || '-' }}</div>
            </div>
            <div class="row-actions">
              <select
                class="select"
                :value="s.role"
                :disabled="loading || s.empId === user?.empId"
                @change="updateStaffRole(s, $event.target.value)"
              >
                <option value="user">{{ t('profile.roles.user') }}</option>
                <option value="staff">{{ t('profile.roles.staff') }}</option>
                <option value="admin">{{ t('profile.roles.admin') }}</option>
                <option value="superadmin">{{ t('profile.roles.superadmin') }}</option>
              </select>
              <button
                type="button"
                class="btn sm"
                :class="s.isActive ? 'danger' : 'secondary'"
                :disabled="loading || s.empId === user?.empId"
                @click="toggleStaffActive(s)"
              >
                {{ s.isActive ? t('admin.staffDisableBtn') : t('admin.staffEnableBtn') }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- Bootstrap 5 操作確認／駁回彈窗 -->
    <div
      v-if="actionModal.open"
      class="modal fade show d-block"
      tabindex="-1"
      role="dialog"
      aria-modal="true"
      style="background: rgba(0, 0, 0, 0.55); z-index: 1055;"
      @click.self="closeActionModal"
    >
      <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content admin-bs-modal">
          <div class="modal-header" style="border-color: var(--line)">
            <h5 class="modal-title fw-bold">{{ actionModal.title }}</h5>
            <button type="button" class="btn-close" :aria-label="t('common.close')" @click="closeActionModal"></button>
          </div>
          <form @submit.prevent="submitActionModal">
            <div class="modal-body">
              <p v-if="actionModal.message" class="mb-3">{{ actionModal.message }}</p>
              <div v-if="actionModal.details.length" class="rounded-3 p-3 mb-3" style="background: var(--surface-elevated); border: 1px solid var(--line);">
                <div v-for="(row, idx) in actionModal.details" :key="idx" class="d-flex justify-content-between gap-3 py-1 small">
                  <span class="muted">{{ row.label }}</span>
                  <strong class="text-end">{{ row.value }}</strong>
                </div>
              </div>
              <div v-if="actionModal.requireReason">
                <label class="form-label fw-bold small">{{ t('admin.modalReasonLabel') }}</label>
                <textarea
                  v-model="actionModal.reason"
                  class="form-control textarea"
                  rows="3"
                  required
                  :placeholder="t('admin.modalReasonRequired')"
                ></textarea>
              </div>
            </div>
            <div class="modal-footer" style="border-color: var(--line)">
              <button type="button" class="btn secondary sm" :disabled="loading" @click="closeActionModal">
                {{ t('common.cancel') }}
              </button>
              <button type="submit" class="btn danger sm" :disabled="loading || (actionModal.requireReason && !actionModal.reason.trim())">
                {{ actionModal.confirmText }}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { gasGet, gasPost } from '../services/api'
import { getTodayStr } from '../utils/date'
import LoadingSpinner from '../components/LoadingSpinner.vue'
import { useAuth } from '../composables/useAuth'
import { useI18n } from '../composables/useI18n'
import { usePublicData } from '../composables/usePublicData'

const { t } = useI18n()
const { token, user, isScheduler, isAdmin, isSuperAdmin, logout, refreshMyBookingIds } = useAuth()
const { publicData, loadData } = usePublicData()
const loading = ref(false)
const loadingText = ref('')

const tab = ref('pending')
const pendingList = ref([])
const statsList = ref([])
const HOURS = Array.from({ length: 17 }, (_, i) => i + 7)
const roomsList = ref([])
const bookingsList = ref([])
const closedList = ref([])
const staffList = ref([])
const newStaff = reactive({ empId: '', name: '', unit: '', email: '', role: 'user', password: '' })
const scheduleDateFilter = ref(getTodayStr())
const msg = ref('')
const errMsg = ref('')
const stripAnchorHour = ref(null)

const newBk = reactive({
  roomId: 'R01',
  date: getTodayStr(),
  startHour: null,
  endHour: null,
  subRooms: [],
  title: '',
  unit: '',
  borrowerName: ''
})

const endHoursOptions = computed(() => {
  if (!Number.isInteger(newBk.startHour)) return []
  return Array.from({ length: 24 - newBk.startHour }, (_, i) => newBk.startHour + i + 1)
})

const hasScheduleTimePicked = computed(() =>
  Number.isInteger(newBk.startHour) &&
  Number.isInteger(newBk.endHour) &&
  newBk.endHour > newBk.startHour
)

const hasScheduleSlotConflict = computed(() => {
  if (!hasScheduleTimePicked.value) return false
  for (let h = newBk.startHour; h < newBk.endHour; h++) {
    if (!getHourStatus(h).clickable) return true
  }
  return false
})

const canSubmitDirectBooking = computed(() => {
  if (loading.value || !hasScheduleTimePicked.value || hasScheduleSlotConflict.value) return false
  if (
    selectedScheduleRoom.value?.hasSubRooms &&
    parsedScheduleSubRooms.value.length > 0 &&
    parsedScheduleSubRooms.value.every((s) => occupiedScheduleSubIds.value.has(s.id))
  ) {
    return false
  }
  return true
})

const selectedScheduleRoom = computed(() =>
  roomsList.value.find((r) => r.roomId === newBk.roomId) || null
)

const parsedScheduleSubRooms = computed(() => {
  try {
    return JSON.parse(selectedScheduleRoom.value?.subRoomsJson || '[]')
  } catch {
    return []
  }
})

const occupiedScheduleSubIds = computed(() => {
  const ids = new Set()
  if (!selectedScheduleRoom.value?.hasSubRooms || !hasScheduleTimePicked.value) return ids
  bookingsList.value.forEach((b) => {
    if (
      b.roomId === newBk.roomId &&
      b.date === newBk.date &&
      b.status !== 'CANCELLED' &&
      b.status !== 'REJECTED' &&
      b.startHour < newBk.endHour &&
      b.endHour > newBk.startHour
    ) {
      ;(b.subRooms || []).forEach((id) => ids.add(id))
    }
  })
  return ids
})

watch(() => newBk.startHour, (sh) => {
  if (!Number.isInteger(sh)) {
    newBk.endHour = null
    return
  }
  if (!Number.isInteger(newBk.endHour) || newBk.endHour <= sh) {
    newBk.endHour = Math.min(24, sh + 1)
  }
})

watch(() => newBk.roomId, () => {
  newBk.startHour = null
  newBk.endHour = null
  newBk.subRooms = []
  stripAnchorHour.value = null
})

watch(() => newBk.date, () => {
  newBk.startHour = null
  newBk.endHour = null
  newBk.subRooms = []
  stripAnchorHour.value = null
})

watch(occupiedScheduleSubIds, (occ) => {
  if (newBk.subRooms.length > 0) {
    newBk.subRooms = newBk.subRooms.filter((id) => !occ.has(id))
  }
})

const csvText = ref('')
const importRows = ref([])
const importChecks = ref([])

const newClosed = reactive({
  roomId: '*',
  startDate: getTodayStr(),
  endDate: getTodayStr(),
  startHour: 7,
  endHour: 24,
  reason: ''
})

const settingsForm = reactive({
  minLeadWorkdays: Number(publicData.minLeadWorkdays ?? 0),
  contactExt: publicData.contactExt || ''
})

const filteredBookings = computed(() => {
  if (!scheduleDateFilter.value) return bookingsList.value.slice(0, 50)
  return bookingsList.value.filter((b) => b.date === scheduleDateFilter.value)
})

const expiredPendingCount = computed(() =>
  pendingList.value.filter(isPendingExpired).length
)

function clearAlerts() {
  msg.value = ''
  errMsg.value = ''
}

function isPendingExpired(item) {
  const ds = String(item.date || '').slice(0, 10)
  const today = getTodayStr()
  if (!ds) return false
  if (ds < today) return true
  if (ds === today) {
    const curHour = new Date().getHours()
    return Number(item.endHour) <= curHour
  }
  return false
}

async function runWithLoading(text, fn) {
  loadingText.value = text
  loading.value = true
  try {
    await fn()
  } finally {
    loading.value = false
    loadingText.value = ''
  }
}

onMounted(() => {
  if (!isScheduler.value) return
  if (isAdmin.value) {
    loadPending()
  } else {
    loadSchedule()
  }
})

async function loadPending() {
  clearAlerts()
  tab.value = 'pending'
  loading.value = true
  try {
    pendingList.value = await gasPost('listPendingApplies', {}, token.value)
  } catch (err) {
    errMsg.value = err.message
  } finally {
    loading.value = false
  }
}

async function approve(applyId) {
  clearAlerts()
  await runWithLoading(t('admin.loadingPending'), async () => {
    try {
      await gasPost('approveApply', { applyId }, token.value)
      msg.value = t('admin.msgApproved', { id: applyId })
      await Promise.all([loadPending(), loadData({ silent: true, force: true })])
    } catch (err) {
      errMsg.value = err.message
    }
  })
}

function reject(item) {
  openActionModal({
    mode: 'reject',
    title: t('admin.modalRejectTitle'),
    message: '',
    details: [
      { label: t('admin.modalCaseId'), value: item.applyId },
      { label: t('admin.modalEventTitle'), value: item.title },
      { label: t('admin.modalUnit'), value: item.unit },
      { label: t('admin.modalSpace'), value: item.roomId },
      { label: t('admin.modalDateTime'), value: `${item.date} ${pad2(item.startHour)}:00-${pad2(item.endHour)}:00` }
    ],
    requireReason: true,
    reason: t('admin.defaultRejectReason'),
    confirmText: t('admin.modalConfirmReject'),
    target: item
  })
}

function rejectAllExpired() {
  openActionModal({
    mode: 'rejectExpired',
    title: t('admin.modalConfirmTitle'),
    message: t('admin.confirmRejectExpired', { count: expiredPendingCount.value }),
    details: [
      { label: t('admin.modalExpiredCount'), value: String(expiredPendingCount.value) }
    ],
    requireReason: false,
    reason: '',
    confirmText: t('admin.modalConfirmReject'),
    target: null
  })
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

function getClosedReasonAt(roomId, dateStr, hour) {
  const periods = closedList.value.length > 0 ? closedList.value : (publicData.closedPeriods || [])
  const hit = periods.find((c) =>
    (c.roomId === '*' || c.roomId === roomId) &&
    dateStr >= String(c.startDate).slice(0, 10) &&
    dateStr <= String(c.endDate).slice(0, 10) &&
    Number(c.startHour) <= hour &&
    Number(c.endHour) > hour
  )
  return hit ? (hit.reason || t('admin.closedDefault')) : ''
}

function getHourStatus(hour) {
  const closedReason = getClosedReasonAt(newBk.roomId, newBk.date, hour)
  if (closedReason) {
    return { type: 'closed', label: t('admin.stClosed'), clickable: false, title: t('admin.closedTooltip', { reason: closedReason }) }
  }

  const hits = bookingsList.value.filter(
    (b) =>
      b.roomId === newBk.roomId &&
      b.date === newBk.date &&
      b.status !== 'CANCELLED' &&
      b.status !== 'REJECTED' &&
      b.startHour <= hour &&
      b.endHour > hour
  )

  if (hits.length === 0) {
    return { type: 'free', label: t('admin.stFree'), clickable: true, title: t('admin.freeTitle', { start: pad2(hour), end: pad2(hour + 1) }) }
  }

  if (selectedScheduleRoom.value?.hasSubRooms) {
    const openSubs = parsedScheduleSubRooms.value
    const occSet = new Set()
    let hasWholeRoom = false
    hits.forEach((b) => {
      if (!b.subRooms || b.subRooms.length === 0) hasWholeRoom = true
      else b.subRooms.forEach((id) => occSet.add(id))
    })
    const allBusy = hasWholeRoom || (openSubs.length > 0 && openSubs.every((s) => occSet.has(s.id)))
    if (!allBusy) {
      return { type: 'partial', label: t('admin.stPartial'), clickable: true, title: t('admin.partialTitle') }
    }
  }

  const hasPending = hits.some((b) => b.status === 'PENDING')
  if (hasPending) {
    return { type: 'pending', label: t('admin.stPending'), clickable: false, title: t('admin.pendingTitle', { title: hits[0].title }) }
  }
  return { type: 'approved', label: hits[0].title.slice(0, 4), clickable: false, title: t('admin.approvedTitle', { title: hits[0].title }) }
}

function isEndHourDisabled(endH) {
  if (!Number.isInteger(newBk.startHour)) return true
  for (let h = newBk.startHour; h < endH; h++) {
    if (!getHourStatus(h).clickable) return true
  }
  return false
}

function onAdminHourClick(hour) {
  if (!getHourStatus(hour).clickable) return
  if (stripAnchorHour.value === null) {
    stripAnchorHour.value = hour
    newBk.startHour = hour
    newBk.endHour = hour + 1
    return
  }
  const s = Math.min(stripAnchorHour.value, hour)
  const e = Math.max(stripAnchorHour.value, hour) + 1
  for (let h = s; h < e; h++) {
    if (!getHourStatus(h).clickable) {
      stripAnchorHour.value = hour
      newBk.startHour = hour
      newBk.endHour = hour + 1
      return
    }
  }
  newBk.startHour = s
  newBk.endHour = e
  stripAnchorHour.value = null
}

function toggleScheduleSub(id) {
  const idx = newBk.subRooms.indexOf(id)
  if (idx === -1) newBk.subRooms.push(id)
  else newBk.subRooms.splice(idx, 1)
}

function selectAllAvailableScheduleSubs() {
  newBk.subRooms = parsedScheduleSubRooms.value
    .filter((s) => !occupiedScheduleSubIds.value.has(s.id))
    .map((s) => s.id)
}

async function loadSchedule() {
  clearAlerts()
  tab.value = 'schedule'
  await runWithLoading(t('admin.loadingSchedule'), async () => {
    try {
      const pub = await gasGet('getPublicData')
      roomsList.value = pub.rooms || []
      bookingsList.value = pub.bookings || []
      closedList.value = pub.closedPeriods || []
    } catch (err) {
      errMsg.value = err.message
    }
  })
}

async function createDirectBooking() {
  clearAlerts()
  if (!hasScheduleTimePicked.value) {
    errMsg.value = t('admin.errSelectSlot')
    return
  }
  if (hasScheduleSlotConflict.value) {
    errMsg.value = t('admin.errSlotConflict')
    return
  }
  if (selectedScheduleRoom.value?.hasSubRooms && newBk.subRooms.length === 0) {
    errMsg.value = t('admin.errSelectSub')
    return
  }
  await runWithLoading(t('admin.loadingDirectBook'), async () => {
    try {
      const createdTitle = newBk.title
      await gasPost('saveBooking', { ...newBk }, token.value)
      msg.value = t('admin.msgDirectBooked', { title: createdTitle })
      newBk.title = ''
      newBk.startHour = null
      newBk.endHour = null
      newBk.subRooms = []
      stripAnchorHour.value = null
      await Promise.all([loadSchedule(), loadData({ silent: true, force: true }), refreshMyBookingIds()])
    } catch (err) {
      errMsg.value = err.message
    }
  })
}

async function toggleUnused(bk) {
  clearAlerts()
  await runWithLoading(t('admin.loadingUpdateStatus'), async () => {
    try {
      await gasPost('markUnused', { bookingId: bk.bookingId, isUnused: !bk.isUnused }, token.value)
      msg.value = t('admin.msgStatusUpdated')
      await Promise.all([loadSchedule(), loadData({ silent: true, force: true }), refreshMyBookingIds()])
    } catch (err) {
      errMsg.value = err.message
    }
  })
}

function removeBooking(bk) {
  openActionModal({
    mode: 'deleteBooking',
    title: t('admin.modalConfirmTitle'),
    message: t('admin.confirmDeleteSchedule'),
    details: [
      { label: t('admin.modalEventTitle'), value: bk.title },
      { label: t('admin.modalSpace'), value: bk.roomId },
      { label: t('admin.modalDateTime'), value: `${bk.date} ${pad2(bk.startHour)}:00-${pad2(bk.endHour)}:00` },
      { label: t('admin.modalBorrower'), value: `${bk.unit} · ${bk.borrowerName}` }
    ],
    requireReason: false,
    reason: '',
    confirmText: t('admin.modalConfirmDelete'),
    target: bk
  })
}

function parseCsvRows() {
  return csvText.value
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [roomId, date, sh, eh, title, unit, borrowerName, subs] = line.split(',').map((s) => (s || '').trim())
      return {
        roomId,
        date,
        startHour: Number(sh),
        endHour: Number(eh),
        title,
        unit,
        borrowerName,
        subRooms: subs ? subs.split(';').map(Number).filter(Boolean) : []
      }
    })
}

async function checkImport() {
  clearAlerts()
  importRows.value = parseCsvRows()
  await runWithLoading(t('admin.loadingCheckImport'), async () => {
    try {
      importChecks.value = await gasPost('checkImportConflicts', { rows: importRows.value }, token.value)
    } catch (err) {
      errMsg.value = err.message
    }
  })
}

async function commitImport() {
  clearAlerts()
  await runWithLoading(t('admin.loadingCommitImport'), async () => {
    try {
      const res = await gasPost('commitImport', { rows: importRows.value }, token.value)
      msg.value = t('admin.msgImported', { count: res.createdCount })
      csvText.value = ''
      importRows.value = []
      importChecks.value = []
      await loadData({ silent: true, force: true })
    } catch (err) {
      errMsg.value = err.message
    }
  })
}

async function fetchClosedList() {
  const pub = await gasGet('getPublicData')
  roomsList.value = pub.rooms || []
  closedList.value = await gasPost('manageClosedPeriods', { op: 'list' }, token.value)
}

async function loadClosed() {
  clearAlerts()
  tab.value = 'closed'
  await runWithLoading(t('admin.loadingClosed'), async () => {
    try {
      await fetchClosedList()
    } catch (err) {
      errMsg.value = err.message
    }
  })
}

async function addClosed() {
  clearAlerts()
  await runWithLoading(t('admin.loadingAddClosed'), async () => {
    try {
      await gasPost('manageClosedPeriods', { op: 'add', ...newClosed }, token.value)
      msg.value = t('admin.msgAddedClosed')
      newClosed.reason = ''
      await Promise.all([fetchClosedList(), loadData({ silent: true, force: true })])
    } catch (err) {
      errMsg.value = err.message
    }
  })
}

function deleteClosed(c) {
  openActionModal({
    mode: 'deleteClosed',
    title: t('admin.modalConfirmTitle'),
    message: t('admin.confirmDeleteClosed'),
    details: [
      { label: t('admin.modalSpace'), value: c.roomId },
      { label: t('admin.modalDateTime'), value: `${String(c.startDate).slice(0, 10)} ～ ${String(c.endDate).slice(0, 10)} (${c.startHour}:00-${c.endHour}:00)` },
      { label: t('admin.modalClosedReason'), value: c.reason || '-' }
    ],
    requireReason: false,
    reason: '',
    confirmText: t('admin.modalConfirmDelete'),
    target: c
  })
}

const actionModal = reactive({
  open: false,
  mode: '',
  title: '',
  message: '',
  details: [],
  requireReason: false,
  reason: '',
  confirmText: '',
  target: null
})

function openActionModal(cfg) {
  actionModal.mode = cfg.mode
  actionModal.title = cfg.title
  actionModal.message = cfg.message || ''
  actionModal.details = cfg.details || []
  actionModal.requireReason = Boolean(cfg.requireReason)
  actionModal.reason = cfg.reason || ''
  actionModal.confirmText = cfg.confirmText
  actionModal.target = cfg.target || null
  actionModal.open = true
}

function closeActionModal() {
  if (loading.value) return
  actionModal.open = false
  actionModal.target = null
}

async function submitActionModal() {
  const { mode, reason, target } = actionModal
  if (actionModal.requireReason && !reason.trim()) return
  actionModal.open = false
  clearAlerts()

  if (mode === 'reject' && target) {
    await runWithLoading(t('admin.loadingReject'), async () => {
      try {
        await gasPost('rejectApply', { applyId: target.applyId, reason: reason.trim() }, token.value)
        msg.value = t('admin.msgRejected', { id: target.applyId })
        await Promise.all([loadPending(), loadData({ silent: true, force: true })])
      } catch (err) {
        errMsg.value = err.message
      }
    })
  } else if (mode === 'rejectExpired') {
    await runWithLoading(t('admin.loadingRejectExpired'), async () => {
      try {
        const res = await gasPost('rejectExpiredApplies', {}, token.value)
        msg.value = t('admin.msgExpiredCleaned', { count: res.rejectedCount || 0 })
        await Promise.all([loadPending(), loadData({ silent: true, force: true })])
      } catch (err) {
        errMsg.value = err.message
      }
    })
  } else if (mode === 'deleteBooking' && target) {
    await runWithLoading(t('admin.loadingDeleteSchedule'), async () => {
      try {
        await gasPost('deleteBooking', { bookingId: target.bookingId }, token.value)
        msg.value = t('admin.msgMovedToTrash')
        await Promise.all([loadSchedule(), loadData({ silent: true, force: true }), refreshMyBookingIds()])
      } catch (err) {
        errMsg.value = err.message
      }
    })
  } else if (mode === 'deleteClosed' && target) {
    await runWithLoading(t('admin.loadingDeleteClosed'), async () => {
      try {
        await gasPost('manageClosedPeriods', { op: 'delete', closedId: target.closedId }, token.value)
        msg.value = t('admin.msgDeletedClosed')
        await Promise.all([fetchClosedList(), loadData({ silent: true, force: true })])
      } catch (err) {
        errMsg.value = err.message
      }
    })
  }
}

async function loadStats() {
  clearAlerts()
  tab.value = 'stats'
  await runWithLoading(t('admin.loadingStats'), async () => {
    try {
      statsList.value = await gasPost('getUsageStats', {}, token.value)
    } catch (err) {
      errMsg.value = err.message
    }
  })
}

function exportStatsCsv() {
  const header = 'roomId,count,totalHours,unusedCount\n'
  const body = statsList.value.map((s) => `${s.roomId},${s.count},${s.totalHours},${s.unusedCount}`).join('\n')
  const blob = new Blob(['\uFEFF' + header + body], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'spacesync_usage_stats.csv'
  a.click()
  URL.revokeObjectURL(url)
}

async function loadSettings() {
  clearAlerts()
  tab.value = 'settings'
  await runWithLoading(t('common.loading'), async () => {
    try {
      await loadData({ silent: true, force: true })
      settingsForm.minLeadWorkdays = Number(publicData.minLeadWorkdays ?? 0)
      settingsForm.contactExt = publicData.contactExt || ''
    } catch (err) {
      errMsg.value = err.message
    }
  })
}

async function saveSystemSettings() {
  clearAlerts()
  await runWithLoading(t('common.syncing'), async () => {
    try {
      await gasPost('updateSystemSettings', {
        minLeadWorkdays: Number(settingsForm.minLeadWorkdays),
        contactExt: settingsForm.contactExt.trim()
      }, token.value)
      await loadData({ silent: true, force: true })
      msg.value = t('admin.msgSettingsSaved')
    } catch (err) {
      errMsg.value = err.message
    }
  })
}

async function syncCalendar() {
  clearAlerts()
  await runWithLoading(t('admin.loadingSyncCal'), async () => {
    try {
      const res = await gasPost('syncCalendar', {}, token.value)
      msg.value = t('admin.msgSyncedCal', { count: res.synced })
    } catch (err) {
      errMsg.value = err.message
    }
  })
}

async function loadStaff() {
  tab.value = 'staff'
  clearAlerts()
  await runWithLoading(t('admin.loadingStaff'), async () => {
    try {
      staffList.value = await gasPost('manageStaff', { op: 'list' }, token.value)
    } catch (err) {
      errMsg.value = err.message
    }
  })
}

async function addStaff() {
  clearAlerts()
  await runWithLoading(t('admin.loadingStaffSave'), async () => {
    try {
      await gasPost('manageStaff', {
        op: 'add',
        empId: newStaff.empId.trim(),
        name: newStaff.name.trim(),
        unit: newStaff.unit.trim(),
        email: newStaff.email.trim(),
        role: newStaff.role,
        password: newStaff.password
      }, token.value)
      msg.value = t('admin.msgStaffAdded', { empId: newStaff.empId.trim() })
      Object.assign(newStaff, { empId: '', name: '', unit: '', email: '', role: 'user', password: '' })
      staffList.value = await gasPost('manageStaff', { op: 'list' }, token.value)
    } catch (err) {
      errMsg.value = err.message
    }
  })
}

async function updateStaffRole(staff, newRole) {
  clearAlerts()
  await runWithLoading(t('admin.loadingStaffSave'), async () => {
    try {
      await gasPost('manageStaff', { op: 'updateRole', empId: staff.empId, role: newRole }, token.value)
      msg.value = t('admin.msgStaffRoleUpdated', { empId: staff.empId, role: t('profile.roles.' + newRole) })
      staffList.value = await gasPost('manageStaff', { op: 'list' }, token.value)
    } catch (err) {
      errMsg.value = err.message
      staffList.value = await gasPost('manageStaff', { op: 'list' }, token.value)
    }
  })
}

async function toggleStaffActive(staff) {
  clearAlerts()
  await runWithLoading(t('admin.loadingStaffSave'), async () => {
    try {
      await gasPost('manageStaff', { op: 'toggle', empId: staff.empId, isActive: !staff.isActive }, token.value)
      msg.value = t('admin.msgStaffToggled', { empId: staff.empId })
      staffList.value = await gasPost('manageStaff', { op: 'list' }, token.value)
    } catch (err) {
      errMsg.value = err.message
    }
  })
}
</script>

<style scoped>
.login-box {
  max-width: 420px;
  margin: 24px auto;
}
.form-col {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.err-text {
  color: var(--danger);
  font-size: 13px;
}
.admin-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line);
  margin-bottom: 14px;
}
.admin-tabs, .row-actions, .inline-form, .filter-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.inline-form {
  padding: 12px;
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 8px;
  margin-bottom: 12px;
}
.schedule-form-card {
  padding: 12px;
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 10px;
  margin-bottom: 14px;
}
.strip-wrap {
  margin-bottom: 10px;
}
.strip-meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 6px;
}
.strip-legend {
  display: flex;
  gap: 10px;
  font-size: 12px;
  color: var(--ink-soft);
}
.lg {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
  vertical-align: -1px;
  margin-right: 3px;
}
.lg-free { background: var(--surface); border: 1px solid var(--line); }
.lg-approved { background: var(--booked-bg); border: 1px solid var(--booked-line); }
.lg-pending { background: var(--pending-bg); border: 1px solid var(--pending-line); }
.lg-closed { background: var(--disabled-stripe); border: 1px solid var(--line); }
.admin-hour-strip {
  display: grid;
  grid-template-columns: repeat(17, minmax(0, 1fr));
  gap: 4px;
}
.ah-cell {
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 5px 2px;
  background: var(--surface);
  color: var(--ink);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}
.ah-cell.st-free:hover,
.ah-cell.st-partial:hover {
  border-color: var(--accent);
}
.ah-cell.st-approved {
  background: var(--booked-bg);
  border-color: var(--booked-line);
  color: var(--booked-ink);
  cursor: not-allowed;
}
.ah-cell.st-pending {
  background: var(--pending-bg);
  border-color: var(--pending-line);
  color: var(--pending-ink);
  cursor: not-allowed;
}
.ah-cell.st-closed {
  background: repeating-linear-gradient(
    -45deg,
    var(--disabled-bg),
    var(--disabled-bg) 5px,
    var(--disabled-stripe) 5px,
    var(--disabled-stripe) 7px
  );
  color: var(--danger);
  cursor: not-allowed;
}
.ah-cell.st-partial {
  border-style: dashed;
  border-color: var(--booked-line);
}
.ah-cell.is-picked {
  outline: 2px solid var(--accent);
  background: rgba(255, 204, 113, 0.2);
}
.ah-hour {
  font-size: 11.5px;
  font-weight: 700;
}
.ah-lbl {
  font-size: 9.5px;
  white-space: nowrap;
  overflow: hidden;
  max-width: 100%;
}
.subroom-box {
  border: 1px dashed var(--line);
  border-radius: 8px;
  padding: 10px 12px;
  margin-top: 8px;
}
.sub-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;
}
.sub-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
@media (max-width: 900px) {
  .admin-hour-strip {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
}
@media (max-width: 768px) {
  .admin-tabs {
    flex-wrap: nowrap;
    overflow-x: auto;
    width: 100%;
    padding-bottom: 4px;
  }
  .admin-tabs .btn {
    white-space: nowrap;
    flex-shrink: 0;
  }
  .admin-hour-strip {
    grid-template-columns: repeat(6, 1fr);
  }
  .ah-cell {
    min-height: 44px;
  }
  .inline-form .sm-w,
  .inline-form .md-w,
  .inline-form .xs-w {
    width: 100%;
    min-width: 0;
  }
}
.filter-row {
  margin-bottom: 10px;
}
.xs-w { width: 74px; }
.sm-w { width: auto; min-width: 120px; }
.md-w { flex: 1; min-width: 160px; }
.pending-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 10px 0;
  border-bottom: 1px dashed var(--line);
}
.expired-row {
  border-left: 3px solid var(--danger);
  padding-left: 10px;
  background: rgba(255, 123, 114, 0.06);
}
.expired-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 10px 12px;
  margin-bottom: 10px;
  border: 1px solid var(--danger);
  border-radius: 8px;
  background: rgba(255, 123, 114, 0.08);
}
.import-preview {
  margin-top: 12px;
}
.muted {
  color: var(--ink-soft);
  font-size: 13px;
}
.admin-bs-modal {
  background: var(--surface);
  color: var(--ink);
  border: 1px solid var(--line);
}
</style>
