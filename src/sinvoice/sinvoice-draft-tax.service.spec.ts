import { SinvoiceService } from './sinvoice.service';

type Payload = { itemInfo: Array<{ taxPercentage: number }> };

/** Chỉ dựng phần `createDraft` cần; lời gọi sang Viettel được thay bằng hàm giả. */
function setup(rates: Array<{ rate: string; effectiveFrom: string }>) {
  const service = Object.create(SinvoiceService.prototype) as SinvoiceService;
  const callViettel = jest.fn((_path: string, _payload: Payload) =>
    Promise.resolve({}),
  );
  Object.assign(service, {
    getConfig: () =>
      Promise.resolve({ supplierTaxCode: '0100000000', apiUrl: 'http://x' }),
    draftRepo: { manager: { find: () => Promise.resolve(rates) } },
    callViettel,
    syncDraftsFromViettel: () => Promise.resolve({ synced: 0, changed: false }),
  });
  return { service, callViettel };
}

describe('SinvoiceService.createDraft: thuế suất', () => {
  it('dòng không gửi thuế theo mức đang cài, dòng đã có thuế (kể cả 0) giữ nguyên', async () => {
    const { service, callViettel } = setup([
      { rate: '10', effectiveFrom: '2020-01-01' },
    ]);
    await service.createDraft({
      lines: [
        { quantity: 1, unitPrice: 1000 },
        { quantity: 1, unitPrice: 1000, taxRate: 5 },
        { quantity: 1, unitPrice: 1000, taxRate: 0 },
      ],
    } as never);
    expect(
      callViettel.mock.calls[0][1].itemInfo.map((i) => i.taxPercentage),
    ).toEqual([10, 5, 0]);
  });

  it('chưa cài mức nào thì báo lỗi, không ngầm lấy 0%', async () => {
    const { service, callViettel } = setup([]);
    await expect(
      service.createDraft({ lines: [{ quantity: 1, unitPrice: 1 }] } as never),
    ).rejects.toThrow('Chưa cài đặt thuế suất VAT mặc định');
    expect(callViettel).not.toHaveBeenCalled();
  });
});
