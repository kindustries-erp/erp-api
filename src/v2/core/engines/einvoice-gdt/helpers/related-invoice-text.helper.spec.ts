import { findRelatedInvoiceInTexts } from './related-invoice-text.helper';

describe('findRelatedInvoiceInTexts', () => {
  it.each([
    [
      'Hóa đơn thay thế cho hóa đơn điện tử mẫu 1 ký hiệu C26TGA số 1739 lập ngày 25/09/2026',
      '1739',
    ],
    [
      'Hóa đơn điều chỉnh giảm 2.268.902 cho hóa đơn điện tử mẫu 1, ký hiệu C26TGA, số 1156 lập ngày 30/06/2026',
      '1156',
    ],
    [
      'Hóa đơn điều chỉnh thông tin cho hóa đơn điện tử mẫu 1, ký hiệu C26TGA, số 2186, ngày lập 18/11/2026',
      '2186',
    ],
    ['Hóa đơn thay thế hóa đơn số: 77, ký hiệu: C26TGA', '77'],
  ])('%s', (text, invoiceNo) => {
    expect(findRelatedInvoiceInTexts(['Dầu máy', null, text])).toEqual({
      invoiceNo,
      serialNo: 'C26TGA',
    });
  });

  it('bỏ qua tên hàng và câu thiếu ký hiệu', () => {
    expect(
      findRelatedInvoiceInTexts([
        '50103501 THAY THẾ BÌNH ẮC QUY 12V',
        'Thay thế cảm biến ký hiệu AB12 số 5',
        'Hóa đơn điều chỉnh cho hóa đơn số 12',
        undefined,
      ]),
    ).toBeNull();
  });
});
