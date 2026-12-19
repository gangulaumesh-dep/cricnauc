import React, { useState, useEffect } from 'react';
import {
  Plus,
  LogIn,
  Gavel,
  Sparkles,
  Trophy,
  Layers,
  Clock,
  Users,
  RefreshCw,
  LogOut,
  ArrowRight,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { formatMoney, POOL_LABELS } from '../lib/constants.js';
import { BrandLogo } from './BrandLogo.jsx';

const POOL_OPTIONS = [
  {
    id: 'CLASSIC_IPL_2027',
    title: 'Classic IPL 2027',
    desc: '262 current & emerging IPL stars across all 10 role sets.',
    icon: Sparkles,
    badge: 'PRESENT',
  },
  {
    id: 'LEGENDS',
    title: 'All-Time Legends',
    desc: '256 iconic greats from Bradman & Tendulkar to Warne & Gayle.',
    icon: Trophy,
    badge: 'RETRO',
  },
  {
    id: 'MIXED',
    title: 'Mixed Mega Pool',
    desc: '518 players — Classic IPL 2027 + All-Time Legends combined.',
    icon: Layers,
    badge: 'MEGA',
  },
];

export function LobbyHub({ user, initialRoomCode = '', onRoomEntered, onSignOut }) {
  const [tab, setTab] = useState(initialRoomCode ? 'join' : 'create');
  const [roomName, setRoomName] = useState(`${user.director_name}'s IPL Mega Auction`);
  const [poolType, setPoolType] = useState('CLASSIC_IPL_2027');
  const [purseCap, setPurseCap] = useState(12000);
  const [maxSquadSize, setMaxSquadSize] = useState(25);
  const [maxOverseasSquad, setMaxOverseasSquad] = useState(8);
  const [maxOverseasXi, setMaxOverseasXi] = useState(4);
  const [timerSeconds, setTimerSeconds] = useState(12);
  const [joinCode, setJoinCode] = useState(initialRoomCode.toUpperCase());
  const [rooms, setRooms] = useState([]);
  const [myRooms, setMyRooms] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadRooms = async () => {
    try {
      const [all, mine] = await Promise.all([api.listRooms(), api.listMyRooms()]);
      setRooms(all);
      setMyRooms(mine);
    } catch {
      // silent
    }
  };

  useEffect(() => {
    loadRooms();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const snap = await api.createRoom({
        room_name: roomName.trim(),
        pool_type: poolType,
        purse_cap: purseCap,
        max_squad_size: maxSquadSize,
        max_overseas_squad: maxOverseasSquad,
        max_overseas_xi: maxOverseasXi,
        timer_seconds: timerSeconds,
      });
      onRoomEntered(snap);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (codeArg) => {
    const code = String(codeArg || joinCode).trim().toUpperCase();
    if (code.length < 4) {
      setError('Enter a valid 6-character room code.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const snap = await api.getRoom(code);
      onRoomEntered(snap);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="arena-bg min-h-screen flex flex-col">
      {/* Header */}
      <header className="border-b border-zinc-800/80 bg-zinc-950/70 backdrop-blur sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
          <BrandLogo size="md" subtitle="Auction Hub" />

          <div className="flex items-center gap-3">
            <div className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              <span className="font-bold text-white">{user.director_name}</span>
              {user.email && <span className="text-zinc-500 hidden sm:inline">({user.email})</span>}
            </div>
            <button
              onClick={onSignOut}
              className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white transition cursor-pointer"
              title="Switch Director"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-6 py-10 space-y-8">
        <div className="text-center space-y-2">
          <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">Step 2 of 3</div>
          <h1 className="text-3xl sm:text-4xl font-black text-white tracking-tight">
            Welcome, {user.director_name}
          </h1>
          <p className="text-zinc-400 text-sm">
            Create a custom IPL auction room or join your friends with a 6-character code.
          </p>
        </div>

        {/* Main Card */}
        <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl overflow-hidden shadow-2xl">
          {/* Tabs */}
          <div className="grid grid-cols-2 border-b border-zinc-800 bg-zinc-950/60 p-1.5 gap-1.5">
            <button
              onClick={() => { setTab('create'); setError(''); }}
              className={`py-2.5 px-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
                tab === 'create'
                  ? 'bg-emerald-500 text-zinc-950 shadow'
                  : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
              }`}
            >
              <Plus className="w-4 h-4" /> Create Auction Room
            </button>
            <button
              onClick={() => { setTab('join'); setError(''); loadRooms(); }}
              className={`py-2.5 px-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
                tab === 'join'
                  ? 'bg-emerald-500 text-zinc-950 shadow'
                  : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
              }`}
            >
              <LogIn className="w-4 h-4" /> Join Room via Code
            </button>
          </div>

          <div className="p-6 sm:p-8">
            {error && (
              <div className="mb-5 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                {error}
              </div>
            )}

            {tab === 'create' ? (
              <form onSubmit={handleCreate} className="space-y-6">
                {/* Room Name */}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-2">
                    Custom Auction Room Name
                  </label>
                  <input
                    type="text"
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    placeholder="e.g., Friends IPL 2027 Mega Draft"
                    maxLength={80}
                    required
                    className="w-full px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-700/80 text-white font-semibold placeholder-zinc-500 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>

                {/* Auction Pool Selection */}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-2">
                    Auction Player Pool
                  </label>
                  <div className="grid sm:grid-cols-3 gap-3">
                    {POOL_OPTIONS.map((opt) => {
                      const active = poolType === opt.id;
                      const Icon = opt.icon;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPoolType(opt.id)}
                          className={`text-left p-4 rounded-xl border transition cursor-pointer ${
                            active
                              ? 'bg-emerald-500/10 border-emerald-500 ring-1 ring-emerald-500/40'
                              : 'bg-zinc-950 border-zinc-800 hover:border-zinc-700'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-2">
                            <Icon className={`w-4 h-4 ${active ? 'text-emerald-400' : 'text-zinc-500'}`} />
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                active ? 'bg-emerald-500 text-zinc-950' : 'bg-zinc-800 text-zinc-400'
                              }`}
                            >
                              {opt.badge}
                            </span>
                          </div>
                          <div className="font-bold text-sm text-white">{opt.title}</div>
                          <div className="text-[11px] text-zinc-400 mt-1 leading-snug">{opt.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Room Rules Grid */}
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3.5">
                    <label className="block text-[11px] font-bold text-zinc-400 mb-2">Purse Cap</label>
                    <select
                      value={purseCap}
                      onChange={(e) => setPurseCap(Number(e.target.value))}
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-2 text-sm text-white font-semibold focus:outline-none focus:border-emerald-500"
                    >
                      <option value={10000}>₹100 Cr</option>
                      <option value={12000}>₹120 Cr (Default)</option>
                      <option value={13000}>₹130 Cr</option>
                      <option value={15000}>₹150 Cr</option>
                    </select>
                  </div>

                  <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3.5">
                    <label className="block text-[11px] font-bold text-zinc-400 mb-2">Max Squad Size (Min 18)</label>
                    <select
                      value={maxSquadSize}
                      onChange={(e) => setMaxSquadSize(Number(e.target.value))}
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-2 text-sm text-white font-semibold focus:outline-none focus:border-emerald-500"
                    >
                      {[18, 19, 20, 21, 22, 23, 24, 25].map((n) => (
                        <option key={n} value={n}>{n} Players</option>
                      ))}
                    </select>
                  </div>

                  <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3.5">
                    <label className="block text-[11px] font-bold text-zinc-400 mb-2">Overseas Cap (Squad)</label>
                    <select
                      value={maxOverseasSquad}
                      onChange={(e) => setMaxOverseasSquad(Number(e.target.value))}
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-2 text-sm text-white font-semibold focus:outline-none focus:border-emerald-500"
                    >
                      {[6, 7, 8].map((n) => (
                        <option key={n} value={n}>Max {n} Overseas</option>
                      ))}
                    </select>
                  </div>

                  <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3.5">
                    <label className="block text-[11px] font-bold text-zinc-400 mb-2">
                      <Clock className="w-3 h-3 inline mr-1" /> Bid Timer
                    </label>
                    <select
                      value={timerSeconds}
                      onChange={(e) => setTimerSeconds(Number(e.target.value))}
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-2 text-sm text-white font-semibold focus:outline-none focus:border-emerald-500"
                    >
                      <option value={8}>8s Fast</option>
                      <option value={12}>12s Standard</option>
                      <option value={15}>15s Relaxed</option>
                      <option value={20}>20s Chill</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 pt-2 border-t border-zinc-800">
                  <div className="text-xs text-zinc-500">
                    Squads: <strong className="text-zinc-300">Min 18 / Max {maxSquadSize}</strong> • Playing XI OS: <strong className="text-zinc-300">{maxOverseasXi}</strong> • Unclaimed teams stay <strong className="text-zinc-300">Open</strong> until you click Fill Bots
                  </div>
                  <button
                    type="submit"
                    disabled={busy || roomName.trim().length < 2}
                    className="py-3 px-6 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-extrabold text-sm flex items-center gap-2 transition cursor-pointer"
                  >
                    {busy ? 'Creating...' : 'Create Room & Enter Lobby'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-6">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleJoin();
                  }}
                  className="flex flex-col sm:flex-row gap-3"
                >
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
                    placeholder="ENTER 6-CHAR CODE (e.g., IPL27X)"
                    className="flex-1 px-4 py-3.5 rounded-xl bg-zinc-950 border border-zinc-700 text-white font-mono text-lg tracking-widest uppercase placeholder:text-xs placeholder:font-sans placeholder:tracking-normal placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="submit"
                    disabled={busy || joinCode.length < 4}
                    className="px-7 py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-extrabold text-sm transition cursor-pointer"
                  >
                    {busy ? 'Joining...' : 'Join Room'}
                  </button>
                </form>

                {/* Active Rooms */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                      Recent Rooms ({rooms.length})
                    </h3>
                    <button
                      onClick={loadRooms}
                      className="text-xs text-zinc-400 hover:text-emerald-400 flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Refresh
                    </button>
                  </div>

                  {rooms.length === 0 ? (
                    <div className="text-center py-10 border border-dashed border-zinc-800 rounded-xl text-sm text-zinc-500">
                      No rooms yet. Create the first auction room!
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                      {rooms.map((r) => (
                        <div
                          key={r.id}
                          className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-700 transition"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm text-white truncate">{r.room_name}</span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300">
                                {r.status}
                              </span>
                            </div>
                            <div className="text-xs text-zinc-500 mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                              <span className="font-mono text-emerald-400">{r.room_code}</span>
                              <span>{POOL_LABELS[r.pool_type] || r.pool_type}</span>
                              <span>{formatMoney(r.purse_cap)}</span>
                              <span className="inline-flex items-center gap-1">
                                <Users className="w-3 h-3" /> {r.human_count} human
                              </span>
                            </div>
                          </div>
                          <button
                            onClick={() => handleJoin(r.room_code)}
                            className="shrink-0 px-4 py-2 rounded-lg bg-zinc-800 hover:bg-emerald-500 hover:text-zinc-950 text-xs font-bold text-white transition cursor-pointer"
                          >
                            Enter
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* My Saved Rooms (Restored via Gmail) */}
        {myRooms.length > 0 && (
          <section className="bg-zinc-900/80 border border-emerald-500/25 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-black uppercase tracking-wider text-emerald-400">
                My Saved Rooms ({myRooms.length})
              </h2>
              <span className="text-[11px] text-zinc-500">Linked to {user.email || user.director_name}</span>
            </div>
            <div className="grid sm:grid-cols-2 gap-2.5">
              {myRooms.map((r) => (
                <button
                  key={r.id}
                  onClick={() => handleJoin(r.room_code)}
                  className="text-left p-3.5 rounded-xl bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 hover:border-emerald-500/50 transition flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-white truncate">{r.room_name}</span>
                      <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                        {r.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      <span className="font-mono text-emerald-400">{r.room_code}</span>
                      {r.my_team_code && <span> • Your team: <strong className="text-white">{r.my_team_code}</strong></span>}
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-zinc-500 shrink-0" />
                </button>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
