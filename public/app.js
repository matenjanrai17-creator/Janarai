// Janarai CRM — клиентская часть (SPA без зависимостей)

// ================= утилиты =================
function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'selected' || k === 'disabled') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
const $ = (sel, root = document) => root.querySelector(sel);

const money = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 });
const fmtMoney = (v) => money.format(v || 0);
const fmtMoneyShort = (v) => {
  v = v || 0;
  if (v >= 1e6) return (v / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' млн ₽';
  if (v >= 1e3) return Math.round(v / 1e3).toLocaleString('ru-RU') + ' тыс ₽';
  return fmtMoney(v);
};
const parseTs = (s) => (s ? new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z') : null);
const fmtDate = (s) => (s ? new Date(s.length === 10 ? s + 'T00:00:00' : parseTs(s)).toLocaleDateString('ru-RU') : '—');
const fmtDateTime = (s) => (s ? parseTs(s).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const todayStr = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const isOverdue = (t) => !t.done && t.due_date && t.due_date < todayStr();
const plural = (n, one, few, many) => { const m10 = n % 10, m100 = n % 100; return `${n} ${m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many}`; };
const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

const CONTACT_STATUS = { lead: 'Лид', client: 'Клиент', partner: 'Партнёр', inactive: 'Неактивен' };
const PRIORITY = { high: 'Высокий', normal: 'Обычный', low: 'Низкий' };
const ACTIVITY = { note: ['📝', 'Заметка'], call: ['📞', 'Звонок'], email: ['✉️', 'Письмо'], meeting: ['🤝', 'Встреча'], system: ['⚙️', 'Система'] };
const ROLE = { admin: 'Администратор', manager: 'Менеджер' };
const opts = (obj) => Object.entries(obj).map(([value, label]) => ({ value, label }));

// ================= API =================
class ApiError extends Error {
  constructor(status, data) { super(data?.error || `Ошибка ${status}`); this.status = status; this.details = data?.details; }
}
async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const data = (res.headers.get('content-type') || '').includes('json') ? await res.json() : null;
  if (res.status === 401 && path !== '/api/auth/login') {
    state.user = null;
    renderLogin();
    throw new ApiError(401, data);
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v !== null && v !== undefined)).toString();

const state = { user: null, lookups: null };
async function lookups(force) {
  if (!state.lookups || force) state.lookups = await api('GET', '/api/lookups');
  return state.lookups;
}
const invalidate = () => { state.lookups = null; };

// ================= уведомления, тултип, модалки =================
function toast(msg, type = '') {
  const t = h('div', { class: `toast ${type}` }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 3500);
}
function handleError(e) {
  if (e.status === 401) return;
  console.error(e);
  toast(e.message || 'Ошибка', 'error');
}

const tip = $('#tooltip');
function withTooltip(el, text) {
  const move = (e) => {
    tip.style.left = Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8) + 'px';
    tip.style.top = (e.clientY + 14) + 'px';
  };
  el.addEventListener('mouseenter', (e) => { tip.textContent = text; tip.hidden = false; move(e); });
  el.addEventListener('mousemove', move);
  el.addEventListener('mouseleave', () => { tip.hidden = true; });
  return el;
}

function modal(title, bodyNode, footerButtons = []) {
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const back = h('div', { class: 'modal-backdrop', onmousedown: (e) => { if (e.target === back) close(); } },
    h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('header', {}, h('h2', {}, title), h('button', { class: 'ghost', onclick: close, 'aria-label': 'Закрыть' }, '✕')),
      h('div', { class: 'body' }, bodyNode),
      footerButtons.length ? h('footer', {}, footerButtons) : null));
  document.addEventListener('keydown', onKey);
  document.body.append(back);
  return { close, el: back };
}

function confirmDialog(text, okLabel = 'Удалить') {
  return new Promise((resolve) => {
    let m;
    const done = (v) => { m.close(); resolve(v); };
    m = modal('Подтверждение', h('p', {}, text), [
      h('button', { onclick: () => done(false) }, 'Отмена'),
      h('button', { class: 'primary', onclick: () => done(true) }, okLabel),
    ]);
  });
}

/**
 * Модальная форма.
 * fields: [{ name, label, type: text|email|tel|number|date|select|textarea|password|checkbox, options, required, wide, placeholder }]
 * onSubmit(values) -> Promise; ошибки валидации сервера подсвечиваются у полей.
 */
function formModal({ title, fields, values = {}, submitLabel = 'Сохранить', onSubmit }) {
  const inputs = {};
  const errs = {};
  const formErr = h('div', { class: 'form-error', hidden: true });
  const form = h('form', { class: 'form', novalidate: true }, fields.map((f) => {
    const id = `f_${f.name}`;
    const v = values[f.name] ?? f.default ?? '';
    let input;
    if (f.type === 'select') {
      input = h('select', { id, name: f.name },
        f.required && f.noEmpty !== false ? null : h('option', { value: '' }, f.emptyLabel || '—'),
        (f.options || []).map((o) => h('option', { value: o.value ?? o.id, selected: String(o.value ?? o.id) === String(v) }, o.label ?? o.name)));
    } else if (f.type === 'textarea') {
      input = h('textarea', { id, name: f.name, rows: 4, placeholder: f.placeholder }, v);
    } else if (f.type === 'checkbox') {
      input = h('input', { id, name: f.name, type: 'checkbox', checked: !!v });
    } else {
      input = h('input', { id, name: f.name, type: f.type || 'text', value: v, placeholder: f.placeholder, step: f.type === 'number' ? 'any' : null, min: f.min, autocomplete: f.autocomplete });
    }
    inputs[f.name] = input;
    errs[f.name] = h('div', { class: 'err' });
    return h('div', { class: `field ${f.wide || f.type === 'textarea' ? 'wide' : ''}` },
      h('label', { for: id }, f.label, f.required ? h('span', { class: 'req' }, ' *') : null), input, errs[f.name]);
  }));
  const submitBtn = h('button', { class: 'primary', type: 'submit' }, submitLabel);
  form.append(h('button', { type: 'submit', hidden: true }));
  let m;
  const submit = async (e) => {
    e?.preventDefault();
    formErr.hidden = true;
    for (const f of fields) { errs[f.name].textContent = ''; inputs[f.name].classList.remove('invalid'); }
    const data = {};
    let clientErr = false;
    for (const f of fields) {
      const el = inputs[f.name];
      let val = f.type === 'checkbox' ? el.checked : el.value.trim();
      if (f.type === 'number' && val !== '') val = Number(val.replace(',', '.'));
      if (f.required && (val === '' || val === null)) { errs[f.name].textContent = 'Обязательное поле'; el.classList.add('invalid'); clientErr = true; }
      data[f.name] = val === '' ? null : val;
    }
    if (clientErr) return;
    submitBtn.disabled = true;
    try {
      await onSubmit(data);
      m.close();
    } catch (err) {
      if (err.details) {
        for (const [k, msg] of Object.entries(err.details)) {
          if (errs[k]) { errs[k].textContent = msg; inputs[k].classList.add('invalid'); }
        }
      }
      formErr.textContent = err.message;
      formErr.hidden = false;
    } finally { submitBtn.disabled = false; }
  };
  form.addEventListener('submit', submit);
  submitBtn.addEventListener('click', submit);
  m = modal(title, h('div', {}, formErr, form), [h('button', { onclick: () => m.close() }, 'Отмена'), submitBtn]);
  setTimeout(() => form.querySelector('input,select,textarea')?.focus(), 0);
  return m;
}

// ================= описания форм =================
async function contactFields() {
  const L = await lookups();
  return [
    { name: 'first_name', label: 'Имя', required: true },
    { name: 'last_name', label: 'Фамилия' },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'phone', label: 'Телефон', type: 'tel' },
    { name: 'position', label: 'Должность' },
    { name: 'company_id', label: 'Компания', type: 'select', options: L.companies },
    { name: 'status', label: 'Статус', type: 'select', options: opts(CONTACT_STATUS), required: true, default: 'lead' },
    { name: 'source', label: 'Источник', placeholder: 'Сайт, рекомендация…' },
    { name: 'owner_id', label: 'Ответственный', type: 'select', options: L.users, default: state.user.id },
    { name: 'notes', label: 'Заметки', type: 'textarea' },
  ];
}
async function companyFields() {
  const L = await lookups();
  return [
    { name: 'name', label: 'Название', required: true, wide: true },
    { name: 'industry', label: 'Отрасль' },
    { name: 'website', label: 'Сайт' },
    { name: 'phone', label: 'Телефон', type: 'tel' },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'address', label: 'Адрес', wide: true },
    { name: 'owner_id', label: 'Ответственный', type: 'select', options: L.users, default: state.user.id },
    { name: 'notes', label: 'Заметки', type: 'textarea' },
  ];
}
async function dealFields() {
  const L = await lookups();
  return [
    { name: 'title', label: 'Название', required: true, wide: true },
    { name: 'amount', label: 'Сумма, ₽', type: 'number', min: 0 },
    { name: 'stage_id', label: 'Этап', type: 'select', options: L.stages, required: true, default: L.stages[0]?.id },
    { name: 'contact_id', label: 'Контакт', type: 'select', options: L.contacts },
    { name: 'company_id', label: 'Компания', type: 'select', options: L.companies },
    { name: 'expected_close', label: 'План. дата закрытия', type: 'date' },
    { name: 'owner_id', label: 'Ответственный', type: 'select', options: L.users, default: state.user.id },
    { name: 'notes', label: 'Описание', type: 'textarea' },
  ];
}
async function taskFields() {
  const L = await lookups();
  return [
    { name: 'title', label: 'Задача', required: true, wide: true },
    { name: 'due_date', label: 'Срок', type: 'date', default: todayStr() },
    { name: 'priority', label: 'Приоритет', type: 'select', options: opts(PRIORITY), required: true, default: 'normal' },
    { name: 'owner_id', label: 'Исполнитель', type: 'select', options: L.users, default: state.user.id },
    { name: 'contact_id', label: 'Контакт', type: 'select', options: L.contacts },
    { name: 'deal_id', label: 'Сделка', type: 'select', options: L.deals },
    { name: 'company_id', label: 'Компания', type: 'select', options: L.companies },
    { name: 'description', label: 'Описание', type: 'textarea' },
  ];
}
const FIELDS = { contacts: contactFields, companies: companyFields, deals: dealFields, tasks: taskFields };
const TITLES = {
  contacts: ['Новый контакт', 'Редактировать контакт'],
  companies: ['Новая компания', 'Редактировать компанию'],
  deals: ['Новая сделка', 'Редактировать сделку'],
  tasks: ['Новая задача', 'Редактировать задачу'],
};

async function openCreate(resource, preset = {}, after) {
  const fields = await FIELDS[resource]();
  formModal({
    title: TITLES[resource][0], fields, values: preset, submitLabel: 'Создать',
    onSubmit: async (data) => {
      const rec = await api('POST', `/api/${resource}`, data);
      invalidate();
      toast('Создано');
      after ? after(rec) : route();
    },
  });
}
async function openEdit(resource, record, after) {
  const fields = await FIELDS[resource]();
  formModal({
    title: TITLES[resource][1], fields, values: record,
    onSubmit: async (data) => {
      await api('PATCH', `/api/${resource}/${record.id}`, data);
      invalidate();
      toast('Сохранено');
      after ? after() : route();
    },
  });
}
async function doDelete(resource, record, label, after) {
  if (!(await confirmDialog(`Удалить «${label}»? Действие необратимо.`))) return;
  try {
    await api('DELETE', `/api/${resource}/${record.id}`);
    invalidate();
    toast('Удалено');
    after ? after() : route();
  } catch (e) { handleError(e); }
}

// ================= общие компоненты =================
const link = (href, text) => (text ? h('a', { href, onclick: (e) => e.stopPropagation() }, text) : h('span', { class: 'muted' }, '—'));
const pill = (cls, text) => h('span', { class: `pill ${cls}` }, text);
const stagePill = (d) => pill(d.stage_kind === 'open' ? '' : d.stage_kind, d.stage_name);

function pageHead(title, ...actions) {
  return h('div', { class: 'page-head' }, h('h1', {}, title), h('div', { class: 'actions' }, actions));
}

function seg(options, current, onChange) {
  return h('div', { class: 'seg', role: 'group' }, options.map(([v, label]) =>
    h('button', { class: v === current ? 'on' : '', 'aria-pressed': String(v === current), onclick: () => onChange(v) }, label)));
}

function select(options, current, onChange, emptyLabel) {
  return h('select', { onchange: (e) => onChange(e.target.value) },
    emptyLabel ? h('option', { value: '' }, emptyLabel) : null,
    options.map((o) => h('option', { value: o.value ?? o.id, selected: String(o.value ?? o.id) === String(current ?? '') }, o.label ?? o.name)));
}

/** Универсальный список с поиском, фильтрами, сортировкой, пагинацией. */
async function listView(root, cfg) {
  const st = { q: '', page: 1, sort: cfg.sort || '', order: cfg.order || '', ...cfg.initial };
  const tableHost = h('div');
  const pager = h('div', { class: 'pager' });

  const load = async () => {
    const params = { ...st, limit: 25 };
    let data;
    try { data = await api('GET', `/api/${cfg.resource}?${qs(params)}`); } catch (e) { return handleError(e); }
    tableHost.replaceChildren(renderTable(data.items));
    const pages = Math.max(1, Math.ceil(data.total / data.limit));
    pager.replaceChildren(
      h('span', {}, `Всего: ${data.total}`),
      h('button', { class: 'small', disabled: st.page <= 1, onclick: () => { st.page--; load(); } }, '←'),
      h('span', {}, `${st.page} / ${pages}`),
      h('button', { class: 'small', disabled: st.page >= pages, onclick: () => { st.page++; load(); } }, '→'));
  };

  const renderTable = (items) => {
    if (!items.length) return h('div', { class: 'table-wrap' }, h('div', { class: 'empty' }, st.q ? 'Ничего не найдено' : 'Пока пусто — создайте первую запись'));
    const head = h('tr', {}, cfg.columns.map((c) => {
      const active = c.sort && st.sort === c.sort;
      return h('th', {
        class: [c.sort ? 'sortable' : '', c.cls || ''].join(' '),
        onclick: c.sort ? () => { st.order = active && st.order === 'asc' ? 'desc' : 'asc'; st.sort = c.sort; load(); } : null,
        'aria-sort': active ? (st.order === 'desc' ? 'descending' : 'ascending') : null,
      }, c.label, active ? (st.order === 'desc' ? ' ↓' : ' ↑') : '');
    }));
    return h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, head),
      h('tbody', {}, items.map((r) => h('tr', { class: cfg.href ? 'clickable' : '', onclick: cfg.href ? () => { location.hash = cfg.href(r); } : null },
        cfg.columns.map((c) => h('td', { class: c.cls || '' }, c.render ? c.render(r) : (r[c.key] ?? '—'))))))));
  };

  const search = h('input', { type: 'search', placeholder: cfg.searchPlaceholder || 'Поиск…', value: st.q,
    oninput: debounce((e) => { st.q = e.target.value; st.page = 1; load(); }) });
  const filterEls = (cfg.filters || []).map((f) => f.render(st[f.key], (v) => { st[f.key] = v; st.page = 1; load(); }));
  const exportBtn = cfg.exportable
    ? h('button', { onclick: () => { location.href = `/api/${cfg.resource}/export.csv?${qs({ ...st, page: '', limit: '' })}`; } }, '⬇ CSV')
    : null;

  root.replaceChildren(
    pageHead(cfg.title, exportBtn, cfg.createLabel ? h('button', { class: 'primary', onclick: () => openCreate(cfg.resource) }, '+ ', cfg.createLabel) : null),
    h('div', { class: 'filters' }, search, filterEls),
    tableHost, pager);
  await load();
}

function ownerFilter(key = 'owner_id') {
  return {
    key,
    render: (v, set) => seg([['', 'Все'], ['me', 'Мои']], v || '', set),
  };
}

// ================= таймлайн =================
function timeline(items, target, reload) {
  const typeSel = select(opts(Object.fromEntries(Object.entries(ACTIVITY).filter(([k]) => k !== 'system').map(([k, [i, l]]) => [k, `${i} ${l}`]))), 'note', () => {});
  const text = h('textarea', { placeholder: 'Заметка, итоги звонка или встречи…', rows: 3 });
  const add = async () => {
    if (!text.value.trim()) return text.focus();
    try {
      await api('POST', '/api/activities', { type: typeSel.value, body: text.value, ...target });
      reload();
    } catch (e) { handleError(e); }
  };
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) add(); });

  return h('div', { class: 'card' },
    h('h2', {}, 'История'),
    h('div', { class: 'composer' }, text, h('div', { class: 'row' }, typeSel, h('button', { class: 'primary', onclick: add }, 'Добавить'))),
    items.length ? h('ul', { class: 'timeline' }, items.map((a) => {
      const [icon, label] = ACTIVITY[a.type] || ACTIVITY.note;
      const canDelete = a.type !== 'system' && (a.user_id === state.user.id || state.user.role === 'admin');
      return h('li', {},
        h('div', { class: `ico ${a.type}`, title: label }, icon),
        h('div', {},
          h('div', { class: 'meta' }, `${label} · ${a.user_name || 'система'} · ${fmtDateTime(a.created_at)}`,
            !target.deal_id && a.deal_id ? [' · ', link(`#/deals/${a.deal_id}`, a.deal_title)] : null,
            canDelete ? [' · ', h('a', { href: '#', onclick: async (e) => {
              e.preventDefault();
              if (await confirmDialog('Удалить запись из истории?')) { await api('DELETE', `/api/activities/${a.id}`).catch(handleError); reload(); }
            } }, 'удалить')] : null),
          h('div', { class: 'body' }, a.body)));
    })) : h('div', { class: 'muted' }, 'Записей пока нет'));
}

function taskList(tasks, reload, { showLinks = true } = {}) {
  if (!tasks.length) return h('div', { class: 'muted' }, 'Задач нет');
  return h('ul', { class: 'list-plain' }, tasks.map((t) => h('li', {},
    h('div', { class: `task-row ${t.done ? 'done' : ''}` },
      h('input', { type: 'checkbox', checked: !!t.done, 'aria-label': 'Выполнено', onchange: async (e) => {
        try { await api('PATCH', `/api/tasks/${t.id}`, { done: e.target.checked }); reload(); } catch (err) { handleError(err); }
      } }),
      h('div', {},
        h('a', { href: '#', class: 'ttl', onclick: (e) => { e.preventDefault(); openEdit('tasks', t, reload); } }, t.title),
        h('div', { class: 'small muted' },
          h('span', { class: isOverdue(t) ? 'overdue' : '' }, t.due_date ? fmtDate(t.due_date) : 'без срока'),
          t.priority === 'high' ? [' · ', pill('high', 'Высокий')] : null,
          t.owner_name ? ` · ${t.owner_name}` : '',
          showLinks && t.contact_name ? [' · ', link(`#/contacts/${t.contact_id}`, t.contact_name)] : null,
          showLinks && t.deal_title ? [' · ', link(`#/deals/${t.deal_id}`, t.deal_title)] : null)))))
  );
}

function dealTable(deals) {
  if (!deals.length) return h('div', { class: 'muted' }, 'Сделок нет');
  return h('table', {}, h('tbody', {}, deals.map((d) => h('tr', { class: 'clickable', onclick: () => { location.hash = `#/deals/${d.id}`; } },
    h('td', {}, d.title), h('td', {}, stagePill(d)), h('td', { class: 'right num nowrap' }, fmtMoney(d.amount))))));
}

// ================= страницы =================
async function viewDashboard(root) {
  let scope = sessionStorage.getItem('dashScope') || '';
  const draw = async () => {
    let d;
    try { d = await api('GET', `/api/dashboard?${qs({ scope })}`); } catch (e) { return handleError(e); }
    const kpi = (label, value, sub, alert) => h('div', { class: 'card kpi' },
      h('div', { class: 'label' }, label), h('div', { class: `value ${alert ? 'alert' : ''}` }, value), sub ? h('div', { class: 'sub' }, sub) : null);

    // воронка: одна серия → один цвет, значения подписаны текстом
    const maxAmt = Math.max(1, ...d.pipeline.map((s) => s.amount));
    const funnel = h('div', { class: 'hbars' }, d.pipeline.map((s) => [
      h('div', { class: 'lbl' }, s.name, s.kind === 'won' ? ' ✓' : s.kind === 'lost' ? ' ✕' : ''),
      withTooltip(h('div', { class: 'track', onclick: () => { location.hash = '#/deals'; } },
        h('div', { class: 'bar', style: { width: (s.amount / maxAmt) * 100 + '%' } })),
        `${s.name}\nСделок: ${s.count}\nСумма: ${fmtMoney(s.amount)}${s.kind === 'open' ? `\nВероятность: ${s.probability}%` : ''}`),
      h('div', { class: 'val small' }, h('b', {}, fmtMoneyShort(s.amount)), h('span', { class: 'muted' }, ` · ${s.count}`)),
    ]));

    // выручка по месяцам: последние 6 месяцев, пустые месяцы = 0
    const months = [];
    const base = new Date(); base.setDate(1);
    for (let i = 5; i >= 0; i--) {
      const m = new Date(base.getFullYear(), base.getMonth() - i, 1);
      const key = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
      const row = d.monthly.find((x) => x.month === key);
      months.push({ key, label: m.toLocaleDateString('ru-RU', { month: 'short' }), amount: row?.amount || 0, count: row?.count || 0 });
    }
    const maxM = Math.max(1, ...months.map((m) => m.amount));
    const revenue = h('div', {},
      h('div', { class: 'vbars' }, months.map((m) => withTooltip(
        h('div', { class: 'col' }, m.amount ? h('div', { class: 'small num muted' }, fmtMoneyShort(m.amount)) : null,
          h('div', { class: 'bar', style: { height: (m.amount / maxM) * 85 + '%' } })),
        `${m.label} ${m.key.slice(0, 4)}\nВыиграно сделок: ${m.count}\nСумма: ${fmtMoney(m.amount)}`))),
      h('div', { class: 'vbars-x' }, months.map((m) => h('span', {}, m.label))));

    root.replaceChildren(
      pageHead('Дашборд', seg([['', 'Вся команда'], ['me', 'Только мои']], scope, (v) => { scope = v; sessionStorage.setItem('dashScope', v); draw(); })),
      h('div', { class: 'kpis' },
        kpi('Открытые сделки', fmtMoneyShort(d.open.amount), plural(d.open.count, 'сделка', 'сделки', 'сделок')),
        kpi('Взвешенный прогноз', fmtMoneyShort(d.open.weighted), 'сумма × вероятность этапа'),
        kpi('Выиграно в этом месяце', fmtMoneyShort(d.wonMonth.amount), plural(d.wonMonth.count, 'сделка', 'сделки', 'сделок')),
        kpi('Конверсия', d.winRate === null ? '—' : `${d.winRate}%`, 'выиграно / закрыто'),
        kpi('Новые контакты', String(d.newContacts), 'с начала месяца'),
        kpi('Мои просроченные задачи', String(d.overdue), d.overdue ? 'требуют внимания' : 'всё в срок', d.overdue > 0)),
      h('div', { class: 'grid cols-2' },
        h('div', { class: 'card' }, h('h2', {}, 'Воронка продаж'), funnel),
        h('div', { class: 'card' }, h('h2', {}, 'Выигранные сделки по месяцам'), revenue),
        h('div', { class: 'card' },
          h('div', { class: 'page-head' }, h('h2', {}, 'Мои задачи на ближайшие дни'),
            h('div', { class: 'actions' }, h('button', { class: 'small', onclick: () => openCreate('tasks', {}, draw) }, '+ Задача'))),
          taskList(d.myTasks, draw)),
        h('div', { class: 'card' }, h('h2', {}, 'Последние события'),
          d.recent.length ? h('ul', { class: 'list-plain' }, d.recent.map((a) => h('li', {},
            h('span', {}, ACTIVITY[a.type]?.[0] || '•'),
            h('div', {},
              h('div', { class: 'small muted' }, `${a.user_name || 'система'} · ${fmtDateTime(a.created_at)}`,
                a.contact_id ? [' · ', link(`#/contacts/${a.contact_id}`, a.contact_name)] : null,
                a.deal_id ? [' · ', link(`#/deals/${a.deal_id}`, a.deal_title)] : null),
              h('div', {}, a.body.length > 140 ? a.body.slice(0, 140) + '…' : a.body))))) : h('div', { class: 'muted' }, 'Событий пока нет')),
        h('div', { class: 'card' }, h('h2', {}, 'Рейтинг менеджеров (выиграно за месяц)'),
          h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Менеджер'), h('th', { class: 'right' }, 'Сделок'), h('th', { class: 'right' }, 'Сумма'))),
            h('tbody', {}, d.leaderboard.map((u) => h('tr', {}, h('td', {}, u.name), h('td', { class: 'right num' }, u.won_count), h('td', { class: 'right num' }, fmtMoney(u.won_amount)))))))),
    );
  };
  await draw();
}

async function viewContacts(root) {
  await listView(root, {
    resource: 'contacts', title: 'Контакты', createLabel: 'Контакт', exportable: true,
    searchPlaceholder: 'Имя, email, телефон, компания…',
    href: (r) => `#/contacts/${r.id}`,
    filters: [
      ownerFilter(),
      { key: 'status', render: (v, set) => select(opts(CONTACT_STATUS), v, set, 'Любой статус') },
    ],
    columns: [
      { label: 'Имя', sort: 'name', render: (r) => h('b', {}, r.full_name) },
      { label: 'Компания', sort: 'company', render: (r) => link(`#/companies/${r.company_id}`, r.company_name) },
      { label: 'Должность', key: 'position', cls: 'hide-sm' },
      { label: 'Телефон', key: 'phone', cls: 'nowrap hide-sm' },
      { label: 'Email', render: (r) => (r.email ? h('a', { href: `mailto:${r.email}`, onclick: (e) => e.stopPropagation() }, r.email) : '—'), cls: 'hide-sm' },
      { label: 'Статус', render: (r) => pill(r.status, CONTACT_STATUS[r.status]) },
      { label: 'Ответственный', key: 'owner_name', cls: 'hide-sm' },
      { label: 'Создан', sort: 'created_at', render: (r) => fmtDate(r.created_at), cls: 'nowrap hide-sm' },
    ],
  });
}

async function viewCompanies(root) {
  await listView(root, {
    resource: 'companies', title: 'Компании', createLabel: 'Компания', exportable: true,
    href: (r) => `#/companies/${r.id}`,
    filters: [ownerFilter()],
    columns: [
      { label: 'Название', sort: 'name', render: (r) => h('b', {}, r.name) },
      { label: 'Отрасль', key: 'industry' },
      { label: 'Телефон', key: 'phone', cls: 'nowrap hide-sm' },
      { label: 'Контактов', key: 'contacts_count', cls: 'right num' },
      { label: 'Открытых сделок', key: 'open_deals', cls: 'right num' },
      { label: 'Ответственный', key: 'owner_name', cls: 'hide-sm' },
    ],
  });
}

async function viewDeals(root) {
  let mode = localStorage.getItem('dealsMode') || 'board';
  let owner = '';
  const host = h('div');
  const head = () => pageHead('Сделки',
    seg([['board', 'Канбан'], ['list', 'Список']], mode, (v) => { mode = v; localStorage.setItem('dealsMode', v); render(); }),
    h('a', { class: 'btn', href: '/api/deals/export.csv' }, '⬇ CSV'),
    h('button', { class: 'primary', onclick: () => openCreate('deals', {}, render) }, '+ Сделка'));

  const render = async () => {
    if (mode === 'list') {
      return listView(root, {
        resource: 'deals', title: 'Сделки', createLabel: 'Сделка', exportable: true,
        href: (r) => `#/deals/${r.id}`, sort: 'created_at', order: 'desc',
        filters: [
          { key: 'mode', render: () => seg([['board', 'Канбан'], ['list', 'Список']], 'list', (v) => { mode = v; localStorage.setItem('dealsMode', v); render(); }) },
          ownerFilter(),
          { key: 'status', render: (v, set) => select([{ value: 'open', label: 'Открытые' }, { value: 'won', label: 'Выигранные' }, { value: 'lost', label: 'Проигранные' }], v, set, 'Все статусы') },
        ],
        columns: [
          { label: 'Сделка', sort: 'title', render: (r) => h('b', {}, r.title) },
          { label: 'Этап', sort: 'stage', render: stagePill },
          { label: 'Сумма', sort: 'amount', cls: 'right num nowrap', render: (r) => fmtMoney(r.amount) },
          { label: 'Компания', render: (r) => link(`#/companies/${r.company_id}`, r.company_name), cls: 'hide-sm' },
          { label: 'Контакт', render: (r) => link(`#/contacts/${r.contact_id}`, r.contact_name), cls: 'hide-sm' },
          { label: 'Закрытие', sort: 'expected_close', render: (r) => fmtDate(r.expected_close), cls: 'nowrap' },
          { label: 'Ответственный', key: 'owner_name', cls: 'hide-sm' },
        ],
      });
    }
    let data, stages;
    try {
      [data, { items: stages }] = await Promise.all([
        api('GET', `/api/deals?${qs({ limit: 1000, owner_id: owner, sort: 'updated_at', order: 'desc' })}`),
        api('GET', '/api/stages'),
      ]);
    } catch (e) { return handleError(e); }

    let dragId = null;
    const board = h('div', { class: 'kanban' }, stages.map((s) => {
      const deals = data.items.filter((d) => d.stage_id === s.id);
      const total = deals.reduce((a, d) => a + d.amount, 0);
      const col = h('section', { class: `kcol ${s.kind}`, 'aria-label': s.name,
        ondragover: (e) => { e.preventDefault(); col.classList.add('drop'); },
        ondragleave: () => col.classList.remove('drop'),
        ondrop: async (e) => {
          e.preventDefault(); col.classList.remove('drop');
          const id = Number(dragId);
          const deal = data.items.find((d) => d.id === id);
          if (!deal || deal.stage_id === s.id) return;
          try { await api('PATCH', `/api/deals/${id}`, { stage_id: s.id }); toast(`«${deal.title}» → ${s.name}`); render(); } catch (err) { handleError(err); }
        } },
        h('header', {}, h('span', {}, s.name), h('span', { class: 'muted small' }, deals.length)),
        h('div', { class: 'sum' }, fmtMoney(total), s.kind === 'open' ? ` · ${s.probability}%` : ''),
        deals.map((d) => h('article', { class: 'kcard', draggable: 'true',
          ondragstart: (e) => { dragId = d.id; e.dataTransfer.setData('text/plain', String(d.id)); e.currentTarget.classList.add('dragging'); },
          ondragend: (e) => e.currentTarget.classList.remove('dragging') },
          h('a', { class: 't', href: `#/deals/${d.id}` }, d.title),
          h('div', { class: 'amt' }, fmtMoney(d.amount)),
          h('div', { class: 'sub' }, [d.company_name || d.contact_name, d.owner_name].filter(Boolean).join(' · ')),
          d.expected_close && s.kind === 'open' ? h('div', { class: `sub ${d.expected_close < todayStr() ? 'overdue' : ''}` }, 'до ', fmtDate(d.expected_close)) : null,
          // кнопки для перемещения без мыши (доступность)
          h('div', { class: 'sub' }, select(stages.map((x) => ({ value: x.id, label: x.name })), s.id, async (v) => {
            try { await api('PATCH', `/api/deals/${d.id}`, { stage_id: Number(v) }); render(); } catch (err) { handleError(err); }
          })))),
      );
      return col;
    }));
    root.replaceChildren(head(), h('div', { class: 'filters' }, seg([['', 'Все сделки'], ['me', 'Мои']], owner, (v) => { owner = v; render(); }),
      h('span', { class: 'muted small' }, 'Перетащите карточку, чтобы сменить этап')), board);
  };
  root.replaceChildren(host);
  await render();
}

async function viewTasks(root) {
  let st = { owner_id: 'me', done: '0', due: '' };
  const host = h('div');
  const draw = async () => {
    let data;
    try { data = await api('GET', `/api/tasks?${qs({ ...st, limit: 200, sort: st.done === '1' ? 'created_at' : 'due_date', order: st.done === '1' ? 'desc' : 'asc' })}`); }
    catch (e) { return handleError(e); }
    root.replaceChildren(
      pageHead('Задачи', h('button', { class: 'primary', onclick: () => openCreate('tasks', {}, draw) }, '+ Задача')),
      h('div', { class: 'filters' },
        seg([['me', 'Мои'], ['', 'Все']], st.owner_id, (v) => { st.owner_id = v; draw(); }),
        seg([['0', 'Активные'], ['1', 'Выполненные'], ['', 'Все']], st.done, (v) => { st.done = v; draw(); }),
        seg([['', 'Любой срок'], ['overdue', 'Просроченные'], ['today', 'Сегодня'], ['week', 'Неделя']], st.due, (v) => { st.due = v; draw(); })),
      h('div', { class: 'card' }, taskList(data.items, draw)),
      h('div', { class: 'pager' }, `Всего: ${data.total}`));
  };
  root.replaceChildren(host);
  await draw();
}

function detailActions(resource, rec, label, backHash) {
  const canDelete = state.user.role === 'admin' || rec.owner_id === state.user.id;
  return [
    h('button', { onclick: () => openEdit(resource, rec) }, '✎ Изменить'),
    canDelete ? h('button', { class: 'danger', onclick: () => doDelete(resource, rec, label, () => { location.hash = backHash; }) }, 'Удалить') : null,
  ];
}
const props = (pairs) => h('dl', { class: 'props' }, pairs.filter(([, v]) => v !== undefined).map(([k, v]) => [h('dt', {}, k), h('dd', {}, v ?? '—')]));

async function viewContact(root, id) {
  const reload = () => viewContact(root, id);
  let c;
  try { c = await api('GET', `/api/contacts/${id}`); } catch (e) { return notFound(root, e); }
  root.replaceChildren(
    pageHead(c.full_name, pill(c.status, CONTACT_STATUS[c.status]), ...detailActions('contacts', c, c.full_name, '#/contacts')),
    h('div', { class: 'grid detail' },
      h('div', {},
        h('div', { class: 'card' }, props([
          ['Компания', link(`#/companies/${c.company_id}`, c.company_name)],
          ['Должность', c.position],
          ['Телефон', c.phone ? h('a', { href: `tel:${c.phone}` }, c.phone) : null],
          ['Email', c.email ? h('a', { href: `mailto:${c.email}` }, c.email) : null],
          ['Источник', c.source],
          ['Ответственный', c.owner_name],
          ['Создан', fmtDateTime(c.created_at)],
        ]), c.notes ? h('div', { class: 'notes', style: { marginTop: '12px' } }, c.notes) : null),
        h('div', { class: 'card' },
          h('div', { class: 'page-head' }, h('h2', {}, 'Сделки'), h('div', { class: 'actions' },
            h('button', { class: 'small', onclick: () => openCreate('deals', { contact_id: c.id, company_id: c.company_id, title: '' }, reload) }, '+ Сделка'))),
          dealTable(c.deals)),
        h('div', { class: 'card' },
          h('div', { class: 'page-head' }, h('h2', {}, 'Задачи'), h('div', { class: 'actions' },
            h('button', { class: 'small', onclick: () => openCreate('tasks', { contact_id: c.id }, reload) }, '+ Задача'))),
          taskList(c.tasks, reload, { showLinks: false }))),
      timeline(c.activities, { contact_id: c.id, company_id: c.company_id }, reload)));
}

async function viewCompany(root, id) {
  const reload = () => viewCompany(root, id);
  let c;
  try { c = await api('GET', `/api/companies/${id}`); } catch (e) { return notFound(root, e); }
  const site = c.website ? (/^https?:\/\//i.test(c.website) ? c.website : `https://${c.website}`) : null;
  root.replaceChildren(
    pageHead(c.name, ...detailActions('companies', c, c.name, '#/companies')),
    h('div', { class: 'grid detail' },
      h('div', {},
        h('div', { class: 'card' }, props([
          ['Отрасль', c.industry],
          ['Сайт', site ? h('a', { href: site, target: '_blank', rel: 'noopener noreferrer' }, c.website) : null],
          ['Телефон', c.phone],
          ['Email', c.email ? h('a', { href: `mailto:${c.email}` }, c.email) : null],
          ['Адрес', c.address],
          ['Ответственный', c.owner_name],
        ]), c.notes ? h('div', { class: 'notes', style: { marginTop: '12px' } }, c.notes) : null),
        h('div', { class: 'card' },
          h('div', { class: 'page-head' }, h('h2', {}, `Контакты (${c.contacts.length})`), h('div', { class: 'actions' },
            h('button', { class: 'small', onclick: () => openCreate('contacts', { company_id: c.id }, reload) }, '+ Контакт'))),
          c.contacts.length ? h('ul', { class: 'list-plain' }, c.contacts.map((p) => h('li', {},
            h('div', {}, link(`#/contacts/${p.id}`, p.full_name), h('div', { class: 'small muted' }, [p.position, p.phone, p.email].filter(Boolean).join(' · '))))))
            : h('div', { class: 'muted' }, 'Контактов нет')),
        h('div', { class: 'card' },
          h('div', { class: 'page-head' }, h('h2', {}, 'Сделки'), h('div', { class: 'actions' },
            h('button', { class: 'small', onclick: () => openCreate('deals', { company_id: c.id }, reload) }, '+ Сделка'))),
          dealTable(c.deals)),
        h('div', { class: 'card' },
          h('div', { class: 'page-head' }, h('h2', {}, 'Задачи'), h('div', { class: 'actions' },
            h('button', { class: 'small', onclick: () => openCreate('tasks', { company_id: c.id }, reload) }, '+ Задача'))),
          taskList(c.tasks, reload))),
      timeline(c.activities, { company_id: c.id }, reload)));
}

async function viewDeal(root, id) {
  const reload = () => viewDeal(root, id);
  let d, L;
  try { [d, L] = await Promise.all([api('GET', `/api/deals/${id}`), lookups()]); } catch (e) { return notFound(root, e); }
  const stageButtons = h('div', { class: 'seg', role: 'group', 'aria-label': 'Этап сделки' }, L.stages.map((s) =>
    h('button', { class: s.id === d.stage_id ? 'on' : '', 'aria-pressed': String(s.id === d.stage_id), onclick: async () => {
      if (s.id === d.stage_id) return;
      try { await api('PATCH', `/api/deals/${d.id}`, { stage_id: s.id }); invalidate(); reload(); } catch (e) { handleError(e); }
    } }, s.name)));
  root.replaceChildren(
    pageHead(d.title, stagePill(d), ...detailActions('deals', d, d.title, '#/deals')),
    h('div', { class: 'filters', style: { overflowX: 'auto' } }, stageButtons),
    h('div', { class: 'grid detail' },
      h('div', {},
        h('div', { class: 'card' }, props([
          ['Сумма', h('b', {}, fmtMoney(d.amount))],
          ['Вероятность', `${d.probability}%`],
          ['Компания', link(`#/companies/${d.company_id}`, d.company_name)],
          ['Контакт', link(`#/contacts/${d.contact_id}`, d.contact_name)],
          ['План. закрытие', h('span', { class: d.stage_kind === 'open' && d.expected_close && d.expected_close < todayStr() ? 'overdue' : '' }, fmtDate(d.expected_close))],
          ['Закрыта', d.closed_at ? fmtDateTime(d.closed_at) : undefined],
          ['Ответственный', d.owner_name],
          ['Создана', fmtDateTime(d.created_at)],
        ]), d.notes ? h('div', { class: 'notes', style: { marginTop: '12px' } }, d.notes) : null),
        h('div', { class: 'card' },
          h('div', { class: 'page-head' }, h('h2', {}, 'Задачи'), h('div', { class: 'actions' },
            h('button', { class: 'small', onclick: () => openCreate('tasks', { deal_id: d.id, contact_id: d.contact_id }, reload) }, '+ Задача'))),
          taskList(d.tasks, reload, { showLinks: false }))),
      timeline(d.activities, { deal_id: d.id, contact_id: d.contact_id }, reload)));
}

async function viewUsers(root) {
  if (state.user.role !== 'admin') return notFound(root, { status: 403, message: 'Доступно только администратору' });
  const reload = () => viewUsers(root);
  let data;
  try { data = await api('GET', '/api/users'); } catch (e) { return handleError(e); }
  const userForm = (u) => formModal({
    title: u ? 'Редактировать пользователя' : 'Новый пользователь',
    submitLabel: u ? 'Сохранить' : 'Создать',
    values: u || { role: 'manager', active: true },
    fields: [
      { name: 'name', label: 'Имя', required: true },
      { name: 'email', label: 'Email', type: 'email', required: true },
      { name: 'password', label: u ? 'Новый пароль (необязательно)' : 'Пароль', type: 'password', required: !u, autocomplete: 'new-password', placeholder: 'минимум 6 символов' },
      { name: 'role', label: 'Роль', type: 'select', options: opts(ROLE), required: true },
      { name: 'active', label: 'Активен', type: 'checkbox' },
    ],
    onSubmit: async (v) => {
      if (u && !v.password) delete v.password;
      await (u ? api('PATCH', `/api/users/${u.id}`, v) : api('POST', '/api/users', v));
      invalidate(); toast('Сохранено'); reload();
    },
  });
  root.replaceChildren(
    pageHead('Пользователи', h('button', { class: 'primary', onclick: () => userForm() }, '+ Пользователь')),
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Имя', 'Email', 'Роль', 'Статус', 'Создан', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, data.items.map((u) => h('tr', {},
        h('td', {}, h('b', {}, u.name), u.id === state.user.id ? h('span', { class: 'muted' }, ' (вы)') : null),
        h('td', {}, u.email), h('td', {}, ROLE[u.role]),
        h('td', {}, u.active ? pill('client', 'Активен') : pill('inactive', 'Отключён')),
        h('td', { class: 'nowrap' }, fmtDate(u.created_at)),
        h('td', { class: 'right nowrap' },
          h('button', { class: 'small', onclick: () => userForm(u) }, 'Изменить'), ' ',
          u.id !== state.user.id ? h('button', { class: 'small danger', onclick: () => doDelete('users', u, u.name, reload) }, 'Удалить') : null)))))),
    h('p', { class: 'muted small' }, 'При удалении пользователя его записи остаются в системе без ответственного. Чтобы сохранить историю, лучше отключить пользователя.'));
}

async function viewProfile(root) {
  const u = state.user;
  root.replaceChildren(
    pageHead('Профиль'),
    h('div', { class: 'card', style: { maxWidth: '520px' } },
      props([['Имя', u.name], ['Email', u.email], ['Роль', ROLE[u.role]]]),
      h('div', { style: { marginTop: '16px', display: 'flex', gap: '8px' } },
        h('button', { onclick: () => formModal({
          title: 'Изменить профиль', values: u,
          fields: [{ name: 'name', label: 'Имя', required: true }, { name: 'email', label: 'Email', type: 'email', required: true }],
          onSubmit: async (v) => { state.user = (await api('PATCH', '/api/auth/me', v)).user; invalidate(); renderShell(); toast('Сохранено'); },
        }) }, 'Изменить данные'),
        h('button', { onclick: () => formModal({
          title: 'Сменить пароль', submitLabel: 'Сменить',
          fields: [
            { name: 'current_password', label: 'Текущий пароль', type: 'password', required: true, wide: true, autocomplete: 'current-password' },
            { name: 'password', label: 'Новый пароль', type: 'password', required: true, autocomplete: 'new-password', placeholder: 'минимум 6 символов' },
            { name: 'password2', label: 'Повторите пароль', type: 'password', required: true, autocomplete: 'new-password' },
          ],
          onSubmit: async (v) => {
            if (v.password !== v.password2) throw Object.assign(new Error('Пароли не совпадают'), { details: { password2: 'Пароли не совпадают' } });
            await api('PATCH', '/api/auth/me', { password: v.password, current_password: v.current_password });
            toast('Пароль изменён');
          },
        }) }, 'Сменить пароль'))));
}

function notFound(root, e) {
  if (e?.status === 401) return;
  root.replaceChildren(h('div', { class: 'card empty' },
    h('h2', {}, e?.status === 403 ? 'Нет доступа' : 'Не найдено'), h('p', {}, e?.message || 'Страница не существует'), h('a', { href: '#/' }, 'На главную')));
}

// ================= каркас, поиск, роутер =================
const NAV = [
  ['#/', '📊', 'Дашборд'],
  ['#/contacts', '👤', 'Контакты'],
  ['#/companies', '🏢', 'Компании'],
  ['#/deals', '💼', 'Сделки'],
  ['#/tasks', '✅', 'Задачи'],
];

function globalSearch() {
  const box = h('div', { class: 'search' });
  const input = h('input', { type: 'search', placeholder: 'Поиск по CRM… ( / )', 'aria-label': 'Глобальный поиск' });
  const results = h('div', { class: 'search-results', hidden: true });
  let focusIdx = -1;
  const run = debounce(async () => {
    const q = input.value.trim();
    if (q.length < 2) { results.hidden = true; return; }
    let r;
    try { r = await api('GET', `/api/search?${qs({ q })}`); } catch (e) { return handleError(e); }
    const groups = [
      ['Контакты', r.contacts.map((c) => [`#/contacts/${c.id}`, c.full_name, c.company_name || c.email])],
      ['Компании', r.companies.map((c) => [`#/companies/${c.id}`, c.name, c.industry])],
      ['Сделки', r.deals.map((d) => [`#/deals/${d.id}`, d.title, `${fmtMoney(d.amount)} · ${d.stage_name}`])],
    ].filter(([, items]) => items.length);
    focusIdx = -1;
    results.replaceChildren(...(groups.length ? groups.map(([g, items]) => [
      h('div', { class: 'group' }, g),
      items.map(([href, title, sub]) => h('a', { href, onclick: () => { results.hidden = true; input.value = ''; } }, title, sub ? h('span', { class: 'muted small' }, ' — ', sub) : null)),
    ]).flat(2) : [h('div', { class: 'empty' }, 'Ничего не найдено')]));
    results.hidden = false;
  });
  input.addEventListener('input', run);
  input.addEventListener('keydown', (e) => {
    const links = [...results.querySelectorAll('a')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      focusIdx = Math.max(0, Math.min(links.length - 1, focusIdx + (e.key === 'ArrowDown' ? 1 : -1)));
      links.forEach((l, i) => l.classList.toggle('focus', i === focusIdx));
    } else if (e.key === 'Enter' && links[focusIdx]) { links[focusIdx].click(); location.hash = links[focusIdx].getAttribute('href'); }
    else if (e.key === 'Escape') { results.hidden = true; input.blur(); }
  });
  document.addEventListener('click', (e) => { if (!box.contains(e.target)) results.hidden = true; });
  box.append(input, results);
  return box;
}

let contentEl, sidebarEl;
function renderShell() {
  const u = state.user;
  sidebarEl = h('aside', { class: 'sidebar' },
    h('div', { class: 'brand' }, h('img', { src: '/favicon.svg', alt: '' }), 'Janarai CRM'),
    h('nav', { class: 'nav' }, NAV.map(([href, icon, label]) => h('a', { href, 'data-nav': href }, h('span', {}, icon), label)),
      u.role === 'admin' ? h('a', { href: '#/users', 'data-nav': '#/users' }, h('span', {}, '🔑'), 'Пользователи') : null),
    h('div', { class: 'spacer' }),
    h('div', { class: 'userbox' },
      h('a', { href: '#/profile', class: 'name' }, u.name),
      h('div', { class: 'small' }, ROLE[u.role]),
      h('button', { class: 'ghost small', onclick: logout }, 'Выйти')));
  contentEl = h('main', { class: 'content', id: 'content' });
  $('#app').replaceChildren(h('div', { class: 'layout' }, sidebarEl,
    h('div', { class: 'main' },
      h('div', { class: 'topbar' },
        h('button', { class: 'menu-toggle ghost', 'aria-label': 'Меню', onclick: () => sidebarEl.classList.toggle('open') }, '☰'),
        globalSearch()),
      contentEl)));
  route();
}

const ROUTES = [
  [/^#?\/?$/, viewDashboard],
  [/^#\/contacts$/, viewContacts],
  [/^#\/contacts\/(\d+)$/, viewContact],
  [/^#\/companies$/, viewCompanies],
  [/^#\/companies\/(\d+)$/, viewCompany],
  [/^#\/deals$/, viewDeals],
  [/^#\/deals\/(\d+)$/, viewDeal],
  [/^#\/tasks$/, viewTasks],
  [/^#\/users$/, viewUsers],
  [/^#\/profile$/, viewProfile],
];

async function route() {
  if (!state.user || !contentEl) return;
  const hash = location.hash || '#/';
  sidebarEl.classList.remove('open');
  tip.hidden = true;
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const nav = a.getAttribute('data-nav');
    a.classList.toggle('active', nav === '#/' ? hash === '#/' : hash.startsWith(nav));
  });
  for (const [re, view] of ROUTES) {
    const m = hash.match(re);
    if (m) {
      try { await view(contentEl, ...m.slice(1)); } catch (e) { handleError(e); }
      return;
    }
  }
  notFound(contentEl);
}

function renderLogin() {
  contentEl = null;
  const err = h('div', { class: 'form-error', hidden: true });
  const email = h('input', { type: 'email', name: 'email', required: true, autocomplete: 'username' });
  const password = h('input', { type: 'password', name: 'password', required: true, autocomplete: 'current-password' });
  const btn = h('button', { class: 'primary', type: 'submit' }, 'Войти');
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    err.hidden = true; btn.disabled = true;
    try {
      const r = await api('POST', '/api/auth/login', { email: email.value, password: password.value });
      state.user = r.user;
      renderShell();
    } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    finally { btn.disabled = false; }
  } }, err, h('label', {}, 'Email', email), h('label', {}, 'Пароль', password), btn);
  $('#app').replaceChildren(h('div', { class: 'login' }, h('div', { class: 'card' },
    h('div', { class: 'brand' }, h('img', { src: '/favicon.svg', alt: '' }), 'Janarai CRM'),
    form,
    h('div', { class: 'hint' }, 'Первый вход: admin@crm.local / admin123 (если не задано иначе через ADMIN_EMAIL / ADMIN_PASSWORD).'))));
  email.focus();
}

async function logout() {
  try { await api('POST', '/api/auth/logout'); } catch { /* ignore */ }
  state.user = null; state.lookups = null;
  renderLogin();
}

document.addEventListener('keydown', (e) => {
  if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
    const s = $('.topbar input[type=search]');
    if (s) { e.preventDefault(); s.focus(); }
  }
});
window.addEventListener('hashchange', route);

(async function boot() {
  try {
    const r = await api('GET', '/api/auth/me');
    state.user = r.user;
    renderShell();
  } catch (e) {
    if (e.status !== 401) { console.error(e); renderLogin(); }
  }
})();
