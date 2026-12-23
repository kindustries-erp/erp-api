import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { RepairQuoteExportQueryDto } from '../dto/case-invoice-line.dto';
import { CaseRepairQuoteExportService } from '../services/case-repair-quote-export.service';

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function sendXlsx(
  res: Response,
  { buffer, fileName }: { buffer: Buffer; fileName: string },
): void {
  res.setHeader('Content-Type', XLSX_MIME);
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('Content-Length', buffer.length);
  res.end(buffer);
}

/** Tải Excel "Báo giá sửa chữa" và "Quyết toán lệnh" của một phiếu (menu In báo giá phía web). Cùng quyền xem phiếu. */
@ApiTags('cases-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cases-garage')
export class CasesGarageQuoteExportController {
  constructor(private readonly quotes: CaseRepairQuoteExportService) {}

  @RequirePermissions({ resource: ErpResource.GARAGE, action: ErpAction.READ })
  @AuditLog({
    module: 'cases-garage',
    actionType: 'EXPORT_EXCEL',
    entityType: 'GARAGE_CASE',
  })
  @ApiOperation({ summary: 'Xuất Excel báo giá sửa chữa của phiếu' })
  @Get(':id/export/repair-quote')
  async repairQuote(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: RepairQuoteExportQueryDto,
    @CurrentBranchId() branchId: string | undefined,
    @Res() res: Response,
  ) {
    sendXlsx(res, await this.quotes.export(branchId, id, query.lineSet));
  }

  @RequirePermissions({ resource: ErpResource.GARAGE, action: ErpAction.READ })
  @AuditLog({
    module: 'cases-garage',
    actionType: 'EXPORT_EXCEL',
    entityType: 'GARAGE_CASE',
  })
  @ApiOperation({ summary: 'Xuất Excel quyết toán lệnh của phiếu' })
  @Get(':id/export/insurance-settlement')
  async insuranceSettlement(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: RepairQuoteExportQueryDto,
    @CurrentBranchId() branchId: string | undefined,
    @Res() res: Response,
  ) {
    sendXlsx(
      res,
      await this.quotes.exportSettlement(branchId, id, query.lineSet),
    );
  }
}
