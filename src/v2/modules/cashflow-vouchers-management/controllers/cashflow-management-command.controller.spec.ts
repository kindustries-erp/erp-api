import type { CashflowVouchersManagementWriteFacade } from '../cashflow-vouchers-management-write.facade';
import { CashflowManagementCommandController } from './cashflow-management-command.controller';
import { CashflowMasterBalancesController } from './cashflow-master-balances.controller';
import { CashflowMastersController } from './cashflow-masters.controller';
import type { CashflowMasterBalanceService } from '../services/cashflow-master-balance.service';
import type { CashflowMasterService } from '../services/cashflow-master.service';

const methods = (proto: object) =>
  Object.getOwnPropertyNames(proto).filter(
    (n) => n !== 'constructor' && n !== 'caller',
  );

describe('CashflowManagementCommandController', () => {
  const facade = {
    createManual: jest.fn(),
    import: jest.fn(),
    rollbackBatch: jest.fn(),
    update: jest.fn(),
    getPosting: jest.fn(),
    post: jest.fn(),
    unpost: jest.fn(),
  };
  const ctrl = new CashflowManagementCommandController(
    facade as unknown as CashflowVouchersManagementWriteFacade,
  );
  const req = { user: { sub: 'u1' } };

  it('route tĩnh (manual, import, batch) khai báo trước route có :id', () => {
    const order = methods(CashflowManagementCommandController.prototype);
    expect(order.slice(0, 3)).toEqual([
      'createManual',
      'importFiles',
      'rollbackBatch',
    ]);
  });

  it('chuyển user, chi nhánh header và file xuống facade', async () => {
    await ctrl.importFiles(
      undefined as never,
      { bankAccountId: 'a' },
      req,
      'b1',
    );
    expect(facade.import).toHaveBeenCalledWith(
      { userId: 'u1', branchId: 'b1' },
      [],
      { bankAccountId: 'a' },
    );
    await ctrl.post('id', { lines: [] }, req, undefined);
    expect(facade.post).toHaveBeenCalledWith(
      { userId: 'u1', branchId: undefined },
      'id',
      { lines: [] },
    );
  });
});

describe('Controller danh mục', () => {
  it('danh sách tài khoản NH / sổ quỹ: ưu tiên branchId của query, không có thì lấy header', async () => {
    const masters = { list: jest.fn() };
    const ctrl = new CashflowMastersController(
      masters as unknown as CashflowMasterService,
    );
    await ctrl.listBankAccounts({ startDate: '2026-11-01' }, 'hdr');
    expect(masters.list).toHaveBeenCalledWith('BANK', {
      startDate: '2026-11-01',
      branchId: 'hdr',
    });
    await ctrl.listCashBooks({ branchId: 'q' }, 'hdr');
    expect(masters.list).toHaveBeenCalledWith('CASH', { branchId: 'q' });
  });

  it('số dư: đúng loại theo route', async () => {
    const balances = { listBalances: jest.fn(), removeBalance: jest.fn() };
    const ctrl = new CashflowMasterBalancesController(
      balances as unknown as CashflowMasterBalanceService,
    );
    await ctrl.listCashBalances({ cashBookId: 'cb' });
    expect(balances.listBalances).toHaveBeenCalledWith('CASH', 'cb');
    await ctrl.removeBankBalance('x');
    expect(balances.removeBalance).toHaveBeenCalledWith('BANK', 'x');
  });
});
