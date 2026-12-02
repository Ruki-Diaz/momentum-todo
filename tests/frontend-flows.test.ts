import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

function loadDataModule() {
  const context = vm.createContext({ console, crypto: globalThis.crypto });
  vm.runInContext(
    `${readFileSync(new URL("../public/js/data.js", import.meta.url), "utf8")}
     globalThis.__data = { normalizeProject, normalizeSubtask, normalizeTodo };`,
    context
  );
  return (context as any).__data;
}

function loadSmartInputModule() {
  const context = vm.createContext({
    console,
    setTimeout,
    clearTimeout,
    navigator: { language: "en-US" }
  });
  vm.runInContext(
    `${readFileSync(new URL("../public/js/smart-input.js", import.meta.url), "utf8")}
     globalThis.__SmartInput = SmartInput;`,
    context
  );
  return (context as any).__SmartInput;
}

function loadAIModule(mockState: any) {
  const dataSrc = readFileSync(new URL("../public/js/data.js", import.meta.url), "utf8");
  const aiSrc = readFileSync(new URL("../public/js/ai.js", import.meta.url), "utf8");
  const context = vm.createContext({
    console,
    crypto: globalThis.crypto,
    state: mockState,
    ICONS: { x: "x", sparkles: "*", calendar: "c" },
    matchesAdvancedSearch: (todo: any, q: string) =>
      String(todo.title || "").toLowerCase().includes(String(q || "").toLowerCase()),
    document: { getElementById: () => null, querySelectorAll: () => [] },
    window: {}
  });
  vm.runInContext(
    `${dataSrc}\n${aiSrc}\nglobalThis.__MomentumAI = MomentumAI;`,
    context
  );
  return (context as any).__MomentumAI;
}

// ---------- Cloud optimistic-concurrency version preservation ----------
test("normalizeTodo, normalizeProject, and normalizeSubtask preserve cloud version numbers", () => {
  const { normalizeProject, normalizeSubtask, normalizeTodo } = loadDataModule();

  const proj = normalizeProject({ id: "p1", name: "Work", color: "#f08352", version: 5 });
  assert.equal(proj.version, 5);
  assert.equal(normalizeProject({ id: "p2", name: "Defaulted" }).version, 1);

  const sub = normalizeSubtask({ id: "s1", title: "Step 1", completed: false, version: 3 });
  assert.equal(sub.version, 3);
  assert.equal(normalizeSubtask({ id: "s2", title: "Defaulted" }).version, 1);

  const todo = normalizeTodo({
    id: "t1",
    title: "Ship release",
    version: 9,
    subtasks: [
      { id: "s1", title: "QA", completed: true, version: 4 },
      { id: "s2", title: "Deploy", completed: false }
    ]
  });
  assert.equal(todo.version, 9);
  assert.equal(todo.subtasks[0].version, 4);
  assert.equal(todo.subtasks[1].version, 1);

  const invalidVer = normalizeTodo({ id: "t2", title: "Fallback", version: 0 });
  assert.equal(invalidVer.version, 1);
});

// ---------- SmartInput restore & stale-defaults regression ----------
test("SmartInput restores fields and clears cached view defaults when composer input is emptied", () => {
  const SmartInput = loadSmartInputModule();

  const makeInput = (initial = "") => {
    const listeners: Record<string, Array<() => void>> = {};
    return {
      value: initial,
      addEventListener(evt: string, fn: () => void) {
        (listeners[evt] ||= []).push(fn);
      },
      fire(evt: string) {
        (listeners[evt] || []).forEach((fn) => fn());
      },
      focus() {}
    };
  };

  const input = makeInput("");
  const dueDate = makeInput("2026-10-15"); // e.g., Today view default
  const dueTime = makeInput("");
  const priority = makeInput("medium");
  const tags = makeInput("");

  const ctl = SmartInput.bindComposer({
    input,
    fields: { dueDate, dueTime, priority, tags },
    delay: 0
  });

  // 1. User types a smart phrase while on Today view
  input.value = "Pay invoice tomorrow";
  ctl.refresh();
  assert.notEqual(dueDate.value, "2026-10-15");

  // 2. User clears the input — Today default is restored AND cached snapshot is cleared
  input.value = "";
  input.fire("input");
  assert.equal(dueDate.value, "2026-10-15", "clearing text restores original default");

  // 3. View switches to Inbox (clears dueDate) and user types a plain title
  dueDate.value = "";
  input.value = "Read design doc";
  ctl.refresh();
  assert.equal(dueDate.value, "", "stale Today default must not leak into Inbox");

  // Clean reset also preserves external field changes
  ctl.reset();
  assert.equal(dueDate.value, "");
});

// ---------- AI intent mutation resolver ----------
test("MomentumAI.resolveIntentMutation strips nulls, maps projectName, and filters UPDATE_TASKS", () => {
  const mockState = {
    projects: [
      { id: "proj_work", name: "Work" },
      { id: "proj_home", name: "Home" }
    ],
    todos: [
      { id: "t1", title: "Draft memo", completed: false, priority: "low", projectId: "proj_work", dueDate: "2026-01-01", tags: ["q1"] },
      { id: "t2", title: "Buy milk", completed: false, priority: "high", projectId: "proj_home", dueDate: "2099-01-01", tags: ["errands"] },
      { id: "t3", title: "Done task", completed: true, priority: "low", projectId: "proj_work", dueDate: "2026-01-01", tags: ["q1"] }
    ]
  };
  const MomentumAI = loadAIModule(mockState);

  // Single UPDATE_TASK strips null properties and maps projectName -> projectId
  const single = MomentumAI.resolveIntentMutation({
    intent: "UPDATE_TASK",
    params: {
      taskRef: "t1",
      changes: {
        priority: "high",
        dueDate: "2026-11-01",
        projectName: "home",
        completed: null
      }
    }
  });
  assert.deepEqual(
    Array.from(single.targets, (t: any) => t.id),
    ["t1"]
  );
  assert.deepEqual(JSON.parse(JSON.stringify(single.patch)), {
    dueDate: "2026-11-01",
    priority: "high",
    projectId: "proj_home"
  });

  // Bulk UPDATE_TASKS filters open tasks by projectName & excludes already-completed tasks
  const bulk = MomentumAI.resolveIntentMutation({
    intent: "UPDATE_TASKS",
    params: {
      filters: { projectName: "Work", priority: "low", completed: null },
      changes: { dueDate: "2026-10-20", priority: null, projectName: null, completed: null }
    }
  });
  assert.deepEqual(
    Array.from(bulk.targets, (t: any) => t.id),
    ["t1"]
  );
  assert.deepEqual(JSON.parse(JSON.stringify(bulk.patch)), { dueDate: "2026-10-20" });
});

// ---------- Static frontend integrity invariants ----------
test("index.html has unique IDs, valid aria-labelledby targets, and all assets cached by sw.js", () => {
  const publicDir = fileURLToPath(new URL("../public", import.meta.url));
  const html = readFileSync(path.join(publicDir, "index.html"), "utf8");
  const sw = readFileSync(path.join(publicDir, "sw.js"), "utf8");

  // Unique HTML IDs
  const counts = new Map<string, number>();
  for (const m of html.matchAll(/\bid="([^"]+)"/g)) {
    counts.set(m[1], (counts.get(m[1]) || 0) + 1);
  }
  const duplicates = [...counts.entries()].filter(([, n]) => n > 1);
  assert.deepEqual(duplicates, [], `Duplicate HTML IDs found: ${JSON.stringify(duplicates)}`);

  // Every aria-labelledby target exists in index.html
  const missingAria = [...html.matchAll(/aria-labelledby="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((id) => !counts.has(id));
  assert.deepEqual(missingAria, [], `Missing aria-labelledby targets: ${JSON.stringify(missingAria)}`);

  // Every script & stylesheet in index.html exists on disk and is pre-cached in sw.js
  const assets = [
    ...[...html.matchAll(/<script\s+src="([^"]+)"/g)].map((m) => m[1]),
    ...[...html.matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)"/g)].map((m) => m[1])
  ];
  for (const relPath of assets) {
    assert.ok(existsSync(path.join(publicDir, relPath)), `Missing asset on disk: ${relPath}`);
    assert.ok(sw.includes(`"/${relPath}"`), `Asset missing from sw.js STATIC_SHELL_ASSETS: /${relPath}`);
  }

  // Every CSS custom property used across stylesheets & HTML is defined
  const cssDir = path.join(publicDir, "css");
  const cssFiles = [
    ...readdirSync(cssDir).filter((f) => f.endsWith(".css")).map((f) => path.join(cssDir, f)),
    path.join(publicDir, "landing.css")
  ];
  const allCss = cssFiles.map((f) => readFileSync(f, "utf8")).join("\n");
  const definedVars = new Set([...allCss.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)].map((m) => m[1]));
  const dynamicVars = new Set(["--delay", "--i", "--mx", "--my", "--x", "--y", "--project-color", "--pct", "--skeleton-delay"]);
  const usedVars = new Set([
    ...[...allCss.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)].map((m) => m[1]),
    ...[...html.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)].map((m) => m[1])
  ]);
  const undefinedVars = [...usedVars].filter((v) => !definedVars.has(v) && !dynamicVars.has(v));
  assert.deepEqual(undefinedVars, [], `Undefined CSS variables found: ${JSON.stringify(undefinedVars)}`);
});
