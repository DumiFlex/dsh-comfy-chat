// The plugin's page under Plugins. Every control saves by itself.

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { DEFAULTS, MAX_IMAGES, type Connection, type PromptStyle, type Settings, type Spot, type SpotView, type WorkflowDetail, type WorkflowSetup, type WorkflowSummary } from '../wire.ts'
import { explain, workflowName, type Key, type Translate } from './locales.ts'
import { allowed } from './notify.ts'
import { PresetList } from './presets.tsx'
import { call } from './store.ts'

export interface Form {
  getSnapshot(): { status: 'loading' | 'ready' | 'unavailable'; value: unknown; writable: boolean }
  subscribe(listener: () => void): () => void
  set(field: string, value: unknown): Promise<boolean>
}

export const Row = ({ title, hint, children, id }: { title: string; hint?: ReactNode; children: ReactNode; id?: string }): ReactNode => (
  <div className="dcc-setting">
    <div><label htmlFor={id} className="dcc-label">{title}</label>{hint !== undefined && <p className="dcc-hint">{hint}</p>}</div>
    <div className="dcc-control">{children}</div>
  </div>
)

/** Text that is saved when it is left or confirmed, not at every key. */
function TextBox({ id, value, onSave, disabled, placeholder, rows, label }: { id?: string; value: string; onSave(value: string): void; disabled?: boolean; placeholder?: string; rows?: number; label?: string }): ReactNode {
  const [draft, setDraft] = useState(value)
  useEffect(() => { setDraft(value) }, [value])
  const save = (): void => { if (draft !== value) onSave(draft) }
  const shared = { id, value: draft, disabled, placeholder, 'aria-label': label, spellCheck: rows !== undefined, onBlur: save }
  return rows === undefined
    ? <input {...shared} type="text" autoComplete="off" onChange={(event) => { setDraft(event.target.value) }} onKeyDown={(event) => { if (event.key === 'Enter') save() }} />
    : <textarea {...shared} rows={rows} onChange={(event) => { setDraft(event.target.value) }} />
}

export function SettingsPage({ form, t }: { form: Form; t: Translate }): ReactNode {
  const subscribe = useCallback((listener: () => void) => form.subscribe(listener), [form])
  const read = useCallback(() => form.getSnapshot(), [form])
  const snapshot = useSyncExternalStore(subscribe, read, read)
  const [refused, setRefused] = useState<string>()
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>()
  const [connection, setConnection] = useState<Connection | 'testing'>()
  const [blocked, setBlocked] = useState(false)
  const [freed, setFreed] = useState<string>()
  const ids = useId()
  const settings: Settings = { ...DEFAULTS, ...(snapshot.value as Partial<Settings> | undefined) }

  const refresh = useCallback(async (): Promise<void> => { setWorkflows(await call<WorkflowSummary[]>('workflows').catch(() => undefined)) }, [])
  const test = useCallback(async (): Promise<void> => {
    setConnection('testing')
    setConnection(await call<Connection>('connection', {}).catch((error: unknown) => ({ ok: false, message: error instanceof Error ? error.message : String(error) })))
    await refresh()
  }, [refresh])
  const ready = snapshot.status === 'ready'
  useEffect(() => { if (ready) void test() }, [ready, settings.baseUrl, settings.apiKeyEnv, test])

  if (snapshot.status === 'loading') return <p className="dcc dcc-settings">{t('loading')}</p>
  if (!ready) return <p className="dcc dcc-settings">{t('unavailable')}</p>
  const locked = !snapshot.writable
  const set = <K extends keyof Settings>(key: K, value: Settings[K]): void => {
    setRefused(undefined)
    void form.set(key, value).then((ok) => { if (!ok) setRefused(key) }, () => { setRefused(key) })
  }
  const hint = (key: keyof Settings, text: Key): ReactNode => (refused === key ? <span className="dcc-bad" role="alert">{t('notSaved')}</span> : t(text))
  const status = connection === undefined ? t('set.addressHint')
    : connection === 'testing' ? t('set.testing')
      : connection.ok ? <span className="dcc-good">{[t('set.connected', { workflows: connection.workflows ?? 0 }), connection.version === undefined ? '' : `ComfyUI ${connection.version}`, connection.device ?? ''].filter(Boolean).join(' · ')}</span>
        : <span className="dcc-bad" role="alert">{explain(connection.message ?? '', t)}</span>

  const editor = workflows?.find((item) => item.automatic === true)
  const choose = (key: 'generateWorkflow' | 'upscaleWorkflow' | 'variationWorkflow' | 'editWorkflow', title: Key, about: Key): ReactNode => (
    <Row title={t(title)} hint={hint(key, about)} id={`${ids}${key}`}>
      <WorkflowSelect id={`${ids}${key}`} value={settings[key]} automatic={key === 'editWorkflow' && editor !== undefined ? t('set.automaticEdit', { name: editor.name }) : t(key === 'generateWorkflow' ? 'set.builtIn' : 'set.automatic')} workflows={workflows?.filter((item) => item.source !== 'built-in' || (key === 'editWorkflow' && item.automatic !== undefined))} disabled={locked} onChange={(value) => { set(key, value) }} t={t} />
    </Row>
  )

  return (
    <div className="dcc dcc-settings">
      {locked && <p className="dcc-hint">{t('readOnly')}</p>}
      <section>
        <h3>{t('set.comfy')}</h3>
        <Row title={t('set.address')} hint={refused === 'baseUrl' ? hint('baseUrl', 'notSaved') : status} id={`${ids}url`}>
          <TextBox id={`${ids}url`} value={settings.baseUrl} disabled={locked} placeholder={DEFAULTS.baseUrl} onSave={(value) => { set('baseUrl', value.trim() || DEFAULTS.baseUrl) }} />
          <button type="button" className="dcc-btn" disabled={connection === 'testing'} onClick={() => { void test() }}>{t('set.test')}</button>
        </Row>
        <Row title={t('set.key')} hint={hint('apiKeyEnv', 'set.keyHint')} id={`${ids}key`}>
          <TextBox id={`${ids}key`} value={settings.apiKeyEnv} disabled={locked} placeholder="COMFYUI_API_KEY" onSave={(value) => { set('apiKeyEnv', value.trim()) }} />
        </Row>
        <Row title={t('set.free')} hint={freed ?? t('set.freeHint')}>
          <button type="button" className="dcc-btn" onClick={() => { void call('free', {}).then(() => { setFreed(t('set.freed')) }, (error: Error) => { setFreed(explain(error.message, t)) }) }}>{t('set.free')}</button>
        </Row>
      </section>
      <section>
        <h3>{t('set.buttons')}</h3>
        {choose('generateWorkflow', 'set.generate', 'set.generateHint')}
        {choose('editWorkflow', 'set.edit', 'set.editHint')}
        {choose('upscaleWorkflow', 'set.upscale', 'set.upscaleHint')}
        {choose('variationWorkflow', 'set.variation', 'set.variationHint')}
      </section>
      <section>
        <h3>{t('set.chat')}</h3>
        <Row title={t('set.count')} hint={hint('imagesPerRequest', 'set.countHint')} id={`${ids}count`}>
          <input id={`${ids}count`} type="number" min={1} max={MAX_IMAGES} value={settings.imagesPerRequest} disabled={locked} onChange={(event) => {
            const count = Math.round(event.target.valueAsNumber)
            if (count >= 1 && count <= MAX_IMAGES) set('imagesPerRequest', count)
          }} />
        </Row>
        <Row title={t('set.drafts')} hint={hint('draftsFirst', 'set.draftsHint')} id={`${ids}drafts`}>
          <input id={`${ids}drafts`} type="checkbox" role="switch" className="dcc-switch" checked={settings.draftsFirst} disabled={locked} onChange={(event) => { set('draftsFirst', event.target.checked) }} />
        </Row>
        <Row title={t('set.check')} hint={hint('checkPrompt', 'set.checkHint')} id={`${ids}check`}>
          <input id={`${ids}check`} type="checkbox" role="switch" className="dcc-switch" checked={settings.checkPrompt} disabled={locked} onChange={(event) => { set('checkPrompt', event.target.checked) }} />
        </Row>
        <Row title={t('set.show')} hint={hint('showImagesToModel', 'set.showHint')} id={`${ids}show`}>
          <select id={`${ids}show`} value={settings.showImagesToModel} disabled={locked} onChange={(event) => { set('showImagesToModel', event.target.value as Settings['showImagesToModel']) }}>
            {(['ask', 'always', 'never'] as const).map((value) => <option key={value} value={value}>{t(`set.show.${value}`)}</option>)}
          </select>
        </Row>
        <Row title={t('set.previews')} hint={hint('livePreviews', 'set.previewsHint')} id={`${ids}live`}>
          <input id={`${ids}live`} type="checkbox" role="switch" className="dcc-switch" checked={settings.livePreviews} disabled={locked} onChange={(event) => { set('livePreviews', event.target.checked) }} />
        </Row>
        <Row title={t('set.notify')} hint={blocked ? <span className="dcc-bad" role="alert">{t('set.notifyBlocked')}</span> : hint('notify', 'set.notifyHint')} id={`${ids}notify`}>
          <input id={`${ids}notify`} type="checkbox" role="switch" className="dcc-switch" checked={settings.notify} disabled={locked} onChange={(event) => {
            const wanted = event.target.checked
            // Browsers only ask the person right after a click.
            void (wanted ? allowed() : Promise.resolve(true)).then((ok) => { setBlocked(!ok); if (ok) set('notify', wanted) })
          }} />
        </Row>
      </section>
      <PresetList t={t} />
      <Setup workflows={workflows} refresh={refresh} t={t} />
    </div>
  )
}

function WorkflowSelect({ id, value, automatic, workflows, disabled, onChange, t }: { id: string; value: string; automatic: string; workflows: WorkflowSummary[] | undefined; disabled: boolean; onChange(value: string): void; t: Translate }): ReactNode {
  const listed = workflows ?? []
  const missing = value !== '' && !listed.some((item) => item.id === value)
  return (
    <select id={id} value={value} disabled={disabled} onChange={(event) => { onChange(event.target.value) }}>
      <option value="">{automatic}</option>
      {missing && <option value={value}>{workflows === undefined ? value.replace(/^\w+:/, '') : t('set.missing', { name: value.replace(/^\w+:/, '') })}</option>}
      {listed.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select>
  )
}

const brief = (value: unknown): string => {
  const text = String(value).replace(/\s+/g, ' ')
  return text.length > 42 ? `${text.slice(0, 40)}…` : text
}

function Setup({ workflows, refresh, t }: { workflows: WorkflowSummary[] | undefined; refresh(): Promise<void>; t: Translate }): ReactNode {
  const [chosen, setChosen] = useState('')
  const [detail, setDetail] = useState<WorkflowDetail>()
  const [error, setError] = useState<string>()
  const file = useRef<HTMLInputElement>(null)
  const saves = useRef(0)
  const ids = useId()
  const attempt = async (work: () => Promise<void>): Promise<void> => {
    setError(undefined)
    try { await work() } catch (problem) { setError(problem instanceof Error ? problem.message : String(problem)) }
  }
  useEffect(() => {
    setDetail(undefined)
    if (chosen === '') return
    let current = true
    void attempt(async () => {
      const next = await call<WorkflowDetail>(`workflow?id=${encodeURIComponent(chosen)}`)
      if (current) setDetail(next)
    })
    return () => { current = false }
  }, [chosen])

  const save = (change: WorkflowSetup): void => {
    if (detail === undefined) return
    const setup = { ...detail.setup, ...change }
    const turn = ++saves.current
    // Shown at once, so that a fast second click builds on the first one.
    setDetail({ ...detail, setup })
    void attempt(async () => {
      const next = await call<WorkflowDetail>('configure', { id: detail.id, setup })
      if (turn === saves.current) setDetail((now) => (now?.id === next.id ? next : now))
    })
  }
  const load = (picked: File): void => {
    void attempt(async () => {
      let workflow: unknown
      try { workflow = JSON.parse(await picked.text()) } catch { workflow = undefined }
      const { id } = await call<{ id: string }>('import', { name: picked.name, workflow })
      await refresh()
      setChosen(id)
    })
  }
  const spot = (field: 'prompt' | 'negative' | 'image' | 'model', title: Key, type: SpotView['type']): ReactNode => {
    if (detail === undefined) return null
    const label = (at: Spot | undefined): string => detail.spots.find((one) => one.spot === at)?.label ?? t('set.none')
    return (
      <Row title={t(title)} id={`${ids}${field}`}>
        <select id={`${ids}${field}`} value={detail.setup[field] ?? ''} onChange={(event) => { save({ [field]: event.target.value }) }}>
          <option value="">{t('set.found', { what: label(detail.found[field]) })}</option>
          {detail.spots.filter((one) => one.type === type).map((one) => <option key={one.spot} value={one.spot}>{one.label} ({brief(one.value)})</option>)}
        </select>
      </Row>
    )
  }
  const allowed = new Set(detail?.setup.options ?? detail?.found.options)
  const changed = detail !== undefined && Object.values(detail.setup).some((value) => value !== undefined)

  return (
    <section>
      <h3>{t('set.setup')}</h3>
      <Row title={t('set.choose')} hint={t('set.setupHint')} id={`${ids}which`}>
        <select id={`${ids}which`} value={chosen} onChange={(event) => { setChosen(event.target.value) }}>
          <option value="">–</option>
          {(workflows ?? []).map((item) => <option key={item.id} value={item.id}>{workflowName(item.name, t)}</option>)}
        </select>
        <button type="button" className="dcc-btn" onClick={() => { file.current?.click() }}>{t('set.import')}</button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={(event) => {
          const picked = event.target.files?.[0]
          event.target.value = ''
          if (picked !== undefined) load(picked)
        }} />
      </Row>
      {error !== undefined && <p className="dcc-bad" role="alert">{explain(error, t)}</p>}
      {detail !== undefined && (
        <div className="dcc-setup">
          <p className="dcc-hint">{t(`use.${detail.kind}`)}</p>
          {spot('prompt', 'prompt', 'text')}
          {spot('negative', 'set.negative', 'text')}
          {detail.spots.some((one) => one.type === 'image') && spot('image', 'set.source', 'image')}
          {detail.outputs.length > 1 && (
            <Row title={t('set.result')} id={`${ids}output`}>
              <select id={`${ids}output`} value={detail.setup.output ?? ''} onChange={(event) => { save({ output: event.target.value }) }}>
                <option value="">{t('set.found', { what: detail.outputs.find((one) => one.id === detail.found.output)?.label ?? t('set.none') })}</option>
                {detail.outputs.map((one) => <option key={one.id} value={one.id}>{one.label}</option>)}
              </select>
            </Row>
          )}
          {detail.found.model !== undefined && spot('model', 'set.modelSpot', 'choice')}
          {detail.models !== undefined && <Models key={detail.id} models={detail.models} setup={detail.setup} save={save} t={t} />}
          <fieldset className="dcc-options">
            <legend>{t('set.options')}</legend>
            <div className="dcc-list">{detail.spots.filter((one) => one.type !== 'image' && (one.handled !== true || allowed.has(one.spot))).map((one) => (
              <label key={one.spot}>
                <input type="checkbox" checked={allowed.has(one.spot)} onChange={(event) => {
                  const next = new Set(allowed)
                  if (event.target.checked) next.add(one.spot)
                  else next.delete(one.spot)
                  save({ options: [...next] })
                }} />
                <span>{one.label}</span><small>{brief(one.value)}</small>
              </label>
            ))}</div>
          </fieldset>
          {(detail.setup.prompt ?? detail.found.prompt) !== undefined && <>
            <Row title={t('set.style')} hint={t('set.styleHint')} id={`${ids}style`}>
              <select id={`${ids}style`} value={detail.setup.style ?? ''} onChange={(event) => { save({ style: event.target.value === '' ? undefined : event.target.value as PromptStyle }) }}>
                <option value="">{detail.style === undefined ? t('set.automatic') : t('set.styleAuto', { style: t(`set.style.${detail.style}`) })}</option>
                {(['tags', 'sentences'] as const).map((style) => <option key={style} value={style}>{t(`set.style.${style}`)}</option>)}
              </select>
            </Row>
            <Row title={t('set.start')} hint={t('set.startHint')} id={`${ids}start`}>
              <TextBox id={`${ids}start`} rows={2} value={detail.setup.start ?? ''} onSave={(start) => { save({ start }) }} />
            </Row>
            {(detail.setup.negative ?? detail.found.negative) !== undefined && <Row title={t('set.avoid')} hint={t('set.avoidHint')} id={`${ids}avoid`}>
              <TextBox id={`${ids}avoid`} rows={2} value={detail.setup.avoid ?? ''} onSave={(avoid) => { save({ avoid }) }} />
            </Row>}
          </>}
          <Row title={t('set.notes')} hint={t('set.notesHint')} id={`${ids}notes`}>
            <TextBox id={`${ids}notes`} rows={3} value={detail.setup.notes ?? ''} onSave={(notes) => { save({ notes }) }} />
          </Row>
          <div className="dcc-actions">
            {changed && <button type="button" className="dcc-btn" onClick={() => { void attempt(async () => { setDetail(await call<WorkflowDetail>('configure', { id: detail.id, setup: {} })) }) }}>{t('set.reset')}</button>}
            {detail.source === 'imported' && <button type="button" className="dcc-btn" onClick={() => { void attempt(async () => { await call('remove', { id: detail.id }); setChosen(''); await refresh() }) }}>{t('set.remove')}</button>}
          </div>
        </div>
      )}
    </section>
  )
}

/** Which model files fit this workflow. File names do not show it, so the user says. */
function Models({ models, setup, save, t }: { models: NonNullable<WorkflowDetail['models']>; setup: WorkflowSetup; save(change: WorkflowSetup): void; t: Translate }): ReactNode {
  const [search, setSearch] = useState('')
  const id = useId()
  const ticked = new Map((setup.models ?? []).map((one) => [one.name, one.note]))
  const store = (next: Map<string, string | undefined>): void => { save({ models: [...next].map(([name, note]) => ({ name, note })) }) }
  const shown = models.all.filter((name) => name.toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <>
      <fieldset className="dcc-options">
        <legend>{t('set.models')}</legend>
        <div className="dcc-list">
        <p className="dcc-hint">{t('set.modelsHint')}</p>
        {models.all.length > 12 && <input type="text" value={search} placeholder={t('set.modelFilter')} aria-label={t('set.modelFilter')} onChange={(event) => { setSearch(event.target.value) }} />}
        {shown.map((name) => (
          <div key={name} className="dcc-model">
            <label>
              <input type="checkbox" checked={ticked.has(name)} onChange={(event) => {
                const next = new Map(ticked)
                if (event.target.checked) next.set(name, undefined)
                else next.delete(name)
                store(next)
              }} />
              <span>{name}</span>
            </label>
            {ticked.has(name) && <TextBox value={ticked.get(name) ?? ''} label={t('set.modelNote', { name })} placeholder={t('set.modelNoteExample')} onSave={(note) => { store(new Map(ticked).set(name, note)) }} />}
          </div>
        ))}
        </div>
      </fieldset>
      <Row title={t('set.usual')} id={`${id}usual`}>
        <select id={`${id}usual`} value={setup.usualModel ?? ''} onChange={(event) => { save({ usualModel: event.target.value }) }}>
          <option value="">{t('set.own', { name: models.own })}</option>
          {[...ticked.keys()].filter((name) => name !== models.own).map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </Row>
    </>
  )
}
