import { Module } from '@nestjs/common';
import { getDataSourceToken } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { ApprovalManagementModule } from '@/v2/modules/approval-management/approval-management.module';
import {
  APPROVAL_INBOX_SOURCE_LIST,
  ApprovalsInboxService,
} from './approvals-inbox.service';
import { APPROVAL_INBOX_SOURCES } from './config/approvals-inbox.config';
import { ApprovalsInboxController } from './controllers/approvals-inbox.controller';
import { SqlApprovalInboxSource } from './sources/sql-approval-inbox.source';

/**
 * Hộp "Chờ tôi duyệt" (v2, chỉ đọc): HTTP `/api/v2/approvals-inbox`. Không có bảng riêng;
 * đọc chứng từ chờ duyệt từ các nguồn khai báo trong `config/approvals-inbox.config.ts`.
 * `RbacAccessService` đến từ module global `rbac-roles`.
 */
@Module({
  imports: [ApprovalManagementModule],
  controllers: [ApprovalsInboxController],
  providers: [
    {
      provide: APPROVAL_INBOX_SOURCE_LIST,
      inject: [getDataSourceToken()],
      useFactory: (dataSource: DataSource) =>
        APPROVAL_INBOX_SOURCES.map(
          (config) => new SqlApprovalInboxSource(dataSource, config),
        ),
    },
    ApprovalsInboxService,
  ],
})
export class ApprovalsInboxModule {}
