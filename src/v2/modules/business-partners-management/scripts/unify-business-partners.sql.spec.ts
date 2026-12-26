import {
  JOURNAL_STEPS,
  PARTNER_STEPS,
  UNIFY_STEPS,
} from './unify-business-partners.sql';

describe('unify-business-partners.sql', () => {
  const keys = UNIFY_STEPS.map((step) => step.key);
  const sqlOf = (key: string) =>
    UNIFY_STEPS.find((step) => step.key === key)?.sql ?? '';

  it('nối khách Garage trước, tạo đối tác từ phiếu sau, điền bút toán cuối cùng', () => {
    expect(keys.indexOf('garageCustomersByTax')).toBeLessThan(
      keys.indexOf('garageCustomersCreated'),
    );
    expect(keys.indexOf('garageCustomerScopes')).toBeLessThan(
      keys.indexOf('caseCustomers'),
    );
    expect(keys.indexOf('caseCustomers')).toBeLessThan(
      keys.indexOf('journalServiceCase'),
    );
    expect(keys[keys.length - 1]).toBe('journalLines');
  });

  it('chạy lại không tạo trùng: mỗi bước tạo mới đều loại dòng đã xử lý', () => {
    expect(sqlOf('garageCustomersCreated')).toContain(
      'g.business_partner_id IS NULL',
    );
    expect(sqlOf('caseCustomers')).toContain('NOT EXISTS');
    expect(sqlOf('debtSuppliers')).toContain('NOT EXISTS');
    for (const key of keys.filter(
      (k) => k.startsWith('journal') && k !== 'journalLines',
    )) {
      expect(sqlOf(key)).toContain('partner_id IS NULL');
    }
  });

  it('khách trên phiếu: khóa là tài khoản + mã, cùng mã ở hai tài khoản thì mã đối tác có tiền tố tài khoản', () => {
    const sql = sqlOf('caseCustomers');
    expect(sql).toContain('GROUP BY 1, 2');
    expect(sql).toContain('PARTITION BY k.code');
    expect(sql).toContain("|| '-' || m.code");
  });

  it('khóa phiếu đã thuộc khách Garage thì không tạo đối tác thứ hai; trùng mã khác tên thì để người xem', () => {
    const sql = sqlOf('caseCustomers');
    expect(sql).toContain('o.business_partner_id IS NOT NULL');
    expect(sql).toContain("k.account_key = 'MAIN'");
    expect(sqlOf('debtSuppliers')).toContain('FROM garage_customers g');
  });

  it('dựng xong danh mục mới điền bút toán', () => {
    expect(PARTNER_STEPS.every((s) => !s.key.startsWith('journal'))).toBe(true);
    expect(JOURNAL_STEPS.every((s) => s.key.startsWith('journal'))).toBe(true);
  });

  it('không sửa phiếu, không sửa mã khách, không tự liên kết đối tác', () => {
    const all = UNIFY_STEPS.map((step) => step.sql).join('\n');
    expect(all).not.toMatch(/UPDATE cases_garage|UPDATE debts_garage/);
    expect(all).not.toContain('business_partner_links_management');
    expect(all).not.toMatch(/SET\s+code\s*=/);
  });
});
