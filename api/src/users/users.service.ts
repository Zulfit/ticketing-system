import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, PrismaClient, Role } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ListUsersQuery } from './dto/list-users.query.js';

const publicUser = {
  id: true,
  name: true,
  email: true,
  role: true,
  department: { select: { id: true, name: true } },
} as const;

export type RoleChange = {
  role: Role;
  departmentId?: number | null;
};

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

  // A technician has one department. A reporter or an admin has none.
  async changeRole(
    userId: number,
    change: RoleChange,
    db: RoleChangeClient = this.prisma,
  ) {
    const departmentId = await departmentForRole(change, db);
    try {
      return await db.user.update({
        where: { id: userId },
        data: { role: change.role, departmentId },
        select: publicUser,
      });
    } catch (error) {
      if (isMissingRecord(error)) {
        throw new NotFoundException('User not found');
      }
      throw error;
    }
  }
}

async function departmentForRole(change: RoleChange, db: RoleChangeClient) {
  if (change.role !== Role.TECHNICIAN) {
    return null;
  }
  if (change.departmentId == null) {
    throw new BadRequestException('A technician must have a department');
  }
  const department = await db.department.findUnique({
    where: { id: change.departmentId },
    select: { id: true },
  });
  if (!department) {
    throw new NotFoundException('Department not found');
  }
  return department.id;
}

function isMissingRecord(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2025'
  );
}
