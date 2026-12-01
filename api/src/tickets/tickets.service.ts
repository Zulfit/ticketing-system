import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Role, TicketStatus } from '../generated/prisma/client.js';
import { AuthUser } from '../auth/auth-user.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AssignTicketDto } from './dto/assign-ticket.dto.js';
import { MoveTicketDto } from './dto/move-ticket.dto.js';
import { CorrectTicketDto } from './dto/correct-ticket.dto.js';
import { CreateCommentDto } from './dto/create-comment.dto.js';
import { CreateTicketDto } from './dto/create-ticket.dto.js';
import { TicketListQuery } from './dto/list-tickets.query.js';
import { UpdateTicketStatusDto } from './dto/update-ticket-status.dto.js';
import { canComment } from './comment-access.js';
import { decideCorrection, editableFields } from './ticket-correction.js';
import { canAdd, canRemove } from './photo-access.js';
import { readPhotoFile, removePhotoFile, savePhoto } from './photo-files.js';
import {
  isPhotoKey,
  type ImageType,
  type PhotoUpload,
} from './photo-upload.js';
import {
  nextAction,
  reassign,
  transitionMove,
  transitionStatus,
  transitionToAssigned,
} from './ticket-status.js';

const person = { id: true, name: true } as const;

const ticketSelect = {
  id: true,
  title: true,
  description: true,
  location: true,
  priority: true,
  status: true,
  resolvedAt: true,
  createdAt: true,
  updatedAt: true,
  assignee: { select: person },
  department: { select: { id: true, name: true } },
  reporter: { select: person },
  history: {
    orderBy: { id: 'asc' as const },
    select: {
      id: true,
      fromStatus: true,
      toStatus: true,
      note: true,
      createdAt: true,
      changedById: true,
    },
  },
} as const;

type Person = { id: number; name: string };

type PublicComment = {
  id: number;
  body: string;
  createdAt: string;
  author: { id: number; name: string };
};

type CommentThread = {
  comments: PublicComment[];
  canComment: boolean;
};

type PublicPhoto = {
  id: number;
  fileName: string;
  createdAt: string;
};

type PhotoList = {
  photos: PublicPhoto[];
  canAdd: boolean;
  canRemove: boolean;
};

type StoredTicket = {
  id: number;
  title: string;
  description: string;
  location: string;
  priority: string;
  status: TicketStatus;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  assignee: Person | null;
  department: { id: number; name: string };
  reporter: Person;
  history: {
    id: number;
    fromStatus: string | null;
    toStatus: string;
    note: string | null;
    createdAt: Date;
    changedById: number;
  }[];
};

@Injectable()
export class TicketsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(user: AuthUser, dto: CreateTicketDto) {
    const department = await this.prisma.department.findUnique({
      where: { id: dto.departmentId },
      select: { id: true },
    });
    if (!department) {
      throw new NotFoundException('Department not found');
    }

    const ticket = await this.prisma.ticket.create({
      data: {
        title: dto.title,
        description: dto.description,
        location: dto.location,
        departmentId: dto.departmentId,
        reporterId: user.userId,
        history: {
          create: {
            toStatus: TicketStatus.OPEN,
            changedById: user.userId,
          },
        },
      },
      select: ticketSelect,
    });

    return this.toPublicTicket(ticket, user);
  }

  async correct(user: AuthUser, id: number, dto: CorrectTicketDto) {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id },
      select: {
        title: true,
        status: true,
        departmentId: true,
        reporter: { select: person },
        assignee: { select: person },
      },
    });
    if (!ticket || !canSee(user, ticket)) {
      throw new NotFoundException('Ticket not found');
    }

    const decision = decideCorrection(
      { status: ticket.status, creatorId: ticket.reporter.id },
      user,
      dto,
    );
    if (decision.kind === 'empty') {
      throw new BadRequestException('Nothing to correct');
    }
    if (decision.kind === 'not-open') {
      throw new BadRequestException('Only an open ticket can be corrected');
    }
    if (decision.kind === 'forbidden') {
      throw new ForbiddenException('You cannot change that field');
    }

    if (decision.patch.departmentId !== undefined) {
      const department = await this.prisma.department.findUnique({
        where: { id: decision.patch.departmentId },
        select: { id: true },
      });
      if (!department) {
        throw new NotFoundException('Department not found');
      }
    }

    const updated = await this.prisma.ticket.updateMany({
      where: { id, status: TicketStatus.OPEN },
      data: decision.patch,
    });
    if (updated.count !== 1) {
      throw new BadRequestException('Only an open ticket can be corrected');
    }

    return this.findOne(user, id);
  }

  async assign(user: AuthUser, id: number, dto: AssignTicketDto) {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id },
      select: {
        status: true,
        departmentId: true,
        assignee: { select: person },
        reporter: { select: person },
      },
    });
    if (!ticket) {
      throw new NotFoundException('Ticket not found');
    }

    const assignee = await this.prisma.user.findUnique({
      where: { id: dto.assigneeId },
      select: { name: true, role: true, departmentId: true },
    });
    if (
      !assignee ||
      assignee.role !== Role.TECHNICIAN ||
      assignee.departmentId !== ticket.departmentId
    ) {
      throw new BadRequestException(
        "Assignee must be a technician in the ticket's department",
      );
    }

    if (ticket.status === TicketStatus.OPEN) {
      const toStatus = transitionToAssigned(ticket.status);
      const updated = await this.prisma.ticket.update({
        where: { id },
        data: {
          assigneeId: dto.assigneeId,
          status: toStatus,
          history: {
            create: {
              fromStatus: ticket.status,
              toStatus,
              changedById: user.userId,
            },
          },
        },
        select: ticketSelect,
      });
      return this.toPublicTicket(updated, user);
    }

    const change = reassign(
      {
        status: ticket.status,
        assigneeId: ticket.assignee?.id ?? null,
        creatorId: ticket.reporter.id,
      },
      user,
      dto.assigneeId,
    );
    const updated = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.ticket.updateMany({
        where: {
          id,
          status: ticket.status,
          assigneeId: ticket.assignee?.id ?? null,
        },
        data: {
          assigneeId: change.assigneeId,
          status: change.status,
          resolvedAt: change.resolvedAt,
        },
      });
      if (changed.count !== 1) {
        throw new BadRequestException('That status change is not allowed');
      }
      await tx.statusHistory.create({
        data: {
          ticketId: id,
          fromStatus: ticket.status,
          toStatus: change.status,
          note: `${ticket.assignee?.name ?? 'No assignee'} to ${assignee.name}`,
          changedById: user.userId,
        },
      });
      return tx.ticket.findUniqueOrThrow({
        where: { id },
        select: ticketSelect,
      });
    });

    return this.toPublicTicket(updated, user);
  }

  async move(user: AuthUser, id: number, dto: MoveTicketDto) {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id },
      select: {
        status: true,
        departmentId: true,
        reporter: { select: person },
        assignee: { select: person },
      },
    });
    if (!ticket) {
      throw new NotFoundException('Ticket not found');
    }
    const change = transitionMove(
      {
        status: ticket.status,
        assigneeId: ticket.assignee?.id ?? null,
        creatorId: ticket.reporter.id,
      },
      user,
    );

    const department = await this.prisma.department.findUnique({
      where: { id: dto.departmentId },
      select: { id: true },
    });
    if (!department) {
      throw new NotFoundException('Department not found');
    }
    if (department.id === ticket.departmentId) {
      throw new BadRequestException('Move the ticket to another department');
    }

    const assignee = await this.prisma.user.findUnique({
      where: { id: dto.assigneeId },
      select: { role: true, departmentId: true },
    });
    if (
      !assignee ||
      assignee.role !== Role.TECHNICIAN ||
      assignee.departmentId !== dto.departmentId
    ) {
      throw new BadRequestException(
        'Assignee must be a technician in the new department',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.ticket.updateMany({
        where: { id, status: ticket.status },
        data: {
          departmentId: dto.departmentId,
          assigneeId: dto.assigneeId,
          status: change.status,
          resolvedAt: change.resolvedAt,
        },
      });
      if (changed.count !== 1) {
        throw new BadRequestException('That ticket cannot be moved');
      }
      await tx.statusHistory.create({
        data: {
          ticketId: id,
          fromStatus: ticket.status,
          toStatus: change.status,
          changedById: user.userId,
        },
      });
      return tx.ticket.findUniqueOrThrow({
        where: { id },
        select: ticketSelect,
      });
    });

    return this.toPublicTicket(updated, user);
  }

  async changeStatus(user: AuthUser, id: number, dto: UpdateTicketStatusDto) {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id },
      select: {
        status: true,
        reporter: { select: person },
        assignee: { select: person },
      },
    });
    if (!ticket || !canSee(user, ticket)) {
      throw new NotFoundException('Ticket not found');
    }
    const change = transitionStatus(
      {
        status: ticket.status,
        assigneeId: ticket.assignee?.id ?? null,
        creatorId: ticket.reporter.id,
      },
      user,
      dto.status,
    );

    const updated = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.ticket.updateMany({
        where: { id, status: ticket.status },
        data: {
          status: change.status,
          ...(change.resolvedAt !== undefined
            ? { resolvedAt: change.resolvedAt }
            : {}),
        },
      });
      if (changed.count !== 1) {
        throw new BadRequestException('That status change is not allowed');
      }
      await tx.statusHistory.create({
        data: {
          ticketId: id,
          fromStatus: ticket.status,
          toStatus: change.status,
          note: dto.note,
          changedById: user.userId,
        },
      });
      return tx.ticket.findUniqueOrThrow({
        where: { id },
        select: ticketSelect,
      });
    });

    return this.toPublicTicket(updated, user);
  }

  async counts(user: AuthUser) {
    const groups = await this.prisma.ticket.groupBy({
      by: ['status'],
      where: visibleWhere(user),
      _count: { _all: true },
    });
    const counts: Record<TicketStatus, number> = {
      OPEN: 0,
      ASSIGNED: 0,
      IN_PROGRESS: 0,
      RESOLVED: 0,
      CLOSED: 0,
      REJECTED: 0,
    };
    for (const group of groups) {
      counts[group.status] = group._count._all;
    }
    return counts;
  }

  async list(user: AuthUser, query: TicketListQuery) {
    const where = {
      AND: [
        visibleWhere(user),
        {
          status: query.status,
          priority: query.priority,
          departmentId: query.departmentId,
          title: query.search
            ? { contains: query.search, mode: 'insensitive' as const }
            : undefined,
        },
      ],
    };
    const [total, tickets] = await this.prisma.$transaction([
      this.prisma.ticket.count({ where }),
      this.prisma.ticket.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        select: ticketSelect,
      }),
    ]);
    return {
      tickets: await Promise.all(
        tickets.map((ticket) => this.toPublicTicket(ticket, user)),
      ),
      total,
    };
  }

  async comments(user: AuthUser, id: number): Promise<CommentThread> {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id },
      select: {
        status: true,
        reporter: { select: person },
        assignee: { select: person },
        comments: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            body: true,
            createdAt: true,
            author: { select: person },
          },
        },
      },
    });
    if (!ticket || !canSee(user, ticket)) {
      throw new NotFoundException('Ticket not found');
    }

    return {
      comments: ticket.comments.map((comment) => ({
        id: comment.id,
        body: comment.body,
        createdAt: comment.createdAt.toISOString(),
        author: comment.author,
      })),
      canComment: canComment(
        {
          status: ticket.status,
          creatorId: ticket.reporter.id,
          assigneeId: ticket.assignee?.id ?? null,
        },
        user,
      ),
    };
  }

  async addComment(
    user: AuthUser,
    id: number,
    dto: CreateCommentDto,
  ): Promise<PublicComment> {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id },
      select: {
        status: true,
        reporter: { select: person },
        assignee: { select: person },
      },
    });
    if (!ticket || !canSee(user, ticket)) {
      throw new NotFoundException('Ticket not found');
    }
    if (
      !canComment(
        {
          status: ticket.status,
          creatorId: ticket.reporter.id,
          assigneeId: ticket.assignee?.id ?? null,
        },
        user,
      )
    ) {
      throw new BadRequestException('This ticket accepts no new comment');
    }

    const comment = await this.prisma.comment.create({
      data: {
        body: dto.body,
        ticketId: id,
        authorId: user.userId,
      },
      select: {
        id: true,
        body: true,
        createdAt: true,
        author: { select: person },
      },
    });

    return {
      id: comment.id,
      body: comment.body,
      createdAt: comment.createdAt.toISOString(),
      author: comment.author,
    };
  }

  async photos(user: AuthUser, id: number): Promise<PhotoList> {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id },
      select: {
        status: true,
        reporter: { select: person },
        assignee: { select: person },
        attachments: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: { id: true, fileName: true, createdAt: true },
        },
      },
    });
    if (!ticket || !canSee(user, ticket)) {
      throw new NotFoundException('Ticket not found');
    }

    return {
      photos: ticket.attachments.map((photo) => ({
        id: photo.id,
        fileName: photo.fileName,
        createdAt: photo.createdAt.toISOString(),
      })),
      canAdd: canAdd(
        {
          status: ticket.status,
          assigneeId: ticket.assignee?.id ?? null,
        },
        user,
      ),
      canRemove: canRemove(user),
    };
  }

  async addPhoto(
    user: AuthUser,
    id: number,
    upload: PhotoUpload,
  ): Promise<PublicPhoto> {
    const ticket = await this.loadVisibleTicket(user, id);
    if (
      !canAdd(
        {
          status: ticket.status,
          assigneeId: ticket.assignee?.id ?? null,
        },
        user,
      )
    ) {
      throw new BadRequestException('This ticket accepts no photo');
    }

    const key = await savePhoto(upload);
    try {
      const photo = await this.prisma.attachment.create({
        data: {
          url: key,
          fileName: upload.fileName,
          ticketId: id,
        },
        select: { id: true, fileName: true, createdAt: true },
      });
      return {
        id: photo.id,
        fileName: photo.fileName,
        createdAt: photo.createdAt.toISOString(),
      };
    } catch (error) {
      await removePhotoFile(key);
      throw error;
    }
  }

  async openPhoto(
    user: AuthUser,
    ticketId: number,
    photoId: number,
  ): Promise<{ bytes: Buffer; contentType: ImageType }> {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id: ticketId },
      select: {
        reporter: { select: person },
        assignee: { select: person },
        attachments: {
          where: { id: photoId },
          select: { url: true },
        },
      },
    });
    if (!ticket || !canSee(user, ticket)) {
      throw new NotFoundException('Ticket not found');
    }
    const stored = ticket.attachments[0];
    if (!stored || !isPhotoKey(stored.url)) {
      throw new NotFoundException('Ticket not found');
    }
    const file = await readPhotoFile(stored.url);
    if (!file) {
      throw new NotFoundException('Ticket not found');
    }
    return file;
  }

  async removePhoto(user: AuthUser, ticketId: number, photoId: number) {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id: ticketId },
      select: {
        reporter: { select: person },
        assignee: { select: person },
        attachments: {
          where: { id: photoId },
          select: { url: true },
        },
      },
    });
    if (!ticket || !canSee(user, ticket)) {
      throw new NotFoundException('Ticket not found');
    }
    const stored = ticket.attachments[0];
    if (!stored) {
      throw new NotFoundException('Ticket not found');
    }
    if (!canRemove(user)) {
      throw new ForbiddenException('Only an admin can remove a photo');
    }
    const removed = await this.prisma.attachment.deleteMany({
      where: { id: photoId, ticketId },
    });
    if (removed.count !== 1) {
      throw new NotFoundException('Ticket not found');
    }
    if (isPhotoKey(stored.url)) {
      await removePhotoFile(stored.url);
    }
  }

  private async loadVisibleTicket(user: AuthUser, id: number) {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id },
      select: {
        status: true,
        reporter: { select: person },
        assignee: { select: person },
      },
    });
    if (!ticket || !canSee(user, ticket)) {
      throw new NotFoundException('Ticket not found');
    }
    return ticket;
  }

  async findOne(user: AuthUser, id: number) {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id },
      select: ticketSelect,
    });
    if (!ticket || !canSee(user, ticket)) {
      throw new NotFoundException('Ticket not found');
    }
    return this.toPublicTicket(ticket, user);
  }

  private async toPublicTicket(ticket: StoredTicket, user: AuthUser) {
    const ids = [...new Set(ticket.history.map((entry) => entry.changedById))];
    const people = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: person,
    });
    const byId = new Map(people.map((someone) => [someone.id, someone]));

    const { reporter, history, createdAt, updatedAt, ...rest } = ticket;
    return {
      ...rest,
      createdAt: createdAt.toISOString(),
      updatedAt: updatedAt.toISOString(),
      creator: reporter,
      editable: editableFields(
        { status: ticket.status, creatorId: reporter.id },
        user,
      ),
      nextAction: nextAction(
        {
          status: ticket.status,
          assigneeId: ticket.assignee?.id ?? null,
          creatorId: reporter.id,
        },
        user,
      ),
      history: history.map((entry) => {
        const changedBy = byId.get(entry.changedById);
        if (!changedBy) {
          throw new NotFoundException('User not found');
        }
        return {
          id: entry.id,
          fromStatus: entry.fromStatus,
          toStatus: entry.toStatus,
          note: entry.note,
          createdAt: entry.createdAt,
          changedBy,
        };
      }),
    };
  }
}

function visibleWhere(user: AuthUser) {
  if (user.role === Role.ADMIN) return {};
  if (user.role === Role.TECHNICIAN) return { assigneeId: user.userId };
  return { reporterId: user.userId };
}

function canSee(
  user: AuthUser,
  ticket: { reporter: Person; assignee: Person | null },
) {
  if (user.role === Role.ADMIN) return true;
  if (user.role === Role.TECHNICIAN) {
    return ticket.assignee?.id === user.userId;
  }
  return (
    ticket.reporter.id === user.userId || ticket.assignee?.id === user.userId
  );
}
