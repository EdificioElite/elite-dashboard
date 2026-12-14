import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LineFilterControls from './LineFilterControls';

const LINEAS = [
  { nombre: 'Aerotermia', color: '#A6754B' },
  { nombre: 'Garaje', color: '#5D7A4A' },
];

describe('LineFilterControls', () => {
  it('muestra Todas y las líneas y emite el cambio', async () => {
    const onChange = vi.fn();
    render(<LineFilterControls lineas={LINEAS} value={null} onChange={onChange} />);

    expect(screen.getByRole('button', { name: 'Todas' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Garaje' }));
    expect(onChange).toHaveBeenCalledWith('Garaje');

    await userEvent.click(screen.getByRole('button', { name: 'Todas' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('marca la línea seleccionada', () => {
    render(<LineFilterControls lineas={LINEAS} value="Aerotermia" onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Aerotermia' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Todas' })).toHaveAttribute('aria-pressed', 'false');
  });
});
