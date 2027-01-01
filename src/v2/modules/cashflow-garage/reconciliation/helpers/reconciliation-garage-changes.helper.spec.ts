import type { ManagementRowForGarage } from '../../services/garage-voucher-management-link.service';
import {
  reconCase,
  reconVoucher,
} from '../testing/reconciliation-garage.fixtures';
import {
  buildReconciliationGarageChanges,
  checkReconciliationGarageCreates,
  reconEntityKey,
  textsToFields,
  type ReconciliationGarageCheckContext,
} from './reconciliation-garage-changes.helper';
import type { ReconciliationGarageDraft } from './reconciliation-garage-rows.helper';
import {
  buildReconciliationGarageSnapshot,
  voucherTexts,
} from './reconciliation-garage-snapshot.helper';

const built = buildReconciliationGarageSnapshot({
  cases: [reconCase(), reconCase({ id: 'c2', code: 'GR-PDV-002' })],
  vouchers: [reconVoucher()],
});
const v1Texts = voucherTexts(reconVoucher());
const v1Key = reconEntityKey('c1', 'v1');

const draft = (
  over: Partial<ReconciliationGarageDraft> = {},
): ReconciliationGarageDraft => ({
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

describe('buildReconciliationGarageChanges', () => {
  it('dòng mới thành CREATE kèm mã PDV và phiếu nháp; số tiền dạng 2 chữ số', () => {
    const out = buildReconciliationGarageChanges({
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
    const edited = buildReconciliationGarageChanges({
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
    const removed = buildReconciliationGarageChanges({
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

describe('checkReconciliationGarageCreates', () => {
  const ctx = (
    over: Partial<ReconciliationGarageCheckContext> = {},
  ): ReconciliationGarageCheckContext => ({
    cases: built.snapshot.cases,
    caseStates: new Map([
      ['c1', { status: 'IN_PROGRESS', isDeleted: false, branchId: 'b1' }],
      ['c2', { status: 'CANCELLED', isDeleted: false, branchId: 'b1' }],
    ]),
    managements: new Map([['BNK-1', mgmt()]]),
    ...over,
  });
  const changesFor = (...rows: ReturnType<typeof createRow>[]) =>
    buildReconciliationGarageChanges({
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
    const out = checkReconciliationGarageCreates(
      changes,
      ctx({ extraErrors: new Map([[6, 'không có hoa hồng']]) }),
    );
    expect(out.changes).toEqual([]);
    expect(out.errors).toEqual([
      {
        rowNumber: 3,
        message: expect.stringContaining('không dùng cho phiếu thu'),
        hint: expect.stringContaining('danh sách chọn'),
        sheet: 'RECON',
      },
      {
        rowNumber: 5,
        message: 'PDV GR-PDV-002 đã hủy, không ghi thu chi',
        hint: expect.stringContaining('bỏ dòng này'),
        sheet: 'RECON',
      },
      expect.objectContaining({ rowNumber: 6, message: 'không có hoa hồng' }),
    ]);
    // Không lọc chi nhánh: PDV ở chi nhánh nào cũng tạo được phiếu.
    const other = checkReconciliationGarageCreates(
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
    const out = checkReconciliationGarageCreates(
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
    // Mã dòng tiền không dùng được: vẫn tạo phiếu (không gắn), cảnh báo, mặc định không chọn.
    expect(
      out.changes.map((c) => [
        c.rowNumber,
        c.managementId,
        c.conflict,
        c.warning?.message ?? null,
      ]),
    ).toEqual([
      [3, 'm1', false, null],
      [4, null, true, expect.stringContaining('vượt số tiền')],
      [7, null, true, expect.stringContaining('"BNK-404" không tồn tại')],
      [8, null, true, expect.stringContaining('chỉ gắn được dòng tiền thu')],
    ]);
    expect(out.changes[1].warning?.message).toContain('không gắn sao kê');
    expect(out.changes[1].warning?.hint).toContain('Sổ dòng tiền');
    expect(out.errors).toEqual([]);
    // Dòng bị cảnh báo không tính vào tiền đã dùng của dòng tiền.
    expect(out.usedByCode.get('BNK-1')).toBe(out.changes[0].draft!.amount);
  });

  it('dòng tiền thuộc chi nhánh khác: cảnh báo; lỗi khác vẫn là lỗi dù có mã dòng tiền', () => {
    const out = checkReconciliationGarageCreates(
      changesFor(
        createRow(3, 'c1', draft({ managementCode: 'BNK-1' })),
        createRow(5, 'c2', draft({ managementCode: 'BNK-404' })),
      ),
      ctx({
        managements: new Map([
          ['BNK-1', mgmt({ branch_id: 'b9', branch_ids: ['b9'] })],
        ]),
      }),
    );
    expect(out.changes.map((c) => [c.rowNumber, c.warning?.message])).toEqual([
      [3, expect.stringContaining('chi nhánh khác')],
    ]);
    expect(out.errors).toEqual([
      expect.objectContaining({
        rowNumber: 5,
        message: 'PDV GR-PDV-002 đã hủy, không ghi thu chi',
      }),
    ]);
  });

  it('PDV đổi thu chi sau khi tải file: phiếu mới thành cảnh báo kèm gợi ý; gộp với cảnh báo Mã dòng tiền', () => {
    const changes = changesFor(
      createRow(3, 'c1'),
      createRow(4, 'c1', draft({ managementCode: 'BNK-404' })),
    ).map((c) => (c.kind === 'CREATE' ? { ...c, conflict: true } : c));
    const out = checkReconciliationGarageCreates(changes, ctx());
    const [plain, both] = out.changes.filter((c) => c.kind === 'CREATE');
    expect(plain).toMatchObject({
      conflict: true,
      warning: {
        message: 'PDV đã có thay đổi thu chi sau khi lấy số liệu',
        hint: expect.stringContaining('làm mới số liệu'),
      },
    });
    expect(both.warning?.message).toContain('sau khi lấy số liệu. Mã sao kê');
    expect(both.warning?.hint).toContain('Sổ dòng tiền');
    expect(out.errors).toEqual([]);
  });
});
