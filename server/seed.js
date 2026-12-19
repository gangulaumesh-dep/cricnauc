import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { pool } from './db.js';
import { CLASSIC_IPL_2027_SETS, LEGENDS_SETS } from './seedData.js';

dotenv.config();

function expandSets(poolCategory, setsObj) {
  const rows = [];
  for (const [auctionSet, list] of Object.entries(setsObj)) {
    const nationalityType = auctionSet.startsWith('INDIAN_') ? 'INDIAN' : 'OVERSEAS';
    for (const p of list) {
      const [
        name, country, basePrice, bat, bowl, field,
        batStyle, bowlStyle, age, matches, runs, avg, sr, wkts, econ,
      ] = p;
      rows.push({
        name,
        nationality_type: nationalityType,
        country,
        pool_category: poolCategory,
        auction_set: auctionSet,
        base_price: basePrice,
        bat_rating: bat,
        bowl_rating: bowl,
        field_rating: field,
        batting_style: batStyle,
        bowling_style: bowlStyle,
        age,
        career_matches: matches,
        career_runs: runs,
        career_avg: avg,
        career_sr: sr,
        career_wickets: wkts,
        career_econ: econ,
      });
    }
  }
  return rows;
}

export async function runSeed({ closePool = false } = {}) {
  const allPlayers = [
    ...expandSets('CLASSIC_IPL_2027', CLASSIC_IPL_2027_SETS),
    ...expandSets('LEGENDS', LEGENDS_SETS),
  ];

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const p of allPlayers) {
      await client.query(
        `INSERT INTO players (
          name, nationality_type, country, pool_category, auction_set,
          base_price, bat_rating, bowl_rating, field_rating,
          batting_style, bowling_style, age,
          career_matches, career_runs, career_avg, career_sr, career_wickets, career_econ
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
        ON CONFLICT (name, pool_category) DO UPDATE SET
          nationality_type = EXCLUDED.nationality_type,
          country = EXCLUDED.country,
          auction_set = EXCLUDED.auction_set,
          base_price = EXCLUDED.base_price,
          bat_rating = EXCLUDED.bat_rating,
          bowl_rating = EXCLUDED.bowl_rating,
          field_rating = EXCLUDED.field_rating,
          batting_style = EXCLUDED.batting_style,
          bowling_style = EXCLUDED.bowling_style,
          age = EXCLUDED.age,
          career_matches = EXCLUDED.career_matches,
          career_runs = EXCLUDED.career_runs,
          career_avg = EXCLUDED.career_avg,
          career_sr = EXCLUDED.career_sr,
          career_wickets = EXCLUDED.career_wickets,
          career_econ = EXCLUDED.career_econ`,
        [
          p.name, p.nationality_type, p.country, p.pool_category, p.auction_set,
          p.base_price, p.bat_rating, p.bowl_rating, p.field_rating,
          p.batting_style, p.bowling_style, p.age,
          p.career_matches, p.career_runs, p.career_avg, p.career_sr, p.career_wickets, p.career_econ,
        ]
      );
    }
    await client.query('COMMIT');
    const cClassic = allPlayers.filter((p) => p.pool_category === 'CLASSIC_IPL_2027').length;
    const cLegends = allPlayers.filter((p) => p.pool_category === 'LEGENDS').length;
    console.log(`[seed] Upserted ${allPlayers.length} players (${cClassic} Classic IPL 2027, ${cLegends} Legends).`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    if (closePool) await pool.end();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  runSeed({ closePool: true }).catch((err) => {
    console.error('[seed] Failed:', err.message);
    process.exit(1);
  });
}
