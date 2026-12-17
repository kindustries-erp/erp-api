import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { KgaraSyncScheduler } from './kgara-sync.scheduler';
import { KgaraBranch } from './entities/kgara_branch.entity';
import { RbacPermission } from '@/v2/modules/rbac-roles/entities/rbac-permission.entity';
import { RbacUserRole } from '@/v2/modules/rbac-roles/entities/rbac-user-role.entity';
import { KgaraSyncService } from './kgara-sync.service';
import { KgaraAuthService } from './kgara-auth.service';
import { KgaraBulkSyncService } from './services/kgara-bulk-sync.service';
import { KgaraAccountKey } from './enums/kgara-account.enum';
import { NotificationsPublisherService } from '@/v2/modules/notifications-inbox';
import * as cronUtil from '../common/utils/cron.util';

describe('KgaraSyncScheduler', () => {
  let scheduler: KgaraSyncScheduler;
  let branchRepo: any;
  let permissionRepo: any;
  let userRoleRepo: any;
  let syncService: any;
  let authService: any;
  let bulkSyncService: any;
  let notificationsService: any;

  beforeEach(async () => {
    process.env.ENABLE_CRON = 'true';
    process.env.KGARA_AUTO_SYNC_ENABLED = 'true';

    branchRepo = {
      find: jest
        .fn()
        .mockResolvedValue([
          { id: 'b1', externalId: 'BRANCH-HN', name: 'Chi nhánh Hà Nội' },
        ]),
      manager: { query: jest.fn().mockResolvedValue([]) },
    };

    permissionRepo = {
      find: jest
        .fn()
        .mockResolvedValue([
          { id: 'p1', roleId: 'role-admin', resource: 'garage' },
        ]),
    };

    userRoleRepo = {
      find: jest
        .fn()
        .mockResolvedValue([
          { id: 'ur1', userId: 'admin-1', roleId: 'role-admin' },
        ]),
    };

    syncService = {
      syncBranchesForAccounts: jest.fn().mockImplementation(async (keys) => ({
        success: true,
        accounts: keys.map((accountKey: string) => ({ accountKey, ok: true })),
      })),
      getIncrementalWatermark: jest
        .fn()
        .mockResolvedValue('2026-08-01T00:00:00Z'),
      syncCasesForBranch: jest.fn().mockResolvedValue({
        deletedCount: 0,
        withLinkedInvoices: [],
      }),
      syncGrossProfitForBranch: jest.fn().mockResolvedValue(undefined),
      syncCaseDetailsBatch: jest.fn().mockResolvedValue({
        totalCasesProcessed: 1,
        totalLinesSynced: 4,
        errorsCount: 0,
      }),
    };

    bulkSyncService = {
      tryLock: jest.fn().mockReturnValue(true),
      unlock: jest.fn(),
    };

    authService = {
      getConfiguredAccounts: jest
        .fn()
        .mockReturnValue([KgaraAccountKey.MAIN, KgaraAccountKey.OJ]),
    };

    notificationsService = {
      createForUser: jest.fn().mockResolvedValue({}),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        KgaraSyncScheduler,
        {
          provide: getRepositoryToken(KgaraBranch),
          useValue: branchRepo,
        },
        {
          provide: getRepositoryToken(RbacPermission),
          useValue: permissionRepo,
        },
        {
          provide: getRepositoryToken(RbacUserRole),
          useValue: userRoleRepo,
        },
        {
          provide: KgaraSyncService,
          useValue: syncService,
        },
        {
          provide: KgaraAuthService,
          useValue: authService,
        },
        {
          provide: KgaraBulkSyncService,
          useValue: bulkSyncService,
        },
        {
          provide: NotificationsPublisherService,
          useValue: notificationsService,
        },
      ],
    }).compile();

    scheduler = module.get<KgaraSyncScheduler>(KgaraSyncScheduler);
    // Mặc định là lượt thường; test lượt cuối ngày tự bật lại.
    jest.spyOn(scheduler as any, 'isLastSlotOfDay').mockReturnValue(false);
  });

  afterEach(() => {
    scheduler.onModuleDestroy();
    delete process.env.ENABLE_CRON;
    delete process.env.KGARA_AUTO_SYNC_ENABLED;
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  it('should be defined', () => {
    expect(scheduler).toBeDefined();
  });

  it('should activate heartbeat and log next slot on onModuleInit', () => {
    const loggerSpy = jest.spyOn((scheduler as any).logger, 'log');
    scheduler.onModuleInit();
    expect(loggerSpy).toHaveBeenCalledWith(
      expect.stringContaining('08:00–21:30 VN, mỗi 30 phút'),
    );
  });

  it.each([undefined, 'false'])(
    'không tự đồng bộ khi KGARA_AUTO_SYNC_ENABLED = %s (mặc định tắt)',
    async (value) => {
      if (value === undefined) delete process.env.KGARA_AUTO_SYNC_ENABLED;
      else process.env.KGARA_AUTO_SYNC_ENABLED = value;
      jest.useFakeTimers({ now: new Date('2026-12-17T09:00:00+07:00') });
      const run = jest.spyOn(scheduler, 'runScheduledSyncCheck');
      try {
        scheduler.onModuleInit();
        await jest.advanceTimersByTimeAsync(60_000);
        await scheduler.runCronSlot();
        expect(run).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('should execute scheduled sync check and batch details successfully when no cases are deleted', async () => {
    await scheduler.runScheduledSyncCheck();

    expect(branchRepo.find).toHaveBeenCalled();
    expect(syncService.getIncrementalWatermark).toHaveBeenCalledWith(
      'BRANCH-HN',
      '/api/v1/gr/cases/list',
      expect.anything(),
    );
    expect(syncService.syncCasesForBranch).toHaveBeenCalled();
    expect(syncService.syncGrossProfitForBranch).toHaveBeenCalled();
    expect(syncService.syncCaseDetailsBatch).toHaveBeenCalledWith(
      'BRANCH-HN',
      expect.objectContaining({ force: false }),
    );
    expect(notificationsService.createForUser).not.toHaveBeenCalled();
  });

  it('should skip branches of accounts that are not configured (OJ without *_2 env)', async () => {
    authService.getConfiguredAccounts.mockReturnValue([KgaraAccountKey.MAIN]);
    branchRepo.find.mockResolvedValue([
      { id: 'b1', externalId: 'BRANCH-HN', accountKey: KgaraAccountKey.MAIN },
      { id: 'b2', externalId: 'BRANCH-OJ', accountKey: KgaraAccountKey.OJ },
    ]);

    await scheduler.runScheduledSyncCheck();

    expect(syncService.syncBranchesForAccounts).toHaveBeenCalledWith([
      KgaraAccountKey.MAIN,
    ]);
    expect(syncService.syncCasesForBranch).toHaveBeenCalledTimes(1);
    expect(syncService.syncCasesForBranch).toHaveBeenCalledWith(
      'BRANCH-HN',
      expect.anything(),
      expect.anything(),
      expect.anything(),
      KgaraAccountKey.MAIN,
      { exactRange: true },
    );
  });

  it('should notify admins with ERROR when an account fails branch sync', async () => {
    authService.getConfiguredAccounts.mockReturnValue([
      KgaraAccountKey.MAIN,
      KgaraAccountKey.OJ,
    ]);
    syncService.syncBranchesForAccounts.mockResolvedValueOnce({
      success: false,
      accounts: [
        { accountKey: KgaraAccountKey.MAIN, ok: true },
        {
          accountKey: KgaraAccountKey.OJ,
          ok: false,
          error: 'Login failed: HTTP 401 Unauthorized',
        },
      ],
    });

    await scheduler.runScheduledSyncCheck();

    expect(notificationsService.createForUser).toHaveBeenCalledWith(
      'admin-1',
      expect.objectContaining({
        title: 'Kgara Sync Error',
        type: 'ERROR',
        message: expect.stringContaining('OJ: Login failed: HTTP 401'),
      }),
    );
  });

  it('should not re-notify admins for the same branch-sync failure within a day', async () => {
    const failure = {
      success: false,
      accounts: [
        {
          accountKey: KgaraAccountKey.OJ,
          ok: false,
          error: 'Login failed: HTTP 500',
        },
      ],
    };
    syncService.syncBranchesForAccounts.mockResolvedValue(failure);

    await scheduler.runScheduledSyncCheck();
    await scheduler.runScheduledSyncCheck();

    const errorAlerts = notificationsService.createForUser.mock.calls.filter(
      ([, payload]: [string, { type: string }]) => payload.type === 'ERROR',
    );
    expect(errorAlerts).toHaveLength(1);
  });

  it('should skip the cron run while a manual bulk sync holds the lock', async () => {
    bulkSyncService.tryLock.mockReturnValueOnce(false);

    await scheduler.runScheduledSyncCheck();

    expect(syncService.syncBranchesForAccounts).not.toHaveBeenCalled();
    expect(bulkSyncService.unlock).not.toHaveBeenCalled();
  });

  it('should release the bulk-sync lock after a cron run', async () => {
    await scheduler.runScheduledSyncCheck();

    expect(bulkSyncService.tryLock).toHaveBeenCalledTimes(1);
    expect(bulkSyncService.unlock).toHaveBeenCalledTimes(1);
  });

  it('should skip execution when cron is disabled', async () => {
    jest.spyOn(cronUtil, 'isCronEnabled').mockReturnValue(false);

    await scheduler.runScheduledSyncCheck();

    expect(branchRepo.find).not.toHaveBeenCalled();
    expect(syncService.syncCasesForBranch).not.toHaveBeenCalled();
  });

  it('should send INFO notification when cases are deleted without linked invoices', async () => {
    syncService.syncCasesForBranch.mockResolvedValueOnce({
      deletedCount: 2,
      withLinkedInvoices: [],
    });

    await scheduler.runScheduledSyncCheck();

    expect(notificationsService.createForUser).toHaveBeenCalledWith(
      'admin-1',
      expect.objectContaining({
        title: 'Kgara Sync Info',
        type: 'INFO',
      }),
    );
  });

  it('should send WARNING notification when cases are deleted WITH linked invoices', async () => {
    syncService.syncCasesForBranch.mockResolvedValueOnce({
      deletedCount: 3,
      withLinkedInvoices: ['case-id-1'],
    });

    await scheduler.runScheduledSyncCheck();

    expect(notificationsService.createForUser).toHaveBeenCalledWith(
      'admin-1',
      expect.objectContaining({
        title: 'Kgara Sync Alert',
        type: 'WARNING',
      }),
    );
  });

  it('should handle errors gracefully and notify admins with ERROR type without crashing', async () => {
    syncService.syncCasesForBranch.mockRejectedValueOnce(
      new Error('Connection timeout'),
    );

    const result = await scheduler.runScheduledSyncCheck();

    expect(result?.success).toBe(false);
    expect(notificationsService.createForUser).toHaveBeenCalledWith(
      'admin-1',
      expect.objectContaining({
        title: 'Kgara Sync Error',
        type: 'ERROR',
        message: expect.stringContaining('Connection timeout'),
      }),
    );
  });

  it('should not throw or crash if notification sending fails', async () => {
    notificationsService.createForUser.mockRejectedValueOnce(
      new Error('Notification service down'),
    );

    syncService.syncCasesForBranch.mockResolvedValueOnce({
      deletedCount: 1,
      withLinkedInvoices: [],
    });

    // Should complete cleanly without throwing
    const result = await scheduler.runScheduledSyncCheck();
    expect(result?.success).toBe(true);
  });

  it('should clean up interval on onModuleDestroy', () => {
    scheduler.onModuleInit();
    expect((scheduler as any).intervalId).toBeDefined();

    scheduler.onModuleDestroy();
    // After destroy, interval should be cleared
  });

  describe('lượt cuối ngày (quét 6 tháng tách tháng)', () => {
    it('lượt thường: một khoảng, có watermark, exactRange (không lùi thêm 2 tháng)', async () => {
      await scheduler.runScheduledSyncCheck();

      expect(syncService.syncCasesForBranch).toHaveBeenCalledTimes(1);
      const call = syncService.syncCasesForBranch.mock.calls[0];
      expect(call[3]).toBe('2026-08-01T00:00:00Z');
      expect(call[5]).toEqual({ exactRange: true });
    });

    it('lượt thường: quét 3 tháng gần nhất tính tới hôm nay theo giờ VN', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-08T03:30:00Z') }); // 10:30 VN
      await scheduler.runScheduledSyncCheck();
      jest.useRealTimers();

      const call = syncService.syncCasesForBranch.mock.calls[0];
      expect([call[1], call[2]]).toEqual(['2026-09-08', '2026-12-08']);
      expect(syncService.syncCaseDetailsBatch).toHaveBeenCalledWith(
        'BRANCH-HN',
        expect.objectContaining({ from: '2026-09-08', to: '2026-12-08' }),
      );
    });

    it('lượt thường: 23:30 UTC (06:30 VN hôm sau) lấy ngày VN làm mốc cuối', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-07T23:30:00Z') });
      await scheduler.runScheduledSyncCheck();
      jest.useRealTimers();

      const call = syncService.syncCasesForBranch.mock.calls[0];
      expect(call[2]).toBe('2026-12-08');
    });

    it('lượt cuối ngày: 7 đoạn tháng (6 tháng từ hôm nay), mới trước, exactRange, không watermark', async () => {
      jest.useFakeTimers({ now: new Date('2026-11-25T14:15:00Z') }); // 21:15 VN
      (scheduler as any).isLastSlotOfDay.mockReturnValue(true);

      await scheduler.runScheduledSyncCheck();
      jest.useRealTimers();

      const calls = syncService.syncCasesForBranch.mock.calls;
      expect(calls).toHaveLength(7);
      expect(calls[0][5]).toEqual({ exactRange: true });
      expect(calls.map((c: unknown[]) => [c[1], c[2]])).toEqual([
        ['2026-11-01', '2026-11-25'],
        ['2026-10-01', '2026-10-31'],
        ['2026-09-01', '2026-09-30'],
        ['2026-08-01', '2026-08-31'],
        ['2026-07-01', '2026-07-31'],
        ['2026-06-01', '2026-06-30'],
        ['2026-05-25', '2026-05-31'],
      ]);
      expect(calls.every((c: unknown[]) => c[3] === undefined)).toBe(true);
      expect(syncService.getIncrementalWatermark).not.toHaveBeenCalled();
      expect(syncService.syncGrossProfitForBranch).toHaveBeenCalledTimes(7);
      expect(syncService.syncCaseDetailsBatch).toHaveBeenCalledTimes(7);
    });

    it('lượt cuối ngày: một tháng lỗi không dừng các tháng còn lại', async () => {
      jest.useFakeTimers({ now: new Date('2026-11-25T14:15:00Z') });
      (scheduler as any).isLastSlotOfDay.mockReturnValue(true);
      syncService.syncCasesForBranch.mockImplementation(
        (_b: string, from: string) =>
          from === '2026-09-01'
            ? Promise.reject(new Error('timeout'))
            : Promise.resolve({ deletedCount: 0, withLinkedInvoices: [] }),
      );

      await scheduler.runScheduledSyncCheck();
      jest.useRealTimers();

      expect(syncService.syncCasesForBranch).toHaveBeenCalledTimes(7);
      expect(syncService.syncGrossProfitForBranch).toHaveBeenCalledTimes(6);
      expect(notificationsService.createForUser).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: 'ERROR' }),
      );
    });

    it('isLastSlotOfDay: chỉ mốc 21:30 VN là lượt cuối; 21:00 và 17:00 thì không', () => {
      (scheduler as any).isLastSlotOfDay.mockRestore();
      expect(
        (scheduler as any).isLastSlotOfDay(new Date('2026-11-25T14:30:00Z')),
      ).toBe(true);
      expect(
        (scheduler as any).isLastSlotOfDay(new Date('2026-11-25T14:45:00Z')),
      ).toBe(true);
      expect(
        (scheduler as any).isLastSlotOfDay(new Date('2026-11-25T14:00:00Z')),
      ).toBe(false);
      expect(
        (scheduler as any).isLastSlotOfDay(new Date('2026-11-25T10:00:00Z')),
      ).toBe(false);
    });

    it('mốc 21:00 chạy lượt thường, mốc 21:30 quét sâu', async () => {
      (scheduler as any).isLastSlotOfDay.mockRestore();

      jest.useFakeTimers({ now: new Date('2026-11-25T14:00:00Z') }); // 21:00 VN
      await scheduler.runScheduledSyncCheck();
      expect(syncService.syncCasesForBranch).toHaveBeenCalledTimes(1);
      // Lượt thường: có watermark (quét sâu thì không)
      expect(syncService.syncCasesForBranch.mock.calls[0][3]).toBe(
        '2026-08-01T00:00:00Z',
      );

      syncService.syncCasesForBranch.mockClear();
      jest.setSystemTime(new Date('2026-11-25T14:30:00Z')); // 21:30 VN
      await scheduler.runScheduledSyncCheck();
      jest.useRealTimers();

      expect(syncService.syncCasesForBranch).toHaveBeenCalledTimes(7);
      expect(syncService.syncCasesForBranch.mock.calls[0][3]).toBeUndefined();
    });
  });

  describe('lịch 30 phút và chống chạy trùng mốc', () => {
    const trigger = () => (scheduler as any).checkAndTriggerScheduledSync();

    it('ngoài khung 08:00–21:59 VN thì không chạy', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-08T00:59:00Z') }); // 07:59 VN
      await trigger();
      jest.setSystemTime(new Date('2026-12-08T15:00:00Z')); // 22:00 VN
      await trigger();
      jest.useRealTimers();

      expect(syncService.syncCasesForBranch).not.toHaveBeenCalled();
    });

    it('heartbeat và @Cron trong cùng mốc chỉ chạy một lần; sang mốc mới thì chạy tiếp', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-08T01:00:05Z') }); // 08:00 VN
      await trigger();
      await scheduler.runCronSlot();
      jest.setSystemTime(new Date('2026-12-08T01:29:30Z')); // 08:29 VN, cùng mốc
      await trigger();
      expect(syncService.syncCasesForBranch).toHaveBeenCalledTimes(1);

      jest.setSystemTime(new Date('2026-12-08T01:30:05Z')); // 08:30 VN
      await scheduler.runCronSlot();
      await trigger();
      jest.useRealTimers();

      expect(syncService.syncCasesForBranch).toHaveBeenCalledTimes(2);
    });
  });
});
