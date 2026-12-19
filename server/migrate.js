import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function ensureDatabaseExists(connectionString) {
  const url = new URL(connectionString);
  const targetDb = url.pathname.replace(/^\//, '');
  if (!targetDb || targetDb === 'postgres') return;

  const adminUrl = new URL(connectionString);
  adminUrl.pathname = '/postgres';

  const isLocal = /localhost|127\.0\.0\.1/.test(connectionString);
  const adminClient = new pg.Client({
    connectionString: adminUrl.toString(),
    ssl: isLocal ? false : { rejectUnauthorized: false },
  });
  try {
    await adminClient.connect();
    const res = await adminClient.query('SELECT 1 FROM pg_database WHERE datname = $1', [targetDb]);
    if (res.rowCount === 0) {
      const safeDb = targetDb.replace(/[^a-zA-Z0-9_]/g, '');
      await adminClient.query(`CREATE DATABASE "${safeDb}"`);
      console.log(`[migrate] Created database "${safeDb}"`);
    }
  } finally {
    await adminClient.end().catch(() => {});
  }
}

export async function runMigrations({ closePool = false } = {}) {
  const connStr = process.env.DATABASE_URL;
  if (!connStr || connStr.includes('YOUR_PASSWORD_HERE')) {
    throw new Error('DATABASE_URL is missing or still uses YOUR_PASSWORD_HERE in .env');
  }
  await ensureDatabaseExists(connStr);

  const isLocal = /localhost|127\.0\.0\.1/.test(connStr);
  const client = new pg.Client({
    connectionString: connStr,
    ssl: isLocal ? false : { rejectUnauthorized: false },
  });
  await client.connect();
  try {
    const sql = await fs.readFile(path.join(__dirname, 'schema.sql'), 'utf-8');
    await client.query(sql);

    // Safe upgrades for existing databases (18–25 squad size, dynamic rating growth columns)
    await client.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'auction_rooms_max_squad_size_check') THEN
          ALTER TABLE auction_rooms DROP CONSTRAINT auction_rooms_max_squad_size_check;
        END IF;
        ALTER TABLE auction_rooms ADD CONSTRAINT auction_rooms_max_squad_size_check CHECK (max_squad_size BETWEEN 18 AND 25);
        ALTER TABLE auction_rooms ALTER COLUMN max_squad_size SET DEFAULT 25;
        UPDATE auction_rooms SET max_squad_size = 18 WHERE max_squad_size < 18;

        ALTER TABLE room_rosters ADD COLUMN IF NOT EXISTS bonus_bat_rating INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE room_rosters ADD COLUMN IF NOT EXISTS bonus_bowl_rating INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE room_rosters ADD COLUMN IF NOT EXISTS bonus_field_rating INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE tournament_player_stats ADD COLUMN IF NOT EXISTS rating_boost INTEGER NOT NULL DEFAULT 0;

        -- Google / Gmail account fields & unique username without deleting any rows
        ALTER TABLE users_directors ADD COLUMN IF NOT EXISTS email VARCHAR(160);
        ALTER TABLE users_directors ADD COLUMN IF NOT EXISTS google_sub VARCHAR(128);
        ALTER TABLE users_directors ADD COLUMN IF NOT EXISTS avatar_url TEXT;
        ALTER TABLE auction_rooms ADD COLUMN IF NOT EXISTS auction_sets_meta JSONB NOT NULL DEFAULT '[]'::jsonb;

        -- Safely rename any older duplicate director_names (keeps ALL data intact!)
        WITH dups AS (
          SELECT id, director_name,
                 ROW_NUMBER() OVER (PARTITION BY LOWER(director_name) ORDER BY id ASC) AS rn
          FROM users_directors
        )
        UPDATE users_directors u
        SET director_name = u.director_name || '_' || u.id
        FROM dups
        WHERE u.id = dups.id AND dups.rn > 1;

        -- Multi-Season, Retention & Real IPL RTM columns
        ALTER TABLE auction_rooms ADD COLUMN IF NOT EXISTS season_no INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE auction_rooms ADD COLUMN IF NOT EXISTS season_type VARCHAR(16) NOT NULL DEFAULT 'MEGA';
        ALTER TABLE auction_rooms ADD COLUMN IF NOT EXISTS rtm_counts JSONB NOT NULL DEFAULT '{}'::jsonb;
        ALTER TABLE auction_rooms ADD COLUMN IF NOT EXISTS pending_rtm JSONB;
        ALTER TABLE auction_rooms ADD COLUMN IF NOT EXISTS prev_owners JSONB NOT NULL DEFAULT '{}'::jsonb;
        ALTER TABLE auction_rooms ADD COLUMN IF NOT EXISTS season_history JSONB NOT NULL DEFAULT '[]'::jsonb;
        ALTER TABLE auction_rooms DROP CONSTRAINT IF EXISTS auction_rooms_status_check;
        ALTER TABLE auction_rooms ADD CONSTRAINT auction_rooms_status_check CHECK (status IN ('LOBBY','RETENTION','LIVE','PAUSED','RTM','TRADING','COMPLETED'));
        ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS season_no INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE tournaments DROP CONSTRAINT IF EXISTS tournaments_room_id_key;
        ALTER TABLE room_rosters ADD COLUMN IF NOT EXISTS retained_in_season INTEGER;
      END $$;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_tournaments_room_season ON tournaments(room_id, season_no);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_directors_email_uniq ON users_directors(LOWER(email)) WHERE email IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_directors_name_uniq ON users_directors(LOWER(director_name));
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_directors_google_sub_uniq ON users_directors(google_sub) WHERE google_sub IS NOT NULL;
    `);
    console.log('[migrate] Schema applied successfully.');
  } finally {
    await client.end().catch(() => {});
  }
  if (closePool) process.exit(0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  runMigrations({ closePool: true }).catch((err) => {
    console.error('[migrate] Failed:', err.message);
    process.exit(1);
  });
}
