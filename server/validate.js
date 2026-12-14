export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Validate input against a field schema.
 * Field spec: { type: 'string'|'text'|'email'|'number'|'int'|'bool'|'date'|'enum'|'ref', required, max, values, table, min }
 * partial=true — validate only provided keys (PATCH).
 * Returns a clean object with only known keys. Empty strings become null.
 */
export function validate(db, schema, input, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Ожидался JSON-объект');
  const out = {};
  const errors = {};
  for (const [key, spec] of Object.entries(schema)) {
    const has = Object.prototype.hasOwnProperty.call(input, key);
    if (!has) {
      if (!partial && spec.required) errors[key] = 'Обязательное поле';
      continue;
    }
    let v = input[key];
    if (typeof v === 'string') v = v.trim();
    if (v === '' || v === undefined) v = null;
    if (v === null) {
      if (spec.required) errors[key] = 'Обязательное поле';
      else out[key] = spec.type === 'bool' ? 0 : null;
      continue;
    }
    const err = check(db, spec, v);
    if (typeof err === 'string') errors[key] = err;
    else out[key] = err.value;
  }
  if (Object.keys(errors).length) throw new HttpError(422, 'Ошибка валидации', errors);
  return out;
}

function check(db, spec, v) {
  switch (spec.type) {
    case 'string':
    case 'text': {
      if (typeof v !== 'string' && typeof v !== 'number') return 'Ожидалась строка';
      const s = String(v);
      const max = spec.max ?? (spec.type === 'text' ? 10000 : 255);
      if (s.length > max) return `Не длиннее ${max} символов`;
      return { value: s };
    }
    case 'email':
      if (typeof v !== 'string' || !EMAIL_RE.test(v) || v.length > 255) return 'Некорректный email';
      return { value: v.toLowerCase() };
    case 'number': {
      const n = Number(v);
      if (!Number.isFinite(n)) return 'Ожидалось число';
      if (spec.min !== undefined && n < spec.min) return `Не меньше ${spec.min}`;
      return { value: n };
    }
    case 'int': {
      const n = Number(v);
      if (!Number.isInteger(n)) return 'Ожидалось целое число';
      return { value: n };
    }
    case 'bool':
      return { value: v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0 };
    case 'date':
      if (typeof v !== 'string' || !DATE_RE.test(v) || Number.isNaN(Date.parse(v))) return 'Дата в формате ГГГГ-ММ-ДД';
      return { value: v };
    case 'enum':
      if (!spec.values.includes(v)) return `Допустимо: ${spec.values.join(', ')}`;
      return { value: v };
    case 'ref': {
      const id = Number(v);
      if (!Number.isInteger(id)) return 'Некорректная ссылка';
      const row = db.prepare(`SELECT 1 FROM ${spec.table} WHERE id = ?`).get(id);
      if (!row) return 'Запись не найдена';
      return { value: id };
    }
    default:
      throw new Error(`Unknown type ${spec.type}`);
  }
}

/** Явный ответ обработчика: статус, cookie, сырое тело и заголовки. */
export class Reply {
  constructor({ status = 200, body = null, cookie = null, raw, headers } = {}) {
    Object.assign(this, { status, body, cookie, raw, headers });
  }
}
