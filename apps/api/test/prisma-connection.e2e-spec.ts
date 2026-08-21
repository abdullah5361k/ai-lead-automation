import { PrismaService } from '../src/prisma/prisma.service';

describe('Prisma test database', () => {
  let prisma: PrismaService;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('connects using TEST_DATABASE_URL', async () => {
    const result = await prisma.$queryRaw<Array<{ ok: number }>>`SELECT 1 AS ok`;

    expect(result).toEqual([{ ok: 1 }]);
  });
});
