<script setup lang="ts">
/** 获取图标名称及其显示尺寸 */
const props = withDefaults(defineProps<{ name: string; size?: number }>(), { size: 20 })
const paths: Record<string, string> = {
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.5 1.5 M17.5 17.5l1.5 1.5 M5 19l1.5-1.5 M17.5 6.5l1.5-1.5',
  moon: 'M21 13a9 9 0 1 1-10-10 7 7 0 0 0 10 10z',
  chat: 'M21 11a8 8 0 0 1-8 8H7l-4 3v-7a8 8 0 1 1 18-4z M8 10h.01 M12 10h.01 M16 10h.01',
  cloud: 'M6 18a4 4 0 0 1-1-8 7 7 0 0 1 13-2 5 5 0 0 1 0 10z',
  webhook: 'M8 6h8 M16 6l-3-3 M16 6l-3 3 M16 18H8 M8 18l3-3 M8 18l3 3 M4 8v8 M20 8v8',
  home: 'm3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z M9 21v-8h6v8',
  shield: 'M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6z m-4 9 3 3 5-6',
  devices: 'M3 4h18v12H3z M8 21h8 m-4-5v5',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71 M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  chart: 'M3 3v18h18 M7 17v-5h3v5z M13 17V8h3v9z M19 17V4h3v13z',
  review: 'M9 4H5v17h14V4h-4 M9 2h6v4H9z m-1 8 3 3 5-6',
  server: 'M3 3h18v7H3z M3 14h18v7H3z M7 6.5h.01 M7 17.5h.01 M12 6.5h5 M12 17.5h5',
  plug: 'M8 3v5 M16 3v5 M6 8h12v4a6 6 0 0 1-12 0z M12 18v4',
  puzzle:
    'M3 3h5v1a2 2 0 1 1 4 0V3h7v5h1a2 2 0 1 1 0 4h-1v7h-7v-1a2 2 0 1 0-4 0v1H3v-7h1a2 2 0 1 0 0-4H3z',
  sliders: 'M4 7h4 M12 7h8 M4 17h8 M16 17h4 M8 4v6h4V4z M12 14v6h4v-6z',
  arrow: 'M5 12h14 m-5-5 5 5-5 5',
  logout: 'M9 4H4v16h5 M9 12h12 m-4-4 4 4-4 4',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  key: 'M14 3a7 7 0 1 1-5 12l-6 6H1v-4l6-6a7 7 0 0 1 7-8z M16 7h.01',
  mail: 'M3 5h18v14H3z m0 0 9 8 9-8',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M4 21v-2a8 8 0 0 1 16 0v2',
  'id-card':
    'M3 5h18v14H3z M10 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0z M5 16a3 3 0 0 1 6 0 M14 10h4 M14 14h4',
  users:
    'M15 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M3 21v-2a8 8 0 0 1 16 0v2 M19 4a4 4 0 0 1 0 8 M22 21v-2a8 8 0 0 0-3-6',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M12 7v5l3 2',
  alert: 'M12 3 2 21h20z M12 9v5 M12 17h.01',
  check: 'm5 12 4 4L19 6',
  plus: 'M12 5v14 M5 12h14',
  search: 'M18 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0z m-2 6 5 5',
  external: 'M14 3h7v7 m0-7L10 14 M10 3H3v18h18v-7',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  close: 'm6 6 12 12 M18 6 6 18',
  fingerprint: 'M8 16v-5a4 4 0 0 1 8 0v6 M4 13v-2a8 8 0 0 1 16 0v3 M12 10v10 M8 19v2 M16 20v1',
  phone: 'M7 2h10v20H7z M11 18h2',
  laptop: 'M4 6h16v10H4z M2 19h20',
  camera: 'M4 7h4l2-2h4l2 2h4v12H4z M12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eye: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  'eye-off': [
    'M3 3l18 18',
    'M10.6 10.6a2 2 0 0 0 2.8 2.8',
    'M9.9 5.1A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a17.7 17.7 0 0 1-3.4 4.3',
    'M6.6 6.6A17.7 17.7 0 0 0 2 12s3.5 7 10 7a10.6 10.6 0 0 0 4.3-.9',
  ].join(' '),
  'chevron-right': 'm9 6 6 6-6 6',
  audit: 'M6 3h12v18H6z M9 7h6 M9 11h6 M9 15h4',
  copy: 'M8 8h13v13H8z M16 8V3H3v13h5',
}
</script>
<template>
  <svg
    :width="props.size"
    :height="props.size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="paths[props.name] || paths.grid" />
  </svg>
</template>
