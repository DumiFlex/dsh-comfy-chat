// The "…" menu of one image, the same in the chat and on the page of all images.
// DSH's own menu does the placing, the keyboard and the look.

import { Menu, type MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useEffect, useState, type ReactNode } from 'react'
import type { ImageView } from '../wire.ts'
import { Icon, type IconName } from './icons.tsx'
import type { Translate } from './locales.ts'
import { downloadUrl, imageUrl } from './store.ts'

export type Choice = 'finish' | 'again' | 'edit' | 'compare' | 'copyImage' | 'copyPrompt' | 'download' | 'hide'
const ICONS: Record<Choice, IconName> = { finish: 'finish', again: 'again', edit: 'edit', compare: 'compare', copyImage: 'copy', copyPrompt: 'text', download: 'download', hide: 'hide' }

/** Saves without leaving the page; the DSH side gives the file its name. */
export function save(address: string): void {
  const link = document.createElement('a')
  link.href = address
  link.download = ''
  document.body.append(link)
  link.click()
  link.remove()
}

/** Browsers take only PNG on the clipboard. */
async function asPng(address: string): Promise<Blob> {
  const blob = await (await fetch(address)).blob()
  if (blob.type === 'image/png') return blob
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  return new Promise((done, fail) => { canvas.toBlob((png) => { if (png === null) fail(new Error('no picture')); else done(png) }) })
}

interface Props {
  image: Pick<ImageView, 'id' | 'n' | 'prompt' | 'hidden'>
  /** What this image can do here, in the order of the menu. */
  choices: Choice[]
  t: Translate
  run(choice: Exclude<Choice, 'copyImage' | 'copyPrompt' | 'download'>): void
  failed(message: string): void
}

export function ImageMenu({ image, choices, t, run, failed }: Props): ReactNode {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return undefined
    const timer = setTimeout(() => { setCopied(false) }, 1500)
    return () => { clearTimeout(timer) }
  }, [copied])
  const copy = async (work: () => Promise<void>): Promise<void> => {
    // Without https or localhost a browser offers no clipboard at all.
    try { await work(); setCopied(true) } catch { failed('The browser did not allow copying.') }
  }
  const select = (id: string): void => {
    setOpen(false)
    switch (id as Choice) {
      // Safari only allows this when the picture is promised inside the click.
      case 'copyImage': void copy(async () => navigator.clipboard.write([new ClipboardItem({ 'image/png': asPng(imageUrl({ id: image.id }, false)) })])); return
      case 'copyPrompt': void copy(async () => navigator.clipboard.writeText(image.prompt)); return
      case 'download': save(downloadUrl(image)); return
      default: run(id as Parameters<Props['run']>[0])
    }
  }
  const items = choices.map((id): MenuEntry => ({ id, icon: <Icon name={id === 'hide' && image.hidden === true ? 'open' : ICONS[id]} />, label: t(id === 'hide' && image.hidden === true ? 'menu.unhide' : `menu.${id}`) }))
  const label = copied ? t('copied') : t('more', { n: image.n })
  return (
    <Menu open={open} portal autoFocus align="start" items={items} onSelect={select} onClose={() => { setOpen(false) }} anchor={
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={() => { setOpen(!open) }}><Icon name={copied ? 'check' : 'more'} /></button>
    } />
  )
}
