import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AttendanceController } from './controllers/attendance.controller';
import { AttendanceEntry } from './entities/attendance-entry.entity';
import { AttendanceSheet } from './entities/attendance-sheet.entity';
import { AttendanceImportService } from './import/attendance-import.service';
import { AttendanceCommandService } from './services/attendance-command.service';
import { AttendanceQueryService } from './services/attendance-query.service';

/** Chấm công: bảng công tháng theo chi nhánh, nạp Excel, chốt và bỏ chốt. */
@Module({
  imports: [TypeOrmModule.forFeature([AttendanceSheet, AttendanceEntry])],
  controllers: [AttendanceController],
  providers: [
    AttendanceCommandService,
    AttendanceImportService,
    AttendanceQueryService,
  ],
})
export class AttendanceManagementModule {}
