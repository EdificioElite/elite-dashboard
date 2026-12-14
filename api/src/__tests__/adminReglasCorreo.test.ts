import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import adminReglasRoutes from '../routes/adminReglasCorreo';
import { signToken } from '../lib/jwt';

vi.mock('../db', () => ({ query: vi.fn(), pool: {} }));
vi.mock('../lib/auditoria', () => ({
  registrarAuditoria: vi.fn(),
  diffCampos: vi.fn(() => ({ before: {}, after: {}, changed: [] })),
}));

// `adminReglasCorreo` solo valida nombres de parser: no debe arrastrar
// `pdf-parse` (ni `@napi-rs/canvas`) al cargarse. El mock solo se evalúa si
// alguna dependencia del módulo importa el paquete.
const pdfParseImportado = vi.hoisted(() => ({ valor: false }));
vi.mock('pdf-parse', () => {
  pdfParseImportado.valor = true;
  return { PDFParse: class {} };
});

import { query } from '../db';
import { registrarAuditoria } from '../lib/auditoria';
import { adminReglasTotal } from '../lib/metrics';

const mockQuery = query as ReturnType<typeof vi.fn>;
const registrarAuditoriaMock = registrarAuditoria as ReturnType<typeof vi.fn>;

const app = () => {
  const a = express();
  a.use(express.json());
  a.use('/api', adminReglasRoutes);
  return a;
};

const tokenAdmin = signToken({ userId: 1, vecinoPiso: '1A', email: 'admin@elite.com', role: 'admin' });
const tokenDirectiva = signToken({ userId: 3, vecinoPiso: '3A', email: 'directiva@elite.com', role: 'directiva' });
const tokenUsuario = signToken({ userId: 2, vecinoPiso: '2A', email: 'usuario@elite.com', role: 'usuario' });

function reglaExistente(over: Record<string, unknown> = {}) {
  return {
    id: 1,
    nombre: 'Internet Excom',
    activa: true,
    tipo: 'internet',
    proveedor: 'excom',
    remitente: 'excom',
    asunto: 'factura',
    carpeta_imap: null,
    modo: 'enlace',
    adjunto_patron: null,
    enlace_selector: 'a',
    parser: 'excom-internet',
    prioridad: 20,
    ultima_sincronizacion: null,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...over,
  };
}

async function contadorReglas(): Promise<Record<string, number>> {
  const { values } = await adminReglasTotal.get();
  return Object.fromEntries(
    values.map((valor) => [String(valor.labels.action), valor.value]),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  registrarAuditoriaMock.mockResolvedValue(undefined);
});

describe('carga del módulo', () => {
  it('no importa pdf-parse al cargar la ruta', () => {
    expect(pdfParseImportado.valor).toBe(false);
  });
});

it('rechaza a un usuario normal', async () => {
  const res = await request(app()).post('/api/admin/reglas-correo').set('Authorization', `Bearer ${tokenUsuario}`).send({});
  expect(res.status).toBe(403);
});

it('valida el modo y el parser', async () => {
  const res = await request(app()).post('/api/admin/reglas-correo').set('Authorization', `Bearer ${tokenAdmin}`)
    .send({ nombre: 'X', tipo: 'internet', proveedor: 'x', modo: 'otro', parser: 'no-existe' });
  expect(res.status).toBe(400);
});

it('crea una regla válida y audita', async () => {
  mockQuery.mockResolvedValueOnce({ rows: [{ id: 9 }] });
  const res = await request(app()).post('/api/admin/reglas-correo').set('Authorization', `Bearer ${tokenAdmin}`)
    .send({ nombre: 'Excom', tipo: 'internet', proveedor: 'excom', remitente: 'excom', asunto: 'factura', modo: 'enlace', enlaceSelector: 'a', parser: 'excom-internet', prioridad: 20 });
  expect(res.status).toBe(201);
  expect(registrarAuditoria).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'regla.crear' }));
});

it('rechaza a directiva en la escritura', async () => {
  const res = await request(app())
    .post('/api/admin/reglas-correo')
    .set('Authorization', `Bearer ${tokenDirectiva}`)
    .send({ nombre: 'X', tipo: 'internet', proveedor: 'x', modo: 'adjunto', parser: 'excom-internet' });

  expect(res.status).toBe(403);
  expect(mockQuery).not.toHaveBeenCalled();
});

// --- Cobertura añadida ---

describe('GET /api/admin/reglas-correo', () => {
  it('exige token', async () => {
    const res = await request(app()).get('/api/admin/reglas-correo');
    expect(res.status).toBe(401);
  });

  it('lista las reglas para directiva ordenadas por prioridad', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [reglaExistente()] });
    const res = await request(app())
      .get('/api/admin/reglas-correo')
      .set('Authorization', `Bearer ${tokenDirectiva}`);

    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ id: 1, nombre: 'Internet Excom', prioridad: 20 });
    const sql = String(mockQuery.mock.calls[0][0]);
    expect(sql).toContain('FROM reglas_correo');
    expect(sql).toContain('ORDER BY prioridad');
  });

  it('rechaza a un usuario normal', async () => {
    const res = await request(app())
      .get('/api/admin/reglas-correo')
      .set('Authorization', `Bearer ${tokenUsuario}`);

    expect(res.status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('POST /api/admin/reglas-correo', () => {
  it('rechaza un tipo de suministro desconocido', async () => {
    const res = await request(app())
      .post('/api/admin/reglas-correo')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ nombre: 'X', tipo: 'gas', proveedor: 'x', modo: 'adjunto', parser: 'excom-internet' });

    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('rechaza un remitente que no compila como regex', async () => {
    const res = await request(app())
      .post('/api/admin/reglas-correo')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ nombre: 'X', tipo: 'internet', proveedor: 'x', remitente: '([', modo: 'adjunto', parser: 'excom-internet' });

    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('rechaza un adjuntoPatron que no compila como regex', async () => {
    const res = await request(app())
      .post('/api/admin/reglas-correo')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ nombre: 'X', tipo: 'internet', proveedor: 'x', modo: 'adjunto', adjuntoPatron: '([', parser: 'excom-internet' });

    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('rechaza el modo enlace sin selector', async () => {
    const res = await request(app())
      .post('/api/admin/reglas-correo')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ nombre: 'X', tipo: 'internet', proveedor: 'x', modo: 'enlace', enlaceSelector: '   ', parser: 'excom-internet' });

    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('crea con los valores por defecto y cuenta la acción', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 10, activa: true, prioridad: 100 }] });
    const antes = await contadorReglas();

    const res = await request(app())
      .post('/api/admin/reglas-correo')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ nombre: 'Nueva', tipo: 'agua', proveedor: 'canal', modo: 'adjunto', parser: 'excom-internet' });

    expect(res.status).toBe(201);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(String(sql)).toContain('INSERT INTO reglas_correo');
    // nombre, activa, tipo, proveedor, remitente, asunto, carpeta_imap, modo,
    // adjunto_patron, enlace_selector, parser, prioridad
    expect(params[0]).toBe('Nueva');
    expect(params[1]).toBe(true);
    expect(params[8]).toBe(null);
    expect(params[11]).toBe(100);
    expect((await contadorReglas()).crear).toBe((antes.crear ?? 0) + 1);
  });

  it('devuelve 409 si el nombre ya existe', async () => {
    const error = Object.assign(new Error('duplicado'), { code: '23505' });
    mockQuery.mockRejectedValueOnce(error);

    const res = await request(app())
      .post('/api/admin/reglas-correo')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ nombre: 'Internet Excom', tipo: 'internet', proveedor: 'excom', modo: 'enlace', enlaceSelector: 'a', parser: 'excom-internet' });

    expect(res.status).toBe(409);
  });
});

describe('PUT /api/admin/reglas-correo/:id', () => {
  it('edita una regla, la audita y cuenta la acción', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [reglaExistente()] })
      .mockResolvedValueOnce({ rows: [reglaExistente({ activa: false })] });
    const antes = await contadorReglas();

    const res = await request(app())
      .put('/api/admin/reglas-correo/1')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ activa: false });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: 1, activa: false });
    expect(String(mockQuery.mock.calls[1][0])).toContain('UPDATE reglas_correo');
    expect(registrarAuditoria).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'regla.editar', entityType: 'regla', entityId: '1' }),
    );
    expect((await contadorReglas()).editar).toBe((antes.editar ?? 0) + 1);
  });

  it('edita una regla sembrada cuyo parser aún no está registrado', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [reglaExistente({ parser: 'iberdrola-electricidad' })] })
      .mockResolvedValueOnce({ rows: [reglaExistente({ parser: 'iberdrola-electricidad', activa: false })] });

    const res = await request(app())
      .put('/api/admin/reglas-correo/1')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ activa: false });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ activa: false });
  });

  it('devuelve 404 si la regla no existe', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app())
      .put('/api/admin/reglas-correo/99')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ activa: false });

    expect(res.status).toBe(404);
  });

  it('devuelve 404 con un id que no es numérico sin consultar la base', async () => {
    const res = await request(app())
      .put('/api/admin/reglas-correo/abc')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ activa: false });

    expect(res.status).toBe(404);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('rechaza dejar en modo enlace una regla sin selector', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [reglaExistente()] });

    const res = await request(app())
      .put('/api/admin/reglas-correo/1')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ enlaceSelector: null });

    expect(res.status).toBe(400);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('rechaza cambiar el modo a enlace sin selector', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [reglaExistente({ modo: 'adjunto', enlace_selector: null })] });

    const res = await request(app())
      .put('/api/admin/reglas-correo/1')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ modo: 'enlace' });

    expect(res.status).toBe(400);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('permite desactivar una regla sembrada en modo enlace sin selector', async () => {
    // Fila con la forma que dejó la migración 015: modo enlace y selector NULL.
    mockQuery
      .mockResolvedValueOnce({ rows: [reglaExistente({ enlace_selector: null })] })
      .mockResolvedValueOnce({ rows: [reglaExistente({ enlace_selector: null, activa: false })] });

    const res = await request(app())
      .put('/api/admin/reglas-correo/1')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ activa: false });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ activa: false });
    expect(String(mockQuery.mock.calls[1][0])).toContain('UPDATE reglas_correo');
  });

  it('rechaza un parser inexistente', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [reglaExistente()] });

    const res = await request(app())
      .put('/api/admin/reglas-correo/1')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ parser: 'no-existe' });

    expect(res.status).toBe(400);
  });

  it('rechaza a un usuario normal', async () => {
    const res = await request(app())
      .put('/api/admin/reglas-correo/1')
      .set('Authorization', `Bearer ${tokenUsuario}`)
      .send({ activa: false });

    expect(res.status).toBe(403);
  });

  it('rechaza a directiva en la escritura', async () => {
    const res = await request(app())
      .put('/api/admin/reglas-correo/1')
      .set('Authorization', `Bearer ${tokenDirectiva}`)
      .send({ activa: false });

    expect(res.status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/admin/reglas-correo/:id', () => {
  it('borra una regla, la audita y cuenta la acción', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [reglaExistente()] });
    const antes = await contadorReglas();

    const res = await request(app())
      .delete('/api/admin/reglas-correo/1')
      .set('Authorization', `Bearer ${tokenAdmin}`);

    expect(res.status).toBe(200);
    expect(registrarAuditoria).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'regla.borrar', entityType: 'regla', entityId: '1' }),
    );
    expect((await contadorReglas()).borrar).toBe((antes.borrar ?? 0) + 1);
  });

  it('devuelve 404 si la regla no existe', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app())
      .delete('/api/admin/reglas-correo/99')
      .set('Authorization', `Bearer ${tokenAdmin}`);

    expect(res.status).toBe(404);
  });

  it('rechaza a directiva en la escritura', async () => {
    const res = await request(app())
      .delete('/api/admin/reglas-correo/1')
      .set('Authorization', `Bearer ${tokenDirectiva}`);

    expect(res.status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('GET /api/admin/lineas-suministro', () => {
  it('lista las líneas para directiva', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 1, tipo: 'internet', referencia: '', nombre: 'Internet', carpeta_drive: 'Internet', color: null, activa: true }],
    });

    const res = await request(app())
      .get('/api/admin/lineas-suministro')
      .set('Authorization', `Bearer ${tokenDirectiva}`);

    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ id: 1, nombre: 'Internet' });
    expect(String(mockQuery.mock.calls[0][0])).toContain('FROM lineas_suministro');
  });

  it('rechaza a un usuario normal', async () => {
    const res = await request(app())
      .get('/api/admin/lineas-suministro')
      .set('Authorization', `Bearer ${tokenUsuario}`);

    expect(res.status).toBe(403);
  });
});

describe('PUT /api/admin/lineas-suministro/:id', () => {
  it('actualiza nombre, color y carpeta y audita', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 1, tipo: 'internet', referencia: '', nombre: 'Fibra', carpeta_drive: 'Internet/Fibra', color: '#4A5F7A', activa: true }],
    });

    const res = await request(app())
      .put('/api/admin/lineas-suministro/1')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ nombre: 'Fibra', color: '#4A5F7A', carpeta_drive: 'Internet/Fibra' });

    expect(res.status).toBe(200);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(String(sql)).toContain('UPDATE lineas_suministro');
    expect(params).toEqual(['Fibra', '#4A5F7A', 'Internet/Fibra', 1]);
    expect(registrarAuditoria).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'linea.editar', entityType: 'linea', entityId: '1' }),
    );
  });

  it('exige al menos un campo editable', async () => {
    const res = await request(app())
      .put('/api/admin/lineas-suministro/1')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ tipo: 'agua' });

    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('rechaza un color que no es hex', async () => {
    const res = await request(app())
      .put('/api/admin/lineas-suministro/1')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ color: 'azul' });

    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('devuelve 404 si la línea no existe', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app())
      .put('/api/admin/lineas-suministro/99')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ nombre: 'X' });

    expect(res.status).toBe(404);
  });
});
