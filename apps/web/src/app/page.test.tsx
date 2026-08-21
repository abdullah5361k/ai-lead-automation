import { render, screen } from '@testing-library/react';

import HomePage from './page';

describe('HomePage', () => {
  it('renders the Milestone 0 foundation message', () => {
    render(<HomePage />);

    expect(screen.getByRole('heading', { name: 'AI Lead Automation' })).toBeInTheDocument();
  });
});
