// Описание сущностей CRM: поля для валидации, SQL для выборок, поиск, фильтры, сортировки.

export const CONTACT_STATUSES = ['lead', 'client', 'partner', 'inactive'];
export const TASK_PRIORITIES = ['low', 'normal', 'high'];
export const ACTIVITY_TYPES = ['note', 'call', 'email', 'meeting'];

const CONTACT_NAME = "TRIM(ct.first_name || ' ' || COALESCE(ct.last_name, ''))";

export const resources = {
  companies: {
    table: 'companies',
    label: 'Компания',
    fields: {
      name: { type: 'string', required: true, max: 200 },
      industry: { type: 'string', max: 100 },
      website: { type: 'string', max: 255 },
      phone: { type: 'string', max: 50 },
      email: { type: 'email' },
      address: { type: 'string', max: 500 },
      notes: { type: 'text' },
      owner_id: { type: 'ref', table: 'users' },
    },
    select: `
      SELECT c.*, u.name AS owner_name,
        (SELECT COUNT(*) FROM contacts WHERE company_id = c.id) AS contacts_count,
        (SELECT COUNT(*) FROM deals d JOIN stages s ON s.id = d.stage_id
           WHERE d.company_id = c.id AND s.kind = 'open') AS open_deals
      FROM companies c LEFT JOIN users u ON u.id = c.owner_id`,
    alias: 'c',
    search: ['c.name', 'c.industry', 'c.email', 'c.phone', 'c.website'],
    filters: { owner_id: 'c.owner_id' },
    sorts: { name: 'c.name', created_at: 'c.created_at', updated_at: 'c.updated_at' },
    defaultSort: 'name',
  },

  contacts: {
    table: 'contacts',
    label: 'Контакт',
    fields: {
      first_name: { type: 'string', required: true, max: 100 },
      last_name: { type: 'string', max: 100 },
      email: { type: 'email' },
      phone: { type: 'string', max: 50 },
      position: { type: 'string', max: 150 },
      company_id: { type: 'ref', table: 'companies' },
      status: { type: 'enum', values: CONTACT_STATUSES },
      source: { type: 'string', max: 100 },
      notes: { type: 'text' },
      owner_id: { type: 'ref', table: 'users' },
    },
    select: `
      SELECT ct.*, ${CONTACT_NAME} AS full_name, co.name AS company_name, u.name AS owner_name
      FROM contacts ct
      LEFT JOIN companies co ON co.id = ct.company_id
      LEFT JOIN users u ON u.id = ct.owner_id`,
    alias: 'ct',
    search: ['ct.first_name', 'ct.last_name', 'ct.email', 'ct.phone', 'co.name', CONTACT_NAME],
    filters: { owner_id: 'ct.owner_id', company_id: 'ct.company_id', status: 'ct.status' },
    sorts: { name: 'ct.first_name', created_at: 'ct.created_at', updated_at: 'ct.updated_at', company: 'co.name' },
    defaultSort: 'created_at',
    defaultOrder: 'desc',
  },

  deals: {
    table: 'deals',
    label: 'Сделка',
    fields: {
      title: { type: 'string', required: true, max: 200 },
      amount: { type: 'number', min: 0 },
      stage_id: { type: 'ref', table: 'stages' },
      contact_id: { type: 'ref', table: 'contacts' },
      company_id: { type: 'ref', table: 'companies' },
      owner_id: { type: 'ref', table: 'users' },
      expected_close: { type: 'date' },
      notes: { type: 'text' },
    },
    select: `
      SELECT d.*, s.name AS stage_name, s.kind AS stage_kind, s.probability,
        ${CONTACT_NAME} AS contact_name, co.name AS company_name, u.name AS owner_name
      FROM deals d
      JOIN stages s ON s.id = d.stage_id
      LEFT JOIN contacts ct ON ct.id = d.contact_id
      LEFT JOIN companies co ON co.id = d.company_id
      LEFT JOIN users u ON u.id = d.owner_id`,
    alias: 'd',
    search: ['d.title', 'co.name', CONTACT_NAME],
    filters: {
      owner_id: 'd.owner_id', stage_id: 'd.stage_id', company_id: 'd.company_id',
      contact_id: 'd.contact_id', status: 's.kind',
    },
    sorts: {
      title: 'd.title', amount: 'd.amount', expected_close: 'd.expected_close',
      created_at: 'd.created_at', updated_at: 'd.updated_at', stage: 's.position',
    },
    defaultSort: 'created_at',
    defaultOrder: 'desc',
    maxLimit: 1000,
  },

  tasks: {
    table: 'tasks',
    label: 'Задача',
    fields: {
      title: { type: 'string', required: true, max: 200 },
      description: { type: 'text' },
      due_date: { type: 'date' },
      priority: { type: 'enum', values: TASK_PRIORITIES },
      done: { type: 'bool' },
      owner_id: { type: 'ref', table: 'users' },
      contact_id: { type: 'ref', table: 'contacts' },
      company_id: { type: 'ref', table: 'companies' },
      deal_id: { type: 'ref', table: 'deals' },
    },
    select: `
      SELECT t.*, u.name AS owner_name, ${CONTACT_NAME} AS contact_name,
        co.name AS company_name, d.title AS deal_title
      FROM tasks t
      LEFT JOIN users u ON u.id = t.owner_id
      LEFT JOIN contacts ct ON ct.id = t.contact_id
      LEFT JOIN companies co ON co.id = t.company_id
      LEFT JOIN deals d ON d.id = t.deal_id`,
    alias: 't',
    search: ['t.title', 't.description'],
    filters: {
      owner_id: 't.owner_id', done: 't.done', contact_id: 't.contact_id',
      company_id: 't.company_id', deal_id: 't.deal_id', priority: 't.priority',
    },
    sorts: {
      due_date: "COALESCE(t.due_date, '9999-12-31')", created_at: 't.created_at',
      priority: "CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END",
    },
    defaultSort: 'due_date',
  },

  activities: {
    table: 'activities',
    label: 'Активность',
    fields: {
      type: { type: 'enum', values: ACTIVITY_TYPES, required: true },
      body: { type: 'text', required: true, max: 5000 },
      contact_id: { type: 'ref', table: 'contacts' },
      company_id: { type: 'ref', table: 'companies' },
      deal_id: { type: 'ref', table: 'deals' },
    },
    select: `
      SELECT a.*, u.name AS user_name, ${CONTACT_NAME} AS contact_name,
        co.name AS company_name, d.title AS deal_title
      FROM activities a
      LEFT JOIN users u ON u.id = a.user_id
      LEFT JOIN contacts ct ON ct.id = a.contact_id
      LEFT JOIN companies co ON co.id = a.company_id
      LEFT JOIN deals d ON d.id = a.deal_id`,
    alias: 'a',
    search: ['a.body'],
    filters: { contact_id: 'a.contact_id', company_id: 'a.company_id', deal_id: 'a.deal_id', user_id: 'a.user_id', type: 'a.type' },
    sorts: { created_at: 'a.created_at' },
    defaultSort: 'created_at',
    defaultOrder: 'desc',
    ownerField: 'user_id',
  },
};
