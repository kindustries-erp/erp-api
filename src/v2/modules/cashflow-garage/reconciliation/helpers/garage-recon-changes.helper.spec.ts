import type { ManagementRowForGarage } from '../../services/garage-voucher-management-link.service';
import { reconCase, reconVoucher } from '../testing/garage-recon.fixtures';
import {
  buildGarageReconChanges,
  checkGarageReconCreates,
  reconEntityKey,
  textsToFields,
  type GarageReconCheckContext,
} from './garage-recon-changes.helper';
import type { GarageReconDraft } from './garage-recon-rows.helper';
import {
  buildGarageReconSnapshot,
  voucherTexts,
} from './garage-recon-snapshot.helper';

const built = buildGarageReconSnapshot({
  cases: [reconCase(), reconCase({ id: 'c2', code: 'GR-PDV-002' })],
  vouchers: [reconVoucher()],
});
const v1Texts = voucherTexts(reconVoucher());
const v1Key = reconEntityKey('c1', 'v1');

const draft = (over: Partial<GarageReconDraft> = {}): GarageReconDraft => ({
  voucherType: 'RECEIPT',
  transDate: '2026-12-05',
  payerType: null,
  partnerName: null,
  amount: 200,
  paymentMethod: 'Chuyển khoản',
  managementCode: null,
  paymentContent: '2. Tất toán',
  status: 'PAID',
  note: null,
  ...over,
});

const current = (vouchers = new Map([[v1Key, v1Texts]])) => ({
  vouchers,
  groups: new Map([
    ['c1', [...vouchers.keys()]],
    ['c2', []],
  ]),
});

const createRow = (rowNumber: number, caseId: string, d = draft()) => ({
  rowNumber,
  key: null,
  caseId,
  voucherId: null,
  texts: { ...v1Texts, amount: d.amount },
  draft: d,
});

describe('buildGarageReconChanges', () => {
  it('dòng mới thành CREATE kèm mã PDV và phiếu nháp; số tiền dạng 2 chữ số', () => {
    const out = buildGarageReconChanges({
      snapshot: built.snapshot,
      rows: [
        {
          rowNumber: 2,
          key: 1,
          caseId: 'c1',
          voucherId: 'v1',
          texts: v1Texts,
          draft: null,
        },
        createRow(5, 'c2'),
      ],
      current: current(),
    });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      id: 'create:5',
      kind: 'CREATE',
      caseCode: 'GR-PDV-002',
      draft: { amount: 200 },
      conflict: false,
      fields: expect.objectContaining({ amount: '200.00' }),
    });
  });

  it('sửa số tiền phiếu có sẵn → MISMATCH có mã phiếu; xóa dòng → MISSING', () => {
    const edited = buildGarageReconChanges({
      snapshot: built.snapshot,
      rows: [
        {
          rowNumber: 2,
          key: 1,
          caseId: 'c1',
          voucherId: 'v1',
          texts: { ...v1Texts, amount: 250 },
          draft: null,
        },
      ],
      current: current(),
    });
    expect(edited[0]).toMatchObject({
      kind: 'MISMATCH',
      field: 'amount',
      before: '300.00',
      after: '250.00',
      voucherCode: 'PT-001',
      conflict: false,
    });
    const removed = buildGarageReconChanges({
      snapshot: built.snapshot,
      rows: [],
      current: current(new Map()),
    });
    expect(removed[0]).toMatchObject({
      kind: 'MISSING',
      entityId: v1Key,
      conflict: true,
    });
  });

  it('textsToFields: chuỗi rỗng thành null', () => {
    expect(textsToFields({ ...v1Texts, note: '' }).note).toBeNull();
  });
});

const mgmt = (
  over: Partial<ManagementRowForGarage> = {},
): ManagementRowForGarage => ({
  id: 'm1',
  voucher_code: 'BNK-1',
  source_type: 'BANK',
  voucher_type: 'RECEIPT',
  amount: 300,
  branch_id: 'b1',
  branch_ids: ['b1'],
  used_by_others: 0,
  ...over,
});

describe('checkGarageReconCreates', () => {
  const ctx = (
    over: Partial<GarageReconCheckContext> = {},
  ): GarageReconCheckContext => ({
    cases: built.snapshot.cases,
    caseStates: new Map([
      ['c1', { status: 'IN_PROGRESS', isDeleted: false, branchId: 'b1' }],
      ['c2', { status: 'CANCELLED', isDeleted: false, branchId: 'b1' }],
    ]),
    managements: new Map([['BNK-1', mgmt()]]),
    ...over,
  });
  const changesFor = (...rows: ReturnType<typeof createRow>[]) =>
    buildGarageReconChanges({
      snapshot: built.snapshot,
      rows: [
        {
          rowNumber: 2,
          key: 1,
          caseId: 'c1',
          voucherId: 'v1',
          texts: v1Texts,
          draft: null,
        },
        ...rows,
      ],
      current: current(),
    });

  it('PDV hủy, sai luật phiếu, lỗi cần DB: bỏ dòng, trả lỗi', () => {
    const changes = changesFor(
      createRow(3, 'c1', draft({ paymentContent: '9. Phụ tùng / vật tư' })),
      createRow(5, 'c2'),
      createRow(6, 'c1'),
    );
    const out = checkGarageReconCreates(
      changes,
      ctx({ extraErrors: new Map([[6, 'không có hoa hồng']]) }),
    );
    expect(out.changes).toEqual([]);
    expect(out.errors).toEqual([
      {
        rowNumber: 3,
        message: expect.stringContaining('không dùng cho phiếu thu'),
      },
      { rowNumber: 5, message: 'PDV GR-PDV-002 đã hủy, không ghi thu chi' },
      { rowNumber: 6, message: 'không có hoa hồng' },
    ]);
    // Không lọc chi nhánh: PDV ở chi nhánh nào cũng tạo được phiếu.
    const other = checkGarageReconCreates(
      changesFor(createRow(3, 'c1')),
      ctx({
        caseStates: new Map([
          ['c1', { status: 'IN_PROGRESS', isDeleted: false, branchId: null }],
        ]),
      }),
    );
    expect(other.errors).toEqual([]);
  });

  it('mã dòng tiền: gắn id; cộng dồn các dòng trong file khi so số tiền', () => {
    const out = checkGarageReconCreates(
      changesFor(
        createRow(3, 'c1', draft({ managementCode: 'BNK-1' })),
        createRow(4, 'c1', draft({ managementCode: 'BNK-1' })),
        createRow(7, 'c1', draft({ managementCode: 'BNK-404' })),
        createRow(8, 'c1', draft({ managementCode: 'CHI-1' })),
      ),
      ctx({
        managements: new Map([
          ['BNK-1', mgmt()],
          ['CHI-1', mgmt({ id: 'm2', voucher_type: 'PAYMENT' })],
        ]),
      }),
    );
    expect(out.changes.map((c) => [c.rowNumber, c.managementId])).toEqual([
      [3, 'm1'],
    ]);
    expect(out.errors.map((e) => [e.rowNumber, e.message])).toEqual([
      [4, expect.stringContaining('vượt số tiền')],
      [7, 'Mã dòng tiền "BNK-404" không tồn tại'],
      [8, 'Phiếu thu chỉ gắn được dòng tiền thu'],
    ]);
  });
});
