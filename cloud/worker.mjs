// Standalone Worker entry point. All game traffic stays on the hosting origin.
import { roomsAPI } from './rooms.mjs';

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/squad') return roomsAPI(request, env.DB);
    if (url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
