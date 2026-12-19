import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const { Pool } = pg;

export const dbConfigured = Boolean(
  process.env.DATABASE_URL && !process.env.DATABASE_URL.includes('YOUR_PASSWORD_HERE')
);

const rawConnStr = process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/rcg_auction';
const isLocalDb = /localhost|127\.0\.0\.1/.test(rawConnStr);

export const pool = new Pool({
  connectionString: rawConnStr,
  ssl: isLocalDb ? false : { rejectUnauthorized: false },
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  console.error('[PostgreSQL pool error]', err.message);
});

export async function query(text, params) {
  return pool.query(text, params);
}

export async function withTx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function checkDbHealth() {
  try {
    await pool.query('SELECT 1');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
