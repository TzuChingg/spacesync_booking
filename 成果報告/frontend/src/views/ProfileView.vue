<template>
  <div>
    <LoadingSpinner v-if="loading" modal :text="t('common.syncing')" />

    <section class="card profile-card">
      <div class="profile-head">
        <h2>{{ t('profile.title') }}</h2>
        <div class="profile-tabs">
          <button
            type="button"
            class="btn sm"
            :class="tab === 'info' ? '' : 'secondary'"
            @click="tab = 'info'"
          >
            {{ t('profile.infoTab') }}
          </button>
          <button
            type="button"
            class="btn sm"
            :class="tab === 'password' ? '' : 'secondary'"
            @click="tab = 'password'"
          >
            {{ t('profile.passwordTab') }}
          </button>
        </div>
      </div>

      <!-- 個人資訊分頁 -->
      <div v-if="tab === 'info'" class="info-grid">
        <div class="info-row">
          <span class="info-label">{{ t('profile.empId') }}</span>
          <strong>{{ user?.empId || '—' }}</strong>
        </div>
        <div class="info-row">
          <span class="info-label">{{ t('profile.name') }}</span>
          <strong>{{ user?.name || '—' }}</strong>
        </div>
        <div class="info-row">
          <span class="info-label">{{ t('profile.unit') }}</span>
          <strong>{{ user?.unit || '—' }}</strong>
        </div>
        <div class="info-row">
          <span class="info-label">{{ t('profile.role') }}</span>
          <span class="badge ok">{{ roleLabel }}</span>
        </div>
      </div>

      <!-- 密碼修改分頁 -->
      <form v-else class="pw-form" @submit.prevent="submitChangePassword">
        <div class="fld">
          <label>{{ t('profile.oldPassword') }}</label>
          <input v-model="oldPassword" type="password" class="input" required :placeholder="t('profile.oldPwPlaceholder')" />
        </div>
        <div class="fld">
          <label>{{ t('profile.newPassword') }}</label>
          <input v-model="newPassword" type="password" class="input" required minlength="8" :placeholder="t('profile.newPwPlaceholder')" />
        </div>
        <div class="fld">
          <label>{{ t('profile.confirmPassword') }}</label>
          <input v-model="confirmPassword" type="password" class="input" required minlength="8" :placeholder="t('profile.confirmPwPlaceholder')" />
        </div>

        <div v-if="errMsg" class="err-box">{{ errMsg }}</div>
        <div v-if="okMsg" class="badge ok">{{ okMsg }}</div>

        <div>
          <button class="btn" type="submit" :disabled="loading">{{ t('profile.savePasswordBtn') }}</button>
        </div>
      </form>
    </section>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { gasPost } from '../services/api'
import LoadingSpinner from '../components/LoadingSpinner.vue'
import { useAuth } from '../composables/useAuth'
import { useI18n } from '../composables/useI18n'

const route = useRoute()
const { t } = useI18n()
const { token, user } = useAuth()

const tab = ref(route.query.tab === 'password' ? 'password' : 'info')
watch(() => route.query.tab, (val) => {
  tab.value = val === 'password' ? 'password' : 'info'
})
const loading = ref(false)
const oldPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')
const errMsg = ref('')
const okMsg = ref('')

const roleLabel = computed(() => {
  const r = user.value?.role || 'user'
  const map = {
    user: t('auth.roleUser'),
    staff: t('auth.roleStaff'),
    admin: t('auth.roleAdmin'),
    superadmin: t('auth.roleSuperadmin')
  }
  return map[r] || r
})

async function submitChangePassword() {
  errMsg.value = ''
  okMsg.value = ''
  if (newPassword.value.length < 8) {
    errMsg.value = t('profile.pwTooShort')
    return
  }
  if (newPassword.value !== confirmPassword.value) {
    errMsg.value = t('profile.pwMismatch')
    return
  }

  loading.value = true
  try {
    await gasPost('changePassword', {
      oldPassword: oldPassword.value,
      newPassword: newPassword.value
    }, token.value)
    okMsg.value = t('profile.pwUpdated')
    oldPassword.value = ''
    newPassword.value = ''
    confirmPassword.value = ''
  } catch (err) {
    errMsg.value = err.message || t('profile.pwFailed')
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.profile-card {
  max-width: 640px;
  margin: 0 auto;
}
.profile-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 16px;
}
.profile-head h2 {
  margin: 0;
  color: var(--accent);
}
.profile-tabs {
  display: flex;
  gap: 8px;
}
.info-grid {
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: var(--surface-elevated);
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 16px;
}
.info-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 6px 0;
  border-bottom: 1px solid var(--line);
}
.info-row:last-child {
  border-bottom: none;
}
.info-label {
  color: var(--ink-soft);
  font-weight: 700;
}
.pw-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.fld {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.fld label {
  font-size: 13px;
  font-weight: 700;
  color: var(--ink-soft);
}
.err-box {
  background: rgba(255, 123, 114, 0.14);
  border: 1px solid var(--danger);
  color: var(--danger);
  border-radius: 8px;
  padding: 10px 12px;
  font-size: 13px;
}
</style>
