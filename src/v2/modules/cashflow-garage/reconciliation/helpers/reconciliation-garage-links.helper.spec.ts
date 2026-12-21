import type { ManagementRowForGarage } from '../../services/garage-voucher-management-link.service';
import type { ReconciliationGarageChange } from './reconciliation-garage-changes.helper';
import {
  checkReconciliationGarageManagementLinks,
  toManagementLinks,
  type ReconciliationGarageVoucherLinkInfo,
} from './reconciliation-garage-links.helper';

const mismatch = (
  over: Partial<ReconciliationGarageChange> = {},
): ReconciliationGarageChange => ({
  id: 'mismatch:c1:v1:managementCode',
  kind: 'MISMATCH',
  groupId: 'c1',
  entityId: 'c1:v1',
  field: 'managementCode',
  before: null,
  after: 'NH-001',
  current: null,
  conflict: false,
  rowNumber: 3,
  fields: null,
  caseCode: 'GR-1',
  voucherCode: 'PT-001',
  draft: null,
  managementId: null,
  groupSignature: 'sig',
  ...over,
});

const management = (
  over: Partial<ManagementRowForGarage> = {},
): ManagementRowForGarage => ({
  id: 'm1',
  voucher_code: 'NH-001',
  source_type: 'BANK',
  voucher_type: 'RECEIPT',
  amount: 1000,
  branch_id: null,
  branch_ids: [],
  used_by_others: 0,
  ...over,
});

const voucher = (
  over: Partial<ReconciliationGarageVoucherLinkInfo> = {},
): ReconciliationGarageVoucherLinkInfo => ({
  id: 'v1',
  voucherType: 'RECEIPT',
  amount: 300,
  status: 'PAID',
  isDeleted: false,
  managementId: null,
  ...over,
});

const ctx = (
  over: Partial<
    Parameters<typeof checkReconciliationGarageManagementLinks>[1]
  > = {},
) => ({
  managements: new Map([['NH-001', management()]]),
  vouchers: new Map([['v1', voucher()]]),
  caseStates: new Map(),
  usedByCode: new Map<string, number>(),
  ...over,
});

describe('toManagementLinks', () => {
  it('chỉ đổi ô mã dòng tiền từ trống sang có, hệ thống vẫn trống', () => {
    const out = toManagementLinks([
      mismatch(),
      mismatch({ id: 'a', before: 'NH-OLD' }),
      mismatch({ id: 'b', current: 'NH-SYS', conflict: true }),
      mismatch({ id: 'c', after: null }),
      mismatch({ id: 'd', field: 'amount' }),
    ]);
    expect(out[0]).toMatchObject({
      kind: 'LINK_ADD',
      target: 'MANAGEMENT',
      voucherId: 'v1',
      conflict: false,
    });
    expect(out.slice(1).map((c) => c.kind)).toEqual([
      'MISMATCH',
      'MISMATCH',
      'MISMATCH',
      'MISMATCH',
    ]);
  });
});

describe('checkReconciliationGarageManagementLinks', () => {
  const links = (over: Partial<ReconciliationGarageChange>[] = [{}]) =>
    toManagementLinks(over.map((o) => mismatch(o)));

  it('hợp lệ: gắn id dòng tiền, cộng tiền đã dùng', () => {
    const c = ctx();
    const out = checkReconciliationGarageManagementLinks(links(), c);
    expect(out.errors).toEqual([]);
    expect(out.changes[0]).toMatchObject({ managementId: 'm1' });
    expect(c.usedByCode.get('NH-001')).toBe(300);
  });

  it('lỗi: mã lạ, sai loại, phiếu hủy, phiếu đã gắn, vượt tiền (tính cả phiếu mới trong file)', () => {
    const cases: [Partial<ReturnType<typeof ctx>>, RegExp][] = [
      [{ managements: new Map() }, /không tồn tại/],
      [
        {
          managements: new Map([
            ['NH-001', management({ voucher_type: 'PAYMENT' })],
          ]),
        },
        /Phiếu thu chỉ gắn/,
      ],
      [
        { vouchers: new Map([['v1', voucher({ status: 'CANCELLED' })]]) },
        /đã hủy/,
      ],
      [
        { vouchers: new Map([['v1', voucher({ managementId: 'mx' })]]) },
        /dòng tiền khác/,
      ],
      [{ usedByCode: new Map([['NH-001', 800]]) }, /vượt số tiền/],
    ];
    for (const [over, pattern] of cases) {
      const out = checkReconciliationGarageManagementLinks(links(), ctx(over));
      expect(out.changes).toEqual([]);
      expect(out.errors[0]).toEqual({
        rowNumber: 3,
        message: expect.stringMatching(pattern),
        hint: expect.stringContaining('Sổ dòng tiền'),
        sheet: 'RECON',
      });
    }
  });

  it('phiếu chia nhiều PDV: dòng sau cùng mã bỏ qua, khác mã thì lỗi', () => {
    const out = checkReconciliationGarageManagementLinks(
      links([
        {},
        { id: 'x', groupId: 'c2', entityId: 'c2:v1', rowNumber: 6 },
        {
          id: 'y',
          groupId: 'c3',
          entityId: 'c3:v1',
          rowNumber: 8,
          after: 'NH-002',
        },
      ]),
      ctx(),
    );
    expect(out.changes.map((c) => c.id)).toEqual([
      'mismatch:c1:v1:managementCode',
    ]);
    expect(out.errors).toEqual([
      {
        rowNumber: 8,
        message: expect.stringContaining('NH-001'),
        hint: expect.stringContaining('một Mã dòng tiền'),
        sheet: 'RECON',
      },
    ]);
  });

  it('không phải LINK_ADD(MANAGEMENT) thì giữ nguyên', () => {
    const other = mismatch({ id: 'z', field: 'amount' });
    expect(
      checkReconciliationGarageManagementLinks([other], ctx()).changes,
    ).toEqual([other]);
  });
});
