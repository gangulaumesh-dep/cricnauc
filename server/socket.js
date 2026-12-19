import { Server } from 'socket.io';
import { getRoomSnapshot } from './roomService.js';
import {
  attachSocketIO,
  placeBid,
  markTeamPass,
  emitRoomEvent,
} from './auctionEngine.js';

export function setupSocketServer(httpServer, clientOrigin) {
  const io = new Server(httpServer, {
    cors: {
      origin: clientOrigin || true,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  attachSocketIO(io);

  // Track room presence count
  const presenceMap = new Map(); // roomCode -> Map(socketId -> { userId, directorName })

  const emitPresence = (roomCode) => {
    const map = presenceMap.get(roomCode);
    const online = map ? [...map.values()] : [];
    emitRoomEvent(roomCode, 'room:presence', { count: online.length, users: online });
  };

  io.on('connection', (socket) => {
    let activeRoomCode = null;

    socket.on('room:join', async ({ roomCode, userId, directorName }) => {
      if (!roomCode) return;
      const code = String(roomCode).toUpperCase();
      if (activeRoomCode && activeRoomCode !== code) {
        socket.leave(`room:${activeRoomCode}`);
        presenceMap.get(activeRoomCode)?.delete(socket.id);
        emitPresence(activeRoomCode);
      }
      activeRoomCode = code;
      socket.join(`room:${code}`);

      if (!presenceMap.has(code)) presenceMap.set(code, new Map());
      presenceMap.get(code).set(socket.id, {
        userId: userId ? Number(userId) : null,
        directorName: directorName || 'Spectator',
      });
      emitPresence(code);

      try {
        const snapshot = await getRoomSnapshot(code, { includePool: false });
        if (snapshot) socket.emit('room:snapshot', snapshot);
      } catch (err) {
        socket.emit('room:error', { message: err.message });
      }
    });

    socket.on('room:leave', ({ roomCode }) => {
      const code = String(roomCode || activeRoomCode || '').toUpperCase();
      if (!code) return;
      socket.leave(`room:${code}`);
      presenceMap.get(code)?.delete(socket.id);
      emitPresence(code);
      if (activeRoomCode === code) activeRoomCode = null;
    });

    socket.on('auction:bid', async ({ roomId, teamCode, userId }) => {
      try {
        await placeBid(Number(roomId), String(teamCode).toUpperCase(), Number(userId));
      } catch (err) {
        socket.emit('room:error', { message: err.message });
      }
    });

    socket.on('auction:pass', async ({ roomId, teamCode }) => {
      try {
        await markTeamPass(Number(roomId), String(teamCode).toUpperCase());
      } catch (err) {
        socket.emit('room:error', { message: err.message });
      }
    });

    // Live Match Director sync broadcast for Online Multi-Device Tournament Mode
    socket.on('match:sync_state', ({ roomCode, matchId, state }) => {
      if (!roomCode) return;
      socket.to(`room:${String(roomCode).toUpperCase()}`).emit('match:state_updated', {
        matchId: Number(matchId),
        state,
      });
    });

    socket.on('disconnect', () => {
      if (activeRoomCode) {
        presenceMap.get(activeRoomCode)?.delete(socket.id);
        emitPresence(activeRoomCode);
      }
    });
  });

  return io;
}
