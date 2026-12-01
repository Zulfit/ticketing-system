import { IsEnum, IsInt, IsOptional, IsString, MinLength } from 'class-validator';
import { Priority } from '../../generated/prisma/client.js';

export class CorrectTicketDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  title?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  description?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  location?: string;

  @IsOptional()
  @IsInt()
  departmentId?: number;

  @IsOptional()
  @IsEnum(Priority)
  priority?: Priority;
}
