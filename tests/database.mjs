// Set TEST_DATABASE_URL to run the server suites against Postgres instead of
// SQLite. Each fixture gets its own schema, dropped when the file finishes.
import { after } from "node:test";
import pg from "pg";

export const postgres = process.env.TEST_DATABASE_URL;
// Set TEST_REDIS_URL as well to test the relay between instances.
export const redis = process.env.TEST_REDIS_URL;
const schemas = [];

export function database() {
  if (!postgres) return {};
  const schema = "test_" + crypto.randomUUID().replaceAll("-", "").slice(0, 16);
  schemas.push(schema);
  return { database: { url: postgres, schema } };
}

after(async () => {
  if (!schemas.length) return;
  const pool = new pg.Pool({ connectionString: postgres, max: 1 });
  for (const schema of schemas) await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await pool.end();
});
