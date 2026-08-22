import { validate } from 'class-validator';

import { CreateLeadDto } from './create-lead.dto';

describe('CreateLeadDto', () => {
  it('accepts the documented valid shape', async () => {
    const dto = Object.assign(new CreateLeadDto(), {
      firstName: 'Sarah',
      lastName: 'Jones',
      email: 'sarah@example.com',
      companyName: 'Example Inc',
      companyWebsite: 'www.example.com',
      industry: 'Software',
      companySize: 'FROM_11_TO_50',
      requestedService: 'AI_AUTOMATION',
      budgetRange: 'FROM_7500_TO_15000',
      timeline: 'FROM_2_TO_6_WEEKS',
      projectDescription: 'Need an inbound automation system for our sales team.',
    });

    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('rejects invalid enums, email, and description length', async () => {
    const errors = await validate(
      Object.assign(new CreateLeadDto(), {
        firstName: 'Sarah',
        lastName: 'Jones',
        email: 'not-an-email',
        companyName: 'Example Inc',
        companyWebsite: 'example.com',
        industry: 'Software',
        companySize: 'INVALID',
        requestedService: 'INVALID',
        budgetRange: 'INVALID',
        timeline: 'INVALID',
        projectDescription: 'too short',
      }),
    );

    expect(errors.map((error) => error.property)).toEqual(
      expect.arrayContaining([
        'email',
        'companySize',
        'requestedService',
        'budgetRange',
        'timeline',
        'projectDescription',
      ]),
    );
  });
});
