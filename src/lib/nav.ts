export interface NavItem {
  label: string;
  path: string;
  external?: boolean;
  newTab?: boolean;
}

export const ADMIN_NAV: NavItem[] = [
  { label: 'Vecinos', path: '/admin/vecinos' },
  { label: 'Usuarios', path: '/admin/usuarios' },
  { label: 'Aerotermia', path: '/admin/aerotermia' },
  { label: 'Reglas de correo', path: '/admin/reglas-correo' },
  { label: 'Facturación', path: '/admin/facturacion' },
  { label: 'Estado', path: '/admin/estado' },
  { label: 'Auditoría', path: '/admin/auditoria' },
  { label: 'Documentación', path: '/docs', external: true },
];

export const EDIFICIO_NAV: NavItem[] = [
  { label: 'Inicio', path: '/inicio' },
  { label: 'Aerotermia', path: '/aerotermia' },
  { label: 'Electricidad', path: '/electricidad' },
  { label: 'Internet', path: '/internet' },
  { label: 'Juntas', path: '/juntas' },
  { label: 'Contactos', path: '/contactos' },
];
