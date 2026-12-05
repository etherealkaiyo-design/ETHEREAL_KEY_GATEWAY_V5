import { VERSION } from '../config.js';
import { getAllSettings } from '../db.js';
import { resolveVisitor } from '../middleware/visitor.js';
import { jsonResponse, securityHeaders } from '../security.js';
import { getGatewayStats } from '../services/key-service.js';
import { listActivePaidPlans } from '../services/payment-service.js';
import { renderHomePage } from '../views/home.js';

export function registerHomeRoutes(router) {
  router.get('/health', async (req, env) =>
    jsonResponse({ status: 'ok', service: env.APP_NAME || 'Ethereal Key Gateway', version: VERSION })
  );

  router.get('/robots.txt', async () =>
    new Response('User-agent: *\nDisallow: /admin\n', {
      headers: securityHeaders({ 'content-type': 'text/plain; charset=utf-8' }),
    })
  );

  router.get('/', async (req, env) => {
    const visitor = await resolveVisitor(req, env);
    const [settings, freePlan, paidPlans, stageRow, stats] = await Promise.all([
      getAllSettings(env),
      env.DB.prepare("SELECT * FROM plans WHERE kind='free' AND active=1 ORDER BY sort_order,id LIMIT 1").first(),
      listActivePaidPlans(env),
      env.DB.prepare('SELECT COUNT(*) n FROM verification_stages WHERE active=1').first(),
      getGatewayStats(env),
    ]);

    return visitor.attachCookie(
      renderHomePage({
        env,
        settings,
        freePlan,
        paidPlans,
        stageCount: stageRow?.n || 0,
        stats,
      })
    );
  });
}
