import 'reflect-metadata';
import { AppModule } from './app.module';
import { startHttpApp } from './bootstrap';

void startHttpApp(AppModule);
