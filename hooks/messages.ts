/**
 * messages.ts — testi della mod terse-enforcer per l'utente.
 *
 * Separati dalla logica: si cambiano le parole senza toccare il comportamento.
 * I testi per il modello (sezione e riga accanto ai messaggi) stanno in rules.ts,
 * perché si compongono dalle regole della skill.
 */

// MODIFICABILE: scritta nel footer del prompt.
export function statusText(level: string, isSuspended: boolean): string {
  return isSuspended ? 'terse=pausa' : `terse=${level}`
}

export const COMMAND_USAGE = 'Uso: /terse [status | off | lite | full | ultra | pausa | riprendi]'

// MODIFICABILE: notifica quando le regole non si trovano da nessuna parte, nemmeno nella mod.
export const NO_RULES_TOAST =
  'terse-enforcer: regole terse non trovate, nemmeno la copia inclusa nella mod. La mod non fa nulla finché non le trova.'

/** Risposta di /terse senza argomenti o con "status". */
export function commandStatus(level: string, isSuspended: boolean, withSubagents: boolean, source: string): string {
  const state = isSuspended && level !== 'off' ? `${level} (sospeso in questa conversazione)` : level
  return `Terse — livello: ${state} · subagent: ${withSubagents ? 'on' : 'off'} · regole da: ${source}`
}

export function levelSaved(level: string): string {
  return level === 'off'
    ? 'Terse spento e salvato nei settings: vale dal prossimo messaggio. /terse full per riaccenderlo.'
    : `Terse a livello ${level}, salvato nei settings: vale dal prossimo messaggio e nelle prossime sessioni.`
}

export const SUSPENDED =
  'Terse sospeso per questa conversazione (anche se la riprendi): dal prossimo messaggio risposte in forma normale. /terse riprendi per riattivarlo.'

export function resumed(level: string): string {
  return `Terse di nuovo attivo a livello ${level}, dal prossimo messaggio.`
}

export const RESUME_WHILE_OFF = 'Terse è spento (livello off). Scegli un livello: /terse lite | full | ultra.'

/**
 * Livello non salvabile dalla mod: comando da terminale per salvarlo a mano.
 * Perché: da Claude Code 2.1.3xx $.config.set non trova più le opzioni dei plugin
 * ("no /config row with key ...") → il comando restava senza risposta.
 * @param pluginName nome della mod; se è installata da più marketplace serve l'id completo
 * @param reason motivo restituito/lanciato dall'engine
 */
export function levelNotSaved(level: string, pluginName: string, reason: string): string {
  return [
    `Livello ${level} NON salvato dalla mod (${reason}).`,
    'Salvalo dal terminale (PowerShell, bash o zsh), poi apri una nuova sessione o esegui /reload-plugins:',
    `echo '{"level":"${level}"}' | claude plugin configure ${pluginName} --values-stdin`,
    `Se il comando non trova la mod, usa il suo id completo (${pluginName}@<marketplace>), come lo mostra "claude plugin list".`,
  ].join('\n')
}
