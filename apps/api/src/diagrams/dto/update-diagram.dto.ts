import { IsObject, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateDiagramDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsObject()
  data?: Record<string, unknown>;
}
