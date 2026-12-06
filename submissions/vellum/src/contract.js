// The API's router and validator, from Muffin Top's engine.
//
// contract/library.graphql is rendered in process — the same engine the CLI
// uses — so the server never depends on a checked-in artifact that could drift
// from the schema. The engine returns the REST document and the design it was
// rendered from; routing and validation read the document, and the design adds
// what only the notation says, such as the error codes each method declares.
//
// `npm run contract` still writes contract/openapi.json for clients and for the
// conformance tests. Nothing here reads that file.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEngine } from '@muffin-top/engine';

const HERE = dirname(fileURLToPath(import.meta.url));
const SDL = readFileSync(join(HERE, '..', 'contract', 'library.graphql'), 'utf8');

const rendered = createEngine().render(SDL, 'rest', { format: 'json' });
if (rendered.isErr()) {
  // A schema the engine rejects means the server cannot describe itself, so it
  // must not start.
  const problems = rendered.error.problems ?? [];
  throw new Error(`contract/library.graphql does not render as REST:${
    problems.map((p) => `\n  ${p.message}`).join('')}`);
}

const { files, design } = rendered.value;
const document = JSON.parse(files[0].content);

export const api = document.info;

// ---------------------------------------------------------------------------
// Schema resolution. The document uses $ref for models, oneOf for enums, and
// allOf for narrowed problem types. Resolving once at load keeps the request
// path cheap.

const resolve = (schema) => {
  if (!schema || typeof schema !== 'object') return schema;
  if (schema.$ref) {
    // "#/components/schemas/Genre" → document.components.schemas.Genre
    const path = schema.$ref.replace(/^#\//, '').split('/');
    let node = document;
    for (const key of path) node = node?.[key];
    return resolve(node);
  }
  return schema;
};

// An enum is rendered as oneOf of consts, which is how the generator writes a
// GraphQL enum. Reading it from the document keeps the allowed values in one
// place: the schema that declared them.
function enumValues(schema) {
  const resolved = resolve(schema);
  if (!resolved) return null;
  if (Array.isArray(resolved.enum)) return resolved.enum;
  if (Array.isArray(resolved.oneOf) && resolved.oneOf.every((s) => s.const !== undefined)) {
    return resolved.oneOf.map((s) => s.const);
  }
  return null;
}

export class Invalid extends Error {}

// Validates a value against a schema fragment and returns it as its declared
// type. Only the keywords the notation emits are handled, which is all a
// contract from it can contain.
export function check(schema, value, field) {
  const resolved = resolve(schema);
  if (!resolved || value === undefined || value === null) return undefined;

  const values = enumValues(resolved);
  if (values) {
    if (!values.includes(value)) throw new Invalid(`${field} must be one of ${values.join(', ')}.`);
    return value;
  }

  switch (resolved.type) {
    case 'integer': {
      const n = typeof value === 'number' ? value : Number(value);
      if (!Number.isInteger(n)) throw new Invalid(`${field} must be a whole number.`);
      if (resolved.minimum !== undefined && n < resolved.minimum) {
        throw new Invalid(`${field} must be at least ${resolved.minimum}.`);
      }
      if (resolved.maximum !== undefined && n > resolved.maximum) {
        throw new Invalid(`${field} must be at most ${resolved.maximum}.`);
      }
      return n;
    }
    case 'number': {
      const n = Number(value);
      if (!Number.isFinite(n)) throw new Invalid(`${field} must be a number.`);
      return n;
    }
    case 'boolean': {
      if (typeof value === 'boolean') return value;
      if (value === 'true' || value === 'false') return value === 'true';
      throw new Invalid(`${field} must be true or false.`);
    }
    case 'array': {
      const list = Array.isArray(value) ? value : String(value).split(',');
      return list.map((item, i) => check(resolved.items, item, `${field}[${i}]`));
    }
    case 'object': {
      if (typeof value !== 'object' || Array.isArray(value)) {
        throw new Invalid(`${field} must be an object.`);
      }
      const out = {};
      for (const [key, sub] of Object.entries(resolved.properties ?? {})) {
        if (key in value) {
          const checked = check(sub, value[key], `${field}.${key}`);
          if (checked !== undefined) out[key] = checked;
        }
      }
      for (const key of resolved.required ?? []) {
        if (out[key] === undefined) throw new Invalid(`${field}.${key} is required.`);
      }
      return out;
    }
    case 'string':
    default: {
      const text = String(value);
      const { pattern, minLength, maxLength, format } = resolved;
      if (pattern && !new RegExp(pattern).test(text)) {
        throw new Invalid(`${field} is not in the documented format.`);
      }
      if (minLength !== undefined && text.length < minLength) {
        throw new Invalid(`${field} must be at least ${minLength} characters.`);
      }
      if (maxLength !== undefined && text.length > maxLength) {
        throw new Invalid(`${field} must be at most ${maxLength} characters.`);
      }
      if (format === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) {
        throw new Invalid(`${field} must be an email address.`);
      }
      return text;
    }
  }
}

// ---------------------------------------------------------------------------
// The errors each method declares, from the design. A handler that returns a
// code its operation does not declare is a bug the server can catch rather than
// send, since the document has no response for it.
const DECLARED = new Map(design.api.resources.flatMap(
  (resource) => resource.methods.map((method) => [method.name, new Set(method.errors ?? [])]),
));

// ---------------------------------------------------------------------------
// Routing table, built from the document: every operation, the path pattern it
// lives at, and its parameters.

const SEGMENTS = (path) => path.split('/').filter(Boolean);

export const operations = new Map();

for (const [path, methods] of Object.entries(document.paths)) {
  for (const [method, op] of Object.entries(methods)) {
    const parameters = op.parameters ?? [];
    operations.set(op.operationId, {
      id: op.operationId,
      method: method.toUpperCase(),
      path,
      segments: SEGMENTS(path),
      pathParams: parameters.filter((p) => p.in === 'path'),
      queryParams: parameters.filter((p) => p.in === 'query'),
      // A body is declared either as JSON or as a merge patch; both name a
      // schema, and that schema is what the request is checked against.
      body: op.requestBody
        ? resolve(Object.values(op.requestBody.content ?? {})[0]?.schema)
        : null,
      errors: DECLARED.get(op.operationId) ?? new Set(),
    });
  }
}

// Finds the operation a request names.
//
// A literal segment is more specific than a path parameter, so operations are
// tried with their literal segments first: GET /books/search is the search
// operation, not a book whose id is "search". Without this the document's own
// two paths would shadow each other.
const specificity = (op) => op.segments.filter((s) => !s.startsWith('{')).length;
const ordered = [...operations.values()].sort((a, b) => specificity(b) - specificity(a));

export function match(method, pathname) {
  let parts;
  try {
    parts = SEGMENTS(pathname).map((p) => decodeURIComponent(p));
  } catch {
    return null;
  }
  for (const op of ordered) {
    if (op.method !== method || op.segments.length !== parts.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < parts.length; i += 1) {
      const pattern = op.segments[i];
      const named = /^\{(.+)\}$/.exec(pattern);
      if (named) params[named[1]] = parts[i];
      else if (pattern !== parts[i]) { ok = false; break; }
    }
    if (ok) return { op, params };
  }
  return null;
}

// Validates a request against its operation: path parameters, query
// parameters, and the body. Returns the values as their declared types.
export function validate(op, { params, query, body }) {
  const path = {};
  for (const p of op.pathParams) path[p.name] = check(p.schema, params[p.name], p.name);
  if (op.pathParams.some((p) => path[p.name] === undefined)) {
    throw new Invalid('A path parameter is missing.');
  }

  const args = {};
  const raw = Object.fromEntries(query);
  for (const p of op.queryParams) {
    const value = check(p.schema, raw[p.name], p.name);
    if (value !== undefined) args[p.name] = value;
  }
  for (const p of op.queryParams) {
    if (p.required && args[p.name] === undefined) throw new Invalid(`${p.name} is required.`);
  }

  const input = op.body ? check(op.body, body ?? {}, 'body') : null;
  return { path, args, input };
}
