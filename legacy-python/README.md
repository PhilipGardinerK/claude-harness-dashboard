> **Archived.** This is the earlier, all-Python version of the dashboard. It has been replaced by the Next.js app in the
> folder above, which does everything this did. It still needs the harness at `../harness` (it no longer finds it
> from here), and its tests expect to live next to `bridge.py`. It is kept only for reference and can be deleted.

# Harness Dashboard

A small web page, run from your terminal, for **looking at what the harness has learned** and for **testing with and
without it, side by side**.

It is a separate program. It lives outside the harness, is not installed into Claude Code, adds no hooks, and never
changes the command line harness. It only **reads** your harness data and reuses the harness's own code, so what it
shows is what the harness actually does.

## Run it

```sh
./dashboard            # opens http://127.0.0.1:8765 in your browser; Ctrl-C to stop
```

Nothing to install: it needs only Python 3 (macOS already has it) and, for the test tab, the `claude` command you
already use. Useful options: `--port 9000`, `--no-browser`, `--timeout 300` (seconds to wait per test run).

## The five tabs

| Tab | What it shows |
|---|---|
| **Overview** | Whether the harness is running, halted or frozen; how many lessons, projects and sessions; where it reads from. |
| **Lessons** | Every approved and waiting lesson with its tags, how many sessions loaded it, when last, and flags (stale, never loaded, may contradict another, model-drafted, off in a project). Pick a project to see, for each lesson, whether it loads there and why not. |
| **Test with / without** | The side-by-side comparison, below. |
| **Activity** | Which sessions loaded which lessons, what was held back, and the content-free audit log. |
| **Skills & commands** | The `/harness:...` skills for inside Claude Code and the `harness ...` terminal commands, taken from the installed harness. |

## Testing with and without the harness

1. Write a prompt. (Examples are one click away. Pick something a lesson might change the answer to.)
2. Pick a project, or type stack tags. The dashboard shows exactly which lessons the harness would load for it, and
   why any lesson is held back (tags don't match, switched off, contradicts another, deny-listed, over budget).
3. Untick a lesson to test without it. To test whether **one** lesson helps, untick all the others.
4. **Run both.** You get the two answers next to each other with the differences highlighted, plus time, cost and
   tokens. Rate which was better, add a note, download it as Markdown, or delete it.

### What a test actually does

What the harness changes about a Claude Code session is the lessons text it injects at the start. So the two runs
are identical except for that text:

- **Without harness:** your prompt alone.
- **With harness:** the same prompt, plus the lessons text the harness would inject, worked out with the harness's own
  selection code and added to the system prompt.

Both run **text-only** (no tools, no files), in an **empty throwaway folder**, with **no saved session**, under a
**spending cap** (default $0.50 per run), with your normal Claude settings. Both set `HARNESS_KILL=1`, so the real
harness hooks stay off and **nothing is written to `~/.harness`**. A comparison costs two model calls, usually a few
cents. If the harness is **halted**, the test is switched off (a halted harness injects nothing); frozen still works.

### What it can and cannot tell you

- It is a **simulation of the harness's effect**, not a run of its hooks: the lessons arrive in the system prompt
  rather than as hook context. Close, not identical.
- **One run each is an anecdote.** Model answers vary from run to run, so repeat a prompt a few times before
  concluding a lesson helps.
- It tests a lesson's effect on an answer to a prompt you choose. It does not measure your real sessions.

## Safety and privacy

- **Read-only on the harness.** It never writes to `~/.harness`, the plugin folder, or any project's `.harness/`.
  Tests prove a whole session (including running comparisons) leaves your harness data byte-for-byte unchanged.
- **Local only.** It listens on `127.0.0.1` and checks the `Host` header, so other machines, and web pages in your
  browser, cannot reach it. Changes require a per-launch token. The page has a strict content-security policy and
  never inserts text as HTML (lesson text and model output are untrusted).
- **Its own files.** Saved test runs go in `~/.harness-dashboard/runs/` (private, mode 0600). They contain your
  prompts and the answers. Untick "Save this run" to keep one in memory only, or delete any run with its button.
  **Do not put client material in a test prompt**: it goes to the model, like any prompt. The page warns if your prompt
  contains a deny-listed name, a secret, an email address or an IP.
- **Deny-list.** Shown only as a count, never the names.
- The only thing that leaves your machine is what `claude` itself sends, exactly as in normal use.

## Where it gets the harness

In order: `--scripts DIR`, `$HARNESS_SCRIPTS`, the installed plugin (`~/.claude/skills/harness`), then a `harness`
folder next to this one. It needs harness **0.8.0 or newer** and says so if what it finds is older. Data comes from
`~/.harness`, or `--harness-home DIR` / `$HARNESS_HOME` to look at another store (read-only; handy for demos).

## If something is off

| You see | Do this |
|---|---|
| "The harness was not found" | Run `./install.sh` in the harness folder, then press Refresh. |
| "harness halted" banner, test disabled | `harness resume` in a terminal. |
| "`claude` was not found" | Install Claude Code, or `DASHBOARD_CLAUDE=/path/to/claude ./dashboard`. |
| "no lessons to add" | Pick a project or stack that has approved lessons, or add one with `/harness:learn`. |
| A run errors | The error text from `claude` is shown in that pane (a spending cap hit, no credit, not logged in). |

## Tests

```sh
python3 -B -m unittest discover -s tests -t tests
```

Standard library only. They use a stub `claude`, so they cost nothing and need no network.
