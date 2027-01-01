import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';

/**
 * Mọi liên kết tiền, sao kê, hóa đơn của phiếu dịch vụ garage đi qua flow. Spec quét `src/v2` để chặn đường ghi
 * tắt: cần ghi thì gọi flow đang có, không thêm file vào danh sách. `finance_netoff_allocations` có spec riêng ở
 * `netoff-flow-finance`. Script và migration dữ liệu chạy tay ngoài phạm vi.
 */
const V2_ROOT = join(__dirname, '..', '..');
const SKIPPED_DIRS = ['scripts', 'migration', 'testing'];

const RULES = [
  {
    name: 'phân bổ phiếu thu chi vào khoản nợ',
    sql: /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?debt_allocations_garage\b/i,
    entity: 'DebtAllocationGarage',
    writers: [
      'modules/cashflow-garage/services/garage-allocation-sync.service.ts',
      'modules/cashflow-garage/services/garage-debt-settlement.service.ts',
    ],
  },
  {
    name: 'hóa đơn gắn vào phiếu dịch vụ',
    sql: /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?case_invoice_links_garage\b/i,
    entity: 'CaseInvoiceLinkGarage',
    writers: [
      'modules/cases-garage/helpers/case-invoice-link.writer.ts',
      'modules/cases-garage/legacy-source/legacy-case-invoice-link.source.ts',
    ],
  },
];
/** Ghi cột liên kết sao kê của phiếu thu chi. */
const STATEMENT_WRITE =
  /\bSET\b[^;`]*\bcashflow_management_id\s*=|\.cashflowManagementId\s*=(?!=)|\.update\([^;]*\bcashflowManagementId\b/i;
const STATEMENT_WRITERS = [
  'modules/cashflow-garage/helpers/voucher-management.writer.ts',
  'modules/cashflow-garage/services/garage-voucher-management-link.service.ts',
];

/** Có câu SQL ghi, vừa cầm repository của entity vừa gọi hàm ghi, hoặc giao entity cho lõi trừ nợ ghi hộ. */
const writesEntity = (text: string, sql: RegExp, entity: string): boolean =>
  sql.test(text) ||
  new RegExp(`\\b(allocation\\w*|entity)\\s*=\\s*${entity}\\b`, 'i').test(
    text,
  ) ||
  (new RegExp(
    `(getRepository\\(\\s*${entity}|Repository<${entity}>|InjectRepository\\(${entity})`,
  ).test(text) &&
    /\.(save|insert|update|upsert|delete|remove|softDelete|softRemove)\(/.test(
      text,
    )) ||
  new RegExp(
    `\\.(save|insert|update|upsert|delete|remove)\\(\\s*${entity}\\b`,
  ).test(text);

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return SKIPPED_DIRS.includes(entry.name) ? [] : files(path);
    }
    return /\.ts$/.test(entry.name) && !/\.(spec|testing)\.ts$/.test(entry.name)
      ? [path]
      : [];
  });

const writersOf = (match: (text: string) => boolean): string[] =>
  files(V2_ROOT)
    .filter((path) => match(readFileSync(path, 'utf8')))
    .map((path) => relative(V2_ROOT, path))
    .sort();

/** Hàm ghi dở của luồng thu chi, sao kê, hóa đơn: không tự đưa phần sao kê cấn hóa đơn về đúng. */
const PARTIAL_WRITE =
  /\.(recordVoucherWithin|changeVoucherStatusWithin|linkWithin|unlinkWithin|allocateWithin|releaseWithin)\(/;
const NETTING_AROUND = /\b(netting|events)\s*\.\s*(around|track)\(/;
/** Bước con của lô đối chiếu; `ReconciliationGarageApplyService` bọc cả lô. */
const INNER_STEPS = [
  'modules/cashflow-garage/reconciliation/services/reconciliation-garage-link-apply.service.ts',
  'modules/cashflow-garage/reconciliation/services/reconciliation-garage-link-detach.service.ts',
];

describe('ranh giới ghi liên kết của phiếu dịch vụ garage', () => {
  it.each(RULES)('$name: chỉ flow được ghi', ({ sql, entity, writers }) => {
    expect(writersOf((text) => writesEntity(text, sql, entity))).toEqual(
      [...writers].sort(),
    );
  });

  it('dòng sao kê của phiếu thu chi: chỉ flow được ghi', () => {
    expect(writersOf((text) => STATEMENT_WRITE.test(text))).toEqual(
      STATEMENT_WRITERS,
    );
  });

  it('ai gọi hàm ghi dở của thu chi, hóa đơn garage thì phải bọc phần cấn sao kê', () => {
    expect(
      writersOf(
        (text) => PARTIAL_WRITE.test(text) && !NETTING_AROUND.test(text),
      ),
    ).toEqual(INNER_STEPS);
  });

  it('nhận ra đường ghi tắt', () => {
    const { sql, entity } = RULES[0];
    const hits = (text: string) => writesEntity(text, sql, entity);
    expect(hits('UPDATE debt_allocations_garage SET amount = 1')).toBe(true);
    expect(hits('manager.insert(DebtAllocationGarage, rows)')).toBe(true);
    expect(
      hits('m.getRepository(DebtAllocationGarage); await repo.save(x)'),
    ).toBe(true);
    expect(hits('SELECT * FROM debt_allocations_garage')).toBe(false);
    expect(STATEMENT_WRITE.test('v.cashflowManagementId = id')).toBe(true);
    expect(STATEMENT_WRITE.test('v.cashflowManagementId === id')).toBe(false);
  });
});
