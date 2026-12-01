import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Role, TicketStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ListUsersQuery } from './dto/list-users.query.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import {
  decideMembership,
  membershipRefusalMessage,
} from './membership.js';

const publicUser = {
  id: true,
  name: true,
  email: true,
  role: true,
  department: { select: { id: true, name: true } },
} as const;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  list(query: ListUsersQuery) {
    return this.prisma.user.findMany({
      where: {
        role: query.role,
        departmentId: query.departmentId,
      },
      select: publicUser,
      orderBy: { name: 'asc' },
    });
  }

  async update(id: number, patch: UpdateUserDto) {
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id },
        select: { role: true, departmentId: true },
      });
      if (!user) {
        throw new NotFoundException('User not found');
      }

      const liveTickets = await tx.ticket.count({
        where: {
          assigneeId: id,
          status: {
            in: [
              TicketStatus.ASSIGNED,
              TicketStatus.IN_PROGRESS,
              TicketStatus.RESOLVED,
            ],
          },
        },
      });
      const decision = decideMembership(user, patch, liveTickets > 0);
      if (decision.kind === 'refuse') {
        throw new BadRequestException(
          membershipRefusalMessage(decision.reason),
        );
      }

      const departmentId =
        decision.membership.role === Role.TECHNICIAN
          ? decision.membership.departmentId
          : null;
      if (departmentId !== null) {
        const department = await tx.department.findUnique({
          where: { id: departmentId },
          select: { id: true },
        });
        if (!department) {
          throw new NotFoundException('Department not found');
        }
      }

      return tx.user.update({
        where: { id },
        data: { role: decision.membership.role, departmentId },
        select: publicUser,
      });
    });
  }
}
