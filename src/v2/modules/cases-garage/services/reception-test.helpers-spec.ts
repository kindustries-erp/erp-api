import type { DataSource } from 'typeorm';

import type { VehicleCheckTemplateTreeDto } from '@/v2/modules/vehicle-check-templates-garage/dto/vehicle-check-template.dto';
import { CheckResultType } from '@/v2/modules/vehicle-check-templates-garage/entities/vehicle-check-template.enums';
import type { VehicleCheckTemplatesGarageService } from '@/v2/modules/vehicle-check-templates-garage/vehicle-check-templates-garage.service';
import { ReceptionStatus } from '../entities/vehicle-reception.enums';

/** EntityManager giả cho spec: mọi hàm là jest.fn, `transaction` chạy callback ngay với chính nó. */
export function makeManager(header: Record<string, unknown> | null) {
  const m = {
    findOne: jest.fn().mockResolvedValue(header),
    find: jest.fn().mockResolvedValue([]),
    exists: jest.fn().mockResolvedValue(true),
    create: jest.fn((_t: unknown, v: object) => v),
    save: jest.fn((_t: unknown, v: object) =>
      Promise.resolve(
        Array.isArray(v)
          ? v.map((x, i) => ({ id: `saved-${i}`, ...x }))
          : { id: 'r1', ...v },
      ),
    ),
    insert: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(undefined),
    query: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    createQueryBuilder: jest.fn(() => ({
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue({ max: 0, no: undefined }),
    })),
    getRepository: jest.fn(),
  };
  const dataSource = {
    transaction: jest.fn((cb: (mm: typeof m) => unknown) => cb(m)),
    manager: m,
  } as unknown as DataSource;
  return { m, dataSource };
}

export const draftHeader = (extra: object = {}) => ({
  id: 'r1',
  receptionNo: 'TN-031226-001',
  status: ReceptionStatus.DRAFT,
  bodyType: 'SEDAN_4D',
  sectionNotes: {},
  extraData: {},
  isDeleted: false,
  ...extra,
});

export const sampleTree = (
  requiredAngles: string[] = [],
): VehicleCheckTemplateTreeDto =>
  ({
    sections: [
      {
        code: 'INTERIOR',
        name: 'Kiểm tra nội thất',
        resultType: CheckResultType.OK_NG,
        items: [
          {
            id: 'i1',
            code: 'AIR_CONDITIONER',
            name: 'Máy lạnh',
            defaultResult: null,
            requirePhotoWhenNg: true,
          },
        ],
      },
    ],
    photoAngles: ['FRONT_LEFT', 'DASHBOARD'].map((code) => ({
      id: `a-${code}`,
      code,
      name: code,
      isRequired: requiredAngles.includes(code),
    })),
  }) as unknown as VehicleCheckTemplateTreeDto;

export const makeTemplates = (tree: VehicleCheckTemplateTreeDto) =>
  ({
    findActiveTree: jest.fn().mockResolvedValue(tree),
  }) as unknown as VehicleCheckTemplatesGarageService & {
    findActiveTree: jest.Mock;
  };
