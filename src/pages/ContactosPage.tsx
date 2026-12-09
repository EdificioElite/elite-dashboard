import Icon from '../components/Icon';

interface ContactEntry {
  title: string;
  subtitle: string;
  icon: string;
  color: string;
  details: { label: string; value: string; href?: string; icon?: string }[];
}

const CONTACTS: ContactEntry[] = [
  {
    title: 'Administrador de Fincas',
    subtitle: 'Martin y Lorente — Daniel Alvarez',
    icon: 'building',
    color: '#b88a5e',
    details: [
      { label: 'Email', value: 'danielalvarez@martinylorente.es', href: 'mailto:danielalvarez@martinylorente.es', icon: 'mail' },
      { label: 'Web', value: 'www.martinylorente.es', href: 'https://www.martinylorente.es', icon: 'eye' },
      { label: 'Teléfono', value: '91 796 00 43', href: 'tel:+34917960043', icon: 'phone' },
      { label: 'Teléfono', value: '91 505 53 10', href: 'tel:+34915055310', icon: 'phone' },
      { label: 'Teléfono', value: '91 060 79 46', href: 'tel:+34910607946', icon: 'phone' },
    ],
  },
  {
    title: 'Presidencia y Junta Directiva',
    subtitle: 'Comunidad de Propietarios',
    icon: 'users',
    color: '#88619d',
    details: [
      { label: 'Email', value: 'cpedificioelite@gmail.com', href: 'mailto:cpedificioelite@gmail.com', icon: 'mail' },
    ],
  },
  {
    title: 'Limpieza y Paquetería',
    subtitle: 'Cristina',
    icon: 'home',
    color: '#6f8a5c',
    details: [
      { label: 'Email', value: 'info@cnlimpiezas.com', href: 'mailto:info@cnlimpiezas.com', icon: 'mail' },
      { label: 'Teléfono', value: '634 466 849', href: 'tel:+34634466849', icon: 'phone' },
    ],
  },
  {
    title: 'Jardinería',
    subtitle: 'Lizama',
    icon: 'leaf',
    color: '#5f9c54',
    details: [
      { label: 'Teléfono', value: '609 645 633', href: 'tel:+34609645633', icon: 'phone' },
      { label: 'Web', value: 'www.lizamamultiservicios.com', href: 'https://www.lizamamultiservicios.com/', icon: 'eye' },
    ],
  },
  {
    title: 'Control de Plagas',
    subtitle: 'Rapid Control',
    icon: 'shield',
    color: '#8a6d3b',
    details: [
      { label: 'Teléfono', value: '91 878 71 53', href: 'tel:+34918787153', icon: 'phone' },
      { label: 'Teléfono', value: '900 264 236', href: 'tel:+34900264236', icon: 'phone' },
      { label: 'Email', value: 'info@rapidcontrolplagas.com', href: 'mailto:info@rapidcontrolplagas.com', icon: 'mail' },
      { label: 'Web', value: 'www.rapidcontrolplagas.com', href: 'https://www.rapidcontrolplagas.com', icon: 'eye' },
    ],
  },
  {
    title: 'Piscina',
    subtitle: 'Funny & Pool S.L.',
    icon: 'waves',
    color: '#2aa8b0',
    details: [
      { label: 'Teléfono', value: '655 901 399', href: 'tel:+34655901399', icon: 'phone' },
    ],
  },
  {
    title: 'Mantenimiento Aerotermia',
    subtitle: 'a360',
    icon: 'thermometer',
    color: '#4a7a8c',
    details: [
      { label: 'Teléfono', value: '911 591 170', href: 'tel:+34911591170', icon: 'phone' },
      { label: 'Web', value: 'www.a360se.com', href: 'https://www.a360se.com/', icon: 'eye' },
      { label: 'Email', value: 'clientes@a360se.com', href: 'mailto:clientes@a360se.com', icon: 'mail' },
    ],
  },
  {
    title: 'Mantenimiento de Ascensores',
    subtitle: 'Orona',
    icon: 'elevator',
    color: '#c2574a',
    details: [
      { label: 'Teléfono', value: '900 210 813', href: 'tel:+34900210813', icon: 'phone' },
    ],
  },
  {
    title: 'Puerta del Garaje',
    subtitle: 'Mayns',
    icon: 'doorClosed',
    color: '#c0793e',
    details: [
      { label: 'Email', value: 'mayns@mayns.es', href: 'mailto:mayns@mayns.es', icon: 'mail' },
      { label: 'Teléfono', value: '917 335 229', href: 'tel:+34917335229', icon: 'phone' },
      { label: 'Web', value: 'www.mayns.es', href: 'https://mayns.es/', icon: 'eye' },
    ],
  },
  {
    title: 'Puerta de la Urbanización',
    subtitle: 'Domya',
    icon: 'fence',
    color: '#5b6fa8',
    details: [
      { label: 'Teléfono', value: '900 373 602', href: 'tel:+34900373602', icon: 'phone' },
      { label: 'Email', value: 'info@domya.es', href: 'mailto:info@domya.es', icon: 'mail' },
      { label: 'Web', value: 'www.domya.es', href: 'https://domya.es', icon: 'eye' },
    ],
  },
  {
    title: 'Seguridad',
    subtitle: 'Altatec',
    icon: 'video',
    color: '#3b6ea5',
    details: [
      { label: 'Web', value: 'www.altatec-seguridad.com', href: 'https://www.altatec-seguridad.com/', icon: 'eye' },
      { label: 'Teléfono', value: '800 808 728', href: 'tel:+34800808728', icon: 'phone' },
      { label: 'Email', value: 'info@altatec-seguridad.com', href: 'mailto:info@altatec-seguridad.com', icon: 'mail' },
    ],
  },
  {
    title: 'Protección contra Incendios',
    subtitle: 'Presman',
    icon: 'flame',
    color: '#d25b3c',
    details: [
      { label: 'Teléfono', value: '918 284 326', href: 'tel:+34918284326', icon: 'phone' },
      { label: 'Email', value: 'info@presman.es', href: 'mailto:info@presman.es', icon: 'mail' },
      { label: 'Web', value: 'www.presman.es', href: 'https://presman.es/', icon: 'eye' },
    ],
  },
  {
    title: 'Seguro',
    subtitle: 'Mapfre',
    icon: 'umbrella',
    color: '#d52b1e',
    details: [
      { label: 'Teléfono', value: '918 365 365', href: 'tel:+34918365365', icon: 'phone' },
      { label: 'Teléfono gratuito', value: '900 822 822', href: 'tel:+34900822822', icon: 'phone' },
      { label: 'Web', value: 'www.mapfre.es', href: 'https://www.mapfre.es', icon: 'eye' },
    ],
  },
  {
    title: 'Suministro Eléctrico',
    subtitle: 'Iberdrola',
    icon: 'zap',
    color: '#3f9e4f',
    details: [
      { label: 'Teléfono', value: '900 225 235', href: 'tel:+34900225235', icon: 'phone' },
      { label: 'Email', value: 'clientes@tuiberdrola.es', href: 'mailto:clientes@tuiberdrola.es', icon: 'mail' },
      { label: 'Web', value: 'www.iberdrola.es', href: 'https://www.iberdrola.es', icon: 'eye' },
    ],
  },
  {
    title: 'Internet',
    subtitle: 'Excom',
    icon: 'wifi',
    color: '#4f7f9e',
    details: [
      { label: 'Teléfono', value: '911 096 555', href: 'tel:+34911096555', icon: 'phone' },
      { label: 'Email', value: 'info.madfibra@excom.es', href: 'mailto:info.madfibra@excom.es', icon: 'mail' },
      { label: 'Web', value: 'www.madridfibra.es', href: 'https://www.madridfibra.es', icon: 'eye' },
    ],
  },
  {
    title: 'Agua',
    subtitle: 'Canal de Isabel II',
    icon: 'droplet',
    color: '#2f89c4',
    details: [
      { label: 'Teléfono', value: '900 365 365', href: 'tel:+34900365365', icon: 'phone' },
      { label: 'Email', value: 'clientes@canaldeisabelsegunda.es', href: 'mailto:clientes@canaldeisabelsegunda.es', icon: 'mail' },
      { label: 'Web', value: 'www.canaldeisabelsegunda.es', href: 'https://www.canaldeisabelsegunda.es', icon: 'eye' },
    ],
  },
];

export default function ContactosPage() {
  return (
    <div className="page-in">
      <main className="max-w-[900px] mx-auto px-6 flex flex-col gap-[22px] pb-10">
        <div className="pt-2">
          <p className="eyebrow">Comunidad</p>
          <h1 className="font-display text-[40px] font-medium text-cocoa mt-1" style={{ letterSpacing: '-0.02em' }}>
            Contactos
          </h1>
        </div>

        <div className="stagger flex flex-col gap-[16px]">
          {CONTACTS.map((c) => (
            <div
              key={c.title}
              className="group glass glass-hover p-[26px] relative overflow-hidden"
            >
              <div
                className="absolute top-0 left-0 w-1 h-full opacity-40 group-hover:opacity-100 transition-opacity duration-500"
                style={{ background: c.color }}
              />

              <div className="flex items-start gap-4 mb-5">
                <div
                  className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
                  style={{ background: c.color }}
                >
                  <Icon name={c.icon as any} size={16} className="text-cream" />
                </div>
                <div className="min-w-0">
                  <span className="eyebrow">{c.title}</span>
                  <h2 className="font-display text-[24px] font-medium text-cocoa mt-0.5" style={{ letterSpacing: '-0.02em' }}>
                    {c.subtitle}
                  </h2>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {c.details.map((d) => (
                  <a
                    key={d.label}
                    href={d.href}
                    className="flex items-center gap-3 px-4 py-3 rounded-xl border border-cocoa/6 hover:border-cocoa/12 bg-cream/30 hover:bg-cream/60 transition-all duration-200 group/link no-underline"
                  >
                    <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 opacity-30" style={{ background: c.color }}>
                      <Icon name={(d.icon || 'info') as any} size={12} className="text-cream" />
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-cocoa/30 mb-0.5">{d.label}</span>
                      <span className="block text-[13px] font-medium text-cocoa/80 font-num group-hover/link:text-cocoa transition-colors truncate">
                        {d.value}
                      </span>
                    </div>
                  </a>
                ))}
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
