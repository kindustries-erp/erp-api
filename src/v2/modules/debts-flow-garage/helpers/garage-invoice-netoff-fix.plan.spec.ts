import {
  buildNetoffNotes,
  invoiceKey,
  planNetoffFix,
  type NetoffFixFacts,
  type NetoffFixTarget,
} from './garage-invoice-netoff-fix.plan';
import {
  INVOICE_NETOFF_FIX_TARGETS,
  INVOICE_NETOFF_FIX_NONGARAGE_TARGETS,
  INVOICE_NETOFF_FIX_CLEANUP_TARGETS,
  INVOICE_NETOFF_FIX_SETS,
  INVOICE_NETOFF_FIX_WO_TARGETS,
  NETOFF_FIX_SETS_WITHOUT_NOTES,
} from './garage-invoice-netoff-fix.targets';

const t = (
  invoiceNo: string,
  bankRef: string,
  amount: number,
  action: 'ADD' | 'REMOVE',
): NetoffFixTarget => ({
  invoiceNo,
  serialNo: 'S',
  bankRef,
  amount,
  action,
  reason: '',
});

const facts = (over: Partial<NetoffFixFacts> = {}): NetoffFixFacts => ({
  invoices: new Map([
    [invoiceKey('S', '1'), { id: 'i1', total: 100, status: 4, netoff: 100 }],
    [invoiceKey('S', '2'), { id: 'i2', total: 100, status: 2, netoff: 0 }],
  ]),
  banks: new Map([['B', { id: 'b', credit: 100, netoff: 100, isLoan: false }]]),
  existing: new Map([[`${invoiceKey('S', '1')}|B`, 100]]),
  ...over,
});

describe('planNetoffFix', () => {
  it('chuyển cấn trừ từ HĐ bị thay thế sang HĐ thay thế: gỡ trước rồi thêm', () => {
    const plan = planNetoffFix(
      [t('2', 'B', 100, 'ADD'), t('1', 'B', 100, 'REMOVE')],
      facts(),
    );
    expect(plan.errors).toEqual([]);
    expect(plan.steps.map((s) => `${s.kind}:${s.target.invoiceNo}`)).toEqual([
      'DELETE:1',
      'INSERT:2',
    ]);
  });

  it('không cho cấn trừ vào HĐ bị thay thế hoặc bị hủy', () => {
    const f = facts({
      existing: new Map(),
      banks: new Map([
        ['B', { id: 'b', credit: 100, netoff: 0, isLoan: false }],
      ]),
    });
    f.invoices.set(invoiceKey('S', '1'), {
      id: 'i1',
      total: 100,
      status: 4,
      netoff: 0,
    });
    expect(planNetoffFix([t('1', 'B', 50, 'ADD')], f).errors[0]).toMatch(
      /bị thay thế/,
    );
  });

  it('chặn vượt sao kê khi chưa gỡ dòng cũ', () => {
    expect(planNetoffFix([t('2', 'B', 100, 'ADD')], facts()).errors[0]).toMatch(
      /vượt sao kê/,
    );
  });

  it('chặn vượt HĐ', () => {
    const f = facts({
      banks: new Map([
        ['B', { id: 'b', credit: 500, netoff: 100, isLoan: false }],
      ]),
    });
    expect(planNetoffFix([t('2', 'B', 150, 'ADD')], f).errors[0]).toMatch(
      /vượt HĐ/,
    );
  });

  it('chặn sao kê vay vốn', () => {
    const f = facts({
      banks: new Map([
        ['B', { id: 'b', credit: 500, netoff: 0, isLoan: true }],
      ]),
    });
    expect(planNetoffFix([t('2', 'B', 10, 'ADD')], f).errors[0]).toMatch(
      /vay vốn/,
    );
  });

  it('chạy lại không đổi gì (idempotent)', () => {
    const f = facts({
      invoices: new Map([
        [invoiceKey('S', '1'), { id: 'i1', total: 100, status: 4, netoff: 0 }],
        [
          invoiceKey('S', '2'),
          { id: 'i2', total: 100, status: 2, netoff: 100 },
        ],
      ]),
      existing: new Map([[`${invoiceKey('S', '2')}|B`, 100]]),
    });
    const plan = planNetoffFix(
      [t('1', 'B', 100, 'REMOVE'), t('2', 'B', 100, 'ADD')],
      f,
    );
    expect(plan.errors).toEqual([]);
    expect(plan.steps.every((s) => s.kind === 'SKIP')).toBe(true);
  });

  it('báo lỗi khi số tiền cấn trừ hiện có khác kế hoạch', () => {
    const f = facts({ existing: new Map([[`${invoiceKey('S', '1')}|B`, 90]]) });
    expect(planNetoffFix([t('1', 'B', 100, 'REMOVE')], f).errors[0]).toMatch(
      /hiện có 90/,
    );
  });

  it('danh sách duyệt: mỗi dòng sao kê cộng đúng số tiền vào', () => {
    const sum = (ref: string) =>
      INVOICE_NETOFF_FIX_TARGETS.filter(
        (x) => x.bankRef === ref && x.action === 'ADD',
      ).reduce((s, x) => s + x.amount, 0);
    expect(sum('8681cN0C-89ikJDKZr')).toBe(8_418_800);
    expect(sum('8683CXbM-87lIr7ODq')).toBe(2_700_000);
    expect(sum('FT26152637989980')).toBe(4_400_000);
  });

  it('đợt WO: chuyển cấn trừ 486 sang 1016, dòng 1078 cộng đúng số tiền', () => {
    const rem = INVOICE_NETOFF_FIX_WO_TARGETS.filter(
      (x) => x.action === 'REMOVE',
    );
    const add = INVOICE_NETOFF_FIX_WO_TARGETS.filter(
      (x) => x.action === 'ADD' && x.bankRef === 'FT26154832029001',
    );
    expect(rem.map((x) => x.invoiceNo)).toEqual(['486']);
    expect(add.map((x) => x.invoiceNo)).toEqual(['1016']);
    expect(add[0].amount).toBe(rem[0].amount);
  });

  it('buildNetoffNotes: mỗi HĐ và sao kê có ghi chú nối hai chiều', () => {
    const n = buildNetoffNotes(INVOICE_NETOFF_FIX_WO_TARGETS);
    expect(n.invoices.get(invoiceKey('C26TGA', '486'))).toMatch(
      /Đã gỡ cấn trừ sao kê FT26154832029001/,
    );
    expect(n.invoices.get(invoiceKey('C26TGA', '1016'))).toMatch(
      /Cấn trừ sao kê FT26154832029001/,
    );
    expect(n.banks.get('FT26154832029001')).toMatch(
      /Đã gỡ cấn trừ HĐ 486.*Cấn trừ HĐ 1016/,
    );
    expect(n.banks.get('FT26156398635517')).toMatch(/Cấn trừ HĐ 1078/);
  });

  it('đợt nongarage: 2156 ↔ FT26311807893092 đủ 1.080.000, set không ghi chú', () => {
    expect(INVOICE_NETOFF_FIX_NONGARAGE_TARGETS).toHaveLength(1);
    const [t] = INVOICE_NETOFF_FIX_NONGARAGE_TARGETS;
    expect([t.invoiceNo, t.bankRef, t.amount, t.action]).toEqual([
      '2156',
      'FT26311807893092',
      1_080_000,
      'ADD',
    ]);
    expect(INVOICE_NETOFF_FIX_SETS.nongarage).toBe(
      INVOICE_NETOFF_FIX_NONGARAGE_TARGETS,
    );
    expect(NETOFF_FIX_SETS_WITHOUT_NOTES).toContain('nongarage');
    expect(NETOFF_FIX_SETS_WITHOUT_NOTES).not.toContain('wo');
  });

  it('đợt cleanup: đổi số tiền cùng cặp (REMOVE rồi ADD) và chuyển 134 → 21', () => {
    const facts = {
      invoices: new Map([
        [
          'C25TGA-134',
          { id: 'i134', total: 1_157_055, status: 4, netoff: 1_157_055 },
        ],
        ['C26TGA-21', { id: 'i21', total: 1_171_122, status: 2, netoff: 0 }],
        [
          'C26TGA-1344',
          { id: 'i1344', total: 2_086_200, status: 1, netoff: 2_086_201 },
        ],
      ]),
      banks: new Map([
        [
          'FT26015869222100',
          { id: 'b1', credit: 1_157_055, netoff: 1_157_055, isLoan: false },
        ],
        [
          'FT26259092020451',
          { id: 'b2', credit: 50_616_145, netoff: 48_324_965, isLoan: false },
        ],
      ]),
      existing: new Map([
        ['C25TGA-134|FT26015869222100', 1_157_055],
        ['C26TGA-1344|FT26259092020451', 2_086_201],
      ]),
    };
    const plan = planNetoffFix(INVOICE_NETOFF_FIX_CLEANUP_TARGETS, facts);
    expect(plan.errors).toEqual([]);
    expect(plan.steps.map((x) => x.kind)).toEqual([
      'DELETE',
      'DELETE',
      'INSERT',
      'INSERT',
    ]);
    expect(INVOICE_NETOFF_FIX_SETS.cleanup).toBe(
      INVOICE_NETOFF_FIX_CLEANUP_TARGETS,
    );
  });
});
