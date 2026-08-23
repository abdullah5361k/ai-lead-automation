import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsString, IsUUID } from 'class-validator';

export class ReviewDecisionDto {
  @IsUUID()
  qualificationId!: string;

  @IsIn(['HOT', 'QUALIFIED', 'LOW_FIT'])
  decision!: 'HOT' | 'QUALIFIED' | 'LOW_FIT';

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  reason!: string;
}
