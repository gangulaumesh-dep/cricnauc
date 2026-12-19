import React, { useState, useMemo, useEffect } from 'react';
import {
  ShieldCheck,
  Play,
  Crown,
  Plane,
  Check,
  Trophy,
  ArrowLeft,
  Sparkles,
  RotateCcw,
  Repeat2,
} from 'lucide-react';
import { api } from '../lib/api.js';
import {
  formatMoney,
  getRoleFromSet,
  ROLE_BADGE_STYLES,
} from '../lib/constants.js';
import { TeamBadge } from './TeamBadge.jsx';
import { BrandLogo } from './BrandLogo.jsx';

const RETENTION_SLABS = [1800, 1400, 1100, 1800, 1400, 1100]; // ₹18, 14, 11, 18, 14, 11 Cr

export function RetentionView({ room, user, onSnapshot, onOpenTrades, onBack }) {
  const isHost = Number(room.creator_id) === Number(user.id);
  const myFranchise = room.franchises.find((f) => Number(f.director_user_id) === Number(user.id));
  const isMega = room.season_type !== 'MINI';

  const [activeTeamCode, setActiveTeamCode] = useState(
    myFranchise?.team_code || room.franchises[0]?.team_code || 'CSK'
  );
  // Map of team_code -> Set<player_id>
  const [selections, setSelections] = useState({});
  const [savedTeams, setSavedTeams] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  // Initialize selections from squad defaults on mount / season change
  useEffect(() => {
    const next = {};
    for (const f of room.franchises) {
      if (isMega) {
        // Default empty (or top retained if previously chosen)
        next[f.team_code] = new Set();
      } else {
        // Mini auction: keep entire squad by default, toggle off to release
        next[f.team_code] = new Set(f.squad.map((p) => p.id));
      }
    }
    setSelections(next);
    setSavedTeams({});
  }, [room.room_code, room.season_no, room.season_type]);

  const activeTeam = room.franchises.find((f) => f.team_code === activeTeamCode);
  const selectedIds = useMemo(
    () => Array.from(selections[activeTeamCode] || []),
    [selections, activeTeamCode]
  );

  const canEdit = useMemo(() => {
    if (!activeTeam) return false;
    if (Number(activeTeam.director_user_id) === Number(user.id)) return true;
    if (isHost) return true;
    return false;
  }, [activeTeam, user.id, isHost]);

  const togglePlayer = (pid) => {
    if (!canEdit || !activeTeam) return;
    setError('');
    setSelections((prev) => {
      const cur = new Set(prev[activeTeamCode] || []);
      if (cur.has(pid)) {
        cur.delete(pid);
      } else {
        if (isMega && cur.size >= 6) {
          setError('Mega Auction allows a maximum of 6 retained players per franchise.');
          return prev;
        }
        cur.add(pid);
      }
      return { ...prev, [activeTeamCode]: cur };
    });
  };

  const quickPickTop = (count) => {
    if (!canEdit || !activeTeam) return;
    const sorted = [...activeTeam.squad].sort((a, b) => b.overall - a.overall);
    const pick = isMega ? sorted.slice(0, Math.min(6, count)) : sorted;
    setSelections((prev) => ({
      ...prev,
      [activeTeamCode]: new Set(pick.map((p) => p.id)),
    }));
  };

  const costStats = useMemo(() => {
    if (!activeTeam) return { cost: 0, refund: 0, rtmLeft: 6, purseAfter: room.purse_cap };
    if (isMega) {
      const cost = selectedIds.reduce((sum, _, idx) => sum + (RETENTION_SLABS[idx] || 1100), 0);
      const rtmLeft = Math.max(0, 6 - selectedIds.length);
      return {
        cost,
        refund: 0,
        rtmLeft,
        purseAfter: Math.max(0, room.purse_cap - cost),
      };
    }
    const keepSet = new Set(selectedIds);
    const refund = activeTeam.squad
      .filter((p) => !keepSet.has(p.id))
      .reduce((sum, p) => sum + (Number(p.sold_price) || 0), 0);
    return {
      cost: 0,
      refund,
      rtmLeft: 0,
      purseAfter: activeTeam.remaining_purse + refund,
    };
  }, [activeTeam, selectedIds, isMega, room.purse_cap]);

  const handleSave = async () => {
    if (!activeTeam || !canEdit) return;
    setBusy(true);
    setError('');
    try {
      const snap = await api.saveRetentions(room.room_code, activeTeamCode, selectedIds);
      onSnapshot(snap);
      setSavedTeams((prev) => ({ ...prev, [activeTeamCode]: true }));
      setToast(
        isMega
          ? `${activeTeamCode}: ${selectedIds.length} retained • ${Math.max(0, 6 - selectedIds.length)} RTM cards locked!`
          : `${activeTeamCode}: Releases saved! Purse updated.`
      );
      setTimeout(() => setToast(''), 3200);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleStartAuction = async () => {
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

  const history = Array.isArray(room.season_history) ? room.season_history : [];

  return (
    <div className="arena-bg min-h-screen flex flex-col pb-24">
      {/* Header */}
      <header className="border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={onBack}
              className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="hidden sm:block pr-2 border-r border-zinc-800">
              <BrandLogo size="sm" subtitle="" showIcon={false} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-black text-white text-sm sm:text-base truncate">
                  Season {room.season_no} • {isMega ? 'MEGA' : 'MINI'} Auction Prep
                </h1>
                <span
                  className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                    isMega
                      ? 'bg-purple-500/20 border-purple-500/40 text-purple-300'
                      : 'bg-sky-500/20 border-sky-500/40 text-sky-300'
                  }`}
                >
                  {isMega ? 'MAX 6 RETAIN + RTM' : 'KEEP / RELEASE'}
                </span>
              </div>
              <div className="text-[11px] text-zinc-400 truncate">
                {room.room_name} • Room <span className="font-mono text-emerald-400">{room.room_code}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={onOpenTrades}
              className="px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Repeat2 className="w-3.5 h-3.5" /> Pre-Auction Trades
            </button>
            {isHost && (
              <button
                onClick={handleStartAuction}
                disabled={busy}
                className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-zinc-700 text-zinc-950 text-xs font-black flex items-center gap-1.5 shadow-lg shadow-emerald-500/25 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {busy ? 'Launching...' : `Start Season ${room.season_no} Auction`}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-5 py-5 space-y-5">
        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
            {error}
          </div>
        )}
        {toast && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold">
            {toast}
          </div>
        )}

        {/* Champions Hall Strip */}
        {history.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 bg-zinc-900/70 border border-amber-500/30 rounded-2xl px-4 py-3">
            <span className="text-[11px] font-black uppercase tracking-wider text-amber-300 flex items-center gap-1.5 mr-2">
              <Trophy className="w-3.5 h-3.5" /> Past Champions
            </span>
            {history.map((h, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-950 border border-zinc-800 text-xs font-bold text-white"
              >
                <span className="text-amber-400">S{h.season_no}</span>
                <TeamBadge code={h.champion_team} size="xs" />
                <span>{h.champion_team}</span>
              </span>
            ))}
          </div>
        )}

        {/* Rule Explainers */}
        <div className="grid sm:grid-cols-3 gap-3">
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4">
            <div className="text-[10px] font-bold uppercase text-purple-400 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              {isMega ? 'IPL Mega Retention Slabs' : 'Mini Auction Rules'}
            </div>
            <p className="text-xs text-zinc-300 mt-1.5 leading-relaxed">
              {isMega
                ? 'Retain 0–6 players. Costs: ₹18 Cr, ₹14 Cr, ₹11 Cr, ₹18 Cr, ₹14 Cr, ₹11 Cr deducted from purse.'
                : 'Keep your core squad & release unwanted players. Released player prices refund directly to your purse.'}
            </p>
          </div>
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4">
            <div className="text-[10px] font-bold uppercase text-emerald-400 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" />
              {isMega ? 'Right-To-Match (RTM) Cards' : 'Fresh Budget Boost'}
            </div>
            <p className="text-xs text-zinc-300 mt-1.5 leading-relaxed">
              {isMega
                ? 'Every unused retention slot becomes 1 RTM card (6 − retained). During live auction, winning team gets 1 final raise!'
                : 'Each team received +₹5 Cr extra purse room to target released stars & unsold legends.'}
            </p>
          </div>
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4">
            <div className="text-[10px] font-bold uppercase text-amber-400 flex items-center gap-1">
              <Crown className="w-3.5 h-3.5" /> Live Action Note
            </div>
            <p className="text-xs text-zinc-300 mt-1.5 leading-relaxed">
              Unretained / released players enter the auction pool inside compact 10–20 player sets in <strong className="text-white">random order</strong>.
            </p>
          </div>
        </div>

        {/* Team Tabs */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {room.franchises.map((f) => {
            const isActive = f.team_code === activeTeamCode;
            const isMine = Number(f.director_user_id) === Number(user.id);
            const rtm = f.rtm_left ?? (isMega ? 6 : 0);
            return (
              <button
                key={f.team_code}
                type="button"
                onClick={() => {
                  setActiveTeamCode(f.team_code);
                  setError('');
                }}
                className={`shrink-0 flex items-center gap-2 px-3 py-2 rounded-xl border transition cursor-pointer ${
                  isActive
                    ? 'bg-emerald-500/15 border-emerald-500 text-white shadow'
                    : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                }`}
              >
                <TeamBadge code={f.team_code} size="xs" />
                <div className="text-left">
                  <div className="text-xs font-black flex items-center gap-1">
                    {f.team_code}
                    {isMine && <span className="text-[9px] text-emerald-400">YOU</span>}
                    {savedTeams[f.team_code] && <Check className="w-3 h-3 text-emerald-400" />}
                  </div>
                  <div className="text-[9px] text-zinc-500 tabular-nums">
                    {f.squad_count}p {isMega ? `• RTM ${rtm}` : ''}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Active Team Retention Builder */}
        {activeTeam && (
          <section className="bg-zinc-900/90 border border-zinc-800 rounded-2xl overflow-hidden shadow-xl">
            <div className="p-4 sm:p-5 border-b border-zinc-800 bg-zinc-950/60 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <TeamBadge code={activeTeam.team_code} size="lg" />
                <div>
                  <h2 className="text-base sm:text-lg font-black text-white">{activeTeam.name}</h2>
                  <div className="text-xs text-zinc-400">
                    Director: <span className="text-zinc-200 font-semibold">{activeTeam.franchise_director_name || 'Open Slot'}</span>
                    {' • '}
                    {activeTeam.squad_count} players from Season {room.season_no - 1}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {isMega ? (
                  <>
                    <div className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs">
                      <span className="text-zinc-500">Retained:</span>{' '}
                      <strong className="text-white tabular-nums">{selectedIds.length}/6</strong>
                    </div>
                    <div className="px-3 py-1.5 rounded-xl bg-purple-500/15 border border-purple-500/40 text-xs text-purple-300 font-bold tabular-nums">
                      RTM Earned: {costStats.rtmLeft}
                    </div>
                    <div className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs tabular-nums">
                      <span className="text-zinc-500">Cost:</span>{' '}
                      <strong className="text-rose-300">{formatMoney(costStats.cost)}</strong>
                    </div>
                  </>
                ) : (
                  <div className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-300 font-bold tabular-nums">
                    Refund: +{formatMoney(costStats.refund)}
                  </div>
                )}
                <div className="px-3 py-1.5 rounded-xl bg-zinc-950 border border-emerald-500/40 text-xs tabular-nums">
                  <span className="text-zinc-500">Auction Purse:</span>{' '}
                  <strong className="text-emerald-400">{formatMoney(costStats.purseAfter)}</strong>
                </div>
              </div>
            </div>

            {canEdit && (
              <div className="px-4 sm:px-5 py-2.5 border-b border-zinc-800/80 bg-zinc-950/30 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {isMega ? (
                    <>
                      <button
                        type="button"
                        onClick={() => quickPickTop(4)}
                        className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold cursor-pointer"
                      >
                        Auto Top 4 (2 RTM)
                      </button>
                      <button
                        type="button"
                        onClick={() => quickPickTop(6)}
                        className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold cursor-pointer"
                      >
                        Auto Top 6 (0 RTM)
                      </button>
                      <button
                        type="button"
                        onClick={() => quickPickTop(0)}
                        className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-400 font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" /> Clear (6 RTM)
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => quickPickTop(99)}
                      className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold cursor-pointer"
                    >
                      Keep Everyone
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleSave}
                  disabled={busy}
                  className="px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-zinc-700 text-zinc-950 font-black text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  {busy ? 'Saving...' : `Save ${activeTeamCode} ${isMega ? 'Retentions' : 'Squad'}`}
                </button>
              </div>
            )}

            <div className="p-4 sm:p-5">
              {activeTeam.squad.length === 0 ? (
                <div className="text-center py-10 text-sm text-zinc-500 border border-dashed border-zinc-800 rounded-xl">
                  No players from previous season — this team enters the auction with full purse ({formatMoney(room.purse_cap)}) and {isMega ? '6 RTM cards' : 'clean slate'}.
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {activeTeam.squad.map((p) => {
                    const selIdx = selectedIds.indexOf(p.id);
                    const isSelected = selIdx >= 0;
                    const role = getRoleFromSet(p.auction_set);
                    const slabCost = isMega && isSelected ? RETENTION_SLABS[selIdx] || 1100 : null;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => togglePlayer(p.id)}
                        disabled={!canEdit}
                        className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition ${
                          canEdit ? 'cursor-pointer' : 'cursor-default opacity-80'
                        } ${
                          isSelected
                            ? 'bg-emerald-500/12 border-emerald-500 ring-1 ring-emerald-500/30'
                            : 'bg-zinc-950 border-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-white truncate">{p.name}</span>
                            {p.nationality_type === 'OVERSEAS' && (
                              <Plane className="w-3 h-3 text-sky-400 shrink-0" />
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 mt-1">
                            <span className={`text-[9px] px-1.5 py-0.2 rounded border font-bold ${ROLE_BADGE_STYLES[role]}`}>
                              {role}
                            </span>
                            <span className="text-[10px] text-zinc-500 tabular-nums">OVR {p.overall}</span>
                            {Number(p.total_rating_boost) > 0 && (
                              <span className="text-[9px] px-1 rounded bg-emerald-500/20 text-emerald-300 font-black">
                                ▲ +{p.total_rating_boost}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          {isSelected ? (
                            <>
                              <span className="inline-block text-[9px] font-black px-2 py-0.5 rounded-full bg-emerald-500 text-zinc-950">
                                {isMega ? `RETAIN #${selIdx + 1}` : 'KEEPING'}
                              </span>
                              <div className="text-[10px] font-bold text-emerald-300 tabular-nums mt-0.5">
                                {isMega ? formatMoney(slabCost) : formatMoney(p.sold_price)}
                              </div>
                            </>
                          ) : (
                            <>
                              <span className="inline-block text-[9px] font-bold px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400">
                                {isMega ? 'RELEASE' : 'RELEASED'}
                              </span>
                              <div className="text-[10px] text-zinc-500 tabular-nums mt-0.5">
                                {isMega ? 'RTM elig.' : `+${formatMoney(p.sold_price)}`}
                              </div>
                            </>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
