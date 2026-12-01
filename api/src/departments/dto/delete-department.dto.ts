import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { Role } from '../../generated/prisma/client.js';

export class TechnicianPlacementDto {
  @IsInt()
  userId!: number;

  @IsEnum(Role)
  role!: Role;

  @IsOptional()
  @IsInt()
  departmentId?: number;
}

export class DeleteDepartmentDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TechnicianPlacementDto)
  technicians!: TechnicianPlacementDto[];
}
