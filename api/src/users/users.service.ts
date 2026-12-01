import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  PrismaClient,
  Role,
  TicketStatus,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ListUsersQuery } from './dto/list-users.query.js';
import {
  decideMembership,
  membershipRefusalMessage,
  type MembershipPatch,
} from './membership.js';

const publicUser = {
  id: true,
  name: true,
  email: true,
  role: true,
  department: { select: { id: true, name: true } },
} as const;

type RoleChangeClient = Prisma.TransactionClient | PrismaClient;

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

  // The admin route and deleting a department both change a role here.
  async changeRole(
    userId: number,
    patch: MembershipPatch,
    db: RoleChangeClient = this.prisma,
  ) {
    if (db === this.prisma) {
      return this.prisma.$transaction((tx) =>
        applyRoleChange(userId, patch, tx),
      );
    }
    return applyRoleChange(userId, patch, db);
  }
}

async function applyRoleChange(
  userId: number,
  patch: MembershipPatch,
  db: RoleChangeClient,
) {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { role: true, departmentId: true },
  });
  if (!user) {
    throw new NotFoundException('User not found');
  }

  const liveTickets = await db.ticket.count({
    where: {
      assigneeId: userId,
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
    throw new BadRequestException(membershipRefusalMessage(decision.reason));
  }

  const departmentId =
    decision.membership.role === Role.TECHNICIAN
      ? decision.membership.departmentId
      : null;
  if (departmentId !== null) {
    const department = await db.department.findUnique({
      where: { id: departmentId },
      select: { id: true },
    });
    if (!department) {
      throw new NotFoundException('Department not found');
    }
  }

  return db.user.update({
    where: { id: userId },
    data: { role: decision.membership.role, departmentId },
    select: publicUser,
  });
}
