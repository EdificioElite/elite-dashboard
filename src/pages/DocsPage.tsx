import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { apiFetch } from '../api/client';
import { sanitizeDocsPath } from '../lib/docs';
import Header from '../components/Header';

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
      {/* La misma barra que el resto de la app. En móvil se oculta: la
          documentación lleva una sola barra, la suya, con el logo de la app. */}
      <div className="hidden shrink-0 lg:block">
        <Header />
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
