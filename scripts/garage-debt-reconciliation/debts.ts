import {
  debtSide,
  debtState,
  sumSides,
  swappedDebts,
  type DebtSide,
} from '../../src/v2/modules/debt-diagnosis-garage/helpers/reconciliation-debt.rules';
import type { PageRow } from './build';

type Row = Record<string, any>;

type Party = 'KH' | 'BH' | 'STOCK' | 'SUPPLIER' | 'COMMISSION';

const PARTY: Record<Party, string> = {
  KH: 'Khách hàng',
  BH: 'Bảo hiểm',
  STOCK: 'Vật tư kho',
  SUPPLIER: 'Nhà cung cấp',
  COMMISSION: 'Hoa hồng',
};

const UNKNOWN_SUPPLIER = 'NCC_CHUA_XAC_DINH';

function partyOf(d: Row): Party {
  if (d.partyType === 'CUSTOMER') return 'KH';
  if (d.partyType === 'INSURER') return 'BH';
  if (d.partyType !== 'SUPPLIER') return 'COMMISSION';
  // Khóa bên để trống là vật tư kho, trừ dòng giữ chỗ của NCC chưa gán (giống màn lập phiếu chi)
  return d.partyKey || d.partyCode === UNKNOWN_SUPPLIER ? 'SUPPLIER' : 'STOCK';
}

/** Hóa đơn đã cấn vào từng khoản so với tiền của khoản: `paid` là phần có hóa đơn, `short` là phần thiếu. */
const invoiceSide = (list: Row[]) =>
  sumSides(list.map((d) => debtSide(d.due, d.invoiced)));

const vnd = (n: number) => Math.round(n).toLocaleString('vi-VN');

/** Tách công nợ V2 theo từng bên, từ sổ `debts_garage` và phần phiếu thu chi đã trừ vào từng khoản. */
export function buildDebts(cases: Row[], debts: Row[], vouchers: Row[]) {
  const all = debts.map((d) => ({
    ...d,
    party: partyOf(d),
    side: debtSide(d.due, d.paid),
  })) as (Row & { party: Party; side: DebtSide })[];

  const swapped = new Set<Row>();
  const byCase = new Map(
    cases.map((c) => {
      const mine = all.filter((d) => d.caseId === c.id);
      const receivable = mine.filter((d) => d.direction === 'RECEIVABLE');
      const payable = mine.filter((d) => d.direction === 'PAYABLE');
      for (const list of [receivable, payable]) {
        swappedDebts(list.map((d) => d.side)).forEach((i) =>
          swapped.add(list[i]),
        );
      }
      const side = (list: Row[]) => sumSides(list.map((d) => d.side));
      const loose = vouchers
        .filter((v) => v.caseId === c.id && v.type === 'PAYMENT')
        .reduce((t, v) => t + v.looseAmount, 0);
      const s = {
        customer: side(receivable.filter((d) => d.party === 'KH')),
        insurer: side(receivable.filter((d) => d.party === 'BH')),
        payable: side(payable),
        customerInvoice: invoiceSide(
          receivable.filter((d) => d.party === 'KH'),
        ),
        insurerInvoice: invoiceSide(receivable.filter((d) => d.party === 'BH')),
        loose,
        swapped: mine.some((d) => swapped.has(d)),
      };
      const tags = [
        s.customer.short && 'CN_KH_SHORT',
        s.insurer.short && 'CN_BH_SHORT',
        (s.customer.over || s.insurer.over) && 'CN_IN_OVER',
        s.payable.short && 'CN_OUT_SHORT',
        s.payable.over && 'CN_OUT_OVER',
        s.swapped && 'CN_SWAP',
        s.loose && 'CN_LOOSE',
      ].filter((t): t is string => !!t);
      return [c.id, { ...s, tags }];
    }),
  );

  const caseById = new Map(cases.map((c) => [c.id, c]));
  const rows: PageRow[] = all
    .filter((d) => debtState(d.side) !== 'NONE')
    .map((d) => {
      const c = caseById.get(d.caseId)!;
      const state = debtState(d.side) as 'FULL' | 'SHORT' | 'OVER';
      const other = swapped.has(d)
        ? all.filter(
            (o) =>
              o !== d &&
              o.caseId === d.caseId &&
              o.direction === d.direction &&
              swapped.has(o) &&
              (d.side.short ? o.side.over : o.side.short),
          )
        : [];
      return {
        key: `debt:${d.id}`,
        grade: state,
        caseCode: c.code,
        direction: d.direction,
        debtInvoice:
          d.party === 'STOCK' || d.party === 'COMMISSION'
            ? d.party
            : debtSide(d.due, d.invoiced),
        tags: [`BEN_${d.party}`, ...(swapped.has(d) ? ['CN_SWAP'] : [])],
        cells: [
          c.code,
          c.plate,
          c.customer,
          d.direction === 'RECEIVABLE' ? 'Phải thu' : 'Phải trả',
          PARTY[d.party],
          d.partyCode === UNKNOWN_SUPPLIER ? 'Chưa xác định' : d.partyName,
          d.due,
          d.paid,
          { short: d.side.short, over: d.side.over },
          (d.vouchers as { code: string; amount: number }[])
            .map((v) => `${v.code}: ${vnd(v.amount)}`)
            .join('\n'),
          other.length
            ? `Có thể trừ nhầm khoản: ${other
                .map(
                  (o) =>
                    `${PARTY[o.party]}${o.partyName ? ` (${o.partyName})` : ''} ${d.side.short ? `dư ${vnd(o.side.over)}` : `còn thiếu ${vnd(o.side.short)}`}`,
                )
                .join('; ')}`
            : '',
        ],
      };
    });

  const group = (name: string, ...parties: Party[]) => {
    const list = all.filter((d) => parties.includes(d.party));
    return {
      name,
      cases: new Set(
        list.filter((d) => debtState(d.side) !== 'NONE').map((d) => d.caseId),
      ).size,
      ...sumSides(list.map((d) => d.side)),
    };
  };
  const swapCases = [...byCase.values()].filter((s) => s.swapped);
  return {
    byCase,
    rows,
    summary: {
      groups: [
        group('Thu khách hàng', 'KH'),
        group('Thu bảo hiểm', 'BH'),
        group('Trả vật tư, nhà cung cấp', 'STOCK', 'SUPPLIER'),
        group('Trả hoa hồng', 'COMMISSION'),
      ],
      swappedCases: swapCases.length,
      looseAmount: [...byCase.values()].reduce((t, s) => t + s.loose, 0),
      looseCases: [...byCase.values()].filter((s) => s.loose).length,
    },
  };
}
