import type { EntityManager } from 'typeorm';
import { KgaraCase } from '@/kgara-api-core/entities/kgara_case.entity';
import { CaseGarage } from '@/v2/modules/cases-garage/entities/case-garage.entity';
import {
  CaseOrigin,
  CaseStatus,
} from '@/v2/modules/cases-garage/entities/case-garage.enums';
import { GarageDebtLedgerProjector } from './garage-debt-ledger.projector';
import type { GarageDebtOriginService } from './garage-debt-origin.service';

const kase = {
  id: 'c1',
  soChungTu: 'PDV-1',
  branchExternalId: 'B1',
  khachHangCode: 'KH1',
  khachHangName: 'An',
  tinhTrangDichVu: 3,
  tenTinhTrangDichVu: 'Kết thúc',
  tienCoThue: 1000,
  chiPhi: 400,
  ngayHoanThanhCongViec: new Date('2026-08-10T03:00:00Z'),
  excludeFromReports: false,
  excludeFromDebt: false,
  kgaraDeletedAt: null,
  rawData: {},
};

const row = (direction: string, party_type: string, party_key = '') => ({
  direction,
  party_type,
  party_key,
});
const ALL_ROWS = [
  row('RECEIVABLE', 'CUSTOMER'),
  row('RECEIVABLE', 'INSURER'),
  row('PAYABLE', 'SUPPLIER'),
  row('PAYABLE', 'COMMISSION_BROKER'),
  row('PAYABLE', 'COMMISSION_ASSESSOR'),
];
/** `query` trả dòng nợ đang có cho SQL đọc `debts_garage`, rỗng cho SQL khác. */
const withActive = (manager: EntityManager, rows: unknown[]) =>
  (manager.query as jest.Mock).mockImplementation((sql: string) =>
    Promise.resolve(sql.includes('FROM debts_garage') ? rows : []),
  );

function setup(found: unknown, gp: unknown = null) {
  const origins = {
    upsertOrigin: jest.fn().mockResolvedValue({ debtId: 'd', created: true }),
    voidOrigin: jest.fn().mockResolvedValue(true),
  };
  const manager = {
    getRepository: () => ({ findOne: jest.fn().mockResolvedValue(found) }),
    findOne: jest.fn().mockResolvedValue(gp),
    query: jest.fn().mockResolvedValue([]),
  } as unknown as EntityManager;
  const projector = new GarageDebtLedgerProjector(
    origins as unknown as GarageDebtOriginService,
  );
  return { projector, origins, manager };
}

describe('GarageDebtLedgerProjector', () => {
  it('upsert khoản đang hiệu lực và void khoản còn lại (INSURER, hoa hồng)', async () => {
    const { projector, origins, manager } = setup(kase, {
      chiPhi: '620',
      rawData: { journal_items: [{ TaiKhoanNoCode: '521', ChiPhi: 120 }] },
    });
    withActive(manager, ALL_ROWS);
    const out = await projector.projectCase(manager, 'c1');
    expect(out).toEqual({ upserted: 2, voided: 3 });
    const calls = origins.upsertOrigin.mock.calls.map((c) => c[1]);
    expect(calls.find((c) => c.partyType === 'SUPPLIER').originalAmount).toBe(
      500,
    );
    expect(origins.voidOrigin.mock.calls.map((c) => c[1].partyType)).toEqual([
      'INSURER',
      'COMMISSION_BROKER',
      'COMMISSION_ASSESSOR',
    ]);
    expect(origins.voidOrigin.mock.calls[0][1]).toMatchObject({
      sourceType: 'CASE',
      sourceId: 'c1',
    });
  });

  it('cờ loại khỏi công nợ lấy từ vụ việc v2, không theo nguồn', async () => {
    const { projector, origins, manager } = setup(kase);
    (manager.query as jest.Mock).mockImplementation((sql: string) =>
      Promise.resolve(
        sql.includes('FROM cases_garage')
          ? [{ exclude_from_debt: true, exclude_from_reports: false }]
          : [],
      ),
    );
    const out = await projector.projectCase(manager, 'c1');
    expect(out.upserted).toBe(0);
    expect(origins.upsertOrigin).not.toHaveBeenCalled();
  });

  it('TK 1543 khớp thì thêm dòng nợ môi giới và giảm dòng NCC', async () => {
    const { projector, origins, manager } = setup(
      { ...kase, rawData: { TienHoaHongMoiGioi: 100 } },
      {
        chiPhi: '620',
        rawData: { journal_items: [{ TaiKhoanNoCode: '1543', ChiPhi: 100 }] },
      },
    );
    await projector.projectCase(manager, 'c1');
    const amounts = Object.fromEntries(
      origins.upsertOrigin.mock.calls.map((c) => [
        c[1].partyType,
        c[1].originalAmount,
      ]),
    );
    expect(amounts).toMatchObject({ SUPPLIER: 520, COMMISSION_BROKER: 100 });
  });

  it('nợ gốc mang chi nhánh ERP của vụ việc v2 cùng id', async () => {
    const { projector, origins, manager } = setup(kase);
    (manager.query as jest.Mock).mockImplementation((sql: string) =>
      Promise.resolve(
        sql.includes('FROM cases_garage') ? [{ branch_id: 'erp-gr' }] : [],
      ),
    );
    await projector.projectCase(manager, 'c1');
    const calls = origins.upsertOrigin.mock.calls.map((c) => c[1]);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      expect(c).toMatchObject({ branchId: 'erp-gr', branchExternalId: 'B1' });
    }
  });

  it('chi phí đã sửa đè ở v2 thắng lãi gộp', async () => {
    const { projector, origins, manager } = setup(kase, { chiPhi: '620' });
    (manager.query as jest.Mock).mockResolvedValue([
      { branch_id: 'erp-gr', cost: '700.00', overrides: { cost: {} } },
    ]);
    await projector.projectCase(manager, 'c1');
    const calls = origins.upsertOrigin.mock.calls.map((c) => c[1]);
    expect(calls.find((c) => c.partyType === 'SUPPLIER').originalAmount).toBe(
      700,
    );
  });

  it('phần khách/bảo hiểm trả đã sửa ở v2: nợ phải thu theo số v2; chưa sửa thì theo KGara', async () => {
    const amountsWith = async (overrides: Record<string, true>) => {
      const { projector, origins, manager } = setup(kase);
      (manager.query as jest.Mock).mockImplementation((sql: string) =>
        Promise.resolve(
          sql.includes('FROM cases_garage')
            ? [
                {
                  branch_id: 'erp-gr',
                  overrides,
                  total_amount_with_tax: '3159000.00',
                  insurer_receivable_amount: '2079000.00',
                },
              ]
            : [],
        ),
      );
      await projector.projectCase(manager, 'c1');
      return Object.fromEntries(
        origins.upsertOrigin.mock.calls.map((c) => [
          c[1].partyType,
          c[1].originalAmount,
        ]),
      );
    };
    expect(await amountsWith({ insurerReceivableAmount: true })).toMatchObject({
      INSURER: 2079000,
      CUSTOMER: 1080000,
    });
    const source = await amountsWith({});
    expect(source.CUSTOMER).toBe(1000);
    expect(source.INSURER).toBeUndefined();
  });

  it('vụ việc bị xóa hoặc không còn: void mọi khoản', async () => {
    const { projector, origins, manager } = setup(null);
    withActive(manager, ALL_ROWS);
    const out = await projector.projectCase(manager, 'c1');
    expect(out).toEqual({ upserted: 0, voided: 5 });
    expect(origins.upsertOrigin).not.toHaveBeenCalled();
  });

  it('tách NCC gia công TK 331 thành dòng riêng, void dòng NCC không còn', async () => {
    const { projector, origins, manager } = setup(kase, {
      chiPhi: '500',
      rawData: {
        journal_items: [
          { TaiKhoanNoCode: '1541', TaiKhoanCoCode: '152', ChiPhi: 300 },
          {
            TaiKhoanNoCode: '1542',
            TaiKhoanCoCode: '331',
            ChiPhi: 200,
            DoiTacCoCode: 'NCC01',
            DoiTacCoName: 'Gara A',
          },
        ],
      },
    });
    withActive(manager, [
      row('RECEIVABLE', 'CUSTOMER'),
      row('PAYABLE', 'SUPPLIER'),
      row('PAYABLE', 'SUPPLIER', 'NCC_CU'),
    ]);
    const out = await projector.projectCase(manager, 'c1');
    const suppliers = origins.upsertOrigin.mock.calls
      .map((c) => c[1])
      .filter((c) => c.partyType === 'SUPPLIER')
      .map((c) => [c.partyKey, c.partyCode, c.originalAmount]);
    expect(suppliers).toEqual([
      ['', 'VAT_TU_KHO', 300],
      ['NCC01', 'NCC01', 200],
    ]);
    expect(out.voided).toBe(1);
    expect(origins.voidOrigin.mock.calls[0][1]).toMatchObject({
      partyType: 'SUPPLIER',
      partyKey: 'NCC_CU',
    });
  });

  it('một dòng hoa hồng và một người nhận TK 335 thì ghi tên người nhận', async () => {
    const { projector, origins, manager } = setup(
      { ...kase, rawData: { TienHoaHongMoiGioi: 100 } },
      {
        chiPhi: '620',
        rawData: {
          journal_items: [
            {
              TaiKhoanNoCode: '1543',
              TaiKhoanCoCode: '335',
              ChiPhi: 100,
              DoiTacCoCode: 'MG01',
              DoiTacCoName: 'Anh D',
            },
          ],
        },
      },
    );
    await projector.projectCase(manager, 'c1');
    const broker = origins.upsertOrigin.mock.calls
      .map((c) => c[1])
      .find((c) => c.partyType === 'COMMISSION_BROKER');
    expect(broker).toMatchObject({
      partyKey: '',
      partyCode: 'MG01',
      partyName: 'Anh D',
      originalAmount: 100,
    });
  });

  it('chỉ upsert/void, không bao giờ đổi settled_amount (không gọi cổng settlement)', async () => {
    const { projector, origins, manager } = setup(kase);
    await projector.projectCase(manager, 'c1');
    expect(Object.keys(origins).sort()).toEqual(['upsertOrigin', 'voidOrigin']);
  });
  describe('phiếu V2 (origin NATIVE)', () => {
    const native = (patch: Record<string, unknown> = {}) => ({
      id: 'n1',
      origin: CaseOrigin.NATIVE,
      status: CaseStatus.COMPLETED,
      completedAt: new Date('2026-12-15T03:00:00Z'),
      isDeleted: false,
      externalDeletedAt: null,
      excludeFromDebt: false,
      excludeFromReports: false,
      branchId: 'br1',
      licensePlate: '71A29087',
      customerCode: 'KH1',
      customerName: 'An',
      customerReceivableAmount: '4000000.00',
      insurerReceivableAmount: '6000000.00',
      kgaraCommissionAmount: '0.00',
      ...patch,
    });
    /** `cases_garage` trả phiếu V2; `kgara_cases` không có dòng nào. */
    function setupNative(found: unknown) {
      const kgaraFind = jest.fn().mockResolvedValue(null);
      const origins = {
        upsertOrigin: jest
          .fn()
          .mockResolvedValue({ debtId: 'd', created: false }),
        voidOrigin: jest.fn().mockResolvedValue(true),
      };
      const manager = {
        getRepository: (entity: unknown) => ({
          findOne:
            entity === CaseGarage
              ? jest.fn().mockResolvedValue(found)
              : entity === KgaraCase
                ? kgaraFind
                : jest.fn().mockResolvedValue(null),
        }),
        findOne: jest.fn().mockResolvedValue(null),
        query: jest.fn().mockResolvedValue([]),
      } as unknown as EntityManager;
      const projector = new GarageDebtLedgerProjector(
        origins as unknown as GarageDebtOriginService,
      );
      return { projector, origins, manager, kgaraFind };
    }

    it('Hoàn thành: upsert KH và BH, không void dòng đang có, không đọc KGara', async () => {
      const { projector, origins, manager, kgaraFind } = setupNative(native());
      withActive(manager, [
        row('RECEIVABLE', 'CUSTOMER'),
        row('RECEIVABLE', 'INSURER'),
      ]);
      const out = await projector.projectCase(manager, 'n1');
      expect(out).toEqual({ upserted: 2, voided: 0 });
      expect(origins.voidOrigin).not.toHaveBeenCalled();
      expect(kgaraFind).not.toHaveBeenCalled();
      expect(origins.upsertOrigin.mock.calls.map((c) => c[1])).toEqual([
        expect.objectContaining({
          partyType: 'INSURER',
          originalAmount: 6000000,
          branchExternalId: null,
          branchId: 'br1',
        }),
        expect.objectContaining({
          partyType: 'CUSTOMER',
          originalAmount: 4000000,
        }),
      ]);
    });

    it('rời Hoàn thành: void mọi dòng đang có', async () => {
      const { projector, origins, manager } = setupNative(
        native({ status: CaseStatus.IN_PROGRESS }),
      );
      withActive(manager, [
        row('RECEIVABLE', 'CUSTOMER'),
        row('RECEIVABLE', 'INSURER'),
      ]);
      const out = await projector.projectCase(manager, 'n1');
      expect(out).toEqual({ upserted: 0, voided: 2 });
    });

    it('bỏ BH khỏi báo giá: void dòng INSURER, giữ dòng KH', async () => {
      const { projector, origins, manager } = setupNative(
        native({ insurerReceivableAmount: '0.00' }),
      );
      withActive(manager, [
        row('RECEIVABLE', 'CUSTOMER'),
        row('RECEIVABLE', 'INSURER'),
      ]);
      await projector.projectCase(manager, 'n1');
      expect(origins.voidOrigin.mock.calls.map((c) => c[1].partyType)).toEqual([
        'INSURER',
      ]);
    });
  });
});
