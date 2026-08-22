import { NotFoundException } from '@nestjs/common';
import { QualificationController } from './qualification.controller';

describe('QualificationController', () => {
  it('disables the temporary callback in production', async () => {
    const controller = new QualificationController(
      { acceptResult: jest.fn() } as never,
      { get: () => 'production' } as never,
    );
    await expect(
      controller.result('00000000-0000-0000-0000-000000000000', {} as never),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
