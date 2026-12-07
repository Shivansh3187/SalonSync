const { z } = require('zod');
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function ensure(condition, status, message) {
  if (!condition) throw new HttpError(status, message);
}
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid identifier');
const name = z.string().trim().min(2).max(80);
const email = z
  .email()
  .max(254)
  .transform((s) => s.toLowerCase());
const password = z
  .string()
  .min(10)
  .max(72)
  .refine((s) => Buffer.byteLength(s) <= 72, 'Password exceeds 72 bytes');
const date = z.iso.date();
function parse(schema, input) {
  return schema.parse(input);
}
function paging(q) {
  return z
    .object({
      page: z.coerce.number().int().min(1).max(100000).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(12),
    })
    .parse(q);
}
async function list(Model, filter, q, { sort = { createdAt: -1 }, populate = [] } = {}) {
  const { page, limit } = paging(q);
  const [items, total] = await Promise.all([
    Model.find(filter)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .populate(populate)
      .lean(),
    Model.countDocuments(filter),
  ]);
  return { items, total, page, limit };
}
function search(term) {
  const text = z
    .string()
    .max(100)
    .parse(term ?? '');
  return { $regex: text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
}
function log(kind, data = {}) {
  console.log(JSON.stringify({ at: new Date().toISOString(), kind, ...data }));
}
module.exports = {
  z,
  ensure,
  objectId,
  name,
  email,
  password,
  date,
  parse,
  paging,
  list,
  search,
  log,
};
