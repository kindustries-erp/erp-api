import { ConflictException } from '@nestjs/common';

import {
  EinvoiceOriginalPdfBatchService,
  originalPdfLockKey,
} from './einvoice-original-pdf-batch.service';

const inv = (id: string) => ({
  id,
  invoiceNo: id,
  serialNo: 'C26TAA',
  sellerName: 'NCC A',
  buyerName: 'KH B',
});

describe('EinvoiceOriginalPdfBatchService', () => {
  const qb: Record<string, jest.Mock> = {};
  for (const m of ['where', 'andWhere', 'orderBy', 'addOrderBy', 'take'])
    qb[m] = jest.fn(() => qb);
  qb.getMany = jest.fn();
  const dataSource = {
    getRepository: () => ({ createQueryBuilder: () => qb }),
  };
  const pdf = { downloadOne: jest.fn() };
  const release = jest.fn().mockResolvedValue(undefined);
  const lock = { acquireKey: jest.fn() };
  const events: any[] = [];
  const progress = { emit: (e: any) => events.push(e) };
  const service = new EinvoiceOriginalPdfBatchService(
    dataSource as any,
    pdf as any,
    lock as any,
    progress as any,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    events.length = 0;
    lock.acquireKey.mockResolvedValue(release);
  });

  it('khóa theo chiều, chạy từng HĐ, lỗi một HĐ không dừng lượt, phát done', async () => {
    qb.getMany.mockResolvedValue([inv('1'), inv('2'), inv('3')]);
    pdf.downloadOne.mockImplementation(async (i: any) =>
      i.id === '2'
        ? { success: false, pdfError: 'Captcha sai' }
        : i.id === '3'
          ? { success: true, skipped: true }
          : { success: true, via: 'MISA' },
    );
    const onProgress = jest.fn();
    const started = await service.start({
      direction: 'IN',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
      onProgress,
    });
    expect(lock.acquireKey).toHaveBeenCalledWith(
      originalPdfLockKey('IN'),
      expect.stringContaining('mua vào'),
      started.runId,
    );
    expect(started.total).toBe(3);
    const counts = await started.completion;

    expect(counts).toEqual({ total: 3, success: 1, failed: 1, skipped: 1 });
    expect(release).toHaveBeenCalledTimes(1);
    expect(onProgress).toHaveBeenCalledTimes(3);
    const pdfLines = events.filter((e) => e.stage === 'pdf' && e.invoiceId);
    expect(pdfLines).toHaveLength(3);
    expect(pdfLines.every((e) => e.runId === started.runId)).toBe(true);
    expect(pdfLines.find((e) => e.invoiceId === '2')).toMatchObject({
      level: 'warn',
      message: expect.stringContaining('Captcha sai'),
    });
    const done = events.at(-1);
    expect(done).toMatchObject({
      stage: 'done',
      completed: true,
      level: 'warn',
    });
    expect(done.message).toContain('1 thành công, 1 lỗi, 1 bỏ qua / 3');
    // Mặc định bỏ qua HĐ đã lỗi.
    expect(qb.andWhere).toHaveBeenCalledWith(
      "(inv.pdfSource IS NULL OR inv.pdfSource <> 'failed')",
    );
  });

  it('includeFailed bỏ điều kiện failed; ids rỗng thì không query', async () => {
    qb.getMany.mockResolvedValue([]);
    await (
      await service.start({ direction: 'OUT', includeFailed: true })
    ).completion;
    expect(qb.andWhere).not.toHaveBeenCalledWith(
      "(inv.pdfSource IS NULL OR inv.pdfSource <> 'failed')",
    );
    qb.getMany.mockClear();
    const r = await service.start({ direction: 'OUT', ids: [] });
    expect(r.total).toBe(0);
    expect(qb.getMany).not.toHaveBeenCalled();
  });

  it('finish=false dùng runId của lượt cha và không phát done', async () => {
    qb.getMany.mockResolvedValue([inv('1')]);
    pdf.downloadOne.mockResolvedValue({ success: true, via: 'S-Invoice' });
    const counts = await service.runIfIdle({
      direction: 'OUT',
      ids: ['1'],
      limit: 50,
      runId: 'run-parent',
      finish: false,
    });
    expect(counts).toMatchObject({ success: 1 });
    expect(qb.take).toHaveBeenCalledWith(50);
    expect(events.every((e) => e.runId === 'run-parent')).toBe(true);
    expect(events.some((e) => e.stage === 'done')).toBe(false);
  });

  it('runIfIdle trả null khi khóa đang bận', async () => {
    lock.acquireKey.mockRejectedValue(new ConflictException('busy'));
    await expect(service.runIfIdle({ direction: 'IN' })).resolves.toBeNull();
  });

  it('query lỗi thì nhả khóa và ném lỗi', async () => {
    qb.getMany.mockRejectedValue(new Error('db down'));
    await expect(service.start({ direction: 'IN' })).rejects.toThrow('db down');
    expect(release).toHaveBeenCalled();
  });

  it('chế độ backfill: chưa thử lần nào hoặc lỗi tạm còn lượt thử; mua vào phải có XML', async () => {
    qb.getMany.mockResolvedValue([]);
    await service.findCandidates({ direction: 'IN', backfill: true });
    const [sql, params] = qb.andWhere.mock.calls.find((c) =>
      String(c[0]).includes('pdfFailKind'),
    )!;
    expect(sql).toContain("inv.pdfFailKind = 'retryable'");
    expect(sql).toContain('inv.pdfAttempts < :maxAttempts');
    expect(params).toEqual({ maxAttempts: 3, retryHours: 6 });
    expect(qb.andWhere).toHaveBeenCalledWith('inv.xmlFileKey IS NOT NULL');

    qb.andWhere.mockClear();
    await service.findCandidates({ direction: 'OUT', backfill: true });
    expect(qb.andWhere).not.toHaveBeenCalledWith('inv.xmlFileKey IS NOT NULL');
  });

  it('skipEmpty: không có HĐ thì nhả khóa, không mở lượt', async () => {
    qb.getMany.mockResolvedValue([]);
    const started = await service.start({
      direction: 'IN',
      backfill: true,
      skipEmpty: true,
      trigger: 'cron',
    });
    expect(await started.completion).toEqual({
      total: 0,
      success: 0,
      failed: 0,
      skipped: 0,
    });
    expect(release).toHaveBeenCalled();
    expect(events).toHaveLength(0);
  });

  it('dòng lỗi trên terminal kèm nhãn loại lỗi; lượt theo lô tăng số lần thử', async () => {
    qb.getMany.mockResolvedValue([inv('1')]);
    pdf.downloadOne.mockResolvedValue({
      success: false,
      pdfError: 'reCAPTCHA',
      pdfFailKind: 'manual',
    });
    const started = await service.start({ direction: 'IN' });
    await started.completion;
    expect(pdf.downloadOne).toHaveBeenCalledWith(expect.anything(), {
      countAttempt: true,
    });
    expect(events.some((e) => e.message.includes('[cần tải tay]'))).toBe(true);
  });
});
