/**
 * Test della mod terse-enforcer: sezione nel system prompt (senza livello),
 * riga col livello accanto ai messaggi, fonte delle regole (progetto → utente →
 * copia inclusa), sospensione a parole, subagent, comando /terse, footer.
 * Gli hook registrati con `on` qui stanno "sotto" la mod e fanno da engine.
 */
import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { isPersonSubmit, levelHints, neutralRules, spokenSwitch, stateLine } from '../hooks/rules'

const PROJECT_SKILL = '---\nname: caveman\ndescription: x\n---\n\nREGOLE DAL PROGETTO'
const HOME = 'C:\\Users\\tester'
const CONFIG_DIR = 'D:/cfg-claude'
const PROJECT = 'C:/Progetti/demo'

const PROJECT_SUFFIX = '/.claude/skills/caveman/SKILL.md'
const BUNDLED_SUFFIX = '/rules/caveman-SKILL.md'

/** Pezzo di skill con tutti i livelli, nel formato dello SKILL.md vero di caveman. */
const MULTI_LEVEL_SKILL = [
  '---', 'name: caveman', '---', '',
  'Default: **full**. Switch: `/caveman lite|full|ultra`.',
  '| Level | What change |',
  '|-------|------------|',
  '| **lite** | RIGA LITE |',
  '| **full** | RIGA FULL |',
  '| **ultra** | RIGA ULTRA. |',
  '- lite: "ESEMPIO LITE"',
  '- full: "ESEMPIO FULL"',
  '- ultra: "ESEMPIO ULTRA"',
  '- Security warnings',
].join('\n')

/** Input completo di prompt.compose richiesto dal kit di test. */
const COMPOSE_INPUT = {
  model: 'claude-test',
  promptModel: 'claude-test',
  surfaces: [],
  tools: [],
  outputStyle: null,
  traits: [],
} as const

/** Campi che l'engine aggiunge a un messaggio scritto dall'utente e a un comando. */
const TYPED = { origin: { kind: 'composer' }, wait: false } as const
const RUN = { origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } } as const
const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const

type Files = {
  /** SKILL.md nella cartella del progetto. */
  project?: string
  /** SKILL.md in ~/.claude/skills. */
  home?: string
  /** SKILL.md nella cartella di CLAUDE_CONFIG_DIR (che così risulta impostata). */
  configDir?: string
  /** Copia inclusa nella mod; null = illeggibile. Predefinita: MULTI_LEVEL_SKILL. */
  bundled?: string | null
  /** Se presente, config.set lancia con questo messaggio. */
  configError?: string
}

/**
 * Engine finto. Un file non passato = file mancante.
 * L'engine passa all'hook il percorso già assoluto: si confronta normalizzato.
 * @returns i toast mostrati e i config.set ricevuti
 */
function fakeEngine(on: On, files: Files) {
  const toasts: string[] = []
  const configWrites: unknown[] = []
  const homeSkill = `${HOME}${PROJECT_SUFFIX}`.replaceAll('\\', '/')
  const configSkill = `${CONFIG_DIR}/skills/caveman/SKILL.md`
  const projectSkill = `${PROJECT}${PROJECT_SUFFIX}`
  on('session.root', () => ({ value: PROJECT }))
  const bundled = files.bundled === undefined ? MULTI_LEVEL_SKILL : files.bundled
  on('fs.read', (_, e) => {
    const path = e.path.replaceAll('\\', '/')
    let text: string | undefined
    if (path.endsWith(BUNDLED_SUFFIX)) text = bundled ?? undefined
    else if (path === configSkill) text = files.configDir
    else if (path === homeSkill) text = files.home
    else if (path === projectSkill) text = files.project
    if (text === undefined) throw new Error(`ENOENT: ${e.path}`)
    return { value: text }
  })
  on('env.get', (_, e) => {
    if (e.name === 'CLAUDE_CONFIG_DIR') return { value: files.configDir === undefined ? undefined : CONFIG_DIR }
    return { value: e.name === 'USERPROFILE' ? HOME : undefined }
  })
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text))
    return { value: undefined }
  })
  on('command.register', () => ({ value: { command: 'terse' } }))
  on('config.set', (_, e) => {
    if (files.configError !== undefined) throw new Error(files.configError)
    configWrites.push([e.key, e.value])
    return { value: e.value }
  })
  on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'prompt engine', scope: 'shared' }] }))
  on('prompt.submit', (_, e) => ({ text: e.text, context: e.context }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  return { toasts, configWrites }
}

/** Testo della sezione terse nel prompt composto, o undefined se assente. */
async function terseSection($: Engine, traits: readonly string[] = []): Promise<string | undefined> {
  const { sections } = await $.prompt.compose({ ...COMPOSE_INPUT, traits } as never)
  return sections.find(s => s.id === 'terse-enforcer:rules')?.text
}

/** Manda un messaggio scritto dall'utente; restituisce le righe allegate dalla mod, unite. */
async function say($: Engine, text: string): Promise<string> {
  const sent = await $.prompt.submit({ text, ...TYPED })
  return (sent.context ?? []).join('\n')
}

// ───────── sezione nel system prompt ─────────

test('aggiunge in coda le regole dello SKILL.md del progetto, senza frontmatter e senza livello attivo', async ($, on) => {
  fakeEngine(on, { project: PROJECT_SKILL })
  const { sections } = await $.prompt.compose(COMPOSE_INPUT)
  const last = sections[sections.length - 1]
  expect(sections.length).toBe(2)
  expect(sections[0]?.id).toBe('intro')
  expect(last?.id).toBe('terse-enforcer:rules')
  expect(last?.scope).toBe('session')
  expect(last?.text).toContain('REGOLE DAL PROGETTO')
  expect(last?.text).not.toContain('name: caveman')
  // il livello attivo non sta nella sezione: arriva nella riga accanto ai messaggi
  expect(last?.text).toContain('LIVELLO ATTIVO: non è scritto in questa sezione')
  expect(last?.text).not.toContain('LIVELLO ATTIVO: FULL')
})

test('sezione: tiene tutti i livelli della skill e toglie solo "Default: full"', { options: { level: 'ultra' } }, async ($, on) => {
  fakeEngine(on, { project: MULTI_LEVEL_SKILL })
  const text = (await terseSection($)) ?? ''
  expect(text).toContain('RIGA LITE')
  expect(text).toContain('RIGA FULL')
  expect(text).toContain('RIGA ULTRA')
  expect(text).toContain('ESEMPIO LITE')
  expect(text).toContain('- Security warnings')
  expect(text).not.toContain('Default: **full**')
  expect(text).toContain('Active level: not written here')
  // chi non riceve mai la riga (un subagent) usa il livello scelto
  expect(text).toContain('usa il livello ULTRA')
})

test('senza skill nel progetto usa quella in ~/.claude/skills', async ($, on) => {
  fakeEngine(on, { home: '---\nname: caveman\n---\nREGOLE DA HOME' })
  expect(await terseSection($)).toContain('REGOLE DA HOME')
})

test('CLAUDE_CONFIG_DIR impostata: la skill utente si cerca lì, non in ~/.claude', async ($, on) => {
  fakeEngine(on, { home: 'REGOLE DA HOME', configDir: 'REGOLE DA CONFIG DIR' })
  const text = (await terseSection($)) ?? ''
  expect(text).toContain('REGOLE DA CONFIG DIR')
  expect(text).not.toContain('REGOLE DA HOME')
})

test('senza nessuna skill usa la copia inclusa nella mod, senza avvisi', async ($, on) => {
  const { toasts } = fakeEngine(on, {})
  expect(await terseSection($)).toContain('RIGA FULL')
  expect(toasts).toEqual([])
  const status = await $.command.run({ command: 'terse', args: 'status', ...RUN })
  expect(status.text).toContain('copia inclusa nella mod')
})

test('regole introvabili anche nella mod: niente sezione, niente riga, un solo avviso', async ($, on) => {
  const { toasts } = fakeEngine(on, { bundled: null })
  expect(await terseSection($)).toBeUndefined()
  expect(await say($, 'ciao')).toBe('')
  expect(toasts.length).toBe(1)
  expect(toasts[0]).toContain('regole terse non trovate')
})

test('app desktop: avvio in sessione di riserva, poi progetto → usa la skill del progetto', async ($, on) => {
  const spare = 'C:/Users/tester/.claude/spares/spare-AB12'
  const project = PROJECT
  let root = spare
  on('session.root', () => ({ value: root }))
  on('fs.read', (_, e) => {
    const path = e.path.replaceAll('\\', '/')
    if (path === `${project}${PROJECT_SUFFIX}`) return { value: PROJECT_SKILL }
    if (path.endsWith(BUNDLED_SUFFIX)) return { value: MULTI_LEVEL_SKILL }
    throw new Error(`ENOENT: ${e.path}`)
  })
  on('env.get', () => ({ value: undefined }))
  on('command.register', () => ({ value: { command: 'terse' } }))
  on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'prompt engine', scope: 'shared' }] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ ...START, cwd: spare })
  expect(await terseSection($)).toContain('RIGA FULL') // nella sessione di riserva: copia inclusa
  root = project // l'app sposta la sessione nel progetto
  expect(await terseSection($)).toContain('REGOLE DAL PROGETTO')
})

// ───────── subagent ─────────

test('subagents=off: un compagno di squadra non riceve la sezione, la sessione principale sì', { options: { subagents: 'off' } }, async ($, on) => {
  fakeEngine(on, { project: PROJECT_SKILL })
  expect(await terseSection($, ['teammate'])).toBeUndefined()
  const main = (await terseSection($)) ?? ''
  expect(main).toContain('REGOLE DAL PROGETTO')
  // un subagent che eredita il prompt ma non la riga scrive normale
  expect(main).toContain('scrivi in forma normale')
  expect(main).not.toContain('usa il livello')
})

test('subagents=on (predefinito): anche un compagno di squadra riceve la sezione', async ($, on) => {
  fakeEngine(on, { project: PROJECT_SKILL })
  expect(await terseSection($, ['teammate'])).toContain('usa il livello FULL')
})

// ───────── riga accanto ai messaggi ─────────

test('messaggio utente: riga col livello, la descrizione presa dalla skill e i casi mai compressi', { options: { level: 'ultra' } }, async ($, on) => {
  fakeEngine(on, { project: MULTI_LEVEL_SKILL })
  const line = await say($, 'ciao')
  expect(line).toContain('[terse-enforcer] Stile terse livello ULTRA: RIGA ULTRA.')
  expect(line).not.toContain('RIGA FULL')
  expect(line).toContain('avvisi di sicurezza')
  expect(line).toContain('conferme di azioni irreversibili')
  expect(line).toContain('messaggi di commit')
  expect(line).toContain('file scritti su disco')
  expect(line).not.toContain('Livello cambiato') // primo messaggio: nessun cambio da annunciare
})

test('skill del progetto senza tabella dei livelli: la descrizione viene dalla copia inclusa', async ($, on) => {
  fakeEngine(on, { project: PROJECT_SKILL })
  expect(await say($, 'ciao')).toContain('livello FULL: RIGA FULL.')
})

test('comando "/": nessuna riga', { options: { level: 'ultra' } }, async ($, on) => {
  fakeEngine(on, { project: PROJECT_SKILL })
  const sent = await $.prompt.submit({ text: '/help', command: { name: 'help', args: '' }, ...TYPED } as never)
  expect(sent.context ?? []).toEqual([])
})

test('messaggi non scritti da una persona: nessuna riga; quelli via SDK sì', async ($, on) => {
  fakeEngine(on, { project: PROJECT_SKILL })
  const notification = await $.prompt.submit({ text: 'task finito', origin: { kind: 'task-notification' }, wait: false } as never)
  expect(notification.context ?? []).toEqual([])
  const hidden = await $.prompt.submit({ text: 'nota interna', isMeta: true, ...TYPED })
  expect(hidden.context ?? []).toEqual([])
  const sdk = await $.prompt.submit({ text: 'fai X', origin: { kind: 'sdk' }, wait: false } as never)
  expect((sdk.context ?? []).join('\n')).toContain('livello FULL')
})

test('livello off in una conversazione nuova: nessuna sezione, nessuna riga', { options: { level: 'off' } }, async ($, on) => {
  fakeEngine(on, { project: PROJECT_SKILL })
  expect(await terseSection($)).toBeUndefined()
  expect(await say($, 'ciao')).toBe('')
})

test('livello off dopo che terse era attivo qui: la sezione resta e la riga dice che è disattivato', { options: { level: 'off' } }, async ($, on) => {
  fakeEngine(on, { project: PROJECT_SKILL })
  // la conversazione ha già avuto terse a livello full (stato rimasto nel transcript)
  // (lo stato si legge con una chiamata all'engine: qui risponde il test)
  on('state.get', (_, e) => ({ value: { value: e.key === 'told' ? 'full' : false, version: 0 } }) as never)

  expect(await terseSection($)).toContain('REGOLE DAL PROGETTO')
  const line = await say($, 'ciao')
  expect(line).toContain('Terse disattivato')
  expect(line).toContain('rispondi in forma normale')
  // resta detto anche ai messaggi dopo: il system prompt contiene ancora le regole
  expect(await say($, 'altro')).toContain('Terse disattivato')
})

// ───────── sospensione a parole ─────────

test('"stop terse" sospende per la conversazione, "riprendi terse" riattiva e lo annuncia una volta', async ($, on) => {
  fakeEngine(on, { project: MULTI_LEVEL_SKILL })
  expect(await say($, 'ciao')).toContain('livello FULL')

  const stopped = await say($, 'Stop terse.')
  expect(stopped).toContain('Terse sospeso')
  expect(stopped).toContain('rispondi in forma normale')
  // resta sospeso ai messaggi dopo
  expect(await say($, 'spiegami questo file')).toContain('Terse sospeso')
  const status = await $.command.run({ command: 'terse', args: '', ...RUN })
  expect(status.text).toContain('sospeso in questa conversazione')

  const back = await say($, 'riprendi terse')
  expect(back).toContain('Livello cambiato: ora FULL (prima: sospeso)')
  expect(back).toContain('RIGA FULL')
  // l'annuncio è una volta sola
  expect(await say($, 'ok')).not.toContain('Livello cambiato')
})

test('"normal mode" sospende solo come messaggio intero; una frase citata in un testo lungo no', async ($, on) => {
  fakeEngine(on, { project: PROJECT_SKILL })
  const quoted = await say(
    $,
    'nel README scrivi che l utente può dire stop terse per tornare alla forma normale, e aggiungi un esempio',
  )
  expect(quoted).toContain('livello FULL')
  expect(await say($, 'attiva la normal mode del parser')).toContain('livello FULL')
  expect(await say($, 'normal mode')).toContain('Terse sospeso')
})

test('/terse pausa e riprendi; scegliere un livello toglie la sospensione', async ($, on) => {
  const { configWrites } = fakeEngine(on, { project: PROJECT_SKILL })
  await $.session.start(START)
  const paused = await $.command.run({ command: 'terse', args: 'pausa', ...RUN })
  expect(paused.text).toContain('sospeso')
  expect(await say($, 'ciao')).toContain('Terse sospeso')

  const back = await $.command.run({ command: 'terse', args: 'riprendi', ...RUN })
  expect(back.text).toContain('di nuovo attivo a livello full')
  expect(await say($, 'ciao')).toContain('livello FULL')

  await $.command.run({ command: 'terse', args: 'pausa', ...RUN })
  const same = await $.command.run({ command: 'terse', args: 'full', ...RUN })
  expect(same.text).toContain('vale dal prossimo messaggio')
  expect(configWrites).toEqual([]) // stesso livello: niente da salvare
  expect(await say($, 'ciao')).toContain('livello FULL')
})

test('/clear: la conversazione nuova riparte senza sospensione', async ($, on) => {
  fakeEngine(on, { project: PROJECT_SKILL })
  await say($, 'stop terse')
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: undefined } as never)
  const line = await say($, 'ciao')
  expect(line).toContain('livello FULL')
  expect(line).not.toContain('Livello cambiato')
})

// ───────── comando ─────────

test('/terse salva il livello, rifiuta valori non validi, status dice fonte e subagent', async ($, on) => {
  const { configWrites } = fakeEngine(on, { project: PROJECT_SKILL })
  await $.session.start(START)

  const saved = await $.command.run({ command: 'terse', args: 'ultra', ...RUN })
  expect(saved.text).toContain('ultra')
  expect(saved.text).toContain('vale dal prossimo messaggio')
  expect(configWrites).toEqual([['terse-enforcer.level', 'ultra']])

  const invalid = await $.command.run({ command: 'terse', args: 'massimo', ...RUN })
  expect(invalid.text).toContain('Uso: /terse')
  expect(configWrites.length).toBe(1)

  const status = await $.command.run({ command: 'terse', args: 'status', ...RUN })
  expect(status.text).toContain('livello: full')
  expect(status.text).toContain('subagent: on')
  expect(status.text).toContain('progetto')
})

test('/terse: se $.config.set lancia risponde col comando da terminale, senza nomi di marketplace', async ($, on) => {
  fakeEngine(on, { project: PROJECT_SKILL, configError: 'no /config row with key "terse-enforcer.level"' })
  await $.session.start(START)
  const out = await $.command.run({ command: 'terse', args: 'ultra', ...RUN })
  expect(out.text).toContain('NON salvato')
  expect(out.text).toContain(`echo '{"level":"ultra"}' | claude plugin configure terse-enforcer --values-stdin`)
  expect(out.text).not.toContain('toolscreati')
})

// ───────── footer ─────────

test('footer: sopra l engine disegna le etichette + terse=<livello>', { options: { level: 'lite' } }, async ($, on) => {
  fakeEngine(on, { project: PROJECT_SKILL })
  on('ui.render', () => ({ type: 'engine', ref: 0 }) as never)
  await $.session.start(START)
  const drawn = await $.ui.render({ surface: 'desktop', component: 'SessionMode', requestId: 'footer', props: { modes: ['focus'] } } as never)
  expect(JSON.stringify(drawn)).toContain('focus · terse=lite')
})

test('footer: se un altra mod sotto disegna, le passa terse=<livello> e tiene il suo disegno', { options: { level: 'lite' } }, async ($, on) => {
  fakeEngine(on, { project: PROJECT_SKILL })
  const seen: (readonly string[])[] = []
  on('ui.render', (_, e) => {
    if (e.component === 'SessionMode') seen.push(e.props.modes)
    return { type: 'Text', props: {}, children: ['ALTRA MOD'] } as never
  })
  await $.session.start(START)
  const drawn = await $.ui.render({ surface: 'desktop', component: 'SessionMode', requestId: 'footer', props: { modes: [] } } as never)
  expect(seen).toEqual([['terse=lite']])
  expect(JSON.stringify(drawn)).toContain('ALTRA MOD')
})

test('footer: terse sospeso si vede come terse=pausa', async ($, on) => {
  fakeEngine(on, { project: PROJECT_SKILL })
  on('ui.render', () => ({ type: 'engine', ref: 0 }) as never)
  await $.session.start(START)
  await $.command.run({ command: 'terse', args: 'pausa', ...RUN })
  const drawn = await $.ui.render({ surface: 'desktop', component: 'SessionMode', requestId: 'footer', props: { modes: [] } } as never)
  expect(JSON.stringify(drawn)).toContain('terse=pausa')
})

test('livello off: footer lasciato all engine', { options: { level: 'off' } }, async ($, on) => {
  fakeEngine(on, { project: PROJECT_SKILL })
  on('ui.render', () => ({ type: 'Text', props: {}, children: ['ENGINE'] }) as never)
  await $.session.start(START)
  const drawn = await $.ui.render({ surface: 'desktop', component: 'SessionMode', requestId: 'footer', props: { modes: [] } } as never)
  expect(JSON.stringify(drawn)).not.toContain('terse=')
})

// ───────── logica pura ─────────

test('levelHints legge le righe vere della tabella Intensity della skill', async () => {
  const table = [
    '| Level | What change |',
    '|-------|------------|',
    '| **lite** | No filler/hedging. Keep articles + full sentences. Professional but tight |',
    '| **full** | Drop articles, fragments OK, short synonyms. Classic caveman |',
    '| **ultra** | Abbreviate prose words (DB/auth/config/req/res/fn/impl), strip conjunctions, arrows for causality (X → Y), one word when one word enough. Code symbols, function names, API names, error strings: never abbreviate |',
  ].join('\r\n')
  const hints = levelHints(table)
  expect(hints.lite).toBe('No filler/hedging. Keep articles + full sentences. Professional but tight')
  expect(hints.full).toBe('Drop articles, fragments OK, short synonyms. Classic caveman')
  expect(hints.ultra).toContain('req/res')
  expect(hints.ultra).toContain('Code symbols, function names')
  expect(levelHints('nessuna tabella qui')).toEqual({})
})

test('stateLine: annuncia il cambio di livello una volta, dicendo da dove si viene', async () => {
  expect(stateLine('ultra', 'full', 'X')).toContain('Livello cambiato: ora ULTRA (prima: full)')
  expect(stateLine('lite', 'off', 'X')).toContain('Livello cambiato: ora LITE (prima: spento)')
  expect(stateLine('full', 'full', 'X')).not.toContain('Livello cambiato')
  expect(stateLine('full', null, undefined)).toContain('Stile terse livello FULL: Sempre in chiaro')
  expect(stateLine('off', 'ultra', undefined)).toContain('Terse disattivato')
})

test('spokenSwitch: riconosce stop e ripresa, non le frasi lunghe', async () => {
  expect(spokenSwitch('stop terse')).toBe('suspend')
  expect(spokenSwitch('Basta terse, grazie!')).toBe('suspend')
  expect(spokenSwitch('Normal mode.')).toBe('suspend')
  expect(spokenSwitch('modalità normale')).toBe('suspend')
  expect(spokenSwitch('resume terse')).toBe('resume')
  expect(spokenSwitch('terse on')).toBe('resume')
  // La skill caveman insegna "stop caveman": deve valere come "stop terse".
  expect(spokenSwitch('stop caveman')).toBe('suspend')
  expect(spokenSwitch('riprendi caveman')).toBe('resume')
  expect(spokenSwitch('spiegami la normal mode di questo driver')).toBeUndefined()
  expect(spokenSwitch('terse')).toBeUndefined()
  expect(spokenSwitch('')).toBeUndefined()
})

test('isPersonSubmit: persona sì; notifiche, timer, altre sessioni, messaggi nascosti no', async () => {
  expect(isPersonSubmit({ kind: 'composer' })).toBe(true)
  expect(isPersonSubmit({ kind: 'bridge' })).toBe(true)
  expect(isPersonSubmit({ kind: 'sdk' })).toBe(true)
  expect(isPersonSubmit({})).toBe(true) // engine più vecchio: nessuna origine
  expect(isPersonSubmit({ kind: 'composer', isMeta: true })).toBe(false)
  expect(isPersonSubmit({ kind: 'scheduled-trigger' })).toBe(false)
  expect(isPersonSubmit({ kind: 'auto-continuation' })).toBe(false)
  expect(isPersonSubmit({ kind: 'plugin' })).toBe(false)
  expect(isPersonSubmit({ kind: 'plugin', asUser: true })).toBe(true)
})

test('neutralRules: una skill senza riga "Default:" resta com è', async () => {
  expect(neutralRules('riga uno\nriga due')).toBe('riga uno\nriga due')
})
