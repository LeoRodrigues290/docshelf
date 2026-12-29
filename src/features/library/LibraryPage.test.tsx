import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app/App';
import { resetDBForTests } from '@/lib/db/schema';
import { createDocWithContent, createFolder } from '@/lib/db/repositories';

describe('LibraryPage', () => {
  beforeEach(async () => {
    localStorage.clear();
    window.history.pushState({}, '', '/');
    await resetDBForTests();
  });

  it('creates, renames, searches, and deletes folders', async () => {
    const user = userEvent.setup();
    render(<App />);

    await screen.findByText('This folder is empty');

    await user.click(screen.getByRole('button', { name: /new folder/i }));
    await user.type(screen.getByLabelText('Name'), 'Specs');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    await screen.findByText('Specs');

    await user.click(screen.getByLabelText('Actions for Specs'));
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }));
    const input = screen.getByLabelText('Name');
    await user.clear(input);
    await user.type(input, 'Design Docs');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await screen.findByText('Design Docs');

    await user.type(screen.getByLabelText('Search library by name'), 'design');
    expect(screen.getByText('Design Docs')).toBeInTheDocument();

    await user.click(screen.getByLabelText('Clear search'));
    await user.click(screen.getByLabelText('Actions for Design Docs'));
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(screen.queryByText('Design Docs')).not.toBeInTheDocument();
    });
  });

  it('moves a document into a folder via Move dialog', async () => {
    const user = userEvent.setup();
    const folder = await createFolder('Archive');
    await createDocWithContent({
      folderId: null,
      title: 'Manual',
      sourceType: 'md',
      originalName: 'manual.md',
      originalSize: 256,
      sections: [{ title: 'Manual', markdown: '# Manual' }],
    });

    render(<App />);
    await screen.findByText('Manual');

    await user.click(screen.getByLabelText('Actions for Manual'));
    await user.click(screen.getByRole('menuitem', { name: 'Move to...' }));
    await user.click(screen.getByRole('option', { name: 'Archive' }));
    await user.click(screen.getByRole('button', { name: 'Move here' }));

    await waitFor(() => {
      expect(screen.queryByText('Manual')).not.toBeInTheDocument();
    });

    await user.click(screen.getByText(folder.name));
    await screen.findByText('Manual');
  });
});
