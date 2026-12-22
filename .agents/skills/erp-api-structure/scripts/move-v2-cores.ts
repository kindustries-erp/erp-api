#!/usr/bin/env bun
/**
 * Codemod chia `src/v2/core/*-core` thành 4 tầng `platform | engines | data | flows` (Story A, KINDU-5229).
 *
 * Chạy từ thư mục erp-api:
 *   bun .agents/skills/erp-api-structure/scripts/move-v2-cores.ts --dry-run   # chỉ báo cáo
 *   bun .agents/skills/erp-api-structure/scripts/move-v2-cores.ts --apply     # dời thư mục + viết lại
 *
 * Việc làm: dời thư mục theo `CORE_MOVES`; viết lại import `@/…` và import tương đối trong code
 * (src, test, scripts, plop-helpers); đổi `v2/core/<cũ>` trong tài liệu, template, plopfile;
 * manifest thêm `tier`, `style` theo tầng, `family` = `<tầng>/<tên>`.
 * Không đụng `.agents/plans` (lịch sử), `node_modules`, `dist` và chính các file `move-v2-cores*`.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

import {
  CORE_MOVES,
  mapPath,
  newCoreDir,
  rewriteCode,
  rewriteDocs,
  rewriteManifest,
} from './move-v2-cores.lib';

const CODE_DIRS = ['src', 'test', 'scripts', 'plop-helpers'];
const DOC_DIRS = ['.agents', 'plop-templates', 'docs'];
const DOC_FILES = ['plopfile.mjs', 'AGENTS.md', 'CLAUDE.md', 'README.md'];
const CODE_EXT = new Set(['.ts', '.mjs', '.js', '.cjs']);
const DOC_EXT = new Set(['.md', '.json', '.hbs', '.yaml', '.yml', '.ts', '.mjs', '.txt']);
const SKIP = new Set(['node_modules', 'dist', 'plans', '.git']);

const walk = (dir: string, exts: Set<string>, out: string[] = []): string[] => {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    if (SKIP.has(entry) || entry.startsWith('move-v2-cores')) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, exts, out);
    else if (exts.has(extname(entry))) out.push(path);
  }
  return out;
};

interface Planned {
  file: string;
  text: string;
  count: number;
}

function plan(): Planned[] {
  const planned: Planned[] = [];
  const push = (file: string, before: string, after: { text: string; count: number }) => {
    if (after.text !== before) planned.push({ file, text: after.text, count: after.count });
  };
  for (const file of CODE_DIRS.flatMap((d) => walk(d, CODE_EXT))) {
    const source = readFileSync(file, 'utf8');
    const code = rewriteCode(file, source);
    const docs = rewriteDocs(code.text);
    push(file, source, { text: docs.text, count: code.count + docs.count });
  }
  const docFiles = [...DOC_DIRS.flatMap((d) => walk(d, DOC_EXT)), ...DOC_FILES.filter(existsSync)];
  for (const file of docFiles) {
    const source = readFileSync(file, 'utf8');
    push(file, source, rewriteDocs(source));
  }
  return planned;
}

function checkLayout(): string[] {
  const problems: string[] = [];
  const known = new Set(CORE_MOVES.map((m) => m.from));
  for (const dir of readdirSync('src/v2/core')) {
    if (!statSync(join('src/v2/core', dir)).isDirectory()) continue;
    if (!known.has(dir)) problems.push(`Thư mục chưa có trong bảng ánh xạ: src/v2/core/${dir}`);
  }
  for (const m of CORE_MOVES) {
    if (!existsSync(`src/v2/core/${m.from}`)) problems.push(`Không thấy src/v2/core/${m.from}`);
    if (existsSync(newCoreDir(m))) problems.push(`Đích đã tồn tại: ${newCoreDir(m)}`);
  }
  return problems;
}

function apply(planned: Planned[]): void {
  for (const m of CORE_MOVES) {
    mkdirSync(`src/v2/core/${m.tier}`, { recursive: true });
    renameSync(`src/v2/core/${m.from}`, newCoreDir(m));
  }
  for (const p of planned) writeFileSync(mapPath(p.file), p.text);
  for (const m of CORE_MOVES) {
    const manifest = join(newCoreDir(m), 'core.manifest.json');
    if (!existsSync(manifest)) continue;
    const json = JSON.parse(readFileSync(manifest, 'utf8')) as Record<string, unknown>;
    writeFileSync(manifest, `${JSON.stringify(rewriteManifest(m, json), null, 2)}\n`);
  }
}

const mode = process.argv.includes('--apply') ? 'apply' : 'dry-run';
const problems = checkLayout();
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
const planned = plan();
const total = planned.reduce((sum, p) => sum + p.count, 0);
for (const m of CORE_MOVES) console.log(`move  src/v2/core/${m.from} -> ${newCoreDir(m)}`);
for (const p of planned) console.log(`edit  ${p.file} (${p.count})`);
console.log(`\n${CORE_MOVES.length} thư mục, ${planned.length} file, ${total} chỗ sửa (${mode})`);
if (mode === 'apply') {
  apply(planned);
  console.log('Đã áp dụng. Chạy tiếp: bunx tsc --noEmit && bunx jest src/v2/core');
}
