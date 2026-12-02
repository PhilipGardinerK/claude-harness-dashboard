"use strict";
(function () {
  const TOKEN = document.querySelector('meta[name="dash-token"]').content;
  const MAIN = document.getElementById("main");
  const state = {
    tab: "overview", overview: null, lessons: null, projects: null, skills: null, activity: null, runs: [],
    lessonFilter: { q: "", status: "approved", project: "" }, lessonHere: null,
    compare: { prompt: "", projectId: "", stackText: "", exclude: new Set(), model: "", budget: 0.5, save: true,
               preview: null, warnings: [], run: null, polling: null, diff: true },
  };

  // ----------------------------------------------------------------- helpers
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "checked" || k === "disabled" || k === "selected") el[k] = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.appendChild(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  const chip = (text, cls) => h("span", { class: "chip" + (cls ? " chip-" + cls : "") }, text);
  const chips = (list, cls) => (list || []).map((t) => chip(t, cls));

  async function api(path, opts) {
    opts = opts || {};
    const method = opts.method || "GET";
    const init = { method, headers: {} };
    if (method !== "GET") {
      init.headers["X-Dashboard-Token"] = TOKEN;
      init.headers["Content-Type"] = "application/json";
    }
    if (opts.body !== undefined) init.body = JSON.stringify(opts.body);
    const res = await fetch(path, init);
    let data = null;
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    if (!res.ok) throw new Error((data && data.error) || "request failed (" + res.status + ")");
    return data;
  }

  function toast(message, bad) {
    const t = h("div", { class: "toast" + (bad ? " bad" : "") }, message);
    document.getElementById("toasts").appendChild(t);
    setTimeout(() => t.remove(), bad ? 7000 : 3500);
  }
  const fail = (e) => toast(e && e.message ? e.message : String(e), true);

  function ago(iso) {
    if (!iso) return "never";
    const t = Date.parse(iso);
    if (isNaN(t)) return iso;
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 90) return "just now";
    if (s < 5400) return Math.round(s / 60) + " min ago";
    if (s < 129600) return Math.round(s / 3600) + " h ago";
    return Math.round(s / 86400) + " days ago";
  }
  const DECISIONS = {
    "loaded": "loaded", "stack": "tags do not match this stack", "deny-list": "held back: deny-listed term",
    "off-here": "switched off for this project", "budget": "over the token budget", "item-cap": "over the item cap",
  };
  function decisionText(code) {
    if (code && code.startsWith("conflict:")) return "skipped: contradicts " + code.split(":")[1];
    return DECISIONS[code] || code || "";
  }
  const money = (v) => (typeof v === "number" ? "$" + v.toFixed(4) : "n/a");

  // ----------------------------------------------------------------- header
  function updateHeader() {
    const ov = state.overview;
    const pill = document.getElementById("state-pill");
    const banner = document.getElementById("banner");
    banner.className = "banner hidden";
    if (!ov || ov.ok === false) {
      pill.className = "pill pill-bad"; pill.textContent = "harness not found";
      banner.className = "banner bad"; banner.textContent = (ov && ov.error) || "Could not read the harness.";
      return;
    }
    const st = ov.state.name;
    pill.className = "pill " + (st === "normal" ? "pill-good" : st === "frozen" ? "pill-warn" : "pill-bad");
    pill.textContent = "harness " + st;
    document.getElementById("version").textContent = "v" + ov.harness_version;
    if (st === "halted") {
      banner.className = "banner bad";
      banner.textContent = "The harness is halted" + (ov.state.reason ? " (" + ov.state.reason + ")" : "") +
        ". It is injecting nothing, so the side-by-side test is switched off. Resume it with `harness resume` in a terminal.";
    } else if (st === "frozen") {
      banner.className = "banner";
      banner.textContent = "The harness is frozen: no new learning, but approved lessons still load, so tests still work.";
    }
  }

  async function loadOverview() {
    try { state.overview = await api("/api/overview"); } catch (e) { state.overview = { ok: false, error: e.message }; }
    updateHeader();
  }

  // ----------------------------------------------------------------- overview
  function viewOverview() {
    const ov = state.overview;
    if (!ov || ov.ok === false) {
      return h("div", { class: "empty" }, h("h2", {}, "The harness was not found"),
        h("p", {}, (ov && ov.error) || ""), h("p", { class: "small" }, "Install it with ./install.sh in the harness folder, then press Refresh."));
    }
    const card = (n, l) => h("div", { class: "card" }, h("div", { class: "n" }, n === null || n === undefined ? "n/a" : String(n)), h("div", { class: "l" }, l));
    const last = ov.last_loaded;
    return h("div", {},
      h("div", { class: "cards" }, card(ov.approved, "approved lessons"), card(ov.waiting, "waiting for review"),
        card(ov.projects, "projects set up"), card(ov.sessions_with_lessons, "sessions that loaded lessons"),
        card(ov.deny_terms, "deny-listed names")),
      h("div", { class: "grid2" },
        h("div", { class: "panel" }, h("h2", {}, "What this is"),
          h("p", {}, "The harness keeps short, generic lessons (for example “use pnpm --filter to run one package’s tests”) and loads the ones that match a project at the start of each Claude Code session."),
          h("p", {}, "This dashboard shows those lessons and how often they are used, and lets you test whether they change an answer: the same prompt run with and without them, side by side."),
          h("p", { class: "small muted" }, "It is a separate program. It only reads your harness data and never changes it or the command line.")),
        h("div", { class: "panel" }, h("h2", {}, "Where it reads from"),
          h("p", { class: "small" }, "Harness ", h("b", {}, "v" + ov.harness_version), " code: ", h("span", { class: "mono" }, ov.scripts)),
          h("p", { class: "small" }, "Data: ", h("span", { class: "mono" }, ov.data_dir), " (read-only)"),
          ov.note ? h("p", { class: "small muted" }, ov.note) : null,
          h("p", { class: "small" }, "Last loaded: ", last ? ago(last.ts) + " (" + (last.ids || []).length + " lessons)" : "nothing yet"),
          h("p", { class: "small" }, "Test runs: ", ov.dashboard.claude ? "claude found at " : "claude NOT found, so side-by-side tests are disabled", ov.dashboard.claude ? h("span", { class: "mono" }, ov.dashboard.claude) : null),
          h("p", { class: "small" }, "Saved runs go in ", h("span", { class: "mono" }, ov.dashboard.runs_dir)))),
      ov.approved === 0 ? h("div", { class: "note" }, "You have no approved lessons yet, so there is nothing to compare. Add one with ", h("span", { class: "cmd" }, "/harness:learn"), " or ", h("span", { class: "cmd" }, "/harness:suggest"), " in Claude Code, approve it with ", h("span", { class: "cmd" }, "/harness:review"), ", then press Refresh.") : null);
  }

  // ----------------------------------------------------------------- lessons
  async function loadLessons() {
    const [l, p] = await Promise.all([api("/api/lessons"), api("/api/projects")]);
    state.lessons = l.lessons; state.projects = p.projects;
  }

  async function loadHere() {
    state.lessonHere = null;
    const pid = state.lessonFilter.project;
    if (!pid) return;
    const proj = state.projects.find((p) => p.id === pid);
    const prev = await api("/api/preview?project=" + encodeURIComponent(pid) + "&stack=" + encodeURIComponent((proj.stack || []).join(",")));
    state.lessonHere = {};
    for (const r of prev.lessons) state.lessonHere[r.id] = r.decision;
  }

  function viewLessons() {
    const f = state.lessonFilter;
    const all = state.lessons || [];
    const q = f.q.trim().toLowerCase();
    const rows = all.filter((l) => (f.status === "all" || l.status === f.status) &&
      (!q || (l.statement + " " + l.stack.join(" ") + " " + l.id).toLowerCase().includes(q)));
    const search = h("input", { type: "text", placeholder: "Search lessons, tags or IDs", value: f.q, class: "grow", oninput: (e) => { f.q = e.target.value; redrawTable(); } });
    const status = h("select", { onchange: (e) => { f.status = e.target.value; render(); } },
      ...[["approved", "Approved"], ["waiting", "Waiting for review"], ["all", "All"]].map(([v, t]) => h("option", { value: v, selected: f.status === v }, t)));
    const proj = h("select", { onchange: async (e) => { f.project = e.target.value; try { await loadHere(); } catch (x) { fail(x); } render(); } },
      h("option", { value: "" }, "Seen from: no project"),
      ...(state.projects || []).map((p) => h("option", { value: p.id, selected: f.project === p.id }, p.id + " · " + (p.stack.join(", ") || "no stack") + " · " + p.would_load + " would load")));
    const tableHost = h("div", {});
    function redrawTable() {
      const qq = f.q.trim().toLowerCase();
      const shown = all.filter((l) => (f.status === "all" || l.status === f.status) && (!qq || (l.statement + " " + l.stack.join(" ") + " " + l.id).toLowerCase().includes(qq)));
      tableHost.replaceChildren(lessonTable(shown));
      count.textContent = shown.length + " of " + all.length;
    }
    const count = h("span", { class: "muted small" }, rows.length + " of " + all.length);
    const wrap = h("div", {}, h("div", { class: "toolbar" }, search, status, proj, count), h("div", { class: "note small" }, "Click a row for details. Choosing a project shows, for each lesson, whether it loads there and why not."), tableHost);
    tableHost.appendChild(lessonTable(rows));
    return wrap;
  }

  function lessonTable(rows) {
    if (!rows.length) return h("div", { class: "empty" }, "No lessons match.");
    const here = state.lessonHere;
    const head = h("tr", {}, h("th", {}, "ID"), h("th", {}, "Lesson"), h("th", {}, "Tags"), h("th", {}, "Used"), h("th", {}, here ? "In this project" : "Notes"));
    const body = [];
    for (const l of rows) {
      const detail = h("tr", { class: "detail hidden" }, h("td", { colspan: "5" }, detailList(l)));
      const notes = [];
      if (l.status === "waiting") notes.push(chip("waiting", "warn"));
      if (l.source === "suggested") notes.push(chip("model-drafted"));
      for (const f of l.flags) notes.push(chip(f, "warn"));
      if (l.conflicts_with.length) notes.push(chip("may contradict " + l.conflicts_with.join(", "), "bad"));
      if (l.similar_to.length) notes.push(chip("overlaps " + l.similar_to.join(", ")));
      if (l.off_in.length) notes.push(chip("off in " + l.off_in.length + " project(s)"));
      const hereCell = here && l.status === "approved" ? [chip(decisionText(here[l.id]), here[l.id] === "loaded" ? "good" : "warn")] : notes;
      const tr = h("tr", { class: "clickable", onclick: () => detail.classList.toggle("hidden") },
        h("td", { class: "mono small" }, l.id), h("td", {}, l.statement), h("td", {}, chips(l.stack)),
        h("td", { class: "small" }, l.status === "approved" ? l.sessions + " session" + (l.sessions === 1 ? "" : "s") : "—", l.last_loaded ? h("div", { class: "muted" }, "last " + ago(l.last_loaded)) : null),
        h("td", {}, hereCell, here && l.status === "approved" ? notes : null));
      body.push(tr, detail);
    }
    return h("table", {}, h("thead", {}, head), h("tbody", {}, body));
  }

  function detailList(l) {
    const pair = (k, v) => [h("dt", {}, k), h("dd", { class: "small" }, v)];
    return h("dl", {}, pair("Full text", l.statement), pair("Kind", l.kind || "—"), pair("Status", l.status),
      pair("Written by", l.source === "suggested" ? "drafted by the model, confirmed by you" : "you"),
      pair("Came from a project that was", l.sensitivity_of_origin || "unknown"),
      pair("Created", l.created ? l.created + " (" + ago(l.created) + ")" : "—"),
      pair("Approved", l.approved ? l.approved + " (" + ago(l.approved) + ")" : "—"),
      l.edited ? pair("Edited", l.edited) : [],
      pair("Loaded in", l.sessions + " session(s); last " + ago(l.last_loaded)),
      pair("Origin project(s)", (l.origin_projects || []).join(", ") || "—"));
  }

  // ----------------------------------------------------------------- compare
  const STARTERS = [
    "I have a pnpm workspace with several packages. How do I run only one package's tests, and what should I check before committing?",
    "Set up a GitHub Actions job that installs dependencies and runs the tests for a Node project. Show the YAML.",
    "My Python tests pass locally but fail in CI. List the first five things you would check.",
    "Write a short checklist for reviewing a pull request that changes database migrations.",
  ];

  async function loadCompareData() {
    const [p, r] = await Promise.all([api("/api/projects"), api("/api/runs")]);
    state.projects = p.projects; state.runs = r.runs;
    const c = state.compare;
    if (!c.run && state.runs.length) {                       // coming back: show the latest run rather than an empty box
      try { c.run = await api("/api/runs/" + state.runs[0].id); if (c.run.status === "running") pollRun(c.run.id); } catch (e) { /* none */ }
    }
    if (!c.projectId && !c.stackText) {
      const first = state.projects.find((x) => x.would_load > 0) || state.projects[0];
      if (first) { c.projectId = first.id; c.stackText = first.stack.join(", "); }
    }
    await loadPreview();
  }

  async function loadPreview() {
    const c = state.compare;
    const qs = "stack=" + encodeURIComponent(c.stackText.replace(/\s+/g, "")) + "&project=" + encodeURIComponent(c.projectId) +
      "&exclude=" + encodeURIComponent([...c.exclude].join(","));
    try { c.preview = await api("/api/preview?" + qs); } catch (e) { c.preview = null; fail(e); }
  }

  let warnTimer = null;
  function checkPromptSoon() {
    clearTimeout(warnTimer);
    warnTimer = setTimeout(async () => {
      const c = state.compare;
      if (!c.prompt.trim()) { c.warnings = []; return paintWarnings(); }
      try { c.warnings = (await api("/api/check-prompt", { method: "POST", body: { prompt: c.prompt } })).warnings; } catch (e) { c.warnings = []; }
      paintWarnings();
    }, 500);
  }
  function paintWarnings() {
    const host = document.getElementById("prompt-warnings");
    if (!host) return;
    host.replaceChildren(...state.compare.warnings.map((w) => h("div", { class: "warnbox" },
      "Your prompt contains " + (w.kind === "deny-list" ? "a deny-listed name" : "what looks like " + (w.kind === "secret" ? "a secret" : "an " + w.kind)) + " (“" + w.match + "”). The prompt goes to the model and is saved with the run unless you untick “Save this run”. Consider removing it.")));
  }

  function viewCompare() {
    const c = state.compare, ov = state.overview || {};
    const halted = ov.state && ov.state.name === "halted";
    const noClaude = !(ov.dashboard && ov.dashboard.claude);
    const running = c.run && c.run.status === "running";
    const prev = c.preview;
    const canRun = !halted && !noClaude && !running && c.prompt.trim() && prev && prev.count > 0;

    const prompt = h("textarea", { placeholder: "Ask Claude something a lesson might change the answer to…", maxlength: "20000", oninput: (e) => { c.prompt = e.target.value; checkPromptSoon(); refreshRunButton(); } });
    prompt.value = c.prompt;
    const starter = h("select", { onchange: (e) => { if (e.target.value !== "") { c.prompt = STARTERS[+e.target.value]; prompt.value = c.prompt; checkPromptSoon(); refreshRunButton(); e.target.value = ""; } } },
      h("option", { value: "" }, "Insert an example prompt…"), ...STARTERS.map((s, i) => h("option", { value: String(i) }, s.slice(0, 70) + "…")));
    const proj = h("select", { onchange: async (e) => {
        c.projectId = e.target.value; const p = state.projects.find((x) => x.id === c.projectId);
        if (p) c.stackText = p.stack.join(", ");
        c.exclude = new Set(); await loadPreview(); render(); } },
      h("option", { value: "" }, "No project (use the stack tags below)"),
      ...(state.projects || []).map((p) => h("option", { value: p.id, selected: c.projectId === p.id }, p.id + " · " + (p.stack.join(", ") || "no stack") + " · " + p.would_load + " would load")));
    const stack = h("input", { type: "text", placeholder: "node, pnpm", value: c.stackText, onchange: async (e) => { c.stackText = e.target.value; c.exclude = new Set(); await loadPreview(); render(); } });

    const picks = prev && prev.lessons.length ? prev.lessons.map((l) => {
      const canPick = l.decision === "loaded";
      const box = h("input", { type: "checkbox", checked: l.included, disabled: !canPick, onchange: async (e) => {
          if (e.target.checked) c.exclude.delete(l.id); else c.exclude.add(l.id);
          await loadPreview(); render(); } });
      return h("label", { class: "lesson-pick inline" + (canPick ? "" : " off") }, box,
        h("span", { class: "body" }, h("span", {}, l.statement), h("div", { class: "small muted" }, l.id + " · " + (l.included ? "will be added" : canPick ? "left out by you" : decisionText(l.decision)))));
    }) : [h("div", { class: "muted small" }, "No approved lessons yet.")];

    const addedBox = prev && prev.digest ? h("details", {}, h("summary", { class: "small" }, "Exactly what gets added (about " + prev.tokens_estimate + " tokens)"), h("pre", { class: "digest" }, prev.digest)) : null;
    const model = h("input", { type: "text", placeholder: "default model", value: c.model, onchange: (e) => { c.model = e.target.value.trim(); } });
    const budget = h("input", { type: "number", min: "0.01", max: "5", step: "0.05", value: String(c.budget), onchange: (e) => { c.budget = parseFloat(e.target.value) || 0.5; } });
    const save = h("input", { type: "checkbox", checked: c.save, onchange: (e) => { c.save = e.target.checked; } });
    const runBtn = h("button", { class: "btn btn-primary", id: "run-btn", type: "button", disabled: !canRun, onclick: startRun }, running ? "Running…" : "Run both");
    function refreshRunButton() { const ok = !halted && !noClaude && !(c.run && c.run.status === "running") && c.prompt.trim() && c.preview && c.preview.count > 0; runBtn.disabled = !ok; }

    const left = h("div", { class: "panel" },
      h("h2", {}, "Set up the test"),
      h("label", {}, "Prompt"), prompt, h("div", { class: "row" }, starter), h("div", { id: "prompt-warnings" }),
      h("label", {}, "Which lessons would the harness load?"),
      h("div", { class: "small muted" }, "Pick a project, or type stack tags. Untick a lesson to test without it."),
      proj, h("div", { class: "row" }, stack),
      h("div", {}, picks), addedBox,
      h("div", { class: "row" }, h("div", { class: "grow" }, h("label", {}, "Model (optional)"), model), h("div", {}, h("label", {}, "Cap per run ($)"), budget)),
      h("label", { class: "inline" }, save, "Save this run so I can look back at it"),
      halted ? h("div", { class: "warnbox" }, "The harness is halted, so this test is switched off.") : null,
      noClaude ? h("div", { class: "warnbox" }, "The `claude` command was not found, so tests cannot run.") : null,
      h("div", { class: "row" }, runBtn, running ? h("button", { class: "btn", type: "button", onclick: cancelRun }, "Cancel") : null),
      h("div", { class: "note small" }, "Runs the prompt twice, at the same time, text-only (no tools, no files), in an empty folder, with your normal Claude settings. “With harness” adds the lessons above to the system prompt; the real harness hooks are switched off for both runs, so nothing is written to your harness data. This costs two model calls. Do not put client material in a test prompt."));

    const right = h("div", {}, state.compare.run ? viewRun(state.compare.run) : h("div", { class: "empty" }, h("h2", {}, "Results appear here"), h("p", {}, "Run a prompt to see the answer with and without the harness, side by side, with the differences highlighted.")),
      h("div", { class: "panel history" }, h("h2", {}, "Saved runs"), state.runs.length ? state.runs.map(historyItem) : h("div", { class: "muted small" }, "Nothing saved yet.")));
    paintWarnings();
    return h("div", { class: "grid-compare" }, left, right);
  }

  function historyItem(r) {
    const rating = r.rating === "with" ? chip("with harness better", "good") : r.rating === "without" ? chip("without better", "warn") : r.rating === "same" ? chip("same") : null;
    return h("div", { class: "item" }, h("span", { class: "small muted" }, ago(r.created)), h("span", { class: "p" }, r.prompt), rating,
      h("button", { class: "btn btn-small", type: "button", onclick: () => openRun(r.id) }, "Open"));
  }

  async function openRun(id) {
    try { state.compare.run = await api("/api/runs/" + id); render(); if (state.compare.run.status === "running") pollRun(id); } catch (e) { fail(e); }
  }

  async function startRun() {
    const c = state.compare;
    try {
      const res = await api("/api/runs", { method: "POST", body: {
        prompt: c.prompt, project_id: c.projectId, stack: c.stackText.split(",").map((s) => s.trim()).filter(Boolean),
        exclude: [...c.exclude], model: c.model, budget: c.budget, save: c.save } });
      c.run = { id: res.id, status: "running", prompt: c.prompt, with: { status: "running" }, without: { status: "running" }, digest: "", lesson_ids: [] };
      render(); pollRun(res.id);
    } catch (e) { fail(e); }
  }

  function pollRun(id) {
    clearInterval(state.compare.polling);
    state.compare.polling = setInterval(async () => {
      try {
        const run = await api("/api/runs/" + id);
        state.compare.run = run;
        if (state.tab === "compare") paintResults();
        if (run.status !== "running") {
          clearInterval(state.compare.polling);
          state.runs = (await api("/api/runs")).runs;
          if (state.tab === "compare") render();
        }
      } catch (e) { clearInterval(state.compare.polling); fail(e); }
    }, 1500);
  }
  function paintResults() { const host = document.getElementById("results-host"); if (host && state.compare.run) host.replaceChildren(viewRun(state.compare.run, true)); }

  async function cancelRun() {
    const run = state.compare.run;
    if (!run) return;
    try { await api("/api/runs/" + run.id + "/cancel", { method: "POST", body: {} }); toast("Cancelled"); } catch (e) { fail(e); }
  }

  // ---- diff: words in one answer that are not in the other (longest common subsequence)
  function words(text) {
    const out = [], re = /(\S+)(\s*)/g;
    let m;
    while ((m = re.exec(text || "")) !== null) out.push({ w: m[1], ws: m[2], k: m[1].toLowerCase().replace(/[^a-z0-9_]/g, "") || m[1] });
    return out;
  }
  function diffMarks(a, b) {
    const n = a.length, m = b.length, W = m + 1;
    if (n > 1200 || m > 1200) return null;
    const t = new Uint16Array((n + 1) * W);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        t[i * W + j] = a[i].k === b[j].k ? t[(i + 1) * W + j + 1] + 1 : Math.max(t[(i + 1) * W + j], t[i * W + j + 1]);
    const ma = new Array(n).fill(true), mb = new Array(m).fill(true);
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (a[i].k === b[j].k) { ma[i] = false; mb[j] = false; i++; j++; }
      else if (t[(i + 1) * W + j] >= t[i * W + j + 1]) i++; else j++;
    }
    return [ma, mb];
  }
  function renderText(tokens, marks, show) {
    const pre = h("pre", { class: "out" });
    tokens.forEach((tk, i) => {
      pre.appendChild(show && marks && marks[i] ? h("mark", { class: "d" }, tk.w) : document.createTextNode(tk.w));
      pre.appendChild(document.createTextNode(tk.ws));
    });
    return pre;
  }

  function sidePanel(title, rec, tokens, marks, cls, show) {
    const status = rec.status || "pending";
    const pill = status === "done" ? chip("done", "good") : status === "running" || status === "pending" ? h("span", { class: "pill pill-muted" }, h("span", { class: "spinner" }), " running") : chip(status, "bad");
    return h("div", { class: "panel side " + cls },
      h("h2", {}, title, pill),
      h("div", { class: "metrics" }, rec.duration_s != null ? h("span", {}, "⏱ " + rec.duration_s + " s") : null,
        h("span", {}, money(rec.cost_usd)), rec.turns != null ? h("span", {}, rec.turns + " turn(s)") : null,
        rec.tokens ? h("span", {}, (rec.tokens.input || 0) + " in / " + (rec.tokens.output || 0) + " out tokens") : null),
      rec.error ? h("div", { class: "warnbox" }, rec.error) : null,
      status === "running" || status === "pending" ? h("div", { class: "muted small" }, "Waiting for the answer…") : renderText(tokens, marks, show),
      rec.text ? h("button", { class: "btn btn-small", type: "button", onclick: () => { navigator.clipboard.writeText(rec.text).then(() => toast("Copied"), () => toast("Could not copy", true)); } }, "Copy") : null);
  }

  function viewRun(run, inner) {
    const c = state.compare;
    const tw = words(run.with && run.with.text), to = words(run.without && run.without.text);
    const marks = run.status !== "running" && c.diff ? diffMarks(tw, to) : null;
    const results = h("div", { class: "grid2" },
      sidePanel("With harness", run.with || {}, tw, marks && marks[0], "only-with", c.diff),
      sidePanel("Without harness", run.without || {}, to, marks && marks[1], "only-without", c.diff));
    if (inner) return h("div", {}, h("div", { class: "panel" }, results));
    const diffBox = h("input", { type: "checkbox", checked: c.diff, onchange: (e) => { c.diff = e.target.checked; paintResults(); } });
    const host = h("div", { id: "results-host" }, h("div", {}, results));
    const finished = run.status && run.status !== "running";
    const rate = (r) => async () => { try { await api("/api/runs/" + run.id + "/rate", { method: "POST", body: { rating: r, note: note.value } }); run.rating = r; toast("Saved your verdict"); state.runs = (await api("/api/runs")).runs; render(); } catch (e) { fail(e); } };
    const note = h("input", { type: "text", placeholder: "Optional note (what was different? was it right?)", value: run.note || "" });
    return h("div", {},
      h("div", { class: "panel" }, h("div", { class: "row" }, h("h2", { class: "grow" }, "Result"),
        h("label", { class: "inline" }, diffBox, "Highlight differences")),
        h("div", { class: "small muted" }, "Prompt: " + run.prompt),
        (run.lesson_ids || []).length ? h("div", { class: "small" }, "Lessons added to “with harness”: ", chips(run.lesson_ids)) : null),
      host,
      finished ? h("div", { class: "panel" }, h("h2", {}, "Which was better?"),
        h("div", { class: "row" },
          ...[["with", "With harness"], ["same", "About the same"], ["without", "Without harness"]].map(([v, t]) => h("button", { class: "btn" + (run.rating === v ? " btn-primary" : ""), type: "button", onclick: rate(v) }, t)),
          h("div", { class: "grow" }, note)),
        h("div", { class: "note small" }, "One run each is an anecdote, not evidence: answers vary from run to run. Run the same prompt a few times before concluding the lessons help."),
        h("div", { class: "row" }, h("button", { class: "btn btn-small", type: "button", onclick: () => exportRun(run) }, "Download as Markdown"),
          run.saved ? h("button", { class: "btn btn-small btn-danger", type: "button", onclick: async () => { if (!confirm("Delete this saved run?")) return; try { await api("/api/runs/" + run.id, { method: "DELETE" }); state.compare.run = null; state.runs = (await api("/api/runs")).runs; render(); } catch (e) { fail(e); } } }, "Delete this run") : h("span", { class: "muted small" }, "not saved to disk"))) : null);
  }

  function exportRun(run) {
    const side = (t, r) => "## " + t + "\n\n" + (r.error ? "_Error: " + r.error + "_\n\n" : "") + (r.text || "") + "\n\n" +
      "_" + (r.duration_s != null ? r.duration_s + " s" : "") + ", " + money(r.cost_usd) + "_\n";
    const md = "# Harness test\n\n**Prompt**\n\n" + run.prompt + "\n\n**Lessons added to “with harness”:** " + ((run.lesson_ids || []).join(", ") || "none") +
      "\n\n" + side("With harness", run.with || {}) + "\n" + side("Without harness", run.without || {}) +
      (run.rating ? "\n**Verdict:** " + run.rating + (run.note ? " — " + run.note : "") + "\n" : "");
    const a = h("a", { href: URL.createObjectURL(new Blob([md], { type: "text/markdown" })), download: "harness-test-" + run.id + ".md" });
    document.body.appendChild(a); a.click(); a.remove();
  }

  // ----------------------------------------------------------------- activity
  async function loadActivity() { state.activity = await api("/api/activity"); }
  function viewActivity() {
    const a = state.activity;
    const inj = a.injections.length ? h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "When"), h("th", {}, "Project"), h("th", {}, "Session"), h("th", {}, "Lessons loaded"), h("th", {}, "Held back"))),
      h("tbody", {}, a.injections.map((e) => h("tr", {}, h("td", { class: "small" }, ago(e.ts)), h("td", { class: "mono small" }, e.project || "—"), h("td", { class: "mono small" }, e.session || "—"),
        h("td", {}, chips(e.ids)), h("td", { class: "small" }, e.skipped ? Object.entries(e.skipped).map(([k, v]) => v + " " + k).join(", ") : "—"))))) : h("div", { class: "empty" }, "No session has loaded lessons yet.");
    const audit = a.audit.length ? h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "When"), h("th", {}, "Event"), h("th", {}, "Details"))),
      h("tbody", {}, a.audit.map((e) => h("tr", {}, h("td", { class: "small" }, ago(e.ts)), h("td", { class: "mono small" }, e.event),
        h("td", { class: "small" }, Object.entries(e).filter(([k]) => k !== "ts" && k !== "event").map(([k, v]) => k + "=" + v).join("  "))))) ) : h("div", { class: "empty" }, "Nothing in the audit log yet.");
    return h("div", {}, h("h2", {}, "Sessions that loaded lessons"), inj, h("h3", {}, "Audit log (content-free)"), audit,
      h("div", { class: "note small" }, "Both are read from your harness data. They hold IDs and counts only, never text you typed."));
  }

  // ----------------------------------------------------------------- skills
  async function loadSkills() { state.skills = await api("/api/skills"); }
  function viewSkills() {
    const s = state.skills;
    return h("div", { class: "grid2" },
      h("div", {}, h("h2", {}, "Inside Claude Code"), s.skills.map((k) => h("div", { class: "panel skill" }, h("h3", {}, h("span", { class: "cmd" }, k.command + (k.argument ? " " + k.argument : ""))),
        h("p", { class: "small" }, k.description), k.when ? h("p", { class: "small muted" }, "Use it when: " + k.when) : null))),
      h("div", {}, h("h2", {}, "In a terminal"), s.commands.map((k) => h("div", { class: "panel skill" }, h("h3", {}, h("span", { class: "cmd" }, k.command)), h("p", { class: "small" }, k.summary),
        (k.examples || []).slice(0, 2).map((e) => h("div", { class: "ex" }, h("span", { class: "cmd" }, e)))))));
  }

  // ----------------------------------------------------------------- shell
  const TABS = { overview: [null, viewOverview], lessons: [loadLessons, viewLessons], compare: [loadCompareData, viewCompare], activity: [loadActivity, viewActivity], skills: [loadSkills, viewSkills] };

  async function render() {
    document.querySelectorAll(".tab").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.tab === state.tab)));
    const [loader, view] = TABS[state.tab];
    try {
      if (loader && !(state.tab !== "compare" && state._loaded && state._loaded[state.tab])) { await loader(); (state._loaded = state._loaded || {})[state.tab] = true; }
      MAIN.replaceChildren(view());
    } catch (e) { MAIN.replaceChildren(h("div", { class: "empty" }, h("h2", {}, "Could not load this section"), h("p", {}, e.message))); }
  }

  function go(tab) { state.tab = tab; history.replaceState(null, "", "#" + tab); render(); }
  document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => go(t.dataset.tab)));
  document.getElementById("refresh").addEventListener("click", async () => { state._loaded = {}; await loadOverview(); await render(); toast("Refreshed"); });
  setInterval(async () => { if (document.visibilityState === "visible") { const prevState = state.overview && state.overview.state && state.overview.state.name; await loadOverview(); if (state.tab === "compare" && state.overview.state && state.overview.state.name !== prevState) render(); } }, 20000);

  (async function init() {
    const hash = location.hash.replace("#", "");
    if (TABS[hash]) state.tab = hash;
    await loadOverview();
    render();
  })();
})();
