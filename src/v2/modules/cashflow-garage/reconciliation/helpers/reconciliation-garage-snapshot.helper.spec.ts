import {
  buildReconciliationGarageSnapshot,
  voucherTexts,
} from './reconciliation-garage-snapshot.helper';
import {
  reconCase,
  reconVoucher,
} from '../testing/reconciliation-garage.fixtures';
import { reconciliationGarageInvoiceLabels } from './reconciliation-garage-case-row.helper';

describe('buildReconciliationGarageSnapshot', () => {
  it('mỗi PDV: phiếu có sẵn rồi 1 dòng trống, khóa dòng liên tục', () => {
    const { snapshot, sheet } = buildReconciliationGarageSnapshot({
      cases: [reconCase(), reconCase({ id: 'c2', code: 'GR-PDV-002' })],
      vouchers: [reconVoucher()],
    });
    expect(snapshot.rows.map((r) => [r.key, r.caseId, r.voucherId])).toEqual([
      [1, 'c1', 'v1'],
      [2, 'c1', null],
      [3, 'c2', null],
    ]);
    // Mỗi PDV: dòng PDV (không vào ảnh chụp), phiếu, 1 dòng trống.
    expect(sheet.map((r) => r.rowKey)).toEqual(['CASE:c1', 1, 2, 'CASE:c2', 3]);
    expect(sheet[0]).toMatchObject({
      stt: 1,
      caseCode: 'GR-PDV-001',
      licensePlate: '30A-1',
      customerName: 'Anh A',
    });
    expect(sheet[3]).toMatchObject({ stt: 2, caseCode: 'GR-PDV-002' });
    expect(sheet[1]).toMatchObject({
      caseCode: 'GR-PDV-001',
      voucherCode: 'PT-001',
      type: 'Thu',
      payer: 'KH',
      partner: 'Anh A',
      amount: 300,
      status: 'Đã thu chi',
      rowKey: 1,
    });
    expect(sheet[1].licensePlate).toBeUndefined();
    expect(sheet[2]).toMatchObject({ caseCode: 'GR-PDV-001', voucherCode: '' });
    expect(sheet[2].type).toBeUndefined();
    expect(Object.keys(snapshot.cases)).toEqual(['c1', 'c2']);
  });

  it('phiếu chi không ghi bên trả; trạng thái hủy có nhãn riêng', () => {
    expect(
      voucherTexts(
        reconVoucher({
          voucherType: 'PAYMENT',
          payerType: 'KH',
          status: 'CANCELLED',
        }),
      ),
    ).toMatchObject({ type: 'Chi', payer: '', status: 'Đã hủy' });
  });
});

describe('dòng PDV theo Chi tiết trong kỳ', () => {
  it('lấy số liệu PnL thô (ngày ISO, workbook tự định dạng), hóa đơn đã gắn', () => {
    const { sheet } = buildReconciliationGarageSnapshot({
      cases: [reconCase()],
      vouchers: [],
      pnl: new Map([
        [
          'c1',
          {
            caseId: 'c1',
            caseCode: 'GR-PDV-001',
            licensePlate: '30A-99',
            customerName: 'Anh B',
            classification: 'Bảo hiểm',
            completedDate: '2026-12-10',
            serviceRevenue: 100,
            partsRevenue: 200,
            vatAmount: 30,
            revenue: 300,
            partsCost: 120,
            otherCost: 0,
            commissionAmount: 0,
            cost: 120,
            grossProfit: 180,
            marginRate: 0.6,
            branchName: 'CN1',
            receivableBalance: 50,
          },
        ],
      ]),
      invoiceLabels: reconciliationGarageInvoiceLabels([
        {
          caseId: 'c1',
          linkId: 'l1',
          invoiceId: 'i1',
          linkType: 'OUT',
          serialNo: '1C26TAA',
          invoiceNo: '12',
          sellerTaxCode: '',
        },
        {
          caseId: 'c1',
          linkId: 'l2',
          invoiceId: 'i2',
          linkType: 'IN',
          serialNo: 'K26',
          invoiceNo: '7',
          sellerTaxCode: '0101',
        },
      ]),
    });
    expect(sheet[0]).toMatchObject({
      licensePlate: '30A-99',
      customerName: 'Anh B',
      completedDate: '2026-12-10',
      revenue: 300,
      marginRate: 0.6,
      receivableBalance: 50,
      branchName: 'CN1',
      linkedInvoices: '1C26TAA-12, K26-7',
      rowKey: 'CASE:c1',
    });
    expect(sheet[0].customerGroup).toBeUndefined();
  });
});
