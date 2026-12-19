import React, { useState } from 'react';
import {
  Copy,
  Check,
  Crown,
  Bot,
  UserX,
  ArrowLeftRight,
  Play,
  ArrowLeft,
  Users,
  Shield,
  Link2,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { formatMoney, POOL_LABELS, TEAM_MAP } from '../lib/constants.js';
import { TeamBadge } from './TeamBadge.jsx';
import { BrandLogo } from './BrandLogo.jsx';

export function RoomLobby({ room, user, onlineCount = 1, onSnapshot, onBack }) {
  const isHost = Number(room.creator_id) === Number(user.id);
  const myFranchise = room.franchises.find((f) => Number(f.director_user_id) === Number(user.id));

  const [pickingTeam, setPickingTeam] = useState(null);
  const [franDirName, setFranDirName] = useState(user.director_name);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [swapFrom, setSwapFrom] = useState('');
  const [swapTo, setSwapTo] = useState('');
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const humanCount = room.franchises.filter((f) => Boolean(f.director_user_id)).length;
  const botCount = room.franchises.filter((f) => f.is_ai).length;
  const openCount = room.franchises.filter((f) => !f.director_user_id && !f.is_ai).length;

  const handleFillBots = async () => {
    setBusy(true);
    setError('');
    try {
      const snap = await api.fillBots(room.room_code);
      onSnapshot(snap);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleClearBots = async () => {
    setBusy(true);
    setError('');
    try {
      const snap = await api.clearBots(room.room_code);
      onSnapshot(snap);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBot = async (teamCode) => {
    setBusy(true);
    setError('');
    try {
      const snap = await api.toggleBot(room.room_code, teamCode);
      onSnapshot(snap);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const copyCode = () => {
    navigator.clipboard.writeText(room.room_code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const copyLink = () => {
    const url = `${window.location.origin}/?room=${room.room_code}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const openTeamPicker = (f) => {
    if (f.director_user_id && Number(f.director_user_id) !== Number(user.id)) return;
    setError('');
    setFranDirName(
      Number(f.director_user_id) === Number(user.id)
        ? f.franchise_director_name || user.director_name
        : user.director_name
    );
    setPickingTeam(f);
  };

  const confirmClaimTeam = async (e) => {
    e.preventDefault();
    if (!pickingTeam || !franDirName.trim()) return;
    setBusy(true);
    setError('');
    try {
      const snap = await api.selectTeam(room.room_code, pickingTeam.team_code, franDirName.trim());
      onSnapshot(snap);
      setPickingTeam(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRelease = async () => {
    setBusy(true);
    setError('');
    try {
      const snap = await api.releaseTeam(room.room_code);
      onSnapshot(snap);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleKick = async (teamCode) => {
    setBusy(true);
    setError('');
    try {
      const snap = await api.kickDirector(room.room_code, teamCode);
      onSnapshot(snap);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSwap = async (e) => {
    e.preventDefault();
    if (!swapFrom || !swapTo || swapFrom === swapTo) return;
    setBusy(true);
    setError('');
    try {
      const snap = await api.reassignTeams(room.room_code, swapFrom, swapTo);
      onSnapshot(snap);
      setSwapFrom('');
      setSwapTo('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleStart = async () => {
    setBusy(true);
    setError('');
    try {
      const snap = await api.startAuction(room.room_code);
      onSnapshot(snap);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="arena-bg min-h-screen flex flex-col">
      {/* Sticky Lobby Header */}
      <header className="border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={onBack}
              className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white transition cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="hidden sm:block pr-2 border-r border-zinc-800">
              <BrandLogo size="sm" subtitle="" showIcon={false} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-black text-white text-base sm:text-lg truncate">{room.room_name}</h1>
                {isHost && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-bold">
                    <Crown className="w-3 h-3" /> HOST
                  </span>
                )}
              </div>
              <div className="text-[11px] text-zinc-400 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <span>{POOL_LABELS[room.pool_type]}</span>
                <span>•</span>
                <span>Purse {formatMoney(room.purse_cap)}</span>
                <span>•</span>
                <span>Max {room.max_squad_size} / {room.max_overseas_squad} OS</span>
                <span>•</span>
                <span className="text-emerald-400">{onlineCount} online</span>
              </div>
            </div>
          </div>

          {/* Share Code & Admin Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={copyCode}
              className="flex items-center gap-2 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-mono font-bold text-emerald-400 cursor-pointer"
              title="Copy Room Code"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {room.room_code}
            </button>
            <button
              onClick={copyLink}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-zinc-300 cursor-pointer"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Link2 className="w-3.5 h-3.5" />}
              {copiedLink ? 'Copied Link' : 'Share Link'}
            </button>

            {isHost && (
              <>
                <button
                  onClick={() => setShowAdminModal(true)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-amber-500/40 text-xs font-bold text-amber-300 cursor-pointer"
                >
                  <Shield className="w-3.5 h-3.5" /> Manage Teams
                </button>
                <button
                  onClick={handleStart}
                  disabled={busy}
                  className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-zinc-700 text-zinc-950 text-xs font-black transition cursor-pointer shadow-lg shadow-emerald-500/20"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {busy ? 'Starting...' : 'Start Auction'}
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-5 py-7 space-y-6">
        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
            {error}
          </div>
        )}

        {/* Status Banner */}
        <div className="flex flex-wrap items-center justify-between gap-4 bg-zinc-900/70 border border-zinc-800 rounded-2xl px-5 py-4">
          <div className="space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
              Step 3 of 3 • Franchise Selection
            </div>
            <p className="text-sm text-zinc-300">
              {myFranchise ? (
                <>
                  You control <strong className="text-white">{myFranchise.name}</strong> as{' '}
                  <strong className="text-emerald-300">{myFranchise.franchise_director_name}</strong>.{' '}
                  {isHost ? 'Friends can join with the Room Code and claim any Open team. Click "Fill Bots" only if you want AI.' : 'Waiting for Host to start the auction.'}
                </>
              ) : (
                'Click any available IPL franchise below and enter your Franchise Director Name.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-emerald-400" />
              <span className="font-bold tabular-nums">{humanCount}/10</span> Human
            </div>
            <div className="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-400">
              <span className="font-bold tabular-nums text-white">{openCount}</span> Open
            </div>
            {botCount > 0 && (
              <div className="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sky-300 flex items-center gap-1.5">
                <Bot className="w-3.5 h-3.5" />
                <span className="font-bold tabular-nums">{botCount}</span> AI Bots
              </div>
            )}
            {isHost && openCount > 0 && (
              <button
                onClick={handleFillBots}
                disabled={busy}
                className="px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 font-bold flex items-center gap-1 cursor-pointer"
              >
                <Bot className="w-3.5 h-3.5" /> Fill Bots ({openCount})
              </button>
            )}
            {isHost && botCount > 0 && (
              <button
                onClick={handleClearBots}
                disabled={busy}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold cursor-pointer"
              >
                Clear Bots
              </button>
            )}
            {myFranchise && (
              <button
                onClick={handleRelease}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold cursor-pointer"
              >
                Release Team
              </button>
            )}
          </div>
        </div>

        {/* 10 IPL Franchises 5x2 Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {room.franchises.map((f) => {
            const isMine = Number(f.director_user_id) === Number(user.id);
            const isOtherHuman = Boolean(f.director_user_id) && !isMine;
            const isOpenSlot = !f.director_user_id && !f.is_ai;
            const isTeamHost = Number(f.director_user_id) === Number(room.creator_id);

            return (
              <div
                key={f.team_code}
                onClick={() => openTeamPicker(f)}
                className={`group relative rounded-2xl border p-4 transition flex flex-col justify-between min-h-[168px] ${
                  isMine
                    ? 'bg-emerald-500/10 border-emerald-500 ring-1 ring-emerald-500/40 cursor-pointer'
                    : isOtherHuman
                    ? 'bg-zinc-900/60 border-zinc-800 cursor-default'
                    : 'bg-zinc-900/90 border-zinc-800 hover:border-emerald-500/60 hover:bg-zinc-900 cursor-pointer'
                }`}
              >
                {/* Accent bar */}
                <div
                  className="absolute top-0 left-4 right-4 h-0.5 rounded-full opacity-80"
                  style={{ backgroundColor: f.primary }}
                />

                <div className="flex items-start justify-between gap-2">
                  <TeamBadge code={f.team_code} size="lg" />
                  <div className="flex flex-col items-end gap-1">
                    {isMine && (
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500 text-zinc-950">
                        YOU
                      </span>
                    )}
                    {isTeamHost && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-0.5">
                        <Crown className="w-2.5 h-2.5" /> HOST
                      </span>
                    )}
                    {f.is_ai && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30 flex items-center gap-1">
                        <Bot className="w-2.5 h-2.5" /> AI BOT
                      </span>
                    )}
                    {isOpenSlot && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400">
                        OPEN
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-3">
                  <div className="font-bold text-sm text-white leading-tight">{f.name}</div>
                  <div className="text-[11px] text-zinc-500 mt-0.5">{f.city}</div>
                </div>

                <div className="mt-3 pt-2.5 border-t border-zinc-800/80 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className={`text-xs font-bold truncate ${isOpenSlot ? 'text-zinc-500 italic' : f.is_ai ? 'text-sky-300' : isMine ? 'text-emerald-300' : 'text-zinc-200'}`}>
                      {f.franchise_director_name || 'Available to claim'}
                    </div>
                    <div className="text-[10px] text-zinc-500 tabular-nums">
                      Purse: {formatMoney(f.remaining_purse)}
                    </div>
                  </div>
                  {isHost && isOtherHuman && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleKick(f.team_code);
                      }}
                      className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/25 border border-rose-500/30 text-rose-400 cursor-pointer"
                      title="Kick Director from Room"
                    >
                      <UserX className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </main>

      {/* Franchise Director Name Modal (Step 3) */}
      {pickingTeam && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={confirmClaimTeam}
            className="bg-zinc-900 border border-zinc-700 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl animate-slide-up"
          >
            <div className="flex items-center gap-3">
              <TeamBadge code={pickingTeam.team_code} size="lg" />
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                  Claim Franchise
                </div>
                <h2 className="text-lg font-black text-white">{pickingTeam.name}</h2>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-2">
                Franchise Director Name
              </label>
              <input
                type="text"
                value={franDirName}
                onChange={(e) => setFranDirName(e.target.value)}
                placeholder="Displayed beside your team badge"
                maxLength={60}
                autoFocus
                required
                className="w-full px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-700 text-white font-semibold focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
              />
              <p className="text-[11px] text-zinc-500 mt-1.5">
                Shown alongside <strong className="text-zinc-300">{pickingTeam.team_code}</strong> throughout the auction, trade window, and tournament.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPickingTeam(null)}
                className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !franDirName.trim()}
                className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-black cursor-pointer"
              >
                {busy ? 'Confirming...' : `Lock In ${pickingTeam.team_code}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Host Admin Modal: Kick / Reassign / Swap */}
      {showAdminModal && isHost && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-2xl max-w-2xl w-full p-6 space-y-5 shadow-2xl max-h-[88vh] overflow-y-auto animate-slide-up">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Shield className="w-5 h-5 text-amber-400" />
                <h2 className="text-lg font-black text-white">Host Lobby Admin</h2>
              </div>
              <button
                onClick={() => setShowAdminModal(false)}
                className="px-3 py-1 rounded-lg bg-zinc-800 text-xs font-bold text-zinc-300 hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>

            {/* Swap / Reassign Team */}
            <form onSubmit={handleSwap} className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-3">
              <div className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                <ArrowLeftRight className="w-3.5 h-3.5 text-emerald-400" /> Change / Reassign or Swap Teams
              </div>
              <div className="grid sm:grid-cols-3 gap-2.5 items-center">
                <select
                  value={swapFrom}
                  onChange={(e) => setSwapFrom(e.target.value)}
                  className="bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-xs text-white"
                >
                  <option value="">Select Team A...</option>
                  {room.franchises.map((f) => (
                    <option key={f.team_code} value={f.team_code}>
                      {f.team_code} — {f.franchise_director_name} {f.is_ai ? '(AI)' : ''}
                    </option>
                  ))}
                </select>
                <select
                  value={swapTo}
                  onChange={(e) => setSwapTo(e.target.value)}
                  className="bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-xs text-white"
                >
                  <option value="">Select Team B...</option>
                  {room.franchises.map((f) => (
                    <option key={f.team_code} value={f.team_code}>
                      {f.team_code} — {f.franchise_director_name} {f.is_ai ? '(AI)' : ''}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={busy || !swapFrom || !swapTo || swapFrom === swapTo}
                  className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 text-xs font-black cursor-pointer"
                >
                  Swap / Reassign
                </button>
              </div>
            </form>

            {/* Participant list with Kick */}
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                All 10 Franchise Slots
              </div>
              {room.franchises.map((f) => {
                const isTeamHost = Number(f.director_user_id) === Number(room.creator_id);
                return (
                  <div
                    key={f.team_code}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-zinc-950 border border-zinc-800"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <TeamBadge code={f.team_code} size="sm" />
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white truncate">
                          {TEAM_MAP[f.team_code]?.name}
                        </div>
                        <div className="text-xs text-zinc-400 flex items-center gap-2">
                          <span>{f.franchise_director_name || 'Open Slot'}</span>
                          {f.is_ai ? (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300">AI BOT</span>
                          ) : !f.director_user_id ? (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">OPEN</span>
                          ) : isTeamHost ? (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">HOST</span>
                          ) : (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">HUMAN</span>
                          )}
                        </div>
                      </div>
                    </div>
                    {f.director_user_id && !isTeamHost ? (
                      <button
                        onClick={() => handleKick(f.team_code)}
                        className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <UserX className="w-3.5 h-3.5" /> Kick
                      </button>
                    ) : !f.director_user_id ? (
                      <button
                        onClick={() => handleToggleBot(f.team_code)}
                        className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-sky-500/20 border border-zinc-700 text-xs font-bold text-zinc-200 flex items-center gap-1 cursor-pointer"
                      >
                        <Bot className="w-3.5 h-3.5 text-sky-400" /> {f.is_ai ? 'Remove Bot' : 'Add Bot'}
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
