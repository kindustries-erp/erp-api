import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JournalEntryController } from './controllers/journal-entry.controller';
import { JournalEntryLineEntity } from './entities/journal-entry-line.entity';
import { JournalEntryEntity } from './entities/journal-entry.entity';
import { JournalEntryCommandService } from './services/journal-entry-command.service';
import { JournalDimensionLookupService } from './services/journal-dimension-lookup.service';
import { JournalEntryQueryService } from './services/journal-entry-query.service';

/** Nhật ký chung V2 (`journal_entries_finance`). */
@Module({
  imports: [
    TypeOrmModule.forFeature([JournalEntryEntity, JournalEntryLineEntity]),
  ],
  controllers: [JournalEntryController],
  providers: [
    JournalEntryCommandService,
    JournalEntryQueryService,
    JournalDimensionLookupService,
  ],
  exports: [JournalEntryCommandService, JournalEntryQueryService],
})
export class JournalEntriesFinanceModule {}
