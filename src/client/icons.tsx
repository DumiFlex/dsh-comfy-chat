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
  download: 'M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13.5h10',
} as const

export const Icon = ({ name }: { name: keyof typeof PATHS }): ReactNode => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={PATHS[name]} /></svg>
)
