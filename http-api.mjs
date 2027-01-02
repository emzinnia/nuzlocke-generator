import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { actions, streamActions, ApiError, command, convertGame, convertV1, importRun, newRun, object, previewRun, randomize, readUpdate } from "./src/api.ts";
import { target } from "./src/library.ts";
import { partyMembers } from "./src/utils/pokemon.ts";
import { maxBytes, encodeSave } from "./src/save.ts";
import { romHack } from "./src/rom-hack-support.ts";
import { gameDefinition, previewDefinition } from "./src/game-definition.ts";
import { areas, catalog, checkpoints, guide, journal, moveOffers, ownTypes, readSheetSort, roster, search, spreadsheet, suggestedAbilities, suggestedMoves } from "./src/api-data.ts";
import { runStats } from "./src/run-stats.ts";
import { runReport } from "./src/report/history.ts";
import { compareAttempts } from "./src/report/attempts.ts";
import { gameProfile, previewGameProfile } from "./src/game-profiles/profile.ts";
import { releases } from "./src/releases.ts";

import { routes } from "./api/client.mjs";
import { describePairs, describePrompts } from "./src/links.ts";
import { owned, superuser, visible } from "./access.mjs";

const prefix = "/api/v1";
const endpoints = new Set(routes.map((route) => route.split("?")[0]));

function local(req, port) {
  const { host, origin } = req.headers;
  if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress)) return false;
  const hosts = [
    "localhost:" + port,
    "127.0.0.1:" + port,
    "[::1]:" + port,
    "v2.nuzlocke-generator.localhost",
  ];
  if (!hosts.includes(host)) return false;
  if (["cross-site", "same-site"].includes(req.headers["sec-fetch-site"])) return false;
  return !origin || origin === (host === hosts[3] ? "https://" : "http://") + host;
}

async function body(req, binary) {
  const expected = binary ? "application/octet-stream" : "application/json";
  if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== expected)
    throw new ApiError("Expected " + expected + ".", 415);
  const chunks = [];
  let size = 0;
  for await (const part of req.iterator({ destroyOnReturn: false })) {
    size += part.length;
    if (size > maxBytes) throw new ApiError("Maximum request size is 4 MiB.", 413);
    chunks.push(part);
  }
  const bytes = Buffer.concat(chunks);
  if (binary) return { bytes };
  try {
    const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (data && typeof data === "object" && !Array.isArray(data)) return { bytes, data };
  } catch {}
  throw new ApiError("Expected a JSON object.");
}

function reply(res, value, status = 200, mime = "application/json; charset=utf-8") {
  res.statusCode = status;
  res.setHeader("Content-Type", mime);
  res.end(mime.startsWith("application/json") ? JSON.stringify(value) : value);
}

export function apiMiddleware(
  http,
  db,
  publish,
  streams,
  revoke = () => {},
  authorize = (_req, isLocal) => (isLocal ? { role: "owner" } : undefined),
  hosted = false,
  linked = () => {},
) {
  async function handle(req, res) {
    // A hosted server may not listen on a port of its own, and never trusts loopback.
    const who = authorize(req, !hosted && local(req, http.address()?.port));
    if (!who)
      throw hosted
        ? new ApiError("Supply an owner key as a bearer token.", 401)
        : new ApiError("Local clients only.", 403);
    // A shared database may have edits from other server instances.
    await db.refresh?.();
    const can = (id) => visible(db, who, id);
    // OBS sources listen on this machine, so only a local superuser controls them.
    const localOnly = () => {
      if (!superuser(who)) throw new ApiError("OBS sources are only available locally.", 403);
    };
    const url = new URL(req.url, "http://localhost");
    // The hosted /api/v1/:path* rewrite appends its capture to the query.
    // Route from the pathname alone and keep strict validation of caller options.
    if (hosted) url.searchParams.delete("path");
    const path = url.pathname.slice(prefix.length).replace(/\/$/, "");
    if (url.pathname !== prefix && !url.pathname.startsWith(prefix + "/"))
      throw new ApiError("Unknown API version.", 404);
    const match = /^\/runs\/([^/]+)(?:\/([^/]+))?$/.exec(path);
    const runId = match?.[1],
      resource = match?.[2];
    const template = match ? "/runs/:id" + (resource ? "/" + resource : "") : path || "/";
    if (!endpoints.has("GET " + template) && !endpoints.has("POST " + template))
      throw new ApiError("Unknown endpoint.", 404);
    const run = () => {
      const current = db.runs.get(runId);
      if (!current || !can(runId)) throw new ApiError("Run not found.", 404);
      return current;
    };
    if (req.method === "GET") {
      if (!path)
        return reply(res, {
          version: 1,
          release: releases[0].version,
          routes,
          actions,
          streamActions,
          docs: prefix + "/docs",
        });
      if (path === "/layout-reader.js")
        return reply(res, readFileSync(new URL("./src/rom/layout.mjs", import.meta.url)), 200, "text/javascript; charset=utf-8");
      if (path === "/randomizer-reader.js")
        return reply(res, readFileSync(new URL("./src/rom/randomizer.mjs", import.meta.url)), 200, "text/javascript; charset=utf-8");
      if (path === "/rom-reader.js")
        return reply(res, readFileSync(new URL("./src/rom/reader.mjs", import.meta.url)), 200, "text/javascript; charset=utf-8");
      if (path === "/client.js")
        return reply(
          res,
          readFileSync(new URL("./api/client.mjs", import.meta.url)),
          200,
          "text/javascript; charset=utf-8",
        );
      if (path === "/docs")
        return reply(
          res,
          readFileSync(new URL("./docs/api.md", import.meta.url)),
          200,
          "text/markdown; charset=utf-8",
        );
      if (path === "/catalog") return reply(res, catalog());
      if (path === "/type-chart") {
        const { chart } = await import("./src/api-analysis.ts");
        return reply(res, chart(Number(url.searchParams.get("gen") ?? 9), url.searchParams.get("game") ?? undefined));
      }
      if (path === "/runs")
        return reply(
          res,
          [...db.runs.values()].filter((r) => can(r.id)).map(({ id, title, game, customGame, strict, revision, deleted }) => ({
            id,
            title,
            game,
            customGame,
            strict,
            revision,
            deleted,
          })),
        );
      if (match && !resource) return reply(res, run());
      if (resource === "history") {
        const after = Number(url.searchParams.get("after") ?? 0);
        if (!Number.isSafeInteger(after) || after < 0)
          throw new ApiError("Invalid history cursor.");
        return reply(res, await db.history(run().id, after));
      }
      if (resource === "stream")
        return localOnly(), reply(res, streams.describe(run().id, url.searchParams.get("preview") === "1"));
      if (resource === "learned-moves") {
        const options = Object.fromEntries(url.searchParams);
        if (url.searchParams.size !== Object.keys(options).length)
          throw new ApiError("Repeated move parameter.");
        const from = options.from === "evolution" ? options.from : Number(options.from);
        return reply(res, moveOffers(run(), { ...options, from }));
      }
      if (resource === "catch-moves" || resource === "catch-abilities") {
        const options = Object.fromEntries(url.searchParams);
        if (url.searchParams.size !== Object.keys(options).length)
          throw new ApiError("Repeated catch parameter.");
        if (resource === "catch-abilities") return reply(res, suggestedAbilities(run(), options));
        return reply(res, suggestedMoves(run(), { ...options, level: Number(options.level) }));
      }
      if (resource === "roster") return reply(res, roster(run()));
      if (resource === "spreadsheet") {
        const options = Object.fromEntries(url.searchParams);
        if (url.searchParams.size !== Object.keys(options).length)
          throw new ApiError("Repeated spreadsheet parameter.");
        return reply(res, spreadsheet(run(), readSheetSort(options)));
      }
      if (resource === "areas") {
        const gifts = url.searchParams.get("gifts");
        if (gifts !== null && gifts !== "true" && gifts !== "false") throw new ApiError("Gifts is true or false.", 422);
        return reply(res, areas(run(), { gifts: gifts !== "false" }));
      }
      if (resource === "custom-types") return reply(res, ownTypes(run()));
      if (resource === "checkpoints") return reply(res, checkpoints(run()));
      if (resource === "stats") return reply(res, runStats(run()));
      if (resource === "run-report") return reply(res, runReport(run()));
      if (resource === "rom-hack") return reply(res, romHack(run()));
      if (resource === "game-profile") return reply(res, gameProfile(run()));
      if (resource === "search") return reply(res, search(run(), url.searchParams.get("q") ?? undefined));
      if (resource === "csv") {
        const { rosterCsv } = await import("./src/csv.ts");
        const current = run();
        res.setHeader("Content-Disposition", 'attachment; filename="' + current.id + '.csv"');
        return reply(res, rosterCsv(current), 200, "text/csv; charset=utf-8");
      }
      if (resource === "v1") {
        const { writeV1 } = await import("./src/v1-write.ts");
        return reply(res, writeV1(run()));
      }
      if (resource === "showdown") {
        const { writeTeam } = await import("./src/showdown.ts");
        return reply(res, { text: writeTeam(partyMembers(run().members)) });
      }
      if (resource === "type-chart") {
        const { runChart } = await import("./src/api-analysis.ts");
        return reply(res, runChart(run()));
      }
      if (resource === "game-definition") return reply(res, gameDefinition(run()));
      if (resource === "guide") return reply(res, guide(run()));
      if (resource === "journal") return reply(res, journal(run()));
      if (resource === "access") {
        const link = db.link(run().id);
        return reply(res, { shares: db.shares(runId), ...(link && { link }) });
      }
      // The partner's run is readable here because its owner agreed to the link.
      if (resource === "partner") {
        const current = run();
        const link = db.link(runId);
        const partner = link && db.runs.get(link.partner);
        if (!partner || partner.deleted) throw new ApiError("This run has no Soul Link.", 404);
        return reply(res, { run: partner, pairs: describePairs(current, partner), prompts: describePrompts(current, partner) });
      }
      if (resource === "export") {
        const current = run();
        res.setHeader("Content-Disposition", 'attachment; filename="' + current.id + '.nuz"');
        return reply(res, encodeSave(current), 200, "application/octet-stream");
      }
    }
    const binary = ["/import", "/import/preview", "/import/v1", "/import/game"].includes(path) || resource === "save" || resource === "track";
    if (req.method !== "POST" || !endpoints.has("POST " + template))
      throw new ApiError("Method not allowed.", 405);
    const { bytes, data } = await body(req, binary);
    if (resource === "attempts") {
      if (who.role !== "owner") throw new ApiError("Only the owner can compare attempts.", 403);
      return reply(res, compareAttempts(run(), owned(db, who), data));
    }
    if (path === "/game-definitions/preview") return reply(res, previewDefinition(data));
    if (path === "/randomize") return reply(res, randomize(data));
    if (path === "/import/preview") return reply(res, previewRun(bytes));
    if (path === "/game-profile") return reply(res, previewGameProfile(data));
    if (path === "/import/v1") {
      const { readV1 } = await import("./src/v1-save.ts");
      let text;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw new ApiError("Send nuzlocke.json as UTF-8 text.", 422);
      }
      const { runs, skipped } = convertV1(text, readV1);
      return reply(res, { runs: runs.map((r) => ({ ...r, file: Buffer.from(r.file).toString("base64") })), skipped });
    }
    if (path === "/import/game" || resource === "save" || resource === "track") {
      const { boxes, ...options } = Object.fromEntries(url.searchParams);
      try {
        if (boxes !== undefined) options.boxes = JSON.parse(boxes);
      } catch {
        throw new ApiError("Send boxes as JSON.", 422);
      }
      if (resource === "track") {
        if (options.matches !== undefined) {
          try { options.matches = JSON.parse(options.matches); }
          catch { throw new ApiError("Send matches as JSON.", 422); }
        }
        const { readTrackedSave } = await import("./src/tracking/save.ts");
        return reply(res, await readTrackedSave(run(), bytes, options));
      }
      const load = () => import("./src/game-save.ts");
      if (resource === "save") {
        const { planUpdate } = await import("./src/save-update.ts");
        return reply(res, await readUpdate(run(), bytes, options, load, planUpdate));
      }
      const found = await convertGame(bytes, options, load);
      return reply(res, { ...found, file: Buffer.from(found.file).toString("base64") });
    }
    if (resource === "team-screen") {
      if (who.role !== "owner") throw new ApiError("Only the owner can review a team screen.", 403);
      const { readScreen } = await import("./src/tracking/screen.ts");
      return reply(res, readScreen(run(), data));
    }
    if (resource === "live") {
      const { readLive } = await import("./src/tracking/frame.ts");
      return reply(res, readLive(run(), data));
    }
    if (resource === "showdown") {
      object(data, ["text"]);
      if (typeof data.text !== "string") throw new ApiError("Supply the team as text.", 422);
      const { readTeam } = await import("./src/showdown.ts");
      return reply(res, readTeam(data.text, run()));
    }
    if (resource === "analysis" || resource === "types") {
      const { analysis, types, ready } = await import("./src/api-analysis.ts");
      const current = run();
      await ready(current, data);
      if (resource === "types") return reply(res, types(current, data));
      if (data.strategy === undefined) return reply(res, analysis(current, data));
      const controller = new AbortController();
      res.once("close", () => controller.abort());
      try {
        return reply(res, await analysis(current, data, controller.signal));
      } catch (error) {
        if (!controller.signal.aborted) throw error;
        return;
      }
    }
    if (resource === "access") return reply(res, ...(await changeAccess(req, path, bytes, data, can)));
    // The store rechecks the revision when it commits, since a shared database
    // may change while this request waits.
    const key = req.headers["idempotency-key"];
    let request;
    if (key !== undefined) {
      if (!/^[\w.:-]{1,128}$/.test(key)) throw new ApiError("Invalid Idempotency-Key.");
      const fingerprint = createHash("sha256")
        .update(path + "\n")
        .update(bytes)
        .digest("hex");
      const prior = await db.receipt(key);
      if (resource === "stream") {
        localOnly();
        if (prior) throw new ApiError("Idempotency key already used.", 409);
        const current = run();
        if (!streams.describe(runId).available)
          throw new ApiError("OBS source is unavailable.", 503);
        const status = db.outputs.submit(current, { key, fingerprint }, data, streams.heldFrame);
        if (status === "accepted") streams.publish(runId, true);
        return reply(res, { status, ...streams.describe(runId) });
      }
      if (db.outputs.receipt(key)) throw new ApiError("Idempotency key already used.", 409);
      if (prior) {
        if (prior.fingerprint !== fingerprint || !can(prior.run))
          throw new ApiError("Idempotency key reused with different input.", 409);
        return reply(res, {
          status: "duplicate",
          id: prior.edit,
          revision: prior.revision,
          run: db.runs.get(prior.run),
        });
      }
      request = { key, fingerprint };
    }
    if (resource === "stream") localOnly();
    if (resource === "stream") throw new ApiError("Supply an Idempotency-Key.", 428);
    let edit, expected;
    if (binary) edit = importRun(bytes);
    else if (path === "/runs") edit = newRun(data);
    else {
      const current = run();
      const { revision, ...input } = data;
      if (!Number.isSafeInteger(revision) || revision < 0)
        throw new ApiError("Supply the current run revision.", 428);
      if (revision !== current.revision)
        throw new ApiError("Stale revision. Read the run again.", 409);
      const patch =
        input.action === "reverse" && typeof input.ref === "string"
          ? await db.reversal(runId, input.ref)
          : undefined;
      edit = command(current, input, () => patch);
      expected = revision;
    }
    const status = await db.submit(edit, request, publish, who.owner, expected);
    if (status === "stale") throw new ApiError("Stale revision. Read the run again.", 409);
    if (status !== "accepted")
      throw new ApiError("Change rejected.", status === "invalid" ? 422 : 409);
    const current = db.runs.get(target(edit));
    return reply(
      res,
      { status, id: edit.id, revision: current.revision, run: current },
      edit.action === "create" ? 201 : 200,
    );
  }
  async function changeAccess(req, path, bytes, data, can) {
    const current = db.runs.get(/^\/runs\/([^/]+)/.exec(path)[1]);
    if (!current || current.deleted || !can(current.id)) throw new ApiError("Run not found.", 404);
    if (data.action === "revoke") {
      const link = db.link(current.id);
      const back = link && db.link(link.partner);
      const share = await db.revoke(current.id, data.share);
      if (!share) throw new ApiError("Share not found.", 404);
      revoke(share.id);
      // Ending one side of a Soul Link ends both.
      if (link?.share === share.id) {
        await db.revoke(link.partner, back.share);
        revoke(back.share);
        linked(current.id, link.partner);
      }
      return [{ status: "revoked", share }];
    }
    if (data.action === "join") {
      if (typeof data.secret !== "string" || !/^[\w-]{32}$/.test(data.secret))
        throw new ApiError("Supply the secret from a Soul Link.");
      const { status, link } = await db.join(current.id, data.secret);
      if (status === "missing") throw new ApiError("This Soul Link is no longer available.", 404);
      if (status === "self") throw new ApiError("Choose a different run than your partner's.", 409);
      if (status === "used") throw new ApiError("Someone already used this Soul Link.", 409);
      if (status === "linked") throw new ApiError("One of these runs already has a Soul Link.", 409);
      if (status === "accepted") linked(current.id, link.partner);
      return [{ status, link }, status === "accepted" ? 201 : 200];
    }
    const soul = data.action === "link";
    if (!soul && data.action !== "invite")
      throw new ApiError("Action must be invite, revoke, link or join.");
    if (soul && db.link(current.id)) throw new ApiError("This run already has a Soul Link.", 409);
    const role = soul ? "viewer" : data.role;
    if (!["editor", "viewer"].includes(role))
      throw new ApiError("Role must be editor or viewer.");
    const label = data.label ?? (soul ? "Soul Link" : role === "editor" ? "Editor" : "Viewer");
    if (typeof label !== "string" || !label.trim() || label.trim().length > 40)
      throw new ApiError("Label must be 1 to 40 characters.");
    const key = req.headers["idempotency-key"];
    let request;
    if (key !== undefined) {
      if (!/^[\w.:-]{1,128}$/.test(key)) throw new ApiError("Invalid Idempotency-Key.");
      if ((await db.receipt(key)) || db.outputs.receipt(key))
        throw new ApiError("Idempotency key already used.", 409);
      const fingerprint = createHash("sha256").update(path + "\n").update(bytes).digest("hex");
      request = { key, fingerprint };
    }
    const { status, share, secret } = await db.invite(current.id, role, label.trim(), request, soul);
    if (status === "reused") throw new ApiError("Idempotency key reused with different input.", 409);
    return [{ status, share, secret }, status === "accepted" ? 201 : 200];
  }
  return (req, res, next) => {
    if (!req.url?.startsWith("/api/")) return next();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    handle(req, res).catch((err) => {
      req.resume();
      if (err instanceof ApiError) reply(res, { error: err.message }, err.status);
      else {
        console.error("API failed", err);
        reply(res, { error: "Internal error." }, 500);
      }
    });
  };
}
