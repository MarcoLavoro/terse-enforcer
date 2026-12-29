/**
 * Contratto di stato della mod terse-enforcer.
 *
 * TerseState = cosa la mod ha detto al modello, nell'ultima riga "[terse-enforcer]"
 * di questa conversazione:
 *  - lite | full | ultra  stile terse a quel livello
 *  - off                  terse spento dall'utente (/terse off)
 *  - suspended            terse sospeso per questa conversazione ("stop terse")
 *
 * I due valori sono scritti con `lasts: 'transcript'`: restano con la conversazione
 * (ripresa, fork, compattazione) e ripartono da capo in una conversazione nuova.
 * Il transcript è un file modificabile: chi li legge li convalida prima di fidarsi.
 */
export type TerseState = 'lite' | 'full' | 'ultra' | 'off' | 'suspended'

declare module 'claude-code' {
  interface PluginState {
    'terse-enforcer': {
      // true = l'utente ha sospeso terse per questa conversazione.
      suspended: boolean
      // Ultimo stato comunicato al modello; null = in questa conversazione terse non è mai stato attivo.
      told: TerseState | null
    }
  }
}
