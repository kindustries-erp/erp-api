import { NotFoundException } from '@nestjs/common';
import { InvoiceLifecycleService } from './invoice-lifecycle.service';
import { ErpInvoiceVoucherNetOff } from '../entities/erp_invoice_voucher_netoff.entity';
import { ErpInvoice } from '../entities/erp_invoice.entity';

describe('InvoiceLifecycleService - linkVouchersToInvoice', () => {
  let service: InvoiceLifecycleService;
  let repository: any;
  let bankTransactionsCoreService: any;
  let branchService: { assign: jest.Mock };

  beforeEach(() => {
    repository = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      merge: jest.fn((target: any, source: any) =>
        Object.assign(target, source),
      ),
      save: jest.fn().mockImplementation(async (entity) => entity),
      manager: {
        findOne: jest.fn().mockResolvedValue(null),
        find: jest.fn(),
        create: jest
          .fn()
          .mockImplementation((_entity: any, data: any) => ({ ...data })),
        save: jest.fn().mockResolvedValue([]),
        delete: jest.fn().mockResolvedValue({ affected: 1 }),
        query: jest.fn(),
      },
    };

    repository.manager.transaction = jest.fn((run: (m: unknown) => unknown) =>
      run(repository.manager),
    );

    bankTransactionsCoreService = {};

    branchService = {
      assign: jest.fn().mockResolvedValue({ updated: [], skipped: [] }),
    };
    service = new InvoiceLifecycleService(
      repository,
      { find: jest.fn().mockResolvedValue([]) } as any,
      { deleteObject: jest.fn() } as any,
      bankTransactionsCoreService,
      {
        createJournalEntry: jest.fn(),
        deleteJournalEntryBySource: jest.fn(),
        updateJournalEntryBranch: jest.fn(),
      } as any,
      branchService as any,
    );
  });

  it('auto-sets invoice branch when invoice has no branch and all linked statements share one branch', async () => {
    repository.findOne.mockResolvedValue({
      id: 'inv-1',
      isDeleted: false,
      branchId: null,
    });
    repository.manager.find.mockResolvedValue([
      { id: 'txn-1', branchId: 'branch-a' },
      { id: 'txn-2', branchId: 'branch-a' },
    ]);

    await service.linkVouchersToInvoice('inv-1', [
      { bankTransactionId: 'txn-1', netOffAmount: 100 },
      { bankTransactionId: 'txn-2', netOffAmount: 50 },
    ]);

    expect(branchService.assign).toHaveBeenCalledWith(['inv-1'], ['branch-a'], {
      onlyIfUnassigned: true,
    });
  });

  it('skips auto-set when linked statements have mixed branches but still links vouchers', async () => {
    repository.findOne.mockResolvedValue({
      id: 'inv-1',
      isDeleted: false,
      branchId: null,
    });
    repository.manager.find.mockResolvedValue([
      { id: 'txn-1', branchId: 'branch-a' },
      { id: 'txn-2', branchId: 'branch-b' },
    ]);

    const result = await service.linkVouchersToInvoice('inv-1', [
      { bankTransactionId: 'txn-1', netOffAmount: 100 },
      { bankTransactionId: 'txn-2', netOffAmount: 50 },
    ]);

    expect(repository.save).not.toHaveBeenCalled();
    expect(repository.manager.save).toHaveBeenCalled();
    expect(result).toEqual({ message: 'Đã liên kết phiếu thành công' });
  });

  it('does not override existing invoice branch', async () => {
    repository.findOne.mockResolvedValue({
      id: 'inv-1',
      isDeleted: false,
      branchId: 'branch-existing',
    });

    await service.linkVouchersToInvoice('inv-1', [
      { bankTransactionId: 'txn-1', netOffAmount: 10 },
    ]);

    expect(repository.manager.find).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
    expect(repository.manager.save).toHaveBeenCalled();
  });

  it('skips auto-set when one or more linked statements are missing', async () => {
    repository.findOne.mockResolvedValue({
      id: 'inv-1',
      isDeleted: false,
      branchId: null,
    });
    repository.manager.find.mockResolvedValue([
      { id: 'txn-1', branchId: 'branch-a' },
    ]);

    await service.linkVouchersToInvoice('inv-1', [
      { bankTransactionId: 'txn-1', netOffAmount: 10 },
      { bankTransactionId: 'txn-2', netOffAmount: 20 },
    ]);

    expect(repository.save).not.toHaveBeenCalled();
    expect(repository.manager.save).toHaveBeenCalled();
  });

  it('does not trigger garage case settlement sync when linking vouchers (Decoupled)', async () => {
    repository.findOne.mockResolvedValue({
      id: 'inv-1',
      isDeleted: false,
      branchId: 'branch-a',
    });
    repository.manager.find.mockResolvedValue([
      { id: 'txn-1', branchId: 'branch-a' },
    ]);

    await service.linkVouchersToInvoice('inv-1', [
      { bankTransactionId: 'txn-1', netOffAmount: 1000 },
    ]);

    expect(repository.manager.query).not.toHaveBeenCalledWith(
      expect.stringContaining('kgara_case_linked_invoice'),
      expect.anything(),
    );
  });

  it('skips auto-set when linked statements have empty branch', async () => {
    repository.findOne.mockResolvedValue({
      id: 'inv-1',
      isDeleted: false,
      branchId: null,
    });
    repository.manager.find.mockResolvedValue([
      { id: 'txn-1', branchId: 'branch-a' },
      { id: 'txn-2', branchId: null },
    ]);

    await service.linkVouchersToInvoice('inv-1', [
      { bankTransactionId: 'txn-1', netOffAmount: 10 },
      { bankTransactionId: 'txn-2', netOffAmount: 20 },
    ]);

    expect(repository.save).not.toHaveBeenCalled();
    expect(repository.manager.save).toHaveBeenCalled();
  });

  it('throws NotFoundException when invoice does not exist', async () => {
    repository.findOne.mockResolvedValue(null);

    await expect(
      service.linkVouchersToInvoice('inv-missing', [
        { bankTransactionId: 'txn-1', netOffAmount: 10 },
      ]),
    ).rejects.toThrow(NotFoundException);
  });

  it('unlinks voucher', async () => {
    const result = await service.removeVoucherFromInvoice('inv-1', 'txn-1');

    expect(repository.manager.delete).toHaveBeenCalledWith(
      ErpInvoiceVoucherNetOff,
      {
        invoiceId: 'inv-1',
        bankTransactionId: 'txn-1',
      },
    );
    expect(result).toEqual({ message: 'Đã xóa liên kết phiếu thành công' });
  });

  it('updates invoice', async () => {
    const invoice = {
      id: 'inv-1',
      isDeleted: false,
      branchId: 'branch-a',
      postingStatus: 'UNPOSTED',
      items: [],
    };

    repository.findOne
      .mockResolvedValueOnce(invoice)
      .mockResolvedValueOnce({ ...invoice, voucherNetOffs: [] });

    await service.update('inv-1', { notes: 'updated' } as any);

    expect(repository.manager.save).toHaveBeenCalledWith(
      ErpInvoice,
      expect.objectContaining({ id: 'inv-1', notes: 'updated' }),
    );
  });

  it('unposts invoice and removes net-offs', async () => {
    const invoice = {
      id: 'inv-1',
      postingStatus: 'POSTED',
      isDeleted: false,
    };

    repository.findOne.mockResolvedValue(invoice);
    repository.manager.find.mockResolvedValue([
      { invoiceId: 'inv-1', bankTransactionId: 'txn-1' },
      { invoiceId: 'inv-1', bankTransactionId: 'txn-2' },
    ]);

    await service.unpostInvoice('inv-1');

    expect(repository.manager.delete).toHaveBeenCalledWith(
      ErpInvoiceVoucherNetOff,
      { invoiceId: 'inv-1' },
    );
  });

  describe('findOne - ambiguous invoice number lookup', () => {
    it('rejects a bare invoice number that matches several invoices', async () => {
      repository.find.mockResolvedValueOnce([
        { invoiceNo: '8100897', serialNo: 'K26TAN' },
        { invoiceNo: '8100897', serialNo: 'C26TGA' },
      ]);

      await expect(service.findOne('8100897')).rejects.toThrow(
        /trùng số.*ký hiệu_số/,
      );
    });

    it('returns the single invoice when a bare number matches exactly one', async () => {
      const invoice = { id: 'inv-1', invoiceNo: '8100897', serialNo: 'K26TAN' };
      repository.find.mockResolvedValueOnce([invoice]);

      const result: any = await service.findOne('8100897');

      expect(result.data.id).toBe('inv-1');
    });
  });

  describe('bulkSetBranch', () => {
    it('delegates to InvoiceBranchService and reports every touched invoice', async () => {
      const branchService = {
        assign: jest
          .fn()
          .mockResolvedValue({ updated: ['inv-1'], skipped: ['inv-2'] }),
      };
      const local = new InvoiceLifecycleService(
        repository,
        { find: jest.fn().mockResolvedValue([]) } as any,
        { deleteObject: jest.fn() } as any,
        bankTransactionsCoreService,
        { createJournalEntry: jest.fn() } as any,
        branchService as any,
      );

      const result = await local.bulkSetBranch(
        ['inv-1', 'inv-2'],
        ['branch-a'],
      );

      expect(branchService.assign).toHaveBeenCalledWith(
        ['inv-1', 'inv-2'],
        ['branch-a'],
      );
      expect(result).toEqual({ updated: 2, ids: ['inv-1', 'inv-2'] });
    });
  });
});
