import React, { useState, useMemo } from 'react';
import {
  Trophy,
  Users,
  Repeat2,
  Star,
  ArrowLeftRight,
  Plane,
  ChevronDown,
  ChevronUp,
  Smartphone,
  Globe,
  Play,
} from 'lucide-react';
import { api } from '../lib/api.js';
import {
  formatMoney,
  getRoleFromSet,
  POOL_LABELS,
  ROLE_BADGE_STYLES,
} from '../lib/constants.js';
import { TeamBadge } from './TeamBadge.jsx';
import { BrandLogo } from './BrandLogo.jsx';

export function AuctionSummary({ room, isHost = false, onTournamentLaunched, onOpenTrades, onOpenNextSeason, onBack }) {
  const [tab, setTab] = useState('squads');
  const [expanded, setExpanded] = useState(room.franchises[0]?.team_code || null);
  const [fullSeason, setFullSeason] = useState(true);
  const [busyMode, setBusyMode] = useState(null);
  const [error, setError] = useState('');

  const allPlayers = useMemo(() => {
    const list = [];
    for (const f of room.franchises) {
      for (const p of f.squad) list.push({ ...p, team_code: f.team_code, director_name: f.franchise_director_name });
    }
    return list;
  }, [room.franchises]);

  const topBuys = useMemo(
    () => [...allPlayers].sort((a, b) => b.sold_price - a.sold_price).slice(0, 15),
    [allPlayers]
  );

  const acceptedTrades = useMemo(
    () => room.trades.filter((t) => t.status === 'ACCEPTED'),
    [room.trades]
  );

  const totalSpent = useMemo(
    () => room.franchises.reduce((sum, f) => sum + f.spent, 0),
    [room.franchises]
  );

  const ratedTeams = useMemo(
    () =>
      [...room.franchises]
        .map((f) => ({
          ...f,
          strength: Math.min(
            99,
            Math.round(f.avg_rating * 0.88 + Math.min(12, (f.squad_count / room.max_squad_size) * 12))
          ),
        }))
        .sort((a, b) => b.strength - a.strength),
    [room.franchises, room.max_squad_size]
  );

  const launchTournament = async (mode) => {
    setBusyMode(mode);
    setError('');
    try {
      const overview = await api.startTournament(room.room_code, mode, fullSeason);
      onTournamentLaunched(overview);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyMode(null);
    }
  };

  return (
    <div className="arena-bg min-h-screen flex flex-col pb-24">
      <header className="border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4 min-w-0">
            <div className="hidden sm:block pr-3 border-r border-zinc-800">
              <BrandLogo size="sm" subtitle="" />
            </div>
            <div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              <span>Season {room.season_no || 1} • Auction Complete</span>
              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[9px] font-black">
                TRADES ALWAYS OPEN
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-white">{room.room_name}</h1>
            <div className="text-xs text-zinc-400 mt-0.5">
              Room <span className="font-mono text-emerald-400">{room.room_code}</span> • {POOL_LABELS[room.pool_type]}
            </div>
          </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenTrades && (
              <button
                onClick={onOpenTrades}
                className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-bold text-amber-300 flex items-center gap-1.5 cursor-pointer"
              >
                <Repeat2 className="w-3.5 h-3.5" /> Open Trades
              </button>
            )}
            {isHost && onOpenNextSeason && (
              <button
                onClick={onOpenNextSeason}
                className="px-3.5 py-2 rounded-xl bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/40 text-xs font-bold text-purple-300 cursor-pointer"
              >
                Season {(room.season_no || 1) + 1} (Mega/Mini)
              </button>
            )}
            <button
              onClick={onBack}
              className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-zinc-300 cursor-pointer"
            >
              Back to Hub
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-5 py-6 space-y-6">
        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
            {error}
          </div>
        )}

        {/* Past Champions Hall */}
        {Array.isArray(room.season_history) && room.season_history.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 bg-zinc-900/80 border border-amber-500/35 rounded-2xl px-4 py-3">
            <span className="text-[11px] font-black uppercase tracking-wider text-amber-300 flex items-center gap-1.5 mr-2">
              <Trophy className="w-3.5 h-3.5" /> Champions Hall
            </span>
            {room.season_history.map((h, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-950 border border-zinc-800 text-xs font-bold text-white"
              >
                <span className="text-amber-400">S{h.season_no}</span>
                <TeamBadge code={h.champion_team} size="xs" />
                <span>{h.champion_team}</span>
                <span className="text-[9px] text-zinc-500">({h.type})</span>
              </span>
            ))}
          </div>
        )}

        {/* Tournament Mode Launcher */}
        <section id="tournament-launcher" className="bg-gradient-to-br from-emerald-500/15 via-zinc-900 to-zinc-900 border border-emerald-500/35 rounded-2xl p-6 space-y-4 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400 mb-1">
                <Trophy className="w-3.5 h-3.5" /> Launch IPL Tournament Season
              </div>
              <h2 className="text-xl font-black text-white">Choose Play Mode for Match Director</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Plays strictly with your exact auctioned &amp; traded squads — full league schedule, Playoffs (Q1, Eliminator, Q2, Final), NRR, Caps &amp; Dynamic Player Rating Growth.
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs text-zinc-300 bg-zinc-950/80 border border-zinc-800 px-3 py-2 rounded-xl cursor-pointer">
              <input
                type="checkbox"
                checked={fullSeason}
                onChange={(e) => setFullSeason(e.target.checked)}
                className="accent-emerald-500"
              />
              Full 70-Match Season (off = 45-Match Quick)
            </label>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <button
              onClick={() => launchTournament('OFFLINE_SINGLE_DEVICE')}
              disabled={busyMode !== null}
              className="text-left p-5 rounded-2xl bg-zinc-950/90 hover:bg-zinc-900 border border-zinc-700 hover:border-emerald-500 transition group cursor-pointer"
            >
              <div className="flex items-center justify-between mb-2">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
                  <Smartphone className="w-5 h-5" />
                </div>
                <span className="text-[10px] font-black px-2.5 py-1 rounded-full bg-emerald-500 text-zinc-950 flex items-center gap-1">
                  <Play className="w-3 h-3 fill-current" />
                  {busyMode === 'OFFLINE_SINGLE_DEVICE' ? 'STARTING...' : 'LAUNCH'}
                </span>
              </div>
              <div className="text-base font-black text-white">Offline Tournament Mode</div>
              <div className="text-xs text-zinc-400 mt-1 leading-relaxed">
                Single Device / Pass-and-Play. Control all 10 teams, set Playing XIs &amp; batting orders, and simulate or play matches interactively on one screen.
              </div>
            </button>

            <button
              onClick={() => launchTournament('ONLINE_MULTI_DEVICE')}
              disabled={busyMode !== null}
              className="text-left p-5 rounded-2xl bg-zinc-950/90 hover:bg-zinc-900 border border-zinc-700 hover:border-sky-500 transition group cursor-pointer"
            >
              <div className="flex items-center justify-between mb-2">
                <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
                  <Globe className="w-5 h-5" />
                </div>
                <span className="text-[10px] font-black px-2.5 py-1 rounded-full bg-sky-500 text-zinc-950 flex items-center gap-1">
                  <Play className="w-3 h-3 fill-current" />
                  {busyMode === 'ONLINE_MULTI_DEVICE' ? 'STARTING...' : 'LAUNCH'}
                </span>
              </div>
              <div className="text-base font-black text-white">Online Tournament Mode</div>
              <div className="text-xs text-zinc-400 mt-1 leading-relaxed">
                Multi-Device Sync via Room Code <span className="font-mono text-sky-300">{room.room_code}</span>. Every Director edits their own Playing XI &amp; batting order live from their device.
              </div>
            </button>
          </div>
        </section>

        {/* KPI Row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
          {[
            { label: 'Franchises', value: '10', icon: Users, color: 'text-white' },
            { label: 'Total Spent', value: formatMoney(totalSpent), icon: Star, color: 'text-emerald-400' },
            { label: 'Top Buy', value: topBuys[0] ? formatMoney(topBuys[0].sold_price) : '₹0', sub: topBuys[0]?.name, icon: Trophy, color: 'text-amber-400' },
            { label: 'Trades Completed', value: String(acceptedTrades.length), icon: Repeat2, color: 'text-sky-400' },
          ].map((k) => (
            <div key={k.label} className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4">
              <div className="flex items-center justify-between text-[11px] font-bold text-zinc-400 uppercase">
                <span>{k.label}</span>
                <k.icon className="w-4 h-4 text-zinc-600" />
              </div>
              <div className={`text-2xl font-black tabular-nums mt-1 ${k.color}`}>{k.value}</div>
              {k.sub && <div className="text-[11px] text-zinc-500 truncate mt-0.5">{k.sub}</div>}
            </div>
          ))}
        </div>

        {/* Summary Tabs */}
        <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl overflow-hidden">
          <div className="flex gap-1 p-1.5 border-b border-zinc-800 bg-zinc-950/60 overflow-x-auto">
            {[
              { id: 'squads', label: 'Final Squads (10)' },
              { id: 'top', label: 'Top Buys' },
              { id: 'trades', label: `Trade Log (${acceptedTrades.length})` },
              { id: 'ratings', label: 'Squad Power Ratings' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                  tab === t.id ? 'bg-emerald-500 text-zinc-950' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="p-4 sm:p-5">
            {tab === 'squads' && (
              <div className="space-y-2.5">
                {room.franchises.map((f) => {
                  const isOpen = expanded === f.team_code;
                  return (
                    <div key={f.team_code} className="bg-zinc-950 border border-zinc-800 rounded-xl overflow-hidden">
                      <button
                        onClick={() => setExpanded(isOpen ? null : f.team_code)}
                        className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-zinc-900/60"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <TeamBadge code={f.team_code} size="md" />
                          <div>
                            <div className="font-black text-sm text-white">{f.name}</div>
                            <div className="text-xs text-zinc-400">
                              Director: <span className="text-zinc-200">{f.franchise_director_name}</span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-4 text-right text-xs">
                          <div>
                            <div className="font-black text-emerald-400 tabular-nums">
                              {formatMoney(f.spent)} spent
                            </div>
                            <div className="text-[10px] text-zinc-500 tabular-nums">
                              {formatMoney(f.remaining_purse)} left • {f.squad_count} players • {f.overseas_count} OS
                            </div>
                          </div>
                          {isOpen ? <ChevronUp className="w-4 h-4 text-zinc-500" /> : <ChevronDown className="w-4 h-4 text-zinc-500" />}
                        </div>
                      </button>

                      {isOpen && (
                        <div className="p-3 border-t border-zinc-800 grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {f.squad.map((p) => {
                            const role = getRoleFromSet(p.auction_set);
                            return (
                              <div key={p.id} className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-zinc-900 border border-zinc-800/80">
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-white flex items-center gap-1 truncate">
                                    {p.name}
                                    {p.nationality_type === 'OVERSEAS' && <Plane className="w-2.5 h-2.5 text-sky-400 shrink-0" />}
                                  </div>
                                  <div className="flex items-center gap-1.5 mt-1">
                                    <span className={`text-[9px] px-1.5 py-0.2 rounded border font-bold ${ROLE_BADGE_STYLES[role]}`}>{role}</span>
                                    <span className="text-[10px] text-zinc-500 tabular-nums">OVR {p.overall}</span>
                                    {p.acquired_via === 'TRADE' && (
                                      <span className="text-[9px] px-1 rounded bg-emerald-500/20 text-emerald-300 font-bold">TRADED</span>
                                    )}
                                  </div>
                                </div>
                                <span className="text-xs font-bold text-emerald-400 tabular-nums shrink-0">
                                  {formatMoney(p.sold_price)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {tab === 'top' && (
              <div className="space-y-2">
                {topBuys.map((p, idx) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-800">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-6 h-6 rounded-full bg-zinc-800 text-xs font-black flex items-center justify-center text-zinc-300">
                        {idx + 1}
                      </span>
                      <TeamBadge code={p.team_code} size="sm" />
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white truncate">{p.name}</div>
                        <div className="text-[11px] text-zinc-500">{p.team_code} • {p.director_name} • OVR {p.overall}</div>
                      </div>
                    </div>
                    <div className="text-base font-black text-emerald-400 tabular-nums">
                      {formatMoney(p.sold_price)}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === 'trades' && (
              <div className="space-y-2">
                {acceptedTrades.length === 0 ? (
                  <div className="text-center py-10 text-sm text-zinc-500">No trades were completed in this room.</div>
                ) : (
                  acceptedTrades.map((t) => (
                    <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs">
                      <div className="flex items-center gap-2.5">
                        <TeamBadge code={t.proposing_team} size="sm" />
                        <ArrowLeftRight className="w-4 h-4 text-emerald-400" />
                        <TeamBadge code={t.receiving_team} size="sm" />
                        <span className="text-zinc-300">
                          {t.offered_player_ids.length} player(s) ⇄ {t.requested_player_ids.length} player(s)
                          {t.cash_adjustment !== 0 && ` • Cash: ${formatMoney(Math.abs(t.cash_adjustment))}`}
                        </span>
                      </div>
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
                        COMPLETED
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === 'ratings' && (
              <div className="grid sm:grid-cols-2 gap-3">
                {ratedTeams.map((f, idx) => (
                  <div key={f.team_code} className="flex items-center justify-between gap-3 p-4 rounded-xl bg-zinc-950 border border-zinc-800">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black ${idx === 0 ? 'bg-amber-500 text-zinc-950' : idx < 4 ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-800 text-zinc-400'}`}>
                        {idx + 1}
                      </span>
                      <TeamBadge code={f.team_code} size="md" />
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white truncate">{f.name}</div>
                        <div className="text-[11px] text-zinc-500">{f.squad_count} players • Avg {f.avg_rating}</div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-2xl font-black text-emerald-400 tabular-nums">{f.strength}</div>
                      <div className="text-[9px] uppercase text-zinc-500 font-bold">/ 100</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
