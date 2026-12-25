// A notice of the browser or the computer when images are finished, for people who
// went on to something else. Nothing here runs unless it is turned on.

import type { Finished, Settings } from '../wire.ts'
import type { Translate } from './locales.ts'
import type { Form } from './settings.tsx'
import { call } from './store.ts'

const EVERY_MS = 3000

/** Whether notices may be shown; asks the person if they never decided. */
export async function allowed(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false
  return (Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission) === 'granted'
}

export function notify(form: Form, t: Translate, visit: (session: string) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let at = ''
  let on = false
  const look = async (): Promise<void> => {
    const next = await call<Finished>(`finished?at=${at}`).catch(() => undefined)
    if (!on) return
    if (next !== undefined) {
      at = String(next.at)
      // Whoever looks at DSH sees the images arrive.
      if (!document.hasFocus()) for (const chat of next.chats) show(chat)
    }
    timer = setTimeout(() => void look(), EVERY_MS)
  }
  const show = ({ session, count, prompt }: Finished['chats'][number]): void => {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    // The same name in every window of DSH, so there is only one notice.
    const notice = new Notification(t(count > 0 ? 'notice.title' : 'notice.failed'), { body: prompt.slice(0, 120), tag: `dsh-comfy-chat-${session}` })
    notice.onclick = () => { window.focus(); visit(session); notice.close() }
  }
  const follow = (): void => {
    const wanted = (form.getSnapshot().value as Partial<Settings> | undefined)?.notify === true
    if (wanted === on) return
    on = wanted
    clearTimeout(timer)
    at = ''
    if (on) void look()
  }
  const leave = form.subscribe(follow)
  follow()
  return () => { on = false; clearTimeout(timer); leave() }
}
