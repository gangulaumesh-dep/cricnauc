import { query, withTx } from './db.js';
import { overallRating } from './constants.js';
import { broadcastSnapshot, emitRoomEvent } from './auctionEngine.js';

export function validateTradeGeometry({
  room,
  propFran,
  recvFran,
  propSquad,
  recvSquad,
  offeredIds,
  requestedIds,
  cashAdjustment,
}) {
  const offSet = new Set(offeredIds.map(Number));
  const reqSet = new Set(requestedIds.map(Number));

  if (offSet.size === 0 && reqSet.size === 0) {
    return { ok: false, error: 'Select at least one player to trade.' };
  }
  if (propFran.team_code === recvFran.team_code) {
    return { ok: false, error: 'Cannot trade with your own franchise.' };
  }

  const offeredPlayers = propSquad.filter((p) => offSet.has(Number(p.player_id)));
  const requestedPlayers = recvSquad.filter((p) => reqSet.has(Number(p.player_id)));

  if (offeredPlayers.length !== offSet.size) {
    return { ok: false, error: 'Some offered players are no longer in the proposing squad.' };
  }
  if (requestedPlayers.length !== reqSet.size) {
    return { ok: false, error: 'Some requested players are no longer in the target squad.' };
  }

  // Cash adjustment: positive = proposing pays receiving; negative = receiving pays proposing
  const cash = Math.round(Number(cashAdjustment) || 0);
  const propPurseAfter = Number(propFran.remaining_purse) - cash;
  const recvPurseAfter = Number(recvFran.remaining_purse) + cash;

  if (propPurseAfter < 0) {
    return { ok: false, error: `${propFran.team_code} does not have enough purse for this cash adjustment.` };
  }
  if (recvPurseAfter < 0) {
    return { ok: false, error: `${recvFran.team_code} does not have enough purse for this cash adjustment.` };
  }

  const propSquadAfter = propSquad.length - offeredPlayers.length + requestedPlayers.length;
  const recvSquadAfter = recvSquad.length - requestedPlayers.length + offeredPlayers.length;
  const maxSquad = Number(room.max_squad_size);

  if (propSquadAfter > maxSquad) {
    return { ok: false, error: `${propFran.team_code} would exceed max squad size (${propSquadAfter}/${maxSquad}).` };
  }
  if (recvSquadAfter > maxSquad) {
    return { ok: false, error: `${recvFran.team_code} would exceed max squad size (${recvSquadAfter}/${maxSquad}).` };
  }

  const propOsBefore = propSquad.filter((p) => p.nationality_type === 'OVERSEAS').length;
  const recvOsBefore = recvSquad.filter((p) => p.nationality_type === 'OVERSEAS').length;
  const offeredOs = offeredPlayers.filter((p) => p.nationality_type === 'OVERSEAS').length;
  const requestedOs = requestedPlayers.filter((p) => p.nationality_type === 'OVERSEAS').length;
  const propOsAfter = propOsBefore - offeredOs + requestedOs;
  const recvOsAfter = recvOsBefore - requestedOs + offeredOs;
  const maxOs = Number(room.max_overseas_squad);

  if (propOsAfter > maxOs) {
    return { ok: false, error: `${propFran.team_code} would exceed max overseas cap (${propOsAfter}/${maxOs}).` };
  }
  if (recvOsAfter > maxOs) {
    return { ok: false, error: `${recvFran.team_code} would exceed max overseas cap (${recvOsAfter}/${maxOs}).` };
  }

  return {
    ok: true,
    offeredPlayers,
    requestedPlayers,
    cash,
    preview: {
      propPurseAfter,
      recvPurseAfter,
      propSquadAfter,
      recvSquadAfter,
      propOsAfter,
      recvOsAfter,
    },
  };
}

function evaluateAiTrade(offeredPlayers, requestedPlayers, cashAdjustment) {
  // From receiving AI team's perspective:
  // Gains offeredPlayers + cashAdjustment; loses requestedPlayers
  const gainRating = offeredPlayers.reduce((sum, p) => sum + overallRating(p), 0);
  const loseRating = requestedPlayers.reduce((sum, p) => sum + overallRating(p), 0);
  const gainPrice = offeredPlayers.reduce((sum, p) => sum + Number(p.sold_price || p.base_price), 0);
  const losePrice = requestedPlayers.reduce((sum, p) => sum + Number(p.sold_price || p.base_price), 0);

  // Net value score in lakhs-equivalent
  const playerDelta = (gainRating - loseRating) * 95 + (gainPrice - losePrice) * 0.4;
  const totalNetForAi = playerDelta + cashAdjustment;
  return totalNetForAi >= -40; // Accept fair or slightly favorable deals
}

export async function createTradeProposal({
  roomId,
  proposingTeam,
  receivingTeam,
  offeredPlayerIds,
  requestedPlayerIds,
  cashAdjustment = 0,
  message = null,
}) {
  const result = await withTx(async (client) => {
    const roomRes = await client.query(`SELECT * FROM auction_rooms WHERE id = $1`, [roomId]);
    const room = roomRes.rows[0];
    if (!room) throw new Error('Room not found');
    if (room.status !== 'TRADING') throw new Error('Trade window is not open');

    const franRes = await client.query(
      `SELECT * FROM room_franchises WHERE room_id = $1 AND team_code = ANY($2::text[])`,
      [roomId, [proposingTeam, receivingTeam]]
    );
    const propFran = franRes.rows.find((f) => f.team_code === proposingTeam);
    const recvFran = franRes.rows.find((f) => f.team_code === receivingTeam);
    if (!propFran || !recvFran) throw new Error('Franchise not found');

    const rosterRes = await client.query(
      `SELECT rr.*, p.name, p.nationality_type, p.auction_set, p.base_price, p.bat_rating, p.bowl_rating, p.field_rating
       FROM room_rosters rr JOIN players p ON p.id = rr.player_id
       WHERE rr.room_id = $1 AND rr.team_code = ANY($2::text[])`,
      [roomId, [proposingTeam, receivingTeam]]
    );
    const propSquad = rosterRes.rows.filter((r) => r.team_code === proposingTeam);
    const recvSquad = rosterRes.rows.filter((r) => r.team_code === receivingTeam);

    const check = validateTradeGeometry({
      room,
      propFran,
      recvFran,
      propSquad,
      recvSquad,
      offeredIds: offeredPlayerIds,
      requestedIds: requestedPlayerIds,
      cashAdjustment,
    });
    if (!check.ok) throw new Error(check.error);

    const ins = await client.query(
      `INSERT INTO trade_proposals
       (room_id, proposing_team, receiving_team, offered_player_ids, requested_player_ids, cash_adjustment, status, message)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, 'PENDING', $7)
       RETURNING *`,
      [
        roomId,
        proposingTeam,
        receivingTeam,
        JSON.stringify(offeredPlayerIds.map(Number)),
        JSON.stringify(requestedPlayerIds.map(Number)),
        check.cash,
        message,
      ]
    );

    return {
      trade: ins.rows[0],
      roomCode: room.room_code,
      recvIsAi: Boolean(recvFran.is_ai),
      offeredPlayers: check.offeredPlayers,
      requestedPlayers: check.requestedPlayers,
      cash: check.cash,
    };
  });

  emitRoomEvent(result.roomCode, 'trade:proposed', {
    trade_id: Number(result.trade.id),
    proposing_team: proposingTeam,
    receiving_team: receivingTeam,
    offered_player_ids: offeredPlayerIds.map(Number),
    requested_player_ids: requestedPlayerIds.map(Number),
    cash_adjustment: result.cash,
  });

  // If opponent is AI, evaluate automatically after a short realistic delay
  if (result.recvIsAi) {
    const accept = evaluateAiTrade(result.offeredPlayers, result.requestedPlayers, result.cash);
    setTimeout(() => {
      respondToTrade({
        roomId,
        tradeId: Number(result.trade.id),
        accept,
        actorTeam: receivingTeam,
        isAi: true,
      }).catch((err) => console.error('[trade] AI auto-response failed:', err.message));
    }, 1200);
  }

  await broadcastSnapshot(roomId, result.roomCode);
  return result.trade;
}

export async function respondToTrade({ roomId, tradeId, accept, actorTeam = null, isAi = false }) {
  const outcome = await withTx(async (client) => {
    const roomRes = await client.query(`SELECT * FROM auction_rooms WHERE id = $1`, [roomId]);
    const room = roomRes.rows[0];
    if (!room) throw new Error('Room not found');
    if (room.status !== 'TRADING') throw new Error('Trade window is closed');

    const tradeRes = await client.query(
      `SELECT * FROM trade_proposals WHERE id = $1 AND room_id = $2 FOR UPDATE`,
      [tradeId, roomId]
    );
    const trade = tradeRes.rows[0];
    if (!trade) throw new Error('Trade proposal not found');
    if (trade.status !== 'PENDING') throw new Error(`Trade already ${trade.status.toLowerCase()}`);
    if (actorTeam && trade.receiving_team !== actorTeam) {
      throw new Error('Only the receiving franchise can respond to this trade');
    }

    if (!accept) {
      await client.query(
        `UPDATE trade_proposals SET status = 'REJECTED', resolved_at = NOW() WHERE id = $1`,
        [tradeId]
      );
      return {
        roomCode: room.room_code,
        status: 'REJECTED',
        trade,
        offeredNames: [],
        requestedNames: [],
        isAi,
      };
    }

    const offeredIds = Array.isArray(trade.offered_player_ids) ? trade.offered_player_ids.map(Number) : [];
    const requestedIds = Array.isArray(trade.requested_player_ids) ? trade.requested_player_ids.map(Number) : [];

    const franRes = await client.query(
      `SELECT * FROM room_franchises WHERE room_id = $1 AND team_code = ANY($2::text[]) FOR UPDATE`,
      [roomId, [trade.proposing_team, trade.receiving_team]]
    );
    const propFran = franRes.rows.find((f) => f.team_code === trade.proposing_team);
    const recvFran = franRes.rows.find((f) => f.team_code === trade.receiving_team);

    const rosterRes = await client.query(
      `SELECT rr.*, p.name, p.nationality_type, p.auction_set, p.base_price, p.bat_rating, p.bowl_rating, p.field_rating
       FROM room_rosters rr JOIN players p ON p.id = rr.player_id
       WHERE rr.room_id = $1 AND rr.team_code = ANY($2::text[]) FOR UPDATE`,
      [roomId, [trade.proposing_team, trade.receiving_team]]
    );
    const propSquad = rosterRes.rows.filter((r) => r.team_code === trade.proposing_team);
    const recvSquad = rosterRes.rows.filter((r) => r.team_code === trade.receiving_team);

    const check = validateTradeGeometry({
      room,
      propFran,
      recvFran,
      propSquad,
      recvSquad,
      offeredIds,
      requestedIds,
      cashAdjustment: trade.cash_adjustment,
    });
    if (!check.ok) {
      await client.query(
        `UPDATE trade_proposals SET status = 'REJECTED', resolved_at = NOW(), message = $2 WHERE id = $1`,
        [tradeId, `Auto-rejected: ${check.error}`]
      );
      throw new Error(check.error);
    }

    // Atomic swap of players in room_rosters
    if (offeredIds.length > 0) {
      await client.query(
        `UPDATE room_rosters
         SET team_code = $3,
             acquired_via = 'TRADE',
             is_in_playing_xi = FALSE,
             is_impact_sub = FALSE,
             batting_order = NULL,
             is_captain = FALSE,
             is_wk = FALSE,
             opening_bowler_slot = NULL,
             acquired_at = NOW()
         WHERE room_id = $1 AND player_id = ANY($2::bigint[])`,
        [roomId, offeredIds, trade.receiving_team]
      );
    }
    if (requestedIds.length > 0) {
      await client.query(
        `UPDATE room_rosters
         SET team_code = $3,
             acquired_via = 'TRADE',
             is_in_playing_xi = FALSE,
             is_impact_sub = FALSE,
             batting_order = NULL,
             is_captain = FALSE,
             is_wk = FALSE,
             opening_bowler_slot = NULL,
             acquired_at = NOW()
         WHERE room_id = $1 AND player_id = ANY($2::bigint[])`,
        [roomId, requestedIds, trade.proposing_team]
      );
    }

    // Adjust purses atomically
    const cash = Number(trade.cash_adjustment || 0);
    if (cash !== 0) {
      await client.query(
        `UPDATE room_franchises SET remaining_purse = remaining_purse - $3 WHERE room_id = $1 AND team_code = $2`,
        [roomId, trade.proposing_team, cash]
      );
      await client.query(
        `UPDATE room_franchises SET remaining_purse = remaining_purse + $3 WHERE room_id = $1 AND team_code = $2`,
        [roomId, trade.receiving_team, cash]
      );
    }

    await client.query(
      `UPDATE trade_proposals SET status = 'ACCEPTED', resolved_at = NOW() WHERE id = $1`,
      [tradeId]
    );

    return {
      roomCode: room.room_code,
      status: 'ACCEPTED',
      trade,
      offeredNames: check.offeredPlayers.map((p) => p.name),
      requestedNames: check.requestedPlayers.map((p) => p.name),
      cash,
      isAi,
    };
  });

  emitRoomEvent(outcome.roomCode, 'trade:resolved', {
    trade_id: Number(outcome.trade.id),
    status: outcome.status,
    proposing_team: outcome.trade.proposing_team,
    receiving_team: outcome.trade.receiving_team,
    offered_names: outcome.offeredNames,
    requested_names: outcome.requestedNames,
    cash_adjustment: Number(outcome.trade.cash_adjustment || 0),
    is_ai: outcome.isAi,
  });

  return broadcastSnapshot(roomId, outcome.roomCode);
}

export async function closeTradeWindow(roomId) {
  const roomRes = await query(`SELECT * FROM auction_rooms WHERE id = $1`, [roomId]);
  const room = roomRes.rows[0];
  if (!room) throw new Error('Room not found');
  if (room.status !== 'TRADING') throw new Error('Trade window is not open');

  // Auto-reject any lingering pending proposals
  await query(
    `UPDATE trade_proposals SET status = 'REJECTED', resolved_at = NOW(), message = 'Trade window closed'
     WHERE room_id = $1 AND status = 'PENDING'`,
    [roomId]
  );

  await query(
    `UPDATE auction_rooms SET status = 'COMPLETED', updated_at = NOW() WHERE id = $1`,
    [roomId]
  );

  return broadcastSnapshot(roomId, room.room_code, {
    name: 'trade:window_closed',
    payload: { status: 'COMPLETED' },
  });
}
