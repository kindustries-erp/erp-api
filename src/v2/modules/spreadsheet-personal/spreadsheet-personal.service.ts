import { Injectable } from '@nestjs/common';

import { SpreadsheetExportFormat } from '@/v2/core/engines/spreadsheet';

import type {
  CreateSpreadsheetPersonalDto,
  ExportSpreadsheetPayloadDto,
  SpreadsheetPersonalListResponseDto,
  SpreadsheetPersonalResponseDto,
  QuerySpreadsheetPersonalDto,
  UpdateSpreadsheetPersonalDto,
} from './dto';
import { SpreadsheetPersonalCommandService } from './services/spreadsheet-personal-command.service';
import { SpreadsheetPersonalQueryService } from './services/spreadsheet-personal-query.service';
import { SpreadsheetPersonalExportService } from './services/spreadsheet-personal-export.service';

@Injectable()
export class SpreadsheetPersonalService {
  constructor(
    private readonly queryService: SpreadsheetPersonalQueryService,
    private readonly commandService: SpreadsheetPersonalCommandService,
    private readonly exportService: SpreadsheetPersonalExportService,
  ) {}

  findAll(
    query: QuerySpreadsheetPersonalDto,
    userId?: string,
  ): Promise<SpreadsheetPersonalListResponseDto> {
    return this.queryService.findAll(query, userId);
  }

  findOne(
    id: string,
    userId?: string,
  ): Promise<SpreadsheetPersonalResponseDto> {
    return this.queryService.findOne(id, userId);
  }

  create(
    dto: CreateSpreadsheetPersonalDto,
    userId?: string,
  ): Promise<SpreadsheetPersonalResponseDto> {
    return this.commandService.create(dto, userId);
  }

  update(
    id: string,
    dto: UpdateSpreadsheetPersonalDto,
    userId?: string,
  ): Promise<SpreadsheetPersonalResponseDto> {
    return this.commandService.update(id, dto, userId);
  }

  duplicate(
    id: string,
    userId?: string,
  ): Promise<SpreadsheetPersonalResponseDto> {
    return this.commandService.duplicate(id, userId);
  }

  remove(id: string, userId?: string): Promise<void> {
    return this.commandService.remove(id, userId);
  }

  restore(
    id: string,
    userId?: string,
  ): Promise<SpreadsheetPersonalResponseDto> {
    return this.commandService.restore(id, userId);
  }

  hardDelete(id: string, userId?: string): Promise<{ id: string }> {
    return this.commandService.hardDelete(id, userId);
  }

  async exportPayload(dto: ExportSpreadsheetPayloadDto): Promise<{
    buffer: Buffer;
    fileName: string;
    format: SpreadsheetExportFormat;
  }> {
    const format = dto.format ?? SpreadsheetExportFormat.XLSX;
    const buffer = await this.exportService.buildWorkbookBuffer(
      dto.sheets,
      format,
    );
    const safeTitle = (dto.title || 'Bang-tinh-ca-nhan')
      .replace(/[\\/:*?"<>|]/g, '_')
      .trim()
      .slice(0, 80);
    return {
      buffer,
      fileName: `${safeTitle || 'Bang-tinh-ca-nhan'}.${format}`,
      format,
    };
  }

  async exportSaved(
    id: string,
    userId?: string,
  ): Promise<{ buffer: Buffer; fileName: string }> {
    const record = await this.queryService.findOne(id, userId);
    return this.exportPayload({
      title: record.title,
      sheets: record.sheets,
    });
  }
}
