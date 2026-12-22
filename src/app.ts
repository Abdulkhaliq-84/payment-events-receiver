import { ConsoleLogger, type LoggerService } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Server } from 'node:http';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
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
    (req: Request, _res: Response, next: NextFunction) => {
      // express.raw would decompress first, but the signature covers the bytes as sent.
      delete req.headers['content-encoding'];
      next();
    },
    express.raw({ type: () => true, limit: '256kb' }),
  );
  // Node allows a request five minutes to arrive, which lets idle senders fill every slot.
  const server: Server = app.getHttpServer();
  server.headersTimeout = 10_000;
  server.requestTimeout = 15_000;
  app.enableShutdownHooks();
  return app;
}
