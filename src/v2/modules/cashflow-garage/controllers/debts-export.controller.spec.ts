import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { DebtsExportController } from './debts-export.controller';
import type { DebtsExportJobsService } from '../services/debts-export-jobs.service';

function makeController(grants: unknown[] = []) {
  const history = jest.fn().mockReturnValue({ items: [] });
  const jobs = {
    start: jest.fn().mockReturnValue({ jobId: 'j1' }),
    runner: jest.fn().mockReturnValue({ listHistoryForUser: history }),
  };
  const controller = new DebtsExportController(
    jobs as unknown as DebtsExportJobsService,
    { getUserPermissions: jest.fn().mockResolvedValue(grants) } as never,
  );
  return { controller, jobs, history };
}

describe('DebtsExportController', () => {
  it('start chuyển kind, query bảng, chi nhánh ERP và user cho service', async () => {
    const { controller, jobs } = makeController();

    const res = await controller.start(
      'customers',
      { groupBy: 'vehicle' },
      'b1',
      {
        user: { sub: 'u1' },
      },
    );

    expect(res).toEqual({ jobId: 'j1' });
    expect(jobs.start).toHaveBeenCalledWith(
      'customers',
      { groupBy: 'vehicle' },
      'b1',
      'u1',
      false,
    );
  });

  it('cột hóa đơn chỉ vào file khi có INVOICES:READ; lọc theo cột đó mà thiếu quyền thì 403', async () => {
    const user = { user: { sub: 'u1' } };
    const full = makeController([{ resource: 'invoices', action: 'read' }]);
    await full.controller.start('all', {}, 'b1', user);
    expect(full.jobs.start.mock.lastCall[4]).toBe(true);

    const debtsOnly = makeController();
    await expect(
      debtsOnly.controller.start(
        'all',
        { column_filters: '{"invoiceStatus":["NONE"]}' },
        'b1',
        user,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(debtsOnly.jobs.start).not.toHaveBeenCalled();
  });

  it('thiếu user trong token thì từ chối', async () => {
    const { controller } = makeController();
    await expect(controller.start('all', {}, 'b1', {})).rejects.toThrow(
      BadRequestException,
    );
  });

  it('history chuyển page, pageSize dạng số', () => {
    const { controller, history } = makeController();

    controller.history('suppliers', { user: { sub: 'u1' } }, '2', '5');

    expect(history).toHaveBeenCalledWith('u1', 2, 5);
  });
});
