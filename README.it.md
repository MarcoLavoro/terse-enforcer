<p align="center"><img src=".github/banner.it.svg" alt="terse-enforcer: Risposte corte che restano corte anche nelle conversazioni lunghe" width="100%"></p>

<p align="right"><a href="README.md">English</a> · <b>Italiano</b></p>

# terse-enforcer

**Risposte corte, con tutta la sostanza tecnica, anche dopo cento messaggi.** Scegli il livello una volta; la mod lo tiene attivo.

## Perché

Se vuoi risposte sempre dense, senza riempitivi ma con i dettagli tecnici, devi chiederlo di nuovo in ogni nuova conversazione.

Questa mod non si affida alla memoria del modello: le regole stanno nel system prompt e il livello attivo viene ripetuto accanto a ogni tuo messaggio.

## I tre livelli

La stessa risposta a «Perché questo componente React si ridisegna?»:

| Livello | Risposta |
|---|---|
| `lite` | «Il componente si ridisegna perché crei un nuovo riferimento a ogni render. Avvolgilo in `useMemo`.» |
| `full` (predefinito) | «Nuovo ref oggetto a ogni render. Prop inline = nuovo ref = re-render. Avvolgi in `useMemo`.» |
| `ultra` | «Prop obj inline → nuovo ref → re-render. `useMemo`.» |

*Esempi tradotti dalle regole incluse, non presi da una sessione vera.*

**Mai compressi:** avvisi di sicurezza, conferme di azioni irreversibili, messaggi di commit, file scritti su disco, codice, nomi di API e messaggi di errore.

## Installazione

Dal terminale, su Windows, macOS e Linux:

```
claude plugin install terse-enforcer --marketplace MarcoLavoro/terse-enforcer
```

Poi apri una sessione nuova di Claude Code. Solo per il progetto in cui sei: aggiungi `--scope project`.

Per aggiornarla: `claude plugin update terse-enforcer@terse-enforcer`. Per toglierla: `claude plugin uninstall terse-enforcer`.

Per partire da un altro livello, aggiungi `--config level=lite` al comando di installazione.

**Controlla che funzioni:** in basso, sotto il prompt, compare `terse=full`, e `/terse` risponde con il livello e la fonte delle regole.

## Comandi

| Comando | Cosa fa |
|---|---|
| `/terse` | Mostra livello, subagent e fonte delle regole |
| `/terse lite`, `full`, `ultra` | Cambia il livello e lo salva |
| `/terse off` | Lo spegne in tutte le sessioni |
| `/terse pausa` | Lo sospende in questa conversazione |
| `/terse riprendi` | Lo riattiva |

Puoi anche dirlo a parole, con un messaggio breve: «stop terse», «modalità normale», «riprendi terse».

## Opzioni

| Opzione | Valori | Predefinito | Cosa fa |
|---|---|---|---|
| `level` | `off` `lite` `full` `ultra` | `full` | Quanto comprimere |
| `subagents` | `on` `off` | `on` | Se anche i subagent scrivono in modo stringato |

Per cambiare `subagents`, dal terminale:

```
echo '{"subagents":"off"}' | claude plugin configure terse-enforcer --values-stdin
```

Poi apri una sessione nuova o esegui `/reload-plugins`.

## Da dove arrivano le regole

Dal primo che esiste:

1. `.claude/skills/caveman/SKILL.md` nel progetto
2. `skills/caveman/SKILL.md` nella tua cartella di configurazione di Claude Code
3. la copia inclusa nella mod, [`rules/caveman-SKILL.md`](rules/caveman-SKILL.md)

La copia inclusa deriva da [caveman](https://github.com/JuliusBrussee/caveman) di Julius Brussee. Questa mod è un progetto indipendente, non affiliato all'originale: dettagli in [NOTICE.md](NOTICE.md).

## Requisiti e limiti

- Claude Code 2.1.323 o successivo. Provata sulla 2.1.358, su Windows; mai su macOS o Linux.
- Accorcia le risposte di circa un terzo ([vedi le prove](#prove)), ma le regole aggiungono circa 1.500 token al contesto.
- Con `subagents=on` i subagent usano il livello scelto all'avvio della sessione.
- Se lo spegni a metà, le regole restano nel system prompt di quella conversazione: è la riga accanto ai messaggi a dire che non valgono più.

## Prove

**Quattro domande tecniche**, fatte due volte ciascuna in una sessione nuova, con Sonnet:

| | Lunghezza media della risposta | Rispetto al normale |
|---|---|---|
| Claude normale | 976 token | |
| `full` | 659 | **−32%** |
| `ultra` | 565 | **−42%** |
| Senza mod, con «rispondi in breve» nella domanda | 502 | −49% |

I punti chiave cercati c'erano in tutte le risposte con la mod.

**Otto domande di fila, nella stessa conversazione:**

| | Totale |
|---|---|
| Claude normale | 6.206 token |
| `full` | circa 4.300 (**−31%**), ancora corto all'ultima domanda |
| Senza mod, con «da ora in poi rispondi sempre in breve» detto una volta all'inizio | 1.400-2.300 (circa −70%), anche lui ancora corto all'ultima domanda |

Quindi, se vuoi solo una risposta corta, **chiederla funziona altrettanto bene e accorcia di più**. La differenza è cosa viene tolto. Nelle risposte messe a confronto, chiedere di essere brevi ha tolto contenuto: comandi, esempi, trappole. Le risposte con la mod li avevano ancora. In più vale da sola in ogni nuova conversazione.

**Non provati:** il livello `lite`, i subagent e conversazioni più lunghe di 8 domande.

I 30 test automatici della mod passano tutti.

> [!NOTE]
> Le prove sono piccole apposta, per non sprecare token: un indizio, non una dimostrazione. La conversazione di otto domande è stata fatta una volta con Claude normale e due per ciascuna delle altre. Domande in italiano, fatte il 29 dicembre 2026 con Claude Code 2.1.358 su Windows.

## Cosa c'è dentro

| File | A cosa serve |
|---|---|
| [`hooks/rules.ts`](hooks/rules.ts) | Livelli, regole e frasi che lo sospendono |
| [`hooks/messages.ts`](hooks/messages.ts) | I testi per l'utente |
| [`hooks/register.ts`](hooks/register.ts) | Il collegamento agli eventi di Claude Code |
| [`tests/`](tests/terse-enforcer.test.ts) | I test: `claude plugin test .` |

## Progetti collegati

| Nome | Tipo | Cosa fa |
|---|---|---|
| [`context-guard`](https://github.com/MarcoLavoro/context-guard) | mod | Si ferma prima che il contesto si riempia e chiede se passare le consegne |
| [`workflow-audit`](https://github.com/MarcoLavoro/workflow-audit) | skill | Misura dove finiscono i token nelle sessioni |
| [`precision`](https://github.com/MarcoLavoro/precision) | skill | Una fonte per ogni dato, niente «funziona» senza averlo eseguito |

## Licenza

Copyright (c) 2026 MarcoLavoro. [PolyForm Strict 1.0.0](LICENSE.md): puoi usare la mod per scopi non commerciali. Non puoi ridistribuirla, modificarla né crearne opere derivate. Fa eccezione `rules/caveman-SKILL.md`, che resta sotto Apache-2.0: vedi [NOTICE.md](NOTICE.md).
