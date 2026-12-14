// Наполняет БД демонстрационными данными: npm run seed
import { openDb, tx } from './db.js';
import { ensureAdmin } from './app.js';
import { hashPassword } from './auth.js';

const DB_FILE = process.env.DB_FILE || 'data/crm.db';
const db = openDb(DB_FILE);
ensureAdmin(db);

if (db.prepare('SELECT COUNT(*) AS n FROM companies').get().n > 0) {
  console.log('В базе уже есть данные — демо-наполнение пропущено.');
  process.exit(0);
}

const day = (offset) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
const ts = (offset) => new Date(Date.now() + offset * 864e5).toISOString().replace('T', ' ').slice(0, 19);
const pick = (arr, i) => arr[i % arr.length];

tx(db, () => {
  const admin = db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").get().id;
  const insUser = db.prepare("INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, 'manager')");
  const managers = [
    ['anna@crm.local', 'Анна Смирнова'],
    ['ivan@crm.local', 'Иван Петров'],
  ].map(([e, n]) => Number(insUser.run(e, n, hashPassword('manager123')).lastInsertRowid));
  const owners = [admin, ...managers];

  const companies = [
    ['ООО «Альфа Логистик»', 'Логистика', 'alfa-log.ru', 'Москва, ул. Складская, 4'],
    ['АО «ТехноСтрой»', 'Строительство', 'tehnostroy.ru', 'Санкт-Петербург, пр. Невский, 100'],
    ['ИП Кузнецов', 'Розница', null, 'Казань, ул. Баумана, 12'],
    ['ООО «ДатаСофт»', 'IT', 'datasoft.io', 'Новосибирск, Академгородок'],
    ['ООО «Зелёный сад»', 'Агро', 'greengarden.ru', 'Краснодар, ул. Северная, 7'],
    ['ООО «МедЛайн»', 'Медицина', 'medline.ru', 'Екатеринбург, ул. Ленина, 50'],
  ];
  const insCo = db.prepare(`INSERT INTO companies (name, industry, website, phone, email, address, owner_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const coIds = companies.map(([name, ind, web, addr], i) => Number(insCo.run(
    name, ind, web, `+7 (495) 100-${String(10 + i).padStart(2, '0')}-00`, web ? `info@${web}` : null, addr,
    pick(owners, i), ts(-60 + i * 5)).lastInsertRowid));

  const people = [
    ['Алексей', 'Иванов', 'Генеральный директор'], ['Мария', 'Соколова', 'Закупщик'],
    ['Дмитрий', 'Кузнецов', 'Владелец'], ['Елена', 'Попова', 'CTO'],
    ['Сергей', 'Васильев', 'Агроном'], ['Ольга', 'Новикова', 'Главврач'],
    ['Павел', 'Морозов', 'Финансовый директор'], ['Наталья', 'Волкова', 'Менеджер по закупкам'],
    ['Андрей', 'Лебедев', null], ['Татьяна', 'Козлова', 'Маркетолог'],
  ];
  const statuses = ['client', 'lead', 'client', 'partner', 'lead', 'client', 'lead', 'lead', 'lead', 'inactive'];
  const sources = ['Сайт', 'Рекомендация', 'Выставка', 'Холодный звонок', 'Реклама'];
  const insCt = db.prepare(`INSERT INTO contacts (first_name, last_name, email, phone, position, company_id, status, source, owner_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const translit = { Алексей: 'alexey', Мария: 'maria', Дмитрий: 'dmitry', Елена: 'elena', Сергей: 'sergey', Ольга: 'olga', Павел: 'pavel', Наталья: 'natalia', Андрей: 'andrey', Татьяна: 'tatiana' };
  const ctIds = people.map(([f, l, pos], i) => Number(insCt.run(
    f, l, `${translit[f]}@example.com`, `+7 (900) 555-${String(10 + i).padStart(2, '0')}-${String(20 + i)}`,
    pos, i < 8 ? coIds[i % coIds.length] : null, statuses[i], pick(sources, i), pick(owners, i), ts(-50 + i * 4),
  ).lastInsertRowid));

  const stages = db.prepare('SELECT id, kind FROM stages ORDER BY position').all();
  const deals = [
    ['Поставка складского оборудования', 1250000, 0], ['Строительство ангара', 8400000, 3],
    ['Оснащение магазина', 320000, 4], ['Внедрение CRM-модуля', 960000, 2],
    ['Система капельного полива', 540000, 1], ['Лабораторное оборудование', 2100000, 3],
    ['Годовое обслуживание', 450000, 4], ['Расширение склада', 3100000, 5],
    ['Пилотный проект', 180000, 4], ['Аудит инфраструктуры', 270000, 0],
    ['Тепличный комплекс', 4700000, 2], ['Поставка расходников', 95000, 4],
  ];
  const insDeal = db.prepare(`INSERT INTO deals (title, amount, stage_id, contact_id, company_id, owner_id, expected_close, closed_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insAct = db.prepare('INSERT INTO activities (type, body, user_id, contact_id, company_id, deal_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const dealIds = deals.map(([title, amount, si], i) => {
    const ct = ctIds[i % 8];
    const co = coIds[i % coIds.length];
    const stage = stages[si];
    const closed = stage.kind === 'open' ? null : ts(-((i * 7) % 40));
    const id = Number(insDeal.run(title, amount, stage.id, ct, co, pick(owners, i), day(10 + i * 6), closed, ts(-90 + i * 6)).lastInsertRowid);
    insAct.run('system', `Создана сделка «${title}»`, pick(owners, i), ct, null, id, ts(-90 + i * 6));
    return id;
  });

  const notes = [
    ['call', 'Обсудили объём поставки, клиент ждёт КП до пятницы.'],
    ['email', 'Отправлено коммерческое предложение и презентация.'],
    ['meeting', 'Встреча в офисе клиента: показали демо, есть интерес у руководства.'],
    ['note', 'Бюджет согласуют в следующем квартале.'],
    ['call', 'Клиент попросил скидку 5% при годовом контракте.'],
  ];
  notes.forEach(([type, body], i) => insAct.run(type, body, pick(owners, i), ctIds[i], coIds[i % coIds.length], dealIds[i], ts(-10 + i)));

  const insTask = db.prepare(`INSERT INTO tasks (title, due_date, priority, done, owner_id, contact_id, deal_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  [
    ['Позвонить по КП', -2, 'high', 0], ['Подготовить договор', 0, 'high', 0],
    ['Отправить презентацию', 1, 'normal', 0], ['Согласовать скидку с руководством', 3, 'normal', 0],
    ['Назначить встречу', 7, 'low', 0], ['Выставить счёт', -5, 'normal', 1],
    ['Уточнить реквизиты', 2, 'low', 0], ['Подготовить демо', 5, 'high', 0],
  ].forEach(([title, d, pr, done], i) =>
    insTask.run(title, day(d), pr, done, pick(owners, i), ctIds[i], dealIds[i], ts(-7)));
});

console.log('Демо-данные добавлены. Менеджеры: anna@crm.local, ivan@crm.local (пароль manager123).');
