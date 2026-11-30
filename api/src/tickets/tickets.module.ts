import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import {
  AttachmentsController,
  TicketsController,
} from './tickets.controller.js';
import { TicketsService } from './tickets.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [TicketsController, AttachmentsController],
  providers: [TicketsService],
})
export class TicketsModule {}
