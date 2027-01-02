import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PostingRuleController } from './controllers/posting-rule.controller';
import { PostingRuleLineEntity } from './entities/posting-rule-line.entity';
import { PostingRuleEntity } from './entities/posting-rule.entity';
import { InvoicePurposeService } from './services/invoice-purpose.service';
import { PostingRuleCommandService } from './services/posting-rule-command.service';
import { PostingRuleCoverageService } from './services/posting-rule-coverage.service';
import { PostingRuleQueryService } from './services/posting-rule-query.service';
import { PostingRuleReaderService } from './services/posting-rule-reader.service';
import { PostingSuggestionBookService } from './services/posting-suggestion-book.service';

/** Quy tắc hạch toán (`posting_rules_finance`). */
@Module({
  imports: [
    TypeOrmModule.forFeature([PostingRuleEntity, PostingRuleLineEntity]),
  ],
  controllers: [PostingRuleController],
  providers: [
    InvoicePurposeService,
    PostingRuleCommandService,
    PostingRuleCoverageService,
    PostingRuleQueryService,
    PostingRuleReaderService,
    PostingSuggestionBookService,
  ],
  exports: [
    InvoicePurposeService,
    PostingRuleReaderService,
    PostingSuggestionBookService,
  ],
})
export class PostingRulesFinanceModule {}
