import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ContactosPage from './ContactosPage';

vi.mock('../store/auth', () => ({
  useAuthStore: vi.fn(() => ({
    user: { vecino_piso: '1A', email: 'vecino@test.com', role: 'usuario' },
  })),
}));

describe('ContactosPage', () => {
  it('renders Administrador card', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    expect(screen.getByText('Administrador de Fincas')).toBeInTheDocument();
    expect(screen.getByText('Martin y Lorente — Daniel Alvarez')).toBeInTheDocument();
    expect(screen.getByText('danielalvarez@martinylorente.es')).toBeInTheDocument();
    expect(screen.getByText('www.martinylorente.es')).toBeInTheDocument();
    expect(screen.getByText('91 796 00 43')).toBeInTheDocument();
    expect(screen.getByText('91 505 53 10')).toBeInTheDocument();
    expect(screen.getByText('91 060 79 46')).toBeInTheDocument();
  });

  it('renders a360 card', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    expect(screen.getByText('Mantenimiento Aerotermia')).toBeInTheDocument();
    expect(screen.getByText('a360')).toBeInTheDocument();
    expect(screen.getByText('911 591 170')).toBeInTheDocument();
    expect(screen.getByText('www.a360se.com')).toBeInTheDocument();
    expect(screen.getByText('clientes@a360se.com')).toBeInTheDocument();
  });

  it('renders Orona card', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    expect(screen.getByText('Mantenimiento de Ascensores')).toBeInTheDocument();
    expect(screen.getByText('Orona')).toBeInTheDocument();
    expect(screen.getByText('900 210 813')).toBeInTheDocument();
  });

  it('renders Altatec card', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    expect(screen.getByText('Seguridad')).toBeInTheDocument();
    expect(screen.getByText('Altatec')).toBeInTheDocument();
    expect(screen.getByText('www.altatec-seguridad.com')).toBeInTheDocument();
    expect(screen.getByText('800 808 728')).toBeInTheDocument();
    expect(screen.getByText('info@altatec-seguridad.com')).toBeInTheDocument();
  });

  it('renders Cristina card', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    expect(screen.getByText('Limpieza y Paquetería')).toBeInTheDocument();
    expect(screen.getByText('Cristina')).toBeInTheDocument();
    expect(screen.getByText('info@cnlimpiezas.com')).toBeInTheDocument();
    expect(screen.getByText('634 466 849')).toBeInTheDocument();
  });

  it('renders Presidencia y Junta Directiva card', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    expect(screen.getByText('Presidencia y Junta Directiva')).toBeInTheDocument();
    expect(screen.getByText('Comunidad de Propietarios')).toBeInTheDocument();
    expect(screen.getByText('cpedificioelite@gmail.com')).toBeInTheDocument();
  });

  it('renders Mapfre card', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    expect(screen.getByText('Seguro')).toBeInTheDocument();
    expect(screen.getByText('Mapfre')).toBeInTheDocument();
    expect(screen.getByText('918 365 365')).toBeInTheDocument();
    expect(screen.getByText('900 822 822')).toBeInTheDocument();
    expect(screen.getByText('www.mapfre.es')).toBeInTheDocument();
  });

  it('renders Lizama card', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    expect(screen.getByText('Jardinería')).toBeInTheDocument();
    expect(screen.getByText('Lizama')).toBeInTheDocument();
    expect(screen.getByText('609 645 633')).toBeInTheDocument();
    expect(screen.getByText('www.lizamamultiservicios.com')).toBeInTheDocument();
  });

  it('renders Rapid Control card', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    expect(screen.getByText('Control de Plagas')).toBeInTheDocument();
    expect(screen.getByText('Rapid Control')).toBeInTheDocument();
    expect(screen.getByText('91 878 71 53')).toBeInTheDocument();
    expect(screen.getByText('900 264 236')).toBeInTheDocument();
    expect(screen.getByText('info@rapidcontrolplagas.com')).toBeInTheDocument();
    expect(screen.getByText('www.rapidcontrolplagas.com')).toBeInTheDocument();
  });

  it('renders Excom card', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    expect(screen.getByText('Internet')).toBeInTheDocument();
    expect(screen.getByText('Excom')).toBeInTheDocument();
    expect(screen.getByText('911 096 555')).toBeInTheDocument();
    expect(screen.getByText('info.madfibra@excom.es')).toBeInTheDocument();
    expect(screen.getByText('www.madridfibra.es')).toBeInTheDocument();
  });

  it('renders Mayns card', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    expect(screen.getByText('Puerta del Garaje')).toBeInTheDocument();
    expect(screen.getByText('Mayns')).toBeInTheDocument();
    expect(screen.getByText('mayns@mayns.es')).toBeInTheDocument();
    expect(screen.getByText('917 335 229')).toBeInTheDocument();
    expect(screen.getByText('www.mayns.es')).toBeInTheDocument();
  });

  it('renders Domya card', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    expect(screen.getByText('Puerta de la Urbanización')).toBeInTheDocument();
    expect(screen.getByText('Domya')).toBeInTheDocument();
    expect(screen.getByText('900 373 602')).toBeInTheDocument();
    expect(screen.getByText('info@domya.es')).toBeInTheDocument();
    expect(screen.getByText('www.domya.es')).toBeInTheDocument();
  });

  it('renders Presman card', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    expect(screen.getByText('Protección contra Incendios')).toBeInTheDocument();
    expect(screen.getByText('Presman')).toBeInTheDocument();
    expect(screen.getByText('918 284 326')).toBeInTheDocument();
    expect(screen.getByText('info@presman.es')).toBeInTheDocument();
    expect(screen.getByText('www.presman.es')).toBeInTheDocument();
  });

  it('renders Iberdrola card', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    expect(screen.getByText('Suministro Eléctrico')).toBeInTheDocument();
    expect(screen.getByText('Iberdrola')).toBeInTheDocument();
    expect(screen.getByText('900 225 235')).toBeInTheDocument();
    expect(screen.getByText('clientes@tuiberdrola.es')).toBeInTheDocument();
    expect(screen.getByText('www.iberdrola.es')).toBeInTheDocument();
  });

  it('renders Canal de Isabel II card', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    expect(screen.getByText('Agua')).toBeInTheDocument();
    expect(screen.getByText('Canal de Isabel II')).toBeInTheDocument();
    expect(screen.getByText('900 365 365')).toBeInTheDocument();
    expect(screen.getByText('clientes@canaldeisabelsegunda.es')).toBeInTheDocument();
    expect(screen.getByText('www.canaldeisabelsegunda.es')).toBeInTheDocument();
  });

  it('renders Funny & Pool card', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    expect(screen.getByText('Piscina')).toBeInTheDocument();
    expect(screen.getByText('Funny & Pool S.L.')).toBeInTheDocument();
    expect(screen.getByText('655 901 399')).toBeInTheDocument();
  });

  it('renders email as mailto links', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    const links = screen.getAllByRole('link');
    const emails = links.filter((l) => l.getAttribute('href')?.startsWith('mailto:'));
    expect(emails.length).toBe(12);
  });

  it('renders phone as tel links', () => {
    render(
      <MemoryRouter>
        <ContactosPage />
      </MemoryRouter>
    );
    const links = screen.getAllByRole('link');
    const tels = links.filter((l) => l.getAttribute('href')?.startsWith('tel:'));
    expect(tels.length).toBe(19);
  });
});
