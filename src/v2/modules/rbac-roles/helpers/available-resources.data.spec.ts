import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { AVAILABLE_RBAC_RESOURCES } from './available-resources.data';

const byResource = new Map(
  AVAILABLE_RBAC_RESOURCES.map((item) => [item.resource, item]),
);

describe('AVAILABLE_RBAC_RESOURCES', () => {
  it('không trùng resource và mọi resource đều có trong enum', () => {
    expect(byResource.size).toBe(AVAILABLE_RBAC_RESOURCES.length);
    const known = new Set<string>(Object.values(ErpResource));
    for (const resource of byResource.keys()) {
      expect(known.has(resource)).toBe(true);
    }
  });

  it.each([
    ErpResource.GARAGE_CUSTOMERS,
    ErpResource.GARAGE_CUSTOMER_CARE,
    ErpResource.COMPANY_PROFILE,
    ErpResource.CALENDAR_EVENTS,
    ErpResource.SOCIAL_INSURANCE,
  ])('gán được quyền %s', (resource) => {
    expect(byResource.has(resource)).toBe(true);
  });

  it('khai báo quyền duyệt cho các chứng từ API đòi approve', () => {
    for (const resource of [
      ErpResource.JOURNAL_ENTRIES,
      ErpResource.FIXED_ASSETS,
      ErpResource.ATTENDANCE,
      ErpResource.PAYROLL,
      ErpResource.PROCUREMENT_REQUESTS,
      ErpResource.PROCUREMENT_ORDERS,
      ErpResource.GARAGE_PROCUREMENT_REQUESTS,
      ErpResource.GARAGE_PROCUREMENT_ORDERS,
    ]) {
      expect(byResource.get(resource)?.actions).toContain(ErpAction.APPROVE);
    }
  });

  it('không cho gán loans qua ma trận', () => {
    expect(byResource.has(ErpResource.LOANS)).toBe(false);
  });
});
