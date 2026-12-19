import AdmZip from 'adm-zip';

import {
  extractProviderXml,
  invoiceFileKeys,
  planInvoiceZip,
  toZipEntries,
  type InvoiceZipSource,
} from './invoice-zip-files.helper';
import {
  invoiceZipFileName,
  invoiceZipFolder,
  uniqueZipPath,
} from './invoice-zip-name.helper';

const invoice = (over: Partial<InvoiceZipSource> = {}): InvoiceZipSource => ({
  id: 'id-1',
  date: '2026-03-05',
  serialNo: 'C26T/AB',
  invoiceNo: '00012',
  totalAmount: '108000.40',
  partnerTaxCode: '0300000001',
  partnerName: 'Công ty A/B',
  pdfFileKey: null,
  xmlFileKey: null,
  pdfFiles: null,
  attachments: [],
  ...over,
});

const zipOf = (files: Record<string, string>): Buffer => {
  const zip = new AdmZip();
  for (const [name, text] of Object.entries(files))
    zip.addFile(name, Buffer.from(text));
  return zip.toBuffer();
};

describe('tên file trong ZIP', () => {
  it('đúng mẫu thư mục và tên file', () => {
    expect(invoiceZipFolder(invoice())).toBe('0300000001 - Công ty A-B');
    expect(invoiceZipFileName(invoice(), 'pdf')).toBe(
      '20260305_C26T_AB_00012_108000.pdf',
    );
    expect(invoiceZipFileName(invoice(), 'pdf', 2)).toBe(
      '20260305_C26T_AB_00012_108000_2.pdf',
    );
  });

  it('thiếu dữ liệu dùng tên thay thế, không thoát được thư mục', () => {
    const bad = invoice({
      date: null,
      serialNo: null,
      invoiceNo: '../../etc/passwd',
      totalAmount: null,
      partnerTaxCode: '..',
      partnerName: '..\\..\\Windows',
    });
    const path = `${invoiceZipFolder(bad)}/${invoiceZipFileName(bad, 'xml')}`;
    expect(path.split('/')).toHaveLength(2);
    expect(path).not.toContain('..');
    expect(path).not.toContain('\\');
    expect(path).toContain('KhongNgay_KhongKyHieu_');
  });

  it('đánh số khi trùng, không phân biệt hoa thường', () => {
    const used = new Set<string>();
    expect(uniqueZipPath('a/X.pdf', used)).toBe('a/X.pdf');
    expect(uniqueZipPath('a/x.pdf', used)).toBe('a/x_2.pdf');
    expect(uniqueZipPath('a/X.pdf', used)).toBe('a/X_3.pdf');
  });
});

describe('chọn file', () => {
  it('PDF gộp các nguồn, bỏ khóa trùng; XML ưu tiên khóa của hóa đơn', () => {
    const source = invoice({
      pdfFileKey: 'p1',
      xmlFileKey: 'x1.zip',
      pdfFiles: [{ key: 'p1' }, { key: 'p2' }, {}],
      attachments: [
        { key: 'p1', name: 'a.PDF', mime: null, size: 10 },
        { key: 'x9', name: 'b.xml', mime: 'application/xml', size: 5 },
      ],
    });
    expect(invoiceFileKeys(source, 'pdf')).toEqual(['p1', 'p2']);
    expect(invoiceFileKeys(source, 'xml')).toEqual(['x1.zip']);
    expect(invoiceFileKeys({ ...source, xmlFileKey: null }, 'xml')).toEqual([
      'x9',
    ]);
    const { tasks, missing } = planInvoiceZip([source], ['pdf']);
    expect(tasks.map(({ key, size, index }) => [key, size, index])).toEqual([
      ['p1', 10, 1],
      ['p2', null, 2],
    ]);
    expect(missing).toEqual([]);
  });

  it('báo hóa đơn không có file theo từng loại', () => {
    const { tasks, missing } = planInvoiceZip([invoice()], ['pdf', 'xml']);
    expect(tasks).toEqual([]);
    expect(missing).toHaveLength(2);
    expect(missing[1]).toContain('không có file XML');
  });
});

describe('XML trong gói ZIP của nhà cung cấp', () => {
  const task = {
    invoice: invoice(),
    type: 'xml' as const,
    key: 'x.zip',
    size: null,
  };

  it('chỉ lấy file .xml, nhiều file thì đánh số', () => {
    const buffer = zipOf({
      'a/1.xml': '<a/>',
      '2.XML': '<b/>',
      'xem.html': 'x',
      '__MACOSX/1.xml': 'rác',
    });
    const entries = toZipEntries(task, buffer, new Set());
    expect(entries.map((entry) => entry.path.split('/')[1])).toEqual([
      '20260305_C26T_AB_00012_108000_1.xml',
      '20260305_C26T_AB_00012_108000_2.xml',
    ]);
  });

  it('XML thường giữ nguyên nội dung', () => {
    const [entry] = toZipEntries(task, Buffer.from('<a/>'), new Set());
    expect(entry.data.toString()).toBe('<a/>');
  });

  it('gói không có XML hoặc vượt giới hạn thì báo lỗi', () => {
    expect(() => extractProviderXml(zipOf({ 'a.html': 'x' }))).toThrow(
      'không có file XML',
    );
    const many = zipOf({ 'a.xml': 'aaaa', 'b.xml': 'bbbb' });
    expect(() =>
      extractProviderXml(many, { maxBytes: 100, maxEntries: 1 }),
    ).toThrow('quá nhiều file');
    expect(() =>
      extractProviderXml(many, { maxBytes: 6, maxEntries: 9 }),
    ).toThrow('quá lớn');
  });
});
