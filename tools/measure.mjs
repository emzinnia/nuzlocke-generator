// Step 1 timing trial: two independent browser profiles edit one shared run.
//
//   node tools/measure.mjs [--url https://v2.nuzlocke-generator.com] [--edits 1000]
//     [--rtt 0|40|150] [--viewers 0] [--warmup 30] [--rate 2] [--out measurements]
//
// Each editor changes its own Pokémon on a fixed schedule through the real
// controls, alternating a new nickname with a level step. Every edit produces a
// party entry ("Name Lv. N") that has never appeared before. Each page records
// when that entry first reaches the rendered canvas label, two animation
// callbacks later. That is a frame estimate, not a display trace.
//
// Both profiles run on this machine, so they share one clock. --rtt shapes the
// socket to a target round-trip time by delaying each leg through Playwright's
// WebSocket proxy, after measuring the unshaped time with pings. A target
// below the measured baseline cannot be met from here and is reported as such.
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({
  options: {
    url: { type: "string", default: "https://v2.nuzlocke-generator.com" },
    edits: { type: "string", default: "1000" },
    rtt: { type: "string", default: "0" },
    viewers: { type: "string", default: "0" },
    warmup: { type: "string", default: "30" },
    rate: { type: "string", default: "2" },
    out: { type: "string", default: "measurements" },
  },
});
const url = options.url.replace(/\/$/, "");
const edits = Number(options.edits);
const target = Number(options.rtt);
const viewers = Number(options.viewers);
const warmup = Number(options.warmup) * 1000;
const interval = 1000 / Number(options.rate);

const browser = await chromium.launch();
const legs = { added: 0, pings: [] };

// Every page's socket goes through this proxy, which times pings and adds delay.
async function proxied(page) {
  await page.routeWebSocket("**/sync", (socket) => {
    const server = socket.connectToServer();
    const sent = [];
    const later = (send) => (legs.added ? setTimeout(send, legs.added) : send());
    socket.onMessage((data) => {
      if (data === '"ping"') sent.push(performance.now());
      later(() => server.send(data));
    });
    server.onMessage((data) => {
      if (sent.length && String(data).startsWith('{"pong"'))
        legs.pings.push(performance.now() - sent.shift());
      later(() => socket.send(data));
    });
  });
}

// Runs in each page before the app starts.
function recorder() {
  const now = () => performance.timeOrigin + performance.now();
  window.measure = { seen: {}, inputs: [], late: 0 };
  const watch = (canvas) => {
    if (canvas.dataset.measured) return;
    canvas.dataset.measured = "1";
    const check = () => {
      const label = canvas.getAttribute("aria-label") ?? "";
      const fresh = label.split(", ").filter((entry) => !(entry in window.measure.seen));
      if (!fresh.length) return;
      for (const entry of fresh) window.measure.seen[entry] = 0;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const t = now();
          for (const entry of fresh) if (!window.measure.seen[entry]) window.measure.seen[entry] = t;
        }),
      );
    };
    new MutationObserver(check).observe(canvas, { attributes: true, attributeFilter: ["aria-label"] });
    check();
  };
  new MutationObserver(() => document.querySelectorAll("canvas[role=img]").forEach(watch)).observe(
    document,
    { childList: true, subtree: true, attributes: true, attributeFilter: ["role"] },
  );
  // Edits the selected Pokémon on a fixed schedule through the page's own controls.
  window.start = (prefix, count, interval, begin) => {
    const name = document.querySelector("#name");
    const level = () => Number(document.querySelector("#level").value);
    let up = true;
    for (let i = 0; i < count; i++) {
      const due = begin + i * interval;
      setTimeout(
        () => {
          const t = now();
          if (t - due > 50) window.measure.late++;
          if (i % 2 === 0) {
            const value = prefix + String(i).padStart(4, "0");
            name.focus();
            const at = now();
            name.value = value;
            name.blur();
            window.measure.inputs.push({ i, at, due, entry: value + " Lv. " + level() });
          } else {
            if (level() >= 99) up = false;
            if (level() <= 2) up = true;
            const next = level() + (up ? 1 : -1);
            const label = document.querySelector("#name").value;
            const at = now();
            document.querySelector(up ? "#up" : "#down").click();
            window.measure.inputs.push({ i, at, due, entry: label + " Lv. " + next });
          }
        },
        Math.max(0, due - now()),
      );
    }
  };
}

async function page() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await context.newPage();
  p.setDefaultTimeout(30000);
  await p.addInitScript(recorder);
  await proxied(p);
  return p;
}
const synced = (p) => p.getByText("Synced", { exact: true }).first().waitFor();

const owner = await page();
await owner.goto(url + "/");
await owner.waitForFunction(() => window.nuzlocke?.v1);
const siteVersion = await owner.evaluate(() => document.body.innerText.match(/v2\.\d+\.\d+(-beta\.\d+)?/)?.[0]);
await owner.evaluate(() =>
  window.nuzlocke.v1.create({ title: "Timing trial", starter: "Squirtle" }),
);
await synced(owner);
await owner.evaluate(() =>
  window.nuzlocke.v1.command({ action: "add", species: "Pidgey", level: 3 }),
);
await synced(owner);
const link = (role) =>
  owner.evaluate((role) => window.nuzlocke.v1.invite(role, "Timing " + role), role);
const editor = await page();
await editor.goto((await link("editor")).url);
await synced(editor);
await editor.locator('button[data-label="Pidgey"]').first().click();
await editor.waitForFunction(() => document.querySelector("#name").value === "Pidgey");
const watchers = [];
for (let i = 0; i < viewers; i++) {
  const v = await page();
  await v.goto((await link("viewer")).url);
  await synced(v);
  watchers.push(v);
}

// Measure the unshaped round trip, then shape every leg to the target.
const baselineStart = legs.pings.length;
await owner.waitForTimeout(15000);
const baseline = median(legs.pings.slice(baselineStart));
const reachable = target === 0 || target >= baseline;
legs.added = target > baseline ? (target - baseline) / 2 : 0;
console.log(
  `baseline RTT ${baseline?.toFixed(1)} ms; target ${target || "unshaped"}; adding ${legs.added.toFixed(1)} ms per leg`,
);

const scheduled = Math.ceil(warmup / interval) + edits;
const begin = Date.now() + 2000;
// The editors interleave: one acts every half interval, alternating pages.
await Promise.all([
  owner.evaluate(([n, i, b]) => window.start("A", n, i, b), [scheduled, interval, begin]),
  editor.evaluate(
    ([n, i, b]) => window.start("B", n, i, b),
    [scheduled, interval, begin + interval / 2],
  ),
]);
const shapedStart = legs.pings.length;
const duration = scheduled * interval + 2000;
console.log(`running ${scheduled} edits per editor over ${(duration / 1000).toFixed(0)} s`);
await owner.waitForTimeout(duration + 5000);
// A trial that never settles is still saved, as a failure.
const settled = await Promise.all([synced(owner), synced(editor)]).then(
  () => true,
  () => false,
);
await owner.waitForTimeout(3000);

const collect = (p) => p.evaluate(() => structuredClone(window.measure));
const [a, b, ...v] = await Promise.all([owner, editor, ...watchers].map(collect));
const [finalA, finalB] = await Promise.all(
  [owner, editor].map((p) => p.evaluate(() => window.nuzlocke.v1.sync().confirmed)),
);
const agree = settled && JSON.stringify(finalA) === JSON.stringify(finalB);

function trial(from, to, others) {
  const counted = from.inputs.filter((x) => x.due - begin >= warmup);
  const local = [],
    remote = [],
    missing = [];
  for (const x of counted) {
    const here = from.seen[x.entry];
    const there = to.seen[x.entry];
    if (here) local.push(here - x.at);
    if (there) remote.push(there - x.at);
    else missing.push(x.entry);
  }
  const viewing = others.map((o) => counted.filter((x) => !o.seen[x.entry]).length);
  return {
    scheduled: counted.length,
    attempted: counted.length,
    late: from.late,
    missing: missing.length,
    missingSample: missing.slice(0, 10),
    viewerMissing: viewing,
    local: stats(local),
    remote: stats(remote),
    raw: counted.map((x) => ({
      entry: x.entry,
      at: x.at,
      local: from.seen[x.entry] ? from.seen[x.entry] - x.at : null,
      remote: to.seen[x.entry] ? to.seen[x.entry] - x.at : null,
    })),
  };
}
function median(xs) {
  if (!xs.length) return undefined;
  const s = xs.toSorted((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
function stats(xs) {
  if (!xs.length) return { n: 0 };
  const s = xs.toSorted((a, b) => a - b);
  const at = (q) => s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)];
  const round = (n) => Math.round(n * 10) / 10;
  return { n: s.length, p50: round(at(0.5)), p95: round(at(0.95)), p99: round(at(0.99)), max: round(s.at(-1)) };
}

const limits = { 0: null, 40: [150, 250], 150: [350, 600] }[target] ?? null;
const directions = {
  laptopAtoB: trial(a, b, v),
  laptopBtoA: trial(b, a, v),
};
const pass = (d) =>
  d.missing === 0 &&
  d.late === 0 &&
  d.local.p95 <= 50 &&
  d.local.p99 <= 100 &&
  (!limits || (d.remote.p95 <= limits[0] && d.remote.p99 <= limits[1]));
const report = {
  date: new Date().toISOString(),
  url,
  // The site's own version, since the checkout here may differ from what it serves.
  site: siteVersion,
  harness: execFileSync("git", ["rev-parse", "--short", "HEAD"]).toString().trim(),
  browser: "Chromium " + browser.version() + " (headless, two contexts on one machine)",
  profile: { target, baseline, reachable, addedPerLeg: legs.added, shapedRtt: stats(legs.pings.slice(shapedStart)) },
  workload: { editors: 2, viewers, ratePerEditor: Number(options.rate), warmupSeconds: warmup / 1000 },
  settled,
  finalStatesAgree: agree,
  result: reachable ? (Object.values(directions).every(pass) && agree ? "pass" : "fail") : "profile unreachable",
  directions,
};
await owner.evaluate(() => window.nuzlocke.v1.command({ action: "delete" })).catch(() => {});
await synced(owner).catch(() => {});
await browser.close();

await mkdir(options.out, { recursive: true });
const file = join(options.out, `${report.date.replace(/[:.]/g, "-")}-rtt${target}.json`);
await writeFile(file, JSON.stringify(report, null, 2));
for (const [name, d] of Object.entries(directions)) {
  const { raw, ...summary } = d;
  console.log(name, JSON.stringify(summary));
}
console.log("final states agree:", agree, "| result:", report.result, "| saved", file);
