import React, { useState, useEffect, useMemo } from 'react';
import confetti from 'canvas-confetti';
import {
  Gavel,
  Pause,
  Play,
  SkipForward,
  FastForward,
  Square,
  Volume2,
  VolumeX,
  List,
  ChevronDown,
  ChevronUp,
  Hand,
  Plane,
  X,
  Crown,
  Bot,
  Trophy,
  UserX,
  Users,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { sound } from '../lib/sound.js';
import {
  AUCTION_SETS,
  SET_MAP,
  ROLE_BADGE_STYLES,
  TEAM_MAP,
  formatMoney,
  getRoleFromSet,
  playerInitials,
} from '../lib/constants.js';
import { TeamBadge } from './TeamBadge.jsx';
import { BrandLogo } from './BrandLogo.jsx';

export function LiveAuctionRoom({ room, user, onlineCount, hammerOverlay, onSnapshot, onBack }) {
  const isHost = Number(room.creator_id) === Number(user.id);
  const myFranchise = room.franchises.find((f) => Number(f.director_user_id) === Number(user.id));

  const [soundOn, setSoundOn] = useState(true);
  const [expandedTeam, setExpandedTeam] = useState(myFranchise?.team_code || null);
  const [nowMs, setNowMs] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showEndConfirm, setShowEndConfirm] = useState(false);
  const [showDirectorsModal, setShowDirectorsModal] = useState(false);
  const [showPoolModal, setShowPoolModal] = useState(false);
  const [showClaimModal, setShowClaimModal] = useState(false);
  const [claimTeamCode, setClaimTeamCode] = useState('');
  const [claimDirName, setClaimDirName] = useState(user.director_name);

  const openTeams = useMemo(
    () => room.franchises.filter((f) => !f.director_user_id && !f.is_ai),
    [room.franchises]
  );

  const handleClaimOpenTeam = async (e) => {
    e.preventDefault();
    if (!claimTeamCode || !claimDirName.trim()) return;
    setBusy(true);
    setError('');
    try {
      const snap = await api.selectTeam(room.room_code, claimTeamCode, claimDirName.trim());
      onSnapshot(snap);
      setShowClaimModal(false);
      setClaimTeamCode('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const [poolData, setPoolData] = useState(null);
  const [poolTab, setPoolTab] = useState('pool');
  const [poolSetFilter, setPoolSetFilter] = useState('ALL');
  const [poolQuery, setPoolQuery] = useState('');
  const [rtmRaiseLakhs, setRtmRaiseLakhs] = useState(0);
  const [soldFeed, setSoldFeed] = useState([]);

  // Smooth countdown timer synced against server timer_expires_at
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 120);
    return () => clearInterval(id);
  }, []);

  // Build sold activity feed from rosters & hammer overlays
  useEffect(() => {
    const soldItems = [];
    for (const f of room.franchises) {
      for (const p of f.squad) {
        soldItems.push({
          key: `${p.id}-${f.team_code}`,
          player_id: p.id,
          name: p.name,
          auction_set: p.auction_set,
          nationality_type: p.nationality_type,
          team_code: f.team_code,
          director_name: f.franchise_director_name,
          price: p.sold_price,
          acquired_at: p.acquired_at || '',
        });
      }
    }
    soldItems.sort((a, b) => b.price - a.price);
    setSoldFeed(soldItems.slice(0, 30));
  }, [room.franchises]);

  // Confetti + sound when SOLD gavel hits
  useEffect(() => {
    if (!hammerOverlay) return;
    if (hammerOverlay.type === 'SOLD') {
      if (soundOn) sound.sold();
      confetti({
        particleCount: 70,
        spread: 65,
        origin: { y: 0.55 },
        colors: ['#10b981', '#facc15', '#38bdf8', '#f97316'],
      });
    } else if (hammerOverlay.type === 'UNSOLD') {
      if (soundOn) sound.unsold();
    }
  }, [hammerOverlay, soundOn]);

  const remainingMs = useMemo(() => {
    if (room.status === 'PAUSED') return Number(room.paused_remaining_ms || 0);
    if (!room.timer_expires_at) return 0;
    return Math.max(0, new Date(room.timer_expires_at).getTime() - nowMs);
  }, [room.status, room.paused_remaining_ms, room.timer_expires_at, nowMs]);

  const totalTimerMs = Math.max(1, Number(room.timer_seconds || 12) * 1000);
  const timerSecDisplay = Math.ceil(remainingMs / 1000);
  const timerRatio = Math.min(1, remainingMs / totalTimerMs);
  const circleRadius = 36;
  const circumference = 2 * Math.PI * circleRadius;
  const dashOffset = circumference * (1 - timerRatio);

  const player = room.current_player;
  const role = player ? getRoleFromSet(player.auction_set) : 'BAT';
  const isPaused = room.status === 'PAUSED';
  const isRtm = room.status === 'RTM' && Boolean(room.pending_rtm);
  const pendingRtm = room.pending_rtm;
  const isLeading = myFranchise && room.current_bid_team === myFranchise.team_code;

  // Keep RTM raise input initialized cleanly whenever COUNTER stage begins
  useEffect(() => {
    if (pendingRtm?.stage === 'COUNTER') {
      const base = Number(pendingRtm.winning_bid || 0);
      const step = base < 200 ? 20 : base < 500 ? 25 : 50;
      setRtmRaiseLakhs(base + step);
    }
  }, [pendingRtm?.stage, pendingRtm?.player_id, pendingRtm?.winning_bid]);

  const handleRtmAction = async (action, amount) => {
    setBusy(true);
    setError('');
    try {
      const snap = await api.respondRtm(room.room_code, action, amount);
      onSnapshot(snap);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const prevOwnerTeam = player?.prev_team || null;
  const prevOwnerRtmLeft = prevOwnerTeam ? Number(room.rtm_counts?.[prevOwnerTeam] || 0) : 0;

  const myEligibility = useMemo(() => {
    if (!myFranchise || !player) return { ok: false, reason: 'Spectator mode' };
    if (isPaused) return { ok: false, reason: 'Auction Paused' };
    if (isLeading) return { ok: false, reason: 'You lead!' };
    if (myFranchise.squad_count >= room.max_squad_size) return { ok: false, reason: 'Squad full' };
    if (player.nationality_type === 'OVERSEAS' && myFranchise.overseas_count >= room.max_overseas_squad) {
      return { ok: false, reason: 'Overseas cap reached' };
    }
    if (myFranchise.remaining_purse < room.next_bid_amount) {
      return { ok: false, reason: 'Insufficient purse' };
    }
    return { ok: true, reason: '' };
  }, [myFranchise, player, isPaused, isLeading, room]);

  const handleBid = async () => {
    if (!myEligibility.ok || busy) return;
    setBusy(true);
    setError('');
    try {
      const snap = await api.placeBid(room.room_code, myFranchise.team_code);
      if (soundOn) sound.bid();
      onSnapshot(snap);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handlePass = async () => {
    if (!myFranchise || isPaused || isLeading) return;
    try {
      await api.passLot(room.room_code, myFranchise.team_code);
    } catch {
      // ignore
    }
  };

  const runHostAction = async (fn) => {
    setBusy(true);
    setError('');
    try {
      const snap = await fn();
      if (snap) onSnapshot(snap);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const openPoolModal = async () => {
    setShowPoolModal(true);
    try {
      const snap = await api.getRoom(room.room_code, true);
      setPoolData(snap.pool_players || []);
    } catch {
      setPoolData([]);
    }
  };

  const leadingTeamMeta = room.current_bid_team ? TEAM_MAP[room.current_bid_team] : null;
  const leadingFranchise = room.current_bid_team
    ? room.franchises.find((f) => f.team_code === room.current_bid_team)
    : null;

  return (
    <div className="arena-bg min-h-screen flex flex-col">
      {/* Top Broadcast Bar */}
      <header className="border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur sticky top-0 z-30">
        <div className="max-w-[1600px] mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="hidden sm:flex items-center pr-2.5 border-r border-zinc-800">
              <BrandLogo size="sm" subtitle="" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-black text-sm sm:text-base text-white truncate">{room.room_name}</h1>
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-emerald-400">
                  {room.room_code}
                </span>
                <span
                  className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                    isRtm
                      ? 'bg-purple-500/25 text-purple-300 border border-purple-500/50'
                      : isPaused
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  }`}
                >
                  {isRtm ? 'RTM ACTIVE' : isPaused ? 'PAUSED' : 'LIVE'}
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-300">
                  S{room.season_no || 1}
                </span>
              </div>
              <div className="text-[11px] text-zinc-500 flex flex-wrap items-center gap-x-2">
                {room.active_set_meta ? (
                  <span className="text-emerald-400 font-semibold">
                    Set {room.active_set_meta.set_number}/{room.active_set_meta.total_sets} • {room.active_set_meta.lot_in_set}/{room.active_set_meta.count}
                  </span>
                ) : (
                  <span>Lot {Math.min(room.auction_cursor + 1, room.total_lots)}/{room.total_lots}</span>
                )}
                <span>•</span>
                <span>{onlineCount} connected</span>
              </div>
            </div>
          </div>

          {/* Host Controls (VISIBLE ONLY TO ROOM CREATOR) */}
          <div className="flex flex-wrap items-center gap-1.5">
            {isHost && (
              <div className="flex flex-wrap items-center gap-1.5 pr-2 mr-1 border-r border-zinc-800">
                <span className="hidden md:inline-flex items-center gap-1 text-[10px] font-bold text-amber-300 uppercase tracking-wider mr-1">
                  <Crown className="w-3 h-3" /> Host
                </span>
                <button
                  onClick={() => runHostAction(() => (isPaused ? api.resumeAuction(room.room_code) : api.pauseAuction(room.room_code)))}
                  disabled={busy}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 border transition cursor-pointer ${
                    isPaused
                      ? 'bg-emerald-500 border-emerald-400 text-zinc-950 hover:bg-emerald-400'
                      : 'bg-zinc-900 border-amber-500/40 text-amber-300 hover:bg-amber-500/15'
                  }`}
                >
                  {isPaused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5" />}
                  {isPaused ? 'Resume' : 'Pause'}
                </button>
                <button
                  onClick={() => runHostAction(() => api.skipPlayer(room.room_code))}
                  disabled={busy}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 cursor-pointer"
                  title="Mark current player unsold and move to next"
                >
                  <SkipForward className="w-3.5 h-3.5" /> Skip Player
                </button>
                <button
                  onClick={() => runHostAction(() => api.skipSet(room.room_code))}
                  disabled={busy}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 cursor-pointer"
                  title="Skip remaining players in active set"
                >
                  <FastForward className="w-3.5 h-3.5" /> Skip Set
                </button>
                <button
                  onClick={() => setShowDirectorsModal(true)}
                  disabled={busy}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 bg-zinc-900 hover:bg-zinc-800 border border-amber-500/40 text-amber-300 cursor-pointer"
                  title="Manage / Kick Directors during Live Auction"
                >
                  <Users className="w-3.5 h-3.5" /> Directors
                </button>
                <button
                  onClick={() => setShowEndConfirm(true)}
                  disabled={busy}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" /> End Auction
                </button>
              </div>
            )}

            <button
              onClick={openPoolModal}
              className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-zinc-300 flex items-center gap-1.5 cursor-pointer"
            >
              <List className="w-3.5 h-3.5" /> Pool
            </button>
            <button
              onClick={() => setSoundOn((v) => !v)}
              className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 cursor-pointer"
              title="Toggle Auction Sound"
            >
              {soundOn ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-zinc-500" />}
            </button>
            <button
              onClick={onBack}
              className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-400 hover:text-white cursor-pointer"
            >
              Hub
            </button>
          </div>
        </div>

        {/* Compact Sub-Sets Ribbon (10–20 players max per set) */}
        <div className="border-t border-zinc-800/70 bg-zinc-950/70 overflow-x-auto">
          <div className="max-w-[1600px] mx-auto px-4 py-1.5 flex items-center gap-1.5">
            {(room.sets || AUCTION_SETS).map((s) => {
              const isActive = room.current_set === s.key;
              return (
                <div
                  key={s.key}
                  className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold tracking-wide border transition flex items-center gap-1 ${
                    isActive
                      ? 'bg-emerald-500 text-zinc-950 border-emerald-400 shadow'
                      : 'bg-zinc-900/70 text-zinc-500 border-zinc-800'
                  }`}
                  title={s.label}
                >
                  <span>{s.short}</span>
                  {s.count && (
                    <span className={`text-[9px] ${isActive ? 'text-zinc-900/80' : 'text-zinc-600'}`}>
                      ({s.count})
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </header>

      {/* Spectator / Kicked Director: Claim Open Team Banner */}
      {!myFranchise && openTeams.length > 0 && (
        <div className="bg-emerald-500/15 border-b border-emerald-500/35 px-4 py-2.5">
          <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-emerald-200 font-semibold">
              You are spectating — <strong className="text-white">{openTeams.length} open franchise(s)</strong> available to claim right now!
            </span>
            <button
              onClick={() => {
                setClaimTeamCode(openTeams[0].team_code);
                setClaimDirName(user.director_name);
                setShowClaimModal(true);
              }}
              className="px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black cursor-pointer"
            >
              Claim Open Team
            </button>
          </div>
        </div>
      )}

      {/* Main 3-Column Layout */}
      <div className="flex-1 max-w-[1600px] w-full mx-auto px-4 py-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT: 10 Franchises Purse & Squad Tracker */}
        <aside className="lg:col-span-3 space-y-2 max-h-[calc(100vh-140px)] overflow-y-auto pr-1 order-2 lg:order-1">
          <div className="flex items-center justify-between px-1 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
              Auction Teams (10)
            </span>
            <span className="text-[10px] text-zinc-500">Purse • Squad • OS</span>
          </div>
          {room.franchises.map((f) => {
            const isMine = myFranchise?.team_code === f.team_code;
            const isBidLead = room.current_bid_team === f.team_code;
            const expanded = expandedTeam === f.team_code;
            return (
              <div
                key={f.team_code}
                className={`rounded-xl border transition overflow-hidden ${
                  isBidLead
                    ? 'bg-emerald-500/10 border-emerald-500 ring-1 ring-emerald-500/40'
                    : isMine
                    ? 'bg-zinc-900 border-emerald-500/50'
                    : 'bg-zinc-900/80 border-zinc-800/90'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setExpandedTeam(expanded ? null : f.team_code)}
                  className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <TeamBadge code={f.team_code} size="sm" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-extrabold text-white">{f.team_code}</span>
                        {isMine && (
                          <span className="text-[9px] font-black px-1.5 py-0.2 rounded bg-emerald-500 text-zinc-950">
                            YOU
                          </span>
                        )}
                        {f.is_ai && <Bot className="w-3 h-3 text-sky-400" />}
                        {isHost && Boolean(f.director_user_id) && Number(f.director_user_id) !== Number(room.creator_id) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              runHostAction(() => api.kickDirector(room.room_code, f.team_code));
                            }}
                            className="p-0.5 rounded bg-rose-500/15 hover:bg-rose-500/35 text-rose-400 cursor-pointer"
                            title={`Kick ${f.franchise_director_name || f.team_code}`}
                          >
                            <UserX className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                      <div className="text-[10px] text-zinc-400 truncate max-w-[115px]">
                        {f.franchise_director_name || 'Open Slot'}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 flex items-center gap-2">
                    <div>
                      <div className="text-xs font-black text-emerald-400 tabular-nums">
                        {formatMoney(f.remaining_purse)}
                      </div>
                      <div className="text-[10px] text-zinc-500 tabular-nums flex items-center justify-end gap-1">
                        <span>{f.squad_count}/{room.max_squad_size} • {f.overseas_count}/{room.max_overseas_squad} OS</span>
                        {Number(f.rtm_left) > 0 && (
                          <span className="px-1 rounded bg-purple-500/20 text-purple-300 font-black text-[9px]">
                            RTM:{f.rtm_left}
                          </span>
                        )}
                      </div>
                    </div>
                    {expanded ? (
                      <ChevronUp className="w-3.5 h-3.5 text-zinc-500" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-zinc-500" />
                    )}
                  </div>
                </button>

                {expanded && (
                  <div className="px-3 pb-2.5 pt-1 border-t border-zinc-800/80 space-y-1 max-h-48 overflow-y-auto bg-zinc-950/40">
                    {f.squad.length === 0 ? (
                      <div className="text-[11px] text-zinc-500 py-2 text-center">No signings yet</div>
                    ) : (
                      f.squad.map((p) => (
                        <div key={p.id} className="flex items-center justify-between text-[11px] py-0.5">
                          <span className="text-zinc-300 truncate flex items-center gap-1 pr-2">
                            {p.nationality_type === 'OVERSEAS' && <Plane className="w-2.5 h-2.5 text-sky-400 shrink-0" />}
                            <span className="truncate">{p.name}</span>
                          </span>
                          <span className="text-zinc-400 font-mono text-[10px] shrink-0 tabular-nums">
                            {formatMoney(p.sold_price)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </aside>

        {/* CENTER: Live Player Lot Stage */}
        <section className="lg:col-span-6 space-y-3 order-1 lg:order-2">
          {error && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs text-center">
              {error}
            </div>
          )}

          <div className="relative bg-zinc-900/95 border border-zinc-800 rounded-3xl overflow-hidden shadow-2xl">
            {/* Top progress bar */}
            <div className="h-1 bg-zinc-800">
              <div
                className={`h-full transition-all duration-150 ${
                  isPaused ? 'bg-amber-400' : timerSecDisplay <= 3 ? 'bg-rose-500' : 'bg-emerald-500'
                }`}
                style={{ width: `${timerRatio * 100}%` }}
              />
            </div>

            {player ? (
              <div className="p-5 sm:p-7 space-y-6">
                {/* Set + Nationality header */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2.5 py-1 rounded-full border text-[11px] font-bold ${ROLE_BADGE_STYLES[role]}`}>
                      {room.active_set_meta?.label || SET_MAP[player.auction_set]?.label || player.auction_set}
                    </span>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                        player.nationality_type === 'OVERSEAS'
                          ? 'bg-sky-500/15 border-sky-500/30 text-sky-300'
                          : 'bg-zinc-800 border-zinc-700 text-zinc-300'
                      }`}
                    >
                      {player.nationality_type === 'OVERSEAS' ? `✈ ${player.country}` : 'India'}
                    </span>
                    {prevOwnerTeam && (
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                          prevOwnerRtmLeft > 0
                            ? 'bg-purple-500/20 border-purple-500/45 text-purple-300'
                            : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                        }`}
                      >
                        Prev: {prevOwnerTeam}
                        {prevOwnerRtmLeft > 0 ? ` • RTM (${prevOwnerRtmLeft})` : ''}
                      </span>
                    )}
                    {isPaused && !hammerOverlay && (
                      <span className="px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-bold">
                        Timer Frozen by Host
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-semibold text-zinc-400 shrink-0">
                    Base: <strong className="text-zinc-200 tabular-nums">{formatMoney(player.base_price)}</strong>
                  </span>
                </div>

                {/* Player Identity */}
                <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5">
                  <div className="w-24 h-24 rounded-2xl bg-gradient-to-br from-zinc-800 to-zinc-950 border border-zinc-700/80 flex flex-col items-center justify-center shrink-0 shadow-inner">
                    <span className="text-3xl font-black tracking-tight text-white">
                      {playerInitials(player.name)}
                    </span>
                    <span className="text-[10px] font-bold text-emerald-400 mt-0.5 tabular-nums">
                      OVR {player.overall}
                    </span>
                  </div>
                  <div className="text-center sm:text-left min-w-0 flex-1">
                    <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white leading-tight">
                      {player.name}
                    </h2>
                    <div className="text-xs text-zinc-400 mt-1.5 flex flex-wrap justify-center sm:justify-start gap-x-3 gap-y-1">
                      <span>{player.batting_style}</span>
                      {player.bowling_style !== 'None' && (
                        <>
                          <span>•</span>
                          <span>{player.bowling_style}</span>
                        </>
                      )}
                      <span>•</span>
                      <span>Age {player.age}</span>
                      <span>•</span>
                      <span className="text-zinc-500">
                        {player.pool_category === 'LEGENDS' ? 'Legend' : 'IPL 2027'}
                      </span>
                    </div>

                    {/* Ratings bar (clean non-overlapping grid) */}
                    <div className="grid grid-cols-3 gap-2.5 mt-4">
                      {[
                        { label: 'BAT', val: player.bat_rating, color: 'text-sky-400', bar: 'bg-sky-500' },
                        { label: 'BOWL', val: player.bowl_rating, color: 'text-rose-400', bar: 'bg-rose-500' },
                        { label: 'FIELD', val: player.field_rating, color: 'text-emerald-400', bar: 'bg-emerald-500' },
                      ].map((rt) => (
                        <div key={rt.label} className="bg-zinc-950/90 border border-zinc-800 rounded-xl p-2">
                          <div className="flex items-center justify-between text-[10px] font-bold">
                            <span className="text-zinc-500">{rt.label}</span>
                            <span className={`tabular-nums ${rt.color}`}>{rt.val}</span>
                          </div>
                          <div className="h-1 bg-zinc-800 rounded-full mt-1.5 overflow-hidden">
                            <div className={`h-full rounded-full ${rt.bar}`} style={{ width: `${rt.val}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Career Stats Strip */}
                <div className="grid grid-cols-4 gap-2.5 bg-zinc-950/70 border border-zinc-800/90 rounded-2xl p-3.5 text-center">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-zinc-500">Matches</div>
                    <div className="text-base sm:text-lg font-black text-white tabular-nums mt-0.5">
                      {player.career_matches}
                    </div>
                  </div>
                  {role === 'FAST' || role === 'SPIN' ? (
                    <>
                      <div>
                        <div className="text-[10px] font-bold uppercase text-zinc-500">Wickets</div>
                        <div className="text-base sm:text-lg font-black text-rose-400 tabular-nums mt-0.5">
                          {player.career_wickets}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold uppercase text-zinc-500">Econ</div>
                        <div className="text-base sm:text-lg font-black text-white tabular-nums mt-0.5">
                          {Number(player.career_econ).toFixed(2)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold uppercase text-zinc-500">Runs</div>
                        <div className="text-base sm:text-lg font-black text-zinc-300 tabular-nums mt-0.5">
                          {player.career_runs}
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <div className="text-[10px] font-bold uppercase text-zinc-500">Runs</div>
                        <div className="text-base sm:text-lg font-black text-sky-400 tabular-nums mt-0.5">
                          {player.career_runs}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold uppercase text-zinc-500">Avg</div>
                        <div className="text-base sm:text-lg font-black text-white tabular-nums mt-0.5">
                          {Number(player.career_avg).toFixed(1)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold uppercase text-zinc-500">SR</div>
                        <div className="text-base sm:text-lg font-black text-emerald-400 tabular-nums mt-0.5">
                          {Number(player.career_sr).toFixed(1)}
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {/* Live Bid Stage: Current Bid + Paddle + Circular Countdown Timer */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-5">
                  <div className="sm:col-span-5 text-center sm:text-left">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                      {room.current_bid_team ? 'Current Highest Bid' : 'Opening Base Price'}
                    </div>
                    <div className="text-3xl sm:text-4xl font-black text-emerald-400 tabular-nums mt-0.5">
                      {formatMoney(room.current_bid_team ? room.current_bid_amount : player.base_price)}
                    </div>
                    {room.current_bid_team && (
                      <div className="text-[11px] text-zinc-400 mt-1">
                        Next bid: <strong className="text-white tabular-nums">{formatMoney(room.next_bid_amount)}</strong> (+{formatMoney(room.next_bid_increment)})
                      </div>
                    )}
                  </div>

                  {/* Animated Paddle */}
                  <div className="sm:col-span-4 flex justify-center">
                    {leadingTeamMeta ? (
                      <div
                        key={`${room.current_bid_team}-${room.current_bid_amount}`}
                        className="animate-paddle flex flex-col items-center gap-1.5 px-4 py-2.5 rounded-2xl border shadow-lg"
                        style={{
                          backgroundColor: `${leadingTeamMeta.primary}18`,
                          borderColor: `${leadingTeamMeta.primary}80`,
                        }}
                      >
                        <div className="flex items-center gap-1.5">
                          <Hand className="w-4 h-4" style={{ color: leadingTeamMeta.primary }} />
                          <TeamBadge code={room.current_bid_team} size="sm" />
                        </div>
                        <span className="text-[11px] font-bold text-white truncate max-w-[120px]">
                          {leadingFranchise?.franchise_director_name || leadingTeamMeta.code}
                        </span>
                      </div>
                    ) : (
                      <div className="px-4 py-3 rounded-2xl border border-dashed border-zinc-800 text-xs text-zinc-500 font-semibold">
                        No bids yet
                      </div>
                    )}
                  </div>

                  {/* Circular SVG Timer */}
                  <div className="sm:col-span-3 flex justify-center">
                    <div className="relative w-20 h-20 flex items-center justify-center">
                      <svg className="w-20 h-20 -rotate-90" viewBox="0 0 88 88">
                        <circle
                          cx="44"
                          cy="44"
                          r={circleRadius}
                          stroke="#27272a"
                          strokeWidth="6"
                          fill="none"
                        />
                        <circle
                          cx="44"
                          cy="44"
                          r={circleRadius}
                          stroke={isPaused ? '#f59e0b' : timerSecDisplay <= 3 ? '#f43f5e' : '#10b981'}
                          strokeWidth="6"
                          fill="none"
                          strokeLinecap="round"
                          strokeDasharray={circumference}
                          strokeDashoffset={dashOffset}
                          className="transition-all duration-100"
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center">
                        <span
                          className={`text-xl font-black tabular-nums leading-none ${
                            isPaused ? 'text-amber-300' : timerSecDisplay <= 3 ? 'text-rose-400' : 'text-white'
                          }`}
                        >
                          {isPaused ? 'II' : timerSecDisplay}
                        </span>
                        <span className="text-[9px] font-bold uppercase text-zinc-500 mt-0.5">
                          {isPaused ? 'PAUSED' : 'SEC'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Action Bar: PASS & PLACE BID */}
                <div className="grid grid-cols-12 gap-3">
                  <button
                    type="button"
                    onClick={handlePass}
                    disabled={!myFranchise || isPaused || isLeading}
                    className="col-span-4 py-4 rounded-2xl bg-zinc-800 hover:bg-zinc-700 disabled:bg-zinc-900 disabled:text-zinc-600 border border-zinc-700/80 text-sm font-black tracking-wide text-zinc-200 transition cursor-pointer"
                  >
                    PASS
                  </button>
                  <button
                    type="button"
                    onClick={handleBid}
                    disabled={!myEligibility.ok || busy}
                    className={`col-span-8 py-4 rounded-2xl text-sm sm:text-base font-black tracking-tight flex items-center justify-center gap-2 transition cursor-pointer shadow-lg ${
                      myEligibility.ok
                        ? 'bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-zinc-950 shadow-emerald-500/20'
                        : 'bg-zinc-800 text-zinc-500 border border-zinc-700 cursor-not-allowed'
                    }`}
                  >
                    <Hand className="w-5 h-5" />
                    {myEligibility.ok
                      ? `PLACE BID: ${formatMoney(room.next_bid_amount)}`
                      : myEligibility.reason}
                  </button>
                </div>

                {myFranchise && (
                  <div className="flex items-center justify-between text-xs text-zinc-400 px-1">
                    <span className="flex items-center gap-2">
                      <TeamBadge code={myFranchise.team_code} size="xs" />
                      <span>
                        <strong className="text-white">{myFranchise.team_code}</strong> • {myFranchise.franchise_director_name}
                      </span>
                    </span>
                    <span className="tabular-nums">
                      Purse Left: <strong className="text-emerald-400">{formatMoney(myFranchise.remaining_purse)}</strong>
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-16 text-center text-zinc-500">Loading next player...</div>
            )}

            {/* SOLD / UNSOLD Gavel Stamp Overlay */}
            {hammerOverlay && (
              <div className="absolute inset-0 z-20 bg-black/75 backdrop-blur-sm flex items-center justify-center p-6">
                <div className="animate-gavel text-center space-y-3">
                  <div
                    className={`inline-block px-8 py-3 rounded-2xl border-4 font-black text-4xl sm:text-5xl tracking-wider shadow-2xl ${
                      hammerOverlay.type === 'SOLD'
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                        : 'border-rose-400 bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {hammerOverlay.type}!
                  </div>
                  <div className="text-xl font-black text-white">{hammerOverlay.player_name}</div>
                  {hammerOverlay.type === 'SOLD' && hammerOverlay.team_code && (
                    <div className="flex items-center justify-center gap-2.5 text-lg font-bold text-amber-300">
                      <TeamBadge code={hammerOverlay.team_code} size="md" />
                      <span>
                        to {hammerOverlay.team_code} for {formatMoney(hammerOverlay.price)}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

          </div>
        </section>

        {/* RIGHT: Live Activity & Recent Bids */}
        <aside className="lg:col-span-3 space-y-4 max-h-[calc(100vh-140px)] overflow-y-auto pr-1 order-3">
          {/* Top Signings Feed */}
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5 text-amber-400" /> Top Signings
              </h3>
              <span className="text-[10px] text-zinc-500">{soldFeed.length} sold</span>
            </div>
            {soldFeed.length === 0 ? (
              <div className="text-xs text-zinc-500 py-5 text-center border border-dashed border-zinc-800 rounded-xl">
                Hammer drops will appear here
              </div>
            ) : (
              <div className="space-y-2">
                {soldFeed.slice(0, 8).map((s) => (
                  <div
                    key={s.key}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-zinc-950 border border-zinc-800/80"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <TeamBadge code={s.team_code} size="xs" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">{s.name}</div>
                        <div className="text-[10px] text-zinc-500 truncate">
                          {s.team_code} • {s.director_name}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs font-black text-emerald-400 tabular-nums shrink-0">
                      {formatMoney(s.price)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Live Bid Trail */}
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-3.5 space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
              Live Bid Stream
            </h3>
            {room.recent_bids.length === 0 ? (
              <div className="text-xs text-zinc-500 py-4 text-center">No bids yet</div>
            ) : (
              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-2">
                {room.recent_bids.slice(0, 18).map((b) => (
                  <div key={b.id} className="flex items-center justify-between gap-2 text-[11px] py-1 pr-1 border-b border-zinc-800/50 last:border-0">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <TeamBadge code={b.team_code} size="xs" />
                      <span className="text-zinc-300 truncate">{b.player_name}</span>
                    </div>
                    <span className="font-mono font-bold text-emerald-300 tabular-nums shrink-0 whitespace-nowrap">
                      {formatMoney(b.bid_amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Spectator / Kicked Director: Claim Open Team Modal */}
      {showClaimModal && openTeams.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleClaimOpenTeam}
            className="bg-zinc-900 border border-emerald-500/40 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black text-white">Claim Open Franchise</h2>
              <button
                type="button"
                onClick={() => setShowClaimModal(false)}
                className="p-1.5 rounded-lg bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {openTeams.map((f) => (
                <button
                  key={f.team_code}
                  type="button"
                  onClick={() => setClaimTeamCode(f.team_code)}
                  className={`w-full p-3 rounded-xl border flex items-center justify-between text-left cursor-pointer ${
                    claimTeamCode === f.team_code
                      ? 'bg-emerald-500/15 border-emerald-500'
                      : 'bg-zinc-950 border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <TeamBadge code={f.team_code} size="sm" />
                    <div>
                      <div className="text-xs font-bold text-white">{f.name}</div>
                      <div className="text-[10px] text-zinc-400">
                        {f.squad_count}/{room.max_squad_size} players • {formatMoney(f.remaining_purse)} left
                      </div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                Franchise Director Name
              </label>
              <input
                type="text"
                value={claimDirName}
                onChange={(e) => setClaimDirName(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-700 text-white text-sm font-semibold focus:outline-none focus:border-emerald-500"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !claimTeamCode || !claimDirName.trim()}
              className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black text-sm cursor-pointer"
            >
              {busy ? 'Claiming...' : `Join as ${claimTeamCode}`}
            </button>
          </form>
        </div>
      )}

      {/* Host Mid-Auction Directors / Kick Modal */}
      {showDirectorsModal && isHost && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-2xl max-w-xl w-full p-5 space-y-4 shadow-2xl max-h-[82vh] flex flex-col">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-amber-400" />
                <h2 className="text-base font-black text-white">Directors &amp; AI Bots (Live)</h2>
              </div>
              <div className="flex items-center gap-2">
                {room.franchises.some((f) => !f.director_user_id && !f.is_ai) && (
                  <button
                    onClick={() => runHostAction(() => api.fillBots(room.room_code))}
                    className="px-2.5 py-1 rounded-lg bg-sky-500/20 border border-sky-500/40 text-sky-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Bot className="w-3.5 h-3.5" /> Fill Bots
                  </button>
                )}
                <button
                  onClick={() => setShowDirectorsModal(false)}
                  className="p-1.5 rounded-lg bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="space-y-2 overflow-y-auto flex-1 pr-1">
              {room.franchises.map((f) => {
                const isTeamHost = Number(f.director_user_id) === Number(room.creator_id);
                return (
                  <div
                    key={f.team_code}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-zinc-950 border border-zinc-800"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <TeamBadge code={f.team_code} size="sm" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">
                          {f.team_code} — {f.franchise_director_name || 'Open Slot'}
                        </div>
                        <div className="text-[10px] text-zinc-500 tabular-nums">
                          {f.squad_count}/{room.max_squad_size} players • {formatMoney(f.remaining_purse)} left
                        </div>
                      </div>
                    </div>
                    {f.director_user_id && !isTeamHost ? (
                      <button
                        onClick={() => runHostAction(() => api.kickDirector(room.room_code, f.team_code))}
                        className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <UserX className="w-3.5 h-3.5" /> Kick
                      </button>
                    ) : isTeamHost ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">HOST</span>
                    ) : (
                      <button
                        onClick={() => runHostAction(() => api.toggleBot(room.room_code, f.team_code))}
                        className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-sky-500/20 text-xs font-bold text-zinc-300 flex items-center gap-1 cursor-pointer"
                      >
                        <Bot className="w-3 h-3 text-sky-400" /> {f.is_ai ? 'Remove Bot' : 'Add Bot'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* End Auction Confirmation Modal */}
      {showEndConfirm && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-rose-500/40 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h2 className="text-lg font-black text-white">End Auction &amp; Open Trade Window?</h2>
            <p className="text-sm text-zinc-400">
              This will immediately conclude live bidding for all 10 teams and move everyone to the{' '}
              <strong className="text-emerald-400">Post-Auction Trade Window</strong>.
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                onClick={() => setShowEndConfirm(false)}
                className="px-4 py-2 rounded-xl bg-zinc-800 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setShowEndConfirm(false);
                  runHostAction(() => api.endAuction(room.room_code));
                }}
                className="px-5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-black cursor-pointer"
              >
                End Auction Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Real-IPL RTM Decision Overlay */}
      {isRtm && pendingRtm && (() => {
        const rtmTeam = room.franchises.find((f) => f.team_code === pendingRtm.rtm_team);
        const winTeam = room.franchises.find((f) => f.team_code === pendingRtm.winning_team);
        const canDecideRtm = isHost || myFranchise?.team_code === pendingRtm.rtm_team;
        const canCounter = isHost || myFranchise?.team_code === pendingRtm.winning_team;
        const minRaise = Number(pendingRtm.winning_bid || 0) + (Number(pendingRtm.winning_bid || 0) < 200 ? 20 : Number(pendingRtm.winning_bid || 0) < 500 ? 25 : 50);
        const maxWinPurse = Number(winTeam?.remaining_purse || 99999);
        const canRtmMatchFinal = Number(rtmTeam?.remaining_purse || 0) >= Number(pendingRtm.final_bid || pendingRtm.winning_bid || 0);

        return (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-zinc-900 border-2 border-purple-500/60 rounded-3xl max-w-lg w-full p-6 space-y-5 shadow-2xl animate-slide-up">
              <div className="flex items-center justify-between gap-2">
                <span className="px-3 py-1 rounded-full bg-purple-500/25 border border-purple-400/50 text-purple-300 text-[11px] font-black tracking-wider uppercase">
                  Right-To-Match (RTM) • {pendingRtm.stage.replace('_', ' ')}
                </span>
                <span className="text-xs font-bold text-zinc-400">
                  RTM Left: <strong className="text-purple-300">{rtmTeam?.rtm_left || 0}</strong>
                </span>
              </div>

              <div className="text-center space-y-1">
                <div className="text-2xl font-black text-white">{pendingRtm.player_name}</div>
                <div className="text-xs text-zinc-400">
                  Real IPL RTM Rule: Winning team gets 1 final raise chance!
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 bg-zinc-950 border border-zinc-800 rounded-2xl p-4">
                <div className="text-center space-y-1">
                  <div className="text-[10px] font-bold uppercase text-zinc-500">Winning Bid</div>
                  <div className="flex items-center justify-center gap-1.5">
                    <TeamBadge code={pendingRtm.winning_team} size="sm" />
                    <span className="font-black text-white text-sm">{pendingRtm.winning_team}</span>
                  </div>
                  <div className="text-lg font-black text-emerald-400 tabular-nums">
                    {formatMoney(pendingRtm.stage === 'FINAL_MATCH' ? pendingRtm.final_bid : pendingRtm.winning_bid)}
                  </div>
                </div>
                <div className="text-center space-y-1 border-l border-zinc-800">
                  <div className="text-[10px] font-bold uppercase text-purple-400">Previous Owner</div>
                  <div className="flex items-center justify-center gap-1.5">
                    <TeamBadge code={pendingRtm.rtm_team} size="sm" />
                    <span className="font-black text-white text-sm">{pendingRtm.rtm_team}</span>
                  </div>
                  <div className="text-xs text-zinc-400 tabular-nums">
                    Purse: {formatMoney(rtmTeam?.remaining_purse || 0)}
                  </div>
                </div>
              </div>

              {pendingRtm.stage === 'DECIDE' && (
                canDecideRtm ? (
                  <div className="space-y-2.5">
                    <p className="text-xs text-center text-zinc-300">
                      <strong className="text-purple-300">{pendingRtm.rtm_team}</strong>: Use RTM card to match{' '}
                      <strong className="text-emerald-400">{formatMoney(pendingRtm.winning_bid)}</strong>?
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRtmAction('DECLINE')}
                        className="py-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-black cursor-pointer"
                      >
                        Decline RTM
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRtmAction('USE')}
                        className="py-3 rounded-xl bg-purple-500 hover:bg-purple-400 text-white text-xs font-black cursor-pointer shadow-lg shadow-purple-500/25"
                      >
                        Use RTM Card!
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-center text-xs text-purple-300 py-2 font-semibold">
                    Waiting for {pendingRtm.rtm_team} to decide on RTM...
                  </div>
                )
              )}

              {pendingRtm.stage === 'COUNTER' && (
                canCounter ? (
                  <div className="space-y-3">
                    <p className="text-xs text-center text-zinc-300">
                      {pendingRtm.rtm_team} used RTM! <strong className="text-emerald-300">{pendingRtm.winning_team}</strong> gets <strong>ONE final raise</strong>:
                    </p>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        step={25}
                        min={minRaise}
                        max={Math.max(minRaise, maxWinPurse)}
                        value={rtmRaiseLakhs}
                        onChange={(e) => setRtmRaiseLakhs(Number(e.target.value))}
                        className="flex-1 px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-700 text-white font-bold text-sm tabular-nums"
                      />
                      <span className="text-xs font-black text-emerald-400 whitespace-nowrap w-24 text-right tabular-nums">
                        {formatMoney(rtmRaiseLakhs)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRtmAction('SKIP')}
                        className="py-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-black cursor-pointer"
                      >
                        Skip Raise (Give to {pendingRtm.rtm_team})
                      </button>
                      <button
                        type="button"
                        disabled={busy || rtmRaiseLakhs < minRaise || rtmRaiseLakhs > maxWinPurse}
                        onClick={() => handleRtmAction('RAISE', rtmRaiseLakhs)}
                        className="py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-zinc-700 text-zinc-950 text-xs font-black cursor-pointer"
                      >
                        Final Raise to {formatMoney(rtmRaiseLakhs)}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-center text-xs text-emerald-300 py-2 font-semibold">
                    Waiting for {pendingRtm.winning_team} final raise decision...
                  </div>
                )
              )}

              {pendingRtm.stage === 'FINAL_MATCH' && (
                canDecideRtm ? (
                  <div className="space-y-2.5">
                    <p className="text-xs text-center text-zinc-300">
                      {pendingRtm.winning_team} raised to{' '}
                      <strong className="text-emerald-400">{formatMoney(pendingRtm.final_bid)}</strong>! Match it to steal {pendingRtm.player_name}?
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRtmAction('PASS')}
                        className="py-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-black cursor-pointer"
                      >
                        Pass (Sell to {pendingRtm.winning_team})
                      </button>
                      <button
                        type="button"
                        disabled={busy || !canRtmMatchFinal}
                        onClick={() => handleRtmAction('MATCH')}
                        className="py-3 rounded-xl bg-purple-500 hover:bg-purple-400 disabled:bg-zinc-700 text-white text-xs font-black cursor-pointer"
                      >
                        {canRtmMatchFinal ? `Match ${formatMoney(pendingRtm.final_bid)}!` : 'Insufficient Purse'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-center text-xs text-purple-300 py-2 font-semibold">
                    Waiting for {pendingRtm.rtm_team} to match or pass {formatMoney(pendingRtm.final_bid)}...
                  </div>
                )
              )}
            </div>
          </div>
        );
      })()}

      {/* Pool / Sold / Unsold Modal — Divided Cleanly By Set! */}
      {showPoolModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-2xl max-w-4xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-black text-white">Auction Pool by Sets</h2>
                <div className="text-[11px] text-zinc-400">
                  Compact 10–20 player sets • Random shuffled order inside each set
                </div>
              </div>
              <button
                onClick={() => setShowPoolModal(false)}
                className="p-1.5 rounded-lg bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Status Tabs + Search */}
            <div className="px-5 pt-2.5 pb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950/40">
              <div className="flex gap-1.5">
                {[
                  { id: 'pool', label: `All (${poolData?.length || 0})` },
                  { id: 'upcoming', label: `Upcoming (${poolData?.filter((x) => x.lot_status === 'UPCOMING' || x.lot_status === 'LIVE').length || 0})` },
                  { id: 'sold', label: `Sold (${poolData?.filter((x) => x.lot_status === 'SOLD').length || 0})` },
                  { id: 'unsold', label: `Unsold (${poolData?.filter((x) => x.lot_status === 'UNSOLD').length || 0})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setPoolTab(t.id)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                      poolTab === t.id
                        ? 'bg-emerald-500 text-zinc-950'
                        : 'bg-zinc-900 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={poolQuery}
                onChange={(e) => setPoolQuery(e.target.value)}
                placeholder="Search player or set..."
                className="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-emerald-500 w-48"
              />
            </div>

            {/* Set Filter Pills */}
            <div className="px-4 py-2 border-b border-zinc-800 bg-zinc-950/70 flex items-center gap-1.5 overflow-x-auto">
              <button
                onClick={() => setPoolSetFilter('ALL')}
                className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold border cursor-pointer ${
                  poolSetFilter === 'ALL'
                    ? 'bg-white text-zinc-950 border-white'
                    : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white'
                }`}
              >
                All Sets
              </button>
              {(room.sets || []).map((s) => {
                const isLiveSet = room.current_set === s.key;
                const active = poolSetFilter === s.key;
                return (
                  <button
                    key={s.key}
                    onClick={() => setPoolSetFilter(s.key)}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold border transition cursor-pointer ${
                      active
                        ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                        : isLiveSet
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/50'
                        : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white'
                    }`}
                  >
                    {s.short} {s.count ? `(${s.count})` : ''}
                  </button>
                );
              })}
            </div>

            {/* Players Grouped By Set */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {!poolData ? (
                <div className="text-center py-10 text-zinc-500 text-sm">Loading players...</div>
              ) : (() => {
                const q = poolQuery.trim().toLowerCase();
                const filtered = poolData.filter((p) => {
                  if (poolTab === 'sold' && p.lot_status !== 'SOLD') return false;
                  if (poolTab === 'unsold' && p.lot_status !== 'UNSOLD') return false;
                  if (poolTab === 'upcoming' && p.lot_status !== 'UPCOMING' && p.lot_status !== 'LIVE') return false;
                  const sk = p.set_key || p.auction_set;
                  if (poolSetFilter !== 'ALL' && sk !== poolSetFilter) return false;
                  if (q && !p.name.toLowerCase().includes(q) && !(p.set_short || '').toLowerCase().includes(q)) return false;
                  return true;
                });
                if (filtered.length === 0) {
                  return <div className="text-center py-10 text-zinc-500 text-xs">No players match your filter.</div>;
                }
                // Group by set_key
                const groups = new Map();
                for (const p of filtered) {
                  const sk = p.set_key || p.auction_set;
                  if (!groups.has(sk)) groups.set(sk, []);
                  groups.get(sk).push(p);
                }
                return Array.from(groups.entries()).map(([sk, items]) => {
                  const sMeta = (room.sets || []).find((s) => s.key === sk);
                  const soldCnt = items.filter((x) => x.lot_status === 'SOLD').length;
                  const leftCnt = items.filter((x) => x.lot_status === 'UPCOMING' || x.lot_status === 'LIVE').length;
                  return (
                    <div key={sk} className="space-y-1.5">
                      <div className="sticky top-0 z-10 flex items-center justify-between px-3 py-1.5 rounded-lg bg-zinc-800/95 backdrop-blur border border-zinc-700/80 text-[11px]">
                        <span className="font-black text-white flex items-center gap-2">
                          {room.current_set === sk && (
                            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                          )}
                          {sMeta?.label || items[0]?.set_short || sk}
                        </span>
                        <span className="text-zinc-300 font-semibold tabular-nums">
                          {soldCnt} sold • {leftCnt} left • {items.length} shown
                        </span>
                      </div>
                      <div className="grid sm:grid-cols-2 gap-1.5">
                        {items.map((p) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800/80 text-xs"
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              <span className="font-bold text-white truncate">{p.name}</span>
                              {p.nationality_type === 'OVERSEAS' && (
                                <Plane className="w-3 h-3 text-sky-400 shrink-0" />
                              )}
                              {p.prev_team && (
                                <span className="text-[9px] px-1 rounded bg-purple-500/20 text-purple-300 font-bold shrink-0">
                                  {p.prev_team}
                                </span>
                              )}
                            </div>
                            <div className="shrink-0 flex items-center gap-2">
                              <span className="text-[10px] text-zinc-500 tabular-nums">OVR {p.overall}</span>
                              {p.lot_status === 'SOLD' ? (
                                <span className="text-emerald-400 font-bold text-[11px] tabular-nums">
                                  {p.sold_to} {formatMoney(p.sold_price)}
                                </span>
                              ) : p.lot_status === 'UNSOLD' ? (
                                <span className="text-rose-400 font-semibold text-[10px]">UNSOLD</span>
                              ) : p.lot_status === 'LIVE' ? (
                                <span className="text-amber-300 font-black text-[10px]">LIVE</span>
                              ) : (
                                <span className="text-zinc-400 text-[10px] tabular-nums">{formatMoney(p.base_price)}</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
