import { BadRequestException } from '@nestjs/common';
import { Repository } from 'typeorm';

import { OperatingExpenseGarage } from '../entities/operating-expense-garage.entity';
import {
  OpexCostGroup,
  OpexSource,
} from '../entities/operating-expense-garage.enums';
import { OperatingExpenseGarageCommandService } from './operating-expense-garage-command.service';

const B1 = '11111111-1111-4111-8111-111111111111';

function build(branchRows: Array<{ id: string }> = []) {
  const repo = {
    create: jest.fn((v: object) =>
      Object.assign(new OperatingExpenseGarage(), v),
    ),
    save: jest.fn((v: OperatingExpenseGarage) => Promise.resolve(v)),
    manager: { query: jest.fn().mockResolvedValue(branchRows) },
  };
  const service = new OperatingExpenseGarageCommandService(
    repo as unknown as Repository<OperatingExpenseGarage>,
  );
  return { service, repo };
}

const existing = (over: Partial<OperatingExpenseGarage> = {}) =>
  Object.assign(new OperatingExpenseGarage(), {
    id: 'o-1',
    periodYear: 2026,
    periodMonth: 3,
    periodStart: '2026-03-01',
    categoryKey: 'DIEN_NUOC',
    categoryName: 'Điện nước',
    costGroup: OpexCostGroup.OPEX,
    amount: '1000.00',
    ojAmount: '0.00',
    branchIds: [],
    source: OpexSource.KGARA_V1,
    sourceCashflowVoucherId: null,
    extraData: {},
    isDeleted: false,
    ...over,
  });

const createDto = {
  periodYear: 2026,
  periodMonth: 11,
  categoryKey: 'VAT_TU_TIEU_HAO',
  categoryName: 'Vật tư',
  amount: '500000',
};

describe('OperatingExpenseGarageCommandService', () => {
  it('create: nguồn NATIVE, suy nhóm và ngày đầu kỳ, ghi người tạo', async () => {
    const { service } = build();
    const saved = await service.create(createDto, 'u-1');
    expect(saved).toMatchObject({
      source: OpexSource.NATIVE,
      costGroup: OpexCostGroup.COGS,
      periodStart: '2026-11-01',
      ojAmount: '0',
      branchIds: [],
      createdBy: 'u-1',
      isDeleted: false,
    });
  });

  it('create: chặn hoa hồng tự tính và OJ > số tiền', async () => {
    const { service, repo } = build();
    await expect(
      service.create({ ...createDto, categoryKey: 'HOA_HONG_SALE' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.create({ ...createDto, ojAmount: '600000' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('create: chi nhánh không tồn tại bị chặn', async () => {
    const { service } = build([]);
    await expect(
      service.create({ ...createDto, branchIds: [B1] }),
    ).rejects.toThrow();
  });

  it('update: đổi loại thì tính lại nhóm, đổi kỳ thì tính lại ngày đầu kỳ', async () => {
    const { service } = build();
    const saved = await service.update(
      existing(),
      { categoryKey: 'LAI_VAY', periodMonth: 12 },
      'u-2',
    );
    expect(saved).toMatchObject({
      costGroup: OpexCostGroup.FINANCIAL,
      periodStart: '2026-12-01',
      updatedBy: 'u-2',
    });
  });

  it('update: chặn dòng từ phiếu chi, dòng hoa hồng tự tính, và OJ vượt sau khi gộp', async () => {
    const { service } = build();
    await expect(
      service.update(existing({ sourceCashflowVoucherId: 'v-1' }), {
        note: 'x',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.update(existing({ categoryKey: 'HOA_HONG_DV' }), { note: 'x' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.update(existing(), { ojAmount: '1000.01' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('softDelete: đặt isDeleted, chặn dòng từ phiếu chi', async () => {
    const { service } = build();
    const row = await service.softDelete(existing(), 'u-3');
    expect(row).toMatchObject({ isDeleted: true, updatedBy: 'u-3' });
    await expect(
      service.softDelete(existing({ sourceCashflowVoucherId: 'v-1' })),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
