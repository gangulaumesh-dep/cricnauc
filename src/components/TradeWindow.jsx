import React, { useState, useMemo, useEffect } from 'react';
import {
  Repeat2,
  CheckCircle2,
  XCircle,
  ArrowRight,
  Plane,
  Bell,
  Crown,
  Bot,
  ArrowLeftRight,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { sound } from '../lib/sound.js';
import {
  formatMoney,
  getRoleFromSet,
  ROLE_BADGE_STYLES,
  TEAM_MAP,
} from '../lib/constants.js';
import { TeamBadge } from './TeamBadge.jsx';
import { BrandLogo } from './BrandLogo.jsx';

export function TradeWindow({ room, user, onSnapshot, onBackToSummary, onOpenTournament }) {
  const isHost = Number(room.creator_id) === Number(user.id);
  const myFranchise = room.franchises.find((f) => Number(f.director_user_id) === Number(user.id));

  // Host can also propose on behalf of their team (or choose any team if spectator)
  const [fromTeamCode, setFromTeamCode] = useState(
    myFranchise?.team_code || room.franchises[0]?.team_code || 'CSK'
  );
  const [toTeamCode, setToTeamCode] = useState(
    room.franchises.find((f) => f.team_code !== fromTeamCode)?.team_code || 'MI'
  );
  const [offeredIds, setOfferedIds] = useState([]);
  const [requestedIds, setRequestedIds] = useState([]);
  const [cashLakhs, setCashLakhs] = useState(0); // Positive = fromTeam pays toTeam
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  useEffect(() => {
    if (toTeamCode === fromTeamCode) {
      const alt = room.franchises.find((f) => f.team_code !== fromTeamCode);
      if (alt) setToTeamCode(alt.team_code);
    }
    setOfferedIds([]);
    setRequestedIds([]);
  }, [fromTeamCode]);

  useEffect(() => {
    setRequestedIds([]);
  }, [toTeamCode]);

  const fromTeam = room.franchises.find((f) => f.team_code === fromTeamCode);
  const toTeam = room.franchises.find((f) => f.team_code === toTeamCode);

  const playerLookup = useMemo(() => {
    const map = new Map();
    for (const f of room.franchises) {
      for (const p of f.squad) map.set(p.id, p);
    }
    return map;
  }, [room.franchises]);

  const offeredPlayers = useMemo(
    () => (fromTeam?.squad || []).filter((p) => offeredIds.includes(p.id)),
    [fromTeam, offeredIds]
  );
  const requestedPlayers = useMemo(
    () => (toTeam?.squad || []).filter((p) => requestedIds.includes(p.id)),
    [toTeam, requestedIds]
  );

  // Live validation preview
  const preview = useMemo(() => {
    if (!fromTeam || !toTeam) return { valid: false, reason: 'Select two teams' };
    const offOs = offeredPlayers.filter((p) => p.nationality_type === 'OVERSEAS').length;
    const reqOs = requestedPlayers.filter((p) => p.nationality_type === 'OVERSEAS').length;

    const fromPurseAfter = fromTeam.remaining_purse - cashLakhs;
    const toPurseAfter = toTeam.remaining_purse + cashLakhs;
    const fromSquadAfter = fromTeam.squad_count - offeredPlayers.length + requestedPlayers.length;
    const toSquadAfter = toTeam.squad_count - requestedPlayers.length + offeredPlayers.length;
    const fromOsAfter = fromTeam.overseas_count - offOs + reqOs;
    const toOsAfter = toTeam.overseas_count - reqOs + offOs;

    let reason = '';
    if (offeredPlayers.length === 0 && requestedPlayers.length === 0) reason = 'Pick at least 1 player to offer or request.';
    else if (fromPurseAfter < 0) reason = `${fromTeam.team_code} purse would go negative.`;
    else if (toPurseAfter < 0) reason = `${toTeam.team_code} purse would go negative.`;
    else if (fromSquadAfter > room.max_squad_size) reason = `${fromTeam.team_code} exceeds max squad (${fromSquadAfter}/${room.max_squad_size}).`;
    else if (toSquadAfter > room.max_squad_size) reason = `${toTeam.team_code} exceeds max squad (${toSquadAfter}/${room.max_squad_size}).`;
    else if (fromOsAfter > room.max_overseas_squad) reason = `${fromTeam.team_code} exceeds OS cap (${fromOsAfter}/${room.max_overseas_squad}).`;
    else if (toOsAfter > room.max_overseas_squad) reason = `${toTeam.team_code} exceeds OS cap (${toOsAfter}/${room.max_overseas_squad}).`;

    return {
      valid: !reason,
      reason,
      fromPurseAfter,
      toPurseAfter,
      fromSquadAfter,
      toSquadAfter,
      fromOsAfter,
      toOsAfter,
    };
  }, [fromTeam, toTeam, offeredPlayers, requestedPlayers, cashLakhs, room]);

  const toggleOffered = (pid) =>
    setOfferedIds((prev) => (prev.includes(pid) ? prev.filter((x) => x !== pid) : [...prev, pid]));
  const toggleRequested = (pid) =>
    setRequestedIds((prev) => (prev.includes(pid) ? prev.filter((x) => x !== pid) : [...prev, pid]));

  const handlePropose = async () => {
    if (!preview.valid || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.proposeTrade(room.room_code, {
        proposing_team: fromTeamCode,
        receiving_team: toTeamCode,
        offered_player_ids: offeredIds,
        requested_player_ids: requestedIds,
        cash_adjustment: cashLakhs,
        message: note.trim() || null,
      });
      setOfferedIds([]);
      setRequestedIds([]);
      setCashLakhs(0);
      setNote('');
      setToast(
        toTeam?.is_ai
          ? `Proposal sent to ${toTeamCode} (AI Director evaluating...)`
          : `Live proposal sent to ${toTeamCode}!`
      );
      setTimeout(() => setToast(''), 4000);
      const snap = await api.getRoom(room.room_code);
      onSnapshot(snap);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRespond = async (tradeId, accept) => {
    setBusy(true);
    setError('');
    try {
      const snap = await api.respondTrade(room.room_code, tradeId, accept);
      if (accept) sound.trade();
      onSnapshot(snap);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleCloseWindow = async () => {
    setBusy(true);
    setError('');
    try {
      const snap = await api.closeTradeWindow(room.room_code);
      onSnapshot(snap);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const incomingPending = room.trades.filter(
    (t) =>
      t.status === 'PENDING' &&
      (t.receiving_team === myFranchise?.team_code || isHost)
  );
  const acceptedTrades = room.trades.filter((t) => t.status === 'ACCEPTED');

  return (
    <div className="arena-bg min-h-screen flex flex-col pb-24">
      {/* Sticky Header */}
      <header className="border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="hidden sm:block pr-3 border-r border-zinc-800">
              <BrandLogo size="sm" subtitle="" />
            </div>
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Repeat2 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-black text-white text-base sm:text-lg">
                  Franchise Trade Desk
                </h1>
                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  ALWAYS OPEN
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-300">
                  S{room.season_no || 1}
                </span>
              </div>
              <div className="text-[11px] text-zinc-400">
                {room.room_name} • Room <span className="font-mono text-emerald-400">{room.room_code}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onBackToSummary && (
              <button
                onClick={onBackToSummary}
                className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold cursor-pointer"
              >
                Back to Summary
              </button>
            )}
            {room.status === 'TRADING' && isHost && (
              <button
                onClick={handleCloseWindow}
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-zinc-700 text-zinc-950 text-xs font-black flex items-center gap-1.5 transition cursor-pointer shadow-lg shadow-emerald-500/20"
              >
                Proceed to Tournament
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
            {room.status !== 'TRADING' && onOpenTournament && (
              <button
                onClick={onOpenTournament}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-black flex items-center gap-1.5 transition cursor-pointer"
              >
                Open Tournament
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Live Trade Ticker Banner */}
        {acceptedTrades.length > 0 && (
          <div className="border-t border-emerald-500/25 bg-emerald-500/10 overflow-hidden py-1.5">
            <div className="animate-ticker gap-8 text-xs font-bold text-emerald-300 px-4">
              {[...acceptedTrades, ...acceptedTrades].map((t, idx) => (
                <span key={`${t.id}-${idx}`} className="inline-flex items-center gap-2 whitespace-nowrap">
                  <Repeat2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>
                    TRADE COMPLETED: {t.proposing_team} ⇄ {t.receiving_team}
                    {t.cash_adjustment !== 0 && ` (${formatMoney(Math.abs(t.cash_adjustment))} cash)`}
                  </span>
                  <span className="text-zinc-600">•</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-5 py-6 space-y-6">
        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
            {error}
          </div>
        )}
        {toast && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs">
            {toast}
          </div>
        )}

        {/* Incoming Pending Proposals (Action Required) */}
        {incomingPending.length > 0 && (
          <section className="bg-amber-500/10 border border-amber-500/40 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-amber-300 font-black text-sm">
              <Bell className="w-4 h-4 animate-bounce" />
              Pending Trade Proposals ({incomingPending.length})
            </div>
            <div className="grid md:grid-cols-2 gap-3">
              {incomingPending.map((t) => {
                const canRespond = t.receiving_team === myFranchise?.team_code || isHost;
                return (
                  <div key={t.id} className="bg-zinc-950 border border-amber-500/30 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <TeamBadge code={t.proposing_team} size="sm" />
                        <ArrowLeftRight className="w-4 h-4 text-zinc-500" />
                        <TeamBadge code={t.receiving_team} size="sm" />
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">
                        PENDING
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="bg-zinc-900 rounded-lg p-2.5 border border-zinc-800">
                        <div className="text-[10px] font-bold text-zinc-400 mb-1.5">{t.proposing_team} Offers:</div>
                        {t.offered_player_ids.length === 0 ? (
                          <div className="text-zinc-500 italic">Cash only</div>
                        ) : (
                          t.offered_player_ids.map((id) => {
                            const p = playerLookup.get(id);
                            return (
                              <div key={id} className="font-semibold text-white flex justify-between gap-1">
                                <span className="truncate">{p?.name || `Player #${id}`}</span>
                                <span className="text-zinc-400 text-[10px]">{p?.overall}</span>
                              </div>
                            );
                          })
                        )}
                      </div>
                      <div className="bg-zinc-900 rounded-lg p-2.5 border border-zinc-800">
                        <div className="text-[10px] font-bold text-zinc-400 mb-1.5">{t.receiving_team} Sends:</div>
                        {t.requested_player_ids.length === 0 ? (
                          <div className="text-zinc-500 italic">Cash only</div>
                        ) : (
                          t.requested_player_ids.map((id) => {
                            const p = playerLookup.get(id);
                            return (
                              <div key={id} className="font-semibold text-white flex justify-between gap-1">
                                <span className="truncate">{p?.name || `Player #${id}`}</span>
                                <span className="text-zinc-400 text-[10px]">{p?.overall}</span>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {t.cash_adjustment !== 0 && (
                      <div className="text-[11px] text-amber-300 font-semibold">
                        Cash Adjustment: {t.cash_adjustment > 0 ? t.proposing_team : t.receiving_team} pays{' '}
                        {formatMoney(Math.abs(t.cash_adjustment))}
                      </div>
                    )}

                    {canRespond && (
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          onClick={() => handleRespond(t.id, true)}
                          disabled={busy}
                          className="py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Agree (Accept Trade)
                        </button>
                        <button
                          onClick={() => handleRespond(t.id, false)}
                          disabled={busy}
                          className="py-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/40 text-rose-300 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Disagree (Reject)
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Dual-Pane Trade Builder */}
        <section className="grid lg:grid-cols-2 gap-5">
          {/* Left Pane: Proposing Team */}
          <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl overflow-hidden flex flex-col">
            <div className="p-4 border-b border-zinc-800 bg-zinc-950/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <TeamBadge code={fromTeamCode} size="md" />
                <div>
                  <div className="text-[10px] font-bold uppercase text-emerald-400">Your Side (Offering)</div>
                  {isHost ? (
                    <select
                      value={fromTeamCode}
                      onChange={(e) => setFromTeamCode(e.target.value)}
                      className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-sm font-bold text-white mt-0.5"
                    >
                      {room.franchises.map((f) => (
                        <option key={f.team_code} value={f.team_code}>
                          {f.team_code} — {f.franchise_director_name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="font-black text-white text-sm">{fromTeam?.name}</div>
                  )}
                </div>
              </div>
              <div className="text-right text-xs">
                <div className="font-black text-emerald-400 tabular-nums">
                  {formatMoney(fromTeam?.remaining_purse || 0)}
                </div>
                <div className="text-[10px] text-zinc-500 tabular-nums">
                  {fromTeam?.squad_count}/{room.max_squad_size} • {fromTeam?.overseas_count} OS
                </div>
              </div>
            </div>

            <div className="p-3 space-y-1.5 max-h-[420px] overflow-y-auto">
              {(fromTeam?.squad || []).length === 0 ? (
                <div className="text-center py-10 text-zinc-500 text-xs">No players in squad</div>
              ) : (
                fromTeam.squad.map((p) => {
                  const selected = offeredIds.includes(p.id);
                  const role = getRoleFromSet(p.auction_set);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleOffered(p.id)}
                      className={`w-full px-3 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                        selected
                          ? 'bg-emerald-500/15 border-emerald-500 ring-1 ring-emerald-500/30'
                          : 'bg-zinc-950 border-zinc-800 hover:border-zinc-700'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-white truncate">{p.name}</span>
                          {p.nationality_type === 'OVERSEAS' && <Plane className="w-3 h-3 text-sky-400 shrink-0" />}
                          {p.acquired_via === 'TRADE' && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                              TRADED
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-1">
                          <span className={`text-[9px] px-1.5 py-0.2 rounded border font-bold ${ROLE_BADGE_STYLES[role]}`}>
                            {role}
                          </span>
                          <span className="text-[10px] text-zinc-500 tabular-nums">
                            BAT {p.bat_rating} • BWL {p.bowl_rating} • OVR {p.overall}
                          </span>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-zinc-300 tabular-nums shrink-0">
                        {formatMoney(p.sold_price)}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Pane: Rival Franchise */}
          <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl overflow-hidden flex flex-col">
            <div className="p-4 border-b border-zinc-800 bg-zinc-950/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <TeamBadge code={toTeamCode} size="md" />
                <div>
                  <div className="text-[10px] font-bold uppercase text-sky-400 flex items-center gap-1">
                    Target Franchise {toTeam?.is_ai && <Bot className="w-3 h-3" />}
                  </div>
                  <select
                    value={toTeamCode}
                    onChange={(e) => setToTeamCode(e.target.value)}
                    className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-sm font-bold text-white mt-0.5"
                  >
                    {room.franchises
                      .filter((f) => f.team_code !== fromTeamCode)
                      .map((f) => (
                        <option key={f.team_code} value={f.team_code}>
                          {f.team_code} — {f.franchise_director_name} {f.is_ai ? '(AI)' : ''}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
              <div className="text-right text-xs">
                <div className="font-black text-emerald-400 tabular-nums">
                  {formatMoney(toTeam?.remaining_purse || 0)}
                </div>
                <div className="text-[10px] text-zinc-500 tabular-nums">
                  {toTeam?.squad_count}/{room.max_squad_size} • {toTeam?.overseas_count} OS
                </div>
              </div>
            </div>

            <div className="p-3 space-y-1.5 max-h-[420px] overflow-y-auto">
              {(toTeam?.squad || []).length === 0 ? (
                <div className="text-center py-10 text-zinc-500 text-xs">No players in squad</div>
              ) : (
                toTeam.squad.map((p) => {
                  const selected = requestedIds.includes(p.id);
                  const role = getRoleFromSet(p.auction_set);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleRequested(p.id)}
                      className={`w-full px-3 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                        selected
                          ? 'bg-sky-500/15 border-sky-500 ring-1 ring-sky-500/30'
                          : 'bg-zinc-950 border-zinc-800 hover:border-zinc-700'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-white truncate">{p.name}</span>
                          {p.nationality_type === 'OVERSEAS' && <Plane className="w-3 h-3 text-sky-400 shrink-0" />}
                        </div>
                        <div className="flex items-center gap-2 mt-1">
                          <span className={`text-[9px] px-1.5 py-0.2 rounded border font-bold ${ROLE_BADGE_STYLES[role]}`}>
                            {role}
                          </span>
                          <span className="text-[10px] text-zinc-500 tabular-nums">
                            BAT {p.bat_rating} • BWL {p.bowl_rating} • OVR {p.overall}
                          </span>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-zinc-300 tabular-nums shrink-0">
                        {formatMoney(p.sold_price)}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </section>

        {/* Cash Adjustment + Validation Footer */}
        <section className="bg-zinc-900/95 border border-zinc-800 rounded-2xl p-5 space-y-4">
          <div className="grid md:grid-cols-2 gap-4 items-center">
            <div>
              <div className="flex items-center justify-between text-xs font-bold text-zinc-300 mb-2">
                <span>Optional Cash Adjustment</span>
                <span className="text-amber-300 tabular-nums">
                  {cashLakhs === 0
                    ? '₹0 (Straight Swap)'
                    : cashLakhs > 0
                    ? `${fromTeamCode} pays ${formatMoney(cashLakhs)}`
                    : `${toTeamCode} pays ${formatMoney(Math.abs(cashLakhs))}`}
                </span>
              </div>
              <input
                type="range"
                min={-1500}
                max={1500}
                step={25}
                value={cashLakhs}
                onChange={(e) => setCashLakhs(Number(e.target.value))}
                className="w-full accent-emerald-500 cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-zinc-500 mt-1">
                <span>{toTeamCode} pays ₹15 Cr</span>
                <span>₹0</span>
                <span>{fromTeamCode} pays ₹15 Cr</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-[11px]">
              <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-2.5">
                <div className="font-bold text-white mb-1">{fromTeamCode} After Trade</div>
                <div className="text-zinc-400 tabular-nums">
                  Purse: <strong className={preview.fromPurseAfter < 0 ? 'text-rose-400' : 'text-emerald-400'}>{formatMoney(preview.fromPurseAfter ?? fromTeam?.remaining_purse)}</strong>
                </div>
                <div className="text-zinc-400 tabular-nums">
                  Squad: {preview.fromSquadAfter ?? fromTeam?.squad_count}/{room.max_squad_size} • OS: {preview.fromOsAfter ?? fromTeam?.overseas_count}/{room.max_overseas_squad}
                </div>
              </div>
              <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-2.5">
                <div className="font-bold text-white mb-1">{toTeamCode} After Trade</div>
                <div className="text-zinc-400 tabular-nums">
                  Purse: <strong className={preview.toPurseAfter < 0 ? 'text-rose-400' : 'text-emerald-400'}>{formatMoney(preview.toPurseAfter ?? toTeam?.remaining_purse)}</strong>
                </div>
                <div className="text-zinc-400 tabular-nums">
                  Squad: {preview.toSquadAfter ?? toTeam?.squad_count}/{room.max_squad_size} • OS: {preview.toOsAfter ?? toTeam?.overseas_count}/{room.max_overseas_squad}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-zinc-800">
            <div className="text-xs">
              {preview.valid ? (
                <span className="text-emerald-400 font-semibold">
                  ✓ Trade valid! Offering {offeredIds.length} player(s) for {requestedIds.length} player(s).
                </span>
              ) : (
                <span className="text-amber-300">{preview.reason}</span>
              )}
            </div>
            <button
              onClick={handlePropose}
              disabled={!preview.valid || busy}
              className="px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-black text-sm flex items-center gap-2 transition cursor-pointer"
            >
              <Repeat2 className="w-4 h-4" />
              {busy ? 'Sending...' : `Propose Trade to ${toTeamCode}`}
            </button>
          </div>
        </section>

        {/* Trade History Log */}
        {room.trades.length > 0 && (
          <section className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-5 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
              Trade Activity Log ({room.trades.length})
            </h3>
            <div className="space-y-2">
              {room.trades.map((t) => (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <TeamBadge code={t.proposing_team} size="xs" />
                    <ArrowLeftRight className="w-3.5 h-3.5 text-zinc-500" />
                    <TeamBadge code={t.receiving_team} size="xs" />
                    <span className="text-zinc-300">
                      {t.offered_player_ids.map((id) => playerLookup.get(id)?.name || `#${id}`).join(', ') || 'Cash'}
                      {' ⇄ '}
                      {t.requested_player_ids.map((id) => playerLookup.get(id)?.name || `#${id}`).join(', ') || 'Cash'}
                      {t.cash_adjustment !== 0 && ` (+${formatMoney(Math.abs(t.cash_adjustment))})`}
                    </span>
                  </div>
                  <span
                    className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                      t.status === 'ACCEPTED'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : t.status === 'REJECTED'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {t.status}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
