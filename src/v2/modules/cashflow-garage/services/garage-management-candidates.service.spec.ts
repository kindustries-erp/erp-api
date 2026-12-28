import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import type { CashflowSourceAccessService } from '@/v2/modules/cashflow-vouchers-management/services/cashflow-source-access.service';

import {
  COUNT_DRAFT_CANDIDATES_SQL,
  COUNT_MANAGEMENT_CANDIDATES_SQL,
  COUNT_MANAGEMENT_MATCHES_SQL,
  DRAFT_CANDIDATES_SQL,
  LINKED_MANAGEMENT_LINE_SQL,
  MANAGEMENT_CANDIDATES_SQL,
  managementSearchParams,
} from '../helpers/garage-management-candidates.sql';
import type { CashflowVoucherGarageQueryService } from './cashflow-voucher-garage-query.service';
import { GarageManagementCandidatesService } from './garage-management-candidates.service';

type Source = 'BANK' | 'CASH';

function setup(
  opts: {
    voucher?: Record<string, unknown>;
    sources?: Source[];
    line?: Record<string, unknown> | null;
  } = {},
) {
  const sources = opts.sources ?? ['BANK', 'CASH'];
  const line =
    opts.line === undefined ? { id: 'm1', sourceType: 'BANK' } : opts.line;
  const query = jest.fn((sql: string) => {
    if (sql === LINKED_MANAGEMENT_LINE_SQL)
      return Promise.resolve(line ? [line] : []);
    if (sql === MANAGEMENT_CANDIDATES_SQL)
      return Promise.resolve([{ id: 'm2' }]);
    return Promise.resolve([{ count: 3 }]);
  });
  const findOne = jest.fn().mockResolvedValue({
    id: 'g1',
    voucherType: 'RECEIPT',
    status: 'PAID',
    cashflowManagementId: null,
    procurementOrderId: null,
    ...opts.voucher,
  });
  const deny = () => Promise.reject(new ForbiddenException());
  const access = {
    allowedSources: jest.fn().mockResolvedValue(sources),
    resolveSourceType: jest.fn(() =>
      sources.length ? Promise.resolve(undefined) : deny(),
    ),
    assertSource: jest.fn((_u: string, s: Source) =>
      sources.includes(s) ? Promise.resolve() : deny(),
    ),
  };
  const service = new GarageManagementCandidatesService(
    { query } as unknown as DataSource,
    { findOne } as unknown as CashflowVoucherGarageQueryService,
    access as unknown as CashflowSourceAccessService,
  );
  return { service, query, findOne };
}

describe('GarageManagementCandidatesService', () => {
  it('chưa gắn: trả số dòng khớp theo chi nhánh và nguồn được xem', async () => {
    const { service, query, findOne } = setup({ sources: ['BANK'] });
    await expect(service.view('u', 'b1', 'g1')).resolves.toEqual({
      linked: false,
      line: null,
      sources: ['BANK'],
      suggestionCount: 3,
      affectsPosting: false,
    });
    expect(findOne).toHaveBeenCalledWith('b1', 'g1');
    expect(query).toHaveBeenCalledWith(COUNT_MANAGEMENT_MATCHES_SQL, [
      'g1',
      'b1',
      ['BANK'],
    ]);
  });

  it('phiếu hủy hoặc không có quyền nguồn: không tìm gợi ý', async () => {
    const cancelled = setup({ voucher: { status: 'CANCELLED' } });
    const denied = setup({ sources: [] });
    for (const { service, query } of [cancelled, denied]) {
      const out = await service.view('u', undefined, 'g1');
      expect(out.suggestionCount).toBe(0);
      expect(query).not.toHaveBeenCalled();
    }
  });

  it('đã gắn: trả dòng tiền; thiếu quyền nguồn thì chỉ báo đã gắn', async () => {
    const voucher = { cashflowManagementId: 'm1' };
    const ok = await setup({ voucher }).service.view('u', undefined, 'g1');
    expect(ok).toMatchObject({ linked: true, line: { id: 'm1' } });
    const hidden = await setup({ voucher, sources: ['CASH'] }).service.view(
      'u',
      undefined,
      'g1',
    );
    expect(hidden).toMatchObject({ linked: true, line: null });
  });

  it('affectsPosting chỉ với phiếu chi đã chi theo đơn mua', async () => {
    const po = { voucherType: 'PAYMENT', procurementOrderId: 'po1' };
    const view = (voucher: Record<string, unknown>) =>
      setup({ voucher }).service.view('u', undefined, 'g1');
    expect((await view(po)).affectsPosting).toBe(true);
    expect((await view({ ...po, status: 'PENDING' })).affectsPosting).toBe(
      false,
    );
    expect(
      (await view({ ...po, procurementOrderId: null })).affectsPosting,
    ).toBe(false);
  });

  it('tìm dòng: truyền từ khóa, phân trang; không có quyền nguồn thì 403 trước khi đọc', async () => {
    const { service, query } = setup();
    const out = await service.candidates('u', undefined, 'g1', {
      search: ' 5.000.000 ',
      page: 2,
      pageSize: 5,
    });
    const params = ['g1', null, ['BANK', 'CASH'], '5 000 000', '5000000', ''];
    expect(query).toHaveBeenCalledWith(COUNT_MANAGEMENT_CANDIDATES_SQL, params);
    expect(query).toHaveBeenCalledWith(MANAGEMENT_CANDIDATES_SQL, [
      ...params,
      5,
      5,
    ]);
    expect(out).toMatchObject({
      items: [{ id: 'm2' }],
      pagination: { page: 2, total: 3 },
    });
    const denied = setup({ sources: [] });
    await expect(
      denied.service.candidates('u', undefined, 'g1', {}),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(denied.findOne).not.toHaveBeenCalled();
  });

  it('phiếu đang soạn: số liệu lấy từ form, không đọc phiếu; đang sửa thì kiểm phiếu theo chi nhánh', async () => {
    const { service, query, findOne } = setup({ sources: ['BANK'] });
    const base = { voucherType: 'RECEIPT' as const, amount: 5000 };
    await service.draftCandidates('u', 'b1', base);
    expect(findOne).not.toHaveBeenCalled();
    const draft = JSON.stringify({
      id: null,
      voucher_type: 'RECEIPT',
      amount: 5000,
      trans_date: null,
      payment_method: null,
      license_plate: null,
    });
    const params = [draft, 'b1', ['BANK'], '', '', ''];
    expect(query).toHaveBeenCalledWith(COUNT_DRAFT_CANDIDATES_SQL, params);
    expect(query).toHaveBeenCalledWith(DRAFT_CANDIDATES_SQL, [
      ...params,
      10,
      0,
    ]);
    await service.draftCandidates('u', 'b1', { ...base, voucherId: 'g1' });
    expect(findOne).toHaveBeenCalledWith('b1', 'g1');
    await expect(
      setup({ sources: [] }).service.draftCandidates('u', 'b1', base),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lưu phiếu kèm dòng tiền: chỉ kiểm quyền khi liên kết thật sự đổi', async () => {
    const save = (
      sources: Source[],
      voucherId: string | null,
      next: string | null | undefined,
      current: string | null = null,
    ) =>
      setup({
        sources,
        voucher: { cashflowManagementId: current },
      }).service.assertCanSave('u', undefined, voucherId, next);
    await expect(save([], null, undefined)).resolves.toBeUndefined();
    await expect(save([], 'g1', 'm1', 'm1')).resolves.toBeUndefined();
    await expect(save([], 'g1', null)).resolves.toBeUndefined();
    await expect(save(['BANK'], null, 'm1')).resolves.toBeUndefined();
    await expect(save(['BANK'], 'g1', null, 'm1')).resolves.toBeUndefined();
    for (const denied of [
      save(['CASH'], null, 'm1'),
      save(['CASH'], 'g1', null, 'm1'),
      save(['CASH'], 'g1', 'm2', 'm1'),
    ])
      await expect(denied).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('gắn: 404 khi không có dòng, 403 khi thiếu quyền nguồn', async () => {
    await expect(
      setup().service.assertCanLink('u', 'g1', 'm1'),
    ).resolves.toBeUndefined();
    await expect(
      setup({ line: null }).service.assertCanLink('u', 'g1', 'm1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      setup({ sources: ['CASH'] }).service.assertCanLink('u', 'g1', 'm1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('gỡ: theo quyền nguồn của dòng; dòng đã xóa chỉ cần một quyền nguồn', async () => {
    const voucher = { cashflowManagementId: 'm1' };
    const unlink = (sources: Source[], line?: null) =>
      setup({ voucher, sources, line }).service.assertCanUnlink(
        'u',
        undefined,
        'g1',
      );
    await expect(unlink(['CASH'])).rejects.toBeInstanceOf(ForbiddenException);
    await expect(unlink(['CASH'], null)).resolves.toBeUndefined();
    await expect(unlink([], null)).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('garage-management-candidates.sql', () => {
  it('từ khóa số tiền nhận cả dấu chấm và chữ đ; chữ thường không thành số', () => {
    expect(managementSearchParams('5.000.000 đ')).toEqual([
      '5 000 000 d',
      '5000000',
      '',
    ]);
    expect(managementSearchParams('Khách')).toEqual(['khach', '', '']);
    expect(managementSearchParams()).toEqual(['', '', '']);
  });

  it('từ khóa bỏ dấu; biển số và mã có thêm dạng viết liền, từ quá ngắn thì không', () => {
    expect(managementSearchParams(' Sửa  xe Đạt ')).toEqual([
      'sua xe dat',
      '',
      '',
    ]);
    for (const plate of ['51A-999.99', '51a 99999', '51A99999'])
      expect(managementSearchParams(plate)[2]).toBe('51A99999');
    expect(managementSearchParams('BNK-2026')).toEqual([
      'bnk 2026',
      '',
      'BNK2026',
    ]);
    expect(managementSearchParams('xe 5')[2]).toBe('');
  });

  it('không đọc bảng V1', () => {
    for (const sql of [
      MANAGEMENT_CANDIDATES_SQL,
      COUNT_MANAGEMENT_MATCHES_SQL,
      LINKED_MANAGEMENT_LINE_SQL,
      DRAFT_CANDIDATES_SQL,
    ])
      expect(sql).not.toMatch(/kgara_|erp_bank/);
  });
});
