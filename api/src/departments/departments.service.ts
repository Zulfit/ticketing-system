import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Role } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { UsersService } from '../users/users.service.js';
import { DeleteDepartmentDto } from './dto/delete-department.dto.js';
import { DepartmentNameDto } from './dto/department-name.dto.js';

const publicDepartment = { id: true, name: true } as const;

@Injectable()
export class DepartmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
  ) {}

  async create(dto: DepartmentNameDto) {
    try {
      return await this.prisma.department.create({
        data: { name: dto.name },
        select: publicDepartment,
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('Department name already exists');
      }
      throw error;
    }
  }

  async rename(id: number, dto: DepartmentNameDto) {
    try {
      return await this.prisma.department.update({
        where: { id },
        data: { name: dto.name },
        select: publicDepartment,
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('Department name already exists');
      }
      if (isMissingRecord(error)) {
        throw new NotFoundException('Department not found');
      }
      throw error;
    }
  }

  async remove(id: number, dto: DeleteDepartmentDto) {
    try {
      await this.prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: number }[]>`
          SELECT id FROM "Department" WHERE id = ${id} FOR UPDATE
        `;
        if (locked.length === 0) {
          throw new NotFoundException('Department not found');
        }

        const tickets = await tx.ticket.count({ where: { departmentId: id } });
        if (tickets > 0) {
          throw new ConflictException(
            'A ticket still points at this department',
          );
        }

        const technicians = await tx.user.findMany({
          where: { departmentId: id, role: Role.TECHNICIAN },
          select: { id: true },
        });
        if (!placesEveryTechnician(technicians, dto.technicians)) {
          throw new BadRequestException(
            'Place each technician in another department or give them another role',
          );
        }

        for (const placement of dto.technicians) {
          if (
            placement.role === Role.TECHNICIAN &&
            placement.departmentId === id
          ) {
            throw new BadRequestException(
              'Place each technician in another department or give them another role',
            );
          }
          await this.users.changeRole(placement.userId, placement, tx);
        }

        const remaining = await tx.user.count({
          where: { departmentId: id, role: Role.TECHNICIAN },
        });
        if (remaining > 0) {
          throw new BadRequestException('A technician must have a department');
        }

        await tx.department.delete({ where: { id } });
      });
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        throw new ConflictException('A ticket still points at this department');
      }
      throw error;
    }
  }
}

function placesEveryTechnician(
  technicians: { id: number }[],
  placements: { userId: number }[],
) {
  const ids = technicians.map((technician) => technician.id).sort((a, b) => a - b);
  const placed = placements.map((placement) => placement.userId);
  const unique = [...new Set(placed)].sort((a, b) => a - b);
  return (
    placed.length === unique.length &&
    ids.length === unique.length &&
    ids.every((id, index) => id === unique[index])
  );
}

function isUniqueViolation(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2002'
  );
}

function isMissingRecord(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2025'
  );
}

function isForeignKeyViolation(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2003'
  );
}
