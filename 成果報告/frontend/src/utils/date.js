/**
 * 將 Date 物件格式化為本地時區 YYYY-MM-DD（避免 toISOString() 轉 UTC 導致日期少一天）
 */
export function formatLocalDate(d = new Date()) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * 取得今天本地日期字串 YYYY-MM-DD
 */
export function getTodayStr() {
  return formatLocalDate(new Date())
}

/**
 * 本地日期加減天數，回傳 YYYY-MM-DD
 */
export function addDaysLocal(dateStr, days) {
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number)
  const dt = new Date(y, m - 1, d + days)
  return formatLocalDate(dt)
}
