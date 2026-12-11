import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EmployeeImportController } from './controllers/employee-import.controller';
import { EmployeeManagementController } from './controllers/employee-management.controller';
import { EmployeeManagement } from './entities/employee-management.entity';
import { EmployeesManagementService } from './employees-management.service';
import { EmployeeCommandService } from './services/employee-command.service';
import { EmployeeQueryService } from './services/employee-query.service';
import { EmployeeImportService } from './import/employee-import.service';
import { UsersManagementModule } from '@/v2/modules/users-management/users-management.module';

/**
 * Module Employees (`/api/v2/employees`, bảng `employees_management`): entity, service, controller,
 * import Excel (`/api/v2/employees/import`, lõi `xlsx-core`).
 * Export `TypeOrmModule` để module khác (users-management) dùng repository nhân viên.
 * Import `UsersManagementModule` để khóa tài khoản liên kết khi nhân viên nghỉ việc.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([EmployeeManagement]),
    UsersManagementModule,
  ],
  controllers: [EmployeeManagementController, EmployeeImportController],
  providers: [
    EmployeeQueryService,
    EmployeeCommandService,
    EmployeesManagementService,
    EmployeeImportService,
  ],
  exports: [
    TypeOrmModule,
    EmployeeQueryService,
    EmployeeCommandService,
    EmployeesManagementService,
  ],
})
export class EmployeesManagementModule {}
