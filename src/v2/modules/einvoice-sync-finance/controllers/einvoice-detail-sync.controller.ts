import {
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import { EinvoiceSingleDetailSyncService } from '../services/einvoice-single-detail-sync.service';

import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
/**
 * Đồng bộ lại một hóa đơn từ Cổng Thuế. Đường dẫn thuộc hóa đơn, nhưng đặt ở module đồng bộ
 * để `invoices-finance` không phụ thuộc ngược vào module này.
 */
@ApiTags('invoices')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/invoices')
export class EinvoiceDetailSyncController {
  constructor(private readonly service: EinvoiceSingleDetailSyncService) {}

  @RequirePermissions({
    resource: ErpResource.INVOICES,
    action: ErpAction.UPDATE,
  })
  @AuditLog({ actionType: 'INVOICE_SYNC_DETAIL', entityType: 'INVOICE' })
  @ApiOperation({ summary: 'Đồng bộ lại chi tiết một hóa đơn từ Cổng Thuế' })
  @HttpCode(200)
  @BranchScoped({ record: { table: 'finance_invoices' } })
  @Post(':id/sync-detail')
  async syncDetail(@Param('id', ParseUUIDPipe) id: string) {
    return {
      message: 'INVOICE_DETAIL_SYNCED',
      data: await this.service.sync(id),
    };
  }
}
