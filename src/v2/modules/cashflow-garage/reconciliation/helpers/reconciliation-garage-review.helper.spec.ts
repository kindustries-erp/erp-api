import type { ReconciliationGarageChange } from './reconciliation-garage-changes.helper';
import { buildReconciliationGarageReview } from './reconciliation-garage-review.helper';
import type { ReconciliationGarageUploadedRow } from './reconciliation-garage-rows.helper';
import type {
  ReconciliationGarageCaseInfo,
  ReconciliationGarageExportSnapshot,
  ReconciliationGarageTexts,
} from './reconciliation-garage.types';

const info = (id: string, code: string): ReconciliationGarageCaseInfo => ({
  id,
  code,
  accountKey: 'MAIN',
  branchId: 'b1',
  status: 'OPEN',
  plate: `51A-${id}`,
  customer: `Khách ${id}`,
  caseDate: '2026-12-01',
  caseTotal: 1000,
  received: 0,
  outstanding: 1000,
});

const texts = (amount: number): ReconciliationGarageTexts =>
  ({
    voucherType: 'Thu',
    amount,
    note: '',
  }) as unknown as ReconciliationGarageTexts;

const snapshot: ReconciliationGarageExportSnapshot = {
  cases: { c2: info('c2', 'GR-PDV-002'), c1: info('c1', 'GR-PDV-001') },
  rows: [
    {
      key: 1,
      caseId: 'c1',
      voucherId: 'v1',
      voucherCode: 'PT-1',
      texts: texts(100),
    },
    {
      key: 2,
      caseId: 'c1',
      voucherId: 'v2',
      voucherCode: 'PT-2',
      texts: texts(200),
    },
    {
      key: 3,
      caseId: 'c2',
      voucherId: 'v3',
      voucherCode: 'PT-3',
      texts: texts(300),
    },
  ],
  invoices: [
    {
      key: 1,
      caseId: 'c2',
      linkId: 'l1',
      invoiceId: 'i1',
      texts: {
        direction: 'Ra',
        serialNo: 'K26',
        invoiceNo: '7',
        sellerTaxCode: '',
      },
    },
  ],
};

const change = (
  over: Partial<ReconciliationGarageChange>,
): ReconciliationGarageChange => ({
  id: 'x',
  kind: 'CREATE',
  groupId: 'c1',
  entityId: null,
  field: null,
  before: null,
  after: null,
  current: null,
  conflict: false,
  rowNumber: null,
  fields: null,
  caseCode: '',
  voucherCode: null,
  draft: null,
  managementId: null,
  groupSignature: '',
  ...over,
});

const uploaded = (
  rowNumber: number,
  caseId: string,
  voucherId: string | null,
): ReconciliationGarageUploadedRow => ({
  rowNumber,
  key: null,
  caseId,
  voucherId,
  texts: texts(0),
  draft: null,
});

describe('buildReconciliationGarageReview', () => {
  const review = buildReconciliationGarageReview({
    snapshot,
    parsedRows: [
      {
        rowNumber: 6,
        cells: { rowKey: 1, caseCode: 'GR-PDV-001', amount: 100 },
      },
      {
        rowNumber: 7,
        cells: { rowKey: 2, caseCode: 'GR-PDV-001', amount: 250 },
      },
      { rowNumber: 8, cells: { caseCode: 'GR-PDV-001', amount: 50 } },
      { rowNumber: 9, cells: { caseCode: 'GR-PDV-001', amount: 70 } },
      { rowNumber: 10, cells: { caseCode: 'GR-PDV-002', amount: 1 } },
      { rowNumber: 11, cells: { caseCode: 'GR-PDV-999', amount: 1 } },
    ],
    workRows: null,
    invoiceRows: [
      {
        rowNumber: 5,
        cells: { caseCode: 'GR-PDV-002', serialNo: 'XX', invoiceNo: '1' },
      },
    ],
    uploaded: [
      uploaded(6, 'c1', 'v1'),
      uploaded(7, 'c1', 'v2'),
      uploaded(8, 'c1', null),
      uploaded(9, 'c1', null),
    ],
    current: {
      vouchers: new Map([
        ['c1:v1', texts(100)],
        ['c1:v2', texts(200)],
      ]),
      groups: new Map(),
    },
    changes: [
      change({
        id: 'mismatch:c1:v2:amount',
        kind: 'MISMATCH',
        entityId: 'c1:v2',
        field: 'amount',
        before: '200',
        after: '250',
        current: '200',
        rowNumber: 7,
      }),
      change({ id: 'create:8', rowNumber: 8 }),
      change({
        id: 'create:9',
        rowNumber: 9,
        conflict: true,
        warning: {
          message:
            'Mã sao kê "BNK-404" không tồn tại. Phiếu sẽ tạo mà không gắn sao kê',
          hint: 'gợi ý',
        },
      }),
      change({
        id: 'missing:c2:v3',
        kind: 'MISSING',
        groupId: 'c2',
        entityId: 'c2:v3',
      }),
      change({
        id: 'invoice:missing:l1',
        kind: 'MISSING',
        groupId: 'c2',
        entityId: 'i1',
        target: 'INVOICE',
      }),
    ],
    errors: [
      {
        rowNumber: 10,
        message: 'PDV GR-PDV-002 đã hủy',
        hint: 'bỏ dòng',
        sheet: 'RECON',
      },
      {
        rowNumber: 11,
        message: 'Mã PDV "GR-PDV-999" không có',
        hint: 'mã',
        sheet: 'RECON',
      },
      {
        rowNumber: 5,
        message: 'Hóa đơn: Không tìm thấy hóa đơn XX 1',
        hint: 'Hóa đơn V2',
        sheet: 'INVOICE',
      },
      { rowNumber: 0, message: 'lỗi không gắn dòng' },
    ],
  });
  const row = (id: string) =>
    review.groups.flatMap((g) => g.rows).find((r) => r.id === id)!;

  it('nhóm theo PDV theo thứ tự file; dòng không ra PDV nằm nhóm cuối', () => {
    expect(review.groups.map((g) => g.caseCode)).toEqual([
      'GR-PDV-002',
      'GR-PDV-001',
      '',
    ]);
    expect(review.groups[0]).toMatchObject({
      caseId: 'c2',
      plate: '51A-c2',
      customer: 'Khách c2',
      outstanding: 1000,
      counts: { error: 2, warning: 0, change: 2 },
    });
    expect(review.groups[2].caseId).toBeNull();
    expect(review.groups[2].rows.map((r) => r.id)).toEqual([
      'RECON:0',
      'RECON:11',
    ]);
  });

  it('trạng thái từng dòng và id thay đổi', () => {
    expect(
      review.groups[1].rows.map((r) => [r.id, r.status, r.changeIds]),
    ).toEqual([
      ['RECON:6', 'UNCHANGED', []],
      ['RECON:7', 'MISMATCH', ['mismatch:c1:v2:amount']],
      ['RECON:8', 'CREATE', ['create:8']],
      ['RECON:9', 'WARNING', ['create:9']],
    ]);
    expect(review.counts).toEqual({
      cases: 2,
      rows: 10,
      error: 4,
      warning: 1,
      create: 1,
      link: 0,
      mismatch: 1,
      missing: 2,
      unchanged: 1,
    });
  });

  it('ô file, ô hệ thống và thông báo kèm gợi ý', () => {
    expect(row('RECON:7')).toMatchObject({
      cells: { amount: 250 },
      current: { amount: 200 },
      messages: [
        { level: 'INFO', text: expect.stringContaining('"200" → "250"') },
      ],
    });
    expect(row('RECON:8').current).toBeNull();
    expect(row('RECON:9').messages).toEqual([
      {
        level: 'WARNING',
        text: expect.stringContaining('BNK-404'),
        hint: 'gợi ý',
      },
    ]);
    expect(row('INVOICE:5')).toMatchObject({
      sheet: 'INVOICE',
      status: 'ERROR',
      messages: [{ level: 'ERROR', hint: 'Hóa đơn V2' }],
    });
  });

  it('dòng bị xóa khỏi file: không số dòng, ô lấy từ lúc tải file', () => {
    expect(row('missing:missing:c2:v3')).toMatchObject({
      rowNumber: null,
      status: 'MISSING',
      cells: { caseCode: 'GR-PDV-002', voucherCode: 'PT-3', amount: 300 },
    });
    expect(row('missing:invoice:missing:l1')).toMatchObject({
      sheet: 'INVOICE',
      cells: { serialNo: 'K26', invoiceNo: '7' },
    });
  });

  it('phiếu mới xung đột (không có cảnh báo riêng): thành cảnh báo kèm gợi ý tải file mới', () => {
    const out = buildReconciliationGarageReview({
      snapshot,
      parsedRows: [{ rowNumber: 8, cells: { caseCode: 'GR-PDV-001' } }],
      workRows: null,
      invoiceRows: null,
      uploaded: [uploaded(8, 'c1', null)],
      current: { vouchers: new Map(), groups: new Map() },
      changes: [change({ id: 'create:8', rowNumber: 8, conflict: true })],
      errors: [],
    });
    expect(out.groups[0].rows[0]).toMatchObject({
      status: 'WARNING',
      messages: [
        { level: 'WARNING', hint: expect.stringContaining('làm mới số liệu') },
      ],
    });
  });
});
