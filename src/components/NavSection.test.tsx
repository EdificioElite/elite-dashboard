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

  it('renders external items as new-tab links', () => {
    render(
      <NavSection
        label="Admin"
        items={items}
        isActive={() => false}
        onSelect={() => {}}
      />,
    );
    const link = screen.getByRole('link', { name: 'Documentación' });
    expect(link).toHaveAttribute('href', '/docs');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
