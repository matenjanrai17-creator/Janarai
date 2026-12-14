import { resources } from './resources.js';
import { validate, HttpError, Reply } from './validate.js';
import { hashPassword, verifyPassword, createSession, destroySession } from './auth.js';
import { tx } from './db.js';

const today = () => new Date().toISOString().slice(0, 10);
const now = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

function requireAdmin(user) {
  if (user.role !== 'admin') throw new HttpError(403, 'Доступно только администратору');
}

function getById(db, res, id) {
  const row = db.prepare(`${res.select} WHERE ${res.alias}.id = ?`).get(Number(id));
  if (!row) throw new HttpError(404, `${res.label} не найдена(о)`);
  return row;
}

function logActivity(db, { type = 'system', body, user_id, contact_id = null, company_id = null, deal_id = null }) {
  db.prepare(`INSERT INTO activities (type, body, user_id, contact_id, company_id, deal_id)
              VALUES (?, ?, ?, ?, ?, ?)`).run(type, body, user_id ?? null, contact_id, company_id, deal_id);
}

// ---------- generic list ----------
export function listResource(db, res, query, user) {
  const where = [];
  const params = [];

  const q = (query.get('q') || '').trim();
  if (q) {
    // ulower() — регистронезависимый поиск с поддержкой кириллицы (встроенный LIKE понимает только ASCII)
    const like = `%${q.toLowerCase().replace(/[\\%_]/g, (m) => '\\' + m)}%`;
    where.push('(' + res.search.map((c) => `ulower(${c}) LIKE ? ESCAPE '\\'`).join(' OR ') + ')');
    res.search.forEach(() => params.push(like));
  }
  for (const [key, col] of Object.entries(res.filters)) {
    const v = query.get(key);
    if (v === null || v === '') continue;
    if (v === 'me') { where.push(`${col} = ?`); params.push(user.id); }
    else if (v === 'none') where.push(`${col} IS NULL`);
    else { where.push(`${col} = ?`); params.push(v); }
  }
  if (res.table === 'tasks') {
    const due = query.get('due');
    const t = today();
    if (due === 'overdue') { where.push('t.done = 0 AND t.due_date < ?'); params.push(t); }
    else if (due === 'today') { where.push('t.due_date = ?'); params.push(t); }
    else if (due === 'week') {
      const w = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
      where.push('t.due_date BETWEEN ? AND ?'); params.push(t, w);
    }
  }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const sortKey = res.sorts[query.get('sort')] ? query.get('sort') : res.defaultSort;
  const order = (query.get('order') || res.defaultOrder || 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  const maxLimit = res.maxLimit || 200;
  const limit = Math.min(Math.max(parseInt(query.get('limit')) || 50, 1), maxLimit);
  const page = Math.max(parseInt(query.get('page')) || 1, 1);

  const total = db.prepare(`SELECT COUNT(*) AS n FROM (${res.select}${whereSql})`).get(...params).n;
  const items = db.prepare(
    `${res.select}${whereSql} ORDER BY ${res.sorts[sortKey]} ${order}, ${res.alias}.id ${order} LIMIT ? OFFSET ?`,
  ).all(...params, limit, (page - 1) * limit);
  return { items, total, page, limit };
}

// ---------- generic create / update / delete with entity hooks ----------
function createRecord(db, name, body, user) {
  const res = resources[name];
  const data = validate(db, res.fields, body);
  if (res.ownerField) data[res.ownerField] = user.id;
  else if (!('owner_id' in data) || data.owner_id === null) data.owner_id = user.id;

  if (name === 'deals') {
    if (!data.stage_id) data.stage_id = db.prepare('SELECT id FROM stages ORDER BY position LIMIT 1').get().id;
    const stage = db.prepare('SELECT kind FROM stages WHERE id = ?').get(data.stage_id);
    if (stage.kind !== 'open') data.closed_at = now();
    if (!data.company_id && data.contact_id) {
      data.company_id = db.prepare('SELECT company_id FROM contacts WHERE id = ?').get(data.contact_id).company_id;
    }
  }
  if (name === 'tasks' && data.done) data.done_at = now();
  if (name === 'activities' && !data.contact_id && !data.company_id && !data.deal_id) {
    throw new HttpError(422, 'Активность должна быть привязана к контакту, компании или сделке');
  }

  return tx(db, () => {
    const cols = Object.keys(data);
    const r = db.prepare(`INSERT INTO ${res.table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
      .run(...cols.map((c) => data[c]));
    const id = Number(r.lastInsertRowid);
    if (name === 'deals') {
      logActivity(db, { body: `Создана сделка «${data.title}»`, user_id: user.id, deal_id: id, contact_id: data.contact_id ?? null });
    }
    return getById(db, res, id);
  });
}

function updateRecord(db, name, id, body, user) {
  const res = resources[name];
  const before = getById(db, res, id);
  if (res.ownerField && before[res.ownerField] !== user.id && user.role !== 'admin') {
    throw new HttpError(403, 'Можно редактировать только свои записи');
  }
  const data = validate(db, res.fields, body, { partial: true });
  if (!Object.keys(data).length) return before;

  return tx(db, () => {
    if (name === 'deals' && data.stage_id && data.stage_id !== before.stage_id) {
      const to = db.prepare('SELECT name, kind FROM stages WHERE id = ?').get(data.stage_id);
      data.closed_at = to.kind === 'open' ? null : now();
      logActivity(db, {
        body: `Этап: ${before.stage_name} → ${to.name}`, user_id: user.id,
        deal_id: before.id, contact_id: before.contact_id,
      });
    }
    if (name === 'tasks' && 'done' in data && data.done !== before.done) {
      data.done_at = data.done ? now() : null;
    }
    if (name !== 'activities') data.updated_at = now();

    const cols = Object.keys(data);
    db.prepare(`UPDATE ${res.table} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`)
      .run(...cols.map((c) => data[c]), before.id);
    return getById(db, res, before.id);
  });
}

function deleteRecord(db, name, id, user) {
  const res = resources[name];
  const row = getById(db, res, id);
  const ownerField = res.ownerField || 'owner_id';
  if (user.role !== 'admin' && row[ownerField] !== user.id) {
    throw new HttpError(403, 'Удалять можно только свои записи (или будучи администратором)');
  }
  db.prepare(`DELETE FROM ${res.table} WHERE id = ?`).run(row.id);
  return { ok: true };
}

// ---------- details with related data ----------
function related(db, name, field, id, extra = '') {
  const res = resources[name];
  const order = name === 'tasks'
    ? `ORDER BY t.done, ${res.sorts.due_date}`
    : `ORDER BY ${res.alias}.created_at DESC, ${res.alias}.id DESC`;
  return db.prepare(`${res.select} WHERE ${res.alias}.${field} = ? ${extra} ${order} LIMIT 200`).all(Number(id));
}

function details(db, name, id) {
  const res = resources[name];
  const record = getById(db, res, id);
  const out = { ...record };
  if (name === 'contacts') {
    out.deals = related(db, 'deals', 'contact_id', id);
    out.tasks = related(db, 'tasks', 'contact_id', id);
    out.activities = related(db, 'activities', 'contact_id', id);
  } else if (name === 'companies') {
    out.contacts = related(db, 'contacts', 'company_id', id);
    out.deals = related(db, 'deals', 'company_id', id);
    out.tasks = related(db, 'tasks', 'company_id', id);
    out.activities = db.prepare(`${resources.activities.select}
      WHERE a.company_id = ? OR a.contact_id IN (SELECT id FROM contacts WHERE company_id = ?)
         OR a.deal_id IN (SELECT id FROM deals WHERE company_id = ?)
      ORDER BY a.created_at DESC, a.id DESC LIMIT 200`).all(record.id, record.id, record.id);
  } else if (name === 'deals') {
    out.tasks = related(db, 'tasks', 'deal_id', id);
    out.activities = related(db, 'activities', 'deal_id', id);
  }
  return out;
}

// ---------- dashboard ----------
function dashboard(db, user, query) {
  const mine = query.get('scope') === 'me';
  const ownerCond = mine ? ' AND d.owner_id = ?' : '';
  const ownerArgs = mine ? [user.id] : [];
  const monthStart = today().slice(0, 8) + '01';

  const pipeline = db.prepare(`
    SELECT s.id, s.name, s.kind, s.probability, COUNT(d.id) AS count, COALESCE(SUM(d.amount), 0) AS amount
    FROM stages s LEFT JOIN deals d ON d.stage_id = s.id ${mine ? 'AND d.owner_id = ?' : ''}
    GROUP BY s.id ORDER BY s.position`).all(...ownerArgs);

  const open = db.prepare(`
    SELECT COUNT(*) AS count, COALESCE(SUM(d.amount), 0) AS amount,
           COALESCE(SUM(d.amount * s.probability / 100.0), 0) AS weighted
    FROM deals d JOIN stages s ON s.id = d.stage_id WHERE s.kind = 'open'${ownerCond}`).get(...ownerArgs);

  const wonMonth = db.prepare(`
    SELECT COUNT(*) AS count, COALESCE(SUM(d.amount), 0) AS amount
    FROM deals d JOIN stages s ON s.id = d.stage_id
    WHERE s.kind = 'won' AND d.closed_at >= ?${ownerCond}`).get(monthStart, ...ownerArgs);

  const closed = db.prepare(`
    SELECT SUM(s.kind = 'won') AS won, SUM(s.kind = 'lost') AS lost
    FROM deals d JOIN stages s ON s.id = d.stage_id WHERE s.kind != 'open'${ownerCond}`).get(...ownerArgs);
  const won = closed.won || 0, lost = closed.lost || 0;

  const newContacts = db.prepare(`SELECT COUNT(*) AS n FROM contacts WHERE created_at >= ?${mine ? ' AND owner_id = ?' : ''}`)
    .get(monthStart, ...ownerArgs).n;

  const t = today();
  const taskRes = resources.tasks;
  const myTasks = db.prepare(`${taskRes.select}
    WHERE t.owner_id = ? AND t.done = 0 AND (t.due_date IS NULL OR t.due_date <= ?)
    ORDER BY ${taskRes.sorts.due_date}, ${taskRes.sorts.priority} LIMIT 20`)
    .all(user.id, new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10));
  const overdue = db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE owner_id = ? AND done = 0 AND due_date < ?').get(user.id, t).n;

  const recent = db.prepare(`${resources.activities.select} ORDER BY a.created_at DESC, a.id DESC LIMIT 15`).all();

  const monthly = db.prepare(`
    SELECT substr(d.closed_at, 1, 7) AS month, COUNT(*) AS count, SUM(d.amount) AS amount
    FROM deals d JOIN stages s ON s.id = d.stage_id
    WHERE s.kind = 'won' AND d.closed_at >= date('now', 'start of month', '-5 months')${ownerCond}
    GROUP BY month ORDER BY month`).all(...ownerArgs);

  const leaderboard = db.prepare(`
    SELECT u.id, u.name, COUNT(d.id) AS won_count, COALESCE(SUM(d.amount), 0) AS won_amount
    FROM users u LEFT JOIN deals d ON d.owner_id = u.id
      AND d.stage_id IN (SELECT id FROM stages WHERE kind = 'won') AND d.closed_at >= ?
    WHERE u.active = 1 GROUP BY u.id ORDER BY won_amount DESC, u.name LIMIT 10`).all(monthStart);

  return {
    open, wonMonth, newContacts, overdue,
    winRate: won + lost ? Math.round((won / (won + lost)) * 100) : null,
    pipeline, myTasks, recent, monthly, leaderboard,
  };
}

// ---------- CSV ----------
function csvCell(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // защита от CSV-инъекций в Excel
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows, columns) {
  const head = columns.map(([, label]) => csvCell(label)).join(';');
  const body = rows.map((r) => columns.map(([k]) => csvCell(r[k])).join(';'));
  return '﻿' + [head, ...body].join('\r\n');
}

const CSV_COLUMNS = {
  contacts: [['id', 'ID'], ['first_name', 'Имя'], ['last_name', 'Фамилия'], ['email', 'Email'], ['phone', 'Телефон'],
    ['position', 'Должность'], ['company_name', 'Компания'], ['status', 'Статус'], ['source', 'Источник'],
    ['owner_name', 'Ответственный'], ['created_at', 'Создан']],
  companies: [['id', 'ID'], ['name', 'Название'], ['industry', 'Отрасль'], ['website', 'Сайт'], ['phone', 'Телефон'],
    ['email', 'Email'], ['address', 'Адрес'], ['owner_name', 'Ответственный'], ['created_at', 'Создана']],
  deals: [['id', 'ID'], ['title', 'Название'], ['amount', 'Сумма'], ['stage_name', 'Этап'], ['company_name', 'Компания'],
    ['contact_name', 'Контакт'], ['owner_name', 'Ответственный'], ['expected_close', 'План. закрытие'],
    ['closed_at', 'Закрыта'], ['created_at', 'Создана']],
};

// ---------- users ----------
const USER_FIELDS = 'id, email, name, role, active, created_at';
const userSchema = {
  email: { type: 'email', required: true },
  name: { type: 'string', required: true, max: 100 },
  password: { type: 'string', required: true, max: 200 },
  role: { type: 'enum', values: ['admin', 'manager'] },
  active: { type: 'bool' },
};

function checkPassword(p) {
  if (p !== undefined && String(p).length < 6) throw new HttpError(422, 'Ошибка валидации', { password: 'Минимум 6 символов' });
}

function adminCount(db) {
  return db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1").get().n;
}

// ---------- routes ----------
export function buildRoutes({ loginLimiter }) {
  const routes = [];
  const add = (method, path, handler, { auth = true } = {}) => {
    const keys = [];
    const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    routes.push({ method, re, keys, handler, auth });
  };

  // auth
  add('POST', '/api/auth/login', ({ db, body, ip }) => {
    if (!loginLimiter(ip)) throw new HttpError(429, 'Слишком много попыток входа. Попробуйте позже.');
    const email = String(body?.email || '').trim();
    const password = String(body?.password || '');
    const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!u || !u.active || !verifyPassword(password, u.password_hash)) throw new HttpError(401, 'Неверный email или пароль');
    const { token, maxAge } = createSession(db, u.id);
    return new Reply({
      cookie: { token, maxAge },
      body: { user: { id: u.id, email: u.email, name: u.name, role: u.role } },
    });
  }, { auth: false });

  add('POST', '/api/auth/logout', ({ db, token }) => {
    destroySession(db, token);
    return new Reply({ cookie: { token: '', maxAge: 0 }, body: { ok: true } });
  }, { auth: false });

  add('GET', '/api/auth/me', ({ user }) => ({ user }));

  add('PATCH', '/api/auth/me', ({ db, user, body }) => {
    const data = validate(db, { name: userSchema.name, email: userSchema.email, password: { type: 'string', max: 200 } },
      body, { partial: true });
    if (data.password !== undefined) {
      checkPassword(data.password);
      const cur = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
      if (!verifyPassword(String(body.current_password || ''), cur.password_hash)) {
        throw new HttpError(422, 'Ошибка валидации', { current_password: 'Неверный текущий пароль' });
      }
      data.password_hash = hashPassword(data.password);
      delete data.password;
    }
    return { user: updateUser(db, user.id, data) };
  });

  // users
  add('GET', '/api/users', ({ db }) => ({ items: db.prepare(`SELECT ${USER_FIELDS} FROM users ORDER BY name`).all() }));

  add('POST', '/api/users', ({ db, user, body }) => {
    requireAdmin(user);
    const data = validate(db, userSchema, body);
    checkPassword(data.password);
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(data.email)) {
      throw new HttpError(409, 'Пользователь с таким email уже существует');
    }
    const r = db.prepare('INSERT INTO users (email, name, password_hash, role, active) VALUES (?, ?, ?, ?, ?)')
      .run(data.email, data.name, hashPassword(data.password), data.role || 'manager', data.active ?? 1);
    return new Reply({ status: 201, body: db.prepare(`SELECT ${USER_FIELDS} FROM users WHERE id = ?`).get(r.lastInsertRowid) });
  });

  add('PATCH', '/api/users/:id', ({ db, user, body, params }) => {
    requireAdmin(user);
    const id = Number(params.id);
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!target) throw new HttpError(404, 'Пользователь не найден');
    const data = validate(db, userSchema, body, { partial: true });
    if (data.password !== undefined) {
      checkPassword(data.password);
      data.password_hash = hashPassword(data.password);
      delete data.password;
    }
    const demoting = (data.role && data.role !== 'admin') || data.active === 0;
    if (target.role === 'admin' && target.active && demoting && adminCount(db) <= 1) {
      throw new HttpError(422, 'Нельзя лишить системы последнего администратора');
    }
    if (data.active === 0) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    return updateUser(db, id, data);
  });

  add('DELETE', '/api/users/:id', ({ db, user, params }) => {
    requireAdmin(user);
    const id = Number(params.id);
    if (id === user.id) throw new HttpError(422, 'Нельзя удалить самого себя');
    const target = db.prepare('SELECT role FROM users WHERE id = ?').get(id);
    if (!target) throw new HttpError(404, 'Пользователь не найден');
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    return { ok: true };
  });

  // reference data
  add('GET', '/api/stages', ({ db }) => ({ items: db.prepare('SELECT * FROM stages ORDER BY position').all() }));

  add('GET', '/api/lookups', ({ db }) => ({
    users: db.prepare('SELECT id, name FROM users WHERE active = 1 ORDER BY name').all(),
    stages: db.prepare('SELECT id, name, kind, probability FROM stages ORDER BY position').all(),
    companies: db.prepare('SELECT id, name FROM companies ORDER BY name').all(),
    contacts: db.prepare(`SELECT ct.id, TRIM(ct.first_name || ' ' || COALESCE(ct.last_name, '')) AS name,
      ct.company_id FROM contacts ct ORDER BY name`).all(),
    deals: db.prepare('SELECT id, title AS name FROM deals ORDER BY created_at DESC LIMIT 1000').all(),
  }));

  add('GET', '/api/dashboard', ({ db, user, query }) => dashboard(db, user, query));

  add('GET', '/api/search', ({ db, query, user }) => {
    const q = (query.get('q') || '').trim();
    if (q.length < 2) return { contacts: [], companies: [], deals: [] };
    const sub = (name) => {
      const p = new URLSearchParams({ q, limit: '8' });
      return listResource(db, resources[name], p, user).items;
    };
    return { contacts: sub('contacts'), companies: sub('companies'), deals: sub('deals') };
  });

  // CSV export
  for (const name of Object.keys(CSV_COLUMNS)) {
    add('GET', `/api/${name}/export.csv`, ({ db, query, user }) => {
      const p = new URLSearchParams(query);
      p.set('limit', '100000');
      const res = { ...resources[name], maxLimit: 100000 };
      const { items } = listResource(db, res, p, user);
      return new Reply({
        raw: toCsv(items, CSV_COLUMNS[name]),
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${name}-${today()}.csv"`,
        },
      });
    });
  }

  // generic CRUD
  for (const name of Object.keys(resources)) {
    const res = resources[name];
    add('GET', `/api/${name}`, ({ db, query, user }) => listResource(db, res, query, user));
    add('POST', `/api/${name}`, ({ db, body, user }) => new Reply({ status: 201, body: createRecord(db, name, body, user) }));
    add('GET', `/api/${name}/:id`, ({ db, params }) => details(db, name, params.id));
    add('PATCH', `/api/${name}/:id`, ({ db, params, body, user }) => updateRecord(db, name, params.id, body, user));
    add('DELETE', `/api/${name}/:id`, ({ db, params, user }) => deleteRecord(db, name, params.id, user));
  }

  return routes;
}

function updateUser(db, id, data) {
  if (data.email) {
    const clash = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(data.email, id);
    if (clash) throw new HttpError(409, 'Пользователь с таким email уже существует');
  }
  const cols = Object.keys(data);
  if (cols.length) {
    db.prepare(`UPDATE users SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((c) => data[c]), id);
  }
  return db.prepare(`SELECT ${USER_FIELDS} FROM users WHERE id = ?`).get(id);
}
