import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, theme, run, window, keys, exec, appHome, checking } from "herdr";
import { usage } from "./usage.js";

const percent = (value) => value == null ? "—" : `${Math.round(value)}%`;
const memory = (bytes) => bytes == null ? "—" : bytes >= 1024 ** 3
  ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
const supported = () => ["linux", "macos"].includes(window()?.platform);
const interval = 3000;
// Covers both Python launch attempts; a lost promise must not stop polling forever.
const recoveryTimeout = 12000;

export default class WorkspaceStatus extends View {
  init(_props, cx) {
    if (checking()) return;
    // The window may not be available during startup. Keep retrying until it is.
    cx.timer.every(interval, (cx) => this.refresh(cx));
    this.refresh(cx);
  }

  refresh(cx) {
    // context
    const now = Date.now();
    const age = this.request ? now - this.request.started : null;
    const space = spaces().find(s => s.active);
    const id = space?.machine ? "" : space?.id ?? "";
    // validate
    if (!supported()) return;
    if (age !== null && age >= 0 && age < recoveryTimeout) return;
    // side effect
    if (this.request) {
      this.task?.cancel();
      this.error = "A coleta excedeu o prazo; tentando novamente automaticamente.";
      this.resources = null;
      this.sample = null;
      cx.notify();
    }
    const request = { started: now };
    this.request = request;
    this.task = cx.spawn(async (cx) => {
      try {
        const args = [`${appHome()}/mods/workspace-resource-status/sample.py`, id];
        // The helper can spend 2s on core metadata plus 3 x 0.6s on macOS commands.
        const options = { timeout: 4500 };
        const result = await exec("python3", args, options).catch((error) => {
          if (window()?.platform !== "macos") throw error;
          return exec("/opt/homebrew/bin/python3", args, options);
        });
        if (result.code !== 0) throw Error(result.stderr || `Resource sample failed (${result.code})`);
        const sample = { ...JSON.parse(result.stdout), space: id };
        if (this.request !== request) return;
        this.resources = { ...usage(this.sample, sample), space: id };
        this.sample = sample;
        this.updatedAt = Date.now();
        this.error = null;
      } catch (error) {
        if (this.request !== request) return;
        this.error = String(error);
        this.resources = null;
        this.sample = null;
      } finally {
        if (this.request === request) {
          this.request = null;
          cx.notify();
        }
      }
    });
  }

  resourceLabel(space, t) {
    // context
    const stale = this.updatedAt != null && Date.now() - this.updatedAt >= recoveryTimeout;
    const current = stale ? null : this.resources;
    const local = space && !space.machine && current?.space === space.id ? current : null;
    const tabs = [...(local?.tabs ?? [])].sort((a, b) => b.ram - a.ram).slice(0, 6);
    const top = tabs.map(({ id, cpu, ram }) =>
      `${space.tabs.find(tab => tab.id === id)?.name ?? "Outro terminal"}: CPU ${percent(cpu)} · RAM ${memory(ram)}`);
    const hint = [
      ...(this.error ? [`Falha na coleta: ${this.error}`] : []),
      ...(current ? [`Atualizado às ${new Date(this.updatedAt).toLocaleTimeString("pt-BR")}.`] : ["Nova tentativa automática a cada 3 segundos."]),
      ...(space?.machine ? ["O consumo por espaço está disponível apenas na máquina local."] : top),
      "CPU do espaço: 100% = um núcleo. RAM: soma de RSS, incluindo páginas compartilhadas.",
      "Máquina: CPU total e RAM em uso neste computador.",
    ].join("\n");
    const label = current
      ? `Espaço: CPU ${percent(local?.spaceCPU)} · RAM ${memory(local?.spaceRAM)}  |  Local: CPU ${percent(current.machineCPU)} · RAM ${memory(this.sample.ram[0])}/${memory(this.sample.ram[1])}`
      : "CPU / RAM — · reconectando";
    // output
    return div().id("resource-usage").min_w(0).truncate().text_color(t.muted).tooltip(hint).child(label);
  }

  // The palette key as actually bound, not a hardcoded one; without a
  // binding the hint stays useful ("commands") instead of lying.
  hint(t) {
    const mac = window()?.platform === "macos";
    const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
    const key = parts && parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("");
    return key ? `${key}  commands` : "commands";
  }

  render() {
    const t = theme();
    const space = spaces().find(s => s.active);
    const list = agents();
    const needs = list.filter(a => a.status === "blocked").length;
    const label = (icon, text) => h_flex().gap(6).items_center().child(svg(`mods/workspace-resource-status/icons/${icon}.svg`).size(13)).child(text);
    return h_flex().size_full().px(14).gap(16).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8).text_color(t.muted)
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(space?.branch), el => el.child(label("branch", space.branch)))
      .child(h_flex().gap(6).items_center().child(div().size(6).rounded(3).bg(t.dim)).child(`${list.length} agents`)
        .when(needs > 0, el => el.child(div().text_color(t.blocked).child(`· ${needs} needs you`))))
      .child(div().flex_1())
      .when(supported(), el => el.child(this.resourceLabel(space, t)))
      .child(div().id("palette").text_color(t.dim).on_click(() => run("app.palette")).child(this.hint(t)));
  }
}
