<template>
  <!-- 阻斷式全螢幕 Loading Modal（用於登入或不可中斷操作） -->
  <div
    v-if="modal"
    class="loading-modal-backdrop d-flex align-items-center justify-content-center"
    role="dialog"
    aria-modal="true"
    aria-busy="true"
  >
    <div class="card shadow-lg text-center p-4 loading-modal-box">
      <div class="spinner-border text-warning mx-auto mb-3" style="width: 2.5rem; height: 2.5rem;" role="status">
        <span class="visually-hidden">{{ t('common.loadingShort') }}</span>
      </div>
      <div class="fw-bold fs-6">{{ text || t('common.loading') }}</div>
    </div>
  </div>

  <!-- 一般行內 / 橫幅 Loading -->
  <div
    v-else
    class="d-flex align-items-center justify-content-center gap-2 rounded-3 border px-3 py-2 mb-3 bg-body-secondary"
    :class="{ 'w-100': overlay }"
    role="status"
  >
    <div class="spinner-border spinner-border-sm text-warning" aria-hidden="true"></div>
    <span class="fw-semibold small">{{ text || t('common.loading') }}</span>
  </div>
</template>

<script setup>
import { useI18n } from '../composables/useI18n'

defineProps({
  text: { type: String, default: '' },
  overlay: { type: Boolean, default: false },
  modal: { type: Boolean, default: false }
})

const { t } = useI18n()
</script>

<style scoped>
.loading-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2000;
  background: rgba(0, 0, 0, 0.62);
  backdrop-filter: blur(2px);
}
.loading-modal-box {
  min-width: 260px;
  max-width: 90vw;
}
</style>
