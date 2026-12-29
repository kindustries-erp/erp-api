import {
  coreName,
  gradeInvoiceLink,
  gradeReceiptLink,
  type InvoiceLinkInput,
  type ReceiptLinkInput,
} from './reconciliation-grade.rules';

const invoice = (over: Partial<InvoiceLinkInput> = {}): InvoiceLinkInput => ({
  caseCode: 'GR-PDV2607-0018-Copy1',
  casePlate: '51K-000.02',
  caseTotal: 1_840_000,
  linkedTotal: 1_840_000,
  caseCount: 1,
  invoicePlate: '51K00002',
  invoiceText: 'SỬA XE 51K00002 QT GR-PDV2607-0018',
  invoiceAmount: 1_840_000,
  customerDue: 1_840_000,
  insurerDue: 0,
  taxStatus: 1,
  isDeleted: false,
  ...over,
});

const receipt = (
  description: string,
  over: Partial<ReceiptLinkInput> = {},
  line: Partial<ReceiptLinkInput['line']> = {},
): ReceiptLinkInput => ({
  caseCode: 'GR-PDV2607-0061',
  casePlate: '51L00001',
  customerName: 'CÔNG TY TNHH MẪU THỬ NGHIỆM',
  receiptAmount: 1_000_000,
  usedAmount: 1_000_000,
  invoices: [{ invoiceNo: '1236', buyerName: null, amount: 1_000_000 }],
  line: {
    id: 'x',
    code: null,
    sourceType: 'BANK',
    bankAccountId: null,
    date: '2026-07-23',
    amount: 1_000_000,
    senderName: null,
    description,
    isInternal: false,
    usedByOthers: 0,
    usedByCaseCodes: [],
    receiptCodes: [],
    confirmation: null,
    ...line,
  },
  ...over,
});

describe('gradeInvoiceLink', () => {
  it('khớp mã gốc của phiếu Copy và biển số thì đúng', () => {
    expect(gradeInvoiceLink(invoice()).grade).toBe('OK');
  });
  it('hóa đơn hủy hoặc gắn hai phiếu là sai', () => {
    expect(gradeInvoiceLink(invoice({ taxStatus: 6 })).grade).toBe('WRONG');
    expect(gradeInvoiceLink(invoice({ caseCount: 2 })).grade).toBe('WRONG');
  });
  it('khác biển số hoặc lệch tổng thì cần xem', () => {
    const plate = gradeInvoiceLink(invoice({ invoicePlate: '60A00003' }));
    expect(plate.grade).toBe('REVIEW');
    const diff = gradeInvoiceLink(invoice({ linkedTotal: 1_861_600 }));
    expect(diff.reasons.join()).toContain('21.600');
  });
  it('không khớp gì thì sai', () => {
    expect(
      gradeInvoiceLink(
        invoice({ invoicePlate: null, invoiceText: null, invoiceAmount: 5 }),
      ).grade,
    ).toBe('WRONG');
  });
});

describe('gradeReceiptLink', () => {
  it('có biển số viết rời hoặc số hóa đơn thì đúng', () => {
    expect(gradeReceiptLink(receipt('BT XE 51L 000 01')).grade).toBe('OK');
    expect(gradeReceiptLink(receipt('cty tt hds 1236 cho cty')).grade).toBe(
      'OK',
    );
  });
  it('dòng nội bộ là sai kể cả khi có biển số', () => {
    const r = receipt('Chuyen von noi bo 51L00001', {}, { isInternal: true });
    expect(gradeReceiptLink(r).grade).toBe('WRONG');
  });
  it('chỉ khớp tên hoặc số tiền thì cần xem', () => {
    const r = gradeReceiptLink(receipt('Cty TNHH Mau thu nghiem tt'));
    expect(r.grade).toBe('REVIEW');
    expect(r.reasons).toContain('Đúng tên người trả');
    expect(gradeReceiptLink(receipt('thanh toan')).grade).toBe('REVIEW');
  });
  it('tên ngắn chỉ khớp khi đứng thành từ riêng', () => {
    const abc = { customerName: 'CÔNG TY TNHH ABC VIỆT NAM' };
    const reasons = (text: string) =>
      gradeReceiptLink(receipt(text, abc)).reasons;
    expect(reasons('B/O CONG TY TNHH ABC VIET NAM')).toContain(
      'Đúng tên người trả',
    );
    expect(reasons('dabco ref')).not.toContain('Đúng tên người trả');
  });
  it('dùng vượt số tiền dòng sao kê là sai', () => {
    expect(
      gradeReceiptLink(receipt('51L00001', { usedAmount: 2_000_000 })).grade,
    ).toBe('WRONG');
  });
});

it('coreName bỏ loại hình công ty', () => {
  expect(coreName('CÔNG TY TNHH ABC VIỆT NAM')).toBe('abc');
  expect(coreName('CTY TNHH TM MINHHOA')).toBe('tm minhhoa');
});
