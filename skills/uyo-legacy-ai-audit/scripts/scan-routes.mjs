#!/usr/bin/env node
/**
 * Zero-dependency read-only static route scanner for legacy repositories without OpenAPI/Swagger.
 * Best-effort heuristic extractor for Spring Boot (Java/Kotlin), Express/NestJS (JS/TS),
 * FastAPI (Python), Gin/Echo (Go), ASP.NET Core (C#), and Laravel/Symfony (PHP).
 * Outputs the exact same JSON/Markdown structure as scan-openapi.mjs.
 *
 * Usage:
 *   node skills/uyo-legacy-ai-audit/scripts/scan-routes.mjs <src-dir> [--format markdown|json]
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { classifyEndpoint, formatMarkdownReport } from './scan-openapi.mjs';

const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'target', 'out',
  '.venv', 'venv', '__pycache__', '.pytest_cache', 'vendor',
  'coverage', '.next', '.nuxt', 'tests', 'test', '__tests__', 'spec',
]);
const SOURCE_EXTS = new Set(['.java', '.kt', '.ts', '.js', '.mjs', '.cjs', '.py', '.go', '.cs', '.php']);
const MAX_FILE_BYTES = 512 * 1024;

function joinRoutePaths(prefix, subPath) {
  const cleanPrefix = (prefix || '').trim();
  const cleanSub = (subPath || '').trim();
  const combined = `${cleanPrefix}/${cleanSub}`
    .replace(/\/+/g, '/')
    .replace(/:([a-zA-Z0-9_]+)/g, '{$1}');
  if (!combined || combined === '/') return '/';
  const withLead = combined.startsWith('/') ? combined : `/${combined}`;
  return withLead.length > 1 ? withLead.replace(/\/+$/, '') : withLead;
}

function lineNumberAt(content, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

/**
 * Strip comments while preserving newlines (so line numbers stay accurate)
 * and preserving string literals and PHP 8 attributes (#[...]).
 */
function stripCommentsPreserveLines(content, ext) {
  const isPy = ext === '.py';
  const isPhp = ext === '.php';
  const out = [];
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;

  while (i < content.length) {
    const ch = content[i];
    const next = i + 1 < content.length ? content[i + 1] : '';
    const prev = i > 0 ? content[i - 1] : '';

    if (inSingle) {
      out.push(ch);
      if (ch === "'" && prev !== '\\') inSingle = false;
      i += 1;
      continue;
    }
    if (inDouble) {
      out.push(ch);
      if (ch === '"' && prev !== '\\') inDouble = false;
      i += 1;
      continue;
    }
    if (inBacktick) {
      out.push(ch);
      if (ch === '`' && prev !== '\\') inBacktick = false;
      i += 1;
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      out.push(ch);
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      out.push(ch);
      i += 1;
      continue;
    }
    if (ch === '`' && !isPy && !isPhp) {
      inBacktick = true;
      out.push(ch);
      i += 1;
      continue;
    }

    // Block comment /* ... */
    if (!isPy && ch === '/' && next === '*') {
      out.push(' ', ' ');
      i += 2;
      while (i < content.length && !(content[i] === '*' && content[i + 1] === '/')) {
        out.push(content[i] === '\n' ? '\n' : ' ');
        i += 1;
      }
      if (i < content.length) {
        out.push(' ', ' ');
        i += 2;
      }
      continue;
    }

    // Line comment // ...
    if (!isPy && ch === '/' && next === '/') {
      while (i < content.length && content[i] !== '\n') {
        out.push(' ');
        i += 1;
      }
      continue;
    }

    // Hash line comment # ... (skip PHP 8 attributes #[...])
    if ((isPy || (isPhp && next !== '[')) && ch === '#') {
      while (i < content.length && content[i] !== '\n') {
        out.push(' ');
        i += 1;
      }
      continue;
    }

    out.push(ch);
    i += 1;
  }
  return out.join('');
}

function extractSpringPathsFromArgs(args) {
  if (!args || !args.trim()) return [''];
  // Match Java annotation array syntax: {"/a", "/b"} or value = {"/a", "/b"} (never path variables like "/{id}")
  const arrayMatch = /(?:^|,)\s*(?:(?:value|path)\s*=\s*)?\{([^}]+)\}/.exec(args);
  if (arrayMatch) {
    const items = [...arrayMatch[1].matchAll(/["']([^"']*)["']/g)].map((h) => h[1]);
    return items.length > 0 ? items : [''];
  }
  const singleMatch = /(?:(?:value|path)\s*=\s*)?["']([^"']*)["']/.exec(args);
  return singleMatch ? [singleMatch[1]] : [''];
}

function extractSpringRoutes(content, relFile) {
  // Only scan actual Spring web controllers; skip Feign clients, plain services, and utility classes.
  if (!/@(?:RestController|Controller)\b/.test(content) || /@FeignClient\b/.test(content)) {
    return [];
  }
  const routes = [];
  const classStartIdx = content.search(/\b(class|interface)\s+\w+/);
  const headerSlice = classStartIdx > 0 ? content.slice(0, classStartIdx) : content;
  const classReqMatch = /@RequestMapping\s*\(([^)]*)\)/.exec(headerSlice);
  const classPrefixes = classReqMatch ? extractSpringPathsFromArgs(classReqMatch[1]) : [''];

  const mappingRe = /@(Get|Post|Put|Patch|Delete|Request)Mapping\s*(?:\(([^)]*)\))?/g;
  let m;
  while ((m = mappingRe.exec(content))) {
    if (classStartIdx >= 0 && m.index < classStartIdx) continue;
    const kind = m[1].toLowerCase();
    const args = m[2] || '';
    let method = kind === 'request' ? 'get' : kind;
    if (kind === 'request') {
      const methMatch = /RequestMethod\.(GET|POST|PUT|PATCH|DELETE)/i.exec(args);
      if (methMatch) method = methMatch[1].toLowerCase();
    }
    const subPaths = extractSpringPathsFromArgs(args);

    const contextBefore = content.slice(Math.max(0, m.index - 260), m.index);
    const contextAfter = content.slice(m.index, Math.min(content.length, m.index + 320));
    const authMatches = [
      ...(contextBefore + '\n' + contextAfter).matchAll(/@(?:PreAuthorize|Secured|RolesAllowed|SaCheckPermission)\s*\(([^)]+)\)/g),
    ].map((hit) => hit[0].trim());

    const methodSig = /\b(?:public|protected|private)?\s*(?:[\w<>, ?\[\]]+\s+)?([a-zA-Z_]\w*)\s*\(/.exec(
      contextAfter.replace(/@\w+(?:\([^)]*\))?/g, ' '),
    );
    for (const prefix of classPrefixes) {
      for (const subPath of subPaths) {
        routes.push({
          framework: 'spring',
          method,
          path: joinRoutePaths(prefix, subPath),
          operationId: methodSig ? methodSig[1] : null,
          authAnnotations: authMatches,
          source: `${relFile}:${lineNumberAt(content, m.index)}`,
        });
      }
    }
  }
  return routes;
}

function extractJsTsRoutes(content, relFile) {
  const routes = [];

  // NestJS decorators
  const ctrlMatch = /@Controller\s*\(\s*['"`]([^'"`]*)['"`]\s*\)/.exec(content);
  const ctrlPrefix = ctrlMatch ? ctrlMatch[1] : '';
  const nestRe = /@(Get|Post|Put|Patch|Delete)\s*\(\s*(?:['"`]([^'"`]*)['"`])?\s*\)/g;
  let m;
  while ((m = nestRe.exec(content))) {
    const method = m[1].toLowerCase();
    const subPath = m[2] || '';
    const windowText = content.slice(Math.max(0, m.index - 220), Math.min(content.length, m.index + 260));
    const authMatches = [
      ...windowText.matchAll(/@(?:UseGuards|Roles|Permissions|RequirePermissions)\s*\(([^)]+)\)/g),
    ].map((hit) => hit[0].trim());
    const after = content.slice(m.index + m[0].length, m.index + m[0].length + 200);
    const fnMatch = /(?:async\s+)?([a-zA-Z_]\w*)\s*\(/.exec(after.replace(/@\w+(?:\([^)]*\))?/g, ' '));
    routes.push({
      framework: 'nestjs',
      method,
      path: joinRoutePaths(ctrlPrefix, subPath),
      operationId: fnMatch ? fnMatch[1] : null,
      authAnnotations: authMatches,
      source: `${relFile}:${lineNumberAt(content, m.index)}`,
    });
  }

  // Express / Koa / Fastify router calls
  const expressRe = /\b(?:app|router|fastify)\.(get|post|put|patch|delete)\s*\(\s*['"`]([^'"`]+)['"`]([^;\n]*)/g;
  while ((m = expressRe.exec(content))) {
    const method = m[1].toLowerCase();
    const routePath = m[2];
    const rest = m[3] || '';
    const authMatches = [];
    if (/(?:auth|requirePermission|checkPermission|rbac|guard|verifyToken)/i.test(rest)) {
      authMatches.push(rest.trim().slice(0, 80));
    }
    routes.push({
      framework: 'express',
      method,
      path: joinRoutePaths('', routePath),
      operationId: null,
      authAnnotations: authMatches,
      source: `${relFile}:${lineNumberAt(content, m.index)}`,
    });
  }
  return routes;
}

function extractFastApiRoutes(content, relFile) {
  const routes = [];
  const routerPrefixes = new Map();
  const routerDefRe = /(\w+)\s*=\s*APIRouter\s*\([^)]*prefix\s*=\s*["']([^"']+)["']/g;
  let rm;
  while ((rm = routerDefRe.exec(content))) {
    routerPrefixes.set(rm[1], rm[2]);
  }

  const decRe = /@(\w+)\.(get|post|put|patch|delete)\s*\(\s*["']([^"']+)["']([^)]*)\)/g;
  let m;
  while ((m = decRe.exec(content))) {
    const varName = m[1];
    const method = m[2].toLowerCase();
    const subPath = m[3];
    const decArgs = m[4] || '';
    const prefix = routerPrefixes.get(varName) || '';
    const after = content.slice(m.index + m[0].length, m.index + m[0].length + 320);
    const defMatch = /(?:async\s+)?def\s+([a-zA-Z_]\w*)\s*\(([^)]*)\)/.exec(after);
    const sigBlob = `${decArgs} ${defMatch ? defMatch[2] : ''}`;
    const authMatches = [
      ...sigBlob.matchAll(/(?:Depends|Security)\s*\(([^)]+)\)/g),
    ].map((hit) => hit[0].trim());

    routes.push({
      framework: 'fastapi',
      method,
      path: joinRoutePaths(prefix, subPath),
      operationId: defMatch ? defMatch[1] : null,
      authAnnotations: authMatches,
      source: `${relFile}:${lineNumberAt(content, m.index)}`,
    });
  }
  return routes;
}

function extractGoRoutes(content, relFile) {
  const routes = [];
  const groupPrefixes = new Map();
  const groupRe = /(\w+)\s*:?=\s*\w+\.Group\s*\(\s*["'`]([^"'`]+)["'`]/g;
  let gm;
  while ((gm = groupRe.exec(content))) {
    groupPrefixes.set(gm[1], gm[2]);
  }

  const ginRe = /\b(\w+)\.(GET|POST|PUT|PATCH|DELETE)\s*\(\s*["'`]([^"'`]+)["'`]([^)\n]*)\)/g;
  let m;
  while ((m = ginRe.exec(content))) {
    const varName = m[1];
    const method = m[2].toLowerCase();
    const subPath = m[3];
    const rest = m[4] || '';
    const prefix = groupPrefixes.get(varName) || '';
    const authMatches = [];
    if (/(?:auth|perm|rbac|middleware|jwt|obo)/i.test(rest)) {
      authMatches.push(rest.trim().slice(0, 80));
    }
    const handlerParts = rest.split(',').map((s) => s.trim()).filter(Boolean);
    const lastHandler = handlerParts.length > 0 ? handlerParts[handlerParts.length - 1] : null;
    routes.push({
      framework: 'go-gin',
      method,
      path: joinRoutePaths(prefix, subPath),
      operationId: lastHandler && /^[a-zA-Z0-9_.]+$/.test(lastHandler) ? lastHandler.split('.').pop() : null,
      authAnnotations: authMatches,
      source: `${relFile}:${lineNumberAt(content, m.index)}`,
    });
  }
  return routes;
}

function extractAspNetRoutes(content, relFile) {
  const routes = [];
  const classMatch = /\bclass\s+(\w+)\b/.exec(content);
  const classStartIdx = classMatch ? classMatch.index : -1;
  const controllerSlug = classMatch
    ? classMatch[1].replace(/Controller$/i, '').toLowerCase()
    : '';
  const classRouteMatch = /\[Route\s*\(\s*["']([^"']+)["']\s*\)\]/.exec(content);
  let classPrefix = classRouteMatch && (classStartIdx < 0 || classRouteMatch.index < classStartIdx)
    ? classRouteMatch[1]
    : '';
  if (classPrefix && controllerSlug) {
    classPrefix = classPrefix.replace(/\[controller\]/gi, controllerSlug);
  }

  const classAuthMatch = classStartIdx > 0
    ? content.slice(Math.max(0, classStartIdx - 240), classStartIdx).match(/\[Authorize(?:\([^)]*\))?\]/g) || []
    : [];

  const httpAttrRe = /\[Http(Get|Post|Put|Patch|Delete)(?:\s*\(\s*(?:["']([^"']*)["'])?\s*\))?\]/g;
  let m;
  while ((m = httpAttrRe.exec(content))) {
    if (classStartIdx >= 0 && m.index < classStartIdx) continue;
    const method = m[1].toLowerCase();
    const subPath = m[2] || '';
    const windowText = content.slice(Math.max(0, m.index - 220), Math.min(content.length, m.index + 260));
    const localAuth = windowText.match(/\[Authorize(?:\([^)]*\))?\]/g) || [];
    const authAnnotations = [...new Set([...localAuth, ...classAuthMatch])];
    const after = content.slice(m.index + m[0].length, m.index + m[0].length + 240);
    const fnMatch = /\b(?:public|private|protected|internal)\s+(?:async\s+)?(?:[\w<>, ?\[\]]+\s+)?([a-zA-Z_]\w*)\s*\(/.exec(after);
    routes.push({
      framework: 'aspnet',
      method,
      path: joinRoutePaths(classPrefix, subPath),
      operationId: fnMatch ? fnMatch[1] : null,
      authAnnotations,
      source: `${relFile}:${lineNumberAt(content, m.index)}`,
    });
  }
  return routes;
}

function findClosingBrace(content, openBraceIdx) {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = openBraceIdx; i < content.length; i += 1) {
    const ch = content[i];
    const prev = i > 0 ? content[i - 1] : '';
    if (ch === "'" && !inDouble && prev !== '\\') inSingle = !inSingle;
    else if (ch === '"' && !inSingle && prev !== '\\') inDouble = !inDouble;
    if (inSingle || inDouble) continue;
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function extractPhpRoutes(content, relFile) {
  const routes = [];

  // Collect scoped Laravel Route::prefix(...)->...->group(function () { ... }) blocks
  const groupScopes = [];
  const groupRe = /Route::prefix\s*\(\s*['"]([^'"]+)['"]\s*\)([\s\S]{0,240}?)->\s*group\s*\(\s*function\s*\([^)]*\)\s*\{/g;
  let gm;
  while ((gm = groupRe.exec(content))) {
    const openBraceIdx = gm.index + gm[0].length - 1;
    const closeBraceIdx = findClosingBrace(content, openBraceIdx);
    if (closeBraceIdx > openBraceIdx) {
      groupScopes.push({
        prefix: gm[1],
        hasAuthMiddleware: /middleware\s*\([^)]*auth/i.test(gm[2]),
        start: openBraceIdx,
        end: closeBraceIdx,
      });
    }
  }

  // Laravel Route::get/post/put/patch/delete(...)
  const laravelRe = /Route::(get|post|put|patch|delete)\s*\(\s*['"]([^'"]+)['"]([^;\n]*)/gi;
  let m;
  while ((m = laravelRe.exec(content))) {
    const method = m[1].toLowerCase();
    const subPath = m[2];
    const rest = m[3] || '';
    const enclosing = groupScopes
      .filter((s) => m.index > s.start && m.index < s.end)
      .sort((a, b) => a.start - b.start);
    const fullPrefix = enclosing.map((s) => s.prefix).join('/');
    const authAnnotations = [];
    const mwMatches = rest.match(/(?:middleware|can)\s*\([^)]+\)/g) || [];
    for (const mw of mwMatches) authAnnotations.push(mw.trim());
    if (authAnnotations.length === 0 && enclosing.some((s) => s.hasAuthMiddleware)) {
      authAnnotations.push('group middleware(auth)');
    }
    const actionMatch = /['"]([a-zA-Z0-9_]+)['"]\s*\]/.exec(rest) || /@([a-zA-Z0-9_]+)/.exec(rest);
    routes.push({
      framework: 'laravel',
      method,
      path: joinRoutePaths(fullPrefix, subPath),
      operationId: actionMatch ? actionMatch[1] : null,
      authAnnotations,
      source: `${relFile}:${lineNumberAt(content, m.index)}`,
    });
  }

  // Symfony / PHP 8 #[Route('/path', methods: ['POST'])]
  const symRe = /#\[Route\s*\(\s*['"]([^'"]+)['"]([^)]*)\)\]/g;
  while ((m = symRe.exec(content))) {
    const routePath = m[1];
    const rest = m[2] || '';
    const methodsMatch = /methods\s*:\s*\[([^\]]+)\]/i.exec(rest);
    const methods = methodsMatch
      ? [...methodsMatch[1].matchAll(/['"](GET|POST|PUT|PATCH|DELETE)['"]/gi)].map((x) => x[1].toLowerCase())
      : ['get'];
    const after = content.slice(m.index + m[0].length, m.index + m[0].length + 220);
    const fnMatch = /function\s+([a-zA-Z_]\w*)\s*\(/.exec(after);
    const authAnnotations = (content.slice(Math.max(0, m.index - 180), m.index + 180).match(/#\[IsGranted\([^)]+\)\]/g) || []);
    for (const method of methods) {
      routes.push({
        framework: 'symfony',
        method,
        path: joinRoutePaths('', routePath),
        operationId: fnMatch ? fnMatch[1] : null,
        authAnnotations,
        source: `${relFile}:${lineNumberAt(content, m.index)}`,
      });
    }
  }
  return routes;
}

function walkSourceFiles(dir, rootDir, acc = [], skippedLargeFiles = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walkSourceFiles(full, rootDir, acc, skippedLargeFiles);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!SOURCE_EXTS.has(ext)) continue;
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      const stat = fs.statSync(full);
      if (stat.size > MAX_FILE_BYTES) {
        skippedLargeFiles.push(rel);
        continue;
      }
      acc.push({ full, rel, ext });
    }
  }
  return { files: acc, skippedLargeFiles };
}

const CENTRALIZED_AUTH_PATTERNS = [
  { label: 'Spring OncePerRequestFilter / HandlerInterceptor / SecurityFilterChain', re: /\b(?:extends\s+OncePerRequestFilter|implements\s+HandlerInterceptor|SecurityFilterChain|WebSecurityConfigurerAdapter|SaInterceptor)\b/ },
  { label: 'NestJS/Express global auth guard or middleware', re: /\b(?:APP_GUARD|implements\s+CanActivate)\b|\b(?:app|router)\.use\s*\([^)]*(?:auth|jwt|rbac|session)/i },
  { label: 'FastAPI global auth middleware/dependency', re: /\b(?:BaseHTTPMiddleware|HTTPBearer|OAuth2PasswordBearer)\b/ },
  { label: 'Go Gin/Echo global auth middleware', re: /\.Use\s*\([^)]*(?:Auth|JWT|RBAC|Perm|Obo)/i },
  { label: 'ASP.NET Core global authorization pipeline', re: /\b(?:UseAuthorization|IAuthorizationFilter|IAsyncAuthorizationFilter)\b/ },
  { label: 'Laravel/Symfony global auth middleware', re: /\b(?:Authenticate::class|IsGranted|auth:sanctum|auth:api)\b/ },
];

export function scanRoutesDirectory(targetDir) {
  const root = path.resolve(targetDir);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error(`Directory does not exist: ${root}`);
  }

  const { files, skippedLargeFiles } = walkSourceFiles(root, root);
  const rawRoutes = [];
  const centralizedAuthFiles = [];

  for (const { full, rel, ext } of files) {
    const rawContent = fs.readFileSync(full, 'utf8');
    const content = stripCommentsPreserveLines(rawContent, ext);

    for (const pat of CENTRALIZED_AUTH_PATTERNS) {
      if (pat.re.test(content)) {
        centralizedAuthFiles.push({ file: rel, mechanism: pat.label });
        break;
      }
    }

    if (ext === '.java' || ext === '.kt') {
      rawRoutes.push(...extractSpringRoutes(content, rel));
    } else if (ext === '.ts' || ext === '.js' || ext === '.mjs' || ext === '.cjs') {
      rawRoutes.push(...extractJsTsRoutes(content, rel));
    } else if (ext === '.py') {
      rawRoutes.push(...extractFastApiRoutes(content, rel));
    } else if (ext === '.go') {
      rawRoutes.push(...extractGoRoutes(content, rel));
    } else if (ext === '.cs') {
      rawRoutes.push(...extractAspNetRoutes(content, rel));
    } else if (ext === '.php') {
      rawRoutes.push(...extractPhpRoutes(content, rel));
    }
  }

  const hasCentralizedAuth = centralizedAuthFiles.length > 0;

  const endpoints = rawRoutes.map((route) => {
    const op = {
      operationId: route.operationId,
      tags: [route.framework],
      summary: `Static route (${route.source})`,
      security: route.authAnnotations.length > 0 ? [{ detectedAnnotation: route.authAnnotations }] : [],
    };
    const classified = classifyEndpoint(route.method, route.path, op, {});
    const extraReasons = [...classified.reasons];
    if (route.authAnnotations.length > 0) {
      extraReasons.push(`Detected auth/perm: ${route.authAnnotations[0]}`);
    } else if (hasCentralizedAuth && classified.riskTier !== 'EXCLUDE' && classified.riskTier !== 'L0') {
      extraReasons.push(`No per-route auth annotation; centralized auth filter detected (${centralizedAuthFiles[0].file}) — verify METHOD + PATH is NOT whitelisted/unprotected`);
    }
    return {
      ...classified,
      framework: route.framework,
      source: route.source,
      authAnnotations: route.authAnnotations,
      reasons: extraReasons,
    };
  });

  const summary = {
    title: path.basename(root),
    version: 'static-heuristic-draft',
    mode: 'static-heuristic',
    filesScanned: files.length,
    skippedLargeFiles,
    piiScanSupported: false,
    totalEndpoints: endpoints.length,
    centralizedAuthDetected: hasCentralizedAuth,
    centralizedAuthFiles,
    byTier: { L0: 0, L1: 0, L2: 0, L3: 0, EXCLUDE: 0 },
  };
  for (const ep of endpoints) {
    summary.byTier[ep.riskTier] = (summary.byTier[ep.riskTier] ?? 0) + 1;
  }

  return { summary, endpoints };
}

export function formatStaticMarkdownReport(result) {
  const base = formatMarkdownReport(result).replace(
    '# Draft OpenAPI AI-Audit Inventory:',
    '# Draft Static Route AI-Audit Inventory (Best-Effort Heuristic):',
  );
  const authNote = result.summary.centralizedAuthDetected
    ? `\n> Centralized Auth Filter/Interceptor Detected: ${result.summary.centralizedAuthFiles.map((f) => `\`${f.file}\` (${f.mechanism})`).join(', ')}. Unannotated routes STILL require verifying they are not excluded/whitelisted in the central permission table.\n`
    : '';
  const skippedNote = result.summary.skippedLargeFiles?.length
    ? `\n> Skipped oversized files (> 512 KB): ${result.summary.skippedLargeFiles.map((f) => `\`${f}\``).join(', ')}\n`
    : '';
  return `${base}${authNote}${skippedNote}\n> Note: Generated by read-only static route heuristics (${result.summary.filesScanned} source files scanned; comments stripped). Static route scanning cannot infer DTO/response PII fields (\`piiScanSupported: false\`); inspect DTOs, dynamic routes, and auth tables manually.\n`;
}

function runCli() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    console.log('Usage: node scan-routes.mjs <backend-src-dir> [--format markdown|json]');
    process.exit(args.length === 0 ? 1 : 0);
  }
  const targetDir = path.resolve(args[0]);
  const formatIdx = args.indexOf('--format');
  const format = formatIdx >= 0 ? args[formatIdx + 1] : 'markdown';
  if (format !== 'markdown' && format !== 'json') {
    console.error(`Unsupported --format "${format}". Expected "markdown" or "json".`);
    process.exit(1);
  }
  const result = scanRoutesDirectory(targetDir);
  if (format === 'json') {
    console.log(JSON.stringify(result, null, 2));
  } else {
    process.stdout.write(formatStaticMarkdownReport(result));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
