import {
  CASE_LINE_SPLIT_ROWS_SQL,
  DISCOUNT_AMOUNT_SQL,
  PARTS_AMOUNT_SQL,
  PRE_TAX_AMOUNT_SQL,
  SERVICE_AMOUNT_SQL,
} from './case-line-amount.sql';

describe('SQL tiền phụ tùng, dịch vụ của phiếu', () => {
  it('phụ tùng lấy dòng PT, dịch vụ lấy mọi dòng khác PT (kể cả loại trống)', () => {
    expect(PARTS_AMOUNT_SQL).toContain(`"l"."product_type_code" = 'PT'`);
    expect(SERVICE_AMOUNT_SQL).toContain(
      `"l"."product_type_code" IS DISTINCT FROM 'PT'`,
    );
    for (const sql of [PARTS_AMOUNT_SQL, SERVICE_AMOUNT_SQL]) {
      expect(sql).toContain('SUM("l"."amount_before_tax")');
    }
  });

  it('bỏ dòng đã xóa (KGara hoặc sửa tay) và trả null khi phiếu không còn dòng', () => {
    for (const sql of [PARTS_AMOUNT_SQL, SERVICE_AMOUNT_SQL]) {
      expect(sql).toContain('"l"."external_deleted_at" IS NULL');
      expect(sql).toContain(`"l"."overrides" ->> '_deleted'`);
      expect(sql).toContain('CASE WHEN COUNT(*) = 0 THEN NULL');
      expect(sql).toContain('"l"."case_id" = "c"."id"');
    }
  });

  it('chiết khấu đọc từ báo giá, chưa thuế = tổng phải thu − thuế', () => {
    expect(DISCOUNT_AMOUNT_SQL).toContain(
      `"c"."quote_detail" ->> 'discountAmount'`,
    );
    expect(DISCOUNT_AMOUNT_SQL).toContain('NULLIF');
    expect(PRE_TAX_AMOUNT_SQL).toBe(
      'CAST("c"."total_amount_with_tax" - COALESCE("c"."vat_amount", 0) AS numeric(18,2))',
    );
  });

  it('truy vấn trang nhận mảng id, gộp theo phiếu và cùng điều kiện dòng còn hiệu lực', () => {
    expect(CASE_LINE_SPLIT_ROWS_SQL).toContain('ANY($1::uuid[])');
    expect(CASE_LINE_SPLIT_ROWS_SQL).toContain('GROUP BY "l"."case_id"');
    expect(CASE_LINE_SPLIT_ROWS_SQL).toContain(
      '"l"."external_deleted_at" IS NULL',
    );
  });
});
