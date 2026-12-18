import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { dirname, join, relative, resolve, sep } from 'path';

/**
 * Ranh giới tầng của V2 (chạy trên CI, không allowlist trừ mục hạch toán chờ task 2.3.2).
 *
 * Core (`src/v2/core/<tầng>/<tên>`) chỉ chứa lõi trừu tượng, chia 4 tầng:
 * - platform: chỉ import platform
 * - engines:  platform, engines
 * - data:     platform, engines, data
 * - flows:    platform, engines, data và `flows/base` (flow này không import flow khác)
 * Core chỉ được import `@/v2/core/**`, `@/common/**` và thư viện ngoài; không import module hay V1.
 *
 * Vai module đọc từ tên:
 * - `*-flow-*`: không import module `-flow-` khác (ghép qua process, phản ứng qua event).
 *   Ngoại lệ: mảnh SQL chỉ đọc (`helpers/*.sql.ts`) của flow khác; lệnh ghi vẫn qua process hoặc event.
 * - `*-process-*`: chỉ module giữ route HTTP (có controller) được import. Process không import ngược
 *   module đó, trừ entity và type (`entities/`, `contracts/`, `*.types.ts`).
 */
const SRC = resolve(__dirname, '..');
const V2 = join(SRC, 'v2');
const CORE = join(V2, 'core');
const MODULES = join(V2, 'modules');

export const TIERS = ['platform', 'engines', 'data', 'flows'] as const;
type Tier = (typeof TIERS)[number];

const TIER_STYLE: Record<Tier, string> = {
  platform: 'platform',
  engines: 'engine',
  data: 'data',
  flows: 'flow',
};

const TIER_IMPORTS: Record<Tier, Tier[]> = {
  platform: ['platform'],
  engines: ['platform', 'engines'],
  data: ['platform', 'engines', 'data'],
  flows: ['platform', 'engines', 'data', 'flows'],
};

/**
 * TẠM THỜI: module còn gọi thẳng `PostingFlowService`. Task 2.3.2 thay bằng event
 * `DOCUMENT_CHANGED` và phải làm rỗng danh sách này.
 */
const POSTING_DIRECT_CALLERS_PENDING = [
  'modules/cashflow-vouchers-management/cashflow-vouchers-management-write.facade.ts',
  'modules/invoices-finance/invoices-finance.service.ts',
  'modules/netoff-flow-finance/services/netoff-after-commit.service.ts',
  'modules/netoff-flow-finance/services/reconciliation-apply.service.ts',
];

/** TẠM THỜI: netoff gọi thẳng posting; task 2.3.2 thay bằng event và xóa mục này. */
const FLOW_EDGES_PENDING = [['netoff-flow-finance', 'posting-flow-finance']];

const IMPORT_RE =
  /(?:\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)(['"])([^'"]+)\1/gm;

/** Lấy các chuỗi import tĩnh, động và require của một file. */
export function importSpecifiers(source: string): string[] {
  return [...source.matchAll(IMPORT_RE)].map((m) => m[2]);
}

/** Đổi chuỗi import thành đường dẫn tuyệt đối trong `src`; thư viện ngoài trả null. */
export function resolveImport(fromFile: string, spec: string): string | null {
  if (spec.startsWith('@/')) return join(SRC, spec.slice(2));
  if (spec.startsWith('.')) return resolve(dirname(fromFile), spec);
  return null;
}

const toPosix = (p: string) => p.split(sep).join('/');
const fromV2 = (p: string) => toPosix(relative(V2, p));

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const child = join(dir, name);
    if (statSync(child).isDirectory()) return tsFiles(child);
    return name.endsWith('.ts') ? [child] : [];
  });
}

const subdirs = (dir: string) =>
  readdirSync(dir).filter((n) => statSync(join(dir, n)).isDirectory());

/** `{tier, name}` của một đường dẫn trong core, hoặc null nếu nằm ngoài core. */
export function coreLocation(
  path: string,
): { tier: string; name: string } | null {
  const rel = toPosix(relative(CORE, path));
  if (rel.startsWith('..')) return null;
  const [tier, name = ''] = rel.split('/');
  return { tier, name };
}

/** Tên module V2 của một đường dẫn, hoặc null. */
export function moduleOf(path: string): string | null {
  const rel = toPosix(relative(MODULES, path));
  if (rel.startsWith('..')) return null;
  return rel.split('/')[0];
}

interface ImportEdge {
  file: string;
  spec: string;
  target: string;
}

function edgesOf(files: string[]): ImportEdge[] {
  return files.flatMap((file) =>
    importSpecifiers(readFileSync(file, 'utf8')).flatMap((spec) => {
      const target = resolveImport(file, spec);
      return target ? [{ file, spec, target }] : [];
    }),
  );
}

const describeEdge = (e: ImportEdge) => `${fromV2(e.file)} -> ${e.spec}`;

/** Vi phạm import của một file core (trả mô tả lỗi, rỗng nếu hợp lệ). */
export function coreImportViolation(
  from: { tier: string; name: string },
  target: string,
): string | null {
  const allowedRoots = [CORE, join(SRC, 'common')];
  if (!allowedRoots.some((root) => !relative(root, target).startsWith('..'))) {
    return 'core chỉ được import @/v2/core và @/common';
  }
  const to = coreLocation(target);
  if (!to) return null;
  const tiers = TIER_IMPORTS[from.tier as Tier];
  if (!tiers) return `tầng lạ: ${from.tier}`;
  if (!tiers.includes(to.tier as Tier)) {
    return `tầng ${from.tier} không được import tầng ${to.tier}`;
  }
  if (
    from.tier === 'flows' &&
    to.tier === 'flows' &&
    to.name !== from.name &&
    to.name !== 'base'
  ) {
    return 'flow chỉ được import flows/base, không import flow khác';
  }
  return null;
}

const MODULE_ROLE = {
  flow: (name: string) => name.includes('-flow-'),
  process: (name: string) => name.includes('-process-'),
};

/** Mảnh SQL chỉ đọc: `helpers/<tên>.sql(.ts)`. */
export const isReadOnlySql = (target: string) =>
  /\/helpers\/[^/]+\.sql(\.ts)?$/.test(toPosix(target));

/** Entity hoặc type: nằm trong `entities/`, `contracts/` hoặc file `*.types.ts`. */
export const isEntityOrType = (target: string) =>
  /\/(entities|contracts)\/|\.types?(\.ts)?$/.test(toPosix(target));

const hasController = (moduleName: string) =>
  tsFiles(join(MODULES, moduleName)).some((f) => f.endsWith('.controller.ts'));

describe('ranh giới tầng V2', () => {
  const coreFiles = tsFiles(CORE);
  const moduleFiles = tsFiles(MODULES);
  const moduleEdges = edgesOf(moduleFiles);

  it('nhận đúng chuỗi import và luật tầng', () => {
    expect(
      importSpecifiers(
        "import a from '@/x';\nexport * from './y';\nconst z = await import('../z');\nimport 'side';",
      ),
    ).toEqual(['@/x', './y', '../z', 'side']);
    const at = (p: string) => join(CORE, p);
    const engine = { tier: 'engines', name: 'xlsx' };
    expect(coreImportViolation(engine, at('platform/base/x'))).toBeNull();
    expect(coreImportViolation(engine, at('data/items/x'))).toMatch(/tầng/);
    expect(coreImportViolation(engine, join(MODULES, 'm/x'))).toMatch(/core/);
    const flow = { tier: 'flows', name: 'netoff' };
    expect(coreImportViolation(flow, at('flows/base/x'))).toBeNull();
    expect(coreImportViolation(flow, at('flows/debts/x'))).toMatch(/flow/);
    expect(isReadOnlySql('/m/netoff-flow-finance/helpers/ledger.sql')).toBe(
      true,
    );
    expect(isReadOnlySql('/m/netoff-flow-finance/services/a.service')).toBe(
      false,
    );
    expect(isEntityOrType('/m/goods-receipts-garage/entities/r.entity')).toBe(
      true,
    );
    expect(isEntityOrType('/m/goods-receipts-garage/r.module')).toBe(false);
  });

  it('core chỉ có 4 tầng, mỗi thư mục có manifest khớp tầng', () => {
    expect(subdirs(CORE).sort()).toEqual([...TIERS].sort());
    const wrong = TIERS.flatMap((tier) =>
      subdirs(join(CORE, tier)).flatMap((name) => {
        const path = join(CORE, tier, name, 'core.manifest.json');
        if (!existsSync(path)) return [`${tier}/${name}: thiếu manifest`];
        const m = JSON.parse(readFileSync(path, 'utf8'));
        const expected = {
          tier,
          style: TIER_STYLE[tier],
          family: `${tier}/${name}`,
        };
        return Object.entries(expected)
          .filter(([key, value]) => m[key] !== value)
          .map(([key, value]) => `${tier}/${name}: ${key} phải là ${value}`);
      }),
    );
    expect(wrong).toEqual([]);
  });

  it('core theo ma trận tầng, không import module hay V1', () => {
    const wrong = edgesOf(coreFiles).flatMap((edge) => {
      const reason = coreImportViolation(coreLocation(edge.file)!, edge.target);
      return reason ? [`${describeEdge(edge)}: ${reason}`] : [];
    });
    expect(wrong).toEqual([]);
  });

  it('module -flow- không import module -flow- khác', () => {
    const wrong = moduleEdges.filter((e) => {
      const from = moduleOf(e.file);
      const to = moduleOf(e.target);
      return (
        from &&
        to &&
        from !== to &&
        MODULE_ROLE.flow(from) &&
        MODULE_ROLE.flow(to) &&
        !isReadOnlySql(e.target) &&
        !FLOW_EDGES_PENDING.some(([a, b]) => a === from && b === to)
      );
    });
    expect(wrong.map(describeEdge)).toEqual([]);
  });

  it('chỉ module giữ route được import module -process-, process không import ngược', () => {
    const importers = new Map<string, Set<string>>();
    for (const e of moduleEdges) {
      const from = moduleOf(e.file);
      const to = moduleOf(e.target);
      if (from && to && from !== to && MODULE_ROLE.process(to)) {
        importers.set(to, (importers.get(to) ?? new Set()).add(from));
      }
    }
    const wrong: string[] = [];
    for (const [process, owners] of importers) {
      for (const owner of owners) {
        if (!hasController(owner)) {
          wrong.push(`${owner} không giữ route nhưng import ${process}`);
        }
      }
    }
    for (const e of moduleEdges) {
      const from = moduleOf(e.file);
      const to = moduleOf(e.target);
      if (
        from &&
        to &&
        MODULE_ROLE.process(from) &&
        importers.get(from)?.has(to) &&
        !isEntityOrType(e.target)
      ) {
        wrong.push(`${describeEdge(e)}: process import ngược module giữ route`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('chỉ posting-flow-finance dùng PostingFlowService (trừ danh sách chờ 2.3.2)', () => {
    const users = moduleFiles
      .filter((f) => !f.endsWith('.spec.ts'))
      .filter((f) => moduleOf(f) !== 'posting-flow-finance')
      .filter((f) => /\bPostingFlowService\b/.test(readFileSync(f, 'utf8')))
      .map(fromV2)
      .sort();
    expect(users).toEqual(POSTING_DIRECT_CALLERS_PENDING);
  });
});
