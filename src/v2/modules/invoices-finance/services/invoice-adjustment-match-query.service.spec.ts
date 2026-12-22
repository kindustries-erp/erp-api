import { InvoiceAdjustmentMatchQueryService } from './invoice-adjustment-match-query.service';

const row = (over: object) => ({
  id: 'a',
  direction: 'OUT',
  invoice_no: '1840',
  serial_no: 'C26TGA',
  invoice_date: '2026-10-05',
  seller_tax_code: '0318',
  partner_tax_code: null,
  partner_name: 'Khách A',
  tax_invoice_status: 3,
  total_amount: -527214,
  adjustment_amount: 0,
  adjustment_count: 0,
  effective_amount: -527214,
  paid_amount: 0,
  remaining_amount: -527214,
  linked: false,
  related_invoice_no: null,
  related_serial_no: null,
  description: null,
  lines: [],
  ...over,
});
const NOTE =
  'Hóa đơn điều chỉnh giảm 527.214 cho hóa đơn điện tử mẫu 1, ký hiệu C26TGA, số 1827 lập ngày 30/09/2026';

describe('InvoiceAdjustmentMatchQueryService', () => {
  it('đọc số hóa đơn gốc trong nội dung khi cột riêng còn trống', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([row({ lines: [NOTE] })])
      .mockResolvedValueOnce([
        row({
          id: 'o',
          invoice_no: '01827',
          serial_no: '1C26TGA',
          invoice_date: '2026-09-30',
          tax_invoice_status: 5,
          total_amount: 527214,
          effective_amount: 527214,
          paid_amount: 100,
        }),
      ]);
    const service = new InvoiceAdjustmentMatchQueryService({ query } as any);
    const [suggestion] = await service.suggestions({ direction: 'OUT' });
    expect(query.mock.calls[0][1]).toEqual(['OUT', null]);
    expect(query.mock.calls[1][1]).toEqual([['OUT'], ['0318'], ['1827']]);
    expect(suggestion).toMatchObject({
      basis: 'REFERENCE',
      relatedInvoiceNo: '1827',
      adjusting: { id: 'a', totalAmount: -527214 },
      original: { id: 'o', effectiveAmount: 527214, netOffAmount: 100 },
    });
  });

  it('không còn hóa đơn chờ ghép thì không tìm hóa đơn gốc', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const service = new InvoiceAdjustmentMatchQueryService({ query } as any);
    expect(await service.suggestions({})).toEqual([]);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('tìm hóa đơn gốc: từ khóa qua tham số, mặc định 20 dòng', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const service = new InvoiceAdjustmentMatchQueryService({ query } as any);
    await service.candidates({ adjusting_id: 'a', search: ' 18%' });
    expect(query.mock.calls[0][1]).toEqual(['a', '%18\\%%', 20]);
  });
});
