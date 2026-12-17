import { CaseVoucherWarning } from '../rules/case-voucher-warning.rules';
import { COMPUTED_WARNING_SQL, WARNING_COUNT_SQL } from './case-query.money';
import {
  CASE_VOUCHER_ROWS_SQL,
  VOUCHER_WARNING_SQL,
} from './case-voucher-warning.sql';

describe('case-voucher-warning.sql', () => {
  const all = Object.values(VOUCHER_WARNING_SQL);

  it('có SQL cho đủ 4 mã, đều nằm trong bộ lọc và bộ đếm cảnh báo', () => {
    expect(Object.keys(VOUCHER_WARNING_SQL).sort()).toEqual(
      Object.values(CaseVoucherWarning).sort(),
    );
    for (const code of Object.values(CaseVoucherWarning)) {
      expect(COMPUTED_WARNING_SQL[code]).toBe(VOUCHER_WARNING_SQL[code]);
      expect(WARNING_COUNT_SQL).toContain(VOUCHER_WARNING_SQL[code]);
    }
  });

  it('mọi mã đọc phiếu của chính vụ việc và bỏ phiếu xóa mềm', () => {
    for (const sql of all) {
      expect(sql).toContain('"cashflow_vouchers_garage" "v"');
      expect(sql).toContain('"v"."case_id" = "c"."id"');
      expect(sql).toContain('"v"."is_deleted" = false');
    }
  });

  it('trùng, chi bằng phải thu, thu vượt chỉ xét thu chi thực; sai số 1 đồng', () => {
    const real = `"v"."status" NOT IN ('EXPECTED', 'CANCELLED')`;
    expect(VOUCHER_WARNING_SQL.SUSPECT_VOUCHER_DUPLICATE).toContain(real);
    expect(VOUCHER_WARNING_SQL.SUSPECT_VOUCHER_DUPLICATE).toContain(
      'GROUP BY "v"."voucher_type", "v"."amount", "v"."trans_date" HAVING COUNT(*) >= 2',
    );
    expect(
      VOUCHER_WARNING_SQL.SUSPECT_VOUCHER_PAYMENT_EQUALS_RECEIVABLE,
    ).toContain(`${real} AND "v"."voucher_type" = 'PAYMENT'`);
    expect(
      VOUCHER_WARNING_SQL.SUSPECT_VOUCHER_PAYMENT_EQUALS_RECEIVABLE,
    ).toContain('<= 1');
    expect(VOUCHER_WARNING_SQL.SUSPECT_VOUCHER_RECEIPT_OVER).toMatch(
      /'RECEIPT'\) - COALESCE\("c"\."total_amount_with_tax", 0\) > 1\)$/,
    );
  });

  it('phiếu DV đã hủy: mọi phiếu chưa hủy, kể cả dự thu', () => {
    const sql = VOUCHER_WARNING_SQL.SUSPECT_VOUCHER_ON_CANCELLED_CASE;
    expect(sql).toContain(`"c"."status" = 'CANCELLED'`);
    expect(sql).toContain(`"v"."status" <> 'CANCELLED'`);
    expect(sql).not.toContain('EXPECTED');
  });

  it('nạp phiếu theo mảng id bằng tham số, bỏ xóa mềm, ngày dạng YYYY-MM-DD', () => {
    expect(CASE_VOUCHER_ROWS_SQL).toContain('"v"."case_id" = ANY($1::uuid[])');
    expect(CASE_VOUCHER_ROWS_SQL).toContain('"v"."is_deleted" = false');
    expect(CASE_VOUCHER_ROWS_SQL).toContain(
      `to_char("v"."trans_date", 'YYYY-MM-DD')`,
    );
  });
});
