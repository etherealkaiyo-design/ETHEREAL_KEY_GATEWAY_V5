import { Router } from './router.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerFreeRoutes } from './routes/free.js';
import { registerHomeRoutes } from './routes/home.js';
import { registerKeyRoutes } from './routes/keys.js';
import { registerPaidRoutes } from './routes/paid.js';
import { registerTelegramRoutes } from './routes/telegram.js';
import { registerWebhookRoutes } from './routes/webhooks.js';
import { jsonResponse, now } from './security.js';

const router = new Router();
registerHomeRoutes(router);
registerFreeRoutes(router);
registerPaidRoutes(router);
registerKeyRoutes(router);
registerAdminRoutes(router);
registerWebhookRoutes(router);
registerTelegramRoutes(router);

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (
      req.method === 'GET' &&
      (url.pathname === '/style.css' ||
        url.pathname === '/admin.css' ||
        url.pathname === '/assets/profile.jpg' ||
        url.pathname === '/assets/background.jpg')
    ) {
      if (env.ASSETS) return env.ASSETS.fetch(req);
      return new Response('Assets binding not configured', { status: 404 });
    }

    try {
      return await router.dispatch(req, env, ctx);
    } catch (e) {
      console.error(
        JSON.stringify({
          level: 'error',
          ts: now(),
          method: req.method,
          path: url.pathname,
          message: e?.message || String(e),
        })
      );
      return jsonResponse({ error: 'Internal server error' }, 500);
    }
  },
};
