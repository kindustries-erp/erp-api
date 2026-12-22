import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CoreRbacGuard } from '../auth/guards/core-rbac.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { ErpResource, ErpAction } from '@/v2/core/platform/rbac';
import { PaginationDto } from '../common/dto/pagination.dto';
import { BomCoreService } from './bom-core.service';
import { CreateBomDto } from './dto/create-bom.dto';
import { UpdateBomDto } from './dto/update-bom.dto';
import { ListBomDto } from './dto/list-bom.dto';

@ApiTags('erp_bom')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('bom')
export class BomCoreController {
  constructor(private readonly service: BomCoreService) {}

  @RequirePermissions({ resource: ErpResource.BOM, action: ErpAction.CREATE })
  @Post()
  create(@Body() dto: CreateBomDto) {
    return this.service.create(dto);
  }

  @RequirePermissions({ resource: ErpResource.BOM, action: ErpAction.READ })
  @Get()
  findAll(@Query() query: ListBomDto) {
    return this.service.findAll(query);
  }

  @RequirePermissions({ resource: ErpResource.BOM, action: ErpAction.READ })
  @Get('column-options')
  getColumnOptions(
    @Query('column') column: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('filters') filters?: string,
  ) {
    return this.service.getColumnOptions(
      column,
      search,
      page ? parseInt(page, 10) : 1,
      pageSize ? parseInt(pageSize, 10) : 20,
      filters,
    );
  }

  @RequirePermissions({ resource: ErpResource.BOM, action: ErpAction.READ })
  @Get('import/template')
  async downloadImportTemplate(@Res() res: Response) {
    const { buffer, contentType, filename } =
      await this.service.generateImportTemplate();
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @RequirePermissions({ resource: ErpResource.BOM, action: ErpAction.CREATE })
  @Post('import/parse')
  @UseInterceptors(FileInterceptor('file'))
  async parseBomLines(@UploadedFile() file: any) {
    return this.service.parseBomLines(file);
  }

  @RequirePermissions({ resource: ErpResource.BOM, action: ErpAction.READ })
  @Get(':id/export')
  async exportBom(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('format') format: 'xlsx' | 'csv',
    @Res() res: Response,
  ) {
    const fileFormat = format === 'csv' ? 'csv' : 'xlsx';
    const { buffer, contentType, filename } =
      await this.service.exportMultiLevelBom(id, fileFormat);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @RequirePermissions({ resource: ErpResource.BOM, action: ErpAction.READ })
  @Get(':id')
  findOne(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.findOne(id);
  }

  @RequirePermissions({ resource: ErpResource.BOM, action: ErpAction.UPDATE })
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateBomDto) {
    return this.service.update(id, dto);
  }

  @RequirePermissions({ resource: ErpResource.BOM, action: ErpAction.DELETE })
  @Delete(':id')
  remove(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.remove(id);
  }
}
