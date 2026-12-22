import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import {
  CORE_MOVES,
  mapPath,
  rewriteCode,
  rewriteDocs,
  rewriteManifest,
  rewriteSpecifier,
} from './move-v2-cores.lib';

/** Chạy từ thư mục erp-api: bunx jest --rootDir .agents/skills/erp-api-structure/scripts */
const CORE_DIR = join(process.cwd(), 'src/v2/core');

describe('CORE_MOVES', () => {
  it('phủ đủ core: trước khi dời khớp mọi thư mục *-core, sau khi dời mọi đích đều có', () => {
    const dirs = readdirSync(CORE_DIR).filter(
      (d) => d.endsWith('-core') && statSync(join(CORE_DIR, d)).isDirectory(),
    );
    if (dirs.length) {
      expect(CORE_MOVES.map((m) => m.from).sort()).toEqual(dirs.sort());
      return;
    }
    const missing = CORE_MOVES.filter(
      (m) => !statSync(join(CORE_DIR, m.tier, m.name), { throwIfNoEntry: false })?.isDirectory(),
    );
    expect(missing).toEqual([]);
  });

  it('38 core chia đúng số lượng theo tầng và không trùng đích', () => {
    const count = (t: string) => CORE_MOVES.filter((m) => m.tier === t).length;
    expect([count('platform'), count('engines'), count('data'), count('flows')]).toEqual([
      10, 8, 14, 6,
    ]);
    const targets = CORE_MOVES.map((m) => `${m.tier}/${m.name}`);
    expect(new Set(targets).size).toBe(targets.length);
  });

  it('bỏ hậu tố -core và -flow-core', () => {
    const name = (from: string) => CORE_MOVES.find((m) => m.from === from);
    expect(name('netoff-flow-core')).toMatchObject({ tier: 'flows', name: 'netoff' });
    expect(name('cashflow-links-flow-core')).toMatchObject({ tier: 'flows', name: 'cashflow-links' });
    expect(name('reconciliation-core')).toMatchObject({ tier: 'engines', name: 'reconciliation' });
    expect(name('base-core')).toMatchObject({ tier: 'platform', name: 'base' });
  });
});

describe('mapPath', () => {
  it('dời đường dẫn trong core, giữ nguyên phần còn lại', () => {
    expect(mapPath('src/v2/core/debts-core/engines/debt-balance.engine.ts')).toBe(
      'src/v2/core/flows/debts/engines/debt-balance.engine.ts',
    );
    expect(mapPath('src/v2/core/rbac-core')).toBe('src/v2/core/platform/rbac');
    expect(mapPath('src/v2/modules/cashflow-garage/a.ts')).toBe('src/v2/modules/cashflow-garage/a.ts');
  });
});

describe('rewriteSpecifier', () => {
  it('alias @/', () => {
    expect(rewriteSpecifier('src/x.ts', '@/v2/core/netoff-flow-core')).toBe('@/v2/core/flows/netoff');
    expect(rewriteSpecifier('src/x.ts', '@/v2/core/xlsx-core/import/a')).toBe(
      '@/v2/core/engines/xlsx/import/a',
    );
    expect(rewriteSpecifier('src/x.ts', '@/common/a')).toBe('@/common/a');
  });

  it('import tương đối giữa hai core khác tầng', () => {
    expect(
      rewriteSpecifier(
        'src/v2/core/debts-core/entities/base-debt.entity.ts',
        '../../base-core/entities/core-audited.entity',
      ),
    ).toBe('../../../platform/base/entities/core-audited.entity');
  });

  it('import tương đối trong cùng core giữ nguyên', () => {
    expect(
      rewriteSpecifier('src/v2/core/debts-core/services/a.service.ts', '../contracts/debts-core.contract'),
    ).toBe('../contracts/debts-core.contract');
  });

  it('file ngoài core import tương đối vào core', () => {
    expect(
      rewriteSpecifier(
        'src/migrations/m.spec.ts',
        '../v2/core/employees-core/entities/base-employee.entity',
      ),
    ).toBe('../v2/core/data/employees/entities/base-employee.entity');
  });

  it('file trong core import tương đối ra ngoài core', () => {
    expect(rewriteSpecifier('src/v2/core/items-core/index.ts', '../../../common/x')).toBe(
      '../../../../common/x',
    );
  });
});

describe('rewriteCode / rewriteDocs', () => {
  it('viết lại import, jest.mock và đếm số chỗ', () => {
    const src = [
      "import { A } from '@/v2/core/debts-core';",
      "jest.mock('@/v2/core/rbac-core/guards');",
      "import { B } from '@/v2/modules/x';",
    ].join('\n');
    const out = rewriteCode('src/v2/modules/y/a.ts', src);
    expect(out.count).toBe(2);
    expect(out.text).toContain("'@/v2/core/flows/debts'");
    expect(out.text).toContain("'@/v2/core/platform/rbac/guards'");
  });

  it('tài liệu: đổi v2/core/<cũ> nhưng không đụng tên khác có cùng tiền tố', () => {
    const out = rewriteDocs('Xem `src/v2/core/cases-core/index.ts` và v2/core/cases-coreX.');
    expect(out.text).toBe('Xem `src/v2/core/data/cases/index.ts` và v2/core/cases-coreX.');
    expect(out.count).toBe(1);
  });
});

describe('rewriteManifest', () => {
  it('thêm tier sau layer, đổi style và family, sửa barrel, giữ permissionPattern', () => {
    const move = CORE_MOVES.find((m) => m.from === 'netoff-flow-core')!;
    const out = rewriteManifest(move, {
      schemaVersion: 1,
      layer: 'api',
      family: 'netoff-flow-core',
      style: 'orchestrator',
      barrel: 'src/v2/core/netoff-flow-core/index.ts',
      permissionPattern: 'netoff-flow-core',
    });
    expect(Object.keys(out)).toEqual([
      'schemaVersion',
      'layer',
      'tier',
      'family',
      'style',
      'serviceKind',
      'barrel',
      'permissionPattern',
    ]);
    expect(out).toMatchObject({
      layer: 'api',
      tier: 'flows',
      family: 'flows/netoff',
      style: 'flow',
      serviceKind: 'orchestrator',
      barrel: 'src/v2/core/flows/netoff/index.ts',
      permissionPattern: 'netoff-flow-core',
    });
  });

  it('style cũ không phải kiểu service (v2-core) thì không ghi serviceKind', () => {
    const move = CORE_MOVES.find((m) => m.from === 'xlsx-core')!;
    const out = rewriteManifest(move, { layer: 'api', style: 'v2-core' });
    expect(out).toEqual({ layer: 'api', tier: 'engines', style: 'engine' });
  });
});
