import { KgaraCase } from '@/kgara-api-core/entities/kgara_case.entity';
import { KgaraGrossProfit } from '@/kgara-api-core/entities/kgara_gross_profit.entity';
import { CaseGarage } from '../entities/case-garage.entity';
import { CaseOrigin } from '../entities/case-garage.enums';
import { CaseLineGarage } from '../entities/case-line-garage.entity';
import { CaseProgressLogGarage } from '../entities/case-progress-log-garage.entity';
import { CASE_ERP_FIELD_KEYS } from '../helpers/case-erp-field.helper';
import { CaseProjectorService } from './case-projector.service';

const v1Case = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  hdPhieuDichVuId: 'HD1',
  soChungTu: 'PDV-1',
  branchExternalId: 'B1',
  accountKey: 'OJ',
  bienSoXe: '30A-1',
  soKhung: 'VIN1',
  hangXeCode: 'VF',
  doiTuongThanhToanCode: 'BH1',
  tinhTrangDichVu: 3,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

function make(opts: {
  v1?: Record<string, unknown> | null;
  existing?: Record<string, unknown> | null;
  lines?: Record<string, unknown>[];
  current?: Record<string, unknown>[];
  links?: Record<string, unknown>[];
  openStage?: Record<string, unknown> | null;
  ojCategory?: Record<string, unknown> | null;
  grossProfit?: Record<string, unknown> | null;
  receipts?: Record<string, unknown>[];
}) {
  const manager = {
    // Tổng phiếu thu đã thu của vụ việc (CASE_RECEIVED_SQL).
    query: jest.fn(async (_sql: string, _params: unknown[]) => [
      {
        amount: (opts.receipts ?? []).reduce(
          (sum: number, r) => sum + Number(r.amount),
          0,
        ),
      },
    ]),
    findOne: jest.fn(async (entity: unknown) => {
      if (entity === KgaraCase)
        return opts.v1 === undefined ? v1Case() : opts.v1;
      if (entity === CaseGarage) return opts.existing ?? null;
      if (entity === CaseProgressLogGarage) return opts.openStage ?? null;
      if (entity === KgaraGrossProfit) return opts.grossProfit ?? null;
      if ((entity as { name?: string }).name === 'ErpModuleCategory')
        return opts.ojCategory ?? null;
      return null;
    }),
    find: jest.fn(async (entity: unknown) => {
      if (entity === CaseLineGarage) return opts.current ?? [];
      if (entity === (CaseGarage as unknown)) return [];
      // KgaraCaseService hoặc BranchManagementExternalLink theo thứ tự gọi
      return (entity as { name: string }).name === 'KgaraCaseService'
        ? (opts.lines ?? [])
        : (opts.links ?? []);
    }),
    insert: jest.fn(),
    update: jest.fn(),
  };
  const ds = { transaction: (cb: (m: unknown) => unknown) => cb(manager) };
  return { svc: new CaseProjectorService(ds as never), manager };
}

describe('CaseProjectorService', () => {
  it('cổng sync: chiếu xong thì dựng lại sổ nợ v2 qua cổng V2', async () => {
    const { manager } = make({ v1: null });
    const refresh = jest.fn().mockResolvedValue(undefined);
    const ds = { transaction: (cb: (m: unknown) => unknown) => cb(manager) };
    const svc = new CaseProjectorService(
      ds as never,
      { get: () => ({ refreshCaseDebts: refresh }) } as never,
    );
    await svc.projectCase('c1');
    expect(refresh).toHaveBeenCalledWith('c1');
  });

  it('xe mới: insert KGARA_SYNC cùng UUID, chép chi nhánh/account/xe/payer, gắn branchId từ liên kết', async () => {
    const { svc, manager } = make({
      links: [
        { accountKey: '', branchId: 'erp-1' },
        { accountKey: 'OJ', branchId: 'erp-oj' },
      ],
    });
    await expect(svc.project('c1')).resolves.toBe('created');
    const row = manager.insert.mock.calls[0][1] as Record<string, unknown>;
    expect(row).toMatchObject({
      id: 'c1',
      origin: CaseOrigin.KGARA_SYNC,
      branchExternalId: 'B1',
      accountKey: 'OJ',
      caseCode: 'PDV-1',
      licensePlate: '30A-1',
      chassisNumber: 'VIN1',
      vehicleBrandCode: 'VF',
      payerCode: 'BH1',
      status: 'COMPLETED',
      branchId: 'erp-oj',
      overrides: {},
    });
    expect(row.sourceSnapshot).toMatchObject({
      licensePlate: '30A-1',
      status: 'COMPLETED',
    });
    expect(row.sourceSnapshot).not.toHaveProperty('origin');
  });

  it('xe tài khoản OJ: luôn phân loại OJ + danh mục OJ, kể cả khi V1 ghi loại khác', async () => {
    const { svc, manager } = make({
      v1: v1Case({ classification: 'BH' }),
      ojCategory: { id: 'cat-oj' },
    });
    await svc.project('c1');
    expect(manager.insert.mock.calls[0][1]).toMatchObject({
      classification: 'OJ',
      categoryId: 'cat-oj',
      classificationManuallyCleared: false,
    });
  });

  it('xe OJ chạy lại: bỏ override phân loại ở v2 rồi ghi lại OJ, giữ override khác', async () => {
    const { svc, manager } = make({
      existing: {
        id: 'c1',
        origin: CaseOrigin.KGARA_SYNC,
        overrides: { classification: true, licensePlate: true },
      },
    });
    await svc.project('c1');
    const patch = manager.update.mock.calls[0][2] as Record<string, unknown>;
    expect(patch).toMatchObject({
      classification: 'OJ',
      overrides: { licensePlate: true },
    });
    expect(patch).not.toHaveProperty('licensePlate');
  });

  it('xe tài khoản MAIN: không ép phân loại, không ghi lại overrides', async () => {
    const { svc, manager } = make({
      v1: v1Case({ accountKey: 'MAIN', classification: 'BH' }),
      existing: {
        id: 'c1',
        origin: CaseOrigin.KGARA_SYNC,
        overrides: { classification: true },
      },
    });
    await svc.project('c1');
    const patch = manager.update.mock.calls[0][2] as Record<string, unknown>;
    expect(patch).not.toHaveProperty('classification');
    expect(patch).not.toHaveProperty('overrides');
  });

  it('chạy lại: field ERP do v2 sở hữu, sync không ghi đè (snapshot vẫn theo nguồn)', async () => {
    const { svc, manager } = make({
      v1: v1Case({
        accountKey: 'MAIN',
        classification: 'BH',
        excludeFromDebt: false,
        erpNotes: 'ghi ở V1',
      }),
      existing: { id: 'c1', origin: CaseOrigin.KGARA_SYNC, overrides: {} },
    });
    await svc.project('c1');
    const patch = manager.update.mock.calls[0][2] as Record<string, unknown>;
    for (const key of CASE_ERP_FIELD_KEYS)
      expect(patch).not.toHaveProperty(key);
    expect(patch.sourceSnapshot).toMatchObject({ internalNotes: 'ghi ở V1' });
  });

  it('chạy lại: field đã override không bị ghi đè nhưng snapshot vẫn cập nhật', async () => {
    const { svc, manager } = make({
      existing: {
        id: 'c1',
        origin: CaseOrigin.KGARA_SYNC,
        overrides: { licensePlate: true },
      },
    });
    await svc.project('c1');
    const patch = manager.update.mock.calls[0][2] as Record<string, unknown>;
    expect(patch).not.toHaveProperty('licensePlate');
    expect(patch).toHaveProperty('caseCode', 'PDV-1');
    expect(patch.sourceSnapshot).toMatchObject({ licensePlate: '30A-1' });
  });

  it('chạy lại: status đã override ở v2 không bị sync ghi đè, snapshot và mã KGara vẫn cập nhật', async () => {
    const { svc, manager } = make({
      existing: {
        id: 'c1',
        origin: CaseOrigin.KGARA_SYNC,
        status: 'INTAKE',
        overrides: { status: true },
      },
    });
    await svc.project('c1');
    const patch = manager.update.mock.calls[0][2] as Record<string, unknown>;
    expect(patch).not.toHaveProperty('status');
    expect(patch).toHaveProperty('kgaraStatusCode', 3);
    expect(patch.sourceSnapshot).toMatchObject({ status: 'COMPLETED' });
  });

  it('KGara đổi status (chưa override): đóng công đoạn mở, bỏ công đoạn không thuộc status mới', async () => {
    const { svc, manager } = make({
      existing: {
        id: 'c1',
        origin: CaseOrigin.KGARA_SYNC,
        status: 'IN_PROGRESS',
        progressStage: 'PAINTING',
        overrides: {},
      },
      openStage: { id: 'l1', startedAt: new Date('2026-11-24T07:00:00.000Z') },
    });
    await svc.project('c1');
    expect(manager.update).toHaveBeenCalledWith(
      CaseProgressLogGarage,
      { id: 'l1' },
      expect.objectContaining({ endedAt: expect.any(Date) }),
    );
    expect(manager.update).toHaveBeenCalledWith(
      CaseGarage,
      { id: 'c1' },
      { progressStage: null },
    );
  });

  it('chạy lại: update, không insert (không nhân đôi), không ghi đè id/createdAt', async () => {
    const { svc, manager } = make({
      existing: { id: 'c1', origin: CaseOrigin.KGARA_SYNC },
    });
    await expect(svc.project('c1')).resolves.toBe('updated');
    expect(manager.insert).not.toHaveBeenCalled();
    const patch = manager.update.mock.calls[0][2] as Record<string, unknown>;
    expect(patch).not.toHaveProperty('id');
    expect(patch).not.toHaveProperty('createdAt');
  });

  it('không đụng xe NATIVE, bỏ qua V1 thiếu chi nhánh hoặc không tồn tại', async () => {
    expect(
      await make({ existing: { origin: CaseOrigin.NATIVE } }).svc.project('c1'),
    ).toBe('skipped');
    expect(
      await make({ v1: v1Case({ branchExternalId: null }) }).svc.project('c1'),
    ).toBe('skipped');
    expect(await make({ v1: null }).svc.project('c1')).toBe('skipped');
  });

  it('dòng hạng mục: dòng mới insert với lineNumber, dòng đã chiếu thì update theo externalId', async () => {
    const { svc, manager } = make({
      lines: [
        {
          id: 's1',
          hdPhieuDichVuChiTietId: 'L1',
          accountKey: 'OJ',
          soLuongHoaDon: 1,
        },
        {
          id: 's2',
          hdPhieuDichVuChiTietId: 'L2',
          accountKey: 'OJ',
          soLuongHoaDon: 2,
        },
      ],
      current: [{ id: 'v2-s1', externalId: 'L1', overrides: {} }],
    });
    await svc.project('c1');
    const inserted = manager.insert.mock.calls.filter(
      (c) => c[0] === CaseLineGarage,
    );
    expect(inserted).toHaveLength(1);
    expect(inserted[0][1]).toMatchObject({
      externalId: 'L2',
      lineNumber: 2,
      caseId: 'c1',
    });
    expect(manager.update).toHaveBeenCalledWith(
      CaseLineGarage,
      { id: 'v2-s1' },
      expect.objectContaining({ externalId: 'L1' }),
    );
  });

  it('dòng hạng mục: ghi field báo giá lấy từ dòng raw_data khớp ID', async () => {
    const { svc, manager } = make({
      v1: v1Case({
        rawData: {
          ListPhieuDichVuChiTiet: [
            {
              HdPhieuDichVuChiTietID: 'l1',
              NhomInName: 'Phụ tùng',
              TongVon: 120,
            },
          ],
        },
      }),
      lines: [{ id: 's1', hdPhieuDichVuChiTietId: 'L1', accountKey: 'OJ' }],
    });
    await svc.project('c1');
    const row = manager.insert.mock.calls.find(
      (c) => c[0] === CaseLineGarage,
    )?.[1];
    expect(row).toMatchObject({
      printGroupName: 'Phụ tùng',
      totalCost: '120.00',
      costAllocationType: null,
      sourceSnapshot: expect.objectContaining({ totalCost: '120.00' }),
    });
  });

  it('dòng đã _deleted ở v2: chỉ cập nhật snapshot, không hồi sinh', async () => {
    const { svc, manager } = make({
      lines: [
        {
          id: 's1',
          hdPhieuDichVuChiTietId: 'L1',
          accountKey: 'OJ',
          soLuongHoaDon: 1,
        },
      ],
      current: [
        { id: 'v2-s1', externalId: 'L1', overrides: { _deleted: true } },
      ],
    });
    await svc.project('c1');
    const call = manager.update.mock.calls.find((c) => c[0] === CaseLineGarage);
    expect(Object.keys(call?.[2] as object)).toEqual(['sourceSnapshot']);
  });

  describe('KGara bật lại sau khi đã sửa trên v2', () => {
    const editedOnV2 = {
      id: 'c1',
      origin: CaseOrigin.KGARA_SYNC,
      isDeleted: false,
      totalAmountWithTax: '200.00',
      overrides: {
        totalAmountWithTax: true,
        revenue: true,
        cost: true,
        profit: true,
        licensePlate: true,
      },
    };

    it('tổng tiền và field đã sửa giữ giá trị v2, field chưa sửa nhận giá trị KGara mới', async () => {
      const { svc, manager } = make({
        v1: v1Case({ soKhung: 'VIN-NEW' }),
        existing: editedOnV2,
      });
      await svc.project('c1');
      const patch = manager.update.mock.calls.find(
        (c) => c[0] === CaseGarage,
      )?.[2] as Record<string, unknown>;
      for (const key of [
        'totalAmountWithTax',
        'revenue',
        'cost',
        'profit',
        'licensePlate',
      ])
        expect(patch).not.toHaveProperty(key);
      expect(patch).toHaveProperty('chassisNumber', 'VIN-NEW');
      expect(patch.sourceSnapshot).toMatchObject({ licensePlate: '30A-1' });
    });

    it('dòng thêm trên v2 (không externalId) không bị đụng, dòng KGara mới vẫn được thêm', async () => {
      const { svc, manager } = make({
        existing: editedOnV2,
        lines: [{ id: 's1', hdPhieuDichVuChiTietId: 'L1', accountKey: 'OJ' }],
        current: [{ id: 'v2-manual', externalId: null, overrides: {} }],
      });
      await svc.project('c1');
      const touched = manager.update.mock.calls
        .filter((c) => c[0] === CaseLineGarage)
        .map((c) => c[1]);
      expect(touched).not.toContainEqual({ id: 'v2-manual' });
      const inserted = manager.insert.mock.calls.filter(
        (c) => c[0] === CaseLineGarage,
      );
      expect(inserted).toHaveLength(1);
      expect(inserted[0][1]).toMatchObject({ externalId: 'L1' });
    });

    it('phiếu đã xóa mềm trên v2: sync không hồi sinh (không ghi isDeleted)', async () => {
      const { svc, manager } = make({
        existing: { ...editedOnV2, isDeleted: true },
      });
      await svc.project('c1');
      const patch = manager.update.mock.calls.find(
        (c) => c[0] === CaseGarage,
      )?.[2] as Record<string, unknown>;
      expect(patch).not.toHaveProperty('isDeleted');
      expect(manager.insert).not.toHaveBeenCalledWith(
        CaseGarage,
        expect.anything(),
      );
    });
  });

  it('dòng v1 thiếu hd_phieu_dich_vu_chi_tiet_id: bỏ qua, không insert', async () => {
    const { svc, manager } = make({
      lines: [{ id: 's1', hdPhieuDichVuChiTietId: null, accountKey: 'OJ' }],
    });
    await svc.project('c1');
    expect(
      manager.insert.mock.calls.filter((c) => c[0] === CaseLineGarage),
    ).toHaveLength(0);
  });

  describe('số tiền theo quy tắc v2', () => {
    const money = {
      rawData: {
        TongTienThanhToan: 1100,
        TienCoThue: 1100,
        TongTienHang: 1000,
      },
      // Cột V1 tính sẵn cố ý khác để chắc projector không chép.
      tienCoThue: 9,
      tienDaThanhToan: 9,
      doanhThu: 9,
    };
    const grossProfit = {
      doanhThu: 1100,
      chiPhi: 700,
      rawData: {
        journal_items: [
          { TaiKhoanNoCode: '521', ChiPhi: 100 },
          { TaiKhoanNoCode: '1541', ChiPhi: 600 },
        ],
      },
    };

    it('ghi tiền từ payload, lãi gộp và cấn trừ RECEIPT', async () => {
      const { svc, manager } = make({
        v1: v1Case(money),
        grossProfit,
        receipts: [{ amount: '300.00' }, { amount: '100.00' }],
      });
      await svc.project('c1');
      expect(manager.insert.mock.calls[0][1]).toMatchObject({
        totalAmountWithTax: '1100.00',
        paidAmount: '400.00',
        outstandingAmount: '700.00',
        revenue: '1000.00',
        cost: '600.00',
        profit: '400.00',
        dataWarnings: [],
      });
      expect(manager.query).toHaveBeenCalledWith(
        expect.stringContaining('cashflow_vouchers_garage'),
        ['c1'],
      );
    });

    it('HH chung: cộng vào chi phí và lưu riêng ở cột hoa hồng', async () => {
      const { svc, manager } = make({
        v1: v1Case({
          ...money,
          rawData: { ...money.rawData, TienFeedback: 90 },
        }),
        grossProfit,
      });
      await svc.project('c1');
      expect(manager.insert.mock.calls[0][1]).toMatchObject({
        cost: '690.00',
        profit: '310.00',
        kgaraCommissionAmount: '90.00',
        sourceSnapshot: { kgaraCommissionAmount: '90.00' },
      });
    });

    it('status sửa đè ở v2 quyết định có ghi nhận hay không; cảnh báo không vào snapshot', async () => {
      const { svc, manager } = make({
        v1: v1Case(money),
        grossProfit,
        existing: {
          id: 'c1',
          origin: CaseOrigin.KGARA_SYNC,
          status: 'IN_PROGRESS',
          overrides: { status: true },
        },
      });
      await svc.project('c1');
      const patch = manager.update.mock.calls[0][2] as Record<string, unknown>;
      expect(patch).toMatchObject({
        revenue: null,
        cost: null,
        profit: null,
        dataWarnings: [],
      });
      expect(patch.sourceSnapshot).not.toHaveProperty('dataWarnings');
    });
  });
});

describe('CaseProjectorService.recomputeAmounts', () => {
  const synced = (over: Record<string, unknown> = {}) => ({
    id: 'c1',
    origin: CaseOrigin.KGARA_SYNC,
    status: 'COMPLETED',
    overrides: { status: true },
    sourceSnapshot: { licensePlate: 'cũ', status: 'IN_PROGRESS' },
    ...over,
  });
  const source = {
    v1: v1Case({
      tinhTrangDichVu: 2,
      rawData: { TongTienThanhToan: 110, TongTienHang: 100 },
    }),
    grossProfit: { doanhThu: 100, chiPhi: 40, rawData: {} },
    receipts: [{ amount: 10 }],
  };
  const written = (manager: { update: jest.Mock }) =>
    manager.update.mock.calls[0][2] as Record<string, unknown>;

  it('tính theo status đang hiệu lực, không theo status KGara', async () => {
    const { svc, manager } = make({ ...source, existing: synced() });
    await svc.recomputeAmounts(manager as never, 'c1');
    expect(written(manager)).toMatchObject({
      revenue: '100.00',
      cost: '40.00',
      profit: '60.00',
      outstandingAmount: '100.00',
      dataWarnings: expect.any(Array),
    });
  });

  it('rời Hoàn thành: xóa doanh thu, lãi, còn thu ở cột và snapshot', async () => {
    const { svc, manager } = make({
      ...source,
      existing: synced({ status: 'CANCELLED' }),
    });
    await svc.recomputeAmounts(manager as never, 'c1');
    const empty = {
      revenue: null,
      cost: null,
      profit: null,
      outstandingAmount: null,
    };
    expect(written(manager)).toMatchObject(empty);
    expect(written(manager).sourceSnapshot).toMatchObject(empty);
  });

  it('chỉ đụng tiền và cảnh báo; giữ field khác trong snapshot, không ghi dòng', async () => {
    const { svc, manager } = make({ ...source, existing: synced() });
    await svc.recomputeAmounts(manager as never, 'c1');
    expect(written(manager)).not.toHaveProperty('status');
    expect(written(manager)).not.toHaveProperty('licensePlate');
    expect(written(manager).sourceSnapshot).toMatchObject({
      licensePlate: 'cũ',
      status: 'IN_PROGRESS',
    });
    expect(manager.update).toHaveBeenCalledTimes(1);
    expect(manager.insert).not.toHaveBeenCalled();
  });

  it('field tiền đã sửa đè: giữ cột, vẫn cập nhật snapshot', async () => {
    const { svc, manager } = make({
      ...source,
      existing: synced({ overrides: { status: true, revenue: true } }),
    });
    await svc.recomputeAmounts(manager as never, 'c1');
    expect(written(manager)).not.toHaveProperty('revenue');
    expect(written(manager).sourceSnapshot).toMatchObject({
      revenue: '100.00',
    });
  });

  it('phiếu nhập tay: không làm gì', async () => {
    const { svc, manager } = make({
      existing: synced({ origin: CaseOrigin.NATIVE }),
    });
    await svc.recomputeAmounts(manager as never, 'c1');
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('mất dữ liệu KGara: báo lỗi, không để số cũ', async () => {
    const { svc, manager } = make({ v1: null, existing: synced() });
    await expect(svc.recomputeAmounts(manager as never, 'c1')).rejects.toThrow(
      'không tính lại được tiền',
    );
    expect(manager.update).not.toHaveBeenCalled();
  });
});
