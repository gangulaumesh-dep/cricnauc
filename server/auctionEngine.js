import { query, withTx } from './db.js';
import {
  AUCTION_SETS,
  getBidIncrement,
  getRoleFromSet,
  overallRating,
} from './constants.js';
import { getRoomById, getRoomSnapshot } from './roomService.js';

// Per-room in-memory timers (authoritative state always lives in PostgreSQL)
const roomTimers = new Map();
const roomAiTimers = new Map();
const roomPassedTeams = new Map(); // roomId -> Set(team_code) for current lot

let ioRef = null;

export function attachSocketIO(io) {
  ioRef = io;
}

export function emitRoomEvent(roomCode, event, payload) {
  if (!ioRef) return;
  ioRef.to(`room:${roomCode.toUpperCase()}`).emit(event, payload);
}

export async function broadcastSnapshot(roomId, roomCode, extraEvent = null) {
  const snapshot = await getRoomSnapshot(roomId, { includePool: false });
  if (!snapshot) return null;
  const code = roomCode || snapshot.room_code;
  emitRoomEvent(code, 'room:snapshot', snapshot);
  if (extraEvent) {
    emitRoomEvent(code, extraEvent.name, extraEvent.payload);
  }
  return snapshot;
}

function clearTimers(roomId) {
  const t = roomTimers.get(roomId);
  if (t) {
    clearTimeout(t);
    roomTimers.delete(roomId);
  }
  const at = roomAiTimers.get(roomId);
  if (at) {
    clearTimeout(at);
    roomAiTimers.delete(roomId);
  }
}

export function buildAuctionOrder(players) {
  const setOrder = AUCTION_SETS;
  const grouped = new Map(setOrder.map((s) => [s.key, []]));
  for (const p of players) {
    const arr = grouped.get(p.auction_set);
    if (arr) arr.push(p);
  }
  const orderedIds = [];
  const setsMeta = [];
  const shortMap = {
    INDIAN_BATSMEN: 'IND BAT',
    OVERSEAS_BATSMEN: 'OS BAT',
    INDIAN_WK: 'IND WK',
    OVERSEAS_WK: 'OS WK',
    INDIAN_ALLROUNDERS: 'IND AR',
    OVERSEAS_ALLROUNDERS: 'OS AR',
    INDIAN_FAST: 'IND FAST',
    OVERSEAS_FAST: 'OS FAST',
    INDIAN_SPIN: 'IND SPIN',
    OVERSEAS_SPIN: 'OS SPIN',
  };

  for (const sMeta of setOrder) {
    const arr = grouped.get(sMeta.key) || [];
    if (arr.length === 0) continue;

    // TRUE Fisher-Yates random shuffle within every role pool
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }

    // Divide every pool cleanly into compact sets of 10–20 players max
    const numChunks = Math.max(1, Math.ceil(arr.length / 20));
    const chunkSize = Math.ceil(arr.length / numChunks);

    for (let c = 0; c < numChunks; c++) {
      const slice = arr.slice(c * chunkSize, (c + 1) * chunkSize);
      if (slice.length === 0) continue;
      // Extra shuffle inside each 10–20 player set so order is always unpredictable
      for (let i = slice.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [slice[i], slice[j]] = [slice[j], slice[i]];
      }
      const start = orderedIds.length;
      for (const p of slice) orderedIds.push(Number(p.id));
      const end = orderedIds.length - 1;
      const suffix = numChunks > 1 ? ` • Set ${c + 1}` : '';
      const shortSuffix = numChunks > 1 ? ` ${c + 1}` : '';
      setsMeta.push({
        key: numChunks > 1 ? `${sMeta.key}_${c + 1}` : sMeta.key,
        role_set: sMeta.key,
        label: `${sMeta.label}${suffix}`,
        short: `${shortMap[sMeta.key] || sMeta.key}${shortSuffix}`,
        role: sMeta.role,
        nationality: sMeta.nationality,
        start,
        end,
        count: slice.length,
      });
    }
  }
  return { orderedIds, setsMeta };
}

export async function startAuctionForRoom(roomId) {
  const room = await getRoomById(roomId);
  if (!room) throw new Error('Room not found');
  if (room.status !== 'LOBBY') throw new Error('Auction has already started');

  const pools =
    room.pool_type === 'MIXED'
      ? ['CLASSIC_IPL_2027', 'LEGENDS']
      : [room.pool_type];

  const playersRes = await query(
    `SELECT * FROM players WHERE pool_category = ANY($1::text[])`,
    [pools]
  );
  if (playersRes.rows.length === 0) {
    throw new Error('No players found in database. Please run npm run db:seed.');
  }

  const { orderedIds, setsMeta } = buildAuctionOrder(playersRes.rows);
  const firstPlayerId = orderedIds[0];
  const firstSetMeta = setsMeta[0] || null;
  const firstPlayer = playersRes.rows.find((p) => Number(p.id) === firstPlayerId);
  const timerSeconds = Number(room.timer_seconds || 12);
  const expiresAt = new Date(Date.now() + timerSeconds * 1000);

  await query(
    `UPDATE auction_rooms
     SET status = 'LIVE',
         auction_order = $2::jsonb,
         auction_sets_meta = $3::jsonb,
         auction_cursor = 0,
         current_player_id = $4,
         current_set = $5,
         current_bid_amount = 0,
         current_bid_team = NULL,
         timer_expires_at = $6,
         paused_remaining_ms = NULL,
         unsold_player_ids = '[]'::jsonb,
         updated_at = NOW()
     WHERE id = $1`,
    [
      roomId,
      JSON.stringify(orderedIds),
      JSON.stringify(setsMeta),
      firstPlayerId,
      firstSetMeta?.key || firstPlayer.auction_set,
      expiresAt,
    ]
  );

  roomPassedTeams.set(roomId, new Set());
  scheduleLotTimer(roomId, room.room_code, timerSeconds * 1000);
  scheduleAiDecision(roomId, room.room_code);

  return broadcastSnapshot(roomId, room.room_code, {
    name: 'auction:started',
    payload: { set: firstPlayer.auction_set, player: firstPlayer.name },
  });
}

function scheduleLotTimer(roomId, roomCode, delayMs) {
  const existing = roomTimers.get(roomId);
  if (existing) clearTimeout(existing);

  const safeDelay = Math.max(400, delayMs);
  const timer = setTimeout(() => {
    finalizeCurrentLot(roomId, roomCode).catch((err) => {
      console.error(`[auction] finalize error room=${roomId}:`, err.message);
    });
  }, safeDelay);
  roomTimers.set(roomId, timer);
}

function scheduleAiDecision(roomId, roomCode, delayMs = null) {
  const existing = roomAiTimers.get(roomId);
  if (existing) clearTimeout(existing);

  const ms = delayMs ?? 900 + Math.floor(Math.random() * 1400);
  const timer = setTimeout(() => {
    runAiBidStep(roomId, roomCode).catch((err) => {
      console.error(`[auction] AI bid error room=${roomId}:`, err.message);
    });
  }, ms);
  roomAiTimers.set(roomId, timer);
}

function computeTeamEligibility(franchise, squad, player, room, nextBid) {
  if (squad.length >= Number(room.max_squad_size)) return { ok: false, reason: 'Squad is full' };
  const osCount = squad.filter((p) => p.nationality_type === 'OVERSEAS').length;
  if (player.nationality_type === 'OVERSEAS' && osCount >= Number(room.max_overseas_squad)) {
    return { ok: false, reason: 'Overseas squad cap reached' };
  }
  // Leave minimum reserve for remaining required slots (18-player minimum target)
  const slotsLeftAfter = Math.max(0, 18 - (squad.length + 1));
  const reserve = slotsLeftAfter * 25;
  if (Number(franchise.remaining_purse) < nextBid) {
    return { ok: false, reason: 'Insufficient purse' };
  }
  if (Number(franchise.remaining_purse) - nextBid < reserve && Number(franchise.remaining_purse) >= nextBid) {
    // Allow human bids up to actual remaining purse; AI respects reserve tightly
    return { ok: true, tight: true, reserve };
  }
  return { ok: true, tight: false, reserve };
}

function computeAiValuation(franchise, squad, player, room) {
  const role = getRoleFromSet(player.auction_set);
  const rating = overallRating(player);
  const maxSquad = Number(room.max_squad_size);
  const slotsLeft = Math.max(1, maxSquad - squad.length);
  const purse = Number(franchise.remaining_purse);
  const osCount = squad.filter((p) => p.nationality_type === 'OVERSEAS').length;

  if (squad.length >= maxSquad) return 0;
  if (player.nationality_type === 'OVERSEAS' && osCount >= Number(room.max_overseas_squad)) return 0;

  // Count roles currently owned
  const counts = { BAT: 0, WK: 0, AR: 0, FAST: 0, SPIN: 0 };
  for (const p of squad) {
    const r = getRoleFromSet(p.auction_set);
    counts[r] = (counts[r] || 0) + 1;
  }

  const targetCounts = { BAT: 5, WK: 2, AR: 4, FAST: 4, SPIN: 3 };
  const deficit = (targetCounts[role] || 3) - (counts[role] || 0);

  // Base market value curve from rating (in Lakhs)
  let baseVal = player.base_price;
  if (rating >= 94) baseVal = 1750;
  else if (rating >= 91) baseVal = 1350;
  else if (rating >= 88) baseVal = 950;
  else if (rating >= 85) baseVal = 650;
  else if (rating >= 82) baseVal = 400;
  else if (rating >= 79) baseVal = 240;
  else if (rating >= 76) baseVal = 140;
  else baseVal = Math.max(player.base_price, 80);

  // Need multiplier
  let mult = 1.0;
  if (deficit >= 3) mult = 1.25;
  else if (deficit === 2) mult = 1.12;
  else if (deficit <= 0) mult = 0.62;

  // Team personality noise (seeded deterministically per team + player)
  const seed = (franchise.team_code.charCodeAt(0) * 31 + Number(player.id) * 17) % 100;
  const jitter = 0.85 + (seed / 100) * 0.35;

  // Budget cap per slot so AI doesn't blow everything early
  const minReserve = Math.max(0, (Math.min(18, maxSquad) - squad.length - 1) * 35);
  const spendable = Math.max(0, purse - minReserve);
  const avgPerSlot = spendable / slotsLeft;
  const maxAllowed = Math.min(spendable, Math.max(baseVal * 1.15, avgPerSlot * (rating >= 90 ? 2.6 : 1.7)));

  const valuation = Math.round((baseVal * mult * jitter) / 25) * 25;
  return Math.min(valuation, Math.floor(maxAllowed));
}

async function runAiBidStep(roomId, roomCode) {
  const room = await getRoomById(roomId);
  if (!room || room.status !== 'LIVE' || !room.current_player_id) return;

  const snapshot = await getRoomSnapshot(roomId, { includePool: false });
  if (!snapshot || !snapshot.current_player) return;
  const player = snapshot.current_player;
  const nextBid = snapshot.next_bid_amount;
  const leadingTeam = snapshot.current_bid_team;
  const passed = roomPassedTeams.get(roomId) || new Set();

  // Only AI teams that aren't currently leading and haven't passed
  const candidates = [];
  for (const f of snapshot.franchises) {
    if (!f.is_ai) continue;
    if (f.team_code === leadingTeam) continue;
    if (passed.has(f.team_code)) continue;
    const elig = computeTeamEligibility(f, f.squad, player, snapshot, nextBid);
    if (!elig.ok || elig.tight) continue;
    const maxVal = computeAiValuation(f, f.squad, player, snapshot);
    if (maxVal >= nextBid) {
      candidates.push({ franchise: f, maxVal, margin: maxVal - nextBid });
    }
  }

  if (candidates.length === 0) return;

  // Weighted pick favoring highest margin
  candidates.sort((a, b) => b.margin - a.margin);
  const pickPool = candidates.slice(0, Math.min(3, candidates.length));
  const chosen = pickPool[Math.floor(Math.random() * pickPool.length)];

  // Don't bid instantaneously if timer is almost fresh—makes drama feel authentic
  await placeBid(roomId, chosen.franchise.team_code, null, { isAi: true });
}

export async function runServerlessTickIfNeeded(room) {
  if (!room || room.status !== 'LIVE' || !room.current_player_id) return;
  const expiresMs = room.timer_expires_at ? new Date(room.timer_expires_at).getTime() : 0;
  const now = Date.now();
  if (expiresMs > 0 && now >= expiresMs) {
    await finalizeCurrentLot(Number(room.id), room.room_code).catch(() => {});
    return;
  }
  // Optional AI step when running on serverless platforms (Vercel) where background timers don't persist
  if (process.env.VERCEL && room.updated_at) {
    const elapsedSinceUpdate = now - new Date(room.updated_at).getTime();
    if (elapsedSinceUpdate > 2400 && expiresMs - now > 1500) {
      await runAiBidStep(Number(room.id), room.room_code).catch(() => {});
    }
  }
}

export async function placeBid(roomId, teamCode, actorUserId, { isAi = false } = {}) {
  const result = await withTx(async (client) => {
    const roomRes = await client.query(
      `SELECT * FROM auction_rooms WHERE id = $1 FOR UPDATE`,
      [roomId]
    );
    const room = roomRes.rows[0];
    if (!room) throw new Error('Room not found');
    if (room.status !== 'LIVE') throw new Error('Auction is not currently live');
    if (!room.current_player_id) throw new Error('No active player on the block');

    const franRes = await client.query(
      `SELECT * FROM room_franchises WHERE room_id = $1 AND team_code = $2 FOR UPDATE`,
      [roomId, teamCode]
    );
    const franchise = franRes.rows[0];
    if (!franchise) throw new Error('Franchise not found in this room');
    if (!isAi && Number(franchise.director_user_id) !== Number(actorUserId)) {
      throw new Error('You can only bid for your assigned franchise');
    }
    if (room.current_bid_team === teamCode) {
      throw new Error('Your team already holds the highest bid');
    }

    const playerRes = await client.query(`SELECT * FROM players WHERE id = $1`, [room.current_player_id]);
    const player = playerRes.rows[0];
    if (!player) throw new Error('Current player missing');

    const squadRes = await client.query(
      `SELECT p.nationality_type FROM room_rosters rr JOIN players p ON p.id = rr.player_id WHERE rr.room_id = $1 AND rr.team_code = $2`,
      [roomId, teamCode]
    );
    const squad = squadRes.rows;

    const currentBid = Number(room.current_bid_amount || 0);
    const nextBid = room.current_bid_team
      ? currentBid + getBidIncrement(currentBid)
      : Number(player.base_price);

    const elig = computeTeamEligibility(franchise, squad, player, room, nextBid);
    if (!elig.ok) throw new Error(elig.reason);

    const timerSeconds = Number(room.timer_seconds || 12);
    const expiresAt = new Date(Date.now() + timerSeconds * 1000);

    await client.query(
      `INSERT INTO auction_bids (room_id, player_id, team_code, bid_amount)
       VALUES ($1, $2, $3, $4)`,
      [roomId, player.id, teamCode, nextBid]
    );

    await client.query(
      `UPDATE auction_rooms
       SET current_bid_amount = $2,
           current_bid_team = $3,
           timer_expires_at = $4,
           updated_at = NOW()
       WHERE id = $1`,
      [roomId, nextBid, teamCode, expiresAt]
    );

    return {
      roomCode: room.room_code,
      playerId: Number(player.id),
      playerName: player.name,
      teamCode,
      bidAmount: nextBid,
      timerSeconds,
    };
  });

  scheduleLotTimer(roomId, result.roomCode, result.timerSeconds * 1000);
  scheduleAiDecision(roomId, result.roomCode, 1100 + Math.floor(Math.random() * 1400));

  return broadcastSnapshot(roomId, result.roomCode, {
    name: 'auction:bid',
    payload: {
      team_code: result.teamCode,
      bid_amount: result.bidAmount,
      player_name: result.playerName,
    },
  });
}

export async function markTeamPass(roomId, teamCode) {
  let set = roomPassedTeams.get(roomId);
  if (!set) {
    set = new Set();
    roomPassedTeams.set(roomId, set);
  }
  set.add(teamCode);
  const room = await getRoomById(roomId);
  if (room && room.status === 'LIVE') {
    emitRoomEvent(room.room_code, 'auction:pass', { team_code: teamCode });
    // If all human teams passed and no one can counter, let AI wrap faster
    scheduleAiDecision(roomId, room.room_code, 450);
  }
}

export async function finalizeCurrentLot(roomId, roomCodeArg = null, { forceUnsold = false } = {}) {
  clearTimers(roomId);

  const outcome = await withTx(async (client) => {
    const roomRes = await client.query(
      `SELECT * FROM auction_rooms WHERE id = $1 FOR UPDATE`,
      [roomId]
    );
    const room = roomRes.rows[0];
    if (!room || !room.current_player_id) return null;
    if (!forceUnsold && room.status !== 'LIVE') return null;

    const playerRes = await client.query(`SELECT * FROM players WHERE id = $1`, [room.current_player_id]);
    const player = playerRes.rows[0];
    const order = Array.isArray(room.auction_order) ? room.auction_order.map(Number) : [];
    const unsoldIds = Array.isArray(room.unsold_player_ids) ? room.unsold_player_ids.map(Number) : [];
    let hammerEvent = null;

    if (!forceUnsold && room.current_bid_team && Number(room.current_bid_amount) > 0) {
      const winner = room.current_bid_team;
      const price = Number(room.current_bid_amount);

      await client.query(
        `INSERT INTO room_rosters (room_id, team_code, player_id, sold_price, acquired_via)
         VALUES ($1, $2, $3, $4, 'AUCTION')
         ON CONFLICT (room_id, player_id) DO NOTHING`,
        [roomId, winner, player.id, price]
      );
      await client.query(
        `UPDATE room_franchises SET remaining_purse = remaining_purse - $3 WHERE room_id = $1 AND team_code = $2`,
        [roomId, winner, price]
      );
      hammerEvent = {
        type: 'SOLD',
        player_id: Number(player.id),
        player_name: player.name,
        auction_set: player.auction_set,
        team_code: winner,
        price,
      };
    } else {
      if (!unsoldIds.includes(Number(player.id))) unsoldIds.push(Number(player.id));
      hammerEvent = {
        type: 'UNSOLD',
        player_id: Number(player.id),
        player_name: player.name,
        auction_set: player.auction_set,
        team_code: null,
        price: Number(player.base_price),
      };
    }

    // Check if ALL 10 squads are completely full
    const fullCheckRes = await client.query(
      `SELECT COUNT(*)::int AS cnt FROM room_rosters WHERE room_id = $1`,
      [roomId]
    );
    const totalBought = fullCheckRes.rows[0].cnt;
    const maxTotal = 10 * Number(room.max_squad_size);

    const nextCursor = Number(room.auction_cursor) + 1;
    if (nextCursor >= order.length || totalBought >= maxTotal) {
      await client.query(
        `UPDATE auction_rooms
         SET status = 'TRADING',
             current_player_id = NULL,
             current_set = NULL,
             current_bid_amount = 0,
             current_bid_team = NULL,
             timer_expires_at = NULL,
             paused_remaining_ms = NULL,
             auction_cursor = $2,
             unsold_player_ids = $3::jsonb,
             updated_at = NOW()
         WHERE id = $1`,
        [roomId, nextCursor, JSON.stringify(unsoldIds)]
      );
      return { roomCode: room.room_code, hammerEvent, ended: true, nextTimerMs: 0 };
    }

    const nextPlayerId = order[nextCursor];
    const nextPlayerRes = await client.query(`SELECT * FROM players WHERE id = $1`, [nextPlayerId]);
    const nextPlayer = nextPlayerRes.rows[0];
    const setsMeta = Array.isArray(room.auction_sets_meta) ? room.auction_sets_meta : [];
    const activeMeta = setsMeta.find((s) => nextCursor >= s.start && nextCursor <= s.end);
    const timerSeconds = Number(room.timer_seconds || 12);
    const pauseGapMs = 1900; // Brief dramatic pause for gavel overlay
    const expiresAt = new Date(Date.now() + timerSeconds * 1000 + pauseGapMs);

    await client.query(
      `UPDATE auction_rooms
       SET status = 'LIVE',
           auction_cursor = $2,
           current_player_id = $3,
           current_set = $4,
           current_bid_amount = 0,
           current_bid_team = NULL,
           timer_expires_at = $5,
           paused_remaining_ms = NULL,
           unsold_player_ids = $6::jsonb,
           updated_at = NOW()
       WHERE id = $1`,
      [roomId, nextCursor, nextPlayerId, activeMeta?.key || nextPlayer.auction_set, expiresAt, JSON.stringify(unsoldIds)]
    );

    return {
      roomCode: room.room_code,
      hammerEvent,
      ended: false,
      nextTimerMs: timerSeconds * 1000 + pauseGapMs,
    };
  });

  if (!outcome) return null;
  roomPassedTeams.set(roomId, new Set());

  const code = roomCodeArg || outcome.roomCode;
  if (!outcome.ended) {
    scheduleLotTimer(roomId, code, outcome.nextTimerMs);
    scheduleAiDecision(roomId, code, 2400 + Math.floor(Math.random() * 1200));
  }

  return broadcastSnapshot(roomId, code, {
    name: 'auction:hammer',
    payload: outcome.hammerEvent,
  });
}

export async function pauseAuction(roomId) {
  clearTimers(roomId);
  const room = await getRoomById(roomId);
  if (!room || room.status !== 'LIVE') throw new Error('Auction is not live');

  const remainingMs = room.timer_expires_at
    ? Math.max(2000, new Date(room.timer_expires_at).getTime() - Date.now())
    : Number(room.timer_seconds || 12) * 1000;

  await query(
    `UPDATE auction_rooms
     SET status = 'PAUSED',
         paused_remaining_ms = $2,
         timer_expires_at = NULL,
         updated_at = NOW()
     WHERE id = $1`,
    [roomId, remainingMs]
  );

  return broadcastSnapshot(roomId, room.room_code, {
    name: 'auction:paused',
    payload: { remaining_ms: remainingMs },
  });
}

export async function resumeAuction(roomId) {
  const room = await getRoomById(roomId);
  if (!room || room.status !== 'PAUSED') throw new Error('Auction is not paused');

  const remainingMs = Math.max(3000, Number(room.paused_remaining_ms || room.timer_seconds * 1000));
  const expiresAt = new Date(Date.now() + remainingMs);

  await query(
    `UPDATE auction_rooms
     SET status = 'LIVE',
         timer_expires_at = $2,
         paused_remaining_ms = NULL,
         updated_at = NOW()
     WHERE id = $1`,
    [roomId, expiresAt]
  );

  scheduleLotTimer(roomId, room.room_code, remainingMs);
  scheduleAiDecision(roomId, room.room_code, 900);

  return broadcastSnapshot(roomId, room.room_code, {
    name: 'auction:resumed',
    payload: { expires_at: expiresAt.toISOString() },
  });
}

export async function skipCurrentPlayer(roomId) {
  return finalizeCurrentLot(roomId, null, { forceUnsold: true });
}

export async function skipCurrentSet(roomId) {
  clearTimers(roomId);
  const outcome = await withTx(async (client) => {
    const roomRes = await client.query(`SELECT * FROM auction_rooms WHERE id = $1 FOR UPDATE`, [roomId]);
    const room = roomRes.rows[0];
    if (!room || !['LIVE', 'PAUSED'].includes(room.status)) {
      throw new Error('Auction must be active to skip a set');
    }
    const order = Array.isArray(room.auction_order) ? room.auction_order.map(Number) : [];
    const setsMeta = Array.isArray(room.auction_sets_meta) ? room.auction_sets_meta : [];
    const unsoldIds = Array.isArray(room.unsold_player_ids) ? room.unsold_player_ids.map(Number) : [];
    const currentSet = room.current_set;
    const cursor = Number(room.auction_cursor || 0);

    let nextIdx = cursor;
    let nextSetKey = null;

    if (setsMeta.length > 0) {
      const curMetaIdx = setsMeta.findIndex((s) => cursor >= s.start && cursor <= s.end);
      const curMeta = curMetaIdx >= 0 ? setsMeta[curMetaIdx] : null;
      if (curMeta) {
        for (let i = cursor; i <= curMeta.end && i < order.length; i++) {
          if (!unsoldIds.includes(order[i])) unsoldIds.push(order[i]);
        }
        nextIdx = curMeta.end + 1;
        nextSetKey = setsMeta[curMetaIdx + 1]?.key || null;
      } else {
        nextIdx = order.length;
      }
    } else {
      const remainingIds = order.slice(cursor);
      const playersRes = await client.query(
        `SELECT id, auction_set FROM players WHERE id = ANY($1::bigint[])`,
        [remainingIds]
      );
      const setMap = new Map(playersRes.rows.map((p) => [Number(p.id), p.auction_set]));
      while (nextIdx < order.length && setMap.get(order[nextIdx]) === currentSet) {
        if (!unsoldIds.includes(order[nextIdx])) unsoldIds.push(order[nextIdx]);
        nextIdx++;
      }
      nextSetKey = nextIdx < order.length ? setMap.get(order[nextIdx]) : null;
    }

    if (nextIdx >= order.length) {
      await client.query(
        `UPDATE auction_rooms
         SET status = 'TRADING',
             current_player_id = NULL,
             current_set = NULL,
             current_bid_amount = 0,
             current_bid_team = NULL,
             timer_expires_at = NULL,
             paused_remaining_ms = NULL,
             auction_cursor = $2,
             unsold_player_ids = $3::jsonb,
             updated_at = NOW()
         WHERE id = $1`,
        [roomId, nextIdx, JSON.stringify(unsoldIds)]
      );
      return { roomCode: room.room_code, ended: true, skippedSet: currentSet };
    }

    const nextPlayerId = order[nextIdx];
    const timerSeconds = Number(room.timer_seconds || 12);
    const expiresAt = new Date(Date.now() + timerSeconds * 1000);

    await client.query(
      `UPDATE auction_rooms
       SET status = 'LIVE',
           auction_cursor = $2,
           current_player_id = $3,
           current_set = $4,
           current_bid_amount = 0,
           current_bid_team = NULL,
           timer_expires_at = $5,
           paused_remaining_ms = NULL,
           unsold_player_ids = $6::jsonb,
           updated_at = NOW()
       WHERE id = $1`,
      [roomId, nextIdx, nextPlayerId, nextSetKey || currentSet, expiresAt, JSON.stringify(unsoldIds)]
    );

    return {
      roomCode: room.room_code,
      ended: false,
      skippedSet: currentSet,
      nextSet: nextSetKey,
      timerMs: timerSeconds * 1000,
    };
  });

  roomPassedTeams.set(roomId, new Set());
  if (!outcome.ended) {
    scheduleLotTimer(roomId, outcome.roomCode, outcome.timerMs);
    scheduleAiDecision(roomId, outcome.roomCode, 1200);
  }

  return broadcastSnapshot(roomId, outcome.roomCode, {
    name: 'auction:set_skipped',
    payload: { skipped_set: outcome.skippedSet, next_set: outcome.nextSet || null },
  });
}

export async function endAuctionToTrading(roomId) {
  clearTimers(roomId);
  const room = await getRoomById(roomId);
  if (!room) throw new Error('Room not found');
  if (!['LIVE', 'PAUSED'].includes(room.status)) {
    throw new Error('Auction is not currently active');
  }

  // Ensure every team has at least 12 players if possible by auto-drafting from remaining unsold pool?
  // No, keep auction faithful — just transition cleanly to TRADING and notify teams if short on players!
  await query(
    `UPDATE auction_rooms
     SET status = 'TRADING',
         current_player_id = NULL,
         current_set = NULL,
         current_bid_amount = 0,
         current_bid_team = NULL,
         timer_expires_at = NULL,
         paused_remaining_ms = NULL,
         updated_at = NOW()
     WHERE id = $1`,
    [roomId]
  );

  return broadcastSnapshot(roomId, room.room_code, {
    name: 'auction:ended',
    payload: { status: 'TRADING' },
  });
}

// Re-arm timers after server restart for any LIVE rooms
export async function rehydrateActiveAuctions() {
  try {
    const res = await query(`SELECT id, room_code, timer_expires_at FROM auction_rooms WHERE status = 'LIVE'`);
    for (const r of res.rows) {
      const ms = r.timer_expires_at
        ? Math.max(1500, new Date(r.timer_expires_at).getTime() - Date.now())
        : 8000;
      scheduleLotTimer(Number(r.id), r.room_code, ms);
      scheduleAiDecision(Number(r.id), r.room_code, 1500);
    }
  } catch {
    // DB might not be migrated yet
  }
}
