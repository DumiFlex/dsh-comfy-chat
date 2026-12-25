// The parts of DSH this plugin touches, written down as narrow types. The full
// packages change between DSH versions; these few members are what is relied on.

import type { Context } from '@deepseek-ai/cordis'

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json | undefined }

export interface Attachment { attachmentId: string; mediaType: string; bytes: number; width: number; height: number; name?: string }
export type Content = { type: 'text'; text: string } | { type: 'image'; attachment: Attachment }

export interface AgentLike { id: unknown; session: { id?: unknown; header?: { cwd?: unknown } } }
export interface Execution { rootCallId?: unknown; callId: unknown; agent?: AgentLike; signal: AbortSignal }

export interface Tool {
  name: string
  description: string
  parameters: Record<string, unknown>
  host: 'independent'
  output: { schema: Record<string, unknown>; render(args: unknown, value: any): Content[] }
  execute(args: any, exec: Execution): Promise<unknown>
}

export interface Tools { register(tool: Tool): () => void }
export interface Attachments { saveImage(input: { data: Uint8Array; mediaType: string; name?: string }): Promise<Attachment> }
export interface Credentials { resolve(name: string): Promise<{ value?: unknown } | undefined> | { value?: unknown } | undefined }

/** Services are looked up by name so that a DSH without one of them still loads the plugin. */
export const service = <T>(ctx: Context, name: string): T | undefined => (ctx as unknown as { get(name: string): T | undefined }).get(name)

export const sessionIdOf = (agent: AgentLike | undefined): string => String(agent?.session.id ?? agent?.id ?? '')
