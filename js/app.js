/* Личный кабинет сотрудника — одностраничное приложение без зависимостей.
   Данные хранятся в localStorage браузера (прототип). */
(function () {
  'use strict';

  const STORE_KEY = 'lk_data_v1';
  const SESSION_KEY = 'lk_session_v1';
  const app = document.getElementById('app');

  // ---------- Утилиты ----------
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const pad = (n) => String(n).padStart(2, '0');
  const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => isoDate(new Date());
  const addDays = (iso, n) => { const d = parseDate(iso); d.setDate(d.getDate() + n); return isoDate(d); };
  function parseDate(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }
  const fmtDate = (iso) => iso ? parseDate(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) : '—';
  const fmtDateLong = (iso) => parseDate(iso).toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  const weekStart = (iso) => { const d = parseDate(iso); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return isoDate(d); };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const initials = (name) => name.split(' ').slice(0, 2).map((p) => p[0]).join('');
  const shortName = (name) => { const p = name.split(' '); return p[0] + (p[1] ? ' ' + p[1][0] + '.' : '') + (p[2] ? p[2][0] + '.' : ''); };

  const STATUS = { todo: 'К выполнению', progress: 'В работе', done: 'Выполнено' };
  const PRIORITY = { high: ['Высокий', 'red'], medium: ['Средний', 'orange'], low: ['Низкий', 'blue'] };
  const SHIFT = {
    office: 'Офис 9:00–18:00', remote: 'Удалённо 9:00–18:00', off: 'Выходной',
    vacation: 'Отпуск', sick: 'Больничный',
  };
  const SHIFT_SHORT = { office: 'Офис', remote: 'Удалённо', off: 'Выходной', vacation: 'Отпуск', sick: 'Больничный' };
  const REQ_TYPE = { vacation: 'Отпуск', sick: 'Больничный', dayoff: 'Отгул', trip: 'Командировка' };
  const REQ_STATUS = { pending: ['На согласовании', 'orange'], approved: ['Одобрено', 'green'], rejected: ['Отклонено', 'red'] };
  const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

  // ---------- Данные ----------
  function seed() {
    const t = today();
    return {
      users: [
        { id: 'u1', login: 'manager', password: '1234', role: 'manager', name: 'Иванова Анна Сергеевна', position: 'Руководитель отдела разработки', department: 'Отдел разработки', email: 'a.ivanova@company.ru', phone: '+7 900 000-00-01', hired: '2019-03-11', managerId: null },
        { id: 'u2', login: 'petrov', password: '1234', role: 'employee', name: 'Петров Дмитрий Игоревич', position: 'Frontend-разработчик', department: 'Отдел разработки', email: 'd.petrov@company.ru', phone: '+7 900 000-00-02', hired: '2022-06-01', managerId: 'u1' },
        { id: 'u3', login: 'smirnova', password: '1234', role: 'employee', name: 'Смирнова Елена Викторовна', position: 'Backend-разработчик', department: 'Отдел разработки', email: 'e.smirnova@company.ru', phone: '+7 900 000-00-03', hired: '2021-09-15', managerId: 'u1' },
        { id: 'u4', login: 'kuznetsov', password: '1234', role: 'employee', name: 'Кузнецов Алексей Павлович', position: 'QA-инженер', department: 'Отдел разработки', email: 'a.kuznetsov@company.ru', phone: '+7 900 000-00-04', hired: '2023-02-20', managerId: 'u1' },
      ],
      tasks: [
        { id: uid(), assigneeId: 'u2', createdBy: 'u1', title: 'Сверстать страницу профиля', description: 'По макету из Figma, адаптив для мобильных.', priority: 'high', status: 'progress', due: addDays(t, 2) },
        { id: uid(), assigneeId: 'u2', createdBy: 'u1', title: 'Подключить API задач к дашборду', description: '', priority: 'medium', status: 'todo', due: addDays(t, 5) },
        { id: uid(), assigneeId: 'u2', createdBy: 'u2', title: 'Обновить зависимости проекта', description: '', priority: 'low', status: 'done', due: addDays(t, -1) },
        { id: uid(), assigneeId: 'u2', createdBy: 'u1', title: 'Исправить отображение графика в Safari', description: '', priority: 'high', status: 'todo', due: addDays(t, -1) },
        { id: uid(), assigneeId: 'u3', createdBy: 'u1', title: 'Спроектировать схему БД заявок', description: 'Таблицы заявок, статусов, истории согласования.', priority: 'high', status: 'progress', due: addDays(t, 3) },
        { id: uid(), assigneeId: 'u3', createdBy: 'u1', title: 'Интеграция с HR-системой', description: 'Синхронизация справочника сотрудников.', priority: 'medium', status: 'todo', due: addDays(t, 10) },
        { id: uid(), assigneeId: 'u3', createdBy: 'u1', title: 'Авторизация по токену', description: '', priority: 'high', status: 'done', due: addDays(t, -3) },
        { id: uid(), assigneeId: 'u4', createdBy: 'u1', title: 'Написать тест-кейсы для модуля заявок', description: '', priority: 'medium', status: 'progress', due: addDays(t, 4) },
        { id: uid(), assigneeId: 'u4', createdBy: 'u1', title: 'Регрессионное тестирование релиза 1.2', description: '', priority: 'high', status: 'todo', due: addDays(t, 7) },
        { id: uid(), assigneeId: 'u1', createdBy: 'u1', title: 'Подготовить отчёт за неделю', description: '', priority: 'medium', status: 'todo', due: addDays(t, 1) },
        { id: uid(), assigneeId: 'u1', createdBy: 'u1', title: 'Провести 1:1 с командой', description: '', priority: 'low', status: 'progress', due: addDays(t, 4) },
      ],
      schedule: {
        // ключ "userId|YYYY-MM-DD" -> тип смены; если ключа нет — значение по умолчанию
        [`u2|${addDays(weekStart(t), 2)}`]: 'remote',
        [`u2|${addDays(weekStart(t), 4)}`]: 'remote',
        [`u3|${addDays(weekStart(t), 1)}`]: 'remote',
      },
      requests: [
        { id: uid(), userId: 'u3', type: 'vacation', from: addDays(t, 20), to: addDays(t, 33), comment: 'Ежегодный отпуск', status: 'pending', created: addDays(t, -2), decidedBy: null },
        { id: uid(), userId: 'u2', type: 'dayoff', from: addDays(t, -10), to: addDays(t, -10), comment: 'Семейные обстоятельства', status: 'approved', created: addDays(t, -14), decidedBy: 'u1' },
        { id: uid(), userId: 'u4', type: 'trip', from: addDays(weekStart(t), 3), to: addDays(weekStart(t), 4), comment: 'Конференция по тестированию', status: 'approved', created: addDays(t, -7), decidedBy: 'u1' },
      ],
      news: [
        { id: uid(), date: addDays(t, -1), title: 'Запущен личный кабинет сотрудника', text: 'Теперь задачи, график и заявки на отпуск — в одном месте.' },
        { id: uid(), date: addDays(t, -5), title: 'Корпоративное обучение', text: 'Запись на курсы по развитию soft skills открыта до конца месяца.' },
      ],
    };
  }

  let db;
  try { db = JSON.parse(localStorage.getItem(STORE_KEY)) || seed(); } catch (e) { db = seed(); }
  const save = () => localStorage.setItem(STORE_KEY, JSON.stringify(db));
  save();

  const userById = (id) => db.users.find((u) => u.id === id);
  const currentUser = () => userById(localStorage.getItem(SESSION_KEY));
  const isManager = (u) => u && u.role === 'manager';
  const teamOf = (m) => db.users.filter((u) => u.managerId === m.id);
  const isOverdue = (task) => task.status !== 'done' && task.due && task.due < today();

  function shiftFor(userId, date) {
    const req = db.requests.find((r) => r.userId === userId && r.status === 'approved' &&
      (r.type === 'vacation' || r.type === 'sick') && r.from <= date && r.to >= date);
    if (req) return req.type;
    const key = `${userId}|${date}`;
    if (db.schedule[key]) return db.schedule[key];
    const wd = parseDate(date).getDay();
    return wd === 0 || wd === 6 ? 'off' : 'office';
  }

  // ---------- Уведомления и модальные окна ----------
  function toast(msg) {
    const el = document.createElement('div');
    el.className = 'toast'; el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2500);
  }

  function modal(html, onMount) {
    const bd = document.createElement('div');
    bd.className = 'modal-backdrop';
    bd.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
    const close = () => bd.remove();
    bd.addEventListener('click', (e) => { if (e.target === bd || e.target.closest('[data-close]')) close(); });
    document.body.appendChild(bd);
    if (onMount) onMount(bd.querySelector('.modal'), close);
    const first = bd.querySelector('input, select, textarea');
    if (first) first.focus();
  }

  // ---------- Вход ----------
  function renderLogin(error) {
    app.innerHTML = `
      <div class="login-wrap"><div class="card login-card">
        <h1>Личный кабинет сотрудника</h1>
        <p class="muted">Войдите, чтобы увидеть свой план работы, график и заявки.</p>
        ${error ? `<div class="error">${esc(error)}</div>` : ''}
        <form id="login-form">
          <div class="field"><label for="login">Логин</label><input id="login" autocomplete="username" required></div>
          <div class="field"><label for="password">Пароль</label><input id="password" type="password" autocomplete="current-password" required></div>
          <button class="btn primary" type="submit" style="width:100%">Войти</button>
        </form>
        <div class="demo-users muted">Демо-доступ (пароль <b>1234</b>):<br>
          ${db.users.map((u) => `<button class="btn sm" data-demo="${esc(u.login)}">${esc(shortName(u.name))} — ${isManager(u) ? 'руководитель' : 'сотрудник'}</button>`).join('')}
        </div>
      </div></div>`;
    app.querySelector('#login-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const login = app.querySelector('#login').value.trim();
      const pw = app.querySelector('#password').value;
      const u = db.users.find((x) => x.login === login && x.password === pw);
      if (!u) return renderLogin('Неверный логин или пароль');
      localStorage.setItem(SESSION_KEY, u.id);
      location.hash = '#/dashboard';
      route();
    });
    app.querySelectorAll('[data-demo]').forEach((b) => b.addEventListener('click', () => {
      app.querySelector('#login').value = b.dataset.demo;
      app.querySelector('#password').value = '1234';
    }));
  }

  // ---------- Каркас ----------
  function pendingForManager(u) {
    const ids = teamOf(u).map((x) => x.id);
    return db.requests.filter((r) => r.status === 'pending' && ids.includes(r.userId)).length;
  }

  function shell(u, active, content) {
    const pending = isManager(u) ? pendingForManager(u) : 0;
    const items = [
      ['dashboard', 'Главная'],
      ['tasks', 'Мой план работы'],
      ['schedule', 'График работы'],
      ['requests', 'Заявки', pending],
      ...(isManager(u) ? [['team', 'Моя команда']] : []),
      ['profile', 'Профиль'],
    ];
    app.innerHTML = `
      <div class="layout">
        <aside class="sidebar">
          <div class="brand">Кабинет сотрудника</div>
          <button class="btn sm menu-toggle" id="menu-toggle">Меню</button>
          <nav class="nav" id="nav">
            ${items.map(([r, label, b]) => `<a href="#/${r}" class="${r === active ? 'active' : ''}">${label}${b ? ` <span class="badge">${b}</span>` : ''}</a>`).join('')}
            <a href="#" id="logout">Выйти</a>
          </nav>
          <div class="me"><b>${esc(shortName(u.name))}</b>${esc(u.position)}</div>
        </aside>
        <main class="main">${content}</main>
      </div>`;
    app.querySelector('#logout').addEventListener('click', (e) => {
      e.preventDefault(); localStorage.removeItem(SESSION_KEY); history.replaceState(null, '', location.pathname); renderLogin();
    });
    app.querySelector('#menu-toggle').addEventListener('click', () => app.querySelector('#nav').classList.toggle('open'));
  }

  // ---------- Главная ----------
  function viewDashboard(u) {
    const mine = db.tasks.filter((t) => t.assigneeId === u.id);
    const open = mine.filter((t) => t.status !== 'done');
    const done = mine.filter((t) => t.status === 'done').length;
    const overdue = mine.filter(isOverdue).length;
    const pct = mine.length ? Math.round((done / mine.length) * 100) : 0;
    const upcoming = open.slice().sort((a, b) => (a.due || '9').localeCompare(b.due || '9')).slice(0, 5);
    const t = today();
    const myReqs = db.requests.filter((r) => r.userId === u.id).slice(-3).reverse();
    const hour = new Date().getHours();
    const greet = hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';
    const firstName = u.name.split(' ')[1] || u.name;

    shell(u, 'dashboard', `
      <div class="topbar"><div><h1>${greet}, ${esc(firstName)}!</h1>
        <div class="muted">Сегодня ${esc(fmtDateLong(t))} · ${esc(SHIFT[shiftFor(u.id, t)])}</div></div>
        <a class="btn primary" href="#/tasks">Открыть план работы</a></div>
      <div class="grid cols-4">
        <div class="stat"><div class="value">${open.length}</div><div class="label">Открытых задач</div></div>
        <div class="stat"><div class="value">${mine.filter((x) => x.status === 'progress').length}</div><div class="label">В работе</div></div>
        <div class="stat"><div class="value" style="color:${overdue ? 'var(--bad)' : 'inherit'}">${overdue}</div><div class="label">Просрочено</div></div>
        <div class="stat"><div class="value">${pct}%</div><div class="label">Выполнение плана</div>
          <div class="progress" style="margin-top:6px"><div style="width:${pct}%"></div></div></div>
      </div>
      <div class="grid cols-2" style="margin-top:18px">
        <div class="card"><h2>Ближайшие сроки</h2>
          ${upcoming.length ? upcoming.map((x) => `
            <div class="list-item"><div style="display:flex;justify-content:space-between;gap:8px">
              <span>${esc(x.title)}</span>
              <span class="tag ${isOverdue(x) ? 'red' : 'blue'}">${isOverdue(x) ? 'просрочено · ' : ''}${esc(fmtDate(x.due))}</span>
            </div></div>`).join('') : '<div class="empty">Открытых задач нет</div>'}
        </div>
        <div class="card"><h2>Моя неделя</h2>
          <table><tbody>
          ${WEEKDAYS.map((wd, i) => { const d = addDays(weekStart(t), i); const s = shiftFor(u.id, d); return `
            <tr class="${d === t ? 'today-col' : ''}"><td style="width:90px"><b>${wd}</b> <span class="muted small">${esc(fmtDate(d))}</span></td>
            <td><span class="shift ${s}" style="display:inline-block;padding:3px 10px">${esc(SHIFT_SHORT[s])}</span></td></tr>`; }).join('')}
          </tbody></table>
        </div>
        <div class="card"><h2>Мои заявки</h2>
          ${myReqs.length ? myReqs.map((r) => `
            <div class="list-item"><div style="display:flex;justify-content:space-between;gap:8px">
              <span>${esc(REQ_TYPE[r.type])}: ${esc(fmtDate(r.from))}${r.to !== r.from ? ' – ' + esc(fmtDate(r.to)) : ''}</span>
              <span class="tag ${REQ_STATUS[r.status][1]}">${REQ_STATUS[r.status][0]}</span></div></div>`).join('') : '<div class="empty">Заявок пока нет</div>'}
          <div style="margin-top:10px"><a href="#/requests">Подать заявку →</a></div>
        </div>
        <div class="card"><h2>Объявления</h2>
          ${db.news.map((n) => `<div class="list-item"><b>${esc(n.title)}</b> <span class="muted small">${esc(fmtDate(n.date))}</span><div class="small">${esc(n.text)}</div></div>`).join('')}
          ${isManager(u) ? '<div style="margin-top:10px"><button class="btn sm" id="add-news">Добавить объявление</button></div>' : ''}
        </div>
      </div>`);

    const addNews = app.querySelector('#add-news');
    if (addNews) addNews.addEventListener('click', () => modal(`
      <h2>Новое объявление</h2>
      <form id="f"><div class="field"><label>Заголовок</label><input name="title" required></div>
      <div class="field"><label>Текст</label><textarea name="text" required></textarea></div>
      <div class="btn-row"><button class="btn primary">Опубликовать</button><button type="button" class="btn" data-close>Отмена</button></div></form>`,
    (m, close) => m.querySelector('#f').addEventListener('submit', (e) => {
      e.preventDefault(); const f = new FormData(e.target);
      db.news.unshift({ id: uid(), date: today(), title: f.get('title').trim(), text: f.get('text').trim() });
      save(); close(); toast('Объявление опубликовано'); route();
    })));
  }

  // ---------- План работы (задачи) ----------
  const taskState = { userId: null, priority: 'all', q: '' };

  function taskForm(u, task, presetAssignee) {
    const assignees = isManager(u) ? [u, ...teamOf(u)] : [u];
    const t = task || { title: '', description: '', priority: 'medium', status: 'todo', due: addDays(today(), 3), assigneeId: presetAssignee || u.id };
    return `
      <h2>${task ? 'Редактировать задачу' : 'Новая задача'}</h2>
      <form id="f">
        <div class="field"><label>Название</label><input name="title" required value="${esc(t.title)}"></div>
        <div class="field"><label>Описание</label><textarea name="description">${esc(t.description)}</textarea></div>
        <div class="form-grid">
          <div class="field"><label>Исполнитель</label><select name="assigneeId" ${task && task.createdBy !== u.id && !isManager(u) ? 'disabled' : ''}>
            ${assignees.map((a) => `<option value="${a.id}" ${a.id === t.assigneeId ? 'selected' : ''}>${esc(shortName(a.name))}</option>`).join('')}</select></div>
          <div class="field"><label>Срок</label><input type="date" name="due" value="${esc(t.due)}"></div>
          <div class="field"><label>Приоритет</label><select name="priority">
            ${Object.entries(PRIORITY).map(([k, [l]]) => `<option value="${k}" ${k === t.priority ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="field"><label>Статус</label><select name="status">
            ${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${k === t.status ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        </div>
        <div class="btn-row"><button class="btn primary">Сохранить</button><button type="button" class="btn" data-close>Отмена</button>
        ${task ? '<button type="button" class="btn danger" id="del" style="margin-left:auto">Удалить</button>' : ''}</div>
      </form>`;
  }

  function openTaskModal(u, task, presetAssignee) {
    modal(taskForm(u, task, presetAssignee), (m, close) => {
      m.querySelector('#f').addEventListener('submit', (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        const data = {
          title: f.get('title').trim(), description: f.get('description').trim(),
          priority: f.get('priority'), status: f.get('status'), due: f.get('due'),
          assigneeId: f.get('assigneeId') || (task ? task.assigneeId : u.id),
        };
        if (task) Object.assign(task, data);
        else db.tasks.push({ id: uid(), createdBy: u.id, ...data });
        save(); close(); toast(task ? 'Задача обновлена' : 'Задача добавлена'); route();
      });
      const del = m.querySelector('#del');
      if (del) del.addEventListener('click', () => {
        if (!confirm('Удалить задачу?')) return;
        db.tasks = db.tasks.filter((x) => x.id !== task.id);
        save(); close(); toast('Задача удалена'); route();
      });
    });
  }

  function viewTasks(u) {
    const team = isManager(u) ? [u, ...teamOf(u)] : [u];
    if (!team.some((x) => x.id === taskState.userId)) taskState.userId = u.id;
    const owner = userById(taskState.userId);
    const q = taskState.q.toLowerCase();
    const list = db.tasks.filter((t) => t.assigneeId === owner.id &&
      (taskState.priority === 'all' || t.priority === taskState.priority) &&
      (!q || t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q)))
      .sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
    const canEdit = (t) => isManager(u) || t.assigneeId === u.id;
    const order = ['todo', 'progress', 'done'];

    const card = (t) => {
      const i = order.indexOf(t.status);
      return `<div class="task ${isOverdue(t) ? 'overdue' : ''}">
        <div class="title">${esc(t.title)}</div>
        ${t.description ? `<div class="small muted">${esc(t.description)}</div>` : ''}
        <div class="meta"><span class="tag ${PRIORITY[t.priority][1]}">${PRIORITY[t.priority][0]}</span>
          <span class="tag ${isOverdue(t) ? 'red' : ''}">до ${esc(fmtDate(t.due))}</span>
          ${t.createdBy !== t.assigneeId ? `<span class="muted">от ${esc(shortName(userById(t.createdBy)?.name || '—'))}</span>` : ''}</div>
        ${canEdit(t) ? `<div class="btn-row">
          ${i > 0 ? `<button class="btn sm" data-move="${t.id}" data-to="${order[i - 1]}">←</button>` : ''}
          ${i < 2 ? `<button class="btn sm" data-move="${t.id}" data-to="${order[i + 1]}">${i === 0 ? 'Взять в работу' : 'Выполнено'} →</button>` : ''}
          <button class="btn sm" data-edit="${t.id}" style="margin-left:auto">Изменить</button></div>` : ''}
      </div>`;
    };

    shell(u, 'tasks', `
      <div class="topbar"><h1>${owner.id === u.id ? 'Мой план работы' : 'План работы: ' + esc(shortName(owner.name))}</h1>
        <button class="btn primary" id="add-task">+ Новая задача</button></div>
      <div class="card"><div class="form-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
        ${isManager(u) ? `<div><label>Сотрудник</label><select id="f-user">
          ${team.map((x) => `<option value="${x.id}" ${x.id === owner.id ? 'selected' : ''}>${esc(shortName(x.name))}${x.id === u.id ? ' (я)' : ''}</option>`).join('')}</select></div>` : ''}
        <div><label>Приоритет</label><select id="f-pr"><option value="all">Все</option>
          ${Object.entries(PRIORITY).map(([k, [l]]) => `<option value="${k}" ${k === taskState.priority ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div><label>Поиск</label><input id="f-q" placeholder="Название или описание" value="${esc(taskState.q)}"></div>
      </div></div>
      <div class="board">
        ${order.map((s) => { const col = list.filter((t) => t.status === s); return `
          <div class="column"><h3>${STATUS[s]} <span class="muted">${col.length}</span></h3>
          ${col.map(card).join('') || '<div class="empty">Нет задач</div>'}</div>`; }).join('')}
      </div>`);

    app.querySelector('#add-task').addEventListener('click', () => openTaskModal(u, null, owner.id));
    const fu = app.querySelector('#f-user');
    if (fu) fu.addEventListener('change', (e) => { taskState.userId = e.target.value; route(); });
    app.querySelector('#f-pr').addEventListener('change', (e) => { taskState.priority = e.target.value; route(); });
    const fq = app.querySelector('#f-q');
    fq.addEventListener('change', (e) => { taskState.q = e.target.value.trim(); route(); });
    fq.addEventListener('keydown', (e) => { if (e.key === 'Enter') { taskState.q = e.target.value.trim(); route(); } });
    app.querySelectorAll('[data-move]').forEach((b) => b.addEventListener('click', () => {
      const t = db.tasks.find((x) => x.id === b.dataset.move); t.status = b.dataset.to; save(); route();
    }));
    app.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
      openTaskModal(u, db.tasks.find((x) => x.id === b.dataset.edit));
    }));
  }

  // ---------- График ----------
  let scheduleWeek = null;

  function viewSchedule(u) {
    if (!scheduleWeek) scheduleWeek = weekStart(today());
    const days = WEEKDAYS.map((_, i) => addDays(scheduleWeek, i));
    const people = isManager(u) ? [u, ...teamOf(u)] : [u];
    const editable = isManager(u);
    const t = today();
    const hours = (id) => days.reduce((s, d) => s + (['office', 'remote'].includes(shiftFor(id, d)) ? 8 : 0), 0);

    shell(u, 'schedule', `
      <div class="topbar"><h1>${editable ? 'График работы команды' : 'Мой график работы'}</h1>
        <div class="btn-row"><button class="btn" id="prev">← Пред.</button>
          <button class="btn" id="cur">Текущая неделя</button><button class="btn" id="next">След. →</button></div></div>
      <div class="card">
        <div class="muted" style="margin-bottom:10px">Неделя ${esc(fmtDate(days[0]))} – ${esc(fmtDate(days[6]))}
          ${editable ? ' · выберите тип дня в ячейке, чтобы изменить график' : ''}</div>
        <div class="table-wrap"><table class="schedule">
          <thead><tr><th>Сотрудник</th>${days.map((d, i) => `<th class="${d === t ? 'today-col' : ''}">${WEEKDAYS[i]}<br><span class="small">${esc(fmtDate(d))}</span></th>`).join('')}<th>Часы</th></tr></thead>
          <tbody>${people.map((p) => `<tr><td><b>${esc(shortName(p.name))}</b><div class="small muted">${esc(p.position)}</div></td>
            ${days.map((d) => { const s = shiftFor(p.id, d); return `<td class="${d === t ? 'today-col' : ''}">${editable
              ? `<select data-u="${p.id}" data-d="${d}" class="shift ${s}">${Object.keys(SHIFT_SHORT).map((k) => `<option value="${k}" ${k === s ? 'selected' : ''}>${SHIFT_SHORT[k]}</option>`).join('')}</select>`
              : `<span class="shift ${s}">${SHIFT_SHORT[s]}</span>`}</td>`; }).join('')}
            <td><b>${hours(p.id)}</b></td></tr>`).join('')}</tbody>
        </table></div>
      </div>
      <div class="card small muted">Рабочий день — 8 часов (9:00–18:00, обед 1 час). Одобренные заявки на отпуск и больничный автоматически отображаются в графике.</div>`);

    app.querySelector('#prev').addEventListener('click', () => { scheduleWeek = addDays(scheduleWeek, -7); route(); });
    app.querySelector('#next').addEventListener('click', () => { scheduleWeek = addDays(scheduleWeek, 7); route(); });
    app.querySelector('#cur').addEventListener('click', () => { scheduleWeek = weekStart(today()); route(); });
    app.querySelectorAll('select[data-u]').forEach((s) => s.addEventListener('change', () => {
      db.schedule[`${s.dataset.u}|${s.dataset.d}`] = s.value; save(); toast('График обновлён'); route();
    }));
  }

  // ---------- Заявки ----------
  function viewRequests(u) {
    const mine = db.requests.filter((r) => r.userId === u.id).sort((a, b) => b.created.localeCompare(a.created));
    const teamIds = isManager(u) ? teamOf(u).map((x) => x.id) : [];
    const incoming = db.requests.filter((r) => teamIds.includes(r.userId)).sort((a, b) =>
      (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || b.created.localeCompare(a.created));
    const period = (r) => `${fmtDate(r.from)}${r.to !== r.from ? ' – ' + fmtDate(r.to) : ''}`;
    const daysCount = (r) => Math.round((parseDate(r.to) - parseDate(r.from)) / 86400000) + 1;

    shell(u, 'requests', `
      <div class="topbar"><h1>Заявки</h1><button class="btn primary" id="new-req">+ Новая заявка</button></div>
      ${isManager(u) ? `<div class="card"><h2>Заявки команды на согласование</h2>
        ${incoming.length ? `<div class="table-wrap"><table><thead><tr><th>Сотрудник</th><th>Тип</th><th>Период</th><th>Комментарий</th><th>Статус</th><th></th></tr></thead><tbody>
          ${incoming.map((r) => `<tr><td>${esc(shortName(userById(r.userId).name))}</td><td>${REQ_TYPE[r.type]}</td>
            <td>${esc(period(r))} <span class="muted small">(${daysCount(r)} дн.)</span></td><td class="small">${esc(r.comment)}</td>
            <td><span class="tag ${REQ_STATUS[r.status][1]}">${REQ_STATUS[r.status][0]}</span></td>
            <td>${r.status === 'pending' ? `<div class="btn-row"><button class="btn sm primary" data-ok="${r.id}">Одобрить</button><button class="btn sm danger" data-no="${r.id}">Отклонить</button></div>` : ''}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="empty">Заявок от команды нет</div>'}</div>` : ''}
      <div class="card"><h2>Мои заявки</h2>
        ${mine.length ? `<div class="table-wrap"><table><thead><tr><th>Тип</th><th>Период</th><th>Комментарий</th><th>Подана</th><th>Статус</th><th></th></tr></thead><tbody>
          ${mine.map((r) => `<tr><td>${REQ_TYPE[r.type]}</td><td>${esc(period(r))} <span class="muted small">(${daysCount(r)} дн.)</span></td>
            <td class="small">${esc(r.comment)}</td><td>${esc(fmtDate(r.created))}</td>
            <td><span class="tag ${REQ_STATUS[r.status][1]}">${REQ_STATUS[r.status][0]}</span></td>
            <td>${r.status === 'pending' ? `<button class="btn sm danger" data-cancel="${r.id}">Отозвать</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="empty">Вы ещё не подавали заявок</div>'}</div>`);

    app.querySelector('#new-req').addEventListener('click', () => modal(`
      <h2>Новая заявка</h2>
      <form id="f">
        <div class="field"><label>Тип</label><select name="type">${Object.entries(REQ_TYPE).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
        <div class="form-grid">
          <div class="field"><label>С</label><input type="date" name="from" required value="${addDays(today(), 7)}"></div>
          <div class="field"><label>По</label><input type="date" name="to" required value="${addDays(today(), 7)}"></div>
        </div>
        <div class="field"><label>Комментарий</label><textarea name="comment"></textarea></div>
        <div class="error" id="err" hidden></div>
        <div class="btn-row"><button class="btn primary">Отправить</button><button type="button" class="btn" data-close>Отмена</button></div>
      </form>`, (m, close) => m.querySelector('#f').addEventListener('submit', (e) => {
      e.preventDefault(); const f = new FormData(e.target);
      if (f.get('to') < f.get('from')) { const er = m.querySelector('#err'); er.hidden = false; er.textContent = 'Дата окончания раньше даты начала'; return; }
      const autoOk = isManager(u) && !u.managerId;
      db.requests.push({ id: uid(), userId: u.id, type: f.get('type'), from: f.get('from'), to: f.get('to'),
        comment: f.get('comment').trim(), status: autoOk ? 'approved' : 'pending', created: today(), decidedBy: autoOk ? u.id : null });
      save(); close(); toast(autoOk ? 'Заявка оформлена' : 'Заявка отправлена руководителю'); route();
    })));

    const decide = (id, status) => { const r = db.requests.find((x) => x.id === id); r.status = status; r.decidedBy = u.id; save(); toast(status === 'approved' ? 'Заявка одобрена' : 'Заявка отклонена'); route(); };
    app.querySelectorAll('[data-ok]').forEach((b) => b.addEventListener('click', () => decide(b.dataset.ok, 'approved')));
    app.querySelectorAll('[data-no]').forEach((b) => b.addEventListener('click', () => decide(b.dataset.no, 'rejected')));
    app.querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', () => {
      if (!confirm('Отозвать заявку?')) return;
      db.requests = db.requests.filter((x) => x.id !== b.dataset.cancel); save(); route();
    }));
  }

  // ---------- Команда ----------
  function viewTeam(u) {
    if (!isManager(u)) { location.hash = '#/dashboard'; return; }
    const team = teamOf(u);
    const t = today();
    shell(u, 'team', `
      <div class="topbar"><h1>Моя команда</h1><span class="muted">${team.length} сотрудн.</span></div>
      <div class="card"><div class="table-wrap"><table>
        <thead><tr><th>Сотрудник</th><th>Сегодня</th><th>Задачи</th><th>Выполнение плана</th><th>Просрочено</th><th></th></tr></thead>
        <tbody>${team.map((p) => {
          const tasks = db.tasks.filter((x) => x.assigneeId === p.id);
          const done = tasks.filter((x) => x.status === 'done').length;
          const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
          const over = tasks.filter(isOverdue).length;
          const s = shiftFor(p.id, t);
          return `<tr><td><b>${esc(p.name)}</b><div class="small muted">${esc(p.position)} · ${esc(p.email)}</div></td>
            <td><span class="shift ${s}" style="display:inline-block;padding:3px 10px">${SHIFT_SHORT[s]}</span></td>
            <td>${done} / ${tasks.length}</td>
            <td style="min-width:140px"><div class="progress"><div style="width:${pct}%"></div></div><span class="small muted">${pct}%</span></td>
            <td>${over ? `<span class="tag red">${over}</span>` : '<span class="tag green">0</span>'}</td>
            <td><div class="btn-row"><button class="btn sm" data-plan="${p.id}">План</button><button class="btn sm primary" data-assign="${p.id}">Назначить задачу</button></div></td></tr>`;
        }).join('')}</tbody></table></div></div>`);
    app.querySelectorAll('[data-plan]').forEach((b) => b.addEventListener('click', () => { taskState.userId = b.dataset.plan; location.hash = '#/tasks'; }));
    app.querySelectorAll('[data-assign]').forEach((b) => b.addEventListener('click', () => openTaskModal(u, null, b.dataset.assign)));
  }

  // ---------- Профиль ----------
  function viewProfile(u) {
    const mgr = u.managerId ? userById(u.managerId) : null;
    shell(u, 'profile', `
      <div class="topbar"><h1>Профиль</h1></div>
      <div class="grid cols-2">
        <div class="card">
          <div style="display:flex;gap:16px;align-items:center;margin-bottom:16px">
            <div class="avatar">${esc(initials(u.name))}</div>
            <div><h2 style="margin:0">${esc(u.name)}</h2><div class="muted">${esc(u.position)}</div></div>
          </div>
          <table><tbody>
            <tr><td class="muted">Подразделение</td><td>${esc(u.department)}</td></tr>
            <tr><td class="muted">Руководитель</td><td>${mgr ? esc(mgr.name) : '—'}</td></tr>
            <tr><td class="muted">Дата приёма</td><td>${esc(parseDate(u.hired).toLocaleDateString('ru-RU'))}</td></tr>
            <tr><td class="muted">Роль в системе</td><td>${isManager(u) ? 'Руководитель' : 'Сотрудник'}</td></tr>
            <tr><td class="muted">Логин</td><td>${esc(u.login)}</td></tr>
          </tbody></table>
        </div>
        <div>
          <div class="card"><h2>Контактные данные</h2>
            <form id="contacts">
              <div class="field"><label>E-mail</label><input type="email" name="email" value="${esc(u.email)}" required></div>
              <div class="field"><label>Телефон</label><input name="phone" value="${esc(u.phone)}"></div>
              <button class="btn primary">Сохранить</button>
            </form></div>
          <div class="card"><h2>Смена пароля</h2>
            <form id="pw">
              <div class="field"><label>Текущий пароль</label><input type="password" name="old" required autocomplete="current-password"></div>
              <div class="field"><label>Новый пароль</label><input type="password" name="new" required minlength="4" autocomplete="new-password"></div>
              <div class="error" id="pw-err" hidden></div>
              <button class="btn">Изменить пароль</button>
            </form></div>
          <div class="card small muted">Сброс демо-данных: <button class="btn sm danger" id="reset">Сбросить</button></div>
        </div>
      </div>`);
    app.querySelector('#contacts').addEventListener('submit', (e) => {
      e.preventDefault(); const f = new FormData(e.target);
      u.email = f.get('email').trim(); u.phone = f.get('phone').trim(); save(); toast('Данные сохранены');
    });
    app.querySelector('#pw').addEventListener('submit', (e) => {
      e.preventDefault(); const f = new FormData(e.target); const err = app.querySelector('#pw-err');
      if (f.get('old') !== u.password) { err.hidden = false; err.textContent = 'Текущий пароль указан неверно'; return; }
      u.password = f.get('new'); save(); e.target.reset(); err.hidden = true; toast('Пароль изменён');
    });
    app.querySelector('#reset').addEventListener('click', () => {
      if (!confirm('Сбросить все данные к демонстрационным?')) return;
      db = seed(); save(); route(); toast('Данные сброшены');
    });
  }

  // ---------- Маршрутизация ----------
  const routes = { dashboard: viewDashboard, tasks: viewTasks, schedule: viewSchedule, requests: viewRequests, team: viewTeam, profile: viewProfile };

  function route() {
    const u = currentUser();
    if (!u) return renderLogin();
    const name = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('/')[0];
    (routes[name] || viewDashboard)(u);
    window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', route);
  route();
})();
