import { PasswordService } from './password.service';

describe('PasswordService', () => {
  it('hashes with Argon2id and verifies the original password', async () => {
    const service = new PasswordService();
    const hash = await service.hash('correct horse battery staple');

    expect(hash).toMatch(/^\$argon2id\$/u);
    await expect(service.verify(hash, 'correct horse battery staple')).resolves.toBe(true);
    await expect(service.verify(hash, 'wrong password')).resolves.toBe(false);
  });
});
