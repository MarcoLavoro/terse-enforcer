/**
 * rules.ts — logica pura della mod terse-enforcer (niente $, niente I/O).
 *
 * Cosa fa: valida il livello, legge dal testo della skill caveman le regole e la
 * descrizione di ogni livello, compone la sezione del system prompt e la riga
 * "[terse-enforcer]" allegata ai messaggi, riconosce "stop terse".
 * Quando si usa: chiamata da register.ts; testabile da sola.
 *
 * Unica definizione dei livelli: LEVELS qui sotto per i nomi (gli stessi di
 * plugin.json → userConfig.level.options), la tabella "Intensity" della skill
 * per il significato. Nessun riassunto scritto a mano.
 */
import type { TerseState } from '../types'

/** Livelli accettati. "off" = la mod non impone nulla. */
export const LEVELS = ['off', 'lite', 'full', 'ultra'] as const
export type TerseLevel = (typeof LEVELS)[number]

/** Livello attivo: tutti tranne "off". */
export type ActiveLevel = Exclude<TerseLevel, 'off'>

/** Livelli con regole proprie nella skill (tabella "Intensity" ed esempi). */
export const ACTIVE_LEVELS: readonly ActiveLevel[] = ['lite', 'full', 'ultra']

/** Livello di riserva se l'opzione utente manca o non è valida (quello vero è in plugin.json → userConfig). */
export const DEFAULT_LEVEL: TerseLevel = 'full'

/** Id della sezione nel system prompt: "<plugin>:<nome>", come chiede l'engine. */
export const SECTION_ID = 'terse-enforcer:rules'

/** Inizio di ogni riga che la mod allega a un messaggio: il system prompt la cita con questo nome. */
export const LINE_TAG = '[terse-enforcer]'

// MODIFICABILE: cosa non va mai compresso, ripetuto accanto a ogni messaggio.
// Sta qui e non solo nella skill perché il system prompt è lontano dal turno:
// sono i casi in cui un testo compresso fa danni (un avviso frainteso, un commit illeggibile).
export const CLARITY_CLAUSE =
  'Sempre in chiaro, mai compressi: avvisi di sicurezza, conferme di azioni irreversibili, messaggi di commit, file scritti su disco, codice, nomi di API ed errori (citati esatti).'

// MODIFICABILE: lunghezza massima di un messaggio perché "stop terse" valga come comando.
// In un messaggio lungo la frase è quasi sempre citata, non un ordine.
const MAX_SPOKEN_LENGTH = 60

// MODIFICABILE: origini di un messaggio che NON sono una persona (notifiche, timer, altre sessioni).
// A questi messaggi la mod non allega niente: resta valida l'ultima riga ricevuta.
const MACHINE_ORIGINS = new Set([
  'task-notification',
  'scheduled-trigger',
  'peer',
  'peer-send-message',
  'projects-relay',
  'coordinator',
  'observer',
  'observer-activity',
  'auto-continuation',
])

/** Da dove arriva un messaggio (`e.origin` + `e.isMeta` di prompt.submit); campi assenti su un engine più vecchio. */
export type SubmitFacts = {
  kind?: string
  isMeta?: boolean
  /** Solo per kind "plugin": la mod l'ha inviato come parole dell'utente. */
  asUser?: boolean
}

/** @returns il livello se `value` è uno di LEVELS (maiuscole ignorate), altrimenti undefined. */
export function parseLevel(value: unknown): TerseLevel | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase()
  return (LEVELS as readonly string[]).includes(normalized) ? (normalized as TerseLevel) : undefined
}

/** Rende valido uno stato letto da $.state (che torna anche da una conversazione ripresa). */
export function asState(value: unknown): TerseState | null {
  return value === 'lite' || value === 'full' || value === 'ultra' || value === 'off' || value === 'suspended'
    ? value
    : null
}

/**
 * Toglie il frontmatter YAML (`--- ... ---` in testa) da un SKILL.md:
 * al modello servono le regole, non i metadati della skill.
 */
export function stripFrontmatter(markdown: string): string {
  const match = /^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(markdown)
  return (match === null ? markdown : markdown.slice(match[0].length)).trim()
}

/**
 * Legge dalla tabella "Intensity" della skill la descrizione di ogni livello:
 * riga "| **ultra** | Abbreviate prose words … |" → { ultra: "Abbreviate prose words …" }.
 * Un livello che la skill non descrive (formato cambiato) resta assente.
 */
export function levelHints(rules: string): Partial<Record<ActiveLevel, string>> {
  const hints: Partial<Record<ActiveLevel, string>> = {}
  for (const line of rules.split(/\r?\n/)) {
    const match = /^\s*\|\s*\*\*(\w+)\*\*\s*\|(.*)\|\s*$/.exec(line)
    const level = ACTIVE_LEVELS.find(l => l === match?.[1]?.toLowerCase())
    const text = match?.[2]?.trim()
    if (level !== undefined && text !== undefined && text !== '') hints[level] = text
  }
  return hints
}

/**
 * Toglie dalle regole della skill la riga "Default: …": il livello attivo non lo decide
 * il system prompt ma la riga accanto ai messaggi. Tutto il resto resta com'è.
 * Se la skill cambia formato la regex non trova nulla e il testo resta intero.
 */
export function neutralRules(rules: string): string {
  return rules
    .split(/\r?\n/)
    .map(line =>
      /^\s*Default:/.test(line)
        ? `Active level: not written here. It comes in the "${LINE_TAG}" line next to the user's messages.`
        : line,
    )
    .join('\n')
}

/**
 * Compone la sezione del system prompt: regole della skill, senza dire qual è il livello attivo.
 * Perché: una sezione già mandata resta nel prompt della conversazione, quindi un livello scritto
 * qui diventerebbe vecchio al primo cambio. Il livello viaggia nella riga accanto ai messaggi.
 * @param rules testo delle regole (già senza frontmatter)
 * @param withoutLine cosa fare se quella riga non è mai arrivata (es. un subagent):
 *   un livello = usare quello; undefined = scrivere in forma normale
 */
export function buildSection(rules: string, withoutLine: ActiveLevel | undefined): string {
  return [
    '# Terse — stile delle risposte (imposto dalla mod terse-enforcer)',
    '',
    neutralRules(rules),
    '',
    `LIVELLO ATTIVO: non è scritto in questa sezione. Arriva nella riga "${LINE_TAG}" accanto ai messaggi dell'utente.`,
    'Vale sempre l\'ultima riga ricevuta, anche quando dice che terse è spento o sospeso: in quel caso rispondi in forma normale.',
    withoutLine === undefined
      ? 'Se non hai mai ricevuto quella riga (es. sei un subagent): scrivi in forma normale, senza compressione.'
      : `Se non hai mai ricevuto quella riga (es. sei un subagent): usa il livello ${withoutLine.toUpperCase()}.`,
    'L\'utente cambia livello con /terse <off|lite|full|ultra>; "stop terse" / "normal mode" lo sospendono per la conversazione, /terse riprendi lo riattiva.',
  ].join('\n')
}

/** Nome di uno stato come lo legge il modello. */
function stateName(state: TerseState): string {
  if (state === 'off') return 'spento'
  return state === 'suspended' ? 'sospeso' : state
}

/**
 * Riga allegata a un messaggio dell'utente: dice lo stato di adesso e, se è cambiato
 * dall'ultima riga mandata in questa conversazione, lo dice una volta.
 * Perché: il system prompt è lontano dal turno e seguito da molte istruzioni; una riga
 * accanto al messaggio pesa di più (anti-drift) ed è l'unico posto dove il livello è sempre aggiornato.
 * @param state stato di adesso
 * @param previous ultimo stato comunicato in questa conversazione; null = mai
 * @param hint descrizione del livello presa dalla skill; undefined se la skill non la dà
 */
export function stateLine(state: TerseState, previous: TerseState | null, hint: string | undefined): string {
  if (state === 'off' || state === 'suspended') {
    const what =
      state === 'off'
        ? 'Terse disattivato dall\'utente'
        : 'Terse sospeso dall\'utente per questa conversazione'
    return `${LINE_TAG} ${what}: rispondi in forma normale, senza compressione. Le regole terse del system prompt non valgono finché questa riga non cambia.`
  }
  const change =
    previous !== null && previous !== state
      ? `Livello cambiato: ora ${state.toUpperCase()} (prima: ${stateName(previous)}). `
      : ''
  const detail = hint === undefined ? '' : ` ${hint.replace(/[.\s]+$/, '')}.`
  return `${LINE_TAG} ${change}Stile terse livello ${state.toUpperCase()}:${detail} ${CLARITY_CLAUSE}`
}

/**
 * Riconosce le frasi con cui l'utente sospende o riprende terse a parole.
 * "stop terse" / "basta terse" / "normal mode" / "modalità normale" → suspend;
 * "resume terse" / "riprendi terse" / "terse on" → resume.
 * Vale solo in un messaggio corto: in uno lungo la frase è quasi sempre citata.
 */
export function spokenSwitch(text: string): 'suspend' | 'resume' | undefined {
  const said = text
    .toLowerCase()
    .replace(/[.!?,;:"'«»()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (said === '' || said.length > MAX_SPOKEN_LENGTH) return undefined
  if (/^(normal mode|modalit[aà] normale)$/.test(said)) return 'suspend'
  if (/(^| )(stop|basta|niente|pausa) (?:terse|caveman)( |$)/.test(said)) return 'suspend'
  if (/(^| )(resume|riprendi|riattiva) (?:terse|caveman)( |$)|^(?:terse|caveman) on$/.test(said)) return 'resume'
  return undefined
}

/**
 * true se il messaggio è scritto da una persona (o dal prompt di `claude -p`, che è suo):
 * solo a questi la mod allega la riga. Non lo sono i messaggi che la persona non vede
 * (isMeta), le notifiche dei task, i timer, le altre sessioni, le altre mod.
 */
export function isPersonSubmit(submit: SubmitFacts): boolean {
  if (submit.isMeta === true) return false
  if (submit.kind === undefined) return true
  if (MACHINE_ORIGINS.has(submit.kind)) return false
  if (submit.kind === 'plugin') return submit.asUser === true
  return true
}
