const API_BASE = '/api';

let currentDirectorId = null;

export function setApiDirectorId(id) {
  currentDirectorId = id ? String(id) : null;
}

async function request(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (currentDirectorId) headers['x-director-id'] = currentDirectorId;

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  health: () => request('/health'),
  checkEmail: (email) => request('/auth/check-email', { method: 'POST', body: { email } }),
  signInDirector: (payload) =>
    request('/auth/director', {
      method: 'POST',
      body: typeof payload === 'string' ? { director_name: payload } : payload,
    }),
  getDirector: (id) => request(`/auth/director/${id}`),
  listRooms: () => request('/rooms'),
  listMyRooms: () => request('/rooms/mine'),
  createRoom: (payload) => request('/rooms', { method: 'POST', body: payload }),
  getRoom: (code, includePool = false) => request(`/rooms/${code}${includePool ? '?pool=true' : ''}`),
  selectTeam: (code, team_code, franchise_director_name) =>
    request(`/rooms/${code}/select-team`, { method: 'POST', body: { team_code, franchise_director_name } }),
  releaseTeam: (code) => request(`/rooms/${code}/release-team`, { method: 'POST' }),
  kickDirector: (code, team_code) => request(`/rooms/${code}/admin/kick`, { method: 'POST', body: { team_code } }),
  fillBots: (code) => request(`/rooms/${code}/admin/fill-bots`, { method: 'POST' }),
  clearBots: (code) => request(`/rooms/${code}/admin/clear-bots`, { method: 'POST' }),
  toggleBot: (code, team_code) => request(`/rooms/${code}/admin/toggle-bot`, { method: 'POST', body: { team_code } }),
  reassignTeams: (code, from_team, to_team) =>
    request(`/rooms/${code}/admin/reassign`, { method: 'POST', body: { from_team, to_team } }),
  startAuction: (code) => request(`/rooms/${code}/start`, { method: 'POST' }),
  prepareSeason: (code, type) => request(`/rooms/${code}/season/prepare`, { method: 'POST', body: { type } }),
  saveRetentions: (code, team_code, retained_player_ids) =>
    request(`/rooms/${code}/retentions`, { method: 'POST', body: { team_code, retained_player_ids } }),
  respondRtm: (code, action, amount) =>
    request(`/rooms/${code}/rtm/respond`, { method: 'POST', body: amount != null ? { action, amount } : { action } }),
  placeBid: (code, team_code) => request(`/rooms/${code}/bid`, { method: 'POST', body: { team_code } }),
  passLot: (code, team_code) => request(`/rooms/${code}/pass`, { method: 'POST', body: { team_code } }),
  pauseAuction: (code) => request(`/rooms/${code}/admin/pause`, { method: 'POST' }),
  resumeAuction: (code) => request(`/rooms/${code}/admin/resume`, { method: 'POST' }),
  skipPlayer: (code) => request(`/rooms/${code}/admin/skip-player`, { method: 'POST' }),
  skipSet: (code) => request(`/rooms/${code}/admin/skip-set`, { method: 'POST' }),
  endAuction: (code) => request(`/rooms/${code}/admin/end-auction`, { method: 'POST' }),
  proposeTrade: (code, payload) => request(`/rooms/${code}/trades`, { method: 'POST', body: payload }),
  respondTrade: (code, tradeId, accept) =>
    request(`/rooms/${code}/trades/${tradeId}/respond`, { method: 'POST', body: { accept } }),
  closeTradeWindow: (code) => request(`/rooms/${code}/trades/close`, { method: 'POST' }),
  saveLineup: (code, teamCode, payload) =>
    request(`/rooms/${code}/squads/${teamCode}/lineup`, { method: 'POST', body: payload }),
  autoLineup: (code, teamCode) =>
    request(`/rooms/${code}/squads/${teamCode}/auto-lineup`, { method: 'POST' }),
  startTournament: (code, mode, full_season = true) =>
    request(`/rooms/${code}/tournament/start`, { method: 'POST', body: { mode, full_season } }),
  getTournament: (code) => request(`/rooms/${code}/tournament`),
  simulateMatch: (tid, matchId) =>
    request(`/tournaments/${tid}/matches/${matchId}/simulate`, { method: 'POST' }),
  simulateBatch: (tid, count = 1) =>
    request(`/tournaments/${tid}/simulate-batch`, { method: 'POST', body: { count } }),
  completeMatch: (tid, matchId, payload) =>
    request(`/tournaments/${tid}/matches/${matchId}/complete`, { method: 'POST', body: payload }),
};
