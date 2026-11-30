import { INestApplication, ValidationPipe } from '@nestjs/common';
import express, { type Request, type Response } from 'express';
import { uploadsRoot } from './tickets/photo-files.js';

export function configureApp(app: INestApplication) {
  app.use(
    '/uploads',
    express.static(uploadsRoot()),
    (_req: Request, res: Response) => {
      res.status(404).end();
    },
  );
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );
  app.enableCors({
    origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
    allowedHeaders: ['Content-Type', 'Authorization'],
  });
  app.enableShutdownHooks();
}
