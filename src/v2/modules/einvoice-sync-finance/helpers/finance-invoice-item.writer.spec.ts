import { insertFinanceInvoiceItems } from './finance-invoice-item.writer';
import { capInvoiceItemCode } from './invoice-item-code-limit.helper';

describe('capInvoiceItemCode', () => {
  it('giữ nguyên mã tới 128 ký tự, cắt phần vượt', () => {
    const livi = 'PT-DANGNHOT12BẤM KIM SỐ 10 GS - 904 HIỆU G-STAR';
    expect(capInvoiceItemCode(livi)).toBe(livi);
    expect(capInvoiceItemCode('A'.repeat(128))).toHaveLength(128);
    expect(capInvoiceItemCode('A'.repeat(129))).toBe('A'.repeat(128));
    expect(capInvoiceItemCode(undefined)).toBeNull();
    expect(capInvoiceItemCode(null)).toBeNull();
  });
});

describe('insertFinanceInvoiceItems', () => {
  it('ghi số thứ tự dòng, thiếu thì để rỗng', async () => {
    const manager = {
      create: jest.fn((_entity: unknown, value: object) => value),
      save: jest.fn(async () => undefined),
    };
    await insertFinanceInvoiceItems(manager as any, 'inv-1', [
      { description: 'A', lineNo: 3 },
      { description: 'B' },
    ]);
    const [, saved] = manager.save.mock.calls[0] as unknown as [
      unknown,
      { lineNo: number | null }[],
    ];
    expect(saved.map((i) => i.lineNo)).toEqual([3, null]);
  });

  it('mã quá dài được cắt, các dòng khác giữ nguyên', async () => {
    const manager = {
      create: jest.fn((_entity: unknown, value: object) => value),
      save: jest.fn(async () => undefined),
    };
    await insertFinanceInvoiceItems(manager as any, 'inv-1', [
      { description: 'Dài', itemCode: 'B'.repeat(200), totalAmount: 10 },
      { description: 'Ngắn', itemCode: 'PT-1', totalAmount: 20 },
      { description: 'Không mã' },
    ]);
    const [, saved] = manager.save.mock.calls[0] as unknown as [
      unknown,
      { itemCode: string | null }[],
    ];
    expect(saved.map((i) => i.itemCode)).toEqual([
      'B'.repeat(128),
      'PT-1',
      null,
    ]);
  });
});
