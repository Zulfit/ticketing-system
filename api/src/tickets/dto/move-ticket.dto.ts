import { IsInt } from 'class-validator';

export class MoveTicketDto {
  @IsInt()
  departmentId!: number;

  @IsInt()
  assigneeId!: number;
}
