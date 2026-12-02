# Harness Dashboard

A web page, run from your terminal, for **looking at what the harness has learned** and for **testing with and
without it, side by side**. Built with Next.js, Tailwind CSS and shadcn/ui.

It is a separate program. It lives outside the harness, is not installed into Claude Code, adds no hooks, and
never changes the command line harness. It **reads** your harness data, and changes it only when you click: **add a lesson**
to the review queue, or **edit, approve or reject one waiting lesson**. It reuses the harness's own code, so what it shows and
what it accepts is what the harness actually does.

## Run it

```sh
./dashboard            # opens http://127.0.0.1:8765 in your browser; Ctrl-C to stop
```

The first run installs the dependencies and builds the app (about a minute). After that it starts in a second, and
rebuilds by itself only when the source changes. Options: `--port 9000`, `--no-open`, `--dev` (hot reload).

**You need** Node 20 or newer, Python 3 (macOS has it), and, for the test tab, the `claude` command you already use.

## Configure

Settings live in `.env.local` (copy `.env.example`). All are optional.

| Setting | What it does |
|---|---|
| `HARNESS_SCRIPTS` | The harness's Python scripts (needs harness **0.8.0 or newer**). Empty = look in `~/.claude/skills/harness/scripts`, then a `harness` folder next to this one. **Set this if your harness lives somewhere else.** |
| `HARNESS_HOME` | Use this instead of `~/.harness` (for demos and tests; lessons you add, edit or approve go here too). |
| `DASHBOARD_CLAUDE` | Path to `claude`. Empty = find it on `PATH`. |
| `DASHBOARD_CONVERSATIONS_DIR` | Where saved conversation tests go. Default: next to the saved runs. |
| `DASHBOARD_RUNS_DIR` | Where saved test runs go. Default `~/.harness-dashboard/runs`. |
| `DASHBOARD_TIMEOUT_S` | Seconds to wait for each side of a test. Default 180. |
| `DASHBOARD_PYTHON` | Python for the bridge. Default `python3`. |

## The five pages

| Page | What it shows |
|---|---|
| **Overview** | Whether the harness is running, halted or frozen; counts of lessons, projects and sessions; where it reads from. |
| **Lessons** | A fixed workspace: the toolbar and column headings stay put and only the rows scroll, so a long list never means a long page. Tabs show how many are approved and waiting; search matches every word you type, in any order. Click a lesson to open it in a side panel with its full text, tags, flags and history. Choose a project to see, for each lesson, whether it loads there and why not. **Capacity** shows how many of your lessons actually load and what the limit drops (below). **Contradictions** (next to Add a lesson) shows at a glance whether any two lessons contradict each other, and opens the full report (below). **Add a lesson** queues a new one; **Approve**, **Edit** and **Reject** act on a waiting one, from its row or from the panel (below). |
| **Test with / without** | The side-by-side comparison of **one prompt**, or of **a whole conversation** with a running-cost chart, below. |
| **Activity** | Which sessions loaded which lessons, what was held back, and the content-free audit log. |
| **Skills & commands** | Two tables, one per tab, in a fixed workspace (the headings stay put and the rows scroll, however many commands there are): the `/harness:...` skills for inside Claude Code and the `harness ...` terminal commands, read from the installed harness (so a new command, like `harness conflicts`, appears without any change here). Search across both; click a command to copy it. Where the dashboard does the same thing, the row says so and links there (for example `harness conflicts` shows “Dashboard: Contradictions”). |

## Adding a lesson

**Lessons → Add a lesson.** Write the lesson, pick a kind and stack tags. As you type, the harness's own checks run
(long enough, generic, not a duplicate; it also flags lessons that overlap or may contradict one you already have) and
nothing is saved. When it passes, **Add to review queue** hands it to the harness's own `propose`, exactly as
`harness learn` does:

- It lands in **waiting for review** and **does nothing** until you approve it (next section).
- The leak check, the deny-list, the duplicate and contradiction checks and the halted/frozen refusal are the
  harness's, not copies. If it says no, the reason is shown and **nothing is written**.
- Only generic advice belongs here: the tool, the rule, the symptom and the fix. No client, product or people
  names, URLs, internal paths, secrets or personal data. The checks catch obvious cases, not everything, so read it
  once more before approving.
- To see whether a new lesson helps before approving it, tick it under **Waiting for review** on the test tab. It is
  added to the "with harness" run only, marked as a trial on the result, and the real harness still does not load it.

## How many lessons load (Capacity)

Since harness 0.11.0 there is no limit on how many lessons you keep or load: only a token budget (1,500 by default, `token_budget` in
`~/.harness/config.json`, roughly 40 short lessons) limits what loads, plus an optional count limit (`max_inject_items`) if you set one.
Past the limit the lowest-ranked lessons are dropped, and before this button that was silent. **Capacity** on the Lessons page shows
the harness's own report (the same as `harness doctor`), with a badge that says **ok**, **full** or **N cut**:

- **Untagged lessons** (which load in every project) on their own, with a meter for tokens (and one for the lesson count, if you set a count limit). They can
  fill the limit everywhere before any tagged lesson is counted.
- **Each project**: how many that apply load, the lessons the limit **cut** (by name, with the reason), and what else is kept out
  (switched off here, deny-listed, contradicting a higher-ranked lesson, kept out by tags).
- **Lessons that can never load** because their tags match no project.
- **Your tags for a project.** A lesson tagged with a topic (`git`, `testing`) only loads in a project that has that tag, and topics
  cannot be detected the way tools (`node`, `python`) can. Add or remove **your** tags for a project right there. This is the
  harness's own `set_extra_tags`: the tags are checked like a lesson (generic, not a client name), refused while the harness is
  halted, and kept in your personal registry, **never in the project's committed config**. The only thing it changes is which of your
  lessons can load there.

The limits themselves are settings in a file the dashboard does not edit. A lesson you marked from the terminal
(`harness lessons always|match ID`, which says whether relevant loading should always or only on a match load it) shows that mark
in its row and panel; the dashboard only shows it.

## Checking that lessons do not contradict each other

The **Contradictions** button on the Lessons page runs the harness's own whole-store check (the same one as `harness conflicts`
and `harness doctor`, so the three can never disagree) when the page opens and again whenever a lesson is added, approved or
edited. Its badge says **none** or **N found** without opening anything. Click it for the report:

- **Approved lessons that contradict each other**: only one of each pair is loaded into a session. Each pair shows both lessons,
  what they disagree about, and the terminal commands to fix it (`harness review remove ID`, or `harness conflicts keep A B` to
  keep both on purpose). Click any lesson ID to open it.
- **Waiting lessons that contradict another**, **near-duplicates**, **overlaps**, and contradictions **you chose to keep**.
- The harness's own honest limit: it recognises opposite advice only from a few phrasings ("use X, not Y", "prefer X over Y",
  "always/never use X"), so it is a safety net, not a substitute for reading your lessons.

It is read-only. The dashboard cannot remove a lesson or record "keep both"; it shows you the command and the harness does it.
It needs harness 0.9.0 or newer (run `./install.sh` in the harness folder); with an older one the button says so.

## Reviewing waiting lessons

Open **Lessons → Waiting**. Each waiting lesson has **Edit**, **Approve** and **Reject** buttons. Clicking one opens the
full wording and asks you to confirm; nothing happens until you do, and it only ever acts on that one lesson (there is no
"approve all").

- **Edit** reworks the wording, kind and tags. It is the harness's own `edit`: the new wording goes through the same checks as
  a new lesson (long enough, generic, not a duplicate, no leak; the live check does not count the lesson as a duplicate of
  itself), and **the lesson stays waiting**. Editing never approves, so you still decide on the new wording. Saving
  with nothing changed is refused. An edit re-works any contradiction or overlap note.
- **Only waiting lessons can be edited.** The harness refuses to change an approved lesson, because that would change what
  is injected without a fresh approval. To change one, remove it (`harness review remove <ID>`) and add the new wording.

- **Approve** calls the harness's own `approve`. It **re-runs the leak check**, and it **refuses** if the lesson may
  contradict one you already approved, or while the harness is frozen or halted. A refusal is shown in the dialog and
  nothing changes. Approving a contradiction anyway (`--keep-both`) is deliberately not offered here: decide which to
  keep with `harness review` in a terminal.
- **Reject** calls the harness's own `reject`: it leaves the queue and is not proposed again in the same words.
- **Not here:** removing an approved lesson (`/harness:review` or `harness review remove`).
- Once approved, a lesson is offered in matching projects like any other, and the next "with harness" test uses it.

## Testing with and without the harness

**The layout.** The setup panel on the left stays on screen as the page scrolls, with **Run** and the cost note pinned at its
foot, so the button is never far away and the result appears right beside it. Settings you rarely change (the lessons, the
model and cap) are one-line summaries that open when you click **Change**; the long notes are behind “How this test works”.
On a narrow screen the setup is one column, Run is pinned to the bottom of the screen, and starting a run scrolls the results
into view.

1. Write a prompt (examples are one click away). Pick something a lesson might change the answer to.
2. Pick a project, or type stack tags. The page shows exactly which lessons the harness would load for it, and why
   any is held back (tags don't match, switched off, contradicts another, deny-listed, over budget).
3. Untick a lesson to test without it. To test whether **one** lesson helps, untick all the others.
4. **Run both.** You get the two answers next to each other with the differences highlighted, plus time, cost and
   tokens. Rate which was better, add a note, download it as Markdown, or delete it.

What the harness changes about a Claude Code session is the lessons text it injects at the start, so the two runs
are identical except for that text:

- **Without harness:** your prompt alone.
- **With harness:** the same prompt plus the lessons text the harness would inject, worked out with the harness's own
  selection code and added to the system prompt.

Both run **text-only** (no tools, no files), in an **empty throwaway folder**, with **no saved session**, under a
**spending cap** (default $0.50 per run), with your normal Claude settings. Both set `HARNESS_KILL=1`, so the real
harness hooks stay off and **nothing is written to `~/.harness`**. A comparison is two model calls, usually a few
cents. If the harness is **halted**, the test is switched off (a halted harness injects nothing); frozen still works.

**What it cannot tell you.** It simulates the harness's effect rather than running its hooks (the lessons arrive in the
system prompt, not as hook context). **One run each is an anecdote**: answers vary, so repeat a prompt a few times
before concluding a lesson helps. It tests an answer to a prompt you choose, not your real sessions.

## Showing the cost over a conversation

One prompt shows one answer; the cost of the harness is spread over a whole session. On the **Test** tab choose **A conversation**:

1. Write 2 to 8 messages, or start from an example conversation. Pick the project or stack and the lessons as for one prompt.
2. **Run conversation.** Each side is one `claude` session. The next message is sent only after the last is answered, so the
   model sees a real conversation. It is 2 × (number of messages) model calls and the cost grows with each message, so keep the
   conversation short and the cap per side low (default $0.50 for the whole conversation).
3. You get a **headline** (“12.4% cheaper with the harness”, or “3.1% more expensive”, stated just as plainly), a **running-cost
   chart** of the two sides (hover or use the arrow keys to read each message; a table view is one click away), a table of each
   message's cost, output tokens and cache written and read, and the whole conversation side by side.
4. **Download as a page** gives one self-contained HTML file to share (no scripts, no outside requests, works offline, light and
   dark), or **Download as Markdown**. Saved conversations are kept privately in `~/.harness-dashboard/conversations/`.

**A third run: relevant loading (a prototype).** In *Options*, switch on *Also try relevant loading* to run the conversation a
third time the way the harness's `relevant` mode would: only your preference and convention lessons at the start, then, before each
message, the harness's own plan (`harness relevant`) of which task lessons *that message* matches, never one twice. It costs a third as
much again, and it chooses its own lessons, so ticking lessons above does not apply to it. The result adds a headline that says
"cheaper" or "more expensive" than both other runs, a third line on the chart (every line is named at its end, with leader lines where
they finish close together), its cost and the lessons it added for each message, and its answers beside the others. Read the answers
as well as the cost: keyword matching can miss a lesson that shares no words with a message, so cheaper is not automatically better.

How to read it: the cost of each turn is the step between the cost `claude` reports so far (it reports a running total). Only
messages both sides finished are compared, so a side that stops early (spending cap, timeout) does not skew the result. The
lessons add tokens that are written to the cache on message 1 and read back after, so the harness usually costs a little more at
first and only pays for itself over enough messages, if its lessons make answers shorter or save follow-ups. **It will say so when
it does not.** The same cautions apply as for one prompt: one run each is an anecdote, the lessons go in the system prompt rather
than as session-start context, and both sides are text-only, so lessons about reading files or running commands cannot show their benefit.

## Safety and privacy

- **Read-only on the harness, except five clicks.** Viewing and testing never write to `~/.harness`, the plugin folder, or
  any project's `.harness/`; the tests prove a whole session of both leaves your harness data unchanged. The exceptions are
  **Add a lesson**, **Edit**, **Approve**, **Reject** and **your tags for a project** (in Capacity), which call the harness's own `propose`, `edit`, `approve`,
  `reject` and `set_extra_tags` (the same files and content-free audit entries as the terminal commands). Each acts on one lesson (or one project's tags), after a click, from a route that
  needs the per-launch token. A test fails if anything else in the dashboard or its bridge can write, or can remove
  or bulk-change a lesson, or approve a contradiction.
- **This machine only.** The server listens on `127.0.0.1`. Every request must carry a loopback `Host` header (so a
  web page on another domain cannot reach it by re-pointing its name at your machine). Anything that changes state
  needs a per-launch token that only this page is given, and, if the browser sends an `Origin`, our own.
- **Content-Security-Policy.** `src/proxy.ts` gives every request a fresh nonce: only the scripts Next.js emits for that
  request run, nothing loads from another origin, and the app never inserts text as HTML (lesson text and model output
  are untrusted). Styles allow inline *attributes* because the UI components position popovers with them.
- **Its own files.** Saved runs go in `~/.harness-dashboard/runs/` and saved conversations in `~/.harness-dashboard/conversations/` (private, mode 0600). They contain your prompts and the
  answers. Turn off "Save this run" to keep one in memory only, or delete any run with its button. **Do not put client
  material in a test prompt**: it goes to the model like any prompt. The page warns if the prompt contains a
  deny-listed name, a secret, an email address or an IP.
- **Deny-list.** Shown only as a count, never the names.
- The only thing that leaves your machine is what `claude` itself sends, exactly as in normal use.

## How it is built

- **Next.js 16 (App Router) + TypeScript**, **Tailwind CSS v4**, **shadcn/ui** (Radix, Nova style, Lucide icons).
  Pages are server components that read the harness directly; the interactive parts (lesson filters, the test
  workbench) are client components that call the API routes under `src/app/api`.
- **Cache Components is switched off** (`next.config.ts`). Every page shows live data and carries a per-request CSP
  nonce, and a prerendered static shell cannot carry a nonce. Middleware is `src/proxy.ts` (renamed in Next 16).
- **The harness is read through a small Python bridge** (`bridge/`), called with an argument list, never a shell. The
  harness's rules (which lessons load, what contradicts what, what counts as stale) live in the harness's Python;
  re-implementing them here would create a second copy that can drift. The bridge only reads, apart from four commands that
  call the harness's own `propose`, `edit`, `approve` and `reject`; it has its own tests.
- **Running a comparison** is plain Node (`src/lib/runs`): it starts two `claude -p` processes, tracks them, and
  stores the result. Nothing in it can reject unhandled, because in a long-lived server that can end the process.

```
src/app/            pages (/, /lessons, /compare, /activity, /skills) and API routes (/api/...)
src/components/     the interface; src/components/ui is shadcn/ui
src/lib/            bridge caller, security, runs (claude, runner, store), diff, validation
src/proxy.ts        Host check and Content-Security-Policy
bridge/             Python bridge to the harness (reads; propose / edit / approve / reject / your project tags via the harness's own code), with tests
tests/              vitest tests (logic, API routes, proxy, runner against a stub claude)
legacy-python/      the earlier all-Python version, kept for reference; safe to delete
```

## Develop and test

```sh
npm run dev          # hot reload on http://127.0.0.1:8765
npm run test:all     # typecheck (app and tests), lint, vitest, and the Python bridge tests
```

Tests use a stub `claude`, so they cost nothing and need no network. The bridge tests need the harness code:
`HARNESS_SCRIPTS` from `.env.local`.

## If something is off

| You see | Do this |
|---|---|
| "The harness was not found" | Set `HARNESS_SCRIPTS` in `.env.local`, or run `./install.sh` in the harness folder; then Refresh. |
| "harness halted" banner, test disabled | `harness resume` in a terminal. |
| "`claude` was not found" | Install Claude Code, or set `DASHBOARD_CLAUDE`. |
| "no lessons to add" | Pick a project or stack that has approved lessons, or add one with `/harness:learn`. |
| A run shows an error | The error text from `claude` appears in that pane (a spending cap hit, no credit, not logged in). |
| Port in use | It moves to the next free port and says which. |
