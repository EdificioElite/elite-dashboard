import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { apiFetch } from '../api/client';
import { sanitizeDocsPath } from '../lib/docs';
import Icon from '../components/Icon';

const DOCS_URL = import.meta.env.VITE_DOCS_URL || 'https://docs.edificioelite.com';

export default function DocsPage() {
  const location = useLocation();
  const [src, setSrc] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setSrc('');
    setError('');
    const next = sanitizeDocsPath(new URLSearchParams(location.search).get('next'));

    apiFetch<{ token: string }>('/docs/token', { method: 'POST' })
      .then(({ token }) => {
        if (cancelled) return;
        setSrc(
          `${DOCS_URL}/_auth?t=${encodeURIComponent(token)}&next=${encodeURIComponent(next)}`,
        );
      })
      .catch(() => {
        if (!cancelled) setError('No se pudo abrir la documentación.');
      });

    return () => {
      cancelled = true;
    };
  }, [location.search]);

  return (
    <div className="flex h-[100dvh] flex-col bg-cream">
      <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-cocoa/10 px-2">
        <Link
          to="/inicio"
          aria-label="Volver al dashboard"
          className="flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-[13px] font-medium text-cocoa/70 transition-colors hover:bg-cocoa/5 hover:text-cocoa"
        >
          <Icon name="chevronLeft" size={16} />
          Volver
        </Link>
        <span className="eyebrow">Documentación</span>
        <a
          href={DOCS_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Abrir fuera"
          className="flex min-h-[44px] items-center rounded-lg px-2 text-[13px] font-medium text-cocoa/50 transition-colors hover:bg-cocoa/5 hover:text-cocoa"
        >
          Abrir
        </a>
      </div>
      {error ? (
        <div className="flex flex-1 items-center justify-center p-4">
          <div className="text-center">
            <p className="text-rise text-sm mb-3" role="alert">
              {error}
            </p>
            <Link to="/inicio" className="text-accent text-sm hover:underline">
              Volver al inicio
            </Link>
          </div>
        </div>
      ) : src ? (
        <iframe title="Documentación" src={src} className="w-full flex-1 border-0" />
      ) : (
        <div className="flex flex-1 items-center justify-center text-sm text-cocoa/40">
          Abriendo documentación...
        </div>
      )}
    </div>
  );
}
