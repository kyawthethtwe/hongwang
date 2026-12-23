import { Module } from '@nestjs/common';
import { DataExportController } from './data-export.controller';
import { DataExportsService } from './data-export.service';

/** Owner: Auth & Accounts module. "Download your data". */
@Module({ controllers: [DataExportController], providers: [DataExportsService] })
export class DataExportModule {}
