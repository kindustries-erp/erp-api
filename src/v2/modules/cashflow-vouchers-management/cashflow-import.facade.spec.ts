import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { ErpAction } from '@/v2/core/platform/rbac';

import { CashflowImportFacade } from './cashflow-import.facade';
import { ImportCashflowStatementDto } from './dto/cashflow-import.dto';
import type { CashflowImportService } from './services/cashflow-import.service';
import type { CashflowImportBatchService } from './services/cashflow-import-batch.service';
import type { CashflowImportPreviewService } from './services/cashflow-import-preview.service';
import type { CashflowImportReaderService } from './services/cashflow-import-reader.service';
import type { CashflowMasterBalanceService } from './services/cashflow-master-balance.service';
import type { CashflowSourceAccessService } from './services/cashflow-source-access.service';
import type { CashflowStatementGapService } from './services/cashflow-statement-gap.service';

function setup(allowed = true) {
  const reader = {
    account: jest.fn().mockResolvedValue({ label: 'Vietcombank 0071/02' }),
  };
  const previews = { preview: jest.fn().mockResolvedValue('xem trước') };
  const imports = {
    import: jest.fn().mockResolvedValue({ count: 1, importBatchId: 'lo' }),
    rollbackBatch: jest.fn().mockResolvedValue({ rolledBackCount: 3 }),
  };
  const batches = {
    list: jest.fn(),
    storeFiles: jest.fn().mockResolvedValue(false),
    sourceTypeOf: jest.fn().mockResolvedValue('CASH'),
    readFile: jest.fn().mockResolvedValue('file'),
  };
  const access = {
    assertSource: jest.fn(() =>
      allowed ? Promise.resolve() : Promise.reject(new ForbiddenException()),
    ),
  };
  const gaps = { find: jest.fn().mockResolvedValue('khoảng thiếu') };
  const balances = {
    assertOwnerInBranch: jest.fn().mockResolvedValue(undefined),
  };
  const facade = new CashflowImportFacade(
    reader as unknown as CashflowImportReaderService,
    previews as unknown as CashflowImportPreviewService,
    imports as unknown as CashflowImportService,
    batches as unknown as CashflowImportBatchService,
    access as unknown as CashflowSourceAccessService,
    gaps as unknown as CashflowStatementGapService,
    balances as unknown as CashflowMasterBalanceService,
  );
  return { facade, previews, imports, batches, access, gaps, balances };
}

const caller = { userId: 'u1', branchId: 'b1' };

describe('CashflowImportFacade', () => {
  it('khóa chi nhánh: branchId chi nhánh khác trong form bị chặn, dòng import nhận chi nhánh đang khóa', async () => {
    const { facade, imports } = setup();
    const strict = { ...caller, strictBranchId: 'b-dt' };
    await expect(
      facade.import(strict, [], { cashBookId: 'cb', branchId: 'b-pq' }),
    ).rejects.toThrow(ForbiddenException);
    expect(imports.import).not.toHaveBeenCalled();

    await facade.import(strict, [], { cashBookId: 'cb' });
    expect(imports.import.mock.calls[0][1]).toMatchObject({
      cashBookId: 'cb',
      branchId: 'b-dt',
    });
  });

  it('khóa chi nhánh: tài khoản chi nhánh khác thì dừng trước khi đọc file', async () => {
    const { facade, balances, previews } = setup();
    balances.assertOwnerInBranch.mockRejectedValueOnce(
      new ForbiddenException(),
    );
    await expect(
      facade.preview({ ...caller, strictBranchId: 'b-dt' }, [], {
        bankAccountId: 'acc-pq',
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(balances.assertOwnerInBranch).toHaveBeenCalledWith(
      'BANK',
      'acc-pq',
      'b-dt',
    );
    expect(previews.preview).not.toHaveBeenCalled();
  });

  it('import: kiểm CREATE theo nguồn, chi nhánh mặc định lấy header, lưu file sau khi ghi', async () => {
    const { facade, access, imports, batches } = setup();
    await expect(
      facade.import(caller, [], { cashBookId: 'cb', skipKeys: ['k'] }),
    ).resolves.toEqual({ count: 1, importBatchId: 'lo', filesStored: false });
    expect(access.assertSource).toHaveBeenCalledWith(
      'u1',
      'CASH',
      ErpAction.CREATE,
    );
    expect(imports.import).toHaveBeenCalledWith(
      [],
      { cashBookId: 'cb', branchId: 'b1' },
      'u1',
      ['k'],
    );
    expect(batches.storeFiles).toHaveBeenCalledWith('lo', [], 'u1');
  });

  it('không có quyền thì không xem trước, không import, không trả file', async () => {
    const { facade, previews, imports, batches, gaps } = setup(false);
    const target = { bankAccountId: 'a' };
    for (const run of [
      () => facade.preview(caller, [], target),
      () => facade.import(caller, [], target),
      () => facade.template(caller, target),
      () => facade.listBatches(caller, target),
      () => facade.findGaps(caller, target),
      () => facade.readFile(caller, 'lo', 'f'),
      () => facade.rollbackBatch(caller, 'lo'),
    ]) {
      await expect(run()).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(gaps.find).not.toHaveBeenCalled();
    expect(previews.preview).not.toHaveBeenCalled();
    expect(imports.import).not.toHaveBeenCalled();
    expect(imports.rollbackBatch).not.toHaveBeenCalled();
    expect(batches.readFile).not.toHaveBeenCalled();
  });

  it('khoảng thiếu: kiểm READ theo nguồn rồi dò trên tài khoản đã xác minh', async () => {
    const { facade, access, gaps } = setup();
    await expect(facade.findGaps(caller, { cashBookId: 'cb' })).resolves.toBe(
      'khoảng thiếu',
    );
    expect(access.assertSource).toHaveBeenCalledWith(
      'u1',
      'CASH',
      ErpAction.READ,
    );
    expect(gaps.find).toHaveBeenCalledWith({ label: 'Vietcombank 0071/02' });
  });

  it('rollback lô: kiểm DELETE theo nguồn của lô, ghi người hoàn tác', async () => {
    const { facade, access, imports, batches } = setup();
    await facade.rollbackBatch(caller, 'lo');
    expect(batches.sourceTypeOf).toHaveBeenCalledWith('lo', 'b1');
    expect(access.assertSource).toHaveBeenCalledWith(
      'u1',
      'CASH',
      ErpAction.DELETE,
    );
    expect(imports.rollbackBatch).toHaveBeenCalledWith('lo', 'b1', 'u1');
  });

  it('đọc file gốc: lô trong chi nhánh, quyền READ theo nguồn của lô', async () => {
    const { facade, access, batches } = setup();
    await facade.readFile(caller, 'lo', 'f');
    expect(batches.sourceTypeOf).toHaveBeenCalledWith('lo', 'b1');
    expect(access.assertSource).toHaveBeenCalledWith(
      'u1',
      'CASH',
      ErpAction.READ,
    );
  });

  it('lịch sử cần đúng một tài khoản hoặc sổ quỹ', async () => {
    const { facade } = setup();
    await expect(facade.listBatches(caller, {})).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      facade.listBatches(caller, { bankAccountId: 'a', cashBookId: 'b' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('tên file mẫu không có ký tự cấm', async () => {
    const out = await setup().facade.template(caller, { bankAccountId: 'a' });
    expect(out.fileName).toBe('Mau_import_sao_ke_Vietcombank_0071_02.xlsx');
  });
});

describe('ImportCashflowStatementDto.skipKeys', () => {
  const check = async (skipKeys: unknown) => {
    const dto = plainToInstance(ImportCashflowStatementDto, { skipKeys });
    return { dto, errors: await validate(dto) };
  };

  it('nhận chuỗi JSON từ form multipart', async () => {
    const { dto, errors } = await check('["REF_1","REF_2"]');
    expect(errors).toEqual([]);
    expect(dto.skipKeys).toEqual(['REF_1', 'REF_2']);
  });

  it.each(['không phải JSON', '{"a":1}', '[1]'])('từ chối %s', async (v) => {
    expect((await check(v)).errors).toHaveLength(1);
  });
});
