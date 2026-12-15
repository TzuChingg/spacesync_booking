import { computed, ref } from 'vue'

const STORAGE_KEY = 'ss_theme_mode'
const saved = localStorage.getItem(STORAGE_KEY)
const themeMode = ref(saved === 'dark' || saved === 'light' || saved === 'auto' ? saved : 'auto')

const mediaQuery =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null

const systemDark = ref(mediaQuery ? mediaQuery.matches : true)

const effectiveTheme = computed(() => {
  if (themeMode.value === 'auto') {
    return systemDark.value ? 'dark' : 'light'
  }
  return themeMode.value
})

function applyTheme() {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', effectiveTheme.value)
    document.documentElement.setAttribute('data-bs-theme', effectiveTheme.value)
  }
}

if (mediaQuery) {
  const onChange = (e) => {
    systemDark.value = e.matches
    applyTheme()
  }
  if (mediaQuery.addEventListener) {
    mediaQuery.addEventListener('change', onChange)
  } else if (mediaQuery.addListener) {
    mediaQuery.addListener(onChange)
  }
}

applyTheme()

export function useTheme() {
  function setTheme(mode) {
    themeMode.value = mode
    localStorage.setItem(STORAGE_KEY, mode)
    applyTheme()
  }

  function cycleTheme() {
    const order = ['auto', 'light', 'dark']
    const next = order[(order.indexOf(themeMode.value) + 1) % order.length]
    setTheme(next)
  }

  return {
    themeMode,
    effectiveTheme,
    setTheme,
    cycleTheme
  }
}
