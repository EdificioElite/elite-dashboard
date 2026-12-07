import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import NavSection from './NavSection';
import type { NavItem } from '../lib/nav';

const items: NavItem[] = [
  { label: 'Vecinos', path: '/admin/vecinos' },
  { label: 'Documentación', path: '/docs', external: true },
];

describe('NavSection', () => {
  it('renders internal items as buttons', () => {
    render(
      <NavSection
        label="Admin"
        items={items}
        isActive={() => false}
        onSelect={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: 'Vecinos' })).toBeInTheDocument();
  });

  it('renders external items in the same window by default', () => {
    render(
      <NavSection
        label="Admin"
        items={[{ label: 'Documentación', path: '/docs', external: true }]}
        isActive={() => false}
        onSelect={() => {}}
      />,
    );
    const link = screen.getByRole('link', { name: 'Documentación' });
    expect(link).toHaveAttribute('href', '/docs');
    expect(link).not.toHaveAttribute('target');
    expect(link).not.toHaveAttribute('rel');
  });

  it('keeps a new tab when the item asks for it', () => {
    render(
      <NavSection
        label="Admin"
        items={[
          {
            label: 'Emergencia',
            path: 'https://x.test',
            external: true,
            newTab: true,
          },
        ]}
        isActive={() => false}
        onSelect={() => {}}
      />,
    );
    const link = screen.getByRole('link', { name: 'Emergencia' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
