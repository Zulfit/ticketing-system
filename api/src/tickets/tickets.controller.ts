import {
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
  StreamableFile,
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
import { MoveTicketDto } from './dto/move-ticket.dto.js';
import { CorrectTicketDto } from './dto/correct-ticket.dto.js';
import { CreateCommentDto } from './dto/create-comment.dto.js';
import { CreateTicketDto } from './dto/create-ticket.dto.js';
import { TicketListQuery } from './dto/list-tickets.query.js';
import { UpdateTicketStatusDto } from './dto/update-ticket-status.dto.js';
import { TicketsService } from './tickets.service.js';
import { PhotoSizeFilter } from './photo-size.filter.js';
import {
  maxPhotoBytes,
  parsePhotoUpload,
  type IncomingPhoto,
} from './photo-upload.js';

@Controller('tickets')
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: TicketListQuery) {
    return this.tickets.list(user, query);
  }

  @Get('counts')
  counts(@CurrentUser() user: AuthUser) {
    return this.tickets.counts(user);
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

  @Roles(Role.ADMIN)
  @Patch(':id/move')
  move(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: MoveTicketDto,
  ) {
    return this.tickets.move(user, id, dto);
  }

  @Patch(':id/status')
  changeStatus(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateTicketStatusDto,
  ) {
    return this.tickets.changeStatus(user, id, dto);
  }

  @Get(':id/comments')
  comments(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.tickets.comments(user, id);
  }

  @Get(':id/photos')
  photos(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.tickets.photos(user, id);
  }

  @Post(':id/photos')
  @UseFilters(PhotoSizeFilter)
  @UseInterceptors(
    FileInterceptor('photo', { limits: { fileSize: maxPhotoBytes } }),
  )
  addPhoto(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file: IncomingPhoto | undefined,
  ) {
    return this.tickets.addPhoto(user, id, parsePhotoUpload(file));
  }

  @Get(':id/photos/:photoId')
  async openPhoto(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Param('photoId', ParseIntPipe) photoId: number,
  ): Promise<StreamableFile> {
    const photo = await this.tickets.openPhoto(user, id, photoId);
    return new StreamableFile(photo.bytes, { type: photo.contentType });
  }

  @Delete(':id/photos/:photoId')
  @HttpCode(204)
  async removePhoto(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Param('photoId', ParseIntPipe) photoId: number,
  ) {
    await this.tickets.removePhoto(user, id, photoId);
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

  @Patch(':id')
  correct(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CorrectTicketDto,
  ) {
    return this.tickets.correct(user, id, dto);
  }

  @Roles(Role.REPORTER)
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateTicketDto) {
    return this.tickets.create(user, dto);
  }
}
