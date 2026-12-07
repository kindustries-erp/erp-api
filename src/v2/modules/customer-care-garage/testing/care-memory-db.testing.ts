import { randomUUID } from 'crypto';
import type { DataSource } from 'typeorm';

import { CustomerCareFeedbackGarage } from '../entities/customer-care-feedback-garage.entity';
import { CustomerCareMessageGarage } from '../entities/customer-care-message-garage.entity';
import { CustomerCareOptOutGarage } from '../entities/customer-care-opt-out-garage.entity';
import { CustomerCareSettingGarage } from '../entities/customer-care-setting-garage.entity';

type Row = Record<string, unknown>;
type Params = Record<string, unknown>;

/**
 * DB trong bộ nhớ cho integration spec của chăm sóc khách: chỉ hiểu đúng các câu SQL / QueryBuilder
 * mà các service của module dùng. Gặp điều kiện lạ thì ném lỗi, để spec không pass nhầm khi code đổi truy vấn.
 */
export class CareMemoryDb {
  readonly tables = new Map<unknown, Row[]>([
    [CustomerCareSettingGarage, []],
    [CustomerCareMessageGarage, []],
    [CustomerCareFeedbackGarage, []],
    [CustomerCareOptOutGarage, []],
  ]);

  get messages() {
    return this.rows(CustomerCareMessageGarage);
  }
  get feedbacks() {
    return this.rows(CustomerCareFeedbackGarage);
  }
  get optOuts() {
    return this.rows(CustomerCareOptOutGarage);
  }
  get settings() {
    return this.rows(CustomerCareSettingGarage);
  }

  rows(entity: unknown): Row[] {
    const rows = this.tables.get(entity);
    if (!rows) throw new Error('Bảng không có trong CareMemoryDb');
    return rows;
  }

  /** DataSource giả: `transaction` chạy thẳng callback với cùng manager (không rollback). */
  readonly dataSource: DataSource = (() => {
    const manager = {
      query: (sql: string, params: unknown[] = []) => this.query(sql, params),
      getRepository: (entity: unknown) => this.repo(entity),
      createQueryBuilder: () => this.builder(),
    };
    return {
      ...manager,
      manager,
      transaction: async (cb: (m: typeof manager) => unknown) => cb(manager),
    } as unknown as DataSource;
  })();

  private async query(sql: string, params: unknown[]): Promise<unknown> {
    if (sql.includes('pg_try_advisory_xact_lock')) return [{ locked: true }];
    if (sql.includes("SET status = 'SKIPPED_EXPIRED'")) {
      const now = params[0] as Date;
      let n = 0;
      for (const m of this.messages) {
        const exp = (m.extraData as Row | undefined)?.expiresAt as
          | string
          | undefined;
        if (m.status === 'PENDING' && exp && new Date(exp) <= now) {
          m.status = 'SKIPPED_EXPIRED';
          n += 1;
        }
      }
      return [[], n];
    }
    if (sql.includes("WHERE status = 'UNKNOWN'")) {
      const count = this.messages.filter((m) => m.status === 'UNKNOWN').length;
      return [{ count: String(count) }];
    }
    if (sql.includes('LEFT JOIN cases_garage c ON c.id = x.case_id')) {
      return [
        { customer_name: 'Anh Nam', license_plate: '51A', case_code: 'RO-1' },
      ];
    }
    throw new Error(`CareMemoryDb: SQL chưa hỗ trợ: ${sql.slice(0, 80)}`);
  }

  /** Repository giả (find, findOne, exists, save, update, createQueryBuilder). */
  repo(entity: unknown) {
    const rows = this.rows(entity);
    const find = (where: Row = {}) =>
      rows.filter((r) =>
        Object.entries(where).every(([k, v]) => matchValue(r[k], v)),
      );
    return {
      find: async (opts: { where?: Row } = {}) => find(opts.where),
      findOne: async (opts: { where: Row }) => find(opts.where)[0] ?? null,
      findOneOrFail: async (opts: { where: Row }) => {
        const row = find(opts.where)[0];
        if (!row) throw new Error('Không tìm thấy dòng');
        return row;
      },
      exists: async (opts: { where: Row }) => find(opts.where).length > 0,
      create: (v: Row) => ({ ...v }),
      save: async (v: Row) => {
        if (!v.id) {
          const row = { id: randomUUID(), createdAt: new Date(), ...v };
          rows.push(row);
          return row;
        }
        const existing = rows.find((r) => r.id === v.id);
        if (existing) Object.assign(existing, v);
        else rows.push(v);
        return existing ?? v;
      },
      update: async (id: string, set: Row) => {
        const row = rows.find((r) => r.id === id);
        if (row) Object.assign(row, set);
      },
      createQueryBuilder: () => this.builder(entity),
    };
  }

  private builder(initialEntity?: unknown) {
    let entity = initialEntity;
    let kind: 'select' | 'insert' | 'update' = 'select';
    let values: Row = {};
    let set: Row = {};
    let ignoreConflict = false;
    let ids: string[] | null = null;
    const conditions: [string, Params][] = [];
    const qb = {
      insert: () => ((kind = 'insert'), qb),
      into: (e: unknown) => ((entity = e), qb),
      values: (v: Row) => ((values = v), qb),
      orIgnore: () => ((ignoreConflict = true), qb),
      returning: () => qb,
      update: (e: unknown) => ((kind = 'update'), (entity = e), qb),
      set: (v: Row) => ((set = v), qb),
      where: (sql: string, p: Params = {}) => (conditions.push([sql, p]), qb),
      andWhere: (sql: string, p: Params = {}) => (
        conditions.push([sql, p]),
        qb
      ),
      whereInIds: (list: string[]) => ((ids = list), qb),
      orderBy: () => qb,
      limit: () => qb,
      setLock: () => qb,
      setOnLocked: () => qb,
      getMany: async () => this.select(entity, conditions),
      execute: async () => {
        if (kind === 'insert')
          return this.insert(entity, values, ignoreConflict);
        return this.update(entity, set, conditions, ids);
      },
    };
    return qb;
  }

  private select(entity: unknown, conditions: [string, Params][]) {
    return this.rows(entity)
      .filter((r) => conditions.every(([sql, p]) => matchSql(r, sql, p)))
      .sort(
        (a, b) =>
          (a.scheduledAt as Date).getTime() - (b.scheduledAt as Date).getTime(),
      )
      .map((r) => ({ ...r }));
  }

  private insert(entity: unknown, values: Row, ignoreConflict: boolean) {
    const rows = this.rows(entity);
    const uniqueKey =
      entity === CustomerCareMessageGarage
        ? 'dedupeKey'
        : entity === CustomerCareFeedbackGarage
          ? 'messageId'
          : null;
    if (uniqueKey && rows.some((r) => r[uniqueKey] === values[uniqueKey])) {
      if (ignoreConflict) return { raw: [] };
      throw new Error(`Trùng khóa ${uniqueKey}`);
    }
    const defaults: Row =
      entity === CustomerCareMessageGarage
        ? {
            trackingId: randomUUID().replace(/-/g, ''),
            attempts: 0,
            zaloMsgId: null,
            sentAt: null,
            deliveredAt: null,
            errorCode: null,
            errorMessage: null,
            templateData: {},
          }
        : entity === CustomerCareFeedbackGarage
          ? { handledBy: null, handledAt: null, handlingNote: null }
          : {};
    const row = {
      id: randomUUID(),
      ...defaults,
      ...values,
      createdAt: new Date(),
    };
    rows.push(row);
    return { raw: [row] };
  }

  private update(
    entity: unknown,
    set: Row,
    conditions: [string, Params][],
    ids: string[] | null,
  ) {
    let affected = 0;
    for (const r of this.rows(entity)) {
      if (ids && !ids.includes(r.id as string)) continue;
      if (!conditions.every(([sql, p]) => matchSql(r, sql, p))) continue;
      for (const [k, v] of Object.entries(set)) {
        r[k] = typeof v === 'function' ? applySqlExpr(r[k], v()) : v;
      }
      affected += 1;
    }
    return { affected, raw: [] };
  }
}

/** So một giá trị với điều kiện `where` của TypeORM (giá trị thường, `IsNull()`, `In([...])`). */
function matchValue(actual: unknown, expected: unknown): boolean {
  if (expected && typeof expected === 'object' && '_type' in expected) {
    const op = expected as { _type: string; _value: unknown };
    if (op._type === 'isNull') return actual === null || actual === undefined;
    if (op._type === 'in') return (op._value as unknown[]).includes(actual);
    throw new Error(`CareMemoryDb: FindOperator chưa hỗ trợ: ${op._type}`);
  }
  return actual === expected;
}

/** Điều kiện SQL mà các service dùng trên bảng tin, cờ và cài đặt. */
function matchSql(r: Row, sql: string, p: Params): boolean {
  switch (sql) {
    case 'msg.status = :status':
    case 'status = :status':
      return r.status === p.status;
    case 'msg.campaign = :campaign':
      return r.campaign === p.campaign;
    case 'msg.id = :onlyId':
      return r.id === p.onlyId;
    case 'msg.scheduledAt <= :now':
      return (r.scheduledAt as Date) <= (p.now as Date);
    case 'id = :id':
      return r.id === p.id;
    case 'status IN (:...statuses)':
      return (p.statuses as unknown[]).includes(r.status);
    case 'tracking_id = :trackingId':
      return r.trackingId === p.trackingId;
    case 'zalo_msg_id = :msgId':
      return r.zaloMsgId === p.msgId;
    case 'phone = :phone AND status = :status':
      return r.phone === p.phone && r.status === p.status;
    case 'enabled = true':
      return r.enabled === true;
    default:
      throw new Error(`CareMemoryDb: điều kiện chưa hỗ trợ: ${sql}`);
  }
}

/** Biểu thức cột `attempts` trong `set({ attempts: () => ... })`. */
function applySqlExpr(current: unknown, expr: string): number {
  const n = Number(current ?? 0);
  if (expr === 'attempts + 1') return n + 1;
  const m = /^GREATEST\(attempts (?:\+ \((-?\d+)\)|- (\d+)), 0\)$/.exec(expr);
  if (m) return Math.max(n + (m[1] ? Number(m[1]) : -Number(m[2])), 0);
  throw new Error(`CareMemoryDb: biểu thức chưa hỗ trợ: ${expr}`);
}
