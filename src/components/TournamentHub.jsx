import React, { useState, useEffect, useMemo } from 'react';
import {
  Home,
  Users,
  Calendar,
  Table2,
  BarChart3,
  Trophy,
  Play,
  FastForward,
  Plane,
  Crown,
  Zap,
  ArrowUp,
  ArrowDown,
  Save,
  Sparkles,
  FileText,
  X,
  ArrowLeft,
  Smartphone,
  Globe,
  Repeat2,
} from 'lucide-react';
import { api } from '../lib/api.js';
import {
  formatNRR,
  formatOvers,
  getRoleFromSet,
  ROLE_BADGE_STYLES,
} from '../lib/constants.js';
import { TeamBadge } from './TeamBadge.jsx';
import { MatchDirector } from './MatchDirector.jsx';
import { BrandLogo } from './BrandLogo.jsx';

export function TournamentHub({
  room,
  user,
  tournament: initialTournament,
  onSnapshot,
  onTournamentUpdate,
  onShowSummary,
  onOpenTrades,
  onOpenNextSeason,
  onBack,
  onSyncMatch,
}) {
  const isHost = Number(room.creator_id) === Number(user.id);
  const [tournament, setTournament] = useState(initialTournament);
  const [nav, setNav] = useState('home');
  const [activeMatch, setActiveMatch] = useState(null);
  const [viewingScorecard, setViewingScorecard] = useState(null);
  const [schedFilter, setSchedFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const myFranchise = room.franchises.find((f) => Number(f.director_user_id) === Number(user.id));
  const isOffline = tournament?.mode === 'OFFLINE_SINGLE_DEVICE';
  const [selectedTeamCode, setSelectedTeamCode] = useState(
    myFranchise?.team_code || room.franchises[0]?.team_code || 'CSK'
  );

  // Sync tournament prop updates
  useEffect(() => {
    if (initialTournament) setTournament(initialTournament);
  }, [initialTournament]);

  const refreshTournament = async () => {
    try {
      const ov = await api.getTournament(room.room_code);
      if (ov) {
        setTournament(ov);
        onTournamentUpdate?.(ov);
      }
    } catch {
      // silent
    }
  };

  // Lineup editor local state
  const selectedTeam = room.franchises.find((f) => f.team_code === selectedTeamCode);
  const [xiIds, setXiIds] = useState([]);
  const [subIds, setSubIds] = useState([]);
  const [captainId, setCaptainId] = useState(null);
  const [wkId, setWkId] = useState(null);

  useEffect(() => {
    if (!selectedTeam) return;
    const xi = selectedTeam.squad
      .filter((p) => p.is_in_playing_xi)
      .sort((a, b) => (a.batting_order || 99) - (b.batting_order || 99));
    const subs = selectedTeam.squad.filter((p) => p.is_impact_sub);
    setXiIds(xi.map((p) => p.id));
    setSubIds(subs.map((p) => p.id));
    setCaptainId(selectedTeam.squad.find((p) => p.is_captain)?.id || xi[0]?.id || null);
    setWkId(selectedTeam.squad.find((p) => p.is_wk)?.id || xi.find((p) => getRoleFromSet(p.auction_set) === 'WK')?.id || xi[0]?.id || null);
  }, [selectedTeamCode, room.franchises]);

  const canEditSelected = useMemo(() => {
    if (isOffline) return true;
    return Number(selectedTeam?.director_user_id) === Number(user.id) || (Number(room.creator_id) === Number(user.id) && selectedTeam?.is_ai);
  }, [isOffline, selectedTeam, user.id, room.creator_id]);

  const playerMap = useMemo(() => {
    const m = new Map();
    for (const p of selectedTeam?.squad || []) m.set(p.id, p);
    return m;
  }, [selectedTeam]);

  const xiOsCount = xiIds.filter((id) => playerMap.get(id)?.nationality_type === 'OVERSEAS').length;

  const moveXi = (idx, dir) => {
    const next = [...xiIds];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    setXiIds(next);
  };

  const togglePlayerSlot = (pid) => {
    if (!canEditSelected) return;
    const p = playerMap.get(pid);
    if (xiIds.includes(pid)) {
      setXiIds((prev) => prev.filter((x) => x !== pid));
    } else if (xiIds.length < 11) {
      if (p?.nationality_type === 'OVERSEAS' && xiOsCount >= room.max_overseas_xi) {
        setError(`Playing XI can only have ${room.max_overseas_xi} overseas players.`);
        return;
      }
      setXiIds((prev) => [...prev, pid]);
    }
  };

  const saveLineup = async () => {
    setBusy(true);
    setError('');
    try {
      const snap = await api.saveLineup(room.room_code, selectedTeamCode, {
        xi_ids: xiIds,
        sub_ids: subIds,
        captain_id: captainId,
        wk_id: wkId,
      });
      onSnapshot(snap);
      setToast(`${selectedTeamCode} lineup saved to PostgreSQL!`);
      setTimeout(() => setToast(''), 2500);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const autoLineup = async () => {
    setBusy(true);
    setError('');
    try {
      const snap = await api.autoLineup(room.room_code, selectedTeamCode);
      onSnapshot(snap);
      setToast(`${selectedTeamCode} auto-selected balanced XI & Impact Subs.`);
      setTimeout(() => setToast(''), 2500);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const simMatch = async (matchId) => {
    setBusy(true);
    setError('');
    try {
      const ov = await api.simulateMatch(tournament.id, matchId);
      setTournament(ov);
      onTournamentUpdate?.(ov);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const simBatch = async (count) => {
    setBusy(true);
    setError('');
    try {
      const ov = await api.simulateBatch(tournament.id, count);
      setTournament(ov);
      onTournamentUpdate?.(ov);
      setToast(`Simulated ${count} match(es)! Standings & Caps updated.`);
      setTimeout(() => setToast(''), 3000);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (activeMatch) {
    const hSq = room.franchises.find((f) => f.team_code === activeMatch.home_team)?.squad || [];
    const aSq = room.franchises.find((f) => f.team_code === activeMatch.away_team)?.squad || [];
    if (hSq.length < 2 || aSq.length < 2) {
      return (
        <div className="arena-bg min-h-screen flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-amber-500/40 rounded-2xl max-w-md w-full p-6 text-center space-y-4 shadow-2xl">
            <Trophy className="w-10 h-10 text-amber-400 mx-auto" />
            <h2 className="text-lg font-black text-white">Walkover Match Available</h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              <strong className="text-white">{activeMatch.home_team}</strong> ({hSq.length} players) vs{' '}
              <strong className="text-white">{activeMatch.away_team}</strong> ({aSq.length} players). Simulate to record the result / walkover automatically!
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={() => setActiveMatch(null)}
                className="py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 cursor-pointer"
              >
                Back
              </button>
              <button
                onClick={async () => {
                  await simMatch(activeMatch.id);
                  setActiveMatch(null);
                }}
                disabled={busy}
                className="py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-black cursor-pointer"
              >
                {busy ? 'Simulating...' : 'Record Result'}
              </button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <MatchDirector
        room={room}
        tournament={tournament}
        match={activeMatch}
        onSyncMatch={onSyncMatch}
        onCompleted={(ov) => {
          setTournament(ov);
          onTournamentUpdate?.(ov);
        }}
        onExit={() => {
          setActiveMatch(null);
          refreshTournament();
        }}
      />
    );
  }

  const nextMatch = tournament.matches.find((m) => m.status !== 'COMPLETED');
  const completedMatches = tournament.matches.filter((m) => m.status === 'COMPLETED');
  const leagueMatches = tournament.matches.filter((m) => m.stage === 'LEAGUE');
  const playoffMatches = tournament.matches.filter((m) => m.stage !== 'LEAGUE');
  const myStanding = tournament.standings.find((s) => s.team_code === (myFranchise?.team_code || selectedTeamCode));

  const navItems = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'squad', label: 'Squad & XI', icon: Users },
    { id: 'schedule', label: 'Schedule', icon: Calendar },
    { id: 'table', label: 'Points Table', icon: Table2 },
    { id: 'playoffs', label: 'Playoffs', icon: Trophy },
    { id: 'stats', label: 'Caps & Stats', icon: BarChart3 },
  ];

  return (
    <div className="arena-bg min-h-screen flex flex-col lg:flex-row pb-24">
      {/* Persistent Sidebar */}
      <aside className="lg:w-60 lg:min-h-screen border-b lg:border-b-0 lg:border-r border-zinc-800 bg-zinc-950/90 flex flex-col shrink-0">
        <div className="p-4 border-b border-zinc-800 space-y-3">
          <BrandLogo size="md" subtitle="Match Director" />
          <div className="flex items-center gap-2.5 p-2 rounded-xl bg-zinc-900/90 border border-zinc-800">
            <TeamBadge code={myFranchise?.team_code || selectedTeamCode} size="sm" />
            <div className="min-w-0">
              <div className="text-[11px] font-black text-white truncate">{room.room_name}</div>
              <div className="text-[10px] text-emerald-400 flex items-center gap-1 font-bold mt-0.5">
                {isOffline ? <Smartphone className="w-3 h-3" /> : <Globe className="w-3 h-3" />}
                {isOffline ? 'OFFLINE PASS-PLAY' : 'ONLINE SYNC'}
              </div>
            </div>
          </div>
        </div>

        <nav className="flex lg:flex-col overflow-x-auto lg:overflow-visible p-2 gap-1 flex-1">
          {navItems.map((it) => {
            const active = nav === it.id;
            const Icon = it.icon;
            return (
              <button
                key={it.id}
                onClick={() => setNav(it.id)}
                className={`shrink-0 flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                    : 'text-zinc-400 hover:text-white hover:bg-zinc-900 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4" />
                {it.label}
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:flex flex-col gap-1.5 p-3 border-t border-zinc-800">
          {onOpenTrades && (
            <button
              onClick={onOpenTrades}
              className="w-full py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-xs font-bold text-amber-300 flex items-center gap-2 cursor-pointer"
            >
              <Repeat2 className="w-3.5 h-3.5" /> Open Trade Desk
            </button>
          )}
          <button
            onClick={onShowSummary}
            className="w-full py-2 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-xs font-semibold text-zinc-300 flex items-center gap-2 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" /> Auction Summary
          </button>
          <button
            onClick={onBack}
            className="w-full py-2 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-xs font-semibold text-zinc-400 flex items-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Exit to Hub
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Utility Bar */}
        <header className="border-b border-zinc-800 bg-zinc-950/75 backdrop-blur sticky top-0 z-20 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-bold text-zinc-400 flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-full bg-purple-500/20 border border-purple-500/40 text-purple-300 text-[10px] font-black">
              SEASON {tournament.season_no || room.season_no || 1}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-white">
              {completedMatches.length}/{tournament.matches.length} Played
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px] font-black">
              {tournament.status}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {nextMatch && (
              <>
                <button
                  onClick={() => simBatch(1)}
                  disabled={busy}
                  className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 cursor-pointer"
                >
                  Sim Next
                </button>
                <button
                  onClick={() => simBatch(Math.max(1, leagueMatches.length - completedMatches.length))}
                  disabled={busy || tournament.status !== 'LEAGUE'}
                  className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-bold text-zinc-200 flex items-center gap-1 cursor-pointer"
                >
                  <FastForward className="w-3.5 h-3.5" /> Sim League
                </button>
                <button
                  onClick={() => setActiveMatch(nextMatch)}
                  className="px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" /> Play Match #{nextMatch.match_no}
                </button>
              </>
            )}
          </div>
        </header>

        <main className="flex-1 p-5 space-y-5 max-w-6xl w-full mx-auto">
          {error && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">{error}</div>}
          {toast && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs">{toast}</div>}

          {/* Champion Banner + Next Season (Mega / Mini Auction) Prompt */}
          {tournament.champion_team && (
            <div className="bg-gradient-to-r from-amber-500/20 via-yellow-500/10 to-purple-500/20 border border-amber-500/45 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-xl">
              <div className="flex items-center gap-4">
                <Trophy className="w-10 h-10 text-amber-400" />
                <div>
                  <div className="text-xs font-black uppercase tracking-wider text-amber-300">
                    Season {tournament.season_no || room.season_no || 1} Champions
                  </div>
                  <div className="text-2xl font-black text-white flex items-center gap-2 mt-0.5">
                    <TeamBadge code={tournament.champion_team} size="sm" />
                    {tournament.standings.find((s) => s.team_code === tournament.champion_team)?.name || tournament.champion_team}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs font-bold px-3 py-1.5 rounded-full bg-amber-500 text-zinc-950">
                  IPL TROPHY WINNER
                </span>
                {isHost && onOpenNextSeason && (
                  <button
                    onClick={onOpenNextSeason}
                    className="px-4 py-2 rounded-xl bg-purple-500 hover:bg-purple-400 text-white text-xs font-black flex items-center gap-1.5 shadow-lg shadow-purple-500/30 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Start Season {(tournament.season_no || room.season_no || 1) + 1} (Mega / Mini)
                  </button>
                )}
              </div>
            </div>
          )}

          {/* HOME */}
          {nav === 'home' && (
            <div className="space-y-5">
              <div className="grid md:grid-cols-3 gap-4">
                <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5">
                  <div className="text-[11px] font-bold uppercase text-zinc-400">Next Fixture</div>
                  {nextMatch ? (
                    <div className="mt-3 space-y-2">
                      <div className="flex items-center gap-3">
                        <TeamBadge code={nextMatch.home_team} size="md" />
                        <span className="text-xs font-bold text-zinc-500">vs</span>
                        <TeamBadge code={nextMatch.away_team} size="md" />
                      </div>
                      <div className="text-xs text-zinc-400">{nextMatch.venue}</div>
                      <button
                        onClick={() => setActiveMatch(nextMatch)}
                        className="mt-1 px-3 py-1.5 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-black cursor-pointer"
                      >
                        Open Match Director
                      </button>
                    </div>
                  ) : (
                    <div className="text-sm text-emerald-400 font-bold mt-3">Season Completed!</div>
                  )}
                </div>

                <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5">
                  <div className="text-[11px] font-bold uppercase text-zinc-400">Standing ({myStanding?.team_code})</div>
                  <div className="text-3xl font-black text-white mt-2 tabular-nums">
                    #{myStanding?.rank || '-'}
                  </div>
                  <div className="text-xs text-zinc-400 mt-1 tabular-nums">
                    {myStanding?.points || 0} pts • NRR{' '}
                    <strong className={myStanding?.nrr >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {formatNRR(myStanding?.nrr)}
                    </strong>
                  </div>
                </div>

                <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5">
                  <div className="text-[11px] font-bold uppercase text-zinc-400">Recent Form</div>
                  <div className="flex items-center gap-1.5 mt-3">
                    {(myStanding?.form || []).length === 0 ? (
                      <span className="text-xs text-zinc-500">No matches played yet</span>
                    ) : (
                      myStanding.form.map((r, i) => (
                        <span
                          key={i}
                          className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-black ${
                            r === 'W' ? 'bg-emerald-500 text-zinc-950' : r === 'L' ? 'bg-rose-500/80 text-white' : 'bg-zinc-700 text-white'
                          }`}
                        >
                          {r}
                        </span>
                      ))
                    )}
                  </div>
                  <div className="text-xs text-zinc-500 mt-2">
                    {myStanding?.won || 0}W - {myStanding?.lost || 0}L
                  </div>
                </div>
              </div>

              {/* Latest Results Feed */}
              <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">Recent Headlines</h3>
                {completedMatches.length === 0 ? (
                  <div className="text-sm text-zinc-500 py-8 text-center border border-dashed border-zinc-800 rounded-xl">
                    Play or simulate Match #1 to kick off the season!
                  </div>
                ) : (
                  <div className="space-y-2">
                    {[...completedMatches].reverse().slice(0, 8).map((m) => (
                      <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-800">
                        <div className="flex items-center gap-3">
                          <TeamBadge code={m.home_team} size="sm" />
                          <span className="text-xs font-mono text-zinc-300 tabular-nums">
                            {m.home_runs}/{m.home_wickets} ({formatOvers(m.home_balls)})
                          </span>
                          <span className="text-[10px] text-zinc-600">vs</span>
                          <TeamBadge code={m.away_team} size="sm" />
                          <span className="text-xs font-mono text-zinc-300 tabular-nums">
                            {m.away_runs}/{m.away_wickets} ({formatOvers(m.away_balls)})
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-xs font-bold text-emerald-400">{m.result_summary}</span>
                          <button
                            onClick={() => setViewingScorecard(m)}
                            className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
                          >
                            Scorecard
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SQUAD & PLAYING XI */}
          {nav === 'squad' && selectedTeam && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
                <div className="flex items-center gap-3">
                  <TeamBadge code={selectedTeamCode} size="md" />
                  <select
                    value={selectedTeamCode}
                    onChange={(e) => setSelectedTeamCode(e.target.value)}
                    className="bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm font-bold text-white"
                  >
                    {room.franchises.map((f) => (
                      <option key={f.team_code} value={f.team_code}>
                        {f.team_code} — {f.franchise_director_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={`px-2.5 py-1 rounded-lg font-bold border ${xiIds.length === 11 ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-amber-500/15 border-amber-500/40 text-amber-300'}`}>
                    XI: {xiIds.length}/11
                  </span>
                  <span className={`px-2.5 py-1 rounded-lg font-bold border ${xiOsCount <= room.max_overseas_xi ? 'bg-sky-500/15 border-sky-500/40 text-sky-300' : 'bg-rose-500/15 border-rose-500/40 text-rose-300'}`}>
                    OS: {xiOsCount}/{room.max_overseas_xi}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg font-bold border bg-zinc-950 border-zinc-800 text-zinc-300">
                    Squad: {selectedTeam.squad_count}
                  </span>
                  {canEditSelected && (
                    <>
                      <button
                        onClick={autoLineup}
                        disabled={busy}
                        className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-emerald-400" /> Auto Pick
                      </button>
                      <button
                        onClick={saveLineup}
                        disabled={busy}
                        className="px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black flex items-center gap-1 cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" /> Save Lineup
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Playing XI */}
              <div className="bg-zinc-900 border border-emerald-500/30 rounded-2xl p-4 space-y-2">
                <h3 className="text-xs font-black uppercase tracking-wider text-emerald-400">
                  Playing XI ({xiIds.length}/11) — Performers gain ▲ rating boosts after matches!
                </h3>
                {xiIds.map((id, idx) => {
                  const p = playerMap.get(id);
                  if (!p) return null;
                  const role = getRoleFromSet(p.auction_set);
                  return (
                    <div key={id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono text-zinc-500 w-5">{idx + 1}.</span>
                        <span className="font-bold text-white truncate">{p.name}</span>
                        {p.nationality_type === 'OVERSEAS' && <Plane className="w-3 h-3 text-sky-400 shrink-0" />}
                        <span className={`text-[9px] px-1.5 py-0.2 rounded border font-bold ${ROLE_BADGE_STYLES[role]}`}>{role}</span>
                        <span className="text-zinc-500 tabular-nums hidden sm:inline">BAT {p.bat_rating} • BWL {p.bowl_rating}</span>
                        {Number(p.total_rating_boost) > 0 && (
                          <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-black tabular-nums">
                            ▲ +{p.total_rating_boost}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => canEditSelected && setCaptainId(id)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-black cursor-pointer ${captainId === id ? 'bg-amber-500 text-zinc-950' : 'bg-zinc-800 text-zinc-500'}`}
                          title="Set Captain"
                        >
                          C
                        </button>
                        <button
                          onClick={() => canEditSelected && setWkId(id)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-black cursor-pointer ${wkId === id ? 'bg-sky-500 text-zinc-950' : 'bg-zinc-800 text-zinc-500'}`}
                          title="Set Wicket-Keeper"
                        >
                          WK
                        </button>
                        {canEditSelected && (
                          <>
                            <button onClick={() => moveXi(idx, -1)} className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"><ArrowUp className="w-3 h-3" /></button>
                            <button onClick={() => moveXi(idx, 1)} className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"><ArrowDown className="w-3 h-3" /></button>
                            <button onClick={() => togglePlayerSlot(id)} className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 text-[10px] font-bold cursor-pointer">Drop</button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Bench */}
              <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">Bench ({selectedTeam.squad.filter((p) => !xiIds.includes(p.id)).length})</h3>
                <div className="grid sm:grid-cols-2 gap-2">
                  {selectedTeam.squad
                    .filter((p) => !xiIds.includes(p.id))
                    .map((p) => (
                      <div key={p.id} className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-semibold text-zinc-300 truncate">{p.name}</span>
                          {p.nationality_type === 'OVERSEAS' && <Plane className="w-3 h-3 text-sky-400 shrink-0" />}
                          {Number(p.total_rating_boost) > 0 && (
                            <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-black">
                              ▲ +{p.total_rating_boost}
                            </span>
                          )}
                        </div>
                        {canEditSelected && xiIds.length < 11 && (
                          <button onClick={() => togglePlayerSlot(p.id)} className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-bold cursor-pointer">
                            + XI
                          </button>
                        )}
                      </div>
                    ))}
                </div>
              </div>
            </div>
          )}

          {/* SCHEDULE */}
          {nav === 'schedule' && (
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
              <div className="p-4 border-b border-zinc-800 flex items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  {['all', 'mine', 'playoffs'].map((f) => (
                    <button
                      key={f}
                      onClick={() => setSchedFilter(f)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize cursor-pointer ${
                        schedFilter === f ? 'bg-emerald-500 text-zinc-950' : 'bg-zinc-950 text-zinc-400'
                      }`}
                    >
                      {f === 'mine' ? 'My Team' : f}
                    </button>
                  ))}
                </div>
              </div>
              <div className="overflow-x-auto max-h-[620px] overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="sticky top-0 bg-zinc-950 text-[10px] uppercase text-zinc-500 border-b border-zinc-800">
                    <tr>
                      <th className="py-2.5 px-4">#</th>
                      <th className="py-2.5 px-3">Match</th>
                      <th className="py-2.5 px-3 hidden md:table-cell">Venue</th>
                      <th className="py-2.5 px-3">Result / Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tournament.matches
                      .filter((m) => {
                        if (schedFilter === 'mine') {
                          const tc = myFranchise?.team_code || selectedTeamCode;
                          return m.home_team === tc || m.away_team === tc;
                        }
                        if (schedFilter === 'playoffs') return m.stage !== 'LEAGUE';
                        return true;
                      })
                      .map((m) => (
                        <tr key={m.id} className="border-b border-zinc-800/50 hover:bg-zinc-800/20">
                          <td className="py-2.5 px-4 font-mono text-zinc-500">
                            {m.stage !== 'LEAGUE' ? m.stage.replace('_', ' ') : `#${m.match_no}`}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2 font-bold text-white">
                              <TeamBadge code={m.home_team} size="xs" />
                              <span>{m.home_team}</span>
                              <span className="text-zinc-500 font-normal">vs</span>
                              <span>{m.away_team}</span>
                              <TeamBadge code={m.away_team} size="xs" />
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-zinc-400 hidden md:table-cell truncate max-w-[240px]">
                            {m.venue}
                          </td>
                          <td className="py-2.5 px-3">
                            {m.status === 'COMPLETED' ? (
                              <div className="flex items-center gap-2">
                                <span className="text-emerald-400 font-semibold">{m.result_summary}</span>
                                <button
                                  onClick={() => setViewingScorecard(m)}
                                  className="px-2 py-0.5 rounded bg-zinc-800 text-[10px] font-bold text-zinc-300 cursor-pointer"
                                >
                                  Card
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <button
                                  onClick={() => setActiveMatch(m)}
                                  className="px-2.5 py-1 rounded bg-emerald-500 text-zinc-950 font-black text-[11px] cursor-pointer"
                                >
                                  Play
                                </button>
                                <button
                                  onClick={() => simMatch(m.id)}
                                  disabled={busy}
                                  className="px-2.5 py-1 rounded bg-zinc-800 text-zinc-200 font-bold text-[11px] cursor-pointer"
                                >
                                  Sim
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* POINTS TABLE */}
          {nav === 'table' && (
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
                <h2 className="font-black text-white">IPL Points Table</h2>
                <span className="text-[11px] text-zinc-400">Top 4 qualify for Playoffs • Accurate NRR</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left tabular-nums">
                  <thead className="bg-zinc-950 text-[10px] uppercase text-zinc-500 border-b border-zinc-800">
                    <tr>
                      <th className="py-3 px-4">#</th>
                      <th className="py-3 px-3">Team</th>
                      <th className="py-3 px-3 text-center">P</th>
                      <th className="py-3 px-3 text-center">W</th>
                      <th className="py-3 px-3 text-center">L</th>
                      <th className="py-3 px-3 text-right">NRR</th>
                      <th className="py-3 px-4 text-center">Pts</th>
                      <th className="py-3 px-4 text-center hidden sm:table-cell">Form</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tournament.standings.map((row) => (
                      <tr
                        key={row.team_code}
                        className={`border-b border-zinc-800/50 ${
                          row.rank === 1
                            ? 'bg-amber-500/10'
                            : row.rank <= 4
                            ? 'bg-emerald-500/5'
                            : ''
                        }`}
                      >
                        <td className="py-3 px-4 font-black">
                          <span className={row.rank <= 4 ? 'text-emerald-400' : 'text-zinc-500'}>{row.rank}</span>
                          {row.status_tag && (
                            <span className={`ml-1.5 text-[9px] px-1 py-0.2 rounded font-black ${row.status_tag === 'Q' ? 'bg-emerald-500 text-zinc-950' : 'bg-zinc-800 text-zinc-400'}`}>
                              {row.status_tag}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2.5">
                            <TeamBadge code={row.team_code} size="sm" />
                            <div>
                              <div className="font-bold text-white">{row.name}</div>
                              <div className="text-[10px] text-zinc-500">{row.director_name}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-center text-zinc-300">{row.played}</td>
                        <td className="py-3 px-3 text-center text-emerald-400 font-bold">{row.won}</td>
                        <td className="py-3 px-3 text-center text-rose-400">{row.lost}</td>
                        <td className={`py-3 px-3 text-right font-mono font-bold ${row.nrr >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {formatNRR(row.nrr)}
                        </td>
                        <td className="py-3 px-4 text-center font-black text-base text-white">{row.points}</td>
                        <td className="py-3 px-4 hidden sm:table-cell">
                          <div className="flex justify-center gap-1">
                            {row.form.map((f, i) => (
                              <span
                                key={i}
                                className={`w-5 h-5 rounded text-[9px] font-black flex items-center justify-center ${
                                  f === 'W' ? 'bg-emerald-500 text-zinc-950' : 'bg-rose-500/70 text-white'
                                }`}
                              >
                                {f}
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* PLAYOFFS */}
          {nav === 'playoffs' && (
            <div className="space-y-4">
              {playoffMatches.length === 0 ? (
                <div className="bg-zinc-900 border border-dashed border-zinc-800 rounded-2xl p-12 text-center space-y-2">
                  <Trophy className="w-10 h-10 text-zinc-700 mx-auto" />
                  <div className="text-sm font-bold text-zinc-300">Playoffs Unlock After League Stage</div>
                  <div className="text-xs text-zinc-500">
                    Complete all {leagueMatches.length} league matches (or click Sim League) to generate Qualifier 1, Eliminator, Qualifier 2 &amp; Grand Final.
                  </div>
                </div>
              ) : (
                <div className="grid md:grid-cols-2 gap-4">
                  {playoffMatches.map((m) => (
                    <div
                      key={m.id}
                      className={`rounded-2xl border p-5 space-y-3 ${
                        m.stage === 'FINAL'
                          ? 'bg-gradient-to-br from-amber-500/15 to-zinc-900 border-amber-500/40'
                          : 'bg-zinc-900 border-zinc-800'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black uppercase tracking-wider text-amber-300">
                          {m.stage.replace('_', ' ')}
                        </span>
                        <span className="text-[10px] text-zinc-400">Match #{m.match_no}</span>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <TeamBadge code={m.home_team} size="md" />
                          <div>
                            <div className="font-black text-white">{m.home_team}</div>
                            {m.status === 'COMPLETED' && (
                              <div className="text-xs text-zinc-400 tabular-nums">{m.home_runs}/{m.home_wickets}</div>
                            )}
                          </div>
                        </div>
                        <span className="text-zinc-600 font-bold text-xs">VS</span>
                        <div className="flex items-center gap-2.5">
                          <div className="text-right">
                            <div className="font-black text-white">{m.away_team}</div>
                            {m.status === 'COMPLETED' && (
                              <div className="text-xs text-zinc-400 tabular-nums">{m.away_runs}/{m.away_wickets}</div>
                            )}
                          </div>
                          <TeamBadge code={m.away_team} size="md" />
                        </div>
                      </div>
                      <div className="text-xs text-zinc-400">{m.venue}</div>
                      {m.status === 'COMPLETED' ? (
                        <div className="flex items-center justify-between pt-2 border-t border-zinc-800">
                          <span className="text-xs font-bold text-emerald-400">{m.result_summary}</span>
                          <button onClick={() => setViewingScorecard(m)} className="px-2.5 py-1 rounded bg-zinc-800 text-[11px] font-bold text-zinc-200 cursor-pointer">
                            Scorecard
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2 pt-2">
                          <button onClick={() => setActiveMatch(m)} className="py-2 rounded-xl bg-emerald-500 text-zinc-950 font-black text-xs cursor-pointer">
                            Play Live
                          </button>
                          <button onClick={() => simMatch(m.id)} disabled={busy} className="py-2 rounded-xl bg-zinc-800 text-white font-bold text-xs cursor-pointer">
                            Simulate
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* STATS & CAPS */}
          {nav === 'stats' && (
            <div className="space-y-5">
              <div className="grid md:grid-cols-2 gap-4">
                {/* Orange Cap */}
                <div className="rounded-2xl border border-amber-500/35 bg-zinc-900 overflow-hidden">
                  <div className="px-4 py-3 bg-gradient-to-r from-amber-500/25 to-orange-500/10 border-b border-amber-500/30 font-black text-sm text-amber-300 flex items-center gap-2">
                    <Crown className="w-4 h-4" /> Orange Cap (Most Runs)
                  </div>
                  <div className="p-3 space-y-1.5">
                    {tournament.leaderboards.orange_cap.length === 0 ? (
                      <div className="text-xs text-zinc-500 py-6 text-center">No stats yet</div>
                    ) : (
                      tournament.leaderboards.orange_cap.slice(0, 6).map((s, i) => (
                        <div key={s.player_id} className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs">
                          <div className="flex items-center gap-2.5">
                            <span className="font-black text-amber-400 w-4">{i + 1}</span>
                            <TeamBadge code={s.team_code} size="xs" />
                            <span className="font-bold text-white">{s.name}</span>
                          </div>
                          <span className="font-black text-amber-300 tabular-nums">
                            {s.runs} <span className="text-[10px] text-zinc-500 font-normal">({s.matches}m)</span>
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Purple Cap */}
                <div className="rounded-2xl border border-purple-500/35 bg-zinc-900 overflow-hidden">
                  <div className="px-4 py-3 bg-gradient-to-r from-purple-500/25 to-indigo-500/10 border-b border-purple-500/30 font-black text-sm text-purple-300 flex items-center gap-2">
                    <Trophy className="w-4 h-4" /> Purple Cap (Most Wickets)
                  </div>
                  <div className="p-3 space-y-1.5">
                    {tournament.leaderboards.purple_cap.length === 0 ? (
                      <div className="text-xs text-zinc-500 py-6 text-center">No stats yet</div>
                    ) : (
                      tournament.leaderboards.purple_cap.slice(0, 6).map((s, i) => (
                        <div key={s.player_id} className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs">
                          <div className="flex items-center gap-2.5">
                            <span className="font-black text-purple-400 w-4">{i + 1}</span>
                            <TeamBadge code={s.team_code} size="xs" />
                            <span className="font-bold text-white">{s.name}</span>
                          </div>
                          <span className="font-black text-purple-300 tabular-nums">
                            {s.wickets} <span className="text-[10px] text-zinc-500 font-normal">({s.matches}m)</span>
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* MVP & Records */}
              <div className="grid md:grid-cols-2 gap-4">
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4 space-y-2">
                  <h3 className="text-xs font-black uppercase tracking-wider text-emerald-400">MVP Leaderboard</h3>
                  {tournament.leaderboards.mvp.slice(0, 6).map((s, i) => (
                    <div key={s.player_id} className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="text-zinc-500 font-black w-4">{i + 1}</span>
                        <TeamBadge code={s.team_code} size="xs" />
                        <span className="font-bold text-white">{s.name}</span>
                        {s.rating_boost > 0 && (
                          <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-black">
                            ▲ +{s.rating_boost}
                          </span>
                        )}
                      </div>
                      <span className="font-black text-emerald-400 tabular-nums">{s.mvp_points} pts</span>
                    </div>
                  ))}
                </div>
                <div className="space-y-3">
                  <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
                    <div className="text-[10px] font-bold uppercase text-zinc-500">Highest Score</div>
                    <div className="text-lg font-black text-white mt-1">
                      {tournament.leaderboards.highest_score
                        ? `${tournament.leaderboards.highest_score.name} — ${tournament.leaderboards.highest_score.highest_score}`
                        : '—'}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
                    <div className="text-[10px] font-bold uppercase text-zinc-500">Best Bowling</div>
                    <div className="text-lg font-black text-white mt-1">
                      {tournament.leaderboards.best_bowling
                        ? `${tournament.leaderboards.best_bowling.name} — ${tournament.leaderboards.best_bowling.best_bowling_wkts}/${tournament.leaderboards.best_bowling.best_bowling_runs}`
                        : '—'}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Scorecard Modal */}
      {viewingScorecard && viewingScorecard.scorecard_json && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-2xl max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <div>
                <div className="font-black text-white text-sm">
                  Match #{viewingScorecard.match_no}: {viewingScorecard.home_team} vs {viewingScorecard.away_team}
                </div>
                <div className="text-xs text-emerald-400 font-semibold">{viewingScorecard.result_summary}</div>
              </div>
              <button onClick={() => setViewingScorecard(null)} className="p-1.5 rounded-lg bg-zinc-800 text-zinc-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto p-5 space-y-5 text-xs">
              {(viewingScorecard.scorecard_json.innings || []).map((inn) => (
                <div key={inn.team_code} className="space-y-2">
                  <div className="flex items-center justify-between bg-zinc-950 px-3 py-2 rounded-lg border border-zinc-800">
                    <span className="font-black text-white flex items-center gap-2">
                      <TeamBadge code={inn.team_code} size="xs" /> {inn.team_code}
                    </span>
                    <span className="font-black text-emerald-400 tabular-nums">
                      {inn.runs}/{inn.wickets} ({inn.overs})
                    </span>
                  </div>
                  <table className="w-full tabular-nums">
                    <thead className="text-[10px] uppercase text-zinc-500">
                      <tr>
                        <th className="py-1 text-left">Batter</th>
                        <th className="py-1 text-right">R</th>
                        <th className="py-1 text-right">B</th>
                        <th className="py-1 text-right">4s</th>
                        <th className="py-1 text-right">6s</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(inn.batting || []).map((b) => (
                        <tr key={b.player_id} className="border-t border-zinc-800/40">
                          <td className="py-1.5">
                            <div className="font-semibold text-zinc-200">{b.name}</div>
                            <div className="text-[10px] text-zinc-500">{b.dismissal}</div>
                          </td>
                          <td className="py-1.5 text-right font-bold text-white">{b.runs}</td>
                          <td className="py-1.5 text-right text-zinc-400">{b.balls}</td>
                          <td className="py-1.5 text-right text-zinc-400">{b.fours}</td>
                          <td className="py-1.5 text-right text-zinc-400">{b.sixes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
