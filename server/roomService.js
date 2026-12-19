import { query } from './db.js';
import { IPL_TEAMS, TEAM_MAP, AUCTION_SETS, getBidIncrement, overallRating } from './constants.js';

export function normalizePlayer(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    name: row.name,
    nationality_type: row.nationality_type,
    country: row.country,
    pool_category: row.pool_category,
    auction_set: row.auction_set,
    base_price: Number(row.base_price),
    bat_rating: Number(row.bat_rating),
    bowl_rating: Number(row.bowl_rating),
    field_rating: Number(row.field_rating),
    overall: overallRating(row),
    batting_style: row.batting_style,
    bowling_style: row.bowling_style,
    age: Number(row.age),
    career_matches: Number(row.career_matches),
    career_runs: Number(row.career_runs),
    career_avg: Number(row.career_avg),
    career_sr: Number(row.career_sr),
    career_wickets: Number(row.career_wickets),
    career_econ: Number(row.career_econ),
  };
}

export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export async function getRoomByCode(roomCode) {
  const res = await query(
    `SELECT r.*, u.director_name AS creator_name
     FROM auction_rooms r
     JOIN users_directors u ON u.id = r.creator_id
     WHERE UPPER(r.room_code) = UPPER($1)`,
    [roomCode]
  );
  return res.rows[0] || null;
}

export async function getRoomById(roomId) {
  const res = await query(
    `SELECT r.*, u.director_name AS creator_name
     FROM auction_rooms r
     JOIN users_directors u ON u.id = r.creator_id
     WHERE r.id = $1`,
    [roomId]
  );
  return res.rows[0] || null;
}

export async function getRoomSnapshot(roomCodeOrId, { includePool = false } = {}) {
  const room =
    typeof roomCodeOrId === 'number' || /^\d+$/.test(String(roomCodeOrId))
      ? await getRoomById(Number(roomCodeOrId))
      : await getRoomByCode(String(roomCodeOrId));

  if (!room) return null;

  const [franchisesRes, rostersRes, bidsRes, tradesRes, tournamentRes, currentPlayerRes] =
    await Promise.all([
      query(
        `SELECT rf.*, u.director_name AS user_login_name
         FROM room_franchises rf
         LEFT JOIN users_directors u ON u.id = rf.director_user_id
         WHERE rf.room_id = $1`,
        [room.id]
      ),
      query(
        `SELECT rr.*, p.name, p.nationality_type, p.country, p.pool_category, p.auction_set,
                p.base_price, p.bat_rating, p.bowl_rating, p.field_rating,
                p.batting_style, p.bowling_style, p.age,
                p.career_matches, p.career_runs, p.career_avg, p.career_sr, p.career_wickets, p.career_econ
         FROM room_rosters rr
         JOIN players p ON p.id = rr.player_id
         WHERE rr.room_id = $1
         ORDER BY rr.batting_order ASC NULLS LAST, rr.sold_price DESC, p.id ASC`,
        [room.id]
      ),
      query(
        `SELECT ab.*, p.name AS player_name, p.auction_set
         FROM auction_bids ab
         JOIN players p ON p.id = ab.player_id
         WHERE ab.room_id = $1
         ORDER BY ab.created_at DESC
         LIMIT 60`,
        [room.id]
      ),
      query(
        `SELECT * FROM trade_proposals
         WHERE room_id = $1
         ORDER BY created_at DESC`,
        [room.id]
      ),
      query(`SELECT * FROM tournaments WHERE room_id = $1`, [room.id]),
      room.current_player_id
        ? query(`SELECT * FROM players WHERE id = $1`, [room.current_player_id])
        : Promise.resolve({ rows: [] }),
    ]);

  // Sort franchises in canonical IPL order
  const orderMap = Object.fromEntries(IPL_TEAMS.map((t, i) => [t.code, i]));
  const rostersByTeam = {};
  const allRosterPlayersMap = new Map();

  for (const r of rostersRes.rows) {
    const base = normalizePlayer(r);
    const bBat = Number(r.bonus_bat_rating || 0);
    const bBowl = Number(r.bonus_bowl_rating || 0);
    const bField = Number(r.bonus_field_rating || 0);
    const effBat = Math.min(99, base.bat_rating + bBat);
    const effBowl = Math.min(99, base.bowl_rating + bBowl);
    const effField = Math.min(99, base.field_rating + bField);
    const item = {
      ...base,
      bat_rating: effBat,
      bowl_rating: effBowl,
      field_rating: effField,
      bonus_bat_rating: bBat,
      bonus_bowl_rating: bBowl,
      bonus_field_rating: bField,
      total_rating_boost: bBat + bBowl + bField,
      overall: overallRating({
        auction_set: base.auction_set,
        bat_rating: effBat,
        bowl_rating: effBowl,
        field_rating: effField,
      }),
      id: Number(r.player_id),
      roster_id: Number(r.id),
      team_code: r.team_code,
      sold_price: Number(r.sold_price),
      acquired_via: r.acquired_via,
      is_in_playing_xi: Boolean(r.is_in_playing_xi),
      is_impact_sub: false,
      batting_order: r.batting_order != null ? Number(r.batting_order) : null,
      is_captain: Boolean(r.is_captain),
      is_wk: Boolean(r.is_wk),
      opening_bowler_slot: r.opening_bowler_slot != null ? Number(r.opening_bowler_slot) : null,
    };
    if (!rostersByTeam[r.team_code]) rostersByTeam[r.team_code] = [];
    rostersByTeam[r.team_code].push(item);
    allRosterPlayersMap.set(item.id, item);
  }

  const franchises = franchisesRes.rows
    .map((rf) => {
      const meta = TEAM_MAP[rf.team_code] || {};
      const squad = rostersByTeam[rf.team_code] || [];
      const overseasCount = squad.filter((p) => p.nationality_type === 'OVERSEAS').length;
      const spent = Number(room.purse_cap) - Number(rf.remaining_purse);
      const avgRating =
        squad.length > 0
          ? Math.round(squad.reduce((acc, p) => acc + p.overall, 0) / squad.length)
          : 0;
      return {
        id: Number(rf.id),
        team_code: rf.team_code,
        name: meta.name,
        shortName: meta.shortName,
        city: meta.city,
        venue: meta.venue,
        pitchType: meta.pitchType,
        primary: meta.primary,
        secondary: meta.secondary,
        accent: meta.accent,
        director_user_id: rf.director_user_id ? Number(rf.director_user_id) : null,
        user_login_name: rf.user_login_name || null,
        franchise_director_name: rf.franchise_director_name || null,
        remaining_purse: Number(rf.remaining_purse),
        spent,
        is_ai: Boolean(rf.is_ai),
        squad,
        squad_count: squad.length,
        overseas_count: overseasCount,
        avg_rating: avgRating,
      };
    })
    .sort((a, b) => (orderMap[a.team_code] ?? 99) - (orderMap[b.team_code] ?? 99));

  const currentPlayer = normalizePlayer(currentPlayerRes.rows[0] || null);
  const currentBidAmount = Number(room.current_bid_amount || 0);
  const nextBidAmount = currentPlayer
    ? room.current_bid_team
      ? currentBidAmount + getBidIncrement(currentBidAmount)
      : currentPlayer.base_price
    : 0;

  const auctionOrder = Array.isArray(room.auction_order) ? room.auction_order.map(Number) : [];
  const unsoldIds = Array.isArray(room.unsold_player_ids) ? room.unsold_player_ids.map(Number) : [];

  const trades = tradesRes.rows.map((t) => ({
    id: Number(t.id),
    room_id: Number(t.room_id),
    proposing_team: t.proposing_team,
    receiving_team: t.receiving_team,
    offered_player_ids: Array.isArray(t.offered_player_ids) ? t.offered_player_ids.map(Number) : [],
    requested_player_ids: Array.isArray(t.requested_player_ids) ? t.requested_player_ids.map(Number) : [],
    cash_adjustment: Number(t.cash_adjustment || 0),
    status: t.status,
    message: t.message || null,
    created_at: t.created_at,
    resolved_at: t.resolved_at,
  }));

  let poolPlayers = null;
  if (includePool && auctionOrder.length > 0) {
    const poolRes = await query(
      `SELECT * FROM players WHERE id = ANY($1::bigint[])`,
      [auctionOrder]
    );
    const byId = new Map(poolRes.rows.map((p) => [Number(p.id), normalizePlayer(p)]));
    poolPlayers = auctionOrder
      .map((pid, idx) => {
        const p = byId.get(pid);
        if (!p) return null;
        const soldEntry = allRosterPlayersMap.get(pid);
        return {
          ...p,
          queue_index: idx,
          lot_status: soldEntry
            ? 'SOLD'
            : unsoldIds.includes(pid)
            ? 'UNSOLD'
            : pid === Number(room.current_player_id)
            ? 'LIVE'
            : 'UPCOMING',
          sold_to: soldEntry?.team_code || null,
          sold_price: soldEntry?.sold_price ?? null,
        };
      })
      .filter(Boolean);
  }

  return {
    id: Number(room.id),
    room_code: room.room_code,
    room_name: room.room_name,
    creator_id: Number(room.creator_id),
    creator_name: room.creator_name,
    pool_type: room.pool_type,
    status: room.status,
    purse_cap: Number(room.purse_cap),
    max_squad_size: Number(room.max_squad_size),
    max_overseas_squad: Number(room.max_overseas_squad),
    max_overseas_xi: Number(room.max_overseas_xi),
    current_set: room.current_set,
    current_player_id: room.current_player_id ? Number(room.current_player_id) : null,
    current_player: currentPlayer,
    current_bid_amount: currentBidAmount,
    current_bid_team: room.current_bid_team || null,
    next_bid_amount: nextBidAmount,
    next_bid_increment: room.current_bid_team ? getBidIncrement(currentBidAmount) : 0,
    timer_seconds: Number(room.timer_seconds || 12),
    timer_expires_at: room.timer_expires_at ? new Date(room.timer_expires_at).toISOString() : null,
    paused_remaining_ms: room.paused_remaining_ms != null ? Number(room.paused_remaining_ms) : null,
    auction_cursor: Number(room.auction_cursor || 0),
    total_lots: auctionOrder.length,
    unsold_player_ids: unsoldIds,
    sets: Array.isArray(room.auction_sets_meta) && room.auction_sets_meta.length > 0 ? room.auction_sets_meta : AUCTION_SETS,
    auction_sets_meta: Array.isArray(room.auction_sets_meta) ? room.auction_sets_meta : [],
    active_set_meta: (() => {
      const meta = Array.isArray(room.auction_sets_meta) ? room.auction_sets_meta : [];
      const cur = Number(room.auction_cursor || 0);
      const idx = meta.findIndex((s) => cur >= s.start && cur <= s.end);
      if (idx === -1) return null;
      return {
        ...meta[idx],
        set_number: idx + 1,
        total_sets: meta.length,
        lot_in_set: cur - meta[idx].start + 1,
      };
    })(),
    franchises,
    recent_bids: bidsRes.rows.map((b) => ({
      id: Number(b.id),
      player_id: Number(b.player_id),
      player_name: b.player_name,
      auction_set: b.auction_set,
      team_code: b.team_code,
      bid_amount: Number(b.bid_amount),
      created_at: b.created_at,
    })),
    trades,
    tournament: tournamentRes.rows[0]
      ? {
          id: Number(tournamentRes.rows[0].id),
          room_id: Number(tournamentRes.rows[0].room_id),
          mode: tournamentRes.rows[0].mode,
          status: tournamentRes.rows[0].status,
          current_match_no: Number(tournamentRes.rows[0].current_match_no),
          champion_team: tournamentRes.rows[0].champion_team || null,
        }
      : null,
    pool_players: poolPlayers,
    server_time: new Date().toISOString(),
  };
}
