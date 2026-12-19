import {
  EINVOICE_ORIGINAL_PDF_BACKFILL_CRON,
  EinvoiceOriginalPdfBackfillJob,
  resolveBackfillLimit,
} from './einvoice-original-pdf-backfill.job';

describe('EinvoiceOriginalPdfBackfillJob', () => {
  const env = { ...process.env };
  const batch = { runIfIdle: jest.fn() };
  const job = new EinvoiceOriginalPdfBackfillJob(batch as any);
  const counts = (total: number) => ({
    total,
    success: total,
    failed: 0,
    skipped: 0,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.ENABLE_CRON = 'true';
    delete process.env.ENABLE_INVOICE_CRON;
    delete process.env.ORIGINAL_PDF_BACKFILL_LIMIT;
  });
  afterAll(() => {
    process.env = env;
  });

  it('lịch phút 40 mỗi giờ', () => {
    expect(EINVOICE_ORIGINAL_PDF_BACKFILL_CRON).toBe('0 40 * * * *');
  });

  it('chạy mua vào rồi bán ra ở chế độ backfill, trigger cron, bỏ lượt rỗng', async () => {
    batch.runIfIdle
      .mockResolvedValueOnce(counts(5))
      .mockResolvedValueOnce(counts(0));
    const res = await job.run();
    expect(batch.runIfIdle.mock.calls.map((c) => c[0])).toEqual([
      {
        direction: 'IN',
        backfill: true,
        skipEmpty: true,
        limit: 100,
        trigger: 'cron',
      },
      {
        direction: 'OUT',
        backfill: true,
        skipEmpty: true,
        limit: 100,
        trigger: 'cron',
      },
    ]);
    expect(res).toEqual({ IN: counts(5), OUT: counts(0) });
  });

  it('khóa bận ở một chiều thì bỏ chiều đó, lỗi một chiều không chặn chiều kia', async () => {
    batch.runIfIdle
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('db'));
    expect(await job.run()).toEqual({ IN: 'busy', OUT: 'error' });
  });

  it('cron tắt hoặc limit 0 thì không chạy', async () => {
    process.env.ENABLE_INVOICE_CRON = 'false';
    expect(await job.run()).toEqual({ skipped: true, reason: 'cron-disabled' });
    delete process.env.ENABLE_INVOICE_CRON;
    process.env.ORIGINAL_PDF_BACKFILL_LIMIT = '0';
    expect(await job.run()).toEqual({ skipped: true, reason: 'limit-zero' });
    expect(batch.runIfIdle).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, 100],
    ['', 100],
    ['10', 10],
    ['0', 0],
    ['-1', 100],
    ['abc', 100],
  ])('resolveBackfillLimit(%p) = %p', (raw, expected) => {
    expect(resolveBackfillLimit(raw)).toBe(expected);
  });
});
