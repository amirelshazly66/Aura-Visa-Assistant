import http from 'node:http';
import { URL } from 'node:url';
import { initialSimState, renderPage, SIM_ACCOUNT_COOKIE, SLOT_TIMES, type SimState } from './pages';

export interface SimulatorServer {
  port: number;
  url: string;
  state: SimState;
  setAvailability(a: SimState['availability']): void;
  stop(): Promise<void>;
}

const ROUTES = [
  'home',
  'login',
  'otp',
  'parameters',
  'terms',
  'applicant',
  'passport',
  'documents',
  'availability',
  'captcha',
  'payment',
  'session-expired',
  'rate-limited',
  'security-warning',
  'unknown',
  'network-error',
] as const;

const PATH_TO_ROUTE: Record<string, (typeof ROUTES)[number]> = {
  '/': 'home',
  '/login': 'login',
  '/otp': 'otp',
  '/booking/parameters': 'parameters',
  '/booking/terms': 'terms',
  '/booking/applicant': 'applicant',
  '/booking/passport': 'passport',
  '/booking/documents': 'documents',
  '/booking/availability': 'availability',
  '/booking/captcha': 'captcha',
  '/booking/payment': 'payment',
  '/session-expired': 'session-expired',
  '/rate-limited': 'rate-limited',
  '/security-warning': 'security-warning',
  '/unknown': 'unknown',
  '/network-error': 'network-error',
};

export async function startSimulator(port = 0): Promise<SimulatorServer> {
  const state = initialSimState();

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const route = PATH_TO_ROUTE[url.pathname];

    if (url.pathname === '/api/state' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ availability: state.availability, slotDates: state.slotDates }));
      return;
    }

    if (url.pathname === '/api/state' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body) as { availability?: SimState['availability'] };
          if (parsed.availability) state.availability = parsed.availability;
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ availability: state.availability }));
        } catch {
          res.writeHead(400);
          res.end('bad request');
        }
      });
      return;
    }

    // POST /api/check simulates the site's own availability query (click -> DOM update)
    if (url.pathname === '/api/check' && req.method === 'POST') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          availability: state.availability,
          slotDates: state.slotDates,
          slotTimes: state.availability === 'slots' ? SLOT_TIMES : [],
        }),
      );
      return;
    }

    // POST /login simulates the site's own auth (never done by AURA automation)
    if (url.pathname === '/login' && req.method === 'POST') {
      const account = url.searchParams.get('account') ?? 'acc-demo';
      res.writeHead(303, {
        location: '/booking/parameters',
        'set-cookie': `${SIM_ACCOUNT_COOKIE}=${account}; Path=/; HttpOnly`,
      });
      res.end();
      return;
    }

    if (!route) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
      return;
    }

    const cookies = (req.headers.cookie ?? '').split(';').map((c) => c.trim());
    const signedIn = cookies.some((c) => c.startsWith(`${SIM_ACCOUNT_COOKIE}=`));
    const { title, body } = renderPage(route, state, signedIn);

    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
    });
    res.end(wrap(title, body));
  });

  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('simulator failed to bind');
  const actualPort = addr.port;

  return {
    port: actualPort,
    url: `http://127.0.0.1:${actualPort}`,
    state,
    setAvailability(a) {
      state.availability = a;
    },
    stop() {
      return new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function wrap(title: string, body: string): string {
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"/><title>${title}</title></head><body>${body}</body></html>`;
}