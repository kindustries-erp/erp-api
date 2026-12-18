import {
  buildInvoiceMirrorSql,
  buildItemMirrorSql,
  LEGACY_DUPLICATE_SQL,
  LegacyInvoiceMirror,
  LegacyMirrorDuplicateError,
  MIRROR_COMMON_COLUMNS_SQL,
  PRUNE_ITEMS_SQL,
} from './legacy-invoice-mirror';

const invoiceCols = [
  'id',
  'invoice_no',
  'total_amount',
  'notes',
  'category_id',
  'settlement_order',
  'branch_id',
  'branch_ids',
  'pdf_file_key',
  'pdf_source',
  'pdf_error',
  'provider_code',
  'updated_at',
];
const itemCols = [
  'id',
  'invoice_id',
  'item_code',
  'description',
  'total_amount',
];

describe('legacy-invoice-mirror', () => {
  it('hóa đơn: chép đủ cột, ghi đè cột Cổng, cột ERP chỉ điền khi trống', () => {
    const sql = buildInvoiceMirrorSql(invoiceCols);
    expect(sql).toContain('INSERT INTO erp_invoices AS v ("id", "invoice_no"');
    expect(sql).toContain('FROM finance_invoices WHERE id = ANY($1::uuid[])');
    expect(sql).toContain('"total_amount" = EXCLUDED."total_amount"');
    expect(sql).toContain(
      '"settlement_order" = COALESCE(v."settlement_order", EXCLUDED."settlement_order")',
    );
    expect(sql).toContain(
      '"branch_ids" = CASE WHEN COALESCE(cardinality(v."branch_ids"), 0) = 0',
    );
    expect(sql).toContain('"pdf_source" = EXCLUDED."pdf_source"');
    expect(sql).toContain('"pdf_error" = EXCLUDED."pdf_error"');
    expect(sql).toContain(
      '"pdf_file_key" = COALESCE(EXCLUDED."pdf_file_key", v."pdf_file_key")',
    );
    expect(sql).toContain(
      '"provider_code" = COALESCE(EXCLUDED."provider_code", v."provider_code")',
    );
    expect(sql).not.toMatch(/"notes" =/);
    expect(sql).not.toMatch(/"category_id" =/);
    expect(sql).not.toMatch(/"invoice_no" =/);
  });

  it('dòng hàng: upsert theo id, không đè mã hàng', () => {
    const sql = buildItemMirrorSql(itemCols);
    expect(sql).toContain('INSERT INTO erp_invoice_items AS v');
    expect(sql).toContain('WHERE invoice_id = ANY($1::uuid[])');
    expect(sql).toContain('"description" = EXCLUDED."description"');
    expect(sql).not.toMatch(/"item_code" =/);
  });

  it('từ chối cột lạ và thiếu id', () => {
    expect(() => buildInvoiceMirrorSql(['id', 'x;drop'])).toThrow(
      'Tên cột không hợp lệ',
    );
    expect(() => buildItemMirrorSql(['invoice_id'])).toThrow('Thiếu cột id');
  });

  const manager = (duplicate: unknown[] = []) => {
    const query = jest.fn(async (sql: string, params: unknown[]) => {
      if (sql === MIRROR_COMMON_COLUMNS_SQL) {
        const cols = params[0] === 'finance_invoices' ? invoiceCols : itemCols;
        return cols.map((column_name) => ({ column_name }));
      }
      if (sql === LEGACY_DUPLICATE_SQL) return duplicate;
      return [];
    });
    return { query } as any;
  };

  it('mirror: chặn trùng, rồi hóa đơn → xóa dòng thừa → dòng hàng; bỏ id rỗng và trùng', async () => {
    const m = manager();
    await new LegacyInvoiceMirror().mirror(m, ['a', 'a', '']);
    const calls = m.query.mock.calls.map((c: any[]) => c[0]);
    expect(calls.slice(2)).toEqual([
      LEGACY_DUPLICATE_SQL,
      buildInvoiceMirrorSql(invoiceCols),
      PRUNE_ITEMS_SQL,
      buildItemMirrorSql(itemCols),
    ]);
    expect(m.query.mock.calls[3][1]).toEqual([['a']]);
  });

  it('mirror: V1 đã có cùng khóa khác id thì ném lỗi, không ghi', async () => {
    const m = manager([{ v1_id: 'old', invoice_no: '1847' }]);
    await expect(
      new LegacyInvoiceMirror().mirror(m, ['new']),
    ).rejects.toBeInstanceOf(LegacyMirrorDuplicateError);
    expect(m.query).toHaveBeenCalledTimes(3);
  });

  it('mirror: không có id thì không chạy câu nào', async () => {
    const m = manager();
    await new LegacyInvoiceMirror().mirror(m, []);
    expect(m.query).not.toHaveBeenCalled();
  });
});
