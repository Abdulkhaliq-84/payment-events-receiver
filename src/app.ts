import { ConsoleLogger, type LoggerService } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import { AppModule } from './app.module.js';

export async function createApp(
  logger: LoggerService = new ConsoleLogger({ json: true }),
): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // Nest's JSON parser would read the body before the signature is checked.
    bodyParser: false,
    logger,
    abortOnError: false,
  });
  app.disable('x-powered-by');
  app.use(
    '/webhooks/payments',
    express.raw({ type: () => true, limit: '256kb' }),
  );
  app.enableShutdownHooks();
  return app;
}
