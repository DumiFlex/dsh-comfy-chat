import type { ReactNode } from 'react'

const PATHS = {
  check: 'M3.5 8.5 6.5 11.5 12.5 4.5',
  open: 'M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9',
  aside: 'M2.5 3h11v10h-11zM9.5 3v10',
  upscale: 'M2.5 9.5v4h4v-4zM6.5 2.5h7v7M13.5 2.5 8 8',
  vary: 'M2.5 2.5h7v7h-7zM12.5 6v6.5H6',
  edit: 'M10.5 3 13 5.5 5.5 13 2.5 13.5 3 10.5z',
  close: 'M4 4l8 8M12 4l-8 8',
  back: 'M9.5 3.5 5 8l4.5 4.5',
  retry: 'M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3',
  images: 'M2.5 5.5h8v8h-8zM5.5 5.5v-3h8v8h-3M2.5 11.5 5 9l5 4.5',
  chat: 'M2.5 3.5h11v7.5H7.5L4.5 13.5V11h-2z',
  trash: 'M3 4.5h10M6.5 4.5v-2h3v2M4.5 4.5l.5 9h6l.5-9',
  download: 'M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13.5h10',
  more: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  again: 'M2.5 2.5h7v7h-7zM11.5 8.5v5M9 11h5',
  compare: 'M8 2v12M6 3.5H2.5v9H6M10 3.5h3.5v9H10',
  tune: 'M2.5 4.5h6M12 4.5h1.5M2.5 11.5h1.5M7.5 11.5h6M10.2 2.8v3.4M5.8 9.8v3.4',
  finish: 'M8 2.5 9.4 6.6 13.5 8 9.4 9.4 8 13.5 6.6 9.4 2.5 8 6.6 6.6z',
  combine: 'M6 3.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM10 3.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9z',
  copy: 'M5.5 5.5h8v8h-8zM10.5 2.5h-8v8',
  text: 'M3 4h10M3 8h10M3 12h6',
  hide: 'M2 8s2-4 6-4 6 4 6 4-2 4-6 4-6-4-6-4zM3 13 13 3',
} as const
export type IconName = keyof typeof PATHS

export const Icon = ({ name, size = 16 }: { name: keyof typeof PATHS; size?: number }): ReactNode => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={PATHS[name]} /></svg>
)
