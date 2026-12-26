import {
  GARAGE_CUSTOMER_KEYS_SQL,
  GARAGE_CUSTOMERS_TO_REVIEW_SQL,
  LINK_GARAGE_CUSTOMER_STEPS,
} from './garage-customer-link.sql';

describe('garage-customer-link.sql', () => {
  const keys = LINK_GARAGE_CUSTOMER_STEPS.map((step) => step.key);
  const sqlOf = (key: string) =>
    LINK_GARAGE_CUSTOMER_STEPS.find((step) => step.key === key)?.sql ?? '';

  it('thứ tự giống luồng lưu từng khách: theo khóa, theo MST, tạo mới, rồi dòng phân hệ', () => {
    expect(keys).toEqual([
      'garageCustomersByKey',
      'garageCustomersByTax',
      'garageCustomersCreated',
      'garageScopeKeysFixed',
      'garageCustomerScopes',
    ]);
  });

  it('khóa lấy từ đúng hai trường mà garageCustomerScopeKey đọc', () => {
    expect(GARAGE_CUSTOMER_KEYS_SQL).toContain(
      "extra_data->>'kgaraAccountKey'",
    );
    expect(GARAGE_CUSTOMER_KEYS_SQL).toContain("extra_data->>'kgaraCode'");
    expect(GARAGE_CUSTOMER_KEYS_SQL).toContain('ELSE g.code END AS local_code');
  });

  it('không lưu khóa gốc thì phải trùng cả mã lẫn tên mới là khách MAIN; khác tên thì vào danh sách xem tay', () => {
    expect(GARAGE_CUSTOMER_KEYS_SQL).toContain('c.customer_name');
    expect(GARAGE_CUSTOMERS_TO_REVIEW_SQL).toContain('AND NOT EXISTS');
  });

  it('chỉ nối khách chưa nối, chỉ sửa khóa đang thiếu tài khoản', () => {
    for (const key of [
      'garageCustomersByKey',
      'garageCustomersByTax',
      'garageCustomersCreated',
    ])
      expect(sqlOf(key)).toContain('g.business_partner_id IS NULL');
    expect(sqlOf('garageScopeKeysFixed')).toContain('s.account_key IS NULL');
  });

  it('không sửa mã khách, không sửa phiếu', () => {
    const all = LINK_GARAGE_CUSTOMER_STEPS.map((step) => step.sql).join('\n');
    expect(all).not.toMatch(/UPDATE cases_garage/);
    expect(all).not.toMatch(/SET\s+code\s*=/);
  });
});
