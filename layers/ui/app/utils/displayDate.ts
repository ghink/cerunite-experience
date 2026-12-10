/** 为当前界面语言格式化时间戳 */
export function displayDate(value: string | number | undefined): string {
  if (!value) return '—'
  const date = new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value)
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat(useLocale().locale.value, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date)
}
