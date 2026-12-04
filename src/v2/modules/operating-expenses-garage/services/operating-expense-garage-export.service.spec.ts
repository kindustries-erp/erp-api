import { BadRequestException } from '@nestjs/common';

import { OperatingExpenseGarage } from '../entities/operating-expense-garage.entity';
import {
  describeOpexFilter,
  OPEX_EXPORT_MAX_ROWS,
  OperatingExpenseGarageExportService,
  opexExportFileName,
} from './operating-expense-garage-export.service';
import { OperatingExpenseGarageQueryService } from './operating-expense-garage-query.service';

const entity = () =>
  Object.assign(new OperatingExpenseGarage(), {
    id: 'o-1',
    periodYear: 2026,
    periodMonth: 3,
    periodStart: '2026-03-01',
    categoryKey: 'KHAC',
    categoryName: 'Khác',
    amount: '10.00',
    ojAmount: '0.00',
    branchIds: [],
    extraData: {},
  });

function build(items: OperatingExpenseGarage[]) {
  const query = {
    findForExport: jest.fn().mockResolvedValue(items),
    findBranches: jest.fn().mockResolvedValue(new Map()),
  };
  const service = new OperatingExpenseGarageExportService(
    query as unknown as OperatingExpenseGarageQueryService,
  );
  return { service, query };
}

describe('OperatingExpenseGarageExportService', () => {
  it('lấy dòng theo đúng bộ lọc và chi nhánh, trả file xlsx', async () => {
    const { service, query } = build([entity()]);
    const dto = { periodFrom: '2026-01' } as never;
    const buffer = await service.build('b-1', dto);
    expect(query.findForExport).toHaveBeenCalledWith(
      dto,
      'b-1',
      OPEX_EXPORT_MAX_ROWS + 1,
    );
    expect(buffer.subarray(0, 2).toString()).toBe('PK');
    service.onModuleDestroy();
  });

  it('vượt giới hạn dòng thì báo lọc hẹp lại', async () => {
    const { service } = build(
      Array.from({ length: OPEX_EXPORT_MAX_ROWS + 1 }, entity),
    );
    await expect(service.build(undefined, {} as never)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    service.onModuleDestroy();
  });

  it('tên file và mô tả kỳ', () => {
    expect(opexExportFileName(new Date(2026, 11, 3, 8, 5, 9))).toMatch(
      /^Bang_ke_chi_phi_van_hanh_garage_.*\.xlsx$/,
    );
    expect(
      describeOpexFilter({
        periodFrom: '2026-01',
        periodTo: '2026-06',
      } as never),
    ).toBe('Kỳ: 01/2026 – 06/2026');
    expect(describeOpexFilter({} as never)).toBe('Kỳ: toàn bộ');
  });
});
