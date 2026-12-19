import { query, withTx } from './db.js';
import {
  IPL_TEAMS,
  TEAM_MAP,
  PLAYOFF_VENUES,
  getRoleFromSet,
  overallRating,
} from './constants.js';
import { broadcastSnapshot, emitRoomEvent } from './auctionEngine.js';

export function ballsToOversStr(balls) {
  const b = Math.max(0, Math.round(Number(balls) || 0));
  return `${Math.floor(b / 6)}.${b % 6}`;
}

export function oversStrToDecimal(balls) {
  return Math.max(0, Number(balls) || 0) / 6;
}

export function oversDecimalAdd(existingOvers, addedBalls) {
  const str = String(existingOvers || 0);
  const parts = str.split('.');
  const prevBalls = (parseInt(parts[0] || '0', 10) * 6) + parseInt((parts[1] || '0')[0] || '0', 10);
  const total = prevBalls + Number(addedBalls || 0);
  return `${Math.floor(total / 6)}.${total % 6}`;
}

export function autoPickTeamLineup(squad, maxOverseasXi = 4) {
  if (!squad || squad.length === 0) {
    return { xiIds: [], subIds: [], captainId: null, wkId: null, b1Id: null, b2Id: null };
  }

  const scored = [...squad].map((p) => {
    const role = getRoleFromSet(p.auction_set);
    const bat = Number(p.bat_rating) || 40;
    const bowl = Number(p.bowl_rating) || 30;
    const fld = Number(p.field_rating) || 60;
    const ovr = overallRating(p);
    return { ...p, role, bat, bowl, fld, ovr };
  });

  const picked = [];
  const pickedIds = new Set();
  let osCount = 0;

  const canAdd = (p) => {
    if (pickedIds.has(p.id)) return false;
    if (p.nationality_type === 'OVERSEAS' && osCount >= maxOverseasXi) return false;
    return picked.length < 11;
  };

  const add = (p) => {
    picked.push(p);
    pickedIds.add(p.id);
    if (p.nationality_type === 'OVERSEAS') osCount++;
  };

  // 1. Best WK
  const wks = scored.filter((p) => p.role === 'WK').sort((a, b) => b.bat - a.bat);
  if (wks.length > 0 && canAdd(wks[0])) add(wks[0]);

  // 2. Top 3 Batters
  const bats = scored.filter((p) => p.role === 'BAT').sort((a, b) => b.bat - a.bat);
  for (const p of bats) {
    if (picked.filter((x) => x.role === 'BAT').length >= 3) break;
    if (canAdd(p)) add(p);
  }

  // 3. Top 2 All-rounders
  const ars = scored.filter((p) => p.role === 'AR').sort((a, b) => b.ovr - a.ovr);
  for (const p of ars) {
    if (picked.filter((x) => x.role === 'AR').length >= 2) break;
    if (canAdd(p)) add(p);
  }

  // 4. Top 2 Fast bowlers + 1 Spin bowler
  const fasts = scored.filter((p) => p.role === 'FAST').sort((a, b) => b.bowl - a.bowl);
  for (const p of fasts) {
    if (picked.filter((x) => x.role === 'FAST').length >= 2) break;
    if (canAdd(p)) add(p);
  }
  const spins = scored.filter((p) => p.role === 'SPIN').sort((a, b) => b.bowl - a.bowl);
  for (const p of spins) {
    if (picked.filter((x) => x.role === 'SPIN').length >= 1) break;
    if (canAdd(p)) add(p);
  }

  // 5. Fill remaining XI slots by overall rating respecting OS cap
  const restByOvr = scored.sort((a, b) => b.ovr - a.ovr);
  for (const p of restByOvr) {
    if (picked.length >= 11) break;
    if (canAdd(p)) add(p);
  }
  // If still short (e.g. mostly OS players), allow remaining anyway to field 11
  for (const p of restByOvr) {
    if (picked.length >= 11) break;
    if (!pickedIds.has(p.id)) add(p);
  }

  // Sort batting order: openers (top bat/wk) -> middle order -> AR -> bowlers
  const roleOrder = (p) => {
    if (p.role === 'BAT' || p.role === 'WK') return 1;
    if (p.role === 'AR') return 2;
    return 3;
  };
  picked.sort((a, b) => {
    const rDiff = roleOrder(a) - roleOrder(b);
    if (rDiff !== 0) return rDiff;
    return b.bat - a.bat;
  });

  const wkPlayer = picked.find((p) => p.role === 'WK') || picked[0];
  const captainPlayer = [...picked].sort((a, b) => b.ovr - a.ovr)[0];
  const bowlers = [...picked].sort((a, b) => b.bowl - a.bowl);

  return {
    xiIds: picked.map((p) => Number(p.id)),
    subIds: [],
    captainId: captainPlayer ? Number(captainPlayer.id) : null,
    wkId: wkPlayer ? Number(wkPlayer.id) : null,
    b1Id: bowlers[0] ? Number(bowlers[0].id) : null,
    b2Id: bowlers[1] ? Number(bowlers[1].id) : null,
  };
}

// Strict auction fidelity: NEVER insert unbought players into any team!
// Only auto-picks a Playing XI from the EXACT players each franchise bought/traded.
export async function ensureAllSquadsValidForTournament(client, roomId) {
  const teamsRes = await client.query(
    `SELECT team_code FROM room_franchises WHERE room_id = $1`,
    [roomId]
  );
  const rosterRes = await client.query(
    `SELECT rr.team_code, rr.player_id, rr.bonus_bat_rating, rr.bonus_bowl_rating, rr.bonus_field_rating, p.*
     FROM room_rosters rr JOIN players p ON p.id = rr.player_id
     WHERE rr.room_id = $1`,
    [roomId]
  );
  const squads = new Map(teamsRes.rows.map((t) => [t.team_code, []]));
  for (const r of rosterRes.rows) {
    const list = squads.get(r.team_code) || [];
    list.push({
      ...r,
      id: Number(r.player_id),
      bat_rating: Math.min(99, Number(r.bat_rating) + Number(r.bonus_bat_rating || 0)),
      bowl_rating: Math.min(99, Number(r.bowl_rating) + Number(r.bonus_bowl_rating || 0)),
      field_rating: Math.min(99, Number(r.field_rating) + Number(r.bonus_field_rating || 0)),
    });
    squads.set(r.team_code, list);
  }

  // Ensure every team has an auto-picked XI strictly from its OWN auction squad
  const roomRes = await client.query(`SELECT max_overseas_xi FROM auction_rooms WHERE id = $1`, [roomId]);
  const maxOsXi = Number(roomRes.rows[0]?.max_overseas_xi || 4);

  const emptyTeams = [];
  for (const t of teamsRes.rows) {
    const squad = squads.get(t.team_code) || [];
    if (squad.length < 2) {
      emptyTeams.push(`${t.team_code} (${squad.length})`);
      continue;
    }
    const xiCheck = await client.query(
      `SELECT COUNT(*)::int AS cnt FROM room_rosters WHERE room_id = $1 AND team_code = $2 AND is_in_playing_xi = TRUE`,
      [roomId, t.team_code]
    );
    const targetXi = Math.min(11, squad.length);
    if (xiCheck.rows[0].cnt < targetXi) {
      const plan = autoPickTeamLineup(squad, maxOsXi);
      await saveTeamLineupTx(client, roomId, t.team_code, plan);
    }
  }
  if (emptyTeams.length > 0) {
    throw new Error(
      `Cannot start tournament yet — these franchises need at least 2 auctioned players: ${emptyTeams.join(', ')}. Complete more auction lots first (no random players are auto-added).`
    );
  }
}

export async function saveTeamLineupTx(client, roomId, teamCode, plan) {
  await client.query(
    `UPDATE room_rosters
     SET is_in_playing_xi = FALSE,
         is_impact_sub = FALSE,
         batting_order = NULL,
         is_captain = FALSE,
         is_wk = FALSE,
         opening_bowler_slot = NULL
     WHERE room_id = $1 AND team_code = $2`,
    [roomId, teamCode]
  );

  for (let i = 0; i < (plan.xiIds || []).length; i++) {
    const pid = Number(plan.xiIds[i]);
    await client.query(
      `UPDATE room_rosters
       SET is_in_playing_xi = TRUE,
           batting_order = $4,
           is_captain = $5,
           is_wk = $6,
           opening_bowler_slot = $7
       WHERE room_id = $1 AND team_code = $2 AND player_id = $3`,
      [
        roomId,
        teamCode,
        pid,
        i + 1,
        Number(plan.captainId) === pid,
        Number(plan.wkId) === pid,
        Number(plan.b1Id) === pid ? 1 : Number(plan.b2Id) === pid ? 2 : null,
      ]
    );
  }

  for (let i = 0; i < (plan.subIds || []).length; i++) {
    const pid = Number(plan.subIds[i]);
    await client.query(
      `UPDATE room_rosters
       SET is_impact_sub = TRUE
       WHERE room_id = $1 AND team_code = $2 AND player_id = $3 AND is_in_playing_xi = FALSE`,
      [roomId, teamCode, pid]
    );
  }
}

export function generateIplLeagueSchedule(fullSeason = true) {
  const codes = IPL_TEAMS.map((t) => t.code);
  const fixtures = [];

  if (!fullSeason) {
    // Single round-robin: 45 matches (9 per team)
    for (let i = 0; i < codes.length; i++) {
      for (let j = i + 1; j < codes.length; j++) {
        const home = (i + j) % 2 === 0 ? codes[i] : codes[j];
        const away = home === codes[i] ? codes[j] : codes[i];
        fixtures.push({ home, away });
      }
    }
  } else {
    // Official IPL 70-match format: 2 groups of 5 (14 matches per team)
    const groupA = codes.slice(0, 5);
    const groupB = codes.slice(5, 10);

    // Intra-group double round-robin (20 + 20 = 40 matches)
    for (const g of [groupA, groupB]) {
      for (let i = 0; i < g.length; i++) {
        for (let j = i + 1; j < g.length; j++) {
          fixtures.push({ home: g[i], away: g[j] });
          fixtures.push({ home: g[j], away: g[i] });
        }
      }
    }
    // Cross-group: matched index plays twice (10 matches), others play once (20 matches)
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 5; j++) {
        if (i === j) {
          fixtures.push({ home: groupA[i], away: groupB[j] });
          fixtures.push({ home: groupB[j], away: groupA[i] });
        } else if ((i + j) % 2 === 0) {
          fixtures.push({ home: groupA[i], away: groupB[j] });
        } else {
          fixtures.push({ home: groupB[j], away: groupA[i] });
        }
      }
    }
  }

  // Spread fixtures evenly so no team plays back-to-back excessively
  const pool = [...fixtures];
  const ordered = [];
  let lastTeams = new Set();

  while (pool.length > 0) {
    let pickIdx = pool.findIndex((f) => !lastTeams.has(f.home) && !lastTeams.has(f.away));
    if (pickIdx === -1) pickIdx = Math.floor(Math.random() * pool.length);
    const [picked] = pool.splice(pickIdx, 1);
    ordered.push(picked);
    lastTeams = new Set([picked.home, picked.away]);
  }

  return ordered.map((f, idx) => {
    const meta = TEAM_MAP[f.home] || IPL_TEAMS[0];
    return {
      match_no: idx + 1,
      stage: 'LEAGUE',
      home_team: f.home,
      away_team: f.away,
      venue: meta.venue,
      pitch_type: meta.pitchType,
    };
  });
}

export async function createTournamentForRoom(roomId, mode = 'OFFLINE_SINGLE_DEVICE', fullSeason = true) {
  const result = await withTx(async (client) => {
    const roomRes = await client.query(`SELECT * FROM auction_rooms WHERE id = $1`, [roomId]);
    const room = roomRes.rows[0];
    if (!room) throw new Error('Room not found');

    const existingRes = await client.query(`SELECT * FROM tournaments WHERE room_id = $1`, [roomId]);
    if (existingRes.rows[0]) {
      // Allow switching mode if requested
      const updated = await client.query(
        `UPDATE tournaments SET mode = $2 WHERE id = $1 RETURNING *`,
        [existingRes.rows[0].id, mode]
      );
      return { tournament: updated.rows[0], roomCode: room.room_code, alreadyExisted: true };
    }

    await client.query(
      `UPDATE auction_rooms SET status = 'COMPLETED', updated_at = NOW() WHERE id = $1`,
      [roomId]
    );

    await ensureAllSquadsValidForTournament(client, roomId, room.pool_type);

    const tIns = await client.query(
      `INSERT INTO tournaments (room_id, mode, status, current_match_no)
       VALUES ($1, $2, 'LEAGUE', 1)
       RETURNING *`,
      [roomId, mode]
    );
    const tournament = tIns.rows[0];

    const schedule = generateIplLeagueSchedule(fullSeason);
    for (const m of schedule) {
      await client.query(
        `INSERT INTO tournament_matches
         (tournament_id, match_no, stage, home_team, away_team, venue, pitch_type, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'SCHEDULED')`,
        [tournament.id, m.match_no, m.stage, m.home_team, m.away_team, m.venue, m.pitch_type]
      );
    }

    return { tournament, roomCode: room.room_code, alreadyExisted: false };
  });

  await broadcastSnapshot(roomId, result.roomCode, {
    name: 'tournament:updated',
    payload: { tournament_id: Number(result.tournament.id), mode },
  });

  return getTournamentOverview(result.tournament.id);
}

// Compute accurate IPL Points Table with NRR
export function computeStandings(matches, franchises = []) {
  const table = new Map();
  for (const t of IPL_TEAMS) {
    const fran = franchises.find((f) => f.team_code === t.code);
    table.set(t.code, {
      team_code: t.code,
      name: t.name,
      shortName: t.shortName,
      primary: t.primary,
      secondary: t.secondary,
      director_name: fran?.franchise_director_name || (fran?.is_ai ? 'AI Director' : 'Open'),
      is_ai: fran ? Boolean(fran.is_ai) : true,
      played: 0,
      won: 0,
      lost: 0,
      tied: 0,
      points: 0,
      runs_for: 0,
      balls_for: 0,
      runs_against: 0,
      balls_against: 0,
      nrr: 0,
      form: [],
    });
  }

  const leagueMatches = matches
    .filter((m) => m.stage === 'LEAGUE' && m.status === 'COMPLETED')
    .sort((a, b) => a.match_no - b.match_no);

  for (const m of leagueMatches) {
    const home = table.get(m.home_team);
    const away = table.get(m.away_team);
    if (!home || !away) continue;

    home.played++;
    away.played++;

    // All-out innings count as full 120 balls for NRR per ICC/IPL rules
    const homeFacedBalls = Number(m.home_wickets) >= 10 ? 120 : Number(m.home_balls || 120);
    const awayFacedBalls = Number(m.away_wickets) >= 10 ? 120 : Number(m.away_balls || 120);

    home.runs_for += Number(m.home_runs || 0);
    home.balls_for += homeFacedBalls;
    home.runs_against += Number(m.away_runs || 0);
    home.balls_against += awayFacedBalls;

    away.runs_for += Number(m.away_runs || 0);
    away.balls_for += awayFacedBalls;
    away.runs_against += Number(m.home_runs || 0);
    away.balls_against += homeFacedBalls;

    if (m.winner_team === m.home_team) {
      home.won++;
      home.points += 2;
      away.lost++;
      home.form.push('W');
      away.form.push('L');
    } else if (m.winner_team === m.away_team) {
      away.won++;
      away.points += 2;
      home.lost++;
      away.form.push('W');
      home.form.push('L');
    } else {
      home.tied++;
      away.tied++;
      home.points += 1;
      away.points += 1;
      home.form.push('T');
      away.form.push('T');
    }
  }

  const totalLeagueScheduled = matches.filter((m) => m.stage === 'LEAGUE').length;
  const maxMatchesPerTeam = totalLeagueScheduled === 45 ? 9 : 14;

  const list = [...table.values()].map((row) => {
    const rrFor = row.balls_for > 0 ? row.runs_for / (row.balls_for / 6) : 0;
    const rrAgainst = row.balls_against > 0 ? row.runs_against / (row.balls_against / 6) : 0;
    return {
      ...row,
      nrr: Number((rrFor - rrAgainst).toFixed(3)),
      form: row.form.slice(-5),
      remaining: Math.max(0, maxMatchesPerTeam - row.played),
    };
  });

  list.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.nrr !== a.nrr) return b.nrr - a.nrr;
    return b.won - a.won;
  });

  // Mark Qualified / Eliminated
  const fourthPossible = list[3] ? list[3].points : 0;
  return list.map((row, idx) => {
    let statusTag = null;
    if (leagueMatches.length === totalLeagueScheduled && totalLeagueScheduled > 0) {
      statusTag = idx < 4 ? 'Q' : 'E';
    } else if (row.points + row.remaining * 2 < fourthPossible) {
      statusTag = 'E';
    }
    return { ...row, rank: idx + 1, status_tag: statusTag };
  });
}

// Simulate a single T20 ball deterministically-biased by ratings, pitch, phase, and intent
export function simulateSingleBall({ batter, bowler, overIndex, pitchType = 'BALANCED', intent = 'AUTO', chasing = false, rrr = 8.5 }) {
  const bat = Number(batter.bat_rating) || 65;
  const bowl = Number(bowler.bowl_rating) || 65;
  const isPace = !/OB|LB|SLA|LWC|Mystery|Spin/i.test(bowler.bowling_style || '');

  // Pitch adjustment
  let runShift = 0;
  let wktShift = 0;
  if (pitchType === 'FLAT') {
    runShift += 0.24;
    wktShift -= 0.009;
  } else if (pitchType === 'GREEN') {
    if (isPace) {
      runShift -= 0.14;
      wktShift += 0.012;
    }
  } else if (pitchType === 'TURN') {
    if (!isPace) {
      runShift -= 0.18;
      wktShift += 0.014;
    }
  }

  // Phase adjustment: PP (0-5), Middle (6-14), Death (15-19)
  let phaseAgg = 1.0;
  if (overIndex < 6) phaseAgg = 1.08;
  else if (overIndex < 15) phaseAgg = 0.94;
  else phaseAgg = 1.24;

  // Intent adjustment
  let intentRunMult = 1.0;
  let intentWktMult = 1.0;
  const resolvedIntent =
    intent === 'AUTO'
      ? chasing && rrr > 11.5
        ? 'ALL_OUT_ATTACK'
        : chasing && rrr > 9.5
        ? 'ATTACK'
        : overIndex >= 16
        ? 'ATTACK'
        : 'STEADY'
      : intent;

  if (resolvedIntent === 'DEFEND') {
    intentRunMult = 0.72;
    intentWktMult = 0.62;
  } else if (resolvedIntent === 'STEADY') {
    intentRunMult = 0.98;
    intentWktMult = 0.92;
  } else if (resolvedIntent === 'ATTACK') {
    intentRunMult = 1.2;
    intentWktMult = 1.28;
  } else if (resolvedIntent === 'ALL_OUT_ATTACK') {
    intentRunMult = 1.38;
    intentWktMult = 1.62;
  }

  // Skill diff (-0.4 to +0.4)
  const diff = Math.max(-35, Math.min(35, bat - bowl)) / 75;

  // Extras chance (~4.5%)
  const extraRoll = Math.random();
  if (extraRoll < 0.032) {
    return { isLegal: false, type: 'WD', runs: 1, extras: 1, isWicket: false, text: `Wide ball by ${bowler.name}` };
  }
  if (extraRoll < 0.038) {
    return { isLegal: false, type: 'NB', runs: 1, extras: 1, isWicket: false, text: `No ball! Free hit coming up.` };
  }

  // Wicket chance (base ~4.8% per legal ball, tuned so avg team score ~165-195, ~6-8 wkts)
  const wktProb = Math.max(0.018, Math.min(0.14, (0.048 - diff * 0.022 + wktShift) * intentWktMult * (overIndex >= 16 ? 1.25 : 1.0)));
  if (Math.random() < wktProb) {
    const modes = ['c', 'c', 'b', 'lbw', 'run out', 'st'];
    const mode = modes[Math.floor(Math.random() * modes.length)];
    return { isLegal: true, type: 'W', runs: 0, extras: 0, isWicket: true, dismissalMode: mode };
  }

  // Run outcome probabilities (0, 1, 2, 3, 4, 6)
  const boost = (diff * 0.55 + runShift) * phaseAgg * intentRunMult;
  let w0 = Math.max(0.15, 0.34 - boost * 0.18);
  let w1 = 0.36;
  let w2 = 0.09 + Math.max(0, boost * 0.02);
  let w3 = 0.01;
  let w4 = Math.max(0.05, 0.12 + boost * 0.09);
  let w6 = Math.max(0.02, 0.06 + boost * 0.075);

  const sum = w0 + w1 + w2 + w3 + w4 + w6;
  const r = Math.random() * sum;
  let acc = w0;
  let runs = 0;
  if (r < acc) runs = 0;
  else if (r < (acc += w1)) runs = 1;
  else if (r < (acc += w2)) runs = 2;
  else if (r < (acc += w3)) runs = 3;
  else if (r < (acc += w4)) runs = 4;
  else runs = 6;

  return { isLegal: true, type: String(runs), runs, extras: 0, isWicket: false };
}

export function simulateFullInnings({ battingTeam, bowlingTeam, battingXI, bowlingXI, target = null, pitchType = 'BALANCED', impactSubIn = null }) {
  // Choose 5–6 best bowlers from bowlingXI
  const bowlerPool = [...bowlingXI]
    .sort((a, b) => Number(b.bowl_rating) - Number(a.bowl_rating))
    .slice(0, 6);
  const bowlerOvers = new Map(bowlerPool.map((b) => [b.id, { player: b, balls: 0, runs: 0, wickets: 0, dots: 0 }]));

  const battingStats = new Map();
  const ensureBat = (p) => {
    if (!battingStats.has(p.id)) {
      battingStats.set(p.id, {
        player_id: Number(p.id),
        name: p.name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: false,
        dismissal: 'not out',
      });
    }
    return battingStats.get(p.id);
  };

  let strikerIdx = 0;
  let nonStrikerIdx = 1;
  let nextIdx = 2;
  const line = [...battingXI];
  const maxWickets = Math.max(1, line.length - 1);
  ensureBat(line[0]);
  if (line[1]) ensureBat(line[1]);

  let totalRuns = 0;
  let totalWickets = 0;
  let totalExtras = 0;
  let legalBalls = 0;
  let lastBowlerId = null;
  const fow = [];
  const commentary = [];
  const fielders = bowlingXI.filter((p) => p.role !== 'WK');
  const wk = bowlingXI.find((p) => p.role === 'WK' || p.is_wk) || bowlingXI[0];

  while (legalBalls < 120 && totalWickets < maxWickets) {
    if (target != null && totalRuns >= target) break;

    const overIndex = Math.floor(legalBalls / 6);
    const eligibleBowlers = bowlerPool.filter((b) => {
      const st = bowlerOvers.get(b.id);
      return st.balls < 24 && b.id !== lastBowlerId;
    });
    const bowler = eligibleBowlers.length > 0
      ? eligibleBowlers[overIndex % eligibleBowlers.length]
      : bowlerPool.find((b) => bowlerOvers.get(b.id).balls < 24) || bowlerPool[0];
    const bSt = bowlerOvers.get(bowler.id);
    lastBowlerId = bowler.id;

    let overRuns = 0;
    let overWkts = 0;
    let ballsInOver = 0;

    while (ballsInOver < 6 && totalWickets < maxWickets) {
      if (target != null && totalRuns >= target) break;
      const striker = line[strikerIdx];
      const batRow = ensureBat(striker);
      const ballsLeft = 120 - legalBalls;
      const rrr = target != null && ballsLeft > 0 ? ((target - totalRuns) / ballsLeft) * 6 : 8.5;

      const ball = simulateSingleBall({
        batter: striker,
        bowler,
        overIndex,
        pitchType,
        chasing: target != null,
        rrr,
      });

      const ballLabel = `${overIndex}.${ballsInOver + 1}`;
      if (!ball.isLegal) {
        totalRuns += ball.runs;
        totalExtras += ball.extras;
        bSt.runs += ball.runs;
        overRuns += ball.runs;
        commentary.push({ ball: ballLabel, text: `${ball.type}: ${ball.text}`, type: 'EXTRA' });
        continue;
      }

      legalBalls++;
      ballsInOver++;
      batRow.balls++;
      bSt.balls++;

      if (ball.isWicket) {
        totalWickets++;
        overWkts++;
        batRow.out = true;
        if (ball.dismissalMode !== 'run out') bSt.wickets++;
        const f = fielders[Math.floor(Math.random() * fielders.length)] || bowler;
        if (ball.dismissalMode === 'c') {
          batRow.dismissal = `c ${f.name.split(' ').pop()} b ${bowler.name.split(' ').pop()}`;
        } else if (ball.dismissalMode === 'b') {
          batRow.dismissal = `b ${bowler.name.split(' ').pop()}`;
        } else if (ball.dismissalMode === 'lbw') {
          batRow.dismissal = `lbw b ${bowler.name.split(' ').pop()}`;
        } else if (ball.dismissalMode === 'st') {
          batRow.dismissal = `st ${wk.name.split(' ').pop()} b ${bowler.name.split(' ').pop()}`;
        } else {
          batRow.dismissal = `run out (${f.name.split(' ').pop()})`;
        }
        fow.push({ wicket: totalWickets, score: totalRuns, over: ballLabel, batter: striker.name });
        commentary.push({
          ball: ballLabel,
          text: `OUT! ${striker.name} ${batRow.dismissal} ${batRow.runs}(${batRow.balls})`,
          type: 'W',
          catcher_id: ball.dismissalMode === 'c' ? Number(f.id) : null,
        });

        if (nextIdx < line.length && totalWickets < maxWickets) {
          strikerIdx = nextIdx++;
          ensureBat(line[strikerIdx]);
        }
      } else {
        totalRuns += ball.runs;
        overRuns += ball.runs;
        batRow.runs += ball.runs;
        bSt.runs += ball.runs;
        if (ball.runs === 0) bSt.dots++;
        if (ball.runs === 4) batRow.fours++;
        if (ball.runs === 6) batRow.sixes++;

        if (ball.runs === 4 || ball.runs === 6) {
          commentary.push({
            ball: ballLabel,
            text: `${ball.runs === 6 ? 'SIX!' : 'FOUR!'} ${striker.name} smashes ${bowler.name} for ${ball.runs}`,
            type: String(ball.runs),
          });
        }
        if (ball.runs % 2 === 1) {
          const tmp = strikerIdx;
          strikerIdx = nonStrikerIdx;
          nonStrikerIdx = tmp;
        }
      }
    }

    // End of over strike swap
    const tmp = strikerIdx;
    strikerIdx = nonStrikerIdx;
    nonStrikerIdx = tmp;
    commentary.push({
      ball: `END ${overIndex + 1}`,
      text: `End of Over ${overIndex + 1}: ${battingTeam} ${totalRuns}/${totalWickets} (${overRuns} runs, ${overWkts} wkt)`,
      type: 'OVER',
    });
  }

  const batting = [...battingStats.values()];
  const didNotBat = line.filter((p) => !battingStats.has(p.id)).map((p) => p.name);
  const bowling = [...bowlerOvers.values()]
    .filter((b) => b.balls > 0)
    .map((b) => ({
      player_id: Number(b.player.id),
      name: b.player.name,
      balls: b.balls,
      overs: ballsToOversStr(b.balls),
      runs: b.runs,
      wickets: b.wickets,
      dots: b.dots,
      economy: b.balls > 0 ? Number(((b.runs / b.balls) * 6).toFixed(2)) : 0,
    }));

  // Track catches per fielder
  const catchesByPlayer = {};
  for (const c of commentary) {
    if (c.catcher_id) catchesByPlayer[c.catcher_id] = (catchesByPlayer[c.catcher_id] || 0) + 1;
  }

  return {
    team_code: battingTeam,
    runs: totalRuns,
    wickets: totalWickets,
    balls: legalBalls,
    overs: ballsToOversStr(legalBalls),
    extras: totalExtras,
    batting,
    did_not_bat: didNotBat,
    bowling,
    fow,
    catches: catchesByPlayer,
    commentary: commentary.slice(-80).reverse(),
  };
}

export function simulateFullMatch({ homeTeam, awayTeam, homeXI, awayXI, pitchType = 'BALANCED', homeImpact = null, awayImpact = null }) {
  const tossWinner = Math.random() < 0.5 ? homeTeam : awayTeam;
  const tossDecision = pitchType === 'FLAT' ? (Math.random() < 0.6 ? 'BOWL' : 'BAT') : (Math.random() < 0.5 ? 'BAT' : 'BOWL');
  const batFirst = tossDecision === 'BAT' ? tossWinner : tossWinner === homeTeam ? awayTeam : homeTeam;
  const bowlFirst = batFirst === homeTeam ? awayTeam : homeTeam;

  const teamXI = { [homeTeam]: homeXI, [awayTeam]: awayXI };
  const teamImp = { [homeTeam]: homeImpact, [awayTeam]: awayImpact };

  const inn1 = simulateFullInnings({
    battingTeam: batFirst,
    bowlingTeam: bowlFirst,
    battingXI: teamXI[batFirst],
    bowlingXI: teamXI[bowlFirst],
    target: null,
    pitchType,
    impactSubIn: teamImp[batFirst],
  });

  const inn2 = simulateFullInnings({
    battingTeam: bowlFirst,
    bowlingTeam: batFirst,
    battingXI: teamXI[bowlFirst],
    bowlingXI: teamXI[batFirst],
    target: inn1.runs + 1,
    pitchType,
    impactSubIn: teamImp[bowlFirst],
  });

  let winner = null;
  let resultSummary = '';
  if (inn2.runs > inn1.runs) {
    winner = bowlFirst;
    const wktsLeft = 10 - inn2.wickets;
    resultSummary = `${TEAM_MAP[winner]?.shortName || winner} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
  } else if (inn1.runs > inn2.runs) {
    winner = batFirst;
    const margin = inn1.runs - inn2.runs;
    resultSummary = `${TEAM_MAP[winner]?.shortName || winner} won by ${margin} run${margin === 1 ? '' : 's'}`;
  } else {
    winner = Math.random() < 0.5 ? homeTeam : awayTeam;
    resultSummary = `${TEAM_MAP[winner]?.shortName || winner} won via Super Over (Match Tied)`;
  }

  // Player of the Match via MVP formula
  const scores = new Map();
  const addScore = (pid, name, team, pts) => {
    const prev = scores.get(pid) || { player_id: pid, name, team_code: team, pts: 0 };
    prev.pts += pts;
    scores.set(pid, prev);
  };
  for (const inn of [inn1, inn2]) {
    const bowlingTeam = inn.team_code === homeTeam ? awayTeam : homeTeam;
    for (const b of inn.batting) {
      addScore(b.player_id, b.name, inn.team_code, b.runs + b.fours * 2 + b.sixes * 4 + (b.runs >= 50 ? 15 : 0));
    }
    for (const bw of inn.bowling) {
      addScore(bw.player_id, bw.name, bowlingTeam, bw.wickets * 25 + bw.dots * 1 + (bw.wickets >= 3 ? 15 : 0));
    }
  }
  const pom = [...scores.values()].sort((a, b) => b.pts - a.pts)[0] || null;

  const homeInn = inn1.team_code === homeTeam ? inn1 : inn2;
  const awayInn = inn1.team_code === awayTeam ? inn1 : inn2;

  return {
    toss_winner: tossWinner,
    toss_decision: tossDecision,
    winner_team: winner,
    result_summary: resultSummary,
    player_of_match: pom,
    home_runs: homeInn.runs,
    home_wickets: homeInn.wickets,
    home_balls: homeInn.balls,
    away_runs: awayInn.runs,
    away_wickets: awayInn.wickets,
    away_balls: awayInn.balls,
    scorecard_json: {
      innings: [inn1, inn2],
      toss_winner: tossWinner,
      toss_decision: tossDecision,
      player_of_match: pom,
      impact_subs: {
        [homeTeam]: homeImpact ? { id: homeImpact.id, name: homeImpact.name } : null,
        [awayTeam]: awayImpact ? { id: awayImpact.id, name: awayImpact.name } : null,
      },
    },
  };
}

export async function recordCompletedMatch(matchId, resultPayload) {
  const outcome = await withTx(async (client) => {
    const mRes = await client.query(
      `SELECT tm.*, t.room_id, t.id AS tid FROM tournament_matches tm
       JOIN tournaments t ON t.id = tm.tournament_id
       WHERE tm.id = $1 FOR UPDATE`,
      [matchId]
    );
    const match = mRes.rows[0];
    if (!match) throw new Error('Match not found');
    if (match.status === 'COMPLETED') {
      return { tournamentId: Number(match.tid), roomId: Number(match.room_id), alreadyDone: true };
    }

    await client.query(
      `UPDATE tournament_matches
       SET status = 'COMPLETED',
           winner_team = $2,
           result_summary = $3,
           home_runs = $4,
           home_wickets = $5,
           home_balls = $6,
           away_runs = $7,
           away_wickets = $8,
           away_balls = $9,
           scorecard_json = $10::jsonb
       WHERE id = $1`,
      [
        matchId,
        resultPayload.winner_team,
        resultPayload.result_summary,
        resultPayload.home_runs,
        resultPayload.home_wickets,
        resultPayload.home_balls,
        resultPayload.away_runs,
        resultPayload.away_wickets,
        resultPayload.away_balls,
        JSON.stringify(resultPayload.scorecard_json),
      ]
    );

    // Update tournament_player_stats AND dynamic performance-based rating growth!
    const tid = Number(match.tid);
    const innings = resultPayload.scorecard_json?.innings || [];
    const seenInMatch = new Set();
    const ratingUpgrades = [];

    for (const inn of innings) {
      const batTeam = inn.team_code;
      const bowlTeam = batTeam === match.home_team ? match.away_team : match.home_team;

      for (const b of inn.batting || []) {
        const pid = Number(b.player_id);
        const matchInc = seenInMatch.has(pid) ? 0 : 1;
        seenInMatch.add(pid);
        const mvpAdd = b.runs + b.fours * 2 + b.sixes * 4 + (b.runs >= 50 ? 15 : 0);

        // Dynamic Batting Rating Growth when player performs well!
        const sr = b.balls > 0 ? (b.runs / b.balls) * 100 : 0;
        let batBoost = 0;
        if (b.runs >= 100) batBoost = 4;
        else if (b.runs >= 75) batBoost = 3;
        else if (b.runs >= 50) batBoost = 2;
        else if (b.runs >= 30 && sr >= 130) batBoost = 1;

        if (batBoost > 0) {
          await client.query(
            `UPDATE room_rosters
             SET bonus_bat_rating = LEAST(25, bonus_bat_rating + $3)
             WHERE room_id = $1 AND player_id = $2`,
            [match.room_id, pid, batBoost]
          );
          ratingUpgrades.push({ player_id: pid, name: b.name, team_code: batTeam, area: 'BAT', delta: batBoost });
        }

        await client.query(
          `INSERT INTO tournament_player_stats
           (tournament_id, player_id, team_code, matches, runs, balls_faced, fours, sixes, highest_score, mvp_points, rating_boost)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           ON CONFLICT (tournament_id, player_id) DO UPDATE SET
             team_code = EXCLUDED.team_code,
             matches = tournament_player_stats.matches + EXCLUDED.matches,
             runs = tournament_player_stats.runs + EXCLUDED.runs,
             balls_faced = tournament_player_stats.balls_faced + EXCLUDED.balls_faced,
             fours = tournament_player_stats.fours + EXCLUDED.fours,
             sixes = tournament_player_stats.sixes + EXCLUDED.sixes,
             highest_score = GREATEST(tournament_player_stats.highest_score, EXCLUDED.highest_score),
             mvp_points = tournament_player_stats.mvp_points + EXCLUDED.mvp_points,
             rating_boost = tournament_player_stats.rating_boost + EXCLUDED.rating_boost`,
          [tid, pid, batTeam, matchInc, b.runs, b.balls, b.fours, b.sixes, b.runs, mvpAdd, batBoost]
        );
      }

      for (const bw of inn.bowling || []) {
        const pid = Number(bw.player_id);
        const matchInc = seenInMatch.has(pid) ? 0 : 1;
        seenInMatch.add(pid);
        const mvpAdd = bw.wickets * 25 + (bw.dots || 0) + (bw.wickets >= 3 ? 15 : 0);

        // Dynamic Bowling Rating Growth when player bowls well!
        const econ = bw.balls > 0 ? (bw.runs / bw.balls) * 6 : 9;
        let bowlBoost = 0;
        if (bw.wickets >= 5) bowlBoost = 4;
        else if (bw.wickets >= 4) bowlBoost = 3;
        else if (bw.wickets >= 3) bowlBoost = 2;
        else if (bw.wickets >= 2 || (bw.balls >= 18 && econ <= 6.5)) bowlBoost = 1;

        if (bowlBoost > 0) {
          await client.query(
            `UPDATE room_rosters
             SET bonus_bowl_rating = LEAST(25, bonus_bowl_rating + $3)
             WHERE room_id = $1 AND player_id = $2`,
            [match.room_id, pid, bowlBoost]
          );
          ratingUpgrades.push({ player_id: pid, name: bw.name, team_code: bowlTeam, area: 'BWL', delta: bowlBoost });
        }

        const prevRes = await client.query(
          `SELECT overs_bowled, best_bowling_wkts, best_bowling_runs FROM tournament_player_stats
           WHERE tournament_id = $1 AND player_id = $2`,
          [tid, pid]
        );
        const prev = prevRes.rows[0];
        const newOvers = oversDecimalAdd(prev?.overs_bowled || 0, bw.balls || 0);
        let bestW = prev ? Number(prev.best_bowling_wkts) : 0;
        let bestR = prev ? Number(prev.best_bowling_runs) : 999;
        if (bw.wickets > bestW || (bw.wickets === bestW && bw.runs < bestR)) {
          bestW = bw.wickets;
          bestR = bw.runs;
        }

        await client.query(
          `INSERT INTO tournament_player_stats
           (tournament_id, player_id, team_code, matches, wickets, overs_bowled, runs_conceded, best_bowling_wkts, best_bowling_runs, mvp_points, rating_boost)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           ON CONFLICT (tournament_id, player_id) DO UPDATE SET
             team_code = EXCLUDED.team_code,
             matches = tournament_player_stats.matches + EXCLUDED.matches,
             wickets = tournament_player_stats.wickets + EXCLUDED.wickets,
             overs_bowled = $6,
             runs_conceded = tournament_player_stats.runs_conceded + EXCLUDED.runs_conceded,
             best_bowling_wkts = $8,
             best_bowling_runs = $9,
             mvp_points = tournament_player_stats.mvp_points + EXCLUDED.mvp_points,
             rating_boost = tournament_player_stats.rating_boost + EXCLUDED.rating_boost`,
          [tid, pid, bowlTeam, matchInc, bw.wickets, newOvers, bw.runs, bestW, bestR, mvpAdd, bowlBoost]
        );
      }

      for (const [pidStr, count] of Object.entries(inn.catches || {})) {
        const pid = Number(pidStr);
        const cNum = Number(count);
        const fieldBoost = cNum >= 2 ? 1 : 0;
        if (fieldBoost > 0) {
          await client.query(
            `UPDATE room_rosters SET bonus_field_rating = LEAST(25, bonus_field_rating + $3) WHERE room_id = $1 AND player_id = $2`,
            [match.room_id, pid, fieldBoost]
          );
        }
        await client.query(
          `UPDATE tournament_player_stats SET catches = catches + $3, mvp_points = mvp_points + ($3 * 8), rating_boost = rating_boost + $4
           WHERE tournament_id = $1 AND player_id = $2`,
          [tid, pid, cNum, fieldBoost]
        );
      }
    }

    if (ratingUpgrades.length > 0) {
      await client.query(
        `UPDATE tournament_matches
         SET scorecard_json = jsonb_set(COALESCE(scorecard_json, '{}'::jsonb), '{rating_upgrades}', $2::jsonb)
         WHERE id = $1`,
        [matchId, JSON.stringify(ratingUpgrades)]
      );
    }

    // Progress league -> playoffs -> completed
    await advanceTournamentBracketTx(client, tid);

    const roomRes = await client.query(`SELECT room_code FROM auction_rooms WHERE id = $1`, [match.room_id]);
    return {
      tournamentId: tid,
      roomId: Number(match.room_id),
      roomCode: roomRes.rows[0]?.room_code,
      alreadyDone: false,
    };
  });

  if (outcome.roomCode) {
    emitRoomEvent(outcome.roomCode, 'tournament:match_completed', {
      match_id: Number(matchId),
      tournament_id: outcome.tournamentId,
    });
  }
  return getTournamentOverview(outcome.tournamentId);
}

async function advanceTournamentBracketTx(client, tournamentId) {
  const mRes = await client.query(
    `SELECT * FROM tournament_matches WHERE tournament_id = $1 ORDER BY match_no ASC`,
    [tournamentId]
  );
  const matches = mRes.rows;
  const league = matches.filter((m) => m.stage === 'LEAGUE');
  const nextLeague = league.find((m) => m.status !== 'COMPLETED');

  if (nextLeague) {
    await client.query(`UPDATE tournaments SET current_match_no = $2 WHERE id = $1`, [
      tournamentId,
      nextLeague.match_no,
    ]);
    return;
  }

  // All league matches completed — create Q1 & Eliminator if missing
  const standings = computeStandings(matches);
  const q1 = matches.find((m) => m.stage === 'QUALIFIER_1');
  const elim = matches.find((m) => m.stage === 'ELIMINATOR');
  const q2 = matches.find((m) => m.stage === 'QUALIFIER_2');
  const fin = matches.find((m) => m.stage === 'FINAL');
  const baseNo = league.length;

  if (!q1 && standings.length >= 4) {
    await client.query(
      `INSERT INTO tournament_matches (tournament_id, match_no, stage, home_team, away_team, venue, pitch_type, status)
       VALUES ($1,$2,'QUALIFIER_1',$3,$4,$5,$6,'SCHEDULED')`,
      [tournamentId, baseNo + 1, standings[0].team_code, standings[1].team_code, PLAYOFF_VENUES.QUALIFIER_1.venue, PLAYOFF_VENUES.QUALIFIER_1.pitchType]
    );
    await client.query(
      `INSERT INTO tournament_matches (tournament_id, match_no, stage, home_team, away_team, venue, pitch_type, status)
       VALUES ($1,$2,'ELIMINATOR',$3,$4,$5,$6,'SCHEDULED')`,
      [tournamentId, baseNo + 2, standings[2].team_code, standings[3].team_code, PLAYOFF_VENUES.ELIMINATOR.venue, PLAYOFF_VENUES.ELIMINATOR.pitchType]
    );
    await client.query(`UPDATE tournaments SET status = 'PLAYOFFS', current_match_no = $2 WHERE id = $1`, [tournamentId, baseNo + 1]);
    return;
  }

  if (q1?.status === 'COMPLETED' && elim?.status === 'COMPLETED' && !q2) {
    const q1Loser = q1.winner_team === q1.home_team ? q1.away_team : q1.home_team;
    await client.query(
      `INSERT INTO tournament_matches (tournament_id, match_no, stage, home_team, away_team, venue, pitch_type, status)
       VALUES ($1,$2,'QUALIFIER_2',$3,$4,$5,$6,'SCHEDULED')`,
      [tournamentId, baseNo + 3, q1Loser, elim.winner_team, PLAYOFF_VENUES.QUALIFIER_2.venue, PLAYOFF_VENUES.QUALIFIER_2.pitchType]
    );
    await client.query(`UPDATE tournaments SET current_match_no = $2 WHERE id = $1`, [tournamentId, baseNo + 3]);
    return;
  }

  if (q1?.status === 'COMPLETED' && q2?.status === 'COMPLETED' && !fin) {
    await client.query(
      `INSERT INTO tournament_matches (tournament_id, match_no, stage, home_team, away_team, venue, pitch_type, status)
       VALUES ($1,$2,'FINAL',$3,$4,$5,$6,'SCHEDULED')`,
      [tournamentId, baseNo + 4, q1.winner_team, q2.winner_team, PLAYOFF_VENUES.FINAL.venue, PLAYOFF_VENUES.FINAL.pitchType]
    );
    await client.query(`UPDATE tournaments SET current_match_no = $2 WHERE id = $1`, [tournamentId, baseNo + 4]);
    return;
  }

  if (fin?.status === 'COMPLETED') {
    await client.query(
      `UPDATE tournaments SET status = 'COMPLETED', champion_team = $2 WHERE id = $1`,
      [tournamentId, fin.winner_team]
    );
  } else {
    const nextP = matches.find((m) => m.status !== 'COMPLETED');
    if (nextP) {
      await client.query(`UPDATE tournaments SET current_match_no = $2 WHERE id = $1`, [tournamentId, nextP.match_no]);
    }
  }
}

export async function simulateMatchById(matchId) {
  const mRes = await query(
    `SELECT tm.*, t.room_id, t.id AS tid FROM tournament_matches tm
     JOIN tournaments t ON t.id = tm.tournament_id
     WHERE tm.id = $1`,
    [matchId]
  );
  const match = mRes.rows[0];
  if (!match) throw new Error('Match not found');
  if (match.status === 'COMPLETED') return getTournamentOverview(Number(match.tid));

  const rosterRes = await query(
    `SELECT rr.*, p.name, p.nationality_type, p.auction_set,
            LEAST(99, p.bat_rating + rr.bonus_bat_rating) AS bat_rating,
            LEAST(99, p.bowl_rating + rr.bonus_bowl_rating) AS bowl_rating,
            LEAST(99, p.field_rating + rr.bonus_field_rating) AS field_rating,
            p.batting_style, p.bowling_style, p.age
     FROM room_rosters rr JOIN players p ON p.id = rr.player_id
     WHERE rr.room_id = $1 AND rr.team_code = ANY($2::text[])
     ORDER BY rr.batting_order ASC NULLS LAST, (p.bat_rating + p.bowl_rating + rr.bonus_bat_rating + rr.bonus_bowl_rating) DESC`,
    [match.room_id, [match.home_team, match.away_team]]
  );

  const prep = (teamCode) => {
    const squad = rosterRes.rows
      .filter((r) => r.team_code === teamCode)
      .map((r) => ({ ...r, id: Number(r.player_id), role: getRoleFromSet(r.auction_set) }));
    let xi = squad.filter((p) => p.is_in_playing_xi);
    if (xi.length < Math.min(11, squad.length)) {
      const plan = autoPickTeamLineup(squad, 4);
      xi = plan.xiIds.map((id) => squad.find((p) => p.id === id)).filter(Boolean);
    }
    return { xi, impact: null };
  };

  const homePrep = prep(match.home_team);
  const awayPrep = prep(match.away_team);

  const sim = simulateFullMatch({
    homeTeam: match.home_team,
    awayTeam: match.away_team,
    homeXI: homePrep.xi,
    awayXI: awayPrep.xi,
    pitchType: match.pitch_type,
    homeImpact: homePrep.impact,
    awayImpact: awayPrep.impact,
  });

  return recordCompletedMatch(matchId, sim);
}

export async function getTournamentOverview(tournamentId) {
  const tRes = await query(`SELECT * FROM tournaments WHERE id = $1`, [tournamentId]);
  const t = tRes.rows[0];
  if (!t) return null;

  const [matchesRes, statsRes, franchisesRes] = await Promise.all([
    query(`SELECT * FROM tournament_matches WHERE tournament_id = $1 ORDER BY match_no ASC`, [tournamentId]),
    query(
      `SELECT s.*, p.name, p.nationality_type, p.auction_set, p.bat_rating, p.bowl_rating, p.field_rating
       FROM tournament_player_stats s
       JOIN players p ON p.id = s.player_id
       WHERE s.tournament_id = $1`,
      [tournamentId]
    ),
    query(`SELECT * FROM room_franchises WHERE room_id = $1`, [t.room_id]),
  ]);

  const matches = matchesRes.rows.map((m) => ({
    ...m,
    id: Number(m.id),
    tournament_id: Number(m.tournament_id),
    match_no: Number(m.match_no),
    home_runs: Number(m.home_runs || 0),
    home_wickets: Number(m.home_wickets || 0),
    home_balls: Number(m.home_balls || 0),
    away_runs: Number(m.away_runs || 0),
    away_wickets: Number(m.away_wickets || 0),
    away_balls: Number(m.away_balls || 0),
  }));

  const standings = computeStandings(matches, franchisesRes.rows);
  const stats = statsRes.rows.map((s) => ({
    ...s,
    player_id: Number(s.player_id),
    matches: Number(s.matches),
    runs: Number(s.runs),
    balls_faced: Number(s.balls_faced),
    fours: Number(s.fours),
    sixes: Number(s.sixes),
    highest_score: Number(s.highest_score),
    wickets: Number(s.wickets),
    overs_bowled: Number(s.overs_bowled),
    runs_conceded: Number(s.runs_conceded),
    best_bowling_wkts: Number(s.best_bowling_wkts),
    best_bowling_runs: Number(s.best_bowling_runs),
    catches: Number(s.catches),
    mvp_points: Number(s.mvp_points),
    rating_boost: Number(s.rating_boost || 0),
  }));

  const orangeCap = [...stats].filter((s) => s.runs > 0).sort((a, b) => b.runs - a.runs || a.balls_faced - b.balls_faced).slice(0, 10);
  const purpleCap = [...stats].filter((s) => s.wickets > 0).sort((a, b) => b.wickets - a.wickets || a.runs_conceded - b.runs_conceded).slice(0, 10);
  const mvp = [...stats].sort((a, b) => b.mvp_points - a.mvp_points).slice(0, 10);
  const mostSixes = [...stats].filter((s) => s.sixes > 0).sort((a, b) => b.sixes - a.sixes).slice(0, 10);
  const highestScore = [...stats].sort((a, b) => b.highest_score - a.highest_score)[0] || null;
  const bestBowling = [...stats].filter((s) => s.best_bowling_wkts > 0).sort((a, b) => b.best_bowling_wkts - a.best_bowling_wkts || a.best_bowling_runs - b.best_bowling_runs)[0] || null;

  return {
    id: Number(t.id),
    room_id: Number(t.room_id),
    mode: t.mode,
    status: t.status,
    current_match_no: Number(t.current_match_no),
    champion_team: t.champion_team || null,
    standings,
    matches,
    leaderboards: {
      orange_cap: orangeCap,
      purple_cap: purpleCap,
      mvp,
      most_sixes: mostSixes,
      highest_score: highestScore,
      best_bowling: bestBowling,
    },
  };
}
