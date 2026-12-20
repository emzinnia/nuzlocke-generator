import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { WebSocketServer } from "ws";
import { chooseArt } from "./src/art-choice.ts";
import { resolveRoster } from "./src/roster-assets.js";
import { ApiError, object, streamActions } from "./src/api.ts";
import { slots, picture, streamImage, validateStream } from "./src/stream.ts";

let art;
const media = new Map();
function embedded(path) {
  if (path.startsWith("data:")) return path;
  if (!media.has(path)) {
    const bytes = readFileSync(new URL("./src" + path, import.meta.url));
    if (media.size >= 48) media.delete(media.keys().next().value);
    media.set(
      path,
      "data:image/" +
        (path.endsWith(".jpg") ? "jpeg" : "png") +
        ";base64," +
        bytes.toString("base64"),
    );
  }
  return media.get(path);
}
function render(run, config, sample = false) {
  art ??= resolveRoster();
  const members = slots(run, sample);
  const images = members.map((m) => {
    if (!m) return null;
    const choice = chooseArt(
      art,
      "/assets/icons/pokemon/egg.png",
      "/assets/icons/pokemon/unknown.png",
      m.species,
      m.details,
    );
    const image = picture(choice, config.theme.art);
    try {
      return { ...image, src: embedded(image.src) };
    } catch {
      return { pixel: true, src: embedded(choice.icon) };
    }
  });
  return streamImage(config, members, images);
}

// Kept outside portable runs and gameplay history. Trashing a run and
// withdrawing its picture must be one durable operation, even on a crash.
export function outputStore(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS outputs(
 run TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL, version INTEGER NOT NULL,
 mode TEXT NOT NULL, config TEXT NOT NULL, held TEXT) STRICT;
 CREATE TABLE IF NOT EXISTS output_requests(
 key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL) STRICT;
 CREATE TABLE IF NOT EXISTS viewer_port(port INTEGER PRIMARY KEY) STRICT;`);
  const withdraw = db.prepare(
    "UPDATE outputs SET mode='hidden',held=NULL,version=version+1 WHERE run=?",
  );
  const get = db.prepare("SELECT * FROM outputs WHERE run=?");
  const lookup = db.prepare("SELECT run FROM outputs WHERE token=?");
  const put = db.prepare("INSERT OR REPLACE INTO outputs VALUES(?,?,?,?,?,?)");
  const receipt = db.prepare("SELECT fingerprint FROM output_requests WHERE key=?");
  const record = db.prepare("INSERT INTO output_requests VALUES(?,?)");
  return {
    port: () => db.prepare("SELECT port FROM viewer_port").get()?.port,
    remember(port) {
      db.prepare("INSERT INTO viewer_port VALUES(?)").run(port);
    },
    withdraw(id) {
      withdraw.run(id);
    },
    find: (token) => lookup.get(token)?.run,
    get(id) {
      const row = get.get(id);
      return row && { ...row, config: JSON.parse(row.config) };
    },
    receipt: (key) => receipt.get(key),
    submit(run, { key, fingerprint }, input) {
      object(input, ["action", "version", "revision", "config"]);
      const { action, version, revision } = input;
      const prior = this.receipt(key);
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new ApiError("Idempotency key reused with different input.", 409);
        return "duplicate";
      }
      const current = this.get(run.id);
      if (!streamActions.includes(action)) throw new ApiError("Unknown stream action.");
      if (!Number.isSafeInteger(version) || version < 0)
        throw new ApiError("Supply the stream version.", 428);
      if (version !== (current?.version ?? 0))
        throw new ApiError("Stream changed. Refresh before applying.", 409);
      if (run.deleted) throw new ApiError("Restore the run first.", 409);
      if (["live", "resume"].includes(action) && revision !== run.revision)
        throw new ApiError("Run changed. Check the preview again.", 409);
      const edit = ["configure", "live", "test"].includes(action);
      if (!edit && (!current || "config" in input))
        throw new ApiError("Expected an existing source and no configuration.");
      const config = edit ? validateStream(input.config) : current.config;
      if (
        (action === "hold" && current.mode !== "live") ||
        (action === "configure" && current && current.mode !== "hidden")
      )
        throw new ApiError("Unavailable stream action.", 409);
      const mode = {
        configure: "hidden",
        live: "live",
        test: "test",
        hold: "held",
        resume: "live",
        hide: "hidden",
        rotate: "hidden",
      }[action];
      const token =
        !current || action === "rotate" ? randomBytes(24).toString("hex") : current.token;
      const held = mode === "held" ? render(run, config) : null;
      db.exec("BEGIN IMMEDIATE");
      try {
        put.run(run.id, token, version + 1, mode, JSON.stringify(config), held);
        record.run(key, fingerprint);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      return "accepted";
    },
  };
}

const html = `<!doctype html><meta charset="utf-8"><title>Party</title>
<style>body{margin:0;overflow:hidden}img{display:block;width:100vw;height:100vh;object-fit:contain}</style>
<body><script src="/viewer.js"></script></body>`;
export function serveOutputs(http, db, defaultPort) {
  const store = db.outputs;
  const script = readFileSync(new URL("./viewer.js", import.meta.url));
  const host = () => "127.0.0.1:" + server.address()?.port;
  const server = createServer((req, res) => {
    const js = req.url === "/viewer.js";
    if (req.headers.host !== host() || req.method !== "GET" || (!js && req.url !== "/"))
      return res.writeHead(404).end();
    res.writeHead(200, {
      "Content-Type": (js ? "text/javascript" : "text/html") + "; charset=utf-8",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src blob: data:; connect-src ws://" +
        host() +
        "; frame-ancestors 'none'",
    });
    res.end(js ? script : html);
  });
  const peers = new WebSocketServer({ noServer: true, maxPayload: 128 });
  function frame(id, source = store.get(id)) {
    const run = db.runs.get(id);
    if (!source || !run || run.deleted || source.mode === "hidden") return null;
    if (source.mode === "held") return source.held;
    try {
      return render(run, source.config, source.mode === "test");
    } catch {
      // A missing asset must never interrupt the editor's commit notifications.
      return null;
    }
  }
  function send(peer, image) {
    if (peer.readyState !== 1) return;
    // A slow client only needs the newest pending picture. Never delay a hide.
    if (image && peer.sending) {
      peer.queued = image;
      return;
    }
    peer.queued = undefined;
    if (image === peer.image) return;
    peer.image = image;
    peer.pending = Date.now();
    peer.sending = true;
    peer.send(JSON.stringify({ sequence: ++peer.sequence, image }), (error) => {
      peer.sending = false;
      if (error) peer.terminate();
      else if (peer.queued) send(peer, peer.queued);
    });
  }
  function publish(id) {
    let image;
    for (const peer of peers.clients) {
      if (peer.run !== id) continue;
      if (store.find(peer.token) !== id) {
        send(peer, null);
        peer.close(1008);
        continue;
      }
      if (image === undefined) image = frame(id);
      send(peer, image);
    }
  }
  server.on("upgrade", (req, socket, head) => {
    if (
      req.url !== "/feed" ||
      req.headers.host !== host() ||
      req.headers.origin !== "http://" + host()
    )
      return socket.destroy();
    peers.handleUpgrade(req, socket, head, (peer) => {
      peer.on("error", () => peer.terminate());
      peer.sequence = 0;
      peer.seen = Date.now();
      peer.on("message", (raw) => {
        const message = raw.toString();
        if (!peer.run) {
          if (!/^[a-f0-9]{48}$/.test(message) || !(peer.run = store.find(message))) {
            send(peer, null);
            return peer.close(1008);
          }
          peer.token = message;
          return send(peer, frame(peer.run));
        }
        if (message === "pong") peer.seen = Date.now();
        else if (message === String(peer.sequence)) {
          peer.pending = 0;
          peer.ack = Date.now();
        } else if (!/^\d+$/.test(message)) peer.close();
      });
    });
  });
  const ping = setInterval(() => {
    for (const peer of peers.clients) {
      if (!peer.run || Date.now() - peer.seen > 15000) peer.terminate();
      else if (peer.readyState === 1) peer.send("ping");
    }
  }, 5000);
  const port = Number(process.env.STREAM_PORT ?? store.port() ?? defaultPort);
  server.on("error", (e) => console.warn("Local OBS source unavailable", e.code));
  server.listen(port, "127.0.0.1", () => {
    if (!port && !store.port()) store.remember(server.address().port);
  });
  http.once("close", () => {
    clearInterval(ping);
    for (const peer of peers.clients) peer.terminate();
    peers.close();
    server.close();
  });
  return {
    publish,
    describe(id, preview = false) {
      const s = store.get(id);
      const viewers = [...peers.clients].filter(
        (p) => p.run === id && p.token === s?.token && p.readyState === 1,
      );
      return {
        available: server.listening,
        version: s?.version ?? 0,
        mode: s?.mode ?? "hidden",
        config: s?.config ?? null,
        url: s && server.listening ? "http://" + host() + "/#" + s.token : null,
        connections: viewers.length,
        lastAck: Math.max(0, ...viewers.map((p) => p.ack ?? 0)),
        stalled: viewers.some((p) => p.pending && Date.now() - p.pending > 3000),
        ...(preview ? { image: frame(id, s) } : {}),
      };
    },
  };
}
