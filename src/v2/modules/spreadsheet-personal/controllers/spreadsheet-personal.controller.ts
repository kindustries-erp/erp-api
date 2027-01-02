import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { PersonalScopeGuard } from '@/auth/guards/personal-scope.guard';
import { SpreadsheetExportFormat } from '@/v2/core/engines/spreadsheet';
import { AuditLog } from '@/v2/core/platform/audit';
import {
  CreateSpreadsheetPersonalDto,
  ExportSpreadsheetPayloadDto,
  SpreadsheetPersonalListResponseDto,
  SpreadsheetPersonalResponseDto,
  QuerySpreadsheetPersonalDto,
  UpdateSpreadsheetPersonalDto,
} from '../dto';
import { SpreadsheetPersonalService } from '../spreadsheet-personal.service';

interface RequestWithUser {
  user?: { sub?: string };
}

const EXPORT_MIME: Record<SpreadsheetExportFormat, string> = {
  [SpreadsheetExportFormat.XLSX]:
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  [SpreadsheetExportFormat.XLSM]:
    'application/vnd.ms-excel.sheet.macroEnabled.12',
};

@ApiTags('spreadsheet_personal')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PersonalScopeGuard)
@AuditLog({ skip: true })
@Controller('api/v2/spreadsheet-personal')
export class SpreadsheetPersonalController {
  constructor(private readonly service: SpreadsheetPersonalService) {}

  @Get()
  @ApiOkResponse({ type: SpreadsheetPersonalListResponseDto })
  @ApiOperation({ summary: 'Danh sách bảng tính cá nhân của người dùng' })
  findAll(
    @Query() query: QuerySpreadsheetPersonalDto,
    @Req() req?: RequestWithUser,
  ): Promise<SpreadsheetPersonalListResponseDto> {
    return this.service.findAll(query, req?.user?.sub);
  }

  @Post('export')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Xuất file .xlsx hoặc .xlsm từ dữ liệu bảng tính hiện tại',
  })
  async exportPayload(
    @Body() dto: ExportSpreadsheetPayloadDto,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, fileName, format } = await this.service.exportPayload(dto);
    res.setHeader('Content-Type', EXPORT_MIME[format]);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    );
    res.send(buffer);
  }

  @Get(':id')
  @ApiOkResponse({ type: SpreadsheetPersonalResponseDto })
  @ApiOperation({ summary: 'Chi tiết một bảng tính cá nhân' })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req?: RequestWithUser,
  ): Promise<SpreadsheetPersonalResponseDto> {
    return this.service.findOne(id, req?.user?.sub);
  }

  @Get(':id/export')
  @ApiOperation({ summary: 'Xuất file .xlsx từ bảng tính đã lưu' })
  async exportSaved(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, fileName } = await this.service.exportSaved(
      id,
      req?.user?.sub,
    );
    res.setHeader('Content-Type', EXPORT_MIME[SpreadsheetExportFormat.XLSX]);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    );
    res.send(buffer);
  }

  @Post()
  @ApiOkResponse({ type: SpreadsheetPersonalResponseDto })
  @ApiOperation({ summary: 'Tạo mới bảng tính cá nhân' })
  create(
    @Body() dto: CreateSpreadsheetPersonalDto,
    @Req() req?: RequestWithUser,
  ): Promise<SpreadsheetPersonalResponseDto> {
    return this.service.create(dto, req?.user?.sub);
  }

  @Post(':id/duplicate')
  @ApiOkResponse({ type: SpreadsheetPersonalResponseDto })
  @ApiOperation({ summary: 'Nhân bản bảng tính cá nhân' })
  duplicate(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req?: RequestWithUser,
  ): Promise<SpreadsheetPersonalResponseDto> {
    return this.service.duplicate(id, req?.user?.sub);
  }

  @Patch(':id')
  @ApiOkResponse({ type: SpreadsheetPersonalResponseDto })
  @ApiOperation({ summary: 'Cập nhật bảng tính cá nhân' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSpreadsheetPersonalDto,
    @Req() req?: RequestWithUser,
  ): Promise<SpreadsheetPersonalResponseDto> {
    return this.service.update(id, dto, req?.user?.sub);
  }

  @Patch(':id/restore')
  @ApiOkResponse({ type: SpreadsheetPersonalResponseDto })
  @ApiOperation({ summary: 'Khôi phục bảng tính đã xóa mềm' })
  restore(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req?: RequestWithUser,
  ): Promise<SpreadsheetPersonalResponseDto> {
    return this.service.restore(id, req?.user?.sub);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xóa mềm bảng tính cá nhân' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req?: RequestWithUser,
  ): Promise<void> {
    return this.service.remove(id, req?.user?.sub);
  }

  @Delete(':id/permanent')
  @ApiOperation({ summary: 'Xóa vĩnh viễn bảng tính đã xóa mềm' })
  hardDelete(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req?: RequestWithUser,
  ): Promise<{ id: string }> {
    return this.service.hardDelete(id, req?.user?.sub);
  }
}
