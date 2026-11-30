import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Role } from '../generated/prisma/client.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import type { AuthUser } from '../auth/auth-user.js';
import { AssignTicketDto } from './dto/assign-ticket.dto.js';
import { CreateCommentDto } from './dto/create-comment.dto.js';
import { CreateTicketDto } from './dto/create-ticket.dto.js';
import { TicketListQuery } from './dto/list-tickets.query.js';
import { UpdateTicketStatusDto } from './dto/update-ticket-status.dto.js';
import { maxPhotoBytes, photoExtension } from './photo-files.js';
import { PhotoSizeFilter } from './photo-size.filter.js';
import { TicketsService } from './tickets.service.js';

type UploadedPhoto = {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
};

@Controller('tickets')
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: TicketListQuery) {
    return this.tickets.list(user, query);
  }

  @Roles(Role.ADMIN)
  @Patch(':id/assign')
  assign(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AssignTicketDto,
  ) {
    return this.tickets.assign(user, id, dto);
  }

  @Patch(':id/status')
  changeStatus(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateTicketStatusDto,
  ) {
    return this.tickets.changeStatus(user, id, dto);
  }

  @Get(':id/photos')
  photos(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.tickets.photos(user, id);
  }

  @Post(':id/photos')
  @UseFilters(PhotoSizeFilter)
  @UseInterceptors(
    FileInterceptor('photo', {
      limits: { fileSize: maxPhotoBytes },
      fileFilter: (_request, file, callback) => {
        if (photoExtension(file.mimetype)) {
          callback(null, true);
          return;
        }
        callback(
          new BadRequestException('Upload a jpeg, png, gif, or webp'),
          false,
        );
      },
    }),
  )
  addPhoto(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file?: UploadedPhoto,
  ) {
    const extension = file ? photoExtension(file.mimetype) : null;
    if (!file || !extension) {
      throw new BadRequestException('Upload a jpeg, png, gif, or webp');
    }
    return this.tickets.addPhoto(user, id, {
      bytes: file.buffer,
      extension,
      fileName: photoName(file.originalname),
    });
  }

  @Get(':id/comments')
  comments(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.tickets.comments(user, id);
  }

  @Post(':id/comments')
  addComment(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateCommentDto,
  ) {
    return this.tickets.addComment(user, id, dto);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.tickets.findOne(user, id);
  }

  @Roles(Role.REPORTER)
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateTicketDto) {
    return this.tickets.create(user, dto);
  }
}

function photoName(original: string) {
  const base = original.split(/[/\\]/).pop()?.replaceAll('\0', '').trim() ?? '';
  if (base.length === 0) return 'photo';
  return base.slice(0, 255);
}

@Controller('attachments')
export class AttachmentsController {
  constructor(private readonly tickets: TicketsService) {}

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.tickets.removePhoto(user, id);
  }
}
