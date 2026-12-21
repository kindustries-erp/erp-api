import {
  extractVerificationToken,
  extractVinfastCheckCode,
  isVinfastNotFound,
  isVinfastRejected,
  readVinfastLookupFields,
} from './vinfast-lookup.helper';
import { VINFAST_XML } from './testing/vinfast-invoice.fixtures';

describe('vinfast-lookup.helper', () => {
  it('đọc trường form từ XML: MST người bán, mẫu số /001, ký hiệu, số, Fkey', () => {
    expect(
      readVinfastLookupFields({ invoiceNo: '1', xmlContent: VINFAST_XML }),
    ).toEqual({
      taxCode: '0202357718',
      pattern: '1/001',
      serial: 'K26TAM',
      invoiceNo: '73128',
      fkey: 'SAPFIPSF90823792026K26TAM00073128',
    });
  });

  it('không có XML thì dùng dữ liệu hóa đơn và extraInfo.fkey', () => {
    expect(
      readVinfastLookupFields({
        invoiceNo: '80388',
        serialNo: 'K26TCQ',
        sellerTaxCode: '0202357718',
        extraInfo: { fkey: 'SAPKEY' },
      }),
    ).toEqual({
      taxCode: '0202357718',
      pattern: '1/001',
      serial: 'K26TCQ',
      invoiceNo: '80388',
      fkey: 'SAPKEY',
    });
  });

  it('thiếu Fkey thì trả null', () => {
    const xml = VINFAST_XML.replace(
      /<TTin><TTruong>key<\/TTruong>.*?<\/TTin>/,
      '',
    );
    expect(
      readVinfastLookupFields({ invoiceNo: '1', xmlContent: xml }),
    ).toBeNull();
  });

  it('lấy checkCode thô, giải &amp; trong thuộc tính', () => {
    const html = `<a href="/BaseVin/downloadPDF?checkCode=ab+c/d==&amp;x=1">PDF</a>`;
    expect(extractVinfastCheckCode(html)).toBe('ab+c/d==');
    expect(extractVinfastCheckCode('<p>none</p>')).toBeNull();
  });

  it('nhận diện token, câu không tìm thấy và trang chặn', () => {
    expect(
      extractVerificationToken(
        '<input name="__RequestVerificationToken" type="hidden" value="tok123" />',
      ),
    ).toBe('tok123');
    expect(
      isVinfastNotFound('Không tìm thấy hóa đơn, vui lòng nhập đúng'),
    ).toBe(true);
    expect(isVinfastRejected('<title>Request Rejected</title>')).toBe(true);
    expect(isVinfastRejected('<p>ok</p>')).toBe(false);
    expect(isVinfastRejected('<title>Just a moment...</title>')).toBe(true);
    // Trang bình thường cũng nhúng script Cloudflare này, không phải bị chặn.
    expect(
      isVinfastRejected(
        '<script>window.__CF$cv$params={r:"1"};a.src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"</script>',
      ),
    ).toBe(false);
  });
});
