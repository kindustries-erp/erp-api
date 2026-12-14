import { ConflictException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { ReceptionStatus } from '../entities/vehicle-reception.enums';
import {
  assertCanCreateCase,
  assertCaseFree,
} from './reception-case-link.rules';

describe('assertCanCreateCase', () => {
  it.each([ReceptionStatus.DRAFT, ReceptionStatus.RECEIVED])(
    'cho phép khi %s và chưa gắn RO',
    (status) => {
      expect(() => assertCanCreateCase({ status, caseId: null })).not.toThrow();
    },
  );

  it.each([ReceptionStatus.DELIVERED, ReceptionStatus.CANCELLED])(
    'chặn khi %s',
    (status) => {
      expect(() => assertCanCreateCase({ status, caseId: null })).toThrow(
        ConflictException,
      );
    },
  );

  it('chặn khi đã gắn RO', () => {
    expect(() =>
      assertCanCreateCase({ status: ReceptionStatus.DRAFT, caseId: 'k1' }),
    ).toThrow('Phiếu tiếp nhận đã gắn phiếu dịch vụ');
  });
});

describe('assertCaseFree', () => {
  const manager = (rows: unknown[]) => {
    const query = jest.fn((_sql: string, _params: unknown[]) =>
      Promise.resolve(rows),
    );
    return { m: { query } as unknown as EntityManager, query };
  };

  it('RO chưa gắn phiếu nào thì qua; bỏ qua chính phiếu đang sửa và phiếu hủy', async () => {
    const { m, query } = manager([]);
    await expect(assertCaseFree(m, 'k1', 'r1')).resolves.toBeUndefined();
    expect(query.mock.calls[0][1]).toEqual([
      'k1',
      ReceptionStatus.CANCELLED,
      'r1',
    ]);
  });

  it('RO đã gắn phiếu khác thì 409 kèm mã phiếu', async () => {
    const { m } = manager([{ reception_no: 'TN-2612-0002' }]);
    await expect(assertCaseFree(m, 'k1', null)).rejects.toThrow(
      'Phiếu dịch vụ đã gắn phiếu tiếp nhận TN-2612-0002',
    );
  });
});
