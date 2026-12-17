import { TransactionQueryService } from './transaction-query.service';

describe('TransactionQueryService - Server-side Sorting', () => {
  let service: TransactionQueryService;
  let qbMock: any;
  let totalsQbMock: any;
  let transactionRepoMock: any;
  let transactionAccountingServiceMock: any;

  beforeEach(() => {
    totalsQbMock = {
      expressionMap: { orderBys: {}, selects: [] },
      offset: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue({
        totalCredit: '1000',
        totalDebit: '500',
        totalNetOff: '200',
        totalRemaining: '800',
      }),
    };

    qbMock = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      leftJoin: jest.fn().mockReturnThis(),
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
      clone: jest.fn().mockReturnValue(totalsQbMock),
    };

    const managerMock = {
      createQueryBuilder: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([]),
      }),
    };

    transactionRepoMock = {
      createQueryBuilder: jest.fn().mockReturnValue(qbMock),
      manager: managerMock,
    };

    transactionAccountingServiceMock = {
      getTransactionPosting: jest.fn().mockResolvedValue({}),
    };

    service = new TransactionQueryService(
      transactionRepoMock as any,
      transactionAccountingServiceMock as any,
    );
  });

  it('defaults to sorting by txn.transDate DESC, txn.createdAt DESC when no sort is passed', async () => {
    await service.getTransactions({ page: 1, pageSize: 20 });

    expect(qbMock.orderBy).toHaveBeenCalledWith('txn.transDate', 'DESC');
    expect(qbMock.addOrderBy).toHaveBeenCalledWith('txn.createdAt', 'DESC');
  });

  it('sorts by thu (creditAmount) DESC when requested', async () => {
    await service.getTransactions({
      page: 1,
      pageSize: 20,
      sortBy: 'thu',
      sortOrder: 'DESC',
    });

    expect(qbMock.orderBy).toHaveBeenCalledWith('txn.creditAmount', 'DESC');
    expect(qbMock.addOrderBy).toHaveBeenCalledWith('txn.createdAt', 'DESC');
  });

  it('sorts by account ASC for BANK source type', async () => {
    await service.getTransactions({
      page: 1,
      pageSize: 20,
      sourceType: 'BANK',
      sorts: ['account'],
    });

    expect(qbMock.orderBy).toHaveBeenCalledWith('bankAccount.bankName', 'ASC');
    expect(qbMock.addOrderBy).toHaveBeenCalledWith('txn.createdAt', 'DESC');
  });

  it('sorts by referenceNumber DESC using sorts array parameter', async () => {
    await service.getTransactions({
      page: 1,
      pageSize: 20,
      sorts: ['-referenceNumber'],
    });

    expect(qbMock.orderBy).toHaveBeenCalledWith('txn.referenceNumber', 'DESC');
    expect(qbMock.addOrderBy).toHaveBeenCalledWith('txn.createdAt', 'DESC');
  });

  it('sorts by correspondentName ASC when requested', async () => {
    await service.getTransactions({
      page: 1,
      pageSize: 20,
      sorts: ['correspondentName'],
    });

    expect(qbMock.orderBy).toHaveBeenCalledWith(
      "COALESCE(NULLIF(txn.correspondentName, ''), NULLIF(txn.correspondentAccount, ''))",
      'ASC',
    );
    expect(qbMock.addOrderBy).toHaveBeenCalledWith('txn.createdAt', 'DESC');
  });

  it('sorts by note DESC when requested', async () => {
    await service.getTransactions({
      page: 1,
      pageSize: 20,
      sorts: ['-note'],
    });

    expect(qbMock.orderBy).toHaveBeenCalledWith('txn.note', 'DESC');
    expect(qbMock.addOrderBy).toHaveBeenCalledWith('txn.createdAt', 'DESC');
  });

  it('filters by linked invoice number through netoff join', async () => {
    await service.getTransactions({
      page: 1,
      pageSize: 20,
      columnFilters: JSON.stringify({ invoiceNo: ['0000123'] }),
    } as any);

    expect(qbMock.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('i.invoice_no IN (:...vals_invoiceNo)'),
      { vals_invoiceNo: ['0000123'] },
    );
  });
});

describe('TransactionQueryService - getTransaction description', () => {
  it('keeps bank description and exposes posting description separately', async () => {
    const txn = {
      id: 'txn-1',
      description: '(B/O CT BAO HIEM PJICO HA NOI) IBVCB.202602065087004827',
      note: 'không biết cho xe nào, hóa đơn bao nhiêu',
      creditAmount: '8038653',
      debitAmount: '0',
    };
    const transactionRepoMock = {
      findOne: jest.fn().mockResolvedValue(txn),
      manager: {
        createQueryBuilder: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnThis(),
          addSelect: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          groupBy: jest.fn().mockReturnThis(),
          getRawMany: jest.fn().mockResolvedValue([]),
        }),
      },
    };
    const transactionAccountingServiceMock = {
      getTransactionPosting: jest.fn().mockResolvedValue({
        postingStatus: 'POSTED',
        description: 'không biết cho xe nào, hóa đơn bao nhiêu',
        lines: [],
      }),
    };
    const service = new TransactionQueryService(
      transactionRepoMock as any,
      transactionAccountingServiceMock as any,
    );

    const result = await service.getTransaction('txn-1');

    expect(result.description).toBe(txn.description);
    expect(result.postingDescription).toBe(
      'không biết cho xe nào, hóa đơn bao nhiêu',
    );
    expect(result.postingStatus).toBe('POSTED');
  });

  it('uses applyNumberSearchFilter in getColumnOptions for creditAmount and debitAmount', async () => {
    const totalsMock: any = {
      expressionMap: { groupBys: [], orderBys: {}, selects: [] },
      orderBy: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue({ cnt: '1' }),
    };
    const optQb: any = {
      leftJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      offset: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      clone: jest.fn().mockReturnValue(totalsMock),
      getRawMany: jest
        .fn()
        .mockResolvedValue([{ value: '1500000', label: '1500000' }]),
    };
    const svc = new TransactionQueryService(
      { createQueryBuilder: jest.fn().mockReturnValue(optQb) } as any,
      { getTransactionPosting: jest.fn() } as any,
    );

    const res = await svc.getColumnOptions(
      'debitAmount',
      '-1.500.000 đ',
      1,
      20,
    );
    expect(res.items).toEqual([{ value: '1500000', label: '1500000' }]);

    const bracketArg = optQb.andWhere.mock.calls.find(
      ([sql]: [unknown]) => typeof (sql as any)?.whereFactory === 'function',
    )?.[0];
    expect(bracketArg).toBeDefined();
    const sqb: any = { where: jest.fn(), orWhere: jest.fn() };
    bracketArg.whereFactory(sqb);
    expect(sqb.where).toHaveBeenCalledWith(
      expect.stringContaining('txn.debitAmount = :col_search_num_0'),
      { col_search_num_0: 1500000, col_search_like_0: '%1500000%' },
    );
  });
});
