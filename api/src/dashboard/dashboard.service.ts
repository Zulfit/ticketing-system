import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { summarize } from './admin-summary.js';

const ticketClock = {
  status: true,
  priority: true,
  createdAt: true,
  resolvedAt: true,
} as const;

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async summary() {
    const tickets = await this.prisma.ticket.findMany({
      select: ticketClock,
    });
    return summarize(tickets);
  }
}
