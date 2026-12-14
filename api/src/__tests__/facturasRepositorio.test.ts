import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db', () => ({ query: vi.fn() }));
import { query } from '../db';
import { cargarReglas, upsertFactura, existeEmail } from '../lib/facturas/repositorio';
import {
  actualizarSincronizacion,
  cargarLineas,
  marcarEmail,
  obtenerDriveFileId,
} from '../lib/facturas/repositorio';

const mockQuery = query as ReturnType<typeof vi.fn>;

describe('repositorio de facturas', () => {
  beforeEach(() => vi.resetAllMocks());

  it('carga reglas activas ordenadas por prioridad', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 1, nombre: 'A' }] });
    const reglas = await cargarReglas();
    expect(reglas).toHaveLength(1);
    expect(mockQuery.mock.calls[0][0]).toContain('FROM reglas_correo');
    expect(mockQuery.mock.calls[0][0]).toContain('ORDER BY prioridad');
  });

  it('hace upsert por clave', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await upsertFactura({
      clave: 'internet:2026-12', tipo: 'internet', proveedor: 'excom',
      lineaId: 5, numeroFactura: null, referencia: null,
      periodoInicio: '2026-12-01', periodoFin: '2026-12-31', fechaEmision: null,
      importe: 59.9, moneda: 'EUR', consumo: null, unidadConsumo: null,
      driveFileId: 'pdf-1', nombreArchivo: '2026-12.pdf',
      emailMessageId: '<a@b>', estado: 'procesada', motivoEstado: null,
      claseFactura: 'consumo', datos: {},
    });
    expect(mockQuery.mock.calls[0][0]).toContain('ON CONFLICT (clave) DO UPDATE');
  });

  it('detecta un correo ya procesado', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ existe: true }] });
    expect(await existeEmail('<a@b>')).toBe(true);
  });
});

describe('cargarReglas', () => {
  beforeEach(() => vi.resetAllMocks());

  it('traduce las columnas a camelCase', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{
        id: 1, nombre: 'Internet Excom', activa: true, tipo: 'internet',
        proveedor: 'excom', remitente: 'excom', asunto: 'factura',
        carpeta_imap: null, modo: 'enlace', adjunto_patron: null,
        enlace_selector: null, parser: 'excom-internet', prioridad: 20,
        ultima_sincronizacion: null,
      }],
    });

    expect(await cargarReglas()).toEqual([{
      id: 1, nombre: 'Internet Excom', activa: true, tipo: 'internet',
      proveedor: 'excom', remitente: 'excom', asunto: 'factura',
      carpetaImap: null, modo: 'enlace', adjuntoPatron: null,
      enlaceSelector: null, parser: 'excom-internet', prioridad: 20,
      ultimaSincronizacion: null,
    }]);
  });

  it('filtra por activas', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await cargarReglas();
    expect(mockQuery.mock.calls[0][0]).toContain('WHERE activa = TRUE');
  });
});

describe('cargarLineas', () => {
  beforeEach(() => vi.resetAllMocks());

  it('devuelve las líneas en camelCase', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{
        id: 5, tipo: 'internet', referencia: '', nombre: 'Internet',
        carpeta_drive: 'Internet', color: '#4A5F7A', activa: true,
      }],
    });

    const lineas = await cargarLineas();

    expect(mockQuery.mock.calls[0][0]).toContain('FROM lineas_suministro');
    expect(lineas).toEqual([{
      id: 5, tipo: 'internet', referencia: '', nombre: 'Internet',
      carpetaDrive: 'Internet', color: '#4A5F7A', activa: true,
    }]);
  });
});

describe('existeEmail', () => {
  beforeEach(() => vi.resetAllMocks());

  it('consulta por message_id y devuelve false si no existe', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ existe: false }] });

    expect(await existeEmail('<c@d>')).toBe(false);
    expect(mockQuery.mock.calls[0][0]).toContain('FROM emails_procesados');
    expect(mockQuery.mock.calls[0][1]).toEqual(['<c@d>']);
  });

  it('devuelve false si no hay filas', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await existeEmail('<c@d>')).toBe(false);
  });

  it('trata procesado e ignorado como estados terminales', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ existe: true }] });

    expect(await existeEmail('<a@b>')).toBe(true);
    const sql = mockQuery.mock.calls[0][0];
    expect(sql).toContain("estado IN ('procesado', 'ignorado')");
  });

  it('reintenta un error con menos de 3 intentos', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ existe: false }] });

    expect(await existeEmail('<a@b>')).toBe(false);
    const sql = mockQuery.mock.calls[0][0];
    expect(sql).toContain("estado = 'error' AND intentos >= 3");
  });

  it('deja de reintentar un error que ya agotó los 3 intentos', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ existe: true }] });

    expect(await existeEmail('<a@b>')).toBe(true);
    expect(mockQuery.mock.calls[0][0]).toContain('intentos >= 3');
  });
});

describe('obtenerDriveFileId', () => {
  beforeEach(() => vi.resetAllMocks());

  it('devuelve el PDF ya archivado para la clave', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ drive_file_id: 'pdf-1' }] });

    expect(await obtenerDriveFileId('internet:2026-12')).toBe('pdf-1');
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('drive_file_id');
    expect(sql).toContain('FROM facturas_suministro');
    expect(params).toEqual(['internet:2026-12']);
  });

  it('devuelve null si la factura no existe o no tiene PDF', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await obtenerDriveFileId('internet:2026-12')).toBeNull();

    mockQuery.mockResolvedValueOnce({ rows: [{ drive_file_id: null }] });
    expect(await obtenerDriveFileId('internet:2026-12')).toBeNull();
  });
});

describe('upsertFactura', () => {
  beforeEach(() => vi.resetAllMocks());

  it('no pisa el PDF ya subido ni los campos vacíos', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const fila = {
      clave: 'electricidad:2026-12', tipo: 'electricidad' as const, proveedor: 'iberdrola',
      lineaId: 1, numeroFactura: 'F-1', referencia: '898418392',
      periodoInicio: '2026-12-01', periodoFin: '2026-12-31', fechaEmision: '2026-12-02',
      importe: 42.5, moneda: 'EUR', consumo: 120.5, unidadConsumo: 'kWh' as const,
      driveFileId: null, nombreArchivo: '2026-12.pdf',
      emailMessageId: '<a@b>', estado: 'revisar' as const, motivoEstado: 'importe dudoso',
      claseFactura: 'consumo' as const,
      datos: { confianza: 'media' },
    };

    await upsertFactura(fila);

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('INSERT INTO facturas_suministro');
    expect(sql).toContain('COALESCE(EXCLUDED.drive_file_id, facturas_suministro.drive_file_id)');
    expect(sql).toContain('updated_at = NOW()');
    expect(params).toEqual([
      'electricidad:2026-12', 'electricidad', 'iberdrola', 1, 'F-1', '898418392',
      '2026-12-01', '2026-12-31', '2026-12-02', 42.5, 'EUR', 120.5, 'kWh',
      null, '2026-12.pdf', '<a@b>', 'revisar', 'importe dudoso', JSON.stringify({ confianza: 'media' }),
      'consumo',
    ]);
  });
});

describe('marcarEmail', () => {
  beforeEach(() => vi.resetAllMocks());

  it('inserta o actualiza e incrementa los intentos', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const fecha = new Date('2026-12-13T08:00:00.000Z');

    await marcarEmail({
      messageId: '<a@b>', reglaId: 2, fechaCorreo: fecha, remitente: 'facturas@excom.es',
      asunto: 'Tu factura', estado: 'error', motivo: 'parser no reconoce el PDF',
    });

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('INSERT INTO emails_procesados');
    expect(sql).toContain('ON CONFLICT (message_id) DO UPDATE');
    expect(sql).toContain('intentos = emails_procesados.intentos + 1');
    // Un reintento sin metadatos no debe borrar los del primer registro.
    expect(sql).not.toContain('remitente = EXCLUDED.remitente');
    expect(params).toEqual([
      '<a@b>', 2, fecha, 'facturas@excom.es', 'Tu factura', 'error', 'parser no reconoce el PDF',
    ]);
  });

  it('rellena con null los campos que el pipeline no conoce', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    await marcarEmail({ messageId: '<e@f>', reglaId: 1, estado: 'procesado' });

    expect(mockQuery.mock.calls[0][1]).toEqual([
      '<e@f>', 1, null, null, null, 'procesado', null,
    ]);
  });
});

describe('actualizarSincronizacion', () => {
  beforeEach(() => vi.resetAllMocks());

  it('actualiza la fecha de la regla', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const fecha = new Date('2026-12-13T08:00:00.000Z');

    await actualizarSincronizacion(3, fecha);

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('UPDATE reglas_correo SET ultima_sincronizacion = $2 WHERE id = $1');
    expect(params).toEqual([3, fecha]);
  });
});
