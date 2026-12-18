import {
  isPdfBuffer,
  mergeDetectedLookup,
  needsLookupDetection,
  originalPdfKey,
  readTemplateDigit,
  runPool,
  sinvoiceInvoiceNo,
  sinvoiceTemplateCode,
} from './original-pdf.helper';

describe('original-pdf.helper', () => {
  it('key PDF gốc cố định theo id', () => {
    expect(originalPdfKey('abc')).toBe('invoices/pdf/abc.pdf');
  });

  it('nhận đúng PDF theo chữ ký %PDF', () => {
    expect(isPdfBuffer(Buffer.from('%PDF-1.7 xxxxx'))).toBe(true);
    expect(isPdfBuffer(Buffer.from('<html>xxxxxxxx'))).toBe(false);
    expect(isPdfBuffer(null)).toBe(false);
  });

  it('templateCode lấy KHMSHDon trong XML, mặc định 1, env ghi đè', () => {
    const xml =
      '<TTChung><KHMSHDon>2</KHMSHDon><KHHDon>C26TGA</KHHDon></TTChung>';
    expect(readTemplateDigit(xml)).toBe('2');
    expect(sinvoiceTemplateCode(xml)).toBe('2/001');
    expect(sinvoiceTemplateCode('')).toBe('1/001');
    expect(sinvoiceTemplateCode(xml, ' 1/002 ')).toBe('1/002');
  });

  it('số HĐ S-Invoice = ký hiệu + số', () => {
    expect(sinvoiceInvoiceNo('C26TGA', '1853')).toBe('C26TGA1853');
    expect(sinvoiceInvoiceNo(null, '7')).toBe('7');
  });

  it('runPool giới hạn số việc song song và chạy đủ', async () => {
    let active = 0;
    let peak = 0;
    const seen: number[] = [];
    await runPool([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 2));
      seen.push(n);
      active--;
    });
    expect(peak).toBe(3);
    expect(seen.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});

describe('mergeDetectedLookup / needsLookupDetection', () => {
  const vin = {
    providerCode: 'VINFAST',
    lookupCode: 'S2hRU$Fv',
    lookupUrl:
      'https://e-invoice-tt78.vingroup.net/HomVinNoLogin/SearchByFkey/',
  };

  it('NCC đã lưu là OTHER thì lấy NCC dò từ XML', () => {
    const stored = {
      providerCode: 'OTHER',
      lookupCode: 'S2hRU$Fv',
      lookupUrl: null,
    };
    expect(needsLookupDetection(stored)).toBe(true);
    expect(mergeDetectedLookup(stored, vin)).toEqual(vin);
  });

  it('link VinFast cũ (SearchBySalt) được thay bằng link mới', () => {
    const stored = {
      providerCode: 'VINFAST',
      lookupCode: 'SQoKhQ',
      lookupUrl: 'https://e-invoice-tt78.vingroup.net/TraCuu/SearchBySalt',
    };
    expect(needsLookupDetection(stored)).toBe(true);
    expect(mergeDetectedLookup(stored, vin)).toEqual({
      ...vin,
      lookupCode: 'SQoKhQ',
    });
  });

  it('NCC cụ thể đã lưu thì giữ, chỉ điền phần thiếu', () => {
    const stored = {
      providerCode: 'MISA',
      lookupCode: null,
      lookupUrl: 'https://x',
    };
    expect(
      mergeDetectedLookup(stored, {
        providerCode: 'OTHER',
        lookupCode: 'ABC',
        lookupUrl: null,
      }),
    ).toEqual({
      providerCode: 'MISA',
      lookupCode: 'ABC',
      lookupUrl: 'https://x',
    });
    expect(
      needsLookupDetection({
        providerCode: 'MISA',
        lookupCode: 'A',
        lookupUrl: 'https://x',
      }),
    ).toBe(false);
  });

  it('XML cũng không nhận ra NCC thì giữ OTHER', () => {
    const stored = { providerCode: 'OTHER', lookupCode: 'A', lookupUrl: null };
    expect(
      mergeDetectedLookup(stored, {
        providerCode: 'OTHER',
        lookupCode: null,
        lookupUrl: null,
      }),
    ).toEqual(stored);
  });
});
