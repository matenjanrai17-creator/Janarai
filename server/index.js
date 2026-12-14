import { openDb } from './db.js';
import { createApp, ensureAdmin } from './app.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DB_FILE = process.env.DB_FILE || 'data/crm.db';

const db = openDb(DB_FILE);
const created = ensureAdmin(db);
if (created) {
  console.log(`Создан администратор: ${created.email} / ${created.password}`);
  console.log('Смените пароль после первого входа (Профиль → Сменить пароль).');
}
db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(new Date().toISOString());

const server = createApp(db);
server.listen(PORT, HOST, () => console.log(`Janarai CRM: http://localhost:${PORT}  (БД: ${DB_FILE})`));

const shutdown = () => { server.close(() => { db.close(); process.exit(0); }); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
