import { defaultGaragePartnerName } from './cashflow-partner.rules';

describe('defaultGaragePartnerName', () => {
  it('phiếu thu lấy tên khách của phiếu dịch vụ', () => {
    expect(defaultGaragePartnerName('RECEIPT', 'Khách A')).toBe('Khách A');
    expect(defaultGaragePartnerName('RECEIPT', '')).toBeUndefined();
  });

  it('phiếu chi không suy từ khách hàng', () => {
    expect(defaultGaragePartnerName('PAYMENT', 'Khách A')).toBeUndefined();
    expect(defaultGaragePartnerName(undefined, 'Khách A')).toBeUndefined();
  });
});
