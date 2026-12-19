import { io } from 'socket.io-client';

let socketInstance = null;

export function getSocket() {
  if (!socketInstance) {
    const isVercel =
      typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app');
    socketInstance = io({
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      autoConnect: !isVercel,
      reconnectionAttempts: isVercel ? 0 : 8,
    });
  }
  return socketInstance;
}
