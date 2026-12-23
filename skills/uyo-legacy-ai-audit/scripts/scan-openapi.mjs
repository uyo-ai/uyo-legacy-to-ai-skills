#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);

const L3_KEYWORDS = [
  'delete', 'remove', 'purge', 'destroy', 'truncate', 'drop',
  'batch', 'bulk', 'mass', 'import', 'export', 'dump',
  'refund', 'payout', 'transfer', 'withdraw', 'settlement', 'charge', 'billing',
  'role', 'permission', 'privilege', 'grant', 'revoke', 'rbac', 'acl', 'admin', 'apikey', 'secret', 'token',
];

const L2_KEYWORDS = [
  'create', 'add', 'submit', 'update', 'edit', 'modify', 'approve', 'reject',
  'cancel', 'close', 'reopen', 'assign', 'dispatch', 'notify', 'send', 'publish',
  'archive', 'lock', 'unlock', 'confirm', 'sync', 'trigger', 'execute',
];

const L0_KEYWORDS = [
  'health', 'ping', 'version', 'enum', 'enums', 'dict', 'dictionary',
  'dictionaries', 'meta', 'metadata', 'config/public', 'public', 'constants', 'regions',
];

const PLUMBING_PATTERNS = [
  /^\/(health|healthz|ready|readyz|live|livez|metrics|actuator|swagger|api-docs|openapi)/i,
  /^\/internal\//i,
  /^\/debug\//i,
];

const PII_FIELD_RE = /(phone|mobile|tel|email|idcard|id_card|identity|ssn|passport|bank|card_no|cardno|account_no|password|secret|token|salary|address)/i;

function extractSpecBasePath(spec) {
  if (typeof spec.basePath === 'string' && spec.basePath.trim()) {
    const bp = spec.basePath.trim().replace(/\/+$/, '');
    return bp === '/' ? '' : bp;
  }
  if (Array.isArray(spec.servers) && typeof spec.servers[0]?.url === 'string') {
    const rawUrl = spec.servers[0].url.trim();
    if (/^https?:\/\//i.test(rawUrl)) {
      try {
        const p = new URL(rawUrl).pathname.replace(/\/+$/, '');
        return p === '/' ? '' : p;
      } catch {
        return '';
      }
    }
    if (rawUrl.startsWith('/')) {
      const p = rawUrl.replace(/\/+$/, '');
      return p === '/' ? '' : p;
    }
  }
  return '';
}

function normalizeToolName(method, routePath, operationId) {
  if (operationId && /^[a-zA-Z0-9_.-]+$/.test(operationId)) {
    return operationId
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .replace(/[.-]+/g, '_')
      .toLowerCase()
      .replace(/^_+|_+$/g, '')
      .slice(0, 48);
  }
  const segments = routePath
    .replace(/^\/api(\/v\d+)?/i, '')
    .split('/')
    .filter(Boolean)
    .map((seg) => (seg.startsWith('{') && seg.endsWith('}') ? 'by_' + seg.slice(1, -1) : seg))
    .map((seg) => seg.replace(/[^a-zA-Z0-9]+/g, '_').toLowerCase())
    .filter(Boolean);
  const verb = {
    get: 'get',
    post: 'create',
    put: 'update',
    patch: 'patch',
    delete: 'delete',
  }[method] ?? method;
  const joined = [verb, ...segments].join('_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  return (joined || `${verb}_resource`).slice(0, 48);
}

function collectPropertyNames(schema, spec, seen = new Set(), acc = new Set()) {
  if (!schema || typeof schema !== 'object') return acc;
  if (schema.$ref && typeof schema.$ref === 'string') {
    if (seen.has(schema.$ref)) return acc;
    seen.add(schema.$ref);
    const resolved = resolveRef(spec, schema.$ref);
    if (resolved) collectPropertyNames(resolved, spec, seen, acc);
    return acc;
  }
  if (schema.properties && typeof schema.properties === 'object') {
    for (const [key, value] of Object.entries(schema.properties)) {
      acc.add(key);
      collectPropertyNames(value, spec, seen, acc);
    }
  }
  if (schema.items) collectPropertyNames(schema.items, spec, seen, acc);
  for (const key of ['allOf', 'oneOf', 'anyOf']) {
    if (Array.isArray(schema[key])) {
      for (const sub of schema[key]) collectPropertyNames(sub, spec, seen, acc);
    }
  }
  return acc;
}

function resolveRef(spec, ref) {
  if (!ref.startsWith('#/')) return null;
  const parts = ref.slice(2).split('/').map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
  let cur = spec;
  for (const part of parts) {
    if (!cur || typeof cur !== 'object' || !(part in cur)) return null;
    cur = cur[part];
  }
  return cur;
}

function detectPiiFields(op, spec) {
  const fields = new Set();
  if (Array.isArray(op.parameters)) {
    for (const param of op.parameters) {
      if (param?.name && PII_FIELD_RE.test(param.name)) fields.add(param.name);
      if (param?.schema) collectPropertyNames(param.schema, spec, new Set(), fields);
    }
  }
  const reqSchema = op.requestBody?.content?.['application/json']?.schema;
  if (reqSchema) collectPropertyNames(reqSchema, spec, new Set(), fields);
  const responses = op.responses ?? {};
  for (const res of Object.values(responses)) {
    const resSchema = res?.content?.['application/json']?.schema ?? res?.schema;
    if (resSchema) collectPropertyNames(resSchema, spec, new Set(), fields);
  }
  return [...fields].filter((name) => PII_FIELD_RE.test(name)).sort();
}

export function classifyEndpoint(method, routePath, op, spec) {
  const lowerMethod = method.toLowerCase();
  const haystack = [
    routePath,
    op.operationId ?? '',
    op.summary ?? '',
    op.description ?? '',
    ...(Array.isArray(op.tags) ? op.tags : []),
  ]
    .join(' ')
    .toLowerCase();

  const isPlumbing = PLUMBING_PATTERNS.some((re) => re.test(routePath));
  const reasons = [];
  let tier = 'L1';

  if (isPlumbing) {
    return {
      method: lowerMethod.toUpperCase(),
      path: routePath,
      operationId: op.operationId ?? null,
      suggestedToolName: normalizeToolName(lowerMethod, routePath, op.operationId),
      tags: Array.isArray(op.tags) ? op.tags : [],
      summary: op.summary ?? op.description ?? '',
      riskTier: 'EXCLUDE',
      hitlRequired: false,
      defaultAction: 'exclude',
      effort: 'N/A',
      piiCandidates: [],
      reasons: ['Internal/plumbing endpoint; exclude from AI tool catalog'],
    };
  }

  const matchedL3 = L3_KEYWORDS.filter((kw) => haystack.includes(kw));
  const matchedL2 = L2_KEYWORDS.filter((kw) => haystack.includes(kw));
  const matchedL0 = L0_KEYWORDS.filter((kw) => haystack.includes(kw));

  if (lowerMethod === 'delete') {
    tier = 'L3';
    reasons.push('HTTP DELETE is destructive');
  } else if (matchedL3.length > 0 && lowerMethod !== 'get') {
    tier = 'L3';
    reasons.push(`High-risk mutation keyword(s): ${matchedL3.slice(0, 3).join(', ')}`);
  } else if (matchedL3.some((kw) => ['export', 'dump', 'secret', 'apikey', 'token'].includes(kw))) {
    tier = 'L3';
    reasons.push(`Sensitive export/secret keyword(s): ${matchedL3.slice(0, 3).join(', ')}`);
  } else if (['post', 'put', 'patch'].includes(lowerMethod)) {
    const looksLikeSearch = /\/(search|query|list|lookup|preview|check|validate)\b/i.test(routePath);
    if (looksLikeSearch && matchedL2.length === 0) {
      tier = 'L1';
      reasons.push('POST read/query endpoint; verify zero side effects before keeping as L1');
    } else {
      tier = 'L2';
      reasons.push(`HTTP ${lowerMethod.toUpperCase()} state mutation requires HITL confirmation`);
    }
  } else if (lowerMethod === 'get') {
    if (matchedL2.some((kw) => ['trigger', 'execute', 'send', 'notify', 'sync'].includes(kw))) {
      tier = 'L2';
      reasons.push('GET route name suggests side effect; verify read-only safety');
    } else if (matchedL0.length > 0 && !(Array.isArray(op.security) && op.security.length > 0)) {
      tier = 'L0';
      reasons.push('Reference/dictionary read candidate');
    } else {
      tier = 'L1';
      reasons.push('Business read endpoint; requires OBO auth, RBAC, and pagination cap');
    }
  }

  const piiCandidates = detectPiiFields(op, spec);
  if (piiCandidates.length > 0) {
    reasons.push(`Potential PII field(s): ${piiCandidates.slice(0, 4).join(', ')}`);
  }

  const explicitlyPublic = Array.isArray(op.security) && op.security.length === 0;
  const hasSecurity = Array.isArray(op.security)
    ? op.security.length > 0
    : Array.isArray(spec.security) && spec.security.length > 0;
  if (explicitlyPublic && tier !== 'L0') {
    reasons.push('Explicitly marked public (security: []); verify no sensitive tenant data is exposed');
  } else if (!hasSecurity && tier !== 'L0') {
    reasons.push('No OpenAPI security scheme declared; confirm auth middleware manually');
  }

  const effort = tier === 'L3' ? 'Exclude / L (2d+)' : tier === 'L2' ? 'M (1.0d)' : 'S (0.5d)';
  const hitlRequired = tier === 'L2' || tier === 'L3';
  const defaultAction = tier === 'L3' ? 'deny-by-default' : tier === 'L2' ? 'allow-with-hitl' : 'allow';

  return {
    method: lowerMethod.toUpperCase(),
    path: routePath,
    operationId: op.operationId ?? null,
    suggestedToolName: normalizeToolName(lowerMethod, routePath, op.operationId),
    tags: Array.isArray(op.tags) ? op.tags : [],
    summary: op.summary ?? op.description ?? '',
    riskTier: tier,
    hitlRequired,
    defaultAction,
    effort,
    piiCandidates,
    reasons,
  };
}

export function scanOpenApiSpec(spec) {
  if (!spec || typeof spec !== 'object' || !spec.paths || typeof spec.paths !== 'object') {
    throw new Error('Invalid OpenAPI/Swagger JSON: missing top-level "paths" object');
  }
  const basePath = extractSpecBasePath(spec);
  const endpoints = [];
  for (const [rawRoutePath, pathItem] of Object.entries(spec.paths)) {
    if (!pathItem || typeof pathItem !== 'object') continue;
    const fullRoutePath = basePath && !rawRoutePath.startsWith(basePath)
      ? `${basePath}${rawRoutePath.startsWith('/') ? '' : '/'}${rawRoutePath}`
      : rawRoutePath;
    const pathParams = Array.isArray(pathItem.parameters) ? pathItem.parameters : [];
    for (const [method, op] of Object.entries(pathItem)) {
      if (!HTTP_METHODS.has(method.toLowerCase()) || !op || typeof op !== 'object') continue;
      const mergedOp = pathParams.length > 0
        ? { ...op, parameters: [...pathParams, ...(Array.isArray(op.parameters) ? op.parameters : [])] }
        : op;
      endpoints.push(classifyEndpoint(method, fullRoutePath, mergedOp, spec));
    }
  }

  const summary = {
    title: spec.info?.title ?? 'Untitled API',
    version: spec.info?.version ?? 'unknown',
    specFormat: spec.openapi ? `openapi ${spec.openapi}` : spec.swagger ? `swagger ${spec.swagger}` : 'unknown',
    basePath: basePath || '/',
    totalEndpoints: endpoints.length,
    byTier: { L0: 0, L1: 0, L2: 0, L3: 0, EXCLUDE: 0 },
  };
  for (const ep of endpoints) {
    summary.byTier[ep.riskTier] = (summary.byTier[ep.riskTier] ?? 0) + 1;
  }
  return { summary, endpoints };
}

export function formatMarkdownReport(result) {
  const { summary, endpoints } = result;
  const lines = [
    `# Draft OpenAPI AI-Audit Inventory: ${summary.title} (${summary.version})`,
    '',
    `- Total scanned endpoints: **${summary.totalEndpoints}**`,
    `- Tier counts: \`L0=${summary.byTier.L0}\` · \`L1=${summary.byTier.L1}\` · \`L2=${summary.byTier.L2}\` · \`L3=${summary.byTier.L3}\` · \`EXCLUDE=${summary.byTier.EXCLUDE}\``,
    '',
    '| Method & Path | Suggested Tool | Risk | HITL | Default Policy | Est. Effort | Notes |',
    '| :--- | :--- | :---: | :---: | :--- | :---: | :--- |',
  ];
  for (const ep of endpoints) {
    const notes = ep.reasons.join('; ').replace(/\|/g, '\\|');
    lines.push(
      `| \`${ep.method} ${ep.path}\` | \`${ep.suggestedToolName}\` | \`${ep.riskTier}\` | ${ep.hitlRequired ? '**Yes**' : 'No'} | ${ep.defaultAction} | ${ep.effort} | ${notes} |`,
    );
  }
  return lines.join('\n') + '\n';
}

function runCli() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    console.log('Usage: node scan-openapi.mjs <openapi.json> [--format markdown|json]');
    process.exit(args.length === 0 ? 1 : 0);
  }
  const filePath = path.resolve(args[0]);
  const formatIdx = args.indexOf('--format');
  const format = formatIdx >= 0 ? args[formatIdx + 1] : 'markdown';
  if (format !== 'markdown' && format !== 'json') {
    console.error(`Unsupported --format "${format}". Expected "markdown" or "json".`);
    process.exit(1);
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  const spec = JSON.parse(raw);
  const result = scanOpenApiSpec(spec);
  if (format === 'json') {
    console.log(JSON.stringify(result, null, 2));
  } else {
    process.stdout.write(formatMarkdownReport(result));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
