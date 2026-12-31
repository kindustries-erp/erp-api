import * as ExcelJS from 'exceljs';

import {
  reconCase,
  reconVoucher,
} from '../testing/reconciliation-garage.fixtures';
import { workFixture } from '../testing/reconciliation-garage-work.fixtures';
import { reconEntityKey } from './reconciliation-garage-changes.helper';
import { parseReconciliationGarageFile } from './reconciliation-garage-parse.helper';
import { voucherTexts } from './reconciliation-garage-snapshot.helper';
import { buildWorkSnapshot } from './reconciliation-garage-work-cases.helper';
import {
  changedSinceExport,
  readWorkRows,
} from './reconciliation-garage-work-changes.helper';
import {
  checkWorkDebtRooms,
  checkWorkInvoices,
  type WorkInvoiceContext,
} from './reconciliation-garage-work-checks.helper';
import { workColumnLetter } from './reconciliation-garage-work-columns';
import { buildWorkRows } from './reconciliation-garage-work-rows.helper';
import { buildReconciliationGarageWorkbook } from './reconciliation-garage-workbook.helper';

type Fill = (key: string, row: number, value: ExcelJS.CellValue) => void;
const ACCESS = { invoices: true, bank: true, cash: true };

/** Xuất file, sửa sheet Đối soát, đọc lại. `rowOf` trả số hàng đầu của một khoản. */
async function upload(
  change: (
    fill: Fill,
    rowOf: (debtId: string) => number,
    blank: number,
  ) => void,
) {
  const { cases, sources } = workFixture();
  const rows = buildWorkRows(cases, sources);
  const work = buildWorkSnapshot(cases, rows, sources.debts, ACCESS);
  const buffer = await buildReconciliationGarageWorkbook({
    batchId: 'b1',
    rows: [],
    work: { cases, rows, sources, access: ACCESS },
  });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const ws = wb.getWorksheet('Đối soát')!;
  change(
    (key, row, value) => {
      ws.getCell(`${workColumnLetter('work', key)}${row}`).value = value;
    },
    (debtId) => 4 + rows.findIndex((r) => r.debtId === debtId),
    4 + rows.length,
  );
  const parsed = await parseReconciliationGarageFile(
    Buffer.from(await wb.xlsx.writeBuffer()),
  );
  const current = {
    vouchers: new Map(),
    groups: new Map(cases.map((c) => [c.id, []])),
  };
  const read = readWorkRows({
    snapshot: {
      rows: [],
      cases: Object.fromEntries(
        cases.map((c) => [c.id, reconCase({ id: c.id, code: c.code })]),
      ),
      work,
    },
    rows: parsed.workRows!,
    current,
  });
  return { parsed, current, ...read };
}

describe('readWorkRows', () => {
  it('file chưa sửa: không có thay đổi, không đọc hai sheet cũ', async () => {
    const r = await upload(() => undefined);
    expect(r.parsed.rows).toEqual([]);
    expect([r.changes, r.invoices, r.errors]).toEqual([[], [], []]);
  });

  it('điền ba ô phiếu mới ở hạng mục còn nợ: tạo phiếu trả đúng khoản', async () => {
    const r = await upload((fill, rowOf) => {
      const row = rowOf('d5');
      fill('newDate', row, new Date('2026-12-20T00:00:00Z'));
      fill('newAmount', row, 300_000);
      fill('newMethod', row, 'Chuyển khoản');
      fill('statementCode', row, 'NH-7');
    });
    expect(r.errors).toEqual([]);
    expect(r.changes).toEqual([
      expect.objectContaining({
        kind: 'CREATE',
        groupId: 'c1',
        draft: expect.objectContaining({
          voucherType: 'PAYMENT',
          transDate: '2026-12-20',
          amount: 300_000,
          managementCode: 'NH-7',
          paymentContent: '6.1. HH môi giới',
          status: 'PAID',
          debtLine: {
            debtId: 'd5',
            partyType: 'COMMISSION_BROKER',
            partyKey: '',
          },
        }),
      }),
    ]);
  });

  it('hàng trống cuối sheet: tìm khoản theo Mã PDV, Hạng mục, Đối tượng', async () => {
    const r = await upload((fill, _rowOf, blank) => {
      const lines: [string, string, string][] = [
        ['PDV-1', 'Chi nhà cung cấp', 'thợ sơn'],
        ['PDV-1', 'Chi nhà cung cấp', 'Người lạ'],
        ['PDV-X', 'Thu khách hàng', ''],
      ];
      lines.forEach(([code, category, party], i) => {
        fill('caseCode', blank + i, code);
        fill('category', blank + i, category);
        fill('party', blank + i, party || null);
        fill('invoiceCode', blank + i, 'K26-77');
      });
    });
    expect(r.invoices).toEqual([
      expect.objectContaining({
        code: 'K26-77',
        debt: expect.objectContaining({ id: 'd3' }),
      }),
    ]);
    expect(r.errors.map((e) => e.message)).toEqual([
      expect.stringContaining('Người lạ'),
      expect.stringContaining('PDV-X'),
    ]);
  });

  it('gắn sao kê cho phiếu có sẵn; sao kê đứng một mình là lỗi', async () => {
    const r = await upload((fill, rowOf) => {
      fill('statementCode', rowOf('d1') + 1, 'NH-2');
      fill('statementCode', rowOf('d4'), 'NH-3');
    });
    expect(r.changes).toEqual([
      expect.objectContaining({
        kind: 'LINK_ADD',
        target: 'MANAGEMENT',
        voucherId: 'v2',
        after: 'NH-2',
      }),
    ]);
    expect(r.errors).toHaveLength(1);
  });

  it('sửa khóa của hàng có sẵn là lỗi; sửa số phải thu, đổi mã chỉ để xem', async () => {
    const r = await upload((fill, rowOf) => {
      fill('party', rowOf('d2'), 'Bảo hiểm khác');
      fill('amount', rowOf('d1'), 5_000_000);
      fill('voucherCode', rowOf('d3'), 'PC-9');
    });
    expect(r.errors[0].message).toContain('Đối tượng');
    expect(r.changes.map((c) => [c.kind, c.field])).toEqual([
      ['MISMATCH', 'debtAmount'],
      ['MISMATCH', 'voucherCode'],
    ]);
  });

  it('thiếu ngày hoặc phương thức của phiếu mới là lỗi', async () => {
    const r = await upload((fill, rowOf) => {
      fill('newAmount', rowOf('d5'), 100);
    });
    expect(r.errors[0].message).toContain('Ngày (phiếu mới)');
  });
});

describe('changedSinceExport', () => {
  it('thứ tự ô khác nhau không tính là đổi; đổi tiền hoặc thêm phiếu thì tính', () => {
    const texts = voucherTexts(reconVoucher());
    const reversed = Object.fromEntries(
      Object.entries(texts).reverse(),
    ) as typeof texts;
    const snapshot = {
      rows: [
        { key: 1, caseId: 'c1', voucherId: 'v1', voucherCode: 'PT-1', texts },
      ],
      cases: { c1: reconCase() },
    } as never;
    const key = reconEntityKey('c1', 'v1');
    const now = (value: typeof texts) => ({
      vouchers: new Map([[key, value]]),
      groups: new Map([['c1', [key]]]),
    });
    expect(changedSinceExport(snapshot, now(reversed)).size).toBe(0);
    expect(
      changedSinceExport(snapshot, now({ ...texts, amount: 1 })).size,
    ).toBe(1);
  });
});

describe('kiểm với hệ thống', () => {
  const room = (over = {}) => ({
    outstanding: 500_000,
    active: true,
    invoiceNeed: 1_000_000,
    ...over,
  });

  it('vượt số còn nợ: nhà cung cấp cảnh báo, hoa hồng là lỗi', async () => {
    const pay = (fill: Fill, row: number, amount: number) => {
      fill('newDate', row, '20/12/2026');
      fill('newAmount', row, amount);
      fill('newMethod', row, 'Tiền mặt');
    };
    const r = await upload((fill, rowOf) => {
      pay(fill, rowOf('d4'), 600_000);
      pay(fill, rowOf('d5'), 600_000);
    });
    const checked = checkWorkDebtRooms(
      r.changes,
      new Map([
        ['d4', room()],
        ['d5', room()],
      ]),
    );
    expect(checked.changes).toHaveLength(1);
    expect(checked.changes[0].draft?.debtLine?.acceptOver).toBe(true);
    expect(checked.warnings.size).toBe(1);
    expect(checked.errors[0].message).toContain('Hoa hồng');
  });

  it('hóa đơn: cấn phần nhỏ hơn giữa còn thiếu và còn lại, trừ dần trong file', () => {
    const { sources } = workFixture();
    const [d1, , , stock, commission] = sources.debts;
    const request = (rowNumber: number, debt: typeof d1) => ({
      rowNumber,
      caseId: 'c1',
      caseCode: 'PDV-1',
      category: debt.category,
      debt,
      code: 'K26-1',
    });
    const match = { id: 'i1', sellerTaxCode: '', room: 1_500_000 };
    const ctx: WorkInvoiceContext = {
      allowed: true,
      matches: new Map([
        ['OUT|K26-1', [match]],
        ['IN|K26-1', [match]],
      ]),
      rooms: new Map([
        ['d1', room()],
        ['d2', room()],
      ]),
      linked: new Map(),
      caseStates: new Map([
        ['c1', { status: 'COMPLETED', isDeleted: false, branchId: null }],
      ]),
      current: { vouchers: new Map(), groups: new Map() },
    };
    const requests = [
      request(4, d1),
      request(5, sources.debts[1]),
      request(6, stock),
      request(7, commission),
    ];
    const out = checkWorkInvoices(requests, ctx);
    expect(out.changes.map((c) => [c.debtId, c.invoiceAmount])).toEqual([
      ['d1', 1_000_000],
      ['d2', 500_000],
    ]);
    expect(out.errors.map((e) => e.rowNumber)).toEqual([7]);
    expect(
      checkWorkInvoices(requests, { ...ctx, allowed: false }).changes,
    ).toEqual([]);
  });
});
