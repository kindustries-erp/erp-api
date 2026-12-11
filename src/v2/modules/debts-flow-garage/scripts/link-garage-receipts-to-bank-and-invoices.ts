/**
 * link-garage-receipts-to-bank-and-invoices.ts (KINDU-3516, plan garage-debts-cleanup, Nhóm 1B)
 *
 * Với từng dòng trong `helpers/garage-bank-link.targets.ts`: ghi nhận phiếu thu `PAID` theo giao dịch sao kê
 * (gắn phiếu có sẵn, đổi dự thu sang đã thu, hoặc tách dự thu rồi tạo phiếu thu mới), gắn
 * `erp_bank_transaction_id` (v2 + V1 + settlement) và cấn trừ HĐ (`erp_invoice_voucher_netoff`).
 * Ghi phiếu đi qua `GarageDebtsFlowService` (cấn trừ nợ cùng transaction, mirror V1); gắn sao kê + cấn trừ HĐ
 * là một transaction SQL riêng, idempotent (chạy lại không nhân đôi).
 *
 * Mặc định DRY-RUN (chỉ đọc, in kế hoạch từng bước). `--apply` mới ghi; production cần thêm `--confirm=<tên DB>`.
 * `--cases=GR-PDV2610-0023,...` giới hạn dòng cần chạy (nên apply từng phiếu trước).
 *   node -r ts-node/register/transpile-only -r tsconfig-paths/register \
 *     src/v2/modules/debts-flow-garage/scripts/link-garage-receipts-to-bank-and-invoices.ts .env \
 *     [--cases=...] [--apply --confirm=erp_greenway_production]
 *
 * Revert: `backups/garage-debts-cleanup/revert-link-<giờ>.json` (phiếu tạo mới, dự thu đã giảm/đổi, phiếu đã gắn, netoff đã thêm).
 */
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { DataSource } from 'typeorm';
import {
  describeScriptEnv,
  getWriteGuard,
  resolveScriptEnv,
} from '../../../../common/scripts/load-script-env';
import {
  planBankLink,
  type LinkFacts,
  type LinkPlan,
  type LinkTarget,
  type VoucherFact,
} from '../helpers/garage-bank-link.plan';
import { BANK_LINK_TARGETS } from '../helpers/garage-bank-link.targets';
import { BANK_LINK_TARGETS_T8_10 } from '../helpers/garage-bank-link.targets.t8-10';
import { BANK_LINK_TARGETS_T8_FIX } from '../helpers/garage-bank-link.targets.t8-fix';
import { BANK_LINK_TARGETS_T12 } from '../helpers/garage-bank-link.targets.t12';
import { BANK_LINK_TARGETS_T12B } from '../helpers/garage-bank-link.targets.t12b';
import { BANK_LINK_TARGETS_T12C } from '../helpers/garage-bank-link.targets.t12c';
import { BANK_LINK_TARGETS_T12D } from '../helpers/garage-bank-link.targets.t12d';
import { BANK_LINK_TARGETS_T12E } from '../helpers/garage-bank-link.targets.t12e';

/** `--set=t10` (đợt 1, mặc định), `t8-10` (đợt 2), `t8-fix`, `t12`, `t12b` (Plan A, KINDU-3911). */
const TARGET_SETS: Record<string, LinkTarget[]> = {
  t10: BANK_LINK_TARGETS,
  't8-10': BANK_LINK_TARGETS_T8_10,
  't8-fix': BANK_LINK_TARGETS_T8_FIX,
  t12: BANK_LINK_TARGETS_T12,
  t12b: BANK_LINK_TARGETS_T12B,
  t12c: BANK_LINK_TARGETS_T12C,
  t12d: BANK_LINK_TARGETS_T12D,
  t12e: BANK_LINK_TARGETS_T12E,
};

const argv = process.argv.slice(2);
const scriptEnv = resolveScriptEnv({ argv });
if (!scriptEnv.explicit) {
  throw new Error(
    'Chỉ định file env tường minh: .env.<tenant>-<stage> | --env=<file> | --target=<tenant>-<stage>',
  );
}
Object.assign(process.env, scriptEnv.config);

type Row = Record<string, unknown>;
const fmt = (n: number) =>
  n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const argValue = (name: string): string | undefined =>
  argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

const toVoucher = (r: Row): VoucherFact => ({
  id: String(r.id),
  voucherCode: String(r.voucher_code),
  voucherType: String(r.voucher_type),
  status: String(r.status),
  amount: Number(r.amount),
  caseCode: r.case_code ? (r.case_code as string) : null,
  erpBankTransactionId: r.bank_id ? (r.bank_id as string) : null,
});

const VOUCHER_COLS = `v.id::text AS id, v.voucher_code, v.voucher_type, v.status, v.amount::numeric AS amount,
       c.case_code, v.erp_bank_transaction_id::text AS bank_id`;

interface Loaded {
  facts: LinkFacts;
  caseId: string | null;
  bankDate: string | null;
  bankDescription: string;
}

async function loadFacts(ds: DataSource, t: LinkTarget): Promise<Loaded> {
  const [kase] = (await ds.query(
    'SELECT id::text AS id FROM cases_garage WHERE case_code = $1 AND is_deleted = false',
    [t.caseCode],
  )) as Row[];
  const caseId = kase ? String(kase.id) : null;
  const [v] = (await ds.query(
    `SELECT ${VOUCHER_COLS} FROM cashflow_vouchers_garage v
     LEFT JOIN cases_garage c ON c.id = v.case_id
     WHERE v.voucher_code = $1 AND v.is_deleted = false`,
    [t.voucherCode],
  )) as Row[];
  const [b] = (await ds.query(
    `SELECT t.credit_amount::numeric AS credit, to_char(t.trans_date, 'YYYY-MM-DD') AS d,
            left(t.description, 120) AS descr,
            (SELECT COUNT(*) FROM cashflow_vouchers_garage x
              WHERE x.erp_bank_transaction_id = t.id AND x.is_deleted = false AND x.status <> 'CANCELLED'
                AND x.case_id IS DISTINCT FROM $2::uuid)
          + (SELECT COUNT(*) FROM kgara_case_settlements s
              WHERE s.bank_transaction_id = t.id AND s.case_id IS DISTINCT FROM $2::uuid) AS used,
            COALESCE((SELECT SUM(n.net_off_amount) FROM erp_invoice_voucher_netoff n
                       WHERE n.bank_transaction_id = t.id), 0)::numeric AS netoff
     FROM erp_bank_transactions t WHERE t.id = $1::uuid AND t.is_deleted = false`,
    [t.bankTxnId, caseId],
  )) as Row[];
  const [inv] = (await ds.query(
    `SELECT i.id::text AS id, i.total_amount::numeric AS total,
            COALESCE((SELECT SUM(n.net_off_amount) FROM erp_invoice_voucher_netoff n WHERE n.invoice_id = i.id), 0)::numeric AS netoff,
            COALESCE((SELECT SUM(n.net_off_amount) FROM erp_invoice_voucher_netoff n
                       WHERE n.invoice_id = i.id AND n.bank_transaction_id = $3::uuid), 0)::numeric AS netoff_bank
     FROM erp_invoices i
     WHERE i.invoice_no = $1 AND i.direction = 'OUT' AND i.is_deleted = false
       AND (i.settlement_order = $2
         OR EXISTS (SELECT 1 FROM kgara_case_linked_invoice l
                      JOIN kgara_cases k ON k.id = l."caseDbId" AND k.so_chung_tu = $2
                     WHERE l."invoiceId" = i.id AND l."linkType" = 'OUT'))`,
    [t.invoiceNo, t.caseCode, t.bankTxnId],
  )) as Row[];
  const [paid] = (await ds.query(
    `SELECT ${VOUCHER_COLS} FROM cashflow_vouchers_garage v
     LEFT JOIN cases_garage c ON c.id = v.case_id
     WHERE v.case_id = $1::uuid AND v.erp_bank_transaction_id = $2::uuid AND v.voucher_type = 'RECEIPT'
       AND v.status = 'PAID' AND v.is_deleted = false`,
    [caseId, t.bankTxnId],
  )) as Row[];
  const [bal] = (await ds.query(
    `SELECT COALESCE(SUM(balance_amount), 0)::numeric AS s FROM debts_garage
     WHERE case_id = $1::uuid AND is_deleted = false AND status <> 'VOID' AND excluded = false
       AND direction = 'RECEIVABLE' AND party_type = $2`,
    [caseId, t.payerType === 'BH' ? 'INSURER' : 'CUSTOMER'],
  )) as Row[];
  return {
    caseId,
    bankDate: b ? String(b.d) : null,
    bankDescription: b ? String(b.descr) : '',
    facts: {
      voucher: v ? toVoucher(v) : null,
      bank: b
        ? {
            id: t.bankTxnId,
            creditAmount: Number(b.credit),
            usedByOthers: Number(b.used),
            netoffTotal: Number(b.netoff),
          }
        : null,
      invoice: inv
        ? {
            id: String(inv.id),
            total: Number(inv.total),
            netoffTotal: Number(inv.netoff),
            netoffForBank: Number(inv.netoff_bank),
          }
        : null,
      paidReceiptForBank: paid ? toVoucher(paid) : null,
      openBalance: Number(bal?.s ?? 0),
    },
  };
}

interface FlowApi {
  recordVoucher: (
    b: undefined,
    dto: Row,
    actor: null,
  ) => Promise<{ id: string }>;
  updateVoucher: (
    b: undefined,
    id: string,
    dto: Row,
    actor: null,
  ) => Promise<unknown>;
  changeVoucherStatus: (
    b: undefined,
    id: string,
    next: string,
    actor: null,
  ) => Promise<unknown>;
}

interface RevertLog {
  database: string;
  createdAt: string;
  created: Array<{ voucherId: string; caseCode: string }>;
  reducedExpected: Array<{ voucherId: string; oldAmount: number }>;
  converted: Array<{ voucherId: string; old: Row }>;
  linked: Array<{ voucherId: string; bankTxnId: string }>;
  netoff: Array<{
    id: string;
    invoiceId: string;
    bankTxnId: string;
    amount: number;
  }>;
}

async function applyTarget(
  ds: DataSource,
  flow: FlowApi,
  plan: LinkPlan,
  loaded: Loaded,
  log: RevertLog,
): Promise<void> {
  const t = plan.target;
  const content =
    t.payerType === 'BH' ? '3. BH thanh toán' : '1. KH thanh toán';
  const note =
    `Cấn trừ từ sao kê HĐ ${t.invoiceNo}: ${loaded.bankDescription}`.slice(
      0,
      250,
    );
  let receiptId: string | null =
    loaded.facts.paidReceiptForBank?.id ?? loaded.facts.voucher?.id ?? null;
  for (const step of plan.steps) {
    if (step.kind === 'REDUCE_EXPECTED') {
      log.reducedExpected.push({
        voucherId: step.voucherId,
        oldAmount: loaded.facts.voucher!.amount,
      });
      await flow.updateVoucher(
        undefined,
        step.voucherId,
        { amount: step.newAmount },
        null,
      );
    } else if (step.kind === 'CONVERT_EXPECTED') {
      const [old] = (await ds.query(
        'SELECT trans_date::text AS trans_date, payment_content, payment_method, note FROM cashflow_vouchers_garage WHERE id = $1::uuid',
        [step.voucherId],
      )) as Row[];
      log.converted.push({ voucherId: step.voucherId, old });
      await flow.updateVoucher(
        undefined,
        step.voucherId,
        {
          paymentMethod: 'Chuyển khoản',
          paymentContent: content,
          transDate: loaded.bankDate,
          note,
        },
        null,
      );
      // Guard KGara: phiếu thu của phiếu dịch vụ đã xuất hóa đơn chỉ được PAID khi đã gắn sao kê,
      // nên gắn sao kê trước rồi mới chuyển trạng thái; lỗi thì gỡ lại để không để lại gắn dở.
      const hadBank = loaded.facts.voucher?.erpBankTransactionId != null;
      if (!hadBank) {
        await ds.query(
          'UPDATE cashflow_vouchers_garage SET erp_bank_transaction_id = $2::uuid, updated_at = now() WHERE id = $1::uuid AND erp_bank_transaction_id IS NULL',
          [step.voucherId, t.bankTxnId],
        );
      }
      try {
        await flow.changeVoucherStatus(undefined, step.voucherId, 'PAID', null);
      } catch (e) {
        if (!hadBank) {
          await ds.query(
            'UPDATE cashflow_vouchers_garage SET erp_bank_transaction_id = NULL, updated_at = now() WHERE id = $1::uuid AND erp_bank_transaction_id = $2::uuid',
            [step.voucherId, t.bankTxnId],
          );
        }
        throw e;
      }
    } else if (step.kind === 'CREATE_PAID_RECEIPT') {
      const created = await flow.recordVoucher(
        undefined,
        {
          voucherType: 'RECEIPT',
          amount: step.amount,
          transDate: loaded.bankDate,
          caseId: loaded.caseId,
          paymentMethod: 'Chuyển khoản',
          paymentContent: content,
          payerType: t.payerType,
          status: 'PAID',
          note,
        },
        null,
      );
      receiptId = created.id;
      log.created.push({ voucherId: created.id, caseCode: t.caseCode });
    } else if (step.kind === 'CREATE_EXPECTED_RECEIPT') {
      const created = await flow.recordVoucher(
        undefined,
        {
          voucherType: 'RECEIPT',
          amount: step.amount,
          transDate: loaded.bankDate,
          caseId: loaded.caseId,
          paymentMethod: 'Chuyển khoản',
          paymentContent: content,
          payerType: t.payerType,
          status: 'EXPECTED',
          note,
        },
        null,
      );
      receiptId = created.id;
      log.created.push({ voucherId: created.id, caseCode: t.caseCode });
    } else if (step.kind === 'MARK_PAID') {
      if (!receiptId)
        throw new Error(`${t.caseCode}: không xác định phiếu thu để chốt`);
      await flow.updateVoucher(
        undefined,
        receiptId,
        {
          paymentMethod: 'Chuyển khoản',
          paymentContent: content,
          transDate: loaded.bankDate,
          note,
        },
        null,
      );
      await flow.changeVoucherStatus(undefined, receiptId, 'PAID', null);
      await ds.query(
        'UPDATE kgara_case_settlements SET bank_transaction_id = $2::uuid, updated_at = now() WHERE cashflow_voucher_id = $1::uuid AND bank_transaction_id IS NULL',
        [receiptId, t.bankTxnId],
      );
    } else if (step.kind === 'LINK_BANK') {
      if (!receiptId)
        throw new Error(
          `${t.caseCode}: không xác định phiếu thu để gắn sao kê`,
        );
      const vid = receiptId;
      await ds.transaction(async (m) => {
        await m.query(
          'UPDATE cashflow_vouchers_garage SET erp_bank_transaction_id = $2::uuid, updated_at = now() WHERE id = $1::uuid AND erp_bank_transaction_id IS NULL',
          [vid, t.bankTxnId],
        );
        await m.query(
          'UPDATE kgara_cashflow_vouchers SET erp_bank_transaction_id = $2::uuid, updated_at = now() WHERE id = $1::uuid AND erp_bank_transaction_id IS NULL',
          [vid, t.bankTxnId],
        );
        await m.query(
          'UPDATE kgara_case_settlements SET bank_transaction_id = $2::uuid, updated_at = now() WHERE cashflow_voucher_id = $1::uuid AND bank_transaction_id IS NULL',
          [vid, t.bankTxnId],
        );
      });
      log.linked.push({ voucherId: vid, bankTxnId: t.bankTxnId });
    } else if (step.kind === 'NETOFF') {
      const [row] = (await ds.query(
        `INSERT INTO erp_invoice_voucher_netoff (invoice_id, bank_transaction_id, net_off_amount)
         SELECT $1::uuid, $2::uuid, $3::numeric
         WHERE NOT EXISTS (SELECT 1 FROM erp_invoice_voucher_netoff WHERE invoice_id = $1::uuid AND bank_transaction_id = $2::uuid)
         RETURNING id::text AS id`,
        [loaded.facts.invoice!.id, t.bankTxnId, step.amount],
      )) as Row[];
      if (row) {
        log.netoff.push({
          id: String(row.id),
          invoiceId: loaded.facts.invoice!.id,
          bankTxnId: t.bankTxnId,
          amount: step.amount,
        });
      }
    }
  }
}

async function main(): Promise<void> {
  const guard = getWriteGuard(scriptEnv, argv);
  console.log(describeScriptEnv(scriptEnv, guard));
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- nạp sau khi env đã resolve
  const ds: DataSource = require('../../../../db/data-source').default;
  await ds.initialize();
  let app: { get: (t: unknown) => unknown; close: () => Promise<void> } | null =
    null;
  try {
    const [{ current_database: db }] = await ds.query(
      'SELECT current_database()',
    );
    console.log(`[DB] current_database() = ${db}`);

    const only = argValue('cases')
      ?.split(',')
      .map((s) => s.trim());
    const setName = argValue('set') ?? 't10';
    const approved = TARGET_SETS[setName];
    if (!approved) {
      throw new Error(
        `--set=${setName} không hợp lệ (${Object.keys(TARGET_SETS).join('|')})`,
      );
    }
    // `--cases=<phiếu>` hoặc `<phiếu>:<HĐ>` (một phiếu có thể có nhiều HĐ).
    const matches = (t: LinkTarget, token: string) =>
      token.includes(':')
        ? token === `${t.caseCode}:${t.invoiceNo}`
        : token === t.caseCode;
    const targets = approved.filter(
      (t) => !only || only.some((token) => matches(t, token)),
    );
    const unknown = (only ?? []).filter(
      (token) => !approved.some((t) => matches(t, token)),
    );
    if (unknown.length) {
      throw new Error(
        `--cases có mã không nằm trong danh sách đã duyệt: ${unknown.join(', ')}`,
      );
    }

    const loaded: Loaded[] = [];
    const plans: LinkPlan[] = [];
    for (const t of targets) {
      const l = await loadFacts(ds, t);
      loaded.push(l);
      plans.push(planBankLink(t, l.facts));
    }
    console.table(
      plans.map((p) => ({
        'Phiếu dịch vụ': p.target.caseCode,
        HĐ: p.target.invoiceNo,
        'Số tiền': fmt(p.target.bankAmount),
        'Chế độ': p.target.mode,
        'Các bước': p.done
          ? '(đã xong)'
          : p.steps.map((s) => s.kind).join(' > '),
        Lỗi: p.errors.join('; '),
      })),
    );
    const errors = plans.filter((p) => p.errors.length);
    const total = plans.reduce((s, p) => s + p.target.bankAmount, 0);
    console.log(
      `[PLAN] ${plans.length} dòng, tổng ${fmt(total)}; đã xong ${plans.filter((p) => p.done).length}; lỗi ${errors.length}`,
    );
    if (errors.length) {
      console.error('[ABORT] Có dòng lỗi, không ghi gì.');
      process.exitCode = 1;
      return;
    }
    if (!guard.allowed) {
      console.log(`[DRY-RUN] ${guard.message}`);
      return;
    }

    const dir = join(process.cwd(), 'backups', 'garage-debts-cleanup');
    mkdirSync(dir, { recursive: true });
    const revertFile = join(
      dir,
      `revert-link-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
    );
    const log: RevertLog = {
      database: String(db),
      createdAt: new Date().toISOString(),
      created: [],
      reducedExpected: [],
      converted: [],
      linked: [],
      netoff: [],
    };
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { NestFactory } = require('@nestjs/core');
    const { AppModule } = require('../../../../app.module');
    const {
      GarageDebtsFlowService,
    } = require('../services/garage-debts-flow.service');
    /* eslint-enable @typescript-eslint/no-require-imports */
    app = await NestFactory.createApplicationContext(AppModule, {
      logger: ['error', 'warn'],
    });
    const flow = app!.get(GarageDebtsFlowService) as FlowApi;

    for (let i = 0; i < plans.length; i++) {
      if (plans[i].done) continue;
      try {
        await applyTarget(ds, flow, plans[i], loaded[i], log);
        console.log(
          `[OK] ${plans[i].target.caseCode} HĐ ${plans[i].target.invoiceNo}`,
        );
      } finally {
        writeFileSync(revertFile, JSON.stringify(log, null, 2));
      }
    }
    console.log(`[REVERT] ${revertFile}`);
    console.log(
      '[DONE] Đã ghi. Chạy lại dry-run để xác nhận không còn bước nào.',
    );
  } finally {
    if (app) await app.close();
    if (ds.isInitialized) await ds.destroy();
  }
}

main().catch((err) => {
  console.error('[FAILED]', err instanceof Error ? err.message : err);
  process.exit(1);
});
