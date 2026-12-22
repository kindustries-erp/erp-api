import { buildUnallocatedByTaxSql } from './netoff-unallocated.sql';

describe('buildUnallocatedByTaxSql (sổ V2)', () => {
  it('khách hàng (OUT) tính dòng thu, NCC (IN) tính dòng chi', () => {
    const out = buildUnallocatedByTaxSql('OUT');
    expect(out).toContain('t.credit_amount > 0');
    expect(out).not.toContain('t.debit_amount > 0');
    const inn = buildUnallocatedByTaxSql('IN');
    expect(inn).toContain('t.debit_amount > 0');
    expect(inn).not.toContain('t.credit_amount > 0');
  });

  it('chỉ đọc dòng tiền V2 và sổ cấn trừ V2, không đụng bảng V1', () => {
    const sql = buildUnallocatedByTaxSql('OUT');
    expect(sql).toContain('FROM cashflow_vouchers_management t');
    expect(sql).toContain('finance_netoff_allocations');
    expect(sql).not.toContain('erp_bank_transactions');
    expect(sql).not.toContain('erp_invoice_voucher_netoff');
  });

  it('trừ phần đã cấn còn hiệu lực theo từng dòng và không âm', () => {
    const sql = buildUnallocatedByTaxSql('OUT');
    expect(sql).toContain(
      'GREATEST(0, GREATEST(t.credit_amount, t.debit_amount)',
    );
    expect(sql).toContain('a.reversed_at IS NULL AND a.reversal_of_id IS NULL');
    expect(sql).toContain('a.source_id = t.id');
  });

  it('gom theo MST của đối tác còn hoạt động', () => {
    const sql = buildUnallocatedByTaxSql('IN');
    expect(sql).toContain(
      'JOIN business_partners_management p ON p.id = t.partner_id AND p.is_deleted = false',
    );
    expect(sql).toContain('GROUP BY p.tax_code');
    expect(sql).toContain('t.is_deleted = false');
  });
});
