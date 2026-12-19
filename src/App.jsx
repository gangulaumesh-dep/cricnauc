import React, { useState, useEffect, useCallback, useRef } from 'react';
import { api, setApiDirectorId } from './lib/api.js';
import { getSocket } from './lib/socket.js';
import { sound } from './lib/sound.js';
import { SignInView } from './components/SignInView.jsx';
import { LobbyHub } from './components/LobbyHub.jsx';
import { RoomLobby } from './components/RoomLobby.jsx';
import { LiveAuctionRoom } from './components/LiveAuctionRoom.jsx';
import { TradeWindow } from './components/TradeWindow.jsx';
import { AuctionSummary } from './components/AuctionSummary.jsx';
import { TournamentHub } from './components/TournamentHub.jsx';

const STORAGE_KEY = 'rcg_director_user_v1';

export default function App() {
  const [user, setUser] = useState(null);
  const [dbHealth, setDbHealth] = useState({ ok: true });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [room, setRoom] = useState(null);
  const [tournament, setTournament] = useState(null);
  const [viewOverride, setViewOverride] = useState(null); // 'summary' | 'tournament' | null
  const [onlineCount, setOnlineCount] = useState(1);
  const [hammerOverlay, setHammerOverlay] = useState(null);
  const [globalNotice, setGlobalNotice] = useState('');
  const hammerTimerRef = useRef(null);

  const initialUrlCode = new URLSearchParams(window.location.search).get('room') || '';

  // Health check + restore saved Director session
  useEffect(() => {
    api.health().then(setDbHealth).catch(() => setDbHealth({ ok: false }));
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved?.id) {
        setApiDirectorId(saved.id);
        api
          .getDirector(saved.id)
          .then((u) => setUser(u))
          .catch(() => {
            localStorage.removeItem(STORAGE_KEY);
            setApiDirectorId(null);
          });
      }
    } catch {
      // ignore
    }
  }, []);

  // Load tournament whenever room enters COMPLETED with an active tournament
  useEffect(() => {
    if (!room?.room_code) {
      setTournament(null);
      return;
    }
    if (room.tournament?.id && !tournament) {
      api.getTournament(room.room_code).then((ov) => ov && setTournament(ov)).catch(() => {});
    }
  }, [room?.room_code, room?.tournament?.id]);

  // Socket.io live room sync
  useEffect(() => {
    if (!room?.room_code || !user) return;
    const socket = getSocket();

    const join = () => {
      socket.emit('room:join', {
        roomCode: room.room_code,
        userId: user.id,
        directorName: user.director_name,
      });
    };

    join();

    const onSnapshot = (snap) => {
      if (snap?.room_code === room.room_code) {
        setRoom(snap);
      }
    };
    const onPresence = ({ count }) => setOnlineCount(count || 1);
    const onHammer = (payload) => {
      setHammerOverlay(payload);
      if (hammerTimerRef.current) clearTimeout(hammerTimerRef.current);
      hammerTimerRef.current = setTimeout(() => setHammerOverlay(null), 1900);
    };
    const onBid = () => {
      // slight audio feedback happens inside LiveAuctionRoom for local bids; keep subtle here
    };
    const onKicked = ({ kicked_user_id, team_code, stage }) => {
      if (Number(kicked_user_id) === Number(user.id)) {
        if (stage === 'LIVE' || stage === 'PAUSED') {
          setGlobalNotice(`You were removed from ${team_code} — pick any Open team to rejoin live or exit to Hub.`);
          setTimeout(() => setGlobalNotice(''), 6000);
        } else {
          setGlobalNotice(`You were removed from ${team_code} by the host.`);
          setTimeout(() => setGlobalNotice(''), 4500);
          setRoom(null);
          setTournament(null);
          setViewOverride(null);
        }
      }
    };
    const onTradeResolved = (p) => {
      if (p.status === 'ACCEPTED') {
        sound.trade();
        setGlobalNotice(`TRADE COMPLETED: ${p.proposing_team} ⇄ ${p.receiving_team}`);
        setTimeout(() => setGlobalNotice(''), 4500);
      }
    };
    const onTournamentUpdated = () => {
      api.getTournament(room.room_code).then((ov) => {
        if (ov) setTournament(ov);
      }).catch(() => {});
    };

    socket.on('connect', join);
    socket.on('room:snapshot', onSnapshot);
    socket.on('room:presence', onPresence);
    socket.on('auction:hammer', onHammer);
    socket.on('auction:bid', onBid);
    socket.on('lobby:kicked', onKicked);
    socket.on('trade:resolved', onTradeResolved);
    socket.on('tournament:updated', onTournamentUpdated);
    socket.on('tournament:match_completed', onTournamentUpdated);

    return () => {
      socket.emit('room:leave', { roomCode: room.room_code });
      socket.off('connect', join);
      socket.off('room:snapshot', onSnapshot);
      socket.off('room:presence', onPresence);
      socket.off('auction:hammer', onHammer);
      socket.off('auction:bid', onBid);
      socket.off('lobby:kicked', onKicked);
      socket.off('trade:resolved', onTradeResolved);
      socket.off('tournament:updated', onTournamentUpdated);
      socket.off('tournament:match_completed', onTournamentUpdated);
    };
  }, [room?.room_code, user?.id]);

  // Automatic real-time HTTP polling fallback for serverless cloud deploys (e.g., Vercel + Supabase)
  useEffect(() => {
    if (!room?.room_code || !user) return;
    const socket = getSocket();
    const intervalMs = room.status === 'LIVE' ? 1200 : room.status === 'TRADING' || room.status === 'PAUSED' ? 2000 : 3200;
    const timer = setInterval(() => {
      if (socket.connected) return; // WebSocket already delivering live updates
      api
        .getRoom(room.room_code)
        .then((snap) => {
          if (!snap) return;
          setRoom((prev) => {
            if (prev?.current_player_id && prev.current_player_id !== snap.current_player_id && prev.status === 'LIVE') {
              const prevPlayerName = prev.current_player?.name || 'Player';
              const buyer = snap.franchises.find((f) => f.squad.some((p) => p.id === prev.current_player_id));
              const soldEntry = buyer?.squad.find((p) => p.id === prev.current_player_id);
              onHammer({
                type: soldEntry ? 'SOLD' : 'UNSOLD',
                player_id: prev.current_player_id,
                player_name: prevPlayerName,
                team_code: soldEntry ? buyer.team_code : null,
                price: soldEntry ? soldEntry.sold_price : prev.current_player?.base_price || 0,
              });
            }
            return snap;
          });
        })
        .catch(() => {});
    }, intervalMs);

    const onHammer = (payload) => {
      setHammerOverlay(payload);
      if (hammerTimerRef.current) clearTimeout(hammerTimerRef.current);
      hammerTimerRef.current = setTimeout(() => setHammerOverlay(null), 1900);
    };

    return () => clearInterval(timer);
  }, [room?.room_code, room?.status, user?.id]);

  const handleSignIn = async (payload) => {
    setLoading(true);
    setError('');
    try {
      const u = await api.signInDirector(payload);
      setApiDirectorId(u.id);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(u));
      setUser(u);
      if (u.restored) {
        setGlobalNotice(`Welcome back, ${u.director_name}! Your saved account & rooms are restored.`);
        setTimeout(() => setGlobalNotice(''), 4500);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = () => {
    localStorage.removeItem(STORAGE_KEY);
    setApiDirectorId(null);
    setUser(null);
    setRoom(null);
    setTournament(null);
    setViewOverride(null);
  };

  const handleBackToHub = () => {
    setRoom(null);
    setTournament(null);
    setViewOverride(null);
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  const handleRoomEntered = useCallback((snap) => {
    setRoom(snap);
    setViewOverride(null);
    setTournament(null);
    window.history.replaceState({}, '', `/?room=${snap.room_code}`);
  }, []);

  const handleSyncMatch = (matchId, state) => {
    if (!room?.room_code) return;
    getSocket().emit('match:sync_state', { roomCode: room.room_code, matchId, state });
  };

  // Global notice pill
  const noticeNode = globalNotice ? (
    <div className="fixed bottom-4 right-4 z-[60] px-4 py-2.5 rounded-xl bg-emerald-500 text-zinc-950 font-black text-xs shadow-2xl animate-slide-up">
      {globalNotice}
    </div>
  ) : null;

  // Step 1: Director Sign-In
  if (!user) {
    return (
      <>
        <SignInView onSignIn={handleSignIn} loading={loading} error={error} dbHealth={dbHealth} />
        {noticeNode}
      </>
    );
  }

  // Step 2: Room Create / Join Hub
  if (!room) {
    return (
      <>
        <LobbyHub
          user={user}
          initialRoomCode={initialUrlCode}
          onRoomEntered={handleRoomEntered}
          onSignOut={handleSignOut}
        />
        {noticeNode}
      </>
    );
  }

  // Step 3: Lobby
  if (room.status === 'LOBBY') {
    return (
      <>
        <RoomLobby
          room={room}
          user={user}
          onlineCount={onlineCount}
          onSnapshot={setRoom}
          onBack={handleBackToHub}
        />
        {noticeNode}
      </>
    );
  }

  // Live / Paused Auction Room
  if (room.status === 'LIVE' || room.status === 'PAUSED') {
    return (
      <>
        <LiveAuctionRoom
          room={room}
          user={user}
          onlineCount={onlineCount}
          hammerOverlay={hammerOverlay}
          onSnapshot={setRoom}
          onBack={handleBackToHub}
        />
        {noticeNode}
      </>
    );
  }

  // Post-Auction Trade Window
  if (room.status === 'TRADING') {
    return (
      <>
        <TradeWindow room={room} user={user} onSnapshot={setRoom} />
        {noticeNode}
      </>
    );
  }

  // Completed: Tournament Hub OR Auction Summary
  if (tournament && viewOverride !== 'summary') {
    return (
      <>
        <TournamentHub
          room={room}
          user={user}
          tournament={tournament}
          onSnapshot={setRoom}
          onTournamentUpdate={setTournament}
          onShowSummary={() => setViewOverride('summary')}
          onBack={handleBackToHub}
          onSyncMatch={handleSyncMatch}
        />
        {noticeNode}
      </>
    );
  }

  return (
    <>
      <AuctionSummary
        room={room}
        onTournamentLaunched={(ov) => {
          setTournament(ov);
          setViewOverride('tournament');
        }}
        onBack={handleBackToHub}
      />
      {noticeNode}
    </>
  );
}
