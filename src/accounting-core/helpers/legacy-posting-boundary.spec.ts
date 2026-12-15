import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';

import { ConflictException } from '@nestjs/common';

import { rejectLegacyPosting } from './legacy-posting.helper';

const SRC = join(__dirname, '../..');

/** Chỉ được xóa mềm (gỡ hạch toán); mọi cách ghi khác vào sổ cũ đều bị chặn. */
const FORBIDDEN = [
  /createJournalEntr(y|iesForBranches)\s*\(/,
  /reallocateJournalEntriesBySource/,
  /refreshJournalEntriesForBankTransaction/,
  /journalEntry(Line)?Repo\s*\.\s*(save|insert|create|delete|upsert)\s*\(/,
  /getRepository\(\s*ErpJournalEntry(Line)?\s*\)\s*\.\s*(save|insert|create|delete|upsert)\s*\(/,
  /manager\s*\.\s*(save|insert|create|delete|upsert)\(\s*ErpJournalEntry(Line)?\b/,
  /(INSERT INTO|DELETE FROM)\s+"?erp_journal_entr/i,
];

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === 'migrations' ? [] : sources(path);
    }
    return /(?<!\.spec)\.ts$/.test(entry.name) ? [path] : [];
  });

describe('ranh giới sổ cũ erp_journal_entries', () => {
  it('rejects legacy posting with 409', () => {
    expect(() => rejectLegacyPosting()).toThrow(ConflictException);
  });

  it('has no code that creates or rewrites old journal entries', () => {
    const offenders = sources(SRC).flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      return FORBIDDEN.filter((pattern) => pattern.test(text)).map(
        (pattern) => `${relative(SRC, file)}: ${pattern}`,
      );
    });
    expect(offenders).toEqual([]);
  });
});
