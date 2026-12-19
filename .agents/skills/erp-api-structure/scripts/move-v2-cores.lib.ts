/**
 * Bảng ánh xạ và hàm thuần của codemod chia `src/v2/core` thành 4 tầng (Story A, KINDU-5229).
 * Không đụng đĩa: CLI `move-v2-cores.ts` đọc, ghi và dời thư mục.
 */
import { posix, sep } from 'node:path';

export type CoreTier = 'platform' | 'engines' | 'data' | 'flows';

export interface CoreMove {
  /** Tên thư mục cũ trong `src/v2/core`. */
  from: string;
  tier: CoreTier;
  /** Tên thư mục mới trong `src/v2/core/<tier>`. */
  name: string;
}

/** `style` trong manifest theo tầng. */
export const TIER_STYLE: Record<CoreTier, string> = {
  platform: 'platform',
  engines: 'engine',
  data: 'data',
  flows: 'flow',
};

/** Tầng core được import tầng nào. Flow chỉ được dùng `flows/base`, không dùng flow khác: spec ranh giới kiểm riêng. */
export const TIER_IMPORTS: Record<CoreTier, CoreTier[]> = {
  platform: ['platform'],
  engines: ['platform', 'engines'],
  data: ['platform', 'engines', 'data'],
  flows: ['platform', 'engines', 'data'],
};

const tier = (t: CoreTier, names: string[], rename: Record<string, string> = {}) =>
  names.map((from) => ({
    from,
    tier: t,
    name: rename[from] ?? from.replace(/-core$/, ''),
  }));

export const CORE_MOVES: CoreMove[] = [
  ...tier('platform', [
    'base-core',
    'auth-core',
    'rbac-core',
    'audit-core',
    'branches-core',
    'users-core',
    'file-attachments-core',
    'notifications-core',
    'scheduler-core',
    'table-preferences-core',
  ]),
  ...tier('engines', [
    'reconciliation-core',
    'approval-core',
    'link-override-core',
    'xlsx-core',
    'spreadsheet-core',
    'einvoice-gdt-core',
    'ai-hub-core',
    'export-jobs-core',
  ]),
  ...tier('data', [
    'banks-core',
    'business-partners-core',
    'calendar-events-core',
    'cases-core',
    'cashflow-vouchers-core',
    'chart-of-accounts-core',
    'company-profile-core',
    'employees-core',
    'goods-receipts-core',
    'invoices-core',
    'items-core',
    'loans-core',
    'procurement-orders-core',
    'procurement-requests-core',
  ]),
  ...tier(
    'flows',
    [
      'netoff-flow-core',
      'debts-core',
      'cashflow-links-flow-core',
      'posting-flow-core',
      'procurement-flow-core',
      'inventory-movements-core',
    ],
    {
      'netoff-flow-core': 'netoff',
      'cashflow-links-flow-core': 'cashflow-links',
      'posting-flow-core': 'posting',
      'procurement-flow-core': 'procurement',
    },
  ),
];

const CORE_ROOT = 'src/v2/core';
const byFrom = new Map(CORE_MOVES.map((m) => [m.from, m]));

export const newCoreDir = (m: CoreMove) => `${CORE_ROOT}/${m.tier}/${m.name}`;

const toPosix = (p: string) => p.split(sep).join(posix.sep);

/** Đường dẫn (tính từ gốc repo, dạng posix) sau khi dời; ngoài core thì giữ nguyên. */
export function mapPath(repoPath: string): string {
  const p = toPosix(repoPath);
  const match = /^src\/v2\/core\/([^/]+)(\/.*)?$/.exec(p);
  const move = match ? byFrom.get(match[1]) : undefined;
  return move ? `${newCoreDir(move)}${match![2] ?? ''}` : p;
}

/**
 * Viết lại một specifier import của file `fileRepoPath` (đường dẫn cũ).
 * `@/…` theo alias `src/…`; `./`, `../` tính lại từ vị trí mới của cả file lẫn đích.
 */
export function rewriteSpecifier(fileRepoPath: string, spec: string): string {
  if (spec.startsWith('@/')) {
    const mapped = mapPath(`src/${spec.slice(2)}`);
    return `@/${mapped.slice('src/'.length)}`;
  }
  if (!spec.startsWith('./') && !spec.startsWith('../')) return spec;
  const file = toPosix(fileRepoPath);
  const absTarget = posix.normalize(posix.join(posix.dirname(file), spec));
  const newFile = mapPath(file);
  const newTarget = mapPath(absTarget);
  if (newFile === file && newTarget === absTarget) return spec;
  const rel = posix.relative(posix.dirname(newFile), newTarget);
  return rel.startsWith('.') ? rel : `./${rel}`;
}

const SPEC_RE = /(['"`])((?:@\/|\.{1,2}\/)[^'"`\s]*)\1/g;

/** Viết lại mọi chuỗi trông như đường dẫn import trong file code. */
export function rewriteCode(fileRepoPath: string, source: string): { text: string; count: number } {
  let count = 0;
  const text = source.replace(SPEC_RE, (whole, quote: string, spec: string) => {
    const next = rewriteSpecifier(fileRepoPath, spec);
    if (next === spec) return whole;
    count += 1;
    return `${quote}${next}${quote}`;
  });
  return { text, count };
}

const DOC_RE = new RegExp(
  `v2/core/(${[...byFrom.keys()].sort((a, b) => b.length - a.length).join('|')})(?![\\w-])`,
  'g',
);

/** Tài liệu, template, json: đổi mọi `v2/core/<cũ>` thành `v2/core/<tầng>/<mới>`. */
export function rewriteDocs(source: string): { text: string; count: number } {
  let count = 0;
  const text = source.replace(DOC_RE, (_w, from: string) => {
    count += 1;
    const m = byFrom.get(from)!;
    return `v2/core/${m.tier}/${m.name}`;
  });
  return { text, count };
}

/** Manifest sau khi dời: thêm `tier`, đặt `style` theo tầng, `family` là `<tầng>/<tên>`. */
/** Kiểu service của lõi mà plop dùng (`style` cũ trước khi chia tầng). */
export const SERVICE_KINDS = ['engine', 'abstract-services', 'orchestrator'];

export function rewriteManifest(move: CoreMove, json: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(json)) {
    if (key === 'family') out.family = `${move.tier}/${move.name}`;
    else if (key === 'style') {
      out.style = TIER_STYLE[move.tier];
      // Kiểu service cũ (plop dùng để chọn template) giữ ở `serviceKind`
      if (typeof value === 'string' && SERVICE_KINDS.includes(value)) out.serviceKind = value;
    }
    else out[key] = typeof value === 'string' ? rewriteDocs(value).text : value;
    if (key === 'layer') out.tier = move.tier;
  }
  if (!('tier' in out)) out.tier = move.tier;
  if (!('style' in out)) out.style = TIER_STYLE[move.tier];
  return out;
}
