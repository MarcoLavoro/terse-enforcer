/**
 * register.ts — cablaggio degli hook della mod terse-enforcer.
 *
 * Cosa fa: aggiunge in coda al system prompt una sezione con le regole della
 * skill caveman e allega a ogni messaggio dell'utente una riga con il livello
 * attivo. Così lo stile compresso non dipende dal modello che "si ricorda" di
 * invocare /caveman, non si perde nel contesto lungo (drift) né con la compattazione.
 * Quando si usa: è una mod; si carica da sola nelle sessioni dove è attiva.
 *
 * Perché il livello sta nella riga e non nella sezione: una sezione già mandata
 * resta nel prompt della conversazione; scritto lì, il livello resterebbe quello
 * vecchio dopo un /terse. La riga accanto al messaggio è sempre aggiornata.
 *
 * Costo token: la sezione sta dopo il confine di cache (scope "session") e non
 * cambia mai durante la conversazione, quindi dalla seconda richiesta è letta
 * dalla cache del prompt. La riga costa qualche decina di token a messaggio.
 *
 * Fonte unica delle regole: lo SKILL.md della skill caveman (progetto → cartella
 * di configurazione utente → copia inclusa nella mod). Si modifica la skill → la
 * mod segue (dalla sessione dopo, o subito con /reload-plugins).
 * Logica pura in rules.ts, testi per l'utente in messages.ts.
 */
import { atom, read, update } from 'claude-code'
import type { ConfigValue, EngineInterface, PluginOptions, Register } from 'claude-code'

import type { TerseState } from '../types'
import {
  COMMAND_USAGE,
  NO_RULES_TOAST,
  RESUME_WHILE_OFF,
  SUSPENDED,
  commandStatus,
  levelNotSaved,
  levelSaved,
  resumed,
  statusText,
} from './messages'
import {
  DEFAULT_LEVEL,
  SECTION_ID,
  asState,
  buildSection,
  isPersonSubmit,
  levelHints,
  parseLevel,
  spokenSwitch,
  stateLine,
  stripFrontmatter,
} from './rules'
import type { ActiveLevel, TerseLevel, SubmitFacts } from './rules'

// Nome della mod: è anche la prima metà della chiave /config.
const PLUGIN_NAME = 'terse-enforcer'
const COMMAND = 'terse'
// Chiave /config dell'opzione livello: "<plugin>.<campo userConfig>".
const LEVEL_CONFIG_KEY = 'terse-enforcer.level'

// MODIFICABILE: percorso della skill dentro una cartella ".claude" (progetto o configurazione utente).
const SKILL_IN_CONFIG_DIR = 'skills/caveman/SKILL.md'
// MODIFICABILE: copia della skill inclusa nella mod, relativa alla cartella della mod.
// È lo SKILL.md della skill caveman, identico byte per byte: si aggiorna copiandolo sopra.
const BUNDLED_SKILL = 'rules/caveman-SKILL.md'

// MODIFICABILE: separatore tra le etichette nel footer (uguale in context-guard).
const MODES_SEPARATOR = ' · '

// MODIFICABILE: parole di /terse che sospendono o riprendono terse nella conversazione.
const SUSPEND_WORDS = new Set(['pausa', 'stop', 'suspend', 'sospendi'])
const RESUME_WORDS = new Set(['riprendi', 'resume', 'on'])

/** true = l'utente ha sospeso terse per questa conversazione. Resta nel transcript. */
// plugin e key scritti come letterali: il validatore della mod li deve poter leggere.
const suspended = atom({ plugin: 'terse-enforcer', key: 'suspended' } as const, false)

/** Ultimo stato detto al modello in questa conversazione; null = terse qui mai attivo. Resta nel transcript. */
const told = atom({ plugin: 'terse-enforcer', key: 'told' } as const, null as TerseState | null)

/** Regole caricate, da dove arrivano (per /terse status) e la descrizione di ogni livello. */
type LoadedRules = { text: string; source: string; hints: Partial<Record<ActiveLevel, string>> }

/** Le regole per ogni cartella di progetto già vista; undefined = non trovate da nessuna parte. */
type RulesCache = Map<string, Promise<LoadedRules | undefined>>

/**
 * Salva un'opzione userConfig nei settings via $.config.set.
 * Non lancia mai: da Claude Code 2.1.3xx $.config.set lancia "no /config row
 * with key ..." per le opzioni dei plugin, e un hook che lancia lascia il
 * comando senza risposta.
 * @returns undefined se salvata, altrimenti il motivo (rifiuto o errore).
 */
async function trySaveOption($: EngineInterface, key: string, value: ConfigValue): Promise<string | undefined> {
  try {
    return (await $.config.set({ key, value })).deny
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

/** Livello dalle opzioni utente; ripiega su DEFAULT_LEVEL se assente o non valido. */
function readLevel(options: PluginOptions): TerseLevel {
  return parseLevel(options.level) ?? DEFAULT_LEVEL
}

/** Estrae da prompt.submit da dove arriva il messaggio (campi assenti su un engine più vecchio). */
function toSubmitFacts(e: object): SubmitFacts {
  const fields = e as { isMeta?: unknown; origin?: { kind?: unknown; asUser?: unknown } }
  const kind = fields.origin?.kind
  return {
    kind: typeof kind === 'string' ? kind : undefined,
    isMeta: fields.isMeta === true,
    asUser: fields.origin?.asUser === true,
  }
}

/** Legge "sospeso" dallo stato; un valore non valido (transcript modificato) conta come false. */
async function isSuspended($: EngineInterface): Promise<boolean> {
  return (await read($, suspended)) === true
}

/** Scrive "sospeso" solo se cambia. */
async function setSuspended($: EngineInterface, value: boolean): Promise<void> {
  if ((await isSuspended($)) !== value) await update($, suspended, () => value, { lasts: 'transcript' })
}

/** Ultimo stato detto al modello in questa conversazione, convalidato. */
async function readTold($: EngineInterface): Promise<TerseState | null> {
  return asState(await read($, told))
}

/**
 * Ricorda l'ultimo stato detto al modello. Non lancia: se la scrittura non riesce la riga
 * parte lo stesso, e al massimo l'annuncio di un cambio viene ripetuto al messaggio dopo.
 */
async function tryRemember($: EngineInterface, state: TerseState | null): Promise<void> {
  try {
    await update($, told, () => state, { lasts: 'transcript' })
  } catch {
    // stato non scritto: vedi sopra
  }
}

/**
 * Legge un file di testo; undefined se manca o non è leggibile (niente eccezioni).
 * @param failures riceve "percorso → motivo" per ogni lettura fallita (diagnostica
 *   mostrata nella notifica quando nessuna fonte risponde).
 */
async function tryRead($: EngineInterface, path: string, failures: string[]): Promise<string | undefined> {
  try {
    const text = await $.fs.read(path)
    if (typeof text === 'string' && text.trim() !== '') return text
    failures.push(`${path} → vuoto o non testo`)
    return undefined
  } catch (err) {
    failures.push(`${path} → ${err instanceof Error ? err.message : String(err)}`)
    return undefined
  }
}

/** Unisce cartella + percorso relativo, togliendo separatori finali doppi. */
function joinPath(dir: string, relative: string): string {
  return `${dir.replace(/[\\/]+$/, '')}/${relative}`
}

/** Chiama una funzione dell'engine che dà una cartella; undefined se fallisce o è vuota. */
async function tryDir(read: () => Promise<string>): Promise<string | undefined> {
  try {
    const dir = await read()
    return typeof dir === 'string' && dir !== '' ? dir : undefined
  } catch {
    return undefined
  }
}

/**
 * Legge una variabile d'ambiente; undefined se manca, è vuota o l'engine non risponde.
 * Riceve la chiamata e non il nome: $.env.get vuole il nome scritto come letterale
 * nel punto della chiamata, così le variabili lette dalla mod si possono elencare.
 */
async function tryEnv(get: () => Promise<string | undefined>): Promise<string | undefined> {
  try {
    const value = await get()
    return typeof value === 'string' && value !== '' ? value : undefined
  } catch {
    return undefined
  }
}

/** Cartella del progetto della sessione ADESSO: root del progetto, sennò cwd. */
async function projectDir($: EngineInterface): Promise<string | undefined> {
  return (await tryDir(() => $.session.root())) ?? (await tryDir(() => $.session.cwd()))
}

/**
 * Cartella di configurazione utente di Claude Code: CLAUDE_CONFIG_DIR se impostata,
 * altrimenti ".claude" nella home (USERPROFILE su Windows, HOME su macOS/Linux).
 */
async function userConfigDir($: EngineInterface): Promise<string | undefined> {
  const configured = await tryEnv(() => $.env.get('CLAUDE_CONFIG_DIR'))
  if (configured !== undefined) return configured
  const home = (await tryEnv(() => $.env.get('USERPROFILE'))) ?? (await tryEnv(() => $.env.get('HOME')))
  return home === undefined ? undefined : joinPath(home, '.claude')
}

/**
 * Regole per il progetto attuale della sessione, lette una volta per cartella.
 * Perché per cartella: l'app desktop avvia la mod in una sessione "di riserva"
 * e solo dopo la sposta nel progetto. Leggere all'avvio e tenere il risultato
 * → skill cercata nella cartella sbagliata.
 */
async function rulesFor($: EngineInterface, cache: RulesCache): Promise<LoadedRules | undefined> {
  const dir = await projectDir($)
  const key = dir ?? ''
  let rules = cache.get(key)
  if (rules === undefined) {
    rules = loadRules($, dir)
    cache.set(key, rules)
  }
  return rules
}

/**
 * Cerca lo SKILL.md di caveman: progetto → configurazione utente → copia inclusa nella mod.
 * La descrizione dei livelli che la skill trovata non dà si prende dalla copia inclusa.
 * @param dir cartella assoluta del progetto; undefined → si salta il progetto
 * @returns undefined se nessuna fonte è leggibile (lo segnala con una notifica)
 */
async function loadRules($: EngineInterface, dir: string | undefined): Promise<LoadedRules | undefined> {
  const failures: string[] = []
  const bundledPath = joinPath($.plugin.root, BUNDLED_SKILL)

  const candidates: { path: string; label: string }[] = []
  if (dir !== undefined) candidates.push({ path: joinPath(dir, `.claude/${SKILL_IN_CONFIG_DIR}`), label: 'progetto' })
  const configDir = await userConfigDir($)
  if (configDir !== undefined) candidates.push({ path: joinPath(configDir, SKILL_IN_CONFIG_DIR), label: 'utente' })

  for (const candidate of candidates) {
    const raw = await tryRead($, candidate.path, failures)
    if (raw === undefined) continue
    const text = stripFrontmatter(raw)
    let hints = levelHints(text)
    if (hints.lite === undefined || hints.full === undefined || hints.ultra === undefined) {
      const bundled = await tryRead($, bundledPath, failures)
      if (bundled !== undefined) hints = { ...levelHints(stripFrontmatter(bundled)), ...hints }
    }
    return { text, source: `${candidate.label} (${candidate.path})`, hints }
  }

  const bundled = await tryRead($, bundledPath, failures)
  if (bundled !== undefined) {
    const text = stripFrontmatter(bundled)
    return { text, source: 'copia inclusa nella mod', hints: levelHints(text) }
  }
  $.ui.toast(`${NO_RULES_TOAST} [${failures.join(' | ')}]`)
  return undefined
}

/**
 * Decide la riga da allegare a un messaggio scritto da una persona e aggiorna lo stato
 * della conversazione ("sospeso", ultimo stato detto).
 * @returns la riga, o undefined se non c'è niente da dire (terse spento e mai attivo qui,
 *          oppure regole introvabili)
 */
async function lineFor(
  $: EngineInterface,
  level: TerseLevel,
  text: string,
  cache: RulesCache,
): Promise<string | undefined> {
  const spoken = level === 'off' ? undefined : spokenSwitch(text)
  if (spoken !== undefined) await setSuspended($, spoken === 'suspend')

  const previous = await readTold($)
  // Terse spento e mai attivo in questa conversazione: il modello non ne sa nulla, non serve dirgli niente.
  if (level === 'off' && previous === null) return undefined

  const loaded = await rulesFor($, cache)
  if (loaded === undefined) return undefined

  const state: TerseState = level === 'off' ? 'off' : (await isSuspended($)) ? 'suspended' : level
  if (previous !== state) await tryRemember($, state)
  const hint = state === 'off' || state === 'suspended' ? undefined : loaded.hints[state]
  return stateLine(state, previous, hint)
}

export const register: Register = (on, options: PluginOptions) => {
  const level = readLevel(options)
  // "off" solo se scritto: qualsiasi altro valore (assente, non valido) = on, il comportamento di sempre.
  const withSubagents = options.subagents !== 'off'
  // Regole lette, una voce per cartella di progetto (vedi rulesFor).
  const rulesByDir: RulesCache = new Map()

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: COMMAND,
      description: 'Terse: status | off | lite | full | ultra | pausa | riprendi',
      argumentHint: '[off|lite|full|ultra|pausa|riprendi]',
    })
    // Niente pre-caricamento qui: nell'app desktop session.start gira nella
    // sessione di riserva, non nel progetto. Si legge alla prima richiesta.
    return next(e)
  }).catch(($, e, next) => next(e))

  // Livello sempre visibile nel footer del prompt (riga di modello, effort),
  // solo "terse=<livello>" ("terse=pausa" se sospeso). Perché non $.ui.status:
  // lì l'app desktop mette davanti il nome della mod. Perché un testo proprio: le
  // `modes` disegnate dall'engine l'app desktop non le mostra; un Text proprio sì.
  // Convivenza con context-guard (stesso schema): ognuna aggiunge la sua etichetta
  // a `modes` e chiede a chi sta sotto; chi trova sotto solo l'engine disegna il
  // testo con tutte le etichette. Ordine indifferente.
  // Un cambio livello ricarica la mod → il footer viene ridisegnato da solo.
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    if (level === 'off') return next(e)
    const isPaused = await isSuspended($) // letto durante il disegno → ridisegno a ogni cambio
    const modes = [...e.props.modes, statusText(level, isPaused)]
    const drawn = await next({ ...e, props: { ...e.props, modes } })
    if (drawn.type !== 'engine') return drawn // un'altra mod sotto ha già disegnato tutto
    const { Text } = $.ui.resolve(e)
    return Text({ dimColor: true, children: modes.join(MODES_SEPARATOR) })
  }).catch(($, e, next) =>
    // Fail-open: se il disegno si rompe il footer resta quello dell'engine.
    next(e),
  )

  // Il cuore della mod: sezione terse in coda al system prompt. Il testo non dipende
  // dal livello attivo (vedi in testa al file), quindi resta uguale per tutta la conversazione.
  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    // Terse spento: niente sezione, salvo in una conversazione dove era attivo. Lì la
    // sezione è già nel prompt: resta uguale, e la riga accanto ai messaggi dice che è spento.
    if (level === 'off' && (await readTold($)) === null) return composed
    // I compagni di squadra (agent team) sono subagent: con subagents=off non ricevono la sezione.
    if (!withSubagents && e.traits.includes('teammate')) return composed

    const loaded = await rulesFor($, rulesByDir)
    if (loaded === undefined) return composed
    const withoutLine = withSubagents && level !== 'off' ? level : undefined
    const section = { id: SECTION_ID, text: buildSection(loaded.text, withoutLine), scope: 'session' as const }
    // Toglie un'eventuale copia già presente (id unico per lista), poi aggiunge in fondo.
    return { sections: [...composed.sections.filter(s => s.id !== SECTION_ID), section] }
  }).catch(($, e, next) =>
    // Fail-open: se la mod si rompe il prompt resta quello dell'engine.
    next(e),
  )

  // Riga con il livello accanto a ogni messaggio scritto da una persona. Comandi "/" e
  // messaggi automatici (notifiche, timer, altre sessioni) esclusi: lì resta valida l'ultima riga.
  on('prompt.submit', async ($, e, next) => {
    if (e.command !== undefined || !isPersonSubmit(toSubmitFacts(e))) return next(e)
    const line = await lineFor($, level, e.text, rulesByDir)
    if (line === undefined) return next(e)
    return next({ ...e, context: [...(e.context ?? []), line] })
  }).catch(($, e, next) =>
    // Fail-open: se la riga si rompe il messaggio parte comunque.
    next(e),
  )

  // /clear: comincia una conversazione nuova, senza sospensione e senza "già detto".
  // Le altre chiusure non toccano lo stato: deve restare scritto per quando si riprende.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') {
      await setSuspended($, false)
      if ((await readTold($)) !== null) await tryRemember($, null)
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('command.run', { command: COMMAND }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg === '' || arg === 'status') {
      const source = level === 'off' ? '—' : ((await rulesFor($, rulesByDir))?.source ?? 'non trovate')
      return { text: commandStatus(level, await isSuspended($), withSubagents, source) }
    }
    if (SUSPEND_WORDS.has(arg)) {
      if (level === 'off') return { text: RESUME_WHILE_OFF }
      await setSuspended($, true)
      return { text: SUSPENDED }
    }
    if (RESUME_WORDS.has(arg)) {
      if (level === 'off') return { text: RESUME_WHILE_OFF }
      await setSuspended($, false)
      return { text: resumed(level) }
    }
    const chosen = parseLevel(arg)
    if (chosen === undefined) return { text: COMMAND_USAGE }
    // Scegliere un livello è anche riprendere: una sospensione rimasta lo renderebbe muto.
    if (chosen !== 'off') await setSuspended($, false)
    if (chosen === level) return { text: levelSaved(chosen) }
    // Scrive l'opzione userConfig nei settings: la mod si ricarica col nuovo livello.
    const failure = await trySaveOption($, LEVEL_CONFIG_KEY, chosen)
    if (failure !== undefined) return { text: levelNotSaved(chosen, PLUGIN_NAME, failure) }
    return { text: levelSaved(chosen) }
  }).catch(($, e, next) => ({
    text: `Terse: comando non riuscito (${next.error.message ?? next.error.kind}). ${COMMAND_USAGE}`,
  }))
}
