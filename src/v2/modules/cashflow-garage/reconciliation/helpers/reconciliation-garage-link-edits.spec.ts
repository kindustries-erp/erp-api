import { workFixture } from '../testing/reconciliation-garage-work.fixtures';
import {
  checkReconciliationGarageManagementLinks,
  freedManagements,
  managementLinkCodes,
  type ReconciliationGarageVoucherLinkInfo,
} from './reconciliation-garage-links.helper';
import { buildWorkSnapshot } from './reconciliation-garage-work-cases.helper';
import { readWorkRows } from './reconciliation-garage-work-changes.helper';
import {
  checkWorkInvoices,
  type WorkInvoiceContext,
} from './reconciliation-garage-work-checks.helper';
import type { WorkParsedRow } from './reconciliation-garage-work-parse.helper';
import { buildWorkRows } from './reconciliation-garage-work-rows.helper';
import { WORK_CATEGORY_LABELS } from './reconciliation-garage-work.types';

/** Hàng đầu của khoản `debtId` với các ô bị sửa, đọc như trên web (hoặc như file Excel). */
function read(
  debtId: string,
  edit: WorkParsedRow['cells'],
  canEditLinks = true,
) {
  const { cases, sources } = workFixture();
  const rows = buildWorkRows(cases, sources);
  const work = buildWorkSnapshot(cases, rows, sources.debts, {
    invoices: true,
    bank: true,
    cash: true,
  });
  const current = {
    vouchers: new Map(),
    groups: new Map(cases.map((c) => [c.id, [] as string[]])),
  };
  const row = work.rows.find((r) => r.debtId === debtId)!;
  const cells = Object.fromEntries(
    Object.entries({
      caseCode: row.caseCode,
      category: WORK_CATEGORY_LABELS[row.category],
      party: row.party,
      rowKey: row.key,
      amount: row.amount,
      voucherCode: row.voucherCode,
      statementCode: row.statementCode,
      invoiceCode: row.invoiceCode,
      ...edit,
    }).filter(([, v]) => v !== null),
  ) as WorkParsedRow['cells'];
  const out = readWorkRows({
    snapshot: { cases: { c1: { id: 'c1' } }, rows: [], work } as never,
    rows: [{ rowNumber: row.key, cells }],
    current,
    canEditLinks,
  });
  return { ...out, current };
}

const voucher = (
  id: string,
  managementId: string | null,
): ReconciliationGarageVoucherLinkInfo => ({
  id,
  voucherType: 'RECEIPT',
  amount: 3_000_000,
  status: 'PAID',
  isDeleted: false,
  managementId,
});
const line = (id: string, code: string, used: number) => ({
  id,
  voucher_code: code,
  source_type: 'BANK',
  voucher_type: 'RECEIPT',
  amount: 3_000_000,
  branch_id: null,
  branch_ids: [],
  used_by_others: used,
});

describe('đổi, gỡ sao kê đã gắn', () => {
  const check = (
    changes: ReturnType<typeof read>['changes'],
    vouchers: ReconciliationGarageVoucherLinkInfo[],
    lines: ReturnType<typeof line>[],
  ) => {
    const byId = new Map(vouchers.map((v) => [v.id, v]));
    return checkReconciliationGarageManagementLinks(changes, {
      managements: new Map(lines.map((l) => [l.voucher_code, l])) as never,
      vouchers: byId,
      caseStates: new Map(),
      usedByCode: freedManagements(changes, byId),
    });
  };

  it('đổi mã và xóa mã trên web thành thay đổi ghi được; file Excel thì chỉ để xem', () => {
    const changed = read('d1', { statementCode: 'NH-2' }).changes;
    expect(changed).toMatchObject([
      { kind: 'LINK_CHANGE', before: 'NH-1', after: 'NH-2', voucherId: 'v1' },
    ]);
    expect(managementLinkCodes(changed)).toEqual(['NH-1', 'NH-2']);
    expect(read('d1', { statementCode: '' }).changes).toMatchObject([
      { kind: 'LINK_REMOVE', before: 'NH-1', after: null },
    ]);
    expect(read('d1', { statementCode: 'NH-2' }, false).changes).toMatchObject([
      { kind: 'MISMATCH' },
    ]);
  });

  it('hai phiếu hoán đổi sao kê: tiền nhả ra được tính cho nhau', () => {
    const [first] = read('d1', { statementCode: 'NH-2' }).changes;
    const second = {
      ...first,
      id: 'x',
      voucherId: 'v2',
      before: 'NH-2',
      after: 'NH-1',
    };
    const vouchers = [voucher('v1', 'm1'), voucher('v2', 'm2')];
    const lines = [
      line('m1', 'NH-1', 3_000_000),
      line('m2', 'NH-2', 3_000_000),
    ];
    const both = check([first, second], vouchers, lines);
    expect(both.errors).toEqual([]);
    expect(both.changes).toMatchObject([
      { managementId: 'm2', previous: { managementId: 'm1' } },
      { managementId: 'm1', previous: { managementId: 'm2' } },
    ]);
    expect(check([first], vouchers, lines).errors[0].message).toContain(
      'vượt số tiền',
    );
  });

  it('sao kê của phiếu đã đổi so với trang: báo làm mới', () => {
    const { changes } = read('d1', { statementCode: '' });
    const out = check(changes, [voucher('v1', 'm7')], [line('m1', 'NH-1', 0)]);
    expect(out.changes).toEqual([]);
    expect(out.errors[0].message).toContain('hãy làm mới số liệu');
  });
});

describe('đổi, gỡ hóa đơn đã gắn', () => {
  const use = {
    linkId: 'lk',
    linkType: 'OUT' as const,
    note: null,
    allocations: [{ id: 'a1', amount: 4_000_000 }],
  };
  const check = (
    { invoices, current }: ReturnType<typeof read>,
    over: Partial<WorkInvoiceContext> = {},
  ) =>
    checkWorkInvoices(invoices, {
      allowed: true,
      matches: new Map([
        ['OUT|K26-5', [{ id: 'i5', sellerTaxCode: '', room: 9_000_000 }]],
      ]),
      rooms: new Map([
        ['d1', { outstanding: 0, active: true, invoiceNeed: 0 }],
      ]),
      linked: new Map(),
      caseStates: new Map([
        ['c1', { status: 'COMPLETED', isDeleted: false, branchId: null }],
      ]),
      current,
      uses: new Map(invoices.map((r) => [r.rowNumber, use])),
      ...over,
    });

  it('đổi: khoản đã đủ hóa đơn vẫn nhận hóa đơn mới bằng phần vừa nhả', () => {
    const out = check(read('d1', { invoiceCode: 'K26-5' }));
    expect(out.errors).toEqual([]);
    expect(out.changes).toMatchObject([
      {
        kind: 'LINK_CHANGE',
        before: 'K26-1',
        after: 'K26-5',
        invoiceId: 'i5',
        invoiceAmount: 4_000_000,
        previous: {
          invoiceId: 'i1',
          debtId: 'd1',
          allocations: use.allocations,
        },
      },
    ]);
  });

  it('gỡ: không cần tra hóa đơn mới; hóa đơn không còn gắn thì báo làm mới', () => {
    const removed = read('d1', { invoiceCode: '' });
    expect(check(removed).changes).toMatchObject([
      { kind: 'LINK_REMOVE', after: null, previous: { linkId: 'lk' } },
    ]);
    expect(check(removed, { uses: new Map() }).errors[0].message).toContain(
      'không còn gắn',
    );
  });
});
