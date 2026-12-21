import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { StartCaseSyncDto } from '../dto/case-sync.dto';
import { CaseOrigin } from '../entities/case-garage.enums';
import { toCaseResponse } from '../helpers/case-response.mapper';
import {
  LegacyCaseSync,
  type LegacySyncState,
} from '../legacy-source/legacy-case-sync.port';
import { CaseCommandService } from './case-command.service';

/**
 * @deprecated KGara đã ngừng (2026-12-20, KINDU-5634): đồng bộ trả 410 khi cờ tắt.
 * Từ KINDU-5733 chạy được riêng TK2 (`KGARA_SYNC_ACCOUNTS=OJ`); `status` trả `enabledAccounts`.
 *
 * Đồng bộ KGara cho màn v2. Việc tải và ghi dữ liệu tạm dùng bộ đồng bộ V1 qua cổng.
 */
@Injectable()
export class CaseSyncService {
  private readonly logger = new Logger(CaseSyncService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly cases: CaseCommandService,
    private readonly legacy: LegacyCaseSync,
  ) {}

  /** Chạy nền cho mọi chi nhánh, không theo chi nhánh đang chọn. */
  start(dto: StartCaseSyncDto) {
    return this.withBranchNames(
      this.legacy.startAll({
        scope: dto.scope,
        from: dto.from,
        to: dto.to,
        includeDetails: dto.includeDetails,
        forceDetails: dto.forceDetails,
        accountKeys: dto.accountKeys,
      }),
    );
  }

  status() {
    return this.withBranchNames(this.legacy.status());
  }

  /** Trạng thái chỉ có mã chi nhánh: kèm tên để màn hình đọc được. */
  private async withBranchNames(state: LegacySyncState) {
    const refs = [
      ...(state.currentBranch ? [state.currentBranch] : []),
      ...(state.failedChunks ?? []),
      ...(state.results ?? []),
    ];
    const enabledAccounts = this.legacy.enabledAccounts();
    try {
      return {
        ...state,
        enabledAccounts,
        branches: await this.legacy.branchNames(refs),
      };
    } catch (error) {
      // Lượt đồng bộ có thể đã chạy: không có tên thì vẫn trả trạng thái.
      this.logger.error(
        `Load sync branch names failed: ${(error as Error)?.message ?? error}`,
      );
      return { ...state, enabledAccounts, branches: [] };
    }
  }

  /** Tải lại một phiếu. Nguồn gọi (chi nhánh, tài khoản) lấy từ phiếu đã lưu, không nhận từ client. */
  async syncCase(branchId: string | undefined, id: string) {
    const found = await this.cases.findOwned(
      this.dataSource.manager,
      branchId,
      id,
    );
    if (found.origin !== CaseOrigin.KGARA_SYNC || !found.externalId) {
      throw new BadRequestException(
        'Vụ việc nhập tay không có phiếu KGara để đồng bộ.',
      );
    }
    try {
      await this.legacy.syncDetail(
        found.branchExternalId ?? '',
        found.externalId,
        found.accountKey,
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      // Lỗi gốc có thể chứa chi tiết nội bộ: chỉ ghi log, client nhận thông báo chung.
      this.logger.error(
        `Sync case ${id} failed: ${(error as Error)?.message ?? error}`,
      );
      throw new BadGatewayException('Không đồng bộ được phiếu từ KGara.');
    }
    const fresh = await this.cases.reload(this.dataSource.manager, id);
    return {
      message: 'Đã đồng bộ phiếu từ KGara',
      data: toCaseResponse(fresh),
    };
  }
}
