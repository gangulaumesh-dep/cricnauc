import express from 'express';
import crypto from 'node:crypto';
import { query, withTx, checkDbHealth, dbConfigured } from '../db.js';
import { IPL_TEAMS, AI_DIRECTOR_NAMES } from '../constants.js';
import {
  generateRoomCode,
  getRoomByCode,
  getRoomSnapshot,
} from '../roomService.js';
import {
  broadcastSnapshot,
  emitRoomEvent,
  startAuctionForRoom,
  placeBid,
  markTeamPass,
  pauseAuction,
  resumeAuction,
  skipCurrentPlayer,
  skipCurrentSet,
  endAuctionToTrading,
  runServerlessTickIfNeeded,
} from '../auctionEngine.js';
import {
  createTradeProposal,
  respondToTrade,
  closeTradeWindow,
} from '../tradeEngine.js';
import {
  autoPickTeamLineup,
  saveTeamLineupTx,
  createTournamentForRoom,
  getTournamentOverview,
  simulateMatchById,
  recordCompletedMatch,
} from '../matchEngine.js';

const router = express.Router();

// Middleware helper to resolve actor user from header/body
async function resolveUser(req) {
  const uid = req.headers['x-director-id'] || req.body?.director_user_id || req.body?.userId;
  if (!uid) return null;
  const res = await query(`SELECT id, director_name, created_at FROM users_directors WHERE id = $1`, [Number(uid)]);
  return res.rows[0] || null;
}

function requireCreator(room, userId) {
  if (!userId || Number(room.creator_id) !== Number(userId)) {
    const err = new Error('Only the Room Creator can perform this action.');
    err.status = 403;
    throw err;
  }
}

function wrap(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch((err) => {
      const status = err.status || 400;
      res.status(status).json({ error: err.message || 'Server error' });
    });
  };
}

// Health check
router.get('/health', wrap(async (_req, res) => {
  const db = await checkDbHealth();
  res.json({
    ok: db.ok,
    dbConfigured,
    dbError: db.error || null,
    timestamp: new Date().toISOString(),
  });
}));

// Check if Gmail already has an existing account (for instant "Welcome back" UX)
router.post('/auth/check-email', wrap(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) return res.json({ exists: false });
  const r = await query(
    `SELECT id, director_name, email, avatar_url FROM users_directors WHERE LOWER(email) = LOWER($1)`,
    [email]
  );
  if (!r.rows[0]) return res.json({ exists: false });
  res.json({
    exists: true,
    director_name: r.rows[0].director_name,
    email: r.rows[0].email,
    avatar_url: r.rows[0].avatar_url || null,
  });
}));

// Step 1: Sign-In Director with Google OAuth ID token OR Gmail + Unique Username (zero data loss!)
router.post('/auth/director', wrap(async (req, res) => {
  const googleCredential = req.body?.google_credential ? String(req.body.google_credential) : null;
  let email = String(req.body?.email || '').trim().toLowerCase() || null;
  let directorName = String(req.body?.director_name || '').trim().slice(0, 60);
  let googleSub = null;
  let avatarUrl = null;

  // Real Google OAuth verification when GIS button provides an ID token
  if (googleCredential) {
    const verifyRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(googleCredential)}`
    );
    if (!verifyRes.ok) {
      const err = new Error('Google sign-in token verification failed.');
      err.status = 401;
      throw err;
    }
    const info = await verifyRes.json();
    if (!info.email || info.email_verified !== 'true') {
      const err = new Error('Google account email is not verified.');
      err.status = 401;
      throw err;
    }
    email = String(info.email).toLowerCase();
    googleSub = info.sub || null;
    avatarUrl = info.picture || null;
    if (!directorName) directorName = String(info.name || email.split('@')[0]).slice(0, 60);
  }

  if (!email) {
    return res.status(400).json({ error: 'Please enter your Google / Gmail address so your account & rooms stay saved.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address (e.g., name@gmail.com).' });
  }

  // 1) Existing account matched by email -> ALWAYS return exact existing account (zero data loss!)
  const existingEmail = await query(
    `SELECT id, director_name, email, avatar_url, session_token, created_at
     FROM users_directors WHERE LOWER(email) = LOWER($1)`,
    [email]
  );
  if (existingEmail.rows[0]) {
    const u = existingEmail.rows[0];
    let token = u.session_token || crypto.randomBytes(24).toString('hex');
    if (googleSub || avatarUrl || !u.session_token) {
      await query(
        `UPDATE users_directors
         SET google_sub = COALESCE($2, google_sub),
             avatar_url = COALESCE($3, avatar_url),
             session_token = $4
         WHERE id = $1`,
        [u.id, googleSub, avatarUrl, token]
      );
    }
    return res.json({
      id: Number(u.id),
      director_name: u.director_name,
      email: u.email,
      avatar_url: avatarUrl || u.avatar_url || null,
      session_token: token,
      created_at: u.created_at,
      restored: true,
    });
  }

  // 2) Brand-new Gmail -> require unique Director Name
  if (directorName.length < 2) {
    return res.status(400).json({ error: 'Please choose a unique Director Name (at least 2 characters).' });
  }

  // Check if username is already taken by another account
  const existingName = await query(
    `SELECT id, email FROM users_directors WHERE LOWER(director_name) = LOWER($1)`,
    [directorName]
  );
  if (existingName.rows[0]) {
    // Legacy account created before Gmail login (email is NULL) -> safely link Gmail to preserve all its data!
    if (!existingName.rows[0].email) {
      const token = crypto.randomBytes(24).toString('hex');
      const upd = await query(
        `UPDATE users_directors
         SET email = $2, google_sub = COALESCE($3, google_sub), avatar_url = COALESCE($4, avatar_url), session_token = $5
         WHERE id = $1
         RETURNING id, director_name, email, avatar_url, created_at`,
        [existingName.rows[0].id, email, googleSub, avatarUrl, token]
      );
      const u = upd.rows[0];
      return res.json({
        id: Number(u.id),
        director_name: u.director_name,
        email: u.email,
        avatar_url: u.avatar_url || null,
        session_token: token,
        created_at: u.created_at,
        restored: true,
        linked_legacy: true,
      });
    }
    const err = new Error(
      `Director Name "${directorName}" is already taken. Sign in with its linked Gmail to restore that account, or pick a different username.`
    );
    err.status = 409;
    throw err;
  }

  const token = crypto.randomBytes(24).toString('hex');
  const ins = await query(
    `INSERT INTO users_directors (director_name, email, google_sub, avatar_url, session_token)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, director_name, email, avatar_url, created_at`,
    [directorName, email, googleSub, avatarUrl, token]
  );
  const user = ins.rows[0];
  res.json({
    id: Number(user.id),
    director_name: user.director_name,
    email: user.email,
    avatar_url: user.avatar_url || null,
    session_token: token,
    created_at: user.created_at,
    restored: false,
  });
}));

router.get('/auth/director/:id', wrap(async (req, res) => {
  const u = await query(`SELECT id, director_name, email, avatar_url, created_at FROM users_directors WHERE id = $1`, [Number(req.params.id)]);
  if (!u.rows[0]) return res.status(404).json({ error: 'Director not found' });
  res.json({ ...u.rows[0], id: Number(u.rows[0].id) });
}));

// My Rooms (all rooms created by or joined by this Director)
router.get('/rooms/mine', wrap(async (req, res) => {
  const user = await resolveUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in required' });
  const result = await query(
    `SELECT DISTINCT r.id, r.room_code, r.room_name, r.pool_type, r.status, r.purse_cap, r.max_squad_size,
            r.updated_at, u.director_name AS creator_name,
            (SELECT rf2.team_code FROM room_franchises rf2 WHERE rf2.room_id = r.id AND rf2.director_user_id = $1 LIMIT 1) AS my_team_code,
            (SELECT COUNT(*)::int FROM room_franchises rf WHERE rf.room_id = r.id AND rf.director_user_id IS NOT NULL) AS human_count
     FROM auction_rooms r
     JOIN users_directors u ON u.id = r.creator_id
     LEFT JOIN room_franchises rf ON rf.room_id = r.id AND rf.director_user_id = $1
     WHERE r.creator_id = $1 OR rf.director_user_id = $1
     ORDER BY r.updated_at DESC
     LIMIT 30`,
    [user.id]
  );
  res.json(result.rows.map((r) => ({ ...r, id: Number(r.id), purse_cap: Number(r.purse_cap) })));
}));

// List recent active rooms for quick browse/join
router.get('/rooms', wrap(async (_req, res) => {
  const result = await query(
    `SELECT r.id, r.room_code, r.room_name, r.pool_type, r.status, r.purse_cap, r.max_squad_size,
            r.created_at, u.director_name AS creator_name,
            (SELECT COUNT(*)::int FROM room_franchises rf WHERE rf.room_id = r.id AND rf.director_user_id IS NOT NULL) AS human_count
     FROM auction_rooms r
     JOIN users_directors u ON u.id = r.creator_id
     ORDER BY r.updated_at DESC
     LIMIT 20`
  );
  res.json(result.rows.map((r) => ({ ...r, id: Number(r.id), purse_cap: Number(r.purse_cap) })));
}));

// Create Auction Room
router.post('/rooms', wrap(async (req, res) => {
  const user = await resolveUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in as a Director first.' });

  const roomName = String(req.body?.room_name || '').trim().slice(0, 100);
  if (roomName.length < 2) {
    return res.status(400).json({ error: 'Please enter a custom Auction Room Name.' });
  }

  const allowedPools = ['CLASSIC_IPL_2027', 'LEGENDS', 'MIXED'];
  const poolType = allowedPools.includes(req.body?.pool_type) ? req.body.pool_type : 'CLASSIC_IPL_2027';
  const purseCap = Math.max(8000, Math.min(20000, Number(req.body?.purse_cap || 12000)));
  const maxSquadSize = Math.max(18, Math.min(25, Number(req.body?.max_squad_size || 25)));
  const maxOverseasSquad = Math.max(6, Math.min(8, Number(req.body?.max_overseas_squad || 8)));
  const maxOverseasXi = Math.max(1, Math.min(4, Number(req.body?.max_overseas_xi || 4)));
  const timerSeconds = Math.max(5, Math.min(25, Number(req.body?.timer_seconds || 12)));

  const roomId = await withTx(async (client) => {
    let code = generateRoomCode();
    for (let i = 0; i < 6; i++) {
      const exists = await client.query(`SELECT 1 FROM auction_rooms WHERE room_code = $1`, [code]);
      if (exists.rowCount === 0) break;
      code = generateRoomCode();
    }

    const rIns = await client.query(
      `INSERT INTO auction_rooms
       (room_code, room_name, creator_id, pool_type, status, purse_cap, max_squad_size, max_overseas_squad, max_overseas_xi, timer_seconds)
       VALUES ($1, $2, $3, $4, 'LOBBY', $5, $6, $7, $8, $9)
       RETURNING id`,
      [code, roomName, user.id, poolType, purseCap, maxSquadSize, maxOverseasSquad, maxOverseasXi, timerSeconds]
    );
    const id = Number(rIns.rows[0].id);

    // Start all 10 franchises EMPTY/OPEN — friends join & pick teams; AI bots ONLY fill if Host clicks "Fill Bots"
    for (let i = 0; i < IPL_TEAMS.length; i++) {
      const t = IPL_TEAMS[i];
      await client.query(
        `INSERT INTO room_franchises (room_id, team_code, director_user_id, franchise_director_name, remaining_purse, is_ai)
         VALUES ($1, $2, NULL, NULL, $3, FALSE)`,
        [id, t.code, purseCap]
      );
    }

    return id;
  });

  const snapshot = await getRoomSnapshot(roomId, { includePool: false });
  res.status(201).json(snapshot);
}));

// Get room snapshot by 6-char code (also finalizes expired lots safely on serverless!)
router.get('/rooms/:code', wrap(async (req, res) => {
  const existing = await getRoomByCode(req.params.code);
  if (!existing) return res.status(404).json({ error: 'Auction room not found. Check your 6-character code.' });
  if (existing.status === 'LIVE') {
    await runServerlessTickIfNeeded(existing);
  }
  const includePool = req.query.pool === 'true' || req.query.pool === '1';
  const snapshot = await getRoomSnapshot(existing.id, { includePool });
  if (!snapshot) return res.status(404).json({ error: 'Auction room not found. Check your 6-character code.' });
  res.json(snapshot);
}));

// Claim / Select a franchise with custom Franchise Director Name
router.post('/rooms/:code/select-team', wrap(async (req, res) => {
  const user = await resolveUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in first.' });
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });

  const teamCode = String(req.body?.team_code || '').toUpperCase();
  const franDirName = String(req.body?.franchise_director_name || user.director_name).trim().slice(0, 60);
  if (!IPL_TEAMS.some((t) => t.code === teamCode)) {
    return res.status(400).json({ error: 'Invalid IPL team code.' });
  }
  if (!franDirName) {
    return res.status(400).json({ error: 'Please enter your Franchise Director Name.' });
  }

  await withTx(async (client) => {
    const targetRes = await client.query(
      `SELECT * FROM room_franchises WHERE room_id = $1 AND team_code = $2 FOR UPDATE`,
      [room.id, teamCode]
    );
    const target = targetRes.rows[0];
    if (!target) throw new Error('Franchise slot not found.');
    if (target.director_user_id && Number(target.director_user_id) !== Number(user.id)) {
      throw new Error(`${teamCode} is already controlled by ${target.franchise_director_name || 'another director'}.`);
    }

    // Free any previous franchise owned by this user in the same room back to OPEN
    const oldRes = await client.query(
      `SELECT id, team_code FROM room_franchises WHERE room_id = $1 AND director_user_id = $2 AND team_code <> $3`,
      [room.id, user.id, teamCode]
    );
    for (const old of oldRes.rows) {
      await client.query(
        `UPDATE room_franchises SET director_user_id = NULL, franchise_director_name = NULL, is_ai = FALSE, joined_at = NULL WHERE id = $1`,
        [old.id]
      );
    }

    await client.query(
      `UPDATE room_franchises
       SET director_user_id = $2, franchise_director_name = $3, is_ai = FALSE, joined_at = NOW()
       WHERE id = $1`,
      [target.id, user.id, franDirName]
    );
  });

  const snapshot = await broadcastSnapshot(Number(room.id), room.room_code, {
    name: 'lobby:team_claimed',
    payload: { team_code: teamCode, franchise_director_name: franDirName },
  });
  res.json(snapshot);
}));

// Release team (set back to AI)
router.post('/rooms/:code/release-team', wrap(async (req, res) => {
  const user = await resolveUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in first.' });
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  if (room.status !== 'LOBBY') return res.status(400).json({ error: 'Cannot leave team after auction starts.' });

  const oldRes = await query(
    `SELECT id, team_code FROM room_franchises WHERE room_id = $1 AND director_user_id = $2`,
    [room.id, user.id]
  );
  for (const old of oldRes.rows) {
    await query(
      `UPDATE room_franchises SET director_user_id = NULL, franchise_director_name = NULL, is_ai = FALSE, joined_at = NULL WHERE id = $1`,
      [old.id]
    );
  }
  const snapshot = await broadcastSnapshot(Number(room.id), room.room_code);
  res.json(snapshot);
}));

// Host Admin: Fill empty/open franchises with AI Bots (explicit opt-in only!)
router.post('/rooms/:code/admin/fill-bots', wrap(async (req, res) => {
  const user = await resolveUser(req);
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  requireCreator(room, user?.id);

  const openRes = await query(
    `SELECT id, team_code FROM room_franchises WHERE room_id = $1 AND director_user_id IS NULL AND is_ai = FALSE`,
    [room.id]
  );
  for (const row of openRes.rows) {
    const idx = IPL_TEAMS.findIndex((t) => t.code === row.team_code);
    await query(
      `UPDATE room_franchises SET franchise_director_name = $2, is_ai = TRUE WHERE id = $1`,
      [row.id, AI_DIRECTOR_NAMES[idx >= 0 ? idx % AI_DIRECTOR_NAMES.length : 0]]
    );
  }
  const snapshot = await broadcastSnapshot(Number(room.id), room.room_code, {
    name: 'lobby:bots_filled',
    payload: { count: openRes.rowCount },
  });
  res.json(snapshot);
}));

// Host Admin: Clear AI Bots back to empty/open slots
router.post('/rooms/:code/admin/clear-bots', wrap(async (req, res) => {
  const user = await resolveUser(req);
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  requireCreator(room, user?.id);

  await query(
    `UPDATE room_franchises SET franchise_director_name = NULL, is_ai = FALSE
     WHERE room_id = $1 AND director_user_id IS NULL AND is_ai = TRUE`,
    [room.id]
  );
  const snapshot = await broadcastSnapshot(Number(room.id), room.room_code);
  res.json(snapshot);
}));

// Host Admin: Toggle AI Bot on a single empty slot
router.post('/rooms/:code/admin/toggle-bot', wrap(async (req, res) => {
  const user = await resolveUser(req);
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  requireCreator(room, user?.id);

  const teamCode = String(req.body?.team_code || '').toUpperCase();
  const franRes = await query(
    `SELECT * FROM room_franchises WHERE room_id = $1 AND team_code = $2`,
    [room.id, teamCode]
  );
  const f = franRes.rows[0];
  if (!f) return res.status(404).json({ error: 'Franchise not found.' });
  if (f.director_user_id) return res.status(400).json({ error: 'Kick the human director first before toggling bot.' });

  if (f.is_ai) {
    await query(`UPDATE room_franchises SET is_ai = FALSE, franchise_director_name = NULL WHERE id = $1`, [f.id]);
  } else {
    const idx = IPL_TEAMS.findIndex((t) => t.code === teamCode);
    await query(
      `UPDATE room_franchises SET is_ai = TRUE, franchise_director_name = $2 WHERE id = $1`,
      [f.id, AI_DIRECTOR_NAMES[idx >= 0 ? idx % AI_DIRECTOR_NAMES.length : 0]]
    );
  }
  res.json(await broadcastSnapshot(Number(room.id), room.room_code));
}));

// Host Admin: Kick Director from Room (works in LOBBY, LIVE, PAUSED, TRADING, and COMPLETED!)
router.post('/rooms/:code/admin/kick', wrap(async (req, res) => {
  const user = await resolveUser(req);
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  requireCreator(room, user?.id);

  const teamCode = String(req.body?.team_code || '').toUpperCase();
  const targetRes = await query(
    `SELECT * FROM room_franchises WHERE room_id = $1 AND team_code = $2`,
    [room.id, teamCode]
  );
  const target = targetRes.rows[0];
  if (!target) return res.status(404).json({ error: 'Franchise not found.' });
  if (Number(target.director_user_id) === Number(room.creator_id)) {
    return res.status(400).json({ error: 'Host cannot kick themselves.' });
  }

  const kickedUserId = target.director_user_id ? Number(target.director_user_id) : null;
  // Reset kicked team to OPEN (never auto-adds AI bot unless host explicitly fills bots)
  await query(
    `UPDATE room_franchises
     SET director_user_id = NULL, franchise_director_name = NULL, is_ai = FALSE, joined_at = NULL
     WHERE id = $1`,
    [target.id]
  );

  emitRoomEvent(room.room_code, 'lobby:kicked', {
    kicked_user_id: kickedUserId,
    team_code: teamCode,
    stage: room.status,
  });
  const snapshot = await broadcastSnapshot(Number(room.id), room.room_code);
  res.json(snapshot);
}));

// Host Admin: Reassign or Swap Directors between two franchises
router.post('/rooms/:code/admin/reassign', wrap(async (req, res) => {
  const user = await resolveUser(req);
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  requireCreator(room, user?.id);
  if (room.status !== 'LOBBY') {
    return res.status(400).json({ error: 'Teams can only be reassigned before the auction starts.' });
  }

  const fromTeam = String(req.body?.from_team || '').toUpperCase();
  const toTeam = String(req.body?.to_team || '').toUpperCase();
  if (fromTeam === toTeam) return res.status(400).json({ error: 'Select two different franchises.' });

  await withTx(async (client) => {
    const resBoth = await client.query(
      `SELECT * FROM room_franchises WHERE room_id = $1 AND team_code = ANY($2::text[]) FOR UPDATE`,
      [room.id, [fromTeam, toTeam]]
    );
    const a = resBoth.rows.find((f) => f.team_code === fromTeam);
    const b = resBoth.rows.find((f) => f.team_code === toTeam);
    if (!a || !b) throw new Error('Invalid franchises selected.');

    await client.query(
      `UPDATE room_franchises SET director_user_id = $2, franchise_director_name = $3, is_ai = $4, joined_at = $5 WHERE id = $1`,
      [a.id, b.director_user_id, b.franchise_director_name, b.is_ai, b.joined_at]
    );
    await client.query(
      `UPDATE room_franchises SET director_user_id = $2, franchise_director_name = $3, is_ai = $4, joined_at = $5 WHERE id = $1`,
      [b.id, a.director_user_id, a.franchise_director_name, a.is_ai, a.joined_at]
    );
  });

  const snapshot = await broadcastSnapshot(Number(room.id), room.room_code, {
    name: 'lobby:reassigned',
    payload: { from_team: fromTeam, to_team: toTeam },
  });
  res.json(snapshot);
}));

// Host: Start Auction
router.post('/rooms/:code/start', wrap(async (req, res) => {
  const user = await resolveUser(req);
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  requireCreator(room, user?.id);
  const snapshot = await startAuctionForRoom(Number(room.id));
  res.json(snapshot);
}));

// Live Auction Bid & Pass
router.post('/rooms/:code/bid', wrap(async (req, res) => {
  const user = await resolveUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in first.' });
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  const teamCode = String(req.body?.team_code || '').toUpperCase();
  const snapshot = await placeBid(Number(room.id), teamCode, user.id);
  res.json(snapshot);
}));

router.post('/rooms/:code/pass', wrap(async (req, res) => {
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  const teamCode = String(req.body?.team_code || '').toUpperCase();
  await markTeamPass(Number(room.id), teamCode);
  res.json({ ok: true });
}));

// Host Live Auction Controls
router.post('/rooms/:code/admin/pause', wrap(async (req, res) => {
  const user = await resolveUser(req);
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  requireCreator(room, user?.id);
  res.json(await pauseAuction(Number(room.id)));
}));

router.post('/rooms/:code/admin/resume', wrap(async (req, res) => {
  const user = await resolveUser(req);
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  requireCreator(room, user?.id);
  res.json(await resumeAuction(Number(room.id)));
}));

router.post('/rooms/:code/admin/skip-player', wrap(async (req, res) => {
  const user = await resolveUser(req);
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  requireCreator(room, user?.id);
  res.json(await skipCurrentPlayer(Number(room.id)));
}));

router.post('/rooms/:code/admin/skip-set', wrap(async (req, res) => {
  const user = await resolveUser(req);
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  requireCreator(room, user?.id);
  res.json(await skipCurrentSet(Number(room.id)));
}));

router.post('/rooms/:code/admin/end-auction', wrap(async (req, res) => {
  const user = await resolveUser(req);
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  requireCreator(room, user?.id);
  res.json(await endAuctionToTrading(Number(room.id)));
}));

// Post-Auction Trade Window
router.post('/rooms/:code/trades', wrap(async (req, res) => {
  const user = await resolveUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in first.' });
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });

  const proposingTeam = String(req.body?.proposing_team || '').toUpperCase();
  const receivingTeam = String(req.body?.receiving_team || '').toUpperCase();
  const offeredIds = Array.isArray(req.body?.offered_player_ids) ? req.body.offered_player_ids : [];
  const requestedIds = Array.isArray(req.body?.requested_player_ids) ? req.body.requested_player_ids : [];
  const cashAdjustment = Number(req.body?.cash_adjustment || 0);
  const message = req.body?.message ? String(req.body.message).slice(0, 200) : null;

  const fran = await query(
    `SELECT * FROM room_franchises WHERE room_id = $1 AND team_code = $2`,
    [room.id, proposingTeam]
  );
  if (!fran.rows[0] || (Number(fran.rows[0].director_user_id) !== Number(user.id) && Number(room.creator_id) !== Number(user.id))) {
    return res.status(403).json({ error: 'You can only propose trades from your own franchise.' });
  }

  const trade = await createTradeProposal({
    roomId: Number(room.id),
    proposingTeam,
    receivingTeam,
    offeredPlayerIds: offeredIds,
    requestedPlayerIds: requestedIds,
    cashAdjustment,
    message,
  });
  res.status(201).json(trade);
}));

router.post('/rooms/:code/trades/:tradeId/respond', wrap(async (req, res) => {
  const user = await resolveUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in first.' });
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });

  const tradeId = Number(req.params.tradeId);
  const accept = Boolean(req.body?.accept);
  const tRes = await query(`SELECT * FROM trade_proposals WHERE id = $1 AND room_id = $2`, [tradeId, room.id]);
  const trade = tRes.rows[0];
  if (!trade) return res.status(404).json({ error: 'Trade proposal not found.' });

  const recvRes = await query(
    `SELECT * FROM room_franchises WHERE room_id = $1 AND team_code = $2`,
    [room.id, trade.receiving_team]
  );
  const recv = recvRes.rows[0];
  if (Number(recv?.director_user_id) !== Number(user.id) && Number(room.creator_id) !== Number(user.id)) {
    return res.status(403).json({ error: 'Only the receiving director can accept or reject this trade.' });
  }

  const snapshot = await respondToTrade({
    roomId: Number(room.id),
    tradeId,
    accept,
    actorTeam: trade.receiving_team,
  });
  res.json(snapshot);
}));

router.post('/rooms/:code/trades/close', wrap(async (req, res) => {
  const user = await resolveUser(req);
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  requireCreator(room, user?.id);
  res.json(await closeTradeWindow(Number(room.id)));
}));

// Save Playing XI, Impact Player Subs & Batting Order
router.post('/rooms/:code/squads/:teamCode/lineup', wrap(async (req, res) => {
  const user = await resolveUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in first.' });
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });

  const teamCode = String(req.params.teamCode).toUpperCase();
  const tRes = await query(`SELECT mode FROM tournaments WHERE room_id = $1`, [room.id]);
  const isOffline = tRes.rows[0]?.mode === 'OFFLINE_SINGLE_DEVICE';

  if (!isOffline) {
    const fran = await query(
      `SELECT director_user_id, is_ai FROM room_franchises WHERE room_id = $1 AND team_code = $2`,
      [room.id, teamCode]
    );
    const f = fran.rows[0];
    const allowed =
      Number(f?.director_user_id) === Number(user.id) ||
      (Number(room.creator_id) === Number(user.id) && f?.is_ai);
    if (!allowed) {
      return res.status(403).json({ error: `In Online Mode you can only edit your own franchise (${teamCode} belongs to another director).` });
    }
  }

  const { xi_ids = [], sub_ids = [], captain_id = null, wk_id = null, b1_id = null, b2_id = null } = req.body || {};

  // Validate overseas cap
  if (xi_ids.length > 0) {
    const osCheck = await query(
      `SELECT COUNT(*)::int AS os_cnt FROM players WHERE id = ANY($1::bigint[]) AND nationality_type = 'OVERSEAS'`,
      [xi_ids.map(Number)]
    );
    if (osCheck.rows[0].os_cnt > Number(room.max_overseas_xi)) {
      return res.status(400).json({ error: `Playing XI can have at most ${room.max_overseas_xi} overseas players.` });
    }
  }

  await withTx(async (client) => {
    await saveTeamLineupTx(client, Number(room.id), teamCode, {
      xiIds: xi_ids,
      subIds: sub_ids,
      captainId: captain_id,
      wkId: wk_id,
      b1Id: b1_id,
      b2Id: b2_id,
    });
  });

  const snapshot = await broadcastSnapshot(Number(room.id), room.room_code, {
    name: 'squad:updated',
    payload: { team_code: teamCode },
  });
  res.json(snapshot);
}));

router.post('/rooms/:code/squads/:teamCode/auto-lineup', wrap(async (req, res) => {
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  const teamCode = String(req.params.teamCode).toUpperCase();

  const rosterRes = await query(
    `SELECT rr.player_id AS id, p.nationality_type, p.auction_set, p.bat_rating, p.bowl_rating, p.field_rating
     FROM room_rosters rr JOIN players p ON p.id = rr.player_id
     WHERE rr.room_id = $1 AND rr.team_code = $2`,
    [room.id, teamCode]
  );
  const plan = autoPickTeamLineup(rosterRes.rows, Number(room.max_overseas_xi));
  await withTx(async (client) => {
    await saveTeamLineupTx(client, Number(room.id), teamCode, plan);
  });
  res.json(await broadcastSnapshot(Number(room.id), room.room_code));
}));

// Tournament endpoints
router.post('/rooms/:code/tournament/start', wrap(async (req, res) => {
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  const mode =
    req.body?.mode === 'ONLINE_MULTI_DEVICE' ? 'ONLINE_MULTI_DEVICE' : 'OFFLINE_SINGLE_DEVICE';
  const fullSeason = req.body?.full_season !== false;
  const overview = await createTournamentForRoom(Number(room.id), mode, fullSeason);
  res.status(201).json(overview);
}));

router.get('/rooms/:code/tournament', wrap(async (req, res) => {
  const room = await getRoomByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  const tRes = await query(`SELECT id FROM tournaments WHERE room_id = $1`, [room.id]);
  if (!tRes.rows[0]) return res.json(null);
  res.json(await getTournamentOverview(Number(tRes.rows[0].id)));
}));

router.post('/tournaments/:tid/matches/:matchId/simulate', wrap(async (req, res) => {
  const overview = await simulateMatchById(Number(req.params.matchId));
  res.json(overview);
}));

router.post('/tournaments/:tid/simulate-batch', wrap(async (req, res) => {
  const tid = Number(req.params.tid);
  const count = Math.max(1, Math.min(80, Number(req.body?.count || 1)));
  const pendingRes = await query(
    `SELECT id FROM tournament_matches WHERE tournament_id = $1 AND status <> 'COMPLETED' ORDER BY match_no ASC LIMIT $2`,
    [tid, count]
  );
  let overview = null;
  for (const row of pendingRes.rows) {
    overview = await simulateMatchById(Number(row.id));
  }
  if (!overview) overview = await getTournamentOverview(tid);
  res.json(overview);
}));

router.post('/tournaments/:tid/matches/:matchId/complete', wrap(async (req, res) => {
  const matchId = Number(req.params.matchId);
  const result = req.body;
  if (!result || !result.winner_team || !result.scorecard_json) {
    return res.status(400).json({ error: 'Missing match result or scorecard_json' });
  }
  const overview = await recordCompletedMatch(matchId, result);
  res.json(overview);
}));

// Players catalog browser
router.get('/players', wrap(async (req, res) => {
  const pool = req.query.pool;
  const set = req.query.set;
  const params = [];
  const clauses = [];
  if (pool && pool !== 'MIXED') {
    params.push(pool);
    clauses.push(`pool_category = $${params.length}`);
  }
  if (set) {
    params.push(set);
    clauses.push(`auction_set = $${params.length}`);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const result = await query(`SELECT * FROM players ${where} ORDER BY (bat_rating + bowl_rating) DESC LIMIT 400`, params);
  res.json(result.rows);
}));

export default router;
