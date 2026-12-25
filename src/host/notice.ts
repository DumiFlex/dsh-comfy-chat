// Tells the chat model what the user picked and clicked, together with the
// user's next message. It never starts a model turn by itself.

import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import { fromDsh } from './config.ts'
import { sessionIdOf, type AgentLike } from './dsh.ts'
import { isRecord } from './graph.ts'
import type { Studio } from './studio.ts'
import { ID } from '../wire.ts'

type MakeMessage = (input: { source: Record<string, unknown>; content: { type: 'text'; text: string }[] }) => unknown

/** DSH's own function when it can be found; otherwise the same shape by hand. A message without an id breaks a saved chat. */
export async function messageMaker(): Promise<MakeMessage> {
  const path = fromDsh('@deepseek-ai/dsh-llm')
  if (path !== undefined) {
    try {
      const { createUserMessage } = await import(pathToFileURL(path).href) as { createUserMessage?: MakeMessage }
      if (typeof createUserMessage === 'function') return createUserMessage
    } catch { /* fall through */ }
  }
  return (input) => Object.freeze({ id: randomUUID(), role: 'user', ...input })
}

function picturesIn(message: unknown): { name: string; id: string }[] {
  const content = isRecord(message) && Array.isArray(message.content) ? message.content : []
  return content.flatMap((part) => {
    const attachment = isRecord(part) && isRecord(part.attachment) ? part.attachment : {}
    return typeof attachment.name === 'string' && typeof attachment.attachmentId === 'string' ? [{ name: attachment.name, id: attachment.attachmentId }] : []
  })
}

export function registerNotice(ctx: Context, studio: Studio): void {
  let maker: Promise<MakeMessage> | undefined
  type Decision = { kind: 'enter'; messages: unknown[] } | { kind: 'reject' }
  const on = ctx.on.bind(ctx) as unknown as (event: string, handler: (payload: { agent: AgentLike }, next: () => Promise<Decision>) => Promise<Decision>, options: { prepend: boolean }) => void
  on('agent/pre-step', async ({ agent }, next) => {
    const decision = await next()
    if (decision.kind === 'reject') return decision
    // An error in this hook would fail the user's whole turn.
    try {
      for (const { name, id } of decision.messages.flatMap(picturesIn)) studio.sawPicture(sessionIdOf(agent), name, id)
      const news = studio.briefing(sessionIdOf(agent))
      if (news === undefined) return decision
      const make = await (maker ??= messageMaker())
      const message = make({ source: { kind: ID, form: 'notice', summary: 'Image picks and results' }, content: [{ type: 'text', text: news.text }] })
      const result = { ...decision, messages: [...decision.messages, message] }
      news.seen()
      return result
    } catch (error) {
      console.warn(`[${ID}] could not tell the model about picked images: ${String(error)}`)
      return decision
    }
  }, { prepend: true })
}
