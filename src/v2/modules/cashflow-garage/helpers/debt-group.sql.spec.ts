import {
  ASSESSOR_UNKNOWN_CODE,
  BROKER_UNKNOWN_CODE,
  INSURER_UNKNOWN_CODE,
  SUPPLIER_UNKNOWN_CODE,
} from './garage-debt-origin.builder';
import { BadRequestException } from '@nestjs/common';
import {
  assertParty,
  groupKeySql,
  groupLabelSql,
  PARTY_DISPLAY_SQL,
  partyAmountColumns,
  PLACEHOLDER_PARTY_NAMES,
} from './debt-group.sql';
import { STOCK_SUPPLIER_CODE } from './payable-split.rule';

describe('debt-group.sql theo đối tượng', () => {
  it('khóa gộp theo loại + mã đối tác; NCC chỉ có tên tách riêng theo party_key', () => {
    const key = groupKeySql('party');
    expect(key).toContain(
      "d.party_type || '|' || COALESCE(NULLIF(TRIM(d.party_code), '')",
    );
    expect(key).toContain(
      "CASE WHEN d.party_key LIKE 'name:%' THEN '|' || d.party_key ELSE '' END",
    );
  });

  it('nhãn và tên đối tác: ưu tiên tên, mã giữ chỗ thì đổi sang chữ đọc được', () => {
    expect(groupLabelSql('party')).toBe(
      `COALESCE(MAX(${PARTY_DISPLAY_SQL}), MAX(d.party_code), '')`,
    );
    expect(PARTY_DISPLAY_SQL).toContain("WHEN 'VAT_TU_KHO' THEN 'Vật tư kho'");
    expect(
      PARTY_DISPLAY_SQL.startsWith("COALESCE(NULLIF(TRIM(d.party_name), '')"),
    ).toBe(true);
  });

  it('đủ mọi mã giữ chỗ của builder', () => {
    expect(Object.keys(PLACEHOLDER_PARTY_NAMES).sort()).toEqual(
      [
        STOCK_SUPPLIER_CODE,
        SUPPLIER_UNKNOWN_CODE,
        BROKER_UNKNOWN_CODE,
        ASSESSOR_UNKNOWN_CODE,
        INSURER_UNKNOWN_CODE,
      ].sort(),
    );
  });

  it('khóa theo xe, khách không dùng party_key', () => {
    expect(groupKeySql('vehicle')).not.toContain('party_key');
    expect(groupKeySql('customer')).not.toContain('party_key');
  });
});

describe('debt-group.sql theo bên', () => {
  it('mỗi bên có cột tổng, đã thu/trả, còn nợ; đã thu dùng biểu thức truyền vào', () => {
    const cols = partyAmountColumns('PAID_EXPR');
    expect(cols.map(([, alias]) => alias)).toEqual([
      'customer_total',
      'customer_paid',
      'customer_balance',
      'insurer_total',
      'insurer_paid',
      'insurer_balance',
      'supplier_total',
      'supplier_paid',
      'supplier_balance',
      'commission_total',
      'commission_paid',
      'commission_balance',
    ]);
    const sql = Object.fromEntries(cols.map(([s, a]) => [a, s]));
    expect(sql.customer_total).toContain(`d.party_type = 'CUSTOMER'`);
    expect(sql.customer_total).toContain('d.original_amount');
    expect(sql.insurer_paid).toContain('PAID_EXPR');
    expect(sql.commission_balance).toContain(`LIKE 'COMMISSION%'`);
  });

  it('bên phải đúng chiều: phải thu chỉ khách/bảo hiểm, phải trả chỉ NCC/hoa hồng', () => {
    expect(assertParty('RECEIVABLE', 'insurer')).toBe('insurer');
    expect(assertParty('PAYABLE', 'commission')).toBe('commission');
    expect(() => assertParty('RECEIVABLE', 'supplier')).toThrow(
      BadRequestException,
    );
    expect(() => assertParty('PAYABLE', "x' OR 1=1")).toThrow(
      BadRequestException,
    );
  });
});
