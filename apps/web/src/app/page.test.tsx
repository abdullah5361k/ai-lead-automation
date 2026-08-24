import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import HomePage from './page';

const validValues = {
  firstName: 'Demo',
  lastName: 'Prospect',
  email: 'demo@acme.example.test',
  phone: '+1 555 0100',
  companyName: 'Acme Demo Systems',
  companyWebsite: 'https://acme.example.test',
  industry: 'Software',
  companySize: 'FROM_11_TO_50',
  requestedService: 'AI_AUTOMATION',
  budgetRange: 'FROM_7500_TO_15000',
  timeline: 'FROM_2_TO_6_WEEKS',
  projectDescription: 'We need help automating our inbound sales qualification process.',
};

function mockFetch(implementation: typeof fetch): jest.MockedFunction<typeof fetch> {
  const fetchMock = jest.fn(implementation) as jest.MockedFunction<typeof fetch>;
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: fetchMock,
    writable: true,
  });
  return fetchMock;
}

function mockResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function fillForm() {
  const textFields: Array<[keyof typeof validValues, RegExp]> = [
    ['firstName', /first name/i],
    ['lastName', /last name/i],
    ['email', /work email/i],
    ['phone', /phone/i],
    ['companyName', /company name/i],
    ['companyWebsite', /company website/i],
    ['industry', /industry/i],
    ['projectDescription', /project description/i],
  ];
  for (const [name, label] of textFields) {
    fireEvent.change(screen.getByRole('textbox', { name: label }), {
      target: { name, value: validValues[name] },
    });
  }
  fireEvent.change(screen.getByRole('combobox', { name: /company size/i }), {
    target: { name: 'companySize', value: validValues.companySize },
  });
  fireEvent.change(screen.getByRole('combobox', { name: /help with/i }), {
    target: { name: 'requestedService', value: validValues.requestedService },
  });
  fireEvent.change(screen.getByRole('combobox', { name: /budget/i }), {
    target: { name: 'budgetRange', value: validValues.budgetRange },
  });
  fireEvent.change(screen.getByRole('combobox', { name: /timeline/i }), {
    target: { name: 'timeline', value: validValues.timeline },
  });
}

describe('public lead form', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders the approved fields and browser validation constraints', () => {
    render(<HomePage />);

    expect(screen.getByRole('heading', { name: 'Tell us about your project' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /first name/i })).toBeRequired();
    expect(screen.getByRole('textbox', { name: /work email/i })).toHaveAttribute('type', 'email');
    expect(screen.getByRole('textbox', { name: /project description/i })).toHaveAttribute(
      'minLength',
      '30',
    );
    expect(screen.getByRole('textbox', { name: /phone/i })).not.toBeRequired();
  });

  it('does not submit an empty form and marks required fields', () => {
    render(<HomePage />);

    const form = screen.getByRole('form', { name: 'Lead enquiry' });
    expect(form.querySelectorAll('[required]')).toHaveLength(11);
  });

  it('shows the new-submission response without exposing internal data', async () => {
    const fetchMock = mockFetch(() =>
      Promise.resolve(mockResponse(201, { id: 'internal-id', accepted: true, duplicate: false })),
    );
    render(<HomePage />);
    fillForm();

    fireEvent.submit(screen.getByRole('form', { name: 'Lead enquiry' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Thanks — your request has been received.',
    );
    expect(screen.queryByText('internal-id')).not.toBeInTheDocument();
    expect(screen.queryByText(/score|tier|workflow|qualification/i)).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/leads'),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('shows the safe duplicate response', async () => {
    mockFetch(() =>
      Promise.resolve(mockResponse(200, { id: 'internal-id', accepted: true, duplicate: true })),
    );
    render(<HomePage />);
    fillForm();

    fireEvent.submit(screen.getByRole('form', { name: 'Lead enquiry' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'This request was already received recently.',
    );
    expect(screen.queryByText(/duplicate matching|workflow|score/i)).not.toBeInTheDocument();
  });

  it.each([
    [400, 'VALIDATION_ERROR', 'Please check your entries and try again.'],
    [429, 'RATE_LIMIT_EXCEEDED', 'Please try again later.'],
  ])('shows a safe message for backend error %s', async (status, code, message) => {
    mockFetch(() => Promise.resolve(mockResponse(status, { error: { code } })));
    render(<HomePage />);
    fillForm();

    fireEvent.submit(screen.getByRole('form', { name: 'Lead enquiry' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByText(/stack|token|provider|workflow/i)).not.toBeInTheDocument();
  });

  it('disables submission while the request is pending', async () => {
    let resolveRequest!: (response: Response) => void;
    mockFetch(
      () =>
        new Promise<Response>((resolve) => {
          resolveRequest = resolve;
        }),
    );
    render(<HomePage />);
    fillForm();

    fireEvent.submit(screen.getByRole('form', { name: 'Lead enquiry' }));

    await waitFor(() => expect(screen.getByRole('button')).toBeDisabled());
    expect(screen.getByRole('button')).toHaveTextContent('Sending…');
    resolveRequest(mockResponse(201, { accepted: true, duplicate: false }));
    await waitFor(() => expect(screen.getByRole('button')).not.toBeDisabled());
  });
});
