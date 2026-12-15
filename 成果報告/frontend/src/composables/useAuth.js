import { computed, ref } from 'vue'
import { gasPost } from '../services/api'

const TOKEN_KEY = 'ss_token'
const USER_KEY = 'ss_user'

const token = ref(typeof localStorage !== 'undefined' ? (localStorage.getItem(TOKEN_KEY) || '') : '')
const user = ref((() => {
  try {
    return typeof localStorage !== 'undefined' ? JSON.parse(localStorage.getItem(USER_KEY) || 'null') : null
  } catch {
    return null
  }
})())

const myBookingIds = ref(new Set())
const authMessage = ref('')

const isLoggedIn = computed(() => Boolean(token.value && user.value))
const isScheduler = computed(() =>
  Boolean(isLoggedIn.value && ['staff', 'admin', 'superadmin'].includes(user.value?.role))
)
const isAdmin = computed(() =>
  Boolean(isLoggedIn.value && ['admin', 'superadmin'].includes(user.value?.role))
)
const isSuperAdmin = computed(() =>
  Boolean(isLoggedIn.value && user.value?.role === 'superadmin')
)

function clearAuthState(message = '') {
  token.value = ''
  user.value = null
  myBookingIds.value = new Set()
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
  }
  if (message) authMessage.value = message
}

if (typeof window !== 'undefined') {
  window.addEventListener('ss-auth-expired', (e) => {
    clearAuthState(e?.detail?.message || '')
  })
}

async function refreshMyBookingIds() {
  if (!token.value) {
    myBookingIds.value = new Set()
    return []
  }
  try {
    const res = await gasPost('findApplies', {}, token.value)
    const list = res.list || []
    myBookingIds.value = new Set(list.map((b) => b.bookingId))
    return list
  } catch {
    return []
  }
}

async function verifySession() {
  if (!token.value) return
  try {
    const me = await gasPost('getMe', {}, token.value)
    user.value = me
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(USER_KEY, JSON.stringify(me))
    }
    await refreshMyBookingIds()
  } catch (err) {
    if (err?.code === 'UNAUTHORIZED' || err?.code === 'SESSION_EXPIRED') {
      clearAuthState()
    }
  }
}

async function login(empId, password) {
  authMessage.value = ''
  const res = await gasPost('login', { empId: String(empId || '').trim(), password })
  token.value = res.token
  user.value = res.user
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(TOKEN_KEY, res.token)
    localStorage.setItem(USER_KEY, JSON.stringify(res.user))
  }
  await refreshMyBookingIds()
  return res
}

async function logout() {
  const cur = token.value
  clearAuthState()
  if (cur) {
    try {
      await gasPost('logout', {}, cur)
    } catch {}
  }
}

export function useAuth() {
  return {
    token,
    user,
    myBookingIds,
    authMessage,
    isLoggedIn,
    isScheduler,
    isAdmin,
    isSuperAdmin,
    login,
    logout,
    verifySession,
    refreshMyBookingIds,
    clearAuthState
  }
}
