import {
  isEnterprisePartner,
  isInsuranceBuyer,
} from './period-debt-partner.helper';

describe('period-debt-partner', () => {
  it.each([
    ['Tổng Công ty Bảo hiểm PVI', true],
    ['BAO VIET Sai Gon', true],
    ['Công ty TNHH Liberty', true],
    ['Nguyễn Văn A', false],
    [null, false],
  ])('bảo hiểm: %s → %s', (name, expected) => {
    expect(isInsuranceBuyer(name)).toBe(expected);
  });

  it('doanh nghiệp: mã số thuế từ 8 ký tự là đủ', () => {
    expect(isEnterprisePartner(' 03123456 ', 'Nguyễn Văn A')).toBe(true);
    expect(isEnterprisePartner('1234567', 'Nguyễn Văn A')).toBe(false);
  });

  it('doanh nghiệp: theo tên người mua hoặc tên khách', () => {
    expect(isEnterprisePartner('', 'Cty Minh Long')).toBe(true);
    expect(isEnterprisePartner(null, null, 'Công ty Cổ phần An Phát')).toBe(
      true,
    );
    expect(isEnterprisePartner(null, null, 'Trần Thị B')).toBe(false);
  });
});
