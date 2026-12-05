import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { apiFetch } from '../api/client';
import { sanitizeDocsPath } from '../lib/docs';

const DOCS_URL = import.meta.env.VITE_DOCS_URL || 'https://docs.edificioelite.com';

export default function DocsRedirectPage() {
  const location = useLocation();
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const next = sanitizeDocsPath(new URLSearchParams(location.search).get('next'));

    apiFetch<{ token: string }>('/docs/token', { method: 'POST' })
      .then(({ token }) => {
        if (cancelled) return;
        window.location.replace(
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
    <div className="min-h-screen flex items-center justify-center bg-cream p-4">
      <div className="text-center">
        {error ? (
          <>
            <p className="text-rise text-sm mb-3" role="alert">
              {error}
            </p>
            <Link to="/inicio" className="text-accent text-sm hover:underline">
              Volver al inicio
            </Link>
          </>
        ) : (
          <div className="text-cocoa/40 text-sm">Abriendo documentación...</div>
        )}
      </div>
    </div>
  );
}
