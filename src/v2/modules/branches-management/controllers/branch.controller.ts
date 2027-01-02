import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { StrictBranchId } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { PaginationDto } from '@/common/dto/pagination.dto';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { BranchesManagementService } from '../branches-management.service';
import {
  AssignBranchUnitDto,
  BranchUnitParamDto,
  BranchUnitResponseDto,
} from '../dto/branch-unit.dto';
import { CreateBranchDto } from '../dto/create-branch.dto';
import { BranchListResponseDto } from '../dto/branch-list-response.dto';
import { SetGarageDefaultBranchDto } from '../dto/set-garage-default-branch.dto';
import { UpdateBranchDto } from '../dto/update-branch.dto';
import { ParseBranchBodyPipe } from '../pipes/parse-branch-body.pipe';
import { BranchExternalLinkService } from '../services/branch-external-link.service';

interface RequestWithUser {
  user?: { sub?: string };
}

/** Chi nhánh quyết định tài khoản con, menu và phạm vi dữ liệu nên ghi cần quyền cấu hình kế toán. */
const CAN_CONFIGURE = {
  resource: ErpResource.ACCOUNTING_CONFIGS,
  action: ErpAction.UPDATE,
};

@ApiTags('branches_management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v2/branches')
export class BranchController {
  constructor(
    private readonly service: BranchesManagementService,
    private readonly externalLinks: BranchExternalLinkService,
  ) {}

  @ApiOkResponse({ type: BranchListResponseDto })
  @Get()
  findAll(
    @Query() query: PaginationDto,
    @StrictBranchId() onlyBranchId: string | undefined,
  ) {
    return this.service.findAll(query, onlyBranchId);
  }

  /** Chi nhánh điền sẵn cho chứng từ garage (chưa chọn thì lấy `GARAGE_DEFAULT_BRANCH_CODE`, rồi tới PQ). */
  @Get('garage-default')
  findGarageDefault() {
    return this.service.findGarageDefault();
  }

  /** Đổi chi nhánh mặc định của garage; quyết định tài khoản con của chứng từ mới nên cần quyền cấu hình kế toán. */
  @UseGuards(CoreRbacGuard)
  @RequirePermissions(CAN_CONFIGURE)
  @Put('garage-default')
  setGarageDefault(
    @Body() body: SetGarageDefaultBranchDto,
    @Req() req: RequestWithUser,
  ) {
    return this.service.setGarageDefault(body.branchId, req.user?.sub);
  }

  /** Chi nhánh của từng nhóm đơn vị trên menu (Garage, Đào Trí, Lê Văn Lương). */
  @Get('units')
  findUnits() {
    return this.service.findUnits();
  }

  /** Đổi chi nhánh của một nhóm: menu, sơ đồ công ty và chứng từ garage mới theo ngay. */
  @ApiOkResponse({ type: BranchUnitResponseDto })
  @UseGuards(CoreRbacGuard)
  @RequirePermissions(CAN_CONFIGURE)
  @AuditLog({
    module: 'SETTINGS',
    actionType: 'ASSIGN_BRANCH_UNIT',
    entityType: 'BRANCH_UNIT',
    bodyKeys: ['branchId'],
  })
  @Put('units/:unitKey')
  assignUnit(
    @Param() params: BranchUnitParamDto,
    @Body() body: AssignBranchUnitDto,
    @Req() req: RequestWithUser,
  ) {
    return this.service.assignUnit(
      params.unitKey,
      body.branchId,
      req.user?.sub,
    );
  }

  /** Liên kết nguồn ngoài của chi nhánh (Kgara: `externalId`, `accountKey`), dùng khi đối chiếu với đơn vị KGara. */
  @Get(':id/external-links')
  async findExternalLinks(@Param('id') id: string) {
    const links = await this.externalLinks.findByBranch(id);
    return {
      items: links.map((l) => ({
        source: l.source,
        externalId: l.externalId,
        accountKey: l.accountKey ?? null,
      })),
    };
  }

  @UseGuards(CoreRbacGuard)
  @RequirePermissions(CAN_CONFIGURE)
  @Post()
  create(
    @Body(new ParseBranchBodyPipe(CreateBranchDto))
    body: Record<string, unknown>,
  ) {
    return this.service.create(body);
  }

  @UseGuards(CoreRbacGuard)
  @RequirePermissions(CAN_CONFIGURE)
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ParseBranchBodyPipe(UpdateBranchDto))
    body: Record<string, unknown>,
  ) {
    return this.service.update(id, body);
  }

  @UseGuards(CoreRbacGuard)
  @RequirePermissions(CAN_CONFIGURE)
  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.service.remove(id);
  }
}
