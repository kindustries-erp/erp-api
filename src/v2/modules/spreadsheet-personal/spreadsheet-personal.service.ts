import { Injectable } from '@nestjs/common';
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
  }> {
    const buffer = await this.exportService.buildWorkbookBuffer(dto.sheets);
    const safeTitle = (dto.title || 'Bang-tinh-ca-nhan')
      .replace(/[\\/:*?"<>|]/g, '_')
      .trim()
      .slice(0, 80);
    return {
      buffer,
      fileName: `${safeTitle || 'Bang-tinh-ca-nhan'}.xlsx`,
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
