import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { EntityTarget, Repository } from 'typeorm';

import type { BaseReconciliationWebBatchEntity } from '../entities/base-reconciliation-web-batch.entity';

export const RECONCILIATION_DRAFT_CHANGED =
  'Bản nháp đã đổi ở cửa sổ khác. Tải lại trang để lấy bản mới nhất.';

/** Số liệu vừa đọc cho một phiên: `snapshot` lưu vào lô, `columns` là cột phạm vi riêng của module. */
export interface ReconciliationWebData<S, T> {
  snapshot: S;
  columns: Partial<T>;
}

/**
 * Phiên đối soát trên web: một lô EXPORT kênh WEB giữ số liệu lúc mở và các ô đang điền. Mỗi người một phiên cho một
 * phạm vi, chỉ chủ phiên mở được. Module cài phần đọc số liệu, tìm phiên và đặt nháp vào số liệu mới.
 */
export abstract class AbstractReconciliationWebSessionService<
  D extends { id: string },
  T extends BaseReconciliationWebBatchEntity<D>,
  Scope,
  Snapshot,
  View,
> {
  protected constructor(
    protected readonly batches: Repository<T>,
    private readonly entity: EntityTarget<T>,
  ) {}

  protected abstract scopeKey(scope: Scope): string;
  protected abstract scopeOf(session: T): Scope;
  protected abstract find(
    repo: Repository<T>,
    scope: Scope,
    actorId: string,
  ): Promise<T | null>;
  protected abstract collect(
    scope: Scope,
    actorId: string,
  ): Promise<ReconciliationWebData<Snapshot, T>>;
  /** Mục nháp có ô sẽ gửi đi kiểm tra và ghi (không tính ghi chú riêng). */
  protected abstract hasFills(row: D): boolean;
  protected abstract compact(rows: D[]): D[];
  /** Đặt nháp vào số liệu mới; `moved` là các mục phải báo người dùng xem lại. */
  protected abstract rebase(
    snapshot: Snapshot,
    draft: D[],
    old: Snapshot,
  ): { draft: D[]; moved: string[] };
  protected abstract toView(session: T, moved?: string[]): View;
  /** Số liệu đã lưu không còn được dùng cho người này (mất quyền, định dạng cũ): phải đọc lại. */
  protected abstract mustReload(session: T, actorId: string): Promise<boolean>;

  /** Mở phiên của phạm vi: còn ô đang điền thì trả nguyên phiên cũ, chưa điền hoặc chỉ có ghi chú riêng thì lấy số liệu mới. */
  async open(scope: Scope, userId: string | null): Promise<View> {
    const actorId = this.actor(userId);
    const existing = await this.find(this.batches, scope, actorId);
    if (existing) {
      return existing.draft?.some((row) => this.hasFills(row))
        ? this.view(existing, actorId)
        : this.reload(existing, actorId);
    }
    const data = await this.collect(scope, actorId);
    const session = await this.batches.manager.transaction(async (manager) => {
      const repo = manager.getRepository<T>(this.entity);
      // Hai tab cùng mở một kỳ thì dùng chung một phiên.
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `recon-web:${actorId}:${this.scopeKey(scope)}`,
      ]);
      const found = await this.find(repo, scope, actorId);
      if (found) return found;
      const row = repo.create({
        kind: 'EXPORT',
        channel: 'WEB',
        status: 'EXPORTED',
        parentId: null,
        ...data.columns,
        snapshot: data.snapshot,
        changes: [],
        draft: [],
        draftVersion: 0,
        actorId,
      } as never) as unknown as T;
      return repo.save(row);
    });
    return this.toView(session);
  }

  async get(id: string, userId: string | null): Promise<View> {
    const actorId = this.actor(userId);
    return this.view(await this.own(id, actorId), actorId);
  }

  async saveDraft(
    id: string,
    input: { version: number; rows: D[] },
    userId: string | null,
  ): Promise<{ version: number; savedAt: string }> {
    const session = await this.own(id, this.actor(userId));
    if (new Set(input.rows.map((r) => r.id)).size !== input.rows.length) {
      throw new BadRequestException('Bản nháp có hai hàng trùng khóa');
    }
    await this.write(session, input.version, {
      draft: this.compact(input.rows),
    } as Partial<T>);
    return { version: input.version + 1, savedAt: new Date().toISOString() };
  }

  /** Lấy số liệu mới, giữ các ô đã điền. */
  async refresh(
    id: string,
    version: number,
    userId: string | null,
  ): Promise<View> {
    const actorId = this.actor(userId);
    return this.reload(await this.ownAt(id, version, actorId), actorId);
  }

  /** Phiên của người dùng, đúng bản nháp đang xem. */
  protected async ownAt(
    id: string,
    version: number,
    actorId: string,
  ): Promise<T> {
    const session = await this.own(id, actorId);
    if (session.draftVersion !== version) {
      throw new ConflictException(RECONCILIATION_DRAFT_CHANGED);
    }
    return session;
  }

  protected async own(id: string, actorId: string): Promise<T> {
    const session = await this.batches.findOne({
      where: { id, kind: 'EXPORT', channel: 'WEB' } as never,
    });
    if (!session) throw new NotFoundException('Không tìm thấy phiên đối soát');
    if (session.actorId !== actorId) {
      throw new ForbiddenException('Phiên đối soát này của người khác');
    }
    return session;
  }

  protected actor(userId: string | null): string {
    if (!userId) throw new ForbiddenException('Cần đăng nhập để đối soát');
    return userId;
  }

  private async view(session: T, actorId: string): Promise<View> {
    return (await this.mustReload(session, actorId))
      ? this.reload(session, actorId)
      : this.toView(session);
  }

  private async reload(session: T, actorId: string): Promise<View> {
    const { snapshot, columns } = await this.collect(
      this.scopeOf(session),
      actorId,
    );
    const { draft, moved } = this.rebase(
      snapshot,
      session.draft ?? [],
      session.snapshot as Snapshot,
    );
    const patch = { snapshot, ...columns, draft } as unknown as Partial<T>;
    const version = session.draftVersion;
    await this.write(session, version, patch);
    return this.toView(
      Object.assign(session, patch, { draftVersion: version + 1 }),
      moved,
    );
  }

  /** Ghi khi chưa ai ghi sau bản `version`: điều kiện nằm trong câu UPDATE nên hai tab không đè nhau. */
  private async write(
    session: T,
    version: number,
    patch: Partial<T>,
  ): Promise<void> {
    const result = await this.batches.update(
      { id: session.id, draftVersion: version } as never,
      { ...patch, draftVersion: version + 1 } as never,
    );
    if (!result.affected) {
      throw new ConflictException(RECONCILIATION_DRAFT_CHANGED);
    }
  }
}
