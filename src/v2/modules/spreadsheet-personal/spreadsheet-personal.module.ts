import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SpreadsheetPersonalController } from './controllers/spreadsheet-personal.controller';
import { SpreadsheetPersonalEntity } from './entities';
import { SpreadsheetPersonalService } from './spreadsheet-personal.service';
import { SpreadsheetPersonalCommandService } from './services/spreadsheet-personal-command.service';
import { SpreadsheetPersonalQueryService } from './services/spreadsheet-personal-query.service';
import { SpreadsheetPersonalExportService } from './services/spreadsheet-personal-export.service';

@Module({
  imports: [TypeOrmModule.forFeature([SpreadsheetPersonalEntity])],
  controllers: [SpreadsheetPersonalController],
  providers: [
    SpreadsheetPersonalService,
    SpreadsheetPersonalQueryService,
    SpreadsheetPersonalCommandService,
    SpreadsheetPersonalExportService,
  ],
  exports: [SpreadsheetPersonalService],
})
export class SpreadsheetPersonalModule {}
