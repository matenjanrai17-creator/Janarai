import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, normalize, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRoutes } from './api.js';
import { HttpError, Reply } from './validate.js';
import { COOKIE, parseCookies, sessionCookie, userFromToken, createRateLimiter, hashPassword } from './auth.js';

const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));
const MAX_BODY = 1024 * 1024;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
};
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'",
};

/** Ensure at least one admin exists (first run). Returns credentials if one was created. */
export function ensureAdmin(db, email = process.env.ADMIN_EMAIL || 'admin@crm.local', password = process.env.ADMIN_PASSWORD || 'admin123') {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM users').get();
  if (n > 0) return null;
  db.prepare("INSERT INTO users (email, name, password_hash, role) VALUES (?, 'Администратор', ?, 'admin')")
    .run(email, hashPassword(password));
  return { email, password };
}

function send(res, status, body, headers = {}) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  const payload = isJson ? JSON.stringify(body) : body;
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': isJson ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new HttpError(413, 'Слишком большой запрос')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || !extname(rel)) rel = '/index.html'; // SPA fallback
  const file = normalize(join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR.endsWith(sep) ? PUBLIC_DIR : PUBLIC_DIR + sep)) return send(res, 403, 'Forbidden');
  try {
    const st = await stat(file);
    if (!st.isFile()) throw new Error('not a file');
    const data = await readFile(file);
    send(res, 200, data, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  } catch {
    send(res, 404, 'Not found');
  }
}

export function createApp(db, { secureCookies = process.env.COOKIE_SECURE === '1', log = true } = {}) {
  const routes = buildRoutes({ loginLimiter: createRateLimiter() });

  return createServer(async (req, res) => {
    const started = Date.now();
    const url = new URL(req.url, 'http://localhost');
    try {
      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
        return await serveStatic(req, res, url.pathname);
      }

      const route = routes.find((r) => r.method === req.method && r.re.test(url.pathname));
      if (!route) {
        const pathExists = routes.some((r) => r.re.test(url.pathname));
        throw new HttpError(pathExists ? 405 : 404, pathExists ? 'Метод не поддерживается' : 'Не найдено');
      }
      const m = url.pathname.match(route.re);
      const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));

      const token = parseCookies(req.headers.cookie)[COOKIE];
      const user = userFromToken(db, token);
      if (route.auth && !user) throw new HttpError(401, 'Требуется вход');

      let body = null;
      if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) {
        // CSRF-защита: изменяющие запросы принимаются только как JSON (браузер не отправит такой кросс-доменно без CORS)
        const raw = await readBody(req);
        if (raw) {
          if (!String(req.headers['content-type'] || '').includes('application/json')) {
            throw new HttpError(415, 'Ожидался Content-Type: application/json');
          }
          try { body = JSON.parse(raw); } catch { throw new HttpError(400, 'Некорректный JSON'); }
        } else if (req.method !== 'DELETE' && !String(req.headers['content-type'] || '').includes('application/json')) {
          throw new HttpError(415, 'Ожидался Content-Type: application/json');
        }
      }

      const result = await route.handler({
        db, user, token, params, body: body ?? {}, query: url.searchParams,
        ip: req.socket.remoteAddress,
      });

      if (!(result instanceof Reply)) return send(res, 200, result);
      if (result.raw !== undefined) return send(res, result.status, result.raw, result.headers);
      const headers = result.cookie ? { 'Set-Cookie': sessionCookie(result.cookie.token, result.cookie.maxAge, secureCookies) } : {};
      send(res, result.status, result.body, headers);
    } catch (err) {
      if (err instanceof HttpError) {
        send(res, err.status, { error: err.message, details: err.details });
      } else {
        console.error(err);
        send(res, 500, { error: 'Внутренняя ошибка сервера' });
      }
    } finally {
      if (log && url.pathname.startsWith('/api/')) {
        console.log(`${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms`);
      }
    }
  });
}
