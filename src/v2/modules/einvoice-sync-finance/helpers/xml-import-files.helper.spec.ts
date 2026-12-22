import { BadRequestException } from '@nestjs/common';
import AdmZip from 'adm-zip';

import {
  buildImportPdfKey,
  cleanBaseName,
  extractImportEntries,
  parseOrphanPdfName,
  pickOrphanCandidate,
  XmlImportErrorItem,
} from './xml-import-files.helper';

describe('xml-import-files.helper', () => {
  it('extractImportEntries: tách xml/pdf, giải nén zip lồng nhau, ghi lỗi zip hỏng', () => {
    const inner = new AdmZip();
    inner.addFile('b.xml', Buffer.from('<b/>'));
    const outer = new AdmZip();
    outer.addFile('inner.zip', inner.toBuffer());
    outer.addFile('a.pdf', Buffer.from('%PDF'));
    outer.addFile('readme.txt', Buffer.from('x'));
    const errors: XmlImportErrorItem[] = [];

    const { xmlEntries, pdfEntries } = extractImportEntries(
      [
        { filename: 'a.xml', buffer: Buffer.from('<a/>') },
        { filename: 'bundle.zip', buffer: outer.toBuffer() },
        { filename: 'broken.zip', buffer: Buffer.from('not a zip') },
      ],
      errors,
    );

    expect(xmlEntries.map((e) => e.filename)).toEqual(['a.xml', 'b.xml']);
    expect(pdfEntries.map((e) => e.filename)).toEqual(['a.pdf']);
    expect(errors).toHaveLength(1);
    expect(errors[0].filename).toBe('broken.zip');
  });

  it('extractImportEntries: ZIP vượt số file, dung lượng hoặc độ sâu thì ném BadRequest (400)', () => {
    const many = new AdmZip();
    for (let i = 0; i < 4; i++) many.addFile(`${i}.xml`, Buffer.from('<x/>'));
    expect(() =>
      extractImportEntries(
        [{ filename: 'm.zip', buffer: many.toBuffer() }],
        [],
        {
          maxEntries: 3,
          maxTotalBytes: 1024,
          maxDepth: 2,
        },
      ),
    ).toThrow(BadRequestException);

    const big = new AdmZip();
    big.addFile('big.xml', Buffer.alloc(4096, 'a'));
    expect(() =>
      extractImportEntries(
        [{ filename: 'b.zip', buffer: big.toBuffer() }],
        [],
        {
          maxEntries: 10,
          maxTotalBytes: 1024,
          maxDepth: 2,
        },
      ),
    ).toThrow(/quá dung lượng/);

    const l3 = new AdmZip();
    l3.addFile('c.xml', Buffer.from('<c/>'));
    const l2 = new AdmZip();
    l2.addFile('l3.zip', l3.toBuffer());
    const l1 = new AdmZip();
    l1.addFile('l2.zip', l2.toBuffer());
    expect(() =>
      extractImportEntries([{ filename: 'l1.zip', buffer: l1.toBuffer() }], []),
    ).toThrow(/lồng quá sâu/);
  });

  it('cleanBaseName: bỏ thư mục, phần mở rộng, chữ thường', () => {
    expect(cleanBaseName('dir/sub\\HD_0001.XML')).toBe('hd_0001');
    expect(cleanBaseName('noext')).toBe('noext');
  });

  it('buildImportPdfKey: cùng mẫu key bản V1', () => {
    const now = new Date('2026-12-05T00:00:00Z');
    expect(
      buildImportPdfKey({
        direction: 'IN',
        invoiceNo: 'AB/12',
        filename: 'hóa đơn.pdf',
        tag: 'orphan',
        now,
      }),
    ).toBe(`invoices/IN/2026/12/AB_12_${now.getTime()}_orphan_h_a___n.pdf`);
  });

  it('parseOrphanPdfName + pickOrphanCandidate: ưu tiên MST rồi ký hiệu', () => {
    const hints = parseOrphanPdfName('x/0101234567_C26TAA_1847.pdf');
    expect(hints.candidateNumbers).toEqual(['0101234567', '26', '1847']);
    expect(hints.serialTokens).toEqual(['c26taa']);

    const base = { direction: 'IN', buyerTaxCode: null };
    const a = { ...base, id: 'a', serialNo: 'C26TAA', sellerTaxCode: '999' };
    const b = { ...base, id: 'b', serialNo: null, sellerTaxCode: '0101234567' };
    const c = { ...base, id: 'c', serialNo: null, sellerTaxCode: null };
    expect(pickOrphanCandidate([c, a, b], hints)?.id).toBe('b');
    expect(pickOrphanCandidate([c, a], hints)?.id).toBe('a');
    expect(pickOrphanCandidate([c], hints)?.id).toBe('c');
    expect(pickOrphanCandidate([], hints)).toBeNull();
  });
});
