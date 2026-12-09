/** Timings and counters for every backend touchpoint, printed as a table and saved as JSON. */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export interface Sample {
  name: string;
  ms: number;
  ok: boolean;
  at: number;
  note?: string;
}

export interface Mark {
  name: string;
  at: number;
  detail?: string;
}

export class Metrics {
  samples: Sample[] = [];
  marks: Mark[] = [];
  counters = new Map<string, number>();
  readonly started = Date.now();

  record(name: string, ms: number, ok: boolean, note?: string) {
    this.samples.push({ name, ms, ok, at: Date.now(), note });
  }

  async time<T>(name: string, fn: () => Promise<T>, note?: string): Promise<T> {
    const t = performance.now();
    try {
      const v = await fn();
      this.record(name, performance.now() - t, true, note);
      return v;
    } catch (e) {
      this.record(name, performance.now() - t, false, (e as Error).message?.slice(0, 120));
      throw e;
    }
  }

  inc(name: string, by = 1) {
    this.counters.set(name, (this.counters.get(name) ?? 0) + by);
  }

  mark(name: string, detail?: string) {
    this.marks.push({ name, at: Date.now(), detail });
  }

  /** Milliseconds between two marks (first occurrence of each), or null. */
  between(a: string, b: string): number | null {
    const x = this.marks.find((m) => m.name === a);
    const y = this.marks.find((m) => m.name === b && (!x || m.at >= x.at));
    return x && y ? y.at - x.at : null;
  }

  /** Wraps fetch so every HTTP call is timed under a group derived from its URL. */
  wrapFetch(
    group: (url: string, init?: RequestInit) => string,
    expected: (url: string, status: number) => boolean = () => false
  ): typeof fetch {
    return (async (input: any, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url ?? String(input);
      const name = group(url, init);
      const t = performance.now();
      try {
        const res = await fetch(input, init);
        const cache = res.headers.get("x-failsafe-cache");
        if (cache) this.inc(`proxy cache ${cache}`);
        const ok = res.ok || expected(url, res.status);
        this.record(name, performance.now() - t, ok, res.ok ? undefined : `HTTP ${res.status}`);
        return res;
      } catch (e) {
        this.record(name, performance.now() - t, false, (e as Error).message);
        throw e;
      }
    }) as typeof fetch;
  }

  table(): string {
    const groups = new Map<string, Sample[]>();
    for (const s of this.samples) groups.set(s.name, [...(groups.get(s.name) ?? []), s]);
    const rows = [...groups.entries()].sort().map(([name, ss]) => {
      const ms = ss.map((s) => s.ms).sort((a, b) => a - b);
      const pct = (p: number) => ms[Math.min(ms.length - 1, Math.floor((p / 100) * ms.length))];
      const errs = ss.filter((s) => !s.ok).length;
      return [name, String(ss.length), String(errs), f(pct(50)), f(pct(95)), f(ms[ms.length - 1])];
    });
    const head = ["operation", "calls", "errors", "p50 ms", "p95 ms", "max ms"];
    const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
    const line = (r: string[]) => r.map((c, i) => (i === 0 ? c.padEnd(w[i]) : c.padStart(w[i]))).join("  ");
    return [line(head), w.map((n) => "-".repeat(n)).join("  "), ...rows.map(line)].join("\n");
  }

  report(): string {
    const out = [this.table()];
    if (this.counters.size) {
      out.push("", "counters:");
      for (const [k, v] of [...this.counters.entries()].sort()) out.push(`  ${k}: ${v}`);
      const hit = this.counters.get("proxy cache hit") ?? 0;
      const miss = this.counters.get("proxy cache miss") ?? 0;
      if (hit + miss) out.push(`  proxy cache hit rate: ${((hit / (hit + miss)) * 100).toFixed(0)}%`);
    }
    if (this.marks.length) {
      out.push("", "flow timeline:");
      for (const m of this.marks)
        out.push(`  +${((m.at - this.started) / 1000).toFixed(1).padStart(6)}s  ${m.name}${m.detail ? `  (${m.detail})` : ""}`);
    }
    const kpis: [string, number | null][] = [
      ["guard created -> relay armed (detect)", this.between("guard created", "relay armed")],
      ["relay armed -> rescue confirmed", this.between("relay armed", "rescue confirmed")],
      ["guard created -> funds safe (end to end)", this.between("guard created", "rescue confirmed")],
      ["kill switch SMS -> guard off onchain", this.between("kill switch sent", "guard cancelled")],
    ];
    const shown = kpis.filter(([, v]) => v !== null);
    if (shown.length) {
      out.push("", "key flow metrics:");
      for (const [k, v] of shown) out.push(`  ${k}: ${(v! / 1000).toFixed(1)} s`);
    }
    return out.join("\n");
  }

  save(dir: string): string {
    mkdirSync(dir, { recursive: true });
    const p = resolve(dir, `metrics-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    writeFileSync(
      p,
      JSON.stringify({ started: this.started, samples: this.samples, marks: this.marks, counters: Object.fromEntries(this.counters) }, null, 1)
    );
    return p;
  }
}

const f = (n: number) => (n === undefined ? "-" : n.toFixed(0));
