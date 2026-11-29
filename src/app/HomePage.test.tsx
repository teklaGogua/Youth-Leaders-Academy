import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import HomePage from './HomePage';

vi.mock('../features/competition/CompetitionRegistrationProvider', () => ({
  useCompetitionRegistration: () => ({
    competitions: [
      { id: 'first', title: 'First competition', status: 'published', fee: 0 },
      { id: 'second', title: 'Second competition', status: 'published', fee: 0 },
      { id: 'third', title: 'Third competition', status: 'published', fee: 0 },
      { id: 'draft', title: 'Private draft', status: 'draft' },
      { id: 'archived', title: 'Archived competition', status: 'archived' },
    ],
    loading: false,
    loadError: '',
    refresh: vi.fn(),
  }),
}));

it('renders all published homepage cards with their own detail links', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);

  try {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <HomePage />
        </MemoryRouter>,
      );
    });

    const cards = container.querySelectorAll('section[aria-labelledby="featured-title"] article');
    expect(cards).toHaveLength(3);
    expect(Array.from(cards, (card) => card.querySelector('a')?.getAttribute('href'))).toEqual([
      '/competition/first',
      '/competition/second',
      '/competition/third',
    ]);
    expect(container.textContent).not.toContain('Private draft');
    expect(container.textContent).not.toContain('Archived competition');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
