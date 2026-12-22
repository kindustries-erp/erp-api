import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { CaseDocumentsQueryService } from '../services/case-documents-query.service';
import { CaseFinancialsQueryService } from '../services/case-financials-query.service';

const GARAGE_READ = { resource: ErpResource.GARAGE, action: ErpAction.READ };

interface RequestWithUser {
  user?: { sub?: string };
}

/** Tài chính và chứng từ của vụ việc (chỉ đọc). Thêm, sửa, xóa cấn trừ và liên kết chưa có ở v2. */
@ApiTags('cases-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cases-garage')
export class CasesGarageFinancialsController {
  constructor(
    private readonly financials: CaseFinancialsQueryService,
    private readonly documents: CaseDocumentsQueryService,
  ) {}

  @RequirePermissions(GARAGE_READ)
  @ApiOperation({ summary: 'Tóm tắt phải thu, phải trả và kết quả vụ việc' })
  @Get(':id/financial-summary')
  summary(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.financials.summary(branchId, id);
  }

  @RequirePermissions(GARAGE_READ)
  @ApiOperation({ summary: 'Các dòng cấn trừ thu chi của vụ việc' })
  @Get(':id/settlements')
  settlements(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.financials.settlements(branchId, id);
  }

  @RequirePermissions(GARAGE_READ)
  @ApiOperation({ summary: 'Lãi gộp và cơ cấu chi phí của vụ việc' })
  @Get(':id/gross-profit')
  grossProfit(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.financials.grossProfit(branchId, id);
  }

  @RequirePermissions(GARAGE_READ)
  @ApiOperation({ summary: 'Hóa đơn liên kết của vụ việc' })
  @Get(':id/linked-invoices')
  linkedInvoices(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.documents.linkedInvoices(branchId, id);
  }

  @RequirePermissions(GARAGE_READ)
  @ApiOperation({ summary: 'Sơ đồ chứng từ liên kết của vụ việc' })
  @Get(':id/traceability-graph')
  traceabilityGraph(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentBranchId() branchId: string | undefined,
    @Req() req: RequestWithUser,
  ) {
    return this.documents.traceabilityGraph(branchId, id, req.user?.sub);
  }
}
