<p align="center"><img src=".github/banner.svg" alt="terse-enforcer: Short answers that stay short in long conversations" width="100%"></p>

<p align="right"><b>English</b> · <a href="README.it.md">Italiano</a></p>

# terse-enforcer

**Short answers, all the technical substance, even after a hundred messages.** You pick the level once; the mod keeps it on.

## Why

Ask Claude to be brief and it will be, for a while. Then the conversation grows, the instruction gets further away, and the long paragraphs come back.

This mod doesn't rely on the model's memory: the rules sit in the system prompt, and the active level is repeated next to every message you write.

## The three levels

The same answer to "Why does this React component re-render?":

| Level | Answer |
|---|---|
| `lite` | "Your component re-renders because you create a new object reference each render. Wrap it in `useMemo`." |
| `full` (default) | "New object ref each render. Inline object prop = new ref = re-render. Wrap in `useMemo`." |
| `ultra` | "Inline obj prop → new ref → re-render. `useMemo`." |

*Examples from the bundled rules, not from a real session.*

**Never compressed:** security warnings, confirmations of irreversible actions, commit messages, files written to disk, code, API names and error messages.

## Installation

From the terminal, on Windows, macOS and Linux:

```
claude plugin install terse-enforcer --marketplace MarcoLavoro/terse-enforcer
```

Then open a new Claude Code session. For the current project only, add `--scope project`.

To update it: `claude plugin update terse-enforcer@terse-enforcer`. To remove it: `claude plugin uninstall terse-enforcer`.

> [!NOTE]
> The mod's own messages are in Italian. The commands below work in English.

To start from another level, add `--config level=lite` to the install command.

**Check that it works:** the prompt footer shows `terse=full`, and `/terse` answers with the level and where the rules come from.

## Commands

| Command | What it does |
|---|---|
| `/terse` | Shows level, subagents and source of the rules |
| `/terse lite`, `full`, `ultra` | Changes the level and saves it |
| `/terse off` | Turns it off in every session |
| `/terse stop` | Suspends it in this conversation |
| `/terse resume` | Turns it back on |

You can also just say it, in a short message: "stop terse", "normal mode", "resume terse".

## Options

| Option | Values | Default | What it does |
|---|---|---|---|
| `level` | `off` `lite` `full` `ultra` | `full` | How much to compress |
| `subagents` | `on` `off` | `on` | Whether subagents write tersely too |

To change `subagents`, from the terminal:

```
echo '{"subagents":"off"}' | claude plugin configure terse-enforcer --values-stdin
```

Then open a new session or run `/reload-plugins`.

## Where the rules come from

The first one that exists:

1. `.claude/skills/caveman/SKILL.md` in the project
2. `skills/caveman/SKILL.md` in your Claude Code configuration folder
3. the copy bundled with the mod, [`rules/caveman-SKILL.md`](rules/caveman-SKILL.md)

The bundled copy derives from [caveman](https://github.com/JuliusBrussee/caveman) by Julius Brussee. This mod is an independent project, not affiliated with the original: details in [NOTICE.md](NOTICE.md).

## Requirements and limits

- Claude Code 2.1.323 or later. Tried on 2.1.358, on Windows; never on macOS or Linux.
- It shortens the answers, but how many tokens it saves has not been measured. The rules and the level line take up some context too.
- With `subagents=on`, subagents use the level chosen when the session started.
- If you turn it off halfway through, the rules stay in that conversation's system prompt: it is the line next to your messages that says they no longer apply.

## What's inside

| File | What it's for |
|---|---|
| [`hooks/rules.ts`](hooks/rules.ts) | Levels, rules and phrases that suspend it |
| [`hooks/messages.ts`](hooks/messages.ts) | The texts for the user |
| [`hooks/register.ts`](hooks/register.ts) | The connection to Claude Code events |
| [`tests/`](tests/terse-enforcer.test.ts) | The tests: `claude plugin test .` |

## Related projects

| Name | Type | What it does |
|---|---|---|
| [`context-guard`](https://github.com/MarcoLavoro/context-guard) | mod | Stops before the context fills up and asks whether to hand over |
| [`workflow-audit`](https://github.com/MarcoLavoro/workflow-audit) | skill | Measures where the tokens go in your sessions |
| [`precision`](https://github.com/MarcoLavoro/precision) | skill | A source for every fact, no "it works" without running it |

## License

Copyright (c) 2026 MarcoLavoro. [PolyForm Strict 1.0.0](LICENSE.md): you may use the mod for noncommercial purposes. You may not redistribute it, modify it or create derivative works. Exception: `rules/caveman-SKILL.md` stays under Apache-2.0, see [NOTICE.md](NOTICE.md).
