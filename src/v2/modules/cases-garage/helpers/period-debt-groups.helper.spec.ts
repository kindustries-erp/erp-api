import type { LegacyCaseInvoiceInfo } from '../legacy-source/legacy-case-invoice-info.reader';
import {
  buildPeriodDebtGroups,
  type PeriodReceivableLedgerRow,
} from './period-debt-groups.helper';

const row = (
  over: Partial<PeriodReceivableLedgerRow>,
): PeriodReceivableLedgerRow => ({
  caseId: 'c1',
  partyType: 'CUSTOMER',
  licensePlate: '51A-1',
  caseCode: 'GR-1',
  customerCode: 'KH1',
  customerName: 'Nguyễn Văn A',
  originalAmount: 1000,
  settledAmount: 0,
  balanceAmount: 1000,
  dueDate: '2026-11-01',
  ...over,
});

const info = (over: Partial<LegacyCaseInvoiceInfo>): LegacyCaseInvoiceInfo => ({
  vatTotal: 0,
  vatCustomer: 0,
  vatInsurer: 0,
  insuranceCar: false,
  invoices: [],
  ...over,
});

const invoice = (
  no: string,
  buyerName: string,
  buyerTaxCode = '',
  totalAmount = 0,
) => ({
  invoiceId: `i${no}`,
  invoiceNo: no,
  buyerName,
  buyerTaxCode,
  totalAmount,
});

function run(
  rows: PeriodReceivableLedgerRow[],
  infos: Record<string, LegacyCaseInvoiceInfo> = {},
  costs: Record<string, number> = {},
) {
  const sections = buildPeriodDebtGroups({
    rows,
    invoiceInfo: new Map(Object.entries(infos)),
    payableCost: new Map(Object.entries(costs)),
    asOfDate: '2026-12-01',
  });
  return Object.fromEntries(sections.map((s) => [s.key, s]));
}

describe('buildPeriodDebtGroups', () => {
  it('luôn trả đủ ba nhóm theo thứ tự Doanh nghiệp, Cá nhân, Bảo hiểm', () => {
    const out = buildPeriodDebtGroups({
      rows: [],
      invoiceInfo: new Map(),
      payableCost: new Map(),
      asOfDate: '2026-12-01',
    });
    expect(out.map((s) => [s.key, s.title, s.caseCount])).toEqual([
      ['enterprise', 'Thu Khách hàng Doanh nghiệp', 0],
      ['individual', 'Thu Khách hàng Cá nhân', 0],
      ['insurance', 'Thu Bảo hiểm', 0],
    ]);
  });

  it('phiếu có khách và bảo hiểm: tách hai phần, chi phí chia theo tỷ trọng, VAT theo KGara', () => {
    const out = run(
      [
        row({ originalAmount: 2000, balanceAmount: 500, settledAmount: 1500 }),
        row({
          partyType: 'INSURER',
          originalAmount: 6000,
          balanceAmount: 6000,
          settledAmount: 0,
        }),
      ],
      {
        c1: info({
          vatTotal: 800,
          vatInsurer: 600,
          invoices: [invoice('7', 'Bảo hiểm PVI', '0100', 6000)],
        }),
      },
      { c1: 4000 },
    );
    const bh = out.insurance.cases[0];
    expect(bh).toMatchObject({
      payerType: 'Thu BH',
      partnerTitle: 'Bảo hiểm PVI',
      invoiceAndVat: '#7',
      totalAmount: 6000,
      costAmount: 3000,
      hasVat: true,
      shareRate: 0.75,
    });
    const kh = out.individual.cases[0];
    expect(kh).toMatchObject({
      payerType: 'Thu KH',
      partnerTitle: 'Nguyễn Văn A',
      partnerCode: 'KH1',
      invoiceAndVat: 'Không VAT',
      paidAmount: 1500,
      balanceAmount: 500,
      costAmount: 1000,
      hasVat: false,
    });
    expect(out.insurance).toMatchObject({
      withInvoiceAmount: 6000,
      noInvoiceAmount: 0,
    });
  });

  it('một hóa đơn duy nhất khớp phần bảo hiểm (±1.000) của xe bảo hiểm thì là hóa đơn bảo hiểm', () => {
    const out = run(
      [
        row({ originalAmount: 100 }),
        row({ partyType: 'INSURER', originalAmount: 5000 }),
      ],
      {
        c1: info({
          insuranceCar: true,
          invoices: [invoice('9', 'Garage nội bộ', '', 5800)],
        }),
      },
    );
    expect(out.insurance.cases[0].invoiceAndVat).toBe('#9');
    expect(out.individual.cases[0].invoiceAndVat).toBe('Không VAT');
  });

  it('khách có MST hoặc tên tổ chức trên hóa đơn vào nhóm Doanh nghiệp', () => {
    const out = run(
      [
        row({ caseId: 'c1' }),
        row({ caseId: 'c2', customerName: 'Trần B', originalAmount: 3000 }),
      ],
      { c1: info({ invoices: [invoice('1', 'Nhà hàng X', '0312345678')] }) },
    );
    expect(out.enterprise.cases.map((c) => c.caseId)).toEqual(['c1']);
    expect(out.enterprise.cases[0].partnerTitle).toBe('Nhà hàng X');
    expect(out.individual.cases.map((c) => c.caseId)).toEqual(['c2']);
  });

  it('chưa có hóa đơn mà có VAT thì ghi "Chưa HĐ (Có VAT)"', () => {
    const out = run([row({})], { c1: info({ vatTotal: 80 }) });
    expect(out.individual.cases[0]).toMatchObject({
      invoiceAndVat: 'Chưa HĐ (Có VAT)',
      hasVat: true,
    });
    expect(out.individual.noInvoiceAmount).toBe(1000);
  });

  it('tuổi nợ theo ngày gốc tới ngày xuất, chỉ tính phần còn nợ', () => {
    const out = run([
      row({ caseId: 'a', dueDate: '2026-11-01', balanceAmount: 10 }),
      row({ caseId: 'b', dueDate: '2026-10-01', balanceAmount: 20 }),
      row({ caseId: 'c', dueDate: '2026-09-01', balanceAmount: 30 }),
      row({ caseId: 'd', dueDate: '2026-07-01', balanceAmount: 40 }),
      row({ caseId: 'e', dueDate: '2026-07-01', balanceAmount: 0 }),
    ]);
    const days = Object.fromEntries(
      out.individual.cases.map((c) => [
        c.caseId,
        [
          c.maxAgingDays,
          c.aging0_30,
          c.aging31_60,
          c.aging61_90,
          c.agingOver90,
        ],
      ]),
    );
    expect(days).toEqual({
      a: [30, 10, 0, 0, 0],
      b: [61, 0, 0, 20, 0],
      c: [91, 0, 0, 0, 30],
      d: [153, 0, 0, 0, 40],
      e: [153, 0, 0, 0, 0],
    });
  });

  it('đối tác sắp theo phải thu giảm dần; đếm đối tác và xe', () => {
    const out = run([
      row({ caseId: 'c1', customerName: 'A', originalAmount: 100 }),
      row({
        caseId: 'c2',
        customerName: 'B',
        originalAmount: 900,
        licensePlate: '51A-2',
      }),
      row({ caseId: 'c3', customerName: 'A', originalAmount: 50 }),
    ]);
    expect(out.individual.cases.map((c) => c.caseId)).toEqual([
      'c2',
      'c1',
      'c3',
    ]);
    expect(out.individual).toMatchObject({
      partnerCount: 2,
      caseCount: 3,
      vehicleCount: 2,
      totalAmount: 1050,
    });
  });
});
