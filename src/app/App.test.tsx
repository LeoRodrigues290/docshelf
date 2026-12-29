import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App';

describe('App shell', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders brand and switches themes', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByText('DocShelf')).toBeInTheDocument();
    await user.click(screen.getByTitle('Dark theme'));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('opens appearance dialog and adjusts font size', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByLabelText('Reading typography settings'));
    expect(screen.getByText('18px')).toBeInTheDocument();

    await user.click(screen.getByLabelText('Increase font size'));
    expect(screen.getByText('19px')).toBeInTheDocument();
  });
});
