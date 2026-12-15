<template>
  <div class="app-shell" :style="{ zoom: fontScale, '--topbar-height': `${topbarHeight}px` }">
    <header ref="topbarRef" class="topbar">
      <div class="brand-group">
        <div class="eyebrow">{{ t('app.eyebrow') }}</div>
        <h1 class="brand-title">{{ t('app.title') }}</h1>
      </div>

      <nav class="nav-group">
        <template v-if="isLoggedIn">
          <router-link to="/" class="nav-link" active-class="active">{{ t('app.navHome') }}</router-link>
          <router-link to="/status" class="nav-link" active-class="active">{{ t('app.navStatus') }}</router-link>
          <router-link v-if="isScheduler" to="/admin" class="nav-link" active-class="active">{{ t('app.navAdmin') }}</router-link>
        </template>
        <button class="btn secondary sm desktop-only-control" @click="cycleTheme" :title="themeLabel">
          {{ themeIcon }} {{ themeLabel }}
        </button>
        <button class="btn secondary sm desktop-only-control" @click="toggleLocale">
          🌐 {{ t('app.langLabel') }}
        </button>
        <div class="fs-controls desktop-only-control" :aria-label="t('app.fontScaleLabel')">
          <button class="btn secondary sm" @click="adjustFont(-0.1)">A-</button>
          <span class="fs-label">{{ Math.round(fontScale * 100) }}%</span>
          <button class="btn secondary sm" @click="adjustFont(0.1)">A+</button>
        </div>

        <!-- 手機版：⚙️ 顯示設定下拉選單 -->
        <div ref="displayMenuRef" class="user-menu-wrap mobile-only-control">
          <button
            type="button"
            class="btn secondary sm"
            :aria-expanded="displayMenuOpen"
            @click="displayMenuOpen = !displayMenuOpen; userMenuOpen = false"
          >
            ⚙️ {{ t('app.displaySettings') }} ▾
          </button>
          <div v-if="displayMenuOpen" class="user-dropdown">
            <button type="button" class="ud-item" @click="cycleTheme">
              {{ themeIcon }} {{ themeLabel }}
            </button>
            <button type="button" class="ud-item" @click="toggleLocale">
              🌐 {{ t('app.langLabel') }}
            </button>
            <div class="ud-divider"></div>
            <div class="ud-font-row">
              <span class="ud-emp">{{ t('app.fontScaleLabel') }}</span>
              <div class="fs-controls">
                <button type="button" class="btn secondary sm" @click="adjustFont(-0.1)">A-</button>
                <span class="fs-label">{{ Math.round(fontScale * 100) }}%</span>
                <button type="button" class="btn secondary sm" @click="adjustFont(0.1)">A+</button>
              </div>
            </div>
          </div>
        </div>

        <div v-if="isLoggedIn" ref="userMenuRef" class="user-menu-wrap">
          <button
            type="button"
            class="user-avatar-btn"
            :aria-expanded="userMenuOpen"
            @click="userMenuOpen = !userMenuOpen; displayMenuOpen = false"
          >
            <span class="avatar-circle">{{ avatarInitial }}</span>
            <span class="greeting-text">{{ t('app.greeting', { name: user?.name || user?.empId || '' }) }}</span>
            <span class="caret">▾</span>
          </button>

          <div v-if="userMenuOpen" class="user-dropdown">
            <div class="ud-header">
              <div class="ud-name">{{ user?.name }} <span class="ud-emp">({{ user?.empId }})</span></div>
              <div class="ud-meta">{{ roleLabel }}<template v-if="user?.unit"> · {{ user.unit }}</template></div>
            </div>
            <button type="button" class="ud-item" @click="goProfile('info')">
              👤 {{ t('profile.infoTab') }}
            </button>
            <button type="button" class="ud-item" @click="goProfile('password')">
              🔑 {{ t('profile.passwordTab') }}
            </button>
            <div class="ud-divider"></div>
            <button type="button" class="ud-item ud-danger" @click="handleLogout">
              🚪 {{ t('auth.logoutBtn') }}
            </button>
          </div>
        </div>
      </nav>
    </header>

    <main>
      <section v-if="!isLoggedIn" class="card global-login-card">
        <LoadingSpinner v-if="loggingIn" modal :text="t('auth.loggingIn')" />
        <h2>{{ t('auth.loginTitle') }}</h2>
        <p class="login-desc">{{ t('auth.loginDesc') }}</p>
        <form class="login-form" @submit.prevent="submitGlobalLogin">
          <label>{{ t('auth.empIdLabel') }}</label>
          <input
            v-model="loginEmpId"
            type="text"
            class="input"
            required
            autocomplete="username"
            :placeholder="t('auth.empIdPlaceholder')"
          />
          <label>{{ t('auth.passwordLabel') }}</label>
          <input
            v-model="loginPassword"
            type="password"
            class="input"
            required
            autocomplete="current-password"
            :placeholder="t('auth.passwordPlaceholder')"
          />
          <div v-if="loginError || authMessage" class="login-err">{{ loginError || authMessage }}</div>
          <button class="btn" type="submit" :disabled="loggingIn">{{ t('auth.loginBtn') }}</button>
        </form>
      </section>
      <router-view v-else />
    </main>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import LoadingSpinner from './components/LoadingSpinner.vue'
import { useAuth } from './composables/useAuth'
import { useTheme } from './composables/useTheme'
import { useI18n } from './composables/useI18n'

const router = useRouter()
const { themeMode, cycleTheme } = useTheme()
const { t, toggleLocale } = useI18n()
const { user, authMessage, isLoggedIn, isScheduler, login, logout, verifySession } = useAuth()

const loginEmpId = ref('')
const loginPassword = ref('')
const loginError = ref('')
const loggingIn = ref(false)
const userMenuOpen = ref(false)
const userMenuRef = ref(null)
const displayMenuOpen = ref(false)
const displayMenuRef = ref(null)

const avatarInitial = computed(() => {
  const n = String(user.value?.name || user.value?.empId || '?').trim()
  return n ? n.slice(0, 1).toUpperCase() : '?'
})

const roleLabel = computed(() => {
  const map = {
    user: t('auth.roleUser'),
    staff: t('auth.roleStaff'),
    admin: t('auth.roleAdmin'),
    superadmin: t('auth.roleSuperadmin')
  }
  return map[user.value?.role] || user.value?.role || ''
})

function goProfile(tabName) {
  userMenuOpen.value = false
  router.push({ path: '/profile', query: { tab: tabName } })
}

function handleDocClick(e) {
  if (userMenuOpen.value && userMenuRef.value && !userMenuRef.value.contains(e.target)) {
    userMenuOpen.value = false
  }
  if (displayMenuOpen.value && displayMenuRef.value && !displayMenuRef.value.contains(e.target)) {
    displayMenuOpen.value = false
  }
}

async function submitGlobalLogin() {
  loginError.value = ''
  loggingIn.value = true
  try {
    await login(loginEmpId.value, loginPassword.value)
    loginPassword.value = ''
  } catch (err) {
    loginError.value = err.message || '登入失敗'
  } finally {
    loggingIn.value = false
  }
}

async function handleLogout() {
  userMenuOpen.value = false
  await logout()
  router.push('/')
}

const themeIcon = computed(() => {
  if (themeMode.value === 'light') return '☀️'
  if (themeMode.value === 'dark') return '🌙'
  return '🖥️'
})

const themeLabel = computed(() => {
  if (themeMode.value === 'light') return t('app.themeLight')
  if (themeMode.value === 'dark') return t('app.themeDark')
  return t('app.themeAuto')
})

const saved = Number(localStorage.getItem('ss_font_scale') || 1)
const fontScale = ref(saved >= 0.8 && saved <= 1.4 ? saved : 1)
const topbarRef = ref(null)
const topbarHeight = ref(73)
let topbarObserver = null

function updateTopbarHeight() {
  if (topbarRef.value) {
    topbarHeight.value = topbarRef.value.offsetHeight || 73
  }
}

onMounted(() => {
  updateTopbarHeight()
  verifySession()
  if (typeof document !== 'undefined') {
    document.addEventListener('click', handleDocClick)
  }
  if (typeof ResizeObserver !== 'undefined' && topbarRef.value) {
    topbarObserver = new ResizeObserver(updateTopbarHeight)
    topbarObserver.observe(topbarRef.value)
  }
})

onBeforeUnmount(() => {
  if (typeof document !== 'undefined') {
    document.removeEventListener('click', handleDocClick)
  }
  if (topbarObserver) {
    topbarObserver.disconnect()
    topbarObserver = null
  }
})

function adjustFont(delta) {
  const next = Math.min(1.4, Math.max(0.8, Number((fontScale.value + delta).toFixed(1))))
  fontScale.value = next
  localStorage.setItem('ss_font_scale', String(next))
}
</script>

<style scoped>
.topbar {
  position: sticky;
  top: 0;
  z-index: 90;
  background: var(--bg);
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
  padding-top: 12px;
  padding-bottom: 14px;
  margin-bottom: 18px;
  border-bottom: 2px solid var(--accent);
}
.eyebrow {
  font-size: 11px;
  letter-spacing: 0.2em;
  color: var(--accent);
  font-weight: 700;
}
.brand-title {
  margin: 2px 0 0;
  font-size: 22px;
  font-weight: 800;
}
.nav-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.nav-link {
  text-decoration: none;
  color: var(--ink-soft);
  padding: 7px 14px;
  border-radius: 8px;
  border: 1px solid var(--line);
  font-size: 14px;
  font-weight: 600;
  background: var(--surface);
}
.nav-link.active {
  background: var(--accent);
  color: var(--accent-ink);
  border-color: var(--accent);
}
.fs-controls {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: 6px;
}
.fs-label {
  font-size: 12px;
  color: var(--ink-soft);
  min-width: 40px;
  text-align: center;
}
.user-menu-wrap {
  position: relative;
}
.user-avatar-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 10px 4px 5px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--surface-elevated);
  color: var(--ink);
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}
.user-avatar-btn:hover {
  border-color: var(--accent);
}
.avatar-circle {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--accent);
  color: var(--accent-ink);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 800;
}
.greeting-text {
  white-space: nowrap;
}
.caret {
  font-size: 11px;
  color: var(--ink-soft);
}
.user-dropdown {
  position: absolute;
  right: 0;
  top: calc(100% + 6px);
  min-width: 210px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 12px;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
  padding: 6px;
  z-index: 120;
}
.ud-header {
  padding: 8px 10px;
  border-bottom: 1px solid var(--line);
  margin-bottom: 4px;
}
.ud-name {
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
}
.ud-emp {
  font-size: 12px;
  color: var(--ink-soft);
  font-weight: 500;
}
.ud-meta {
  font-size: 12px;
  color: var(--accent);
  margin-top: 2px;
}
.ud-item {
  width: 100%;
  text-align: left;
  background: transparent;
  border: none;
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink);
  cursor: pointer;
}
.ud-item:hover {
  background: var(--surface-elevated);
}
.ud-divider {
  height: 1px;
  background: var(--line);
  margin: 4px 0;
}
.ud-danger {
  color: var(--danger);
}
.global-login-card {
  max-width: 440px;
  margin: 36px auto;
}
.global-login-card h2 {
  margin: 0 0 6px;
  color: var(--accent);
}
.login-desc {
  margin: 0 0 16px;
  font-size: 13.5px;
  color: var(--ink-soft);
}
.login-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.login-form label {
  font-size: 13px;
  font-weight: 700;
  color: var(--ink-soft);
}
.login-err {
  background: rgba(255, 123, 114, 0.14);
  border: 1px solid var(--danger);
  color: var(--danger);
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 13px;
}
.mobile-only-control {
  display: none;
}
.ud-font-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
}
@media (max-width: 768px) {
  .desktop-only-control {
    display: none;
  }
  .mobile-only-control {
    display: block;
  }
  .topbar {
    gap: 8px;
    padding-top: 8px;
    padding-bottom: 10px;
    margin-bottom: 12px;
  }
  .eyebrow {
    display: none;
  }
  .brand-title {
    font-size: 17px;
  }
  .nav-group {
    width: 100%;
    gap: 6px;
  }
  .nav-link {
    padding: 5px 10px;
    font-size: 13px;
    white-space: nowrap;
  }
  .greeting-text {
    display: none;
  }
}
</style>
