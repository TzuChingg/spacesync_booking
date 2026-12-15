import { computed, reactive, ref } from 'vue'
import { gasGet, getDemoPublicData } from '../services/api'
import { addDaysLocal, getTodayStr } from '../utils/date'

const CACHE_TTL_MS = 20000

const publicData = reactive({
  rev: '-',
  orgName: '某教學單位',
  openMonthsCount: 3,
  minLeadWorkdays: 0,
  contactExt: '',
  rooms: [],
  bookings: [],
  holidays: []
})

const earliestDate = computed(() => {
  const todayStr = getTodayStr()
  const need = Number(publicData.minLeadWorkdays ?? 0)
  return need <= 0 ? todayStr : addDaysLocal(todayStr, need)
})

const loading = ref(false)
const apiError = ref('')
let lastLoadedAt = 0
let inFlightPromise = null

export function usePublicData() {
  async function loadData({ silent = false, force = false } = {}) {
    const now = Date.now()
    const hasLoadedOnce = lastLoadedAt > 0 && publicData.rooms.length > 0
    if (!force && hasLoadedOnce && now - lastLoadedAt < CACHE_TTL_MS) {
      return
    }
    if (inFlightPromise) {
      return inFlightPromise
    }

    // 只有系統第一次載入（尚未有資料）或手動強制重新整理時才顯示阻斷式 Loading，之後切回分頁皆改為背景靜默更新
    const shouldShowLoading = !silent && (!hasLoadedOnce || force)
    if (shouldShowLoading) {
      loading.value = true
    }
    apiError.value = ''

    inFlightPromise = (async () => {
      try {
        const data = await gasGet('getPublicData')
        Object.assign(publicData, data)
        lastLoadedAt = Date.now()
      } catch (err) {
        apiError.value = err.message || '無法連線至伺服器，請檢查網路或點擊重新載入'
        if (!import.meta.env.PROD && publicData.rooms.length === 0) {
          Object.assign(publicData, getDemoPublicData())
          lastLoadedAt = Date.now()
        }
      } finally {
        if (shouldShowLoading) {
          loading.value = false
        }
        inFlightPromise = null
      }
    })()

    return inFlightPromise
  }

  function useDemoData() {
    Object.assign(publicData, getDemoPublicData())
    lastLoadedAt = Date.now()
  }

  return {
    publicData,
    earliestDate,
    loading,
    apiError,
    loadData,
    useDemoData
  }
}
