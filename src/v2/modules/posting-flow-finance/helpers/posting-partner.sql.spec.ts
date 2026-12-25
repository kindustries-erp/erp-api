import {
  activePartnerSql,
  partnerByTaxCodeSql,
  partnerOfGarageCaseSql,
} from './posting-partner.sql';

describe('posting-partner.sql', () => {
  it('tra đối tác theo MST: chỉ bản ghi còn hiệu lực, MST trống thì không khớp', () => {
    const sql = partnerByTaxCodeSql('i.buyer_tax_code');
    expect(sql).toContain('b.is_deleted = false');
    expect(sql).toContain("NULLIF(TRIM(i.buyer_tax_code), '')");
    expect(sql).toContain('LIMIT 1');
  });

  it('nhà cung cấp theo id phải còn hiệu lực', () => {
    expect(activePartnerSql('v.supplier_id')).toContain(
      'b.id = v.supplier_id AND b.is_deleted = false',
    );
  });

  it('khách phiếu Garage: ưu tiên khách đã nối, rồi mới tra theo tài khoản + mã (khác tài khoản là khách khác)', () => {
    const sql = partnerOfGarageCaseSql('c');
    expect(sql.indexOf('garage_customers')).toBeLessThan(
      sql.indexOf('business_partner_scopes_management'),
    );
    expect(sql).toContain(
      "coalesce(s.account_key, '') = coalesce(c.account_key, '')",
    );
    expect(sql).toContain("s.group_key = 'GARAGE'");
  });
});
