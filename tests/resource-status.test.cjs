const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const folder = path.join(__dirname, "../mods/workspace-resource-status");
const sample = (ticks = 100, time = 1) => ({
  time, hz: 100, cpu: [ticks, ticks / 2], ram: [1024 ** 3, 16 * 1024 ** 3],
  groups: { tab: [[10, "start", ticks, 1024]] }, spaceSample: true,
});
const success = (value = sample()) => ({ code: 0, stdout: JSON.stringify(value), stderr: "" });
const settle = () => new Promise(resolve => setImmediate(resolve));

function fixture({ window = { platform: "macos" }, checking = false, exec = async () => success() } = {}) {
  // context
  const state = { window, now: 100000, space: { id: "space", active: true, tabs: [{ id: "tab", name: "Terminal" }] } };
  const calls = [];
  const timers = [];
  let notifications = 0;
  let cancellations = 0;
  const sandbox = {
    View: class {}, checking: () => checking, window: () => state.window,
    spaces: () => [state.space], appHome: () => "/herdr", agents: () => [],
    Date: class extends Date { static now() { return state.now; } },
    exec: (...args) => { calls.push(args); return exec(...args); },
    div: () => {
      const result = { children: [] };
      const proxy = new Proxy(result, { get(target, key) {
        if (key in target) return target[key];
        return (...args) => {
          if (key === "child") target.children.push(args[0]);
          if (key === "tooltip") target.hint = args[0];
          return proxy;
        };
      } });
      return proxy;
    },
  };
  const cx = {
    timer: { every: (ms, callback) => timers.push({ ms, callback }) },
    notify: () => { notifications++; },
    spawn: callback => {
      callback(cx);
      return { cancel: () => { cancellations++; } };
    },
  };

  // side effect
  vm.runInNewContext(fs.readFileSync(path.join(folder, "usage.js"), "utf8")
    .replace("export function", "function"), sandbox);
  vm.runInNewContext(fs.readFileSync(path.join(folder, "main.js"), "utf8")
    .replace(/^import .*;\n/gm, "")
    .replace("export default class", "globalThis.Status = class"), sandbox);
  const view = new sandbox.Status();
  view.init(null, cx);

  // output
  return { view, state, calls, timers, cx,
    tick: (ms = 3000) => { state.now += ms; timers.forEach(timer => timer.callback(cx)); },
    cancellations: () => cancellations, notifications: () => notifications };
}

test("starts polling when the window becomes available after init", async () => {
  const f = fixture({ window: null });
  assert.equal(f.calls.length, 0);
  assert.equal(f.timers.length, 1);
  f.state.window = { platform: "macos" };
  f.tick();
  await settle();
  assert.equal(f.calls.length, 1);
  assert.equal(f.view.resources.spaceRAM, 1024);
  assert.equal(f.view.request, null);
});

test("keeps refreshing CPU and RAM without a restart", async () => {
  let ticks = 100;
  const f = fixture({ exec: async () => success(sample(ticks += 100, ticks / 100)) });
  await settle();
  assert.equal(f.view.resources.machineCPU, null);
  f.tick();
  await settle();
  assert.equal(f.view.resources.machineCPU, 50);
  assert.equal(f.view.resources.spaceCPU, 100);
  assert.equal(f.view.updatedAt, f.state.now);
  assert.match(f.view.resourceLabel(f.state.space, {}).hint, /Atualizado às/);
  assert.equal(f.timers[0].ms, 3000);
});

test("retries a failed sample on the next tick", async () => {
  let failed = true;
  const f = fixture({ exec: async () => failed
    ? { code: 1, stdout: "", stderr: "metadata unavailable" } : success() });
  await settle();
  assert.match(f.view.error, /metadata unavailable/);
  assert.equal(f.view.resources, null);
  failed = false;
  f.tick();
  await settle();
  assert.equal(f.view.error, null);
  assert.equal(f.view.resources.spaceRAM, 1024);
});

test("recovers from a promise that never settles and ignores its late response", async () => {
  let resolveOld;
  let count = 0;
  const f = fixture({ exec: () => ++count === 1
    ? new Promise(resolve => { resolveOld = resolve; }) : Promise.resolve(success()) });
  f.tick();
  f.tick();
  f.tick();
  assert.equal(f.calls.length, 1);
  f.tick();
  await settle();
  assert.equal(f.calls.length, 2);
  assert.equal(f.cancellations(), 1);
  const current = f.view.sample;
  resolveOld(success(sample(900, 900)));
  await settle();
  assert.equal(f.view.sample, current);
  assert.equal(f.view.request, null);
});

test("a late failure cannot clear newer data or unlock another request", async () => {
  let resolveOld;
  let resolveNew;
  let count = 0;
  const f = fixture({ exec: () => new Promise(resolve => {
    if (++count === 1) resolveOld = resolve;
    else resolveNew = resolve;
  }) });
  f.tick(12000);
  const request = f.view.request;
  resolveOld({ code: 1, stdout: "", stderr: "late failure" });
  await settle();
  assert.equal(f.view.request, request);
  f.tick();
  assert.equal(f.calls.length, 2);
  resolveNew(success());
  await settle();
  assert.equal(f.view.error, null);
});

test("hides expired values while recovering a stuck collection", async () => {
  let count = 0;
  const f = fixture({ exec: () => ++count === 1 ? Promise.resolve(success()) : new Promise(() => {}) });
  await settle();
  f.tick();
  f.state.now += 12000;
  assert.match(f.view.resourceLabel(f.state.space, {}).children[0], /reconectando/);
  f.tick();
  assert.equal(f.view.resources, null);
  assert.match(f.view.error, /excedeu o prazo/);
});

test("falls back to Homebrew Python if the app cannot launch python3", async () => {
  const f = fixture({ exec: async command => {
    if (command === "python3") throw Error("not found");
    return success();
  } });
  await settle();
  assert.deepEqual(f.calls.map(call => call[0]), ["python3", "/opt/homebrew/bin/python3"]);
  assert.equal(f.view.error, null);
  assert.ok(f.calls[0][2].timeout >= 4000);
});

test("does not compare space CPU counters across different spaces", async () => {
  const f = fixture();
  await settle();
  f.state.space = { id: "other", active: true, tabs: [] };
  f.tick();
  await settle();
  assert.equal(f.view.resources.space, "other");
  assert.equal(f.view.resources.spaceCPU, null);
});

test("check mode has no timers or process side effects", () => {
  const f = fixture({ checking: true });
  assert.equal(f.timers.length, 0);
  assert.equal(f.calls.length, 0);
});

test("unsupported platforms never launch the helper", () => {
  const f = fixture({ window: { platform: "windows" } });
  f.tick();
  assert.equal(f.calls.length, 0);
});
