import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { GarageCustomer } from '../entities/garage-customer.entity';
import { ensurePartnerForGarageCustomer } from '../helpers/garage-customer-partner';
import {
  GarageCustomerResolverService,
  nextGarageCustomerCode,
} from './garage-customer-resolver.service';

const customer = (over: Partial<GarageCustomer> = {}) =>
  ({
    id: 'c1',
    code: 'KHG-0001',
    name: 'An',
    phone: '84912345678',
    ...over,
  }) as GarageCustomer;

const makeManager = (opts: {
  found: Array<GarageCustomer | null>;
  seq?: number;
}) => {
  const findOne = jest.fn();
  opts.found.forEach((v) => findOne.mockResolvedValueOnce(v));
  const query = jest.fn((sql: string, _params?: unknown[]) =>
    Promise.resolve(sql.includes('MAX(') ? [{ seq: opts.seq ?? 0 }] : []),
  );
  return { m: { findOne, query } as unknown as EntityManager, findOne, query };
};

// Nối danh mục đối tác gốc có spec riêng (helpers/garage-customer-partner.spec.ts); ở đây chỉ cần biết nó được gọi.
jest.mock('../helpers/garage-customer-partner', () => ({
  GARAGE_SCOPE_GROUP: 'GARAGE',
  ensurePartnerForGarageCustomer: jest.fn((_m: unknown, customer: unknown) =>
    Promise.resolve(customer),
  ),
}));

const ensurePartner = jest.mocked(ensurePartnerForGarageCustomer);

describe('GarageCustomerResolverService', () => {
  beforeEach(() => ensurePartner.mockClear());

  const service = new GarageCustomerResolverService();

  it('SĐT đã có khách thì dùng lại, không tạo mới', async () => {
    const { m, query } = makeManager({ found: [customer()] });
    const result = await service.resolve(m, {
      phone: '0912 345 678',
      name: 'X',
    });

    expect(result.id).toBe('c1');
    expect(query).not.toHaveBeenCalled();
    // Khách cũ chưa nối danh mục thì được nối ngay khi lập phiếu.
    expect(ensurePartner).toHaveBeenCalledTimes(1);
  });

  it('SĐT chưa có thì tạo khách mã KHG kế tiếp với SĐT dạng 84', async () => {
    const { m, query } = makeManager({
      found: [null, customer({ code: 'KHG-0008' })],
      seq: 7,
    });
    const result = await service.resolve(m, {
      phone: '+84912345678',
      name: ' Bình ',
      actorId: 'u1',
    });

    const insert = query.mock.calls.find((c) =>
      String(c[0]).includes('INSERT'),
    );
    expect(insert?.[1]).toEqual([
      'KHG-0008',
      'Bình',
      'binh',
      '84912345678',
      'u1',
    ]);
    expect(String(insert?.[0])).toContain(
      'ON CONFLICT ("phone") WHERE "is_deleted" = false DO NOTHING',
    );
    expect(result.code).toBe('KHG-0008');
  });

  it('Bị request khác tạo trước (conflict) thì đọc lại khách đã có', async () => {
    const other = customer({ id: 'c9' });
    const { m } = makeManager({ found: [null, other] });
    await expect(
      service.resolve(m, { phone: '0912345678', name: 'An' }),
    ).resolves.toBe(other);
  });

  it('SĐT sai định dạng thì 400', async () => {
    const { m } = makeManager({ found: [] });
    await expect(
      service.resolve(m, { phone: '0912', name: 'An' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('nextGarageCustomerCode đệm 4 chữ số và khóa advisory', async () => {
    const { m, query } = makeManager({ found: [], seq: 41 });
    await expect(nextGarageCustomerCode(m)).resolves.toBe('KHG-0042');
    expect(String(query.mock.calls[0][0])).toContain('pg_advisory_xact_lock');
  });
  describe('linkCase', () => {
    const target = {
      id: 'g1',
      code: 'KHG-0001',
      name: 'An',
      phone: '84912345678',
    };

    it('RO hoặc phiếu tiếp nhận cùng RO gắn khách khác thì 400, không cập nhật', async () => {
      const query = jest.fn().mockResolvedValueOnce([{ kind: 'case' }]);
      const m = { query } as unknown as EntityManager;
      await expect(
        service.linkCase(m, 'case-1', target),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(query).toHaveBeenCalledTimes(1);
    });

    it('chỉ gán khách cho phiếu còn trống khách, giữ SĐT/mã/tên đã có', async () => {
      const query = jest.fn().mockResolvedValue([]);
      const m = { query } as unknown as EntityManager;
      await service.linkCase(m, 'case-1', target);

      const updates = query.mock.calls.slice(1) as Array<[string, unknown[]]>;
      expect(updates).toHaveLength(2);
      expect(updates[0][0]).toContain('UPDATE cases_garage');
      expect(updates[1][0]).toContain('UPDATE vehicle_receptions_garage');
      for (const [sql, params] of updates) {
        expect(sql).toContain('customer_id IS NULL');
        expect(sql).toContain("COALESCE(NULLIF(customer_phone, ''), $3)");
        expect(params).toEqual([
          'case-1',
          'g1',
          '84912345678',
          'KHG-0001',
          'An',
        ]);
      }
    });
  });

  it('expectedId không khớp khách của SĐT thì 400', async () => {
    const { m } = makeManager({ found: [customer({ id: 'c1' })] });
    await expect(
      service.resolve(m, {
        phone: '0912345678',
        name: 'An',
        expectedId: 'other',
      }),
    ).rejects.toThrow('không khớp');
  });

  describe('khách đã chọn chưa có SĐT', () => {
    const claimManager = (updatedRows: unknown[]) => {
      const claimed = customer({ id: 'g7', phone: '84912345678' });
      const findOne = jest
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(claimed);
      const query = jest.fn((_sql: string, _params?: unknown[]) =>
        Promise.resolve(updatedRows),
      );
      return {
        m: { findOne, query } as unknown as EntityManager,
        query,
        claimed,
      };
    };

    it('SĐT chưa thuộc ai thì gán SĐT cho khách đã chọn, không tạo khách mới', async () => {
      const { m, query, claimed } = claimManager([{ id: 'g7' }]);
      await expect(
        service.resolve(m, {
          phone: '0912 345 678',
          name: 'An',
          expectedId: 'g7',
          actorId: 'u1',
        }),
      ).resolves.toBe(claimed);
      expect(ensurePartner).toHaveBeenCalledWith(expect.anything(), claimed);

      expect(query).toHaveBeenCalledTimes(1);
      const [sql, params] = query.mock.calls[0];
      expect(sql).toContain('"phone" IS NULL');
      expect(params).toEqual(['g7', '84912345678', 'u1']);
    });

    it('khách đã chọn đã có SĐT khác thì vẫn 400', async () => {
      const { m } = claimManager([]);
      await expect(
        service.resolve(m, {
          phone: '0912345678',
          name: 'An',
          expectedId: 'g7',
        }),
      ).rejects.toThrow('không khớp');
    });
  });
});
