export class Router {
  constructor() {
    this.routes = [];
  }

  add(method, pattern, handler) {
    this.routes.push({ method: method.toUpperCase(), pattern, handler });
  }

  get(pattern, handler) {
    this.add('GET', pattern, handler);
  }

  post(pattern, handler) {
    this.add('POST', pattern, handler);
  }

  async dispatch(req, env, ctx) {
    const url = new URL(req.url);
    const method = req.method.toUpperCase();
    const path = url.pathname;

    for (const r of this.routes) {
      if (r.method !== method && r.method !== 'ALL') continue;
      if (typeof r.pattern === 'string') {
        if (r.pattern === path) return await r.handler(req, env, ctx, []);
      } else {
        const m = path.match(r.pattern);
        if (m) return await r.handler(req, env, ctx, m.slice(1));
      }
    }
    return new Response('Not found', { status: 404 });
  }
}
