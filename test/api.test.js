import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createApp, ensureAdmin } from '../server/app.js';

let server, base, db;

before(async () => {
  db = openDb(':memory:');
  ensureAdmin(db, 'admin@test.local', 'secret123');
  server = createApp(db, { log: false });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

function client() {
  let cookie = '';
  const call = async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  };
  return { call, cookie: () => cookie, login: (email, password) => call('POST', '/api/auth/login', { email, password }) };
}

const admin = client();

test('неавторизованный запрос отклоняется', async () => {
  const r = await client().call('GET', '/api/contacts');
  assert.equal(r.status, 401);
});

test('вход с неверным паролем — 401, с верным — 200', async () => {
  assert.equal((await client().login('admin@test.local', 'nope')).status, 401);
  const r = await admin.login('admin@test.local', 'secret123');
  assert.equal(r.status, 200);
  assert.equal(r.data.user.role, 'admin');
  assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  const me = await admin.call('GET', '/api/auth/me');
  assert.equal(me.data.user.email, 'admin@test.local');
});

test('POST без JSON content-type отклоняется (CSRF)', async () => {
  const res = await fetch(base + '/api/companies', {
    method: 'POST', body: 'name=x', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: admin.cookie() },
  });
  assert.equal(res.status, 415);
});

let companyId, contactId, dealId;

test('компании и контакты: создание, валидация, поиск', async () => {
  const bad = await admin.call('POST', '/api/companies', { website: 'x' });
  assert.equal(bad.status, 422);
  assert.ok(bad.data.details.name);

  const co = await admin.call('POST', '/api/companies', { name: 'ООО Ромашка', industry: 'Розница' });
  assert.equal(co.status, 201);
  companyId = co.data.id;
  assert.equal(co.data.owner_name, 'Администратор');

  const badEmail = await admin.call('POST', '/api/contacts', { first_name: 'Иван', email: 'not-email' });
  assert.equal(badEmail.status, 422);

  const badRef = await admin.call('POST', '/api/contacts', { first_name: 'Иван', company_id: 9999 });
  assert.equal(badRef.status, 422);

  const ct = await admin.call('POST', '/api/contacts', { first_name: 'Иван', last_name: 'Петров', email: 'IVAN@Example.com', company_id: companyId });
  assert.equal(ct.status, 201);
  contactId = ct.data.id;
  assert.equal(ct.data.email, 'ivan@example.com');
  assert.equal(ct.data.full_name, 'Иван Петров');
  assert.equal(ct.data.company_name, 'ООО Ромашка');
  assert.equal(ct.data.status, 'lead');

  // регистронезависимый поиск по кириллице, в т.ч. по названию компании
  const s1 = await admin.call('GET', '/api/contacts?q=иван');
  assert.equal(s1.data.total, 1);
  const s2 = await admin.call('GET', '/api/contacts?q=ромашка');
  assert.equal(s2.data.total, 1);
  const s3 = await admin.call('GET', '/api/contacts?q=%25');
  assert.equal(s3.data.total, 0, 'спецсимволы LIKE экранируются');

  const f = await admin.call('GET', `/api/contacts?company_id=${companyId}&status=lead`);
  assert.equal(f.data.items.length, 1);
});

test('сделки: смена этапа пишет историю и закрывает сделку', async () => {
  const stages = (await admin.call('GET', '/api/stages')).data.items;
  const won = stages.find((s) => s.kind === 'won');

  const d = await admin.call('POST', '/api/deals', { title: 'Поставка', amount: 100000, contact_id: contactId });
  assert.equal(d.status, 201);
  dealId = d.data.id;
  assert.equal(d.data.stage_id, stages[0].id, 'по умолчанию первый этап');
  assert.equal(d.data.company_id, companyId, 'компания подставляется из контакта');
  assert.equal(d.data.closed_at, null);

  const neg = await admin.call('POST', '/api/deals', { title: 'X', amount: -5 });
  assert.equal(neg.status, 422);

  const upd = await admin.call('PATCH', `/api/deals/${dealId}`, { stage_id: won.id });
  assert.equal(upd.status, 200);
  assert.equal(upd.data.stage_kind, 'won');
  assert.ok(upd.data.closed_at);

  const det = await admin.call('GET', `/api/deals/${dealId}`);
  assert.ok(det.data.activities.some((a) => a.body.includes('→ Успешно')));

  const back = await admin.call('PATCH', `/api/deals/${dealId}`, { stage_id: stages[1].id });
  assert.equal(back.data.closed_at, null);
  await admin.call('PATCH', `/api/deals/${dealId}`, { stage_id: won.id });

  const dash = await admin.call('GET', '/api/dashboard');
  assert.equal(dash.status, 200);
  assert.equal(dash.data.wonMonth.amount, 100000);
  assert.equal(dash.data.winRate, 100);
  assert.equal(dash.data.pipeline.length, stages.length);
});

test('задачи: выполнение, фильтр просроченных', async () => {
  const t = await admin.call('POST', '/api/tasks', { title: 'Позвонить', due_date: '2020-01-01', deal_id: dealId, priority: 'high' });
  assert.equal(t.status, 201);
  const overdue = await admin.call('GET', '/api/tasks?due=overdue&owner_id=me');
  assert.equal(overdue.data.total, 1);
  const done = await admin.call('PATCH', `/api/tasks/${t.data.id}`, { done: true });
  assert.equal(done.data.done, 1);
  assert.ok(done.data.done_at);
  assert.equal((await admin.call('GET', '/api/tasks?due=overdue')).data.total, 0);
  const badDate = await admin.call('POST', '/api/tasks', { title: 'x', due_date: '31.12.2024' });
  assert.equal(badDate.status, 422);
});

test('активности и карточка контакта со связанными данными', async () => {
  const none = await admin.call('POST', '/api/activities', { type: 'note', body: 'без привязки' });
  assert.equal(none.status, 422);
  const a = await admin.call('POST', '/api/activities', { type: 'call', body: 'Созвонились', contact_id: contactId });
  assert.equal(a.status, 201);
  const c = await admin.call('GET', `/api/contacts/${contactId}`);
  assert.equal(c.data.deals.length, 1);
  assert.ok(c.data.activities.length >= 2);
  const co = await admin.call('GET', `/api/companies/${companyId}`);
  assert.equal(co.data.contacts.length, 1);
  assert.ok(co.data.activities.some((x) => x.body === 'Созвонились'));
});

test('права: менеджер не может удалять чужое и управлять пользователями', async () => {
  const u = await admin.call('POST', '/api/users', { email: 'm@test.local', name: 'Менеджер', password: 'pass123' });
  assert.equal(u.status, 201);
  assert.equal(u.data.role, 'manager');
  assert.equal(u.data.password_hash, undefined);

  const dup = await admin.call('POST', '/api/users', { email: 'M@test.local', name: 'Дубль', password: 'pass123' });
  assert.equal(dup.status, 409);

  const m = client();
  assert.equal((await m.login('m@test.local', 'pass123')).status, 200);
  assert.equal((await m.call('POST', '/api/users', { email: 'x@x.ru', name: 'x', password: 'xxxxxx' })).status, 403);
  assert.equal((await m.call('DELETE', `/api/contacts/${contactId}`)).status, 403);

  const own = await m.call('POST', '/api/contacts', { first_name: 'Свой' });
  assert.equal((await m.call('DELETE', `/api/contacts/${own.data.id}`)).status, 200);

  // смена пароля требует текущий пароль
  assert.equal((await m.call('PATCH', '/api/auth/me', { password: 'newpass1', current_password: 'wrong' })).status, 422);
  assert.equal((await m.call('PATCH', '/api/auth/me', { password: 'newpass1', current_password: 'pass123' })).status, 200);

  // деактивация завершает сессии
  await admin.call('PATCH', `/api/users/${u.data.id}`, { active: false });
  assert.equal((await m.call('GET', '/api/auth/me')).status, 401);
  assert.equal((await client().login('m@test.local', 'newpass1')).status, 401);
});

test('нельзя разжаловать последнего администратора', async () => {
  const me = (await admin.call('GET', '/api/auth/me')).data.user;
  const r = await admin.call('PATCH', `/api/users/${me.id}`, { role: 'manager' });
  assert.equal(r.status, 422);
  assert.equal((await admin.call('DELETE', `/api/users/${me.id}`)).status, 422);
});

test('экспорт CSV с защитой от формул', async () => {
  await admin.call('POST', '/api/contacts', { first_name: '=HYPERLINK("x")' });
  const r = await admin.call('GET', '/api/contacts/export.csv');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/csv/);
  assert.ok(r.data.includes('Имя;Фамилия'));
  assert.ok(r.data.includes(`"'=HYPERLINK(""x"")"`));
});

test('глобальный поиск и удаление каскадом', async () => {
  const s = await admin.call('GET', '/api/search?q=пост');
  assert.equal(s.data.deals.length, 1);
  assert.equal((await admin.call('DELETE', `/api/deals/${dealId}`)).status, 200);
  assert.equal((await admin.call('GET', `/api/deals/${dealId}`)).status, 404);
  assert.equal((await admin.call('GET', `/api/tasks?deal_id=${dealId}`)).data.total, 0);
});

test('статика и защита от выхода за пределы public/', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  const t = await fetch(base + '/%2e%2e/package.json');
  assert.notEqual(t.status, 200);
});

test('выход завершает сессию', async () => {
  assert.equal((await admin.call('POST', '/api/auth/logout')).status, 200);
  assert.equal((await admin.call('GET', '/api/auth/me')).status, 401);
});
