import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  ImportOverridesError,
  XLSX_CONTENT_TYPE,
  parseImportOverrides,
  xlsxImportUploadOptions,
} from '@/v2/core/engines/xlsx';

import {
  ImportEmployeesBodyDto,
  ImportEmployeesQueryDto,
} from '../dto/import-employees-query.dto';
import { EMPLOYEE_IMPORT_SCHEMA } from '../import/employee-import.schema';
import { toImportPreviewResponse } from '../import/employee-import.mapper';
import { EmployeeImportService } from '../import/employee-import.service';

const TEMPLATE_FILENAME = 'Mau_import_nhan_vien.xlsx';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';

/** Import nhân viên từ Excel/CSV. Tách khỏi controller CRUD; dùng chung tiền tố `api/v2/employees`. */
@ApiTags('employees')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/employees')
export class EmployeeImportController {
  constructor(private readonly importService: EmployeeImportService) {}

  @RequirePermissions({
    resource: ErpResource.EMPLOYEES,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Tải file mẫu import nhân viên' })
  @BranchScoped()
  @Get('import/template')
  async downloadTemplate(@Res() res: Response): Promise<void> {
    const buffer = await this.importService.buildEmployeeTemplate();
    res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${TEMPLATE_FILENAME}"`,
    );
    res.send(buffer);
  }

  // Import có thể cập nhật nhân viên đã có (trùng CCCD/mã) nên cần cả quyền tạo và sửa
  @RequirePermissions(
    { resource: ErpResource.EMPLOYEES, action: ErpAction.CREATE },
    { resource: ErpResource.EMPLOYEES, action: ErpAction.UPDATE },
  )
  @ApiOperation({
    summary:
      'Import nhân viên từ Excel/CSV (dryRun=true để xem trước, không ghi)',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
        overrides: {
          type: 'string',
          description: 'JSON bản sửa ô/bỏ qua dòng (tùy chọn)',
        },
      },
      required: ['file'],
    },
  })
  @Post('import')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', xlsxImportUploadOptions()))
  async import(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Query() query: ImportEmployeesQueryDto,
    @Body() body: ImportEmployeesBodyDto,
  ) {
    if (!file) throw new BadRequestException('Vui lòng chọn file');
    const outcome = await this.importService.run(file, {
      dryRun: query.dryRun ?? false,
      ctx: {},
      overrides: this.readOverrides(body.overrides),
    });
    if ('result' in outcome) {
      return {
        ...toImportPreviewResponse(outcome.preview),
        result: outcome.result,
      };
    }
    return toImportPreviewResponse(outcome);
  }

  private readOverrides(json: string | undefined) {
    try {
      return parseImportOverrides(json, EMPLOYEE_IMPORT_SCHEMA);
    } catch (error) {
      if (error instanceof ImportOverridesError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }
}
