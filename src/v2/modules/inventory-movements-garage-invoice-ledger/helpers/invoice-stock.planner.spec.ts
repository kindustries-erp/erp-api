import {
  type InvoiceStockPlanInput,
  parseInvoiceStockFrom,
  planInvoiceStock,
} from './invoice-stock.planner';

const input = (
  patch: Partial<InvoiceStockPlanInput> = {},
): InvoiceStockPlanInput => ({
  direction: 'IN',
  invoiceDate: '2026-12-22',
  taxInvoiceStatus: 1,
  enabledFrom: new Date('2026-12-21'),
  links: [{ id: 'l1', status: 'MATCHED', itemCode: 'PT-1', qty: '2.000' }],
  ...patch,
});

describe('parseInvoiceStockFrom', () => {
  it('trống hoặc sai định dạng thì tắt; đọc được ngày ISO', () => {
    expect(parseInvoiceStockFrom(undefined)).toBeNull();
    expect(parseInvoiceStockFrom(' ')).toBeNull();
    expect(parseInvoiceStockFrom('abc')).toBeNull();
    expect(parseInvoiceStockFrom(' 2026-12-21 ')?.toISOString()).toBe(
      '2026-12-21T00:00:00.000Z',
    );
  });
});

describe('planInvoiceStock', () => {
  it('liên kết đã ghép của hóa đơn còn hiệu lực: ghi sổ', () => {
    expect(planInvoiceStock(input())).toEqual({
      eligible: true,
      steps: [{ linkId: 'l1', action: 'POST' }],
    });
  });

  it('chạy lại khi đã ghi sổ: không sinh bước nào', () => {
    const plan = planInvoiceStock(
      input({
        links: [{ id: 'l1', status: 'POSTED', itemCode: 'PT-1', qty: 2 }],
      }),
    );
    expect(plan.steps).toEqual([]);
  });

  it('liên kết thiếu tồn (SHORT) được thử ghi lại; PENDING và IGNORED bỏ qua', () => {
    const plan = planInvoiceStock(
      input({
        direction: 'OUT',
        links: [
          { id: 'l1', status: 'SHORT', itemCode: 'PT-1', qty: 1 },
          { id: 'l2', status: 'PENDING', itemCode: null, qty: 1 },
          { id: 'l3', status: 'IGNORED', itemCode: null, qty: 1 },
        ],
      }),
    );
    expect(plan.steps).toEqual([{ linkId: 'l1', action: 'POST' }]);
  });

  it('không ghi dòng thiếu mã hoặc số lượng không dương', () => {
    const plan = planInvoiceStock(
      input({
        links: [
          { id: 'l1', status: 'MATCHED', itemCode: null, qty: 1 },
          { id: 'l2', status: 'MATCHED', itemCode: 'PT-1', qty: 0 },
        ],
      }),
    );
    expect(plan.steps).toEqual([]);
  });

  it('bước ghi xếp theo mã hàng', () => {
    const plan = planInvoiceStock(
      input({
        links: [
          { id: 'b', status: 'MATCHED', itemCode: 'PT-2', qty: 1 },
          { id: 'a', status: 'MATCHED', itemCode: 'PT-1', qty: 1 },
        ],
      }),
    );
    expect(plan.steps.map((s) => s.linkId)).toEqual(['a', 'b']);
  });

  it.each([
    ['hóa đơn bị thay thế', { taxInvoiceStatus: 4 }],
    ['hóa đơn bị hủy', { taxInvoiceStatus: 6 }],
    ['hóa đơn điều chỉnh', { taxInvoiceStatus: 3 }],
    ['hóa đơn đã xóa', { invoiceDeleted: true }],
    ['chiều lạ', { direction: 'XX' }],
  ])('%s: không ghi mới, đảo liên kết đã ghi sổ', (_name, patch) => {
    const plan = planInvoiceStock(
      input({
        ...patch,
        links: [
          { id: 'l1', status: 'MATCHED', itemCode: 'PT-1', qty: 1 },
          { id: 'l2', status: 'POSTED', itemCode: 'PT-2', qty: 1 },
        ],
      }),
    );
    expect(plan).toEqual({
      eligible: false,
      steps: [{ linkId: 'l2', action: 'REVERSE' }],
    });
  });

  it.each([
    ['chưa đặt ngày bật', { enabledFrom: null }],
    ['hóa đơn trước ngày bật', { invoiceDate: '2026-12-20' }],
  ])('%s: không ghi mới và không đảo sổ đã ghi', (_name, patch) => {
    const plan = planInvoiceStock(
      input({
        ...patch,
        links: [
          { id: 'l1', status: 'MATCHED', itemCode: 'PT-1', qty: 1 },
          { id: 'l2', status: 'POSTED', itemCode: 'PT-2', qty: 1 },
        ],
      }),
    );
    expect(plan).toEqual({ eligible: false, steps: [] });
  });

  it('công tắc tắt: hóa đơn đã hủy cũng không đảo (không ghi gì vào sổ)', () => {
    const plan = planInvoiceStock(
      input({
        enabledFrom: null,
        taxInvoiceStatus: 6,
        links: [{ id: 'l2', status: 'POSTED', itemCode: 'PT-2', qty: 1 }],
      }),
    );
    expect(plan.steps).toEqual([]);
  });

  it('hóa đơn trước ngày bật mà bị hủy: vẫn đảo số đã ghi, theo thứ tự mã hàng', () => {
    const plan = planInvoiceStock(
      input({
        invoiceDate: '2026-12-20',
        taxInvoiceStatus: 6,
        links: [
          { id: 'l2', status: 'POSTED', itemCode: 'PT-2', qty: 1 },
          { id: 'l1', status: 'POSTED', itemCode: 'PT-1', qty: 1 },
        ],
      }),
    );
    expect(plan.steps).toEqual([
      { linkId: 'l1', action: 'REVERSE' },
      { linkId: 'l2', action: 'REVERSE' },
    ]);
  });

  it('hóa đơn gốc đã bị điều chỉnh (5) và hóa đơn thay thế (2) vẫn ghi sổ', () => {
    expect(planInvoiceStock(input({ taxInvoiceStatus: 5 })).eligible).toBe(
      true,
    );
    expect(planInvoiceStock(input({ taxInvoiceStatus: 2 })).eligible).toBe(
      true,
    );
    expect(planInvoiceStock(input({ taxInvoiceStatus: null })).eligible).toBe(
      true,
    );
  });
});
