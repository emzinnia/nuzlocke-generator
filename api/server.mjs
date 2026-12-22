// The Vercel Function for the hosted editor: the sync socket at /sync and
// the HTTP API under /api/v1. Vercel serves the built editor from dist/.
import { createServer } from "node:http";
import { attach } from "../server.mjs";

if (process.env.HOSTED !== "1" || !process.env.DATABASE_URL)
  throw new Error("The hosted server needs HOSTED=1 and DATABASE_URL.");

const server = createServer();
const handle = attach(server);
server.on("request", (req, res) =>
  handle(req, res, () => {
    res.statusCode = 404;
    res.end();
  }),
);

export default server;
