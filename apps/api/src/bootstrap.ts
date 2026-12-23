import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Type } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { Logger } from 'nestjs-pino';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { securityHeaders } from './common/security-headers';
import { ENV, type Env } from './config/env';
import { mountQueueBoard } from './infra/queue-board';
import { LOCAL_UPLOAD_DIR } from './infra/storage/storage.service';

/** Starts the HTTP API with the given root module (main.ts, combined.ts). */
export async function startHttpApp(rootModule: Type): Promise<NestExpressApplication> {
  // rawBody: the Stripe webhook verifies the signature over the exact bytes (req.rawBody).
  const app = await NestFactory.create<NestExpressApplication>(rootModule, { rawBody: true, bufferLogs: true });
  const env = app.get<Env>(ENV);

  app.useLogger(app.get(Logger));
  app.set('trust proxy', env.TRUST_PROXY_HOPS);
  app.setGlobalPrefix('api');
  // First, so every response carries them (static /uploads files and errors included).
  app.use(securityHeaders(env));
  app.use(cookieParser());
  app.enableCors({ origin: env.WEB_ORIGIN, credentials: true });
  app.useStaticAssets(LOCAL_UPLOAD_DIR, { prefix: '/uploads/', maxAge: '7d' });
  mountQueueBoard(app, env);
  app.enableShutdownHooks();

  if (env.NODE_ENV !== 'production') {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('Hongwang API').build());
    SwaggerModule.setup('api/docs', app, cleanupOpenApiDoc(doc));
  }

  await app.listen(env.PORT);
  return app;
}
