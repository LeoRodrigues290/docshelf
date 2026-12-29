import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app/App';
import { createDocWithContent, getProgress } from '@/lib/db/repositories';
import { resetDBForTests } from '@/lib/db/schema';

describe('ReaderPage', () => {
  beforeEach(async () => {
    localStorage.clear();
    await resetDBForTests();
  });

  it('renders sections, navigates via TOC, and persists reading progress', async () => {
    const user = userEvent.setup();
    const doc = await createDocWithContent({
      folderId: null,
      title: 'Handbook',
      sourceType: 'md',
      originalName: 'handbook.md',
      originalSize: 200,
      sections: [
        { title: 'Chapter 1', markdown: '# Chapter 1\n\nFirst section body.' },
        { title: 'Chapter 2', markdown: '# Chapter 2\n\nSecond section body.' },
      ],
    });

    window.history.pushState({}, '', `/doc/${doc.id}`);
    render(<App />);

    await screen.findByText('First section body.');

    await user.click(screen.getByLabelText('Table of contents'));
    await user.click(screen.getByRole('button', { name: 'Chapter 2' }));

    await screen.findByText('Second section body.');

    const progress = await getProgress(doc.id);
    expect(progress?.sectionId).toBe(doc.sections[1]!.id);
  });
});
