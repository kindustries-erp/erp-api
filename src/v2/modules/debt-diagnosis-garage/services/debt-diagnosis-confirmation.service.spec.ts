import type { Repository } from 'typeorm';
import type { DebtDiagnosisConfirmationGarage } from '../entities/debt-diagnosis-confirmation-garage.entity';
import { DebtDiagnosisConfirmationService } from './debt-diagnosis-confirmation.service';
import type { DebtDiagnosisReaderService } from './debt-diagnosis-reader.service';

describe('DebtDiagnosisConfirmationService', () => {
  const insert = {
    insert: jest.fn().mockReturnThis(),
    values: jest.fn().mockReturnThis(),
    orIgnore: jest.fn().mockReturnThis(),
    execute: jest.fn(),
  };
  const repo = {
    createQueryBuilder: jest.fn(() => insert),
    findOneOrFail: jest.fn().mockResolvedValue({ id: 'f1' }),
    findOne: jest.fn(),
    update: jest.fn(),
  };
  const reader = { inputs: jest.fn() };
  const service = new DebtDiagnosisConfirmationService(
    repo as unknown as Repository<DebtDiagnosisConfirmationGarage>,
    reader as unknown as DebtDiagnosisReaderService,
  );
  const dto = {
    caseId: 'c1',
    managementId: 'l1',
    party: 'CUSTOMER' as const,
  };
  const found = (line: object) =>
    reader.inputs.mockResolvedValue([
      { debts: [{ party: 'CUSTOMER' }], bankLines: [{ id: 'l1', ...line }] },
    ]);

  beforeEach(() => jest.clearAllMocks());

  it('ghi người xác nhận', async () => {
    found({});
    await expect(
      service.confirm(dto, { id: 'u1', name: 'a@b.c' }, 'b1'),
    ).resolves.toEqual({ id: 'f1' });
    expect(insert.values).toHaveBeenCalledWith(
      expect.objectContaining({ confirmedBy: 'u1', confirmedByName: 'a@b.c' }),
    );
    expect(reader.inputs).toHaveBeenCalledWith(['c1'], 'b1');
  });

  it('đã xác nhận rồi thì trả lại, không ghi thêm', async () => {
    found({ confirmation: { id: 'f0' } });
    await expect(service.confirm(dto, {})).resolves.toEqual({ id: 'f0' });
    expect(insert.execute).not.toHaveBeenCalled();
  });

  it('chặn dòng nội bộ, bên không có nợ, phiếu ngoài chi nhánh', async () => {
    found({ isInternal: true });
    await expect(service.confirm(dto, {})).rejects.toThrow('nội bộ');
    found({});
    await expect(
      service.confirm({ ...dto, party: 'INSURER' }, {}),
    ).rejects.toThrow('không có phần phải thu');
    reader.inputs.mockResolvedValue([]);
    await expect(service.confirm(dto, {})).rejects.toThrow('phiếu dịch vụ');
  });

  it('bỏ xác nhận là xóa mềm và ghi người bỏ', async () => {
    found({});
    repo.findOne.mockResolvedValue({ id: 'f1', caseId: 'c1' });
    await service.remove('f1', { id: 'u2' });
    expect(repo.update).toHaveBeenCalledWith(
      { id: 'f1' },
      { isDeleted: true, removedBy: 'u2' },
    );
  });
});
