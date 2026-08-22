import { QualificationController } from './qualification.controller';

describe('QualificationController', () => {
  it('delegates authenticated result handling to the qualification service', async () => {
    const acceptResult = jest.fn().mockResolvedValue({ accepted: true, duplicate: false });
    const controller = new QualificationController({ acceptResult } as never);
    const result = await controller.result('00000000-0000-0000-0000-000000000000', {} as never);
    expect(result).toEqual({ accepted: true, duplicate: false });
    expect(acceptResult).toHaveBeenCalled();
  });
});
