// The styles and characters on the settings page.

import { useEffect, useId, useState, type ReactNode } from 'react'
import type { Preset } from '../wire.ts'
import { explain, type Translate } from './locales.ts'
import { Row } from './settings.tsx'
import { call, short } from './store.ts'

type Draft = Partial<Preset> & Pick<Preset, 'kind'>

export function PresetList({ t }: { t: Translate }): ReactNode {
  const [all, setAll] = useState<Preset[]>([])
  const [draft, setDraft] = useState<Draft>()
  const [leaving, setLeaving] = useState<string>()
  const [error, setError] = useState<string>()
  const attempt = async (work: () => Promise<unknown>): Promise<void> => {
    setError(undefined)
    try { await work(); setAll(await call<Preset[]>('presets')) } catch (problem) { setError(problem instanceof Error ? problem.message : String(problem)) }
  }
  useEffect(() => { void attempt(async () => {}) }, [])
  return (
    <section>
      <h3>{t('preset.title')}</h3>
      <p className="dcc-hint">{t('preset.hint')}</p>
      {all.map((one) => (
        <Row key={one.id} title={one.name} hint={[t(`preset.${one.kind}`), ...(one.lora === undefined ? [] : [short(one.lora)]), ...(one.words === undefined ? [] : [one.words])].join(' · ')}>
          {leaving === one.id
            ? <>
                <button type="button" className="dcc-btn" onClick={() => { setLeaving(undefined); void attempt(() => call('forget', { id: one.id })) }}>{t('preset.sure')}</button>
                <button type="button" className="dcc-btn" data-quiet onClick={() => { setLeaving(undefined) }}>{t('preset.cancel')}</button>
              </>
            : <>
                <button type="button" className="dcc-btn" aria-label={t('preset.change', { name: one.name })} onClick={() => { setDraft(one) }}>{t('edit')}</button>
                <button type="button" className="dcc-btn" data-quiet aria-label={t('preset.remove', { name: one.name })} onClick={() => { setLeaving(one.id) }}>{t('shelf.delete')}</button>
              </>}
        </Row>
      ))}
      {error !== undefined && <p className="dcc-bad" role="alert">{explain(error, t)}</p>}
      {draft === undefined
        ? <div className="dcc-actions"><button type="button" className="dcc-btn" onClick={() => { setDraft({ kind: 'style' }) }}>{t('preset.add')}</button></div>
        : <Editor key={draft.id ?? ''} before={draft} close={() => { setDraft(undefined); setError(undefined) }} save={(preset) => { void attempt(async () => { await call('preset', { preset }); setDraft(undefined) }) }} t={t} />}
    </section>
  )
}

function Editor({ before, save, close, t }: { before: Draft; save(preset: Draft): void; close(): void; t: Translate }): ReactNode {
  const [preset, setPreset] = useState(before)
  const [loras, setLoras] = useState<string[]>([])
  const id = useId()
  useEffect(() => { void call<string[]>('loras').then(setLoras, () => {}) }, [])
  const set = (more: Partial<Draft>): void => { setPreset((now) => ({ ...now, ...more })) }
  const choose = (lora: string): void => {
    set({ lora: lora === '' ? undefined : lora })
    if (!loras.includes(lora)) return
    // Only a start: what the person wrote themselves stays.
    void call<{ words?: string }>(`words?lora=${encodeURIComponent(lora)}`).then(({ words }) => { setPreset((now) => (now.lora === lora && (now.words ?? '') === '' ? { ...now, words } : now)) }, () => {})
  }
  return (
    <form className="dcc-setup" onSubmit={(event) => { event.preventDefault(); save(preset) }}>
      <Row title={t('preset.name')} id={`${id}name`}><input id={`${id}name`} type="text" autoFocus value={preset.name ?? ''} onChange={(event) => { set({ name: event.target.value }) }} /></Row>
      <Row title={t('preset.kind')} id={`${id}kind`}>
        <select id={`${id}kind`} value={preset.kind} onChange={(event) => { set({ kind: event.target.value as Preset['kind'] }) }}>
          <option value="style">{t('preset.style')}</option><option value="character">{t('preset.character')}</option>
        </select>
      </Row>
      <Row title={t('preset.lora')} hint={t('preset.loraHint')} id={`${id}lora`}>
        <input id={`${id}lora`} type="text" list={`${id}loras`} autoComplete="off" value={preset.lora ?? ''} onChange={(event) => { choose(event.target.value) }} />
        <datalist id={`${id}loras`}>{loras.map((name) => <option key={name} value={name} />)}</datalist>
      </Row>
      {preset.lora !== undefined && (
        <Row title={t('preset.strength')} id={`${id}strength`}><input id={`${id}strength`} type="number" min={-2} max={2} step={0.05} value={preset.strength ?? 1} onChange={(event) => { if (Number.isFinite(event.target.valueAsNumber)) set({ strength: event.target.valueAsNumber }) }} /></Row>
      )}
      <Row title={t('preset.words')} hint={t('preset.wordsHint')} id={`${id}words`}><textarea id={`${id}words`} rows={2} value={preset.words ?? ''} onChange={(event) => { set({ words: event.target.value }) }} /></Row>
      <div className="dcc-actions">
        <button type="submit" className="dcc-btn" disabled={(preset.name ?? '').trim() === ''}>{t('preset.save')}</button>
        <button type="button" className="dcc-btn" data-quiet onClick={close}>{t('preset.cancel')}</button>
      </div>
    </form>
  )
}
