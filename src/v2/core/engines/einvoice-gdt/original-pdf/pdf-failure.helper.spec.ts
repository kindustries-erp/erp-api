import { classifyPdfFailure } from './pdf-failure.helper';

describe('classifyPdfFailure', () => {
  it('ưu tiên failKind adapter báo, rồi fatal', () => {
    expect(classifyPdfFailure({ failKind: 'not_found', fatal: true })).toBe(
      'not_found',
    );
    expect(classifyPdfFailure({ fatal: true, error: 'timeout' })).toBe(
      'manual',
    );
  });

  it.each([
    ['Không tìm thấy hóa đơn trên cổng HILO với mã tra cứu: X', 'not_found'],
    [
      'Cổng Vingroup kích hoạt lá chắn bảo mật F5 BIG-IP / Cloudflare WAF',
      'manual',
    ],
    ['Cổng EasyInvoice yêu cầu nhập Captcha xác thực', 'manual'],
    ['Cổng Viettel S-Invoice yêu cầu xác thực phiên tra cứu', 'manual'],
    ['Chưa có adapter tự động cho nhà cung cấp BKAV', 'manual'],
    ['Không có XML hoặc XML không chứa link tải PDF (DownloadPdf)', 'manual'],
    ['Thiếu mã số bí mật tra cứu của Viettel', 'manual'],
    ['Lỗi kết nối cổng HILO: fetch failed', 'retryable'],
    ['Tải PDF từ cổng MISA thất bại (HTTP 502)', 'retryable'],
    [undefined, 'retryable'],
  ])('%s → %s', (error, kind) => {
    expect(classifyPdfFailure({ error })).toBe(kind);
  });
});
