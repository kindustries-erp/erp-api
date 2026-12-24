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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { StrictBranchId } from '@/auth/decorators/branch-scoped.decorator';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { PaginationDto } from '@/common/dto/pagination.dto';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { BranchesManagementService } from '../branches-management.service';
import { CreateBranchDto } from '../dto/create-branch.dto';
import { BranchListResponseDto } from '../dto/branch-list-response.dto';
import { SetGarageDefaultBranchDto } from '../dto/set-garage-default-branch.dto';
import { UpdateBranchDto } from '../dto/update-branch.dto';
import { ParseBranchBodyPipe } from '../pipes/parse-branch-body.pipe';
import { BranchExternalLinkService } from '../services/branch-external-link.service';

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
  @RequirePermissions({
    resource: ErpResource.ACCOUNTING_CONFIGS,
    action: ErpAction.UPDATE,
  })
  @Put('garage-default')
  setGarageDefault(@Body() body: SetGarageDefaultBranchDto) {
    return this.service.setGarageDefault(body.branchId);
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

  @Post()
  create(
    @Body(new ParseBranchBodyPipe(CreateBranchDto))
    body: Record<string, unknown>,
  ) {
    return this.service.create(body);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ParseBranchBodyPipe(UpdateBranchDto))
    body: Record<string, unknown>,
  ) {
    return this.service.update(id, body);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.service.remove(id);
  }
}
