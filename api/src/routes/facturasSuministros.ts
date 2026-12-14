import { Router, Request, Response } from 'express';
import { query } from '../db';
import { authMiddleware } from '../middleware/auth';
import { logger } from '../lib/logger';
import { getPDFStream } from '../lib/googleDrive';
import {
  clientFromRequest,
  facturasSuministrosDescargasTotal,
} from '../lib/metrics';

const router = Router();

// Columnas del listado y del detalle. El nombre y el color de la línea vienen
// del JOIN con `lineas_suministro` para que el dashboard pinte la tarjeta.
//
// Las columnas DATE se devuelven como texto (`YYYY-MM-DD`): si se serializan
// como `Date`, `res.json` las convierte a ISO en UTC y el día se desplaza en
// zonas horarias distintas de UTC (mismo criterio que `juntas.ts` y
// `electricidad.ts`). El cliente ya espera el día tal cual.
const CAMPOS_FACTURA = `
  f.id,
  f.tipo,
  f.proveedor,
  f.linea_id,
  l.nombre AS linea_nombre,
  l.color AS linea_color,
  f.numero_factura,
  f.referencia,
  f.periodo_inicio::text,
  f.periodo_fin::text,
  f.fecha_emision::text,
  f.importe,
  f.moneda,
  f.consumo,
  f.unidad_consumo,
  f.estado,
  f.motivo_estado,
  f.clase_factura,
  f.nombre_archivo,
  (f.drive_file_id IS NOT NULL) AS tiene_pdf,
  f.created_at,
  f.updated_at
`;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIPOS = ['electricidad', 'internet', 'agua'] as const;
const ESTADOS = ['procesada', 'revisar', 'error'] as const;

/** Primer valor textual de un query param (Express puede dar arrays). */
function textoQuery(valor: unknown): string | undefined {
  if (typeof valor === 'string') return valor || undefined;
  if (Array.isArray(valor)) return textoQuery(valor[0]);
  return undefined;
}

/** Escapa el nombre del archivo para caber en `Content-Disposition`. */
function nombreDescarga(nombre: unknown): string {
  const limpio = String(nombre ?? '')
    .replace(/[\r\n"]/g, '')
    .trim();
  return limpio || 'factura-suministro.pdf';
}

/** `true` si `valor` es uno de los valores admitidos por la columna. */
function esValorDe<T extends string>(
  valor: string,
  admitidos: readonly T[],
): valor is T {
  return (admitidos as readonly string[]).includes(valor);
}

router.get(
  '/facturas-suministros',
  authMiddleware,
  async (req: Request, res: Response) => {
    try {
      const tipo = textoQuery(req.query.tipo);
      const linea = textoQuery(req.query.linea);
      const desde = textoQuery(req.query.desde);
      const hasta = textoQuery(req.query.hasta);
      const estado = textoQuery(req.query.estado);

      for (const [nombre, fecha] of [
        ['desde', desde],
        ['hasta', hasta],
      ] as const) {
        if (fecha && !FECHA_RE.test(fecha)) {
          res.status(400).json({ error: `El parámetro ${nombre} debe ser YYYY-MM-DD` });
          return;
        }
      }

      if (tipo && !esValorDe(tipo, TIPOS)) {
        res.status(400).json({ error: `El parámetro tipo debe ser: ${TIPOS.join(', ')}` });
        return;
      }
      if (estado && !esValorDe(estado, ESTADOS)) {
        res.status(400).json({ error: `El parámetro estado debe ser: ${ESTADOS.join(', ')}` });
        return;
      }

      const condiciones: string[] = [];
      const params: unknown[] = [];

      if (tipo) {
        params.push(tipo);
        condiciones.push(`f.tipo = $${params.length}`);
      }
      if (linea) {
        const lineaId = Number(linea);
        if (!Number.isInteger(lineaId) || lineaId <= 0) {
          res.status(400).json({ error: 'El parámetro linea debe ser un id numérico' });
          return;
        }
        params.push(lineaId);
        condiciones.push(`f.linea_id = $${params.length}`);
      }
      if (desde) {
        params.push(desde);
        condiciones.push(`f.periodo_inicio >= $${params.length}`);
      }
      if (hasta) {
        params.push(hasta);
        condiciones.push(`f.periodo_inicio <= $${params.length}`);
      }
      if (estado) {
        params.push(estado);
        condiciones.push(`f.estado = $${params.length}`);
      }

      const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';

      const result = await query(
        `SELECT ${CAMPOS_FACTURA}
         FROM facturas_suministro f
         LEFT JOIN lineas_suministro l ON l.id = f.linea_id
         ${where}
         ORDER BY f.periodo_inicio DESC NULLS LAST, f.created_at DESC`,
        params
      );

      res.json(result.rows);
    } catch (err) {
      logger.error(err, 'Facturas suministros list error');
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  }
);

// Declarado antes de `/:id` para que `resumen` no se interprete como un id.
router.get(
  '/facturas-suministros/resumen',
  authMiddleware,
  async (req: Request, res: Response) => {
    try {
      const tipo = textoQuery(req.query.tipo) ?? '';
      if (!tipo) {
        res.status(400).json({ error: 'El parámetro tipo es obligatorio' });
        return;
      }
      if (!esValorDe(tipo, TIPOS)) {
        res.status(400).json({ error: `El parámetro tipo debe ser: ${TIPOS.join(', ')}` });
        return;
      }

      const result = await query(
        `SELECT to_char(date_trunc('month', periodo_inicio), 'YYYY-MM') AS mes,
                linea_id,
                SUM(importe) AS importe,
                SUM(consumo) AS consumo
         FROM facturas_suministro
         WHERE tipo = $1
         GROUP BY 1, 2
         ORDER BY 1`,
        [tipo]
      );

      res.json(result.rows);
    } catch (err) {
      logger.error(err, 'Facturas suministros resumen error');
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  }
);

router.get(
  '/facturas-suministros/:id',
  authMiddleware,
  async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id ?? '');
      if (!UUID_RE.test(id)) {
        res.status(404).json({ error: 'Factura no encontrada' });
        return;
      }

      const result = await query(
        `SELECT ${CAMPOS_FACTURA}, f.datos
         FROM facturas_suministro f
         LEFT JOIN lineas_suministro l ON l.id = f.linea_id
         WHERE f.id = $1`,
        [id]
      );

      if (result.rows.length === 0) {
        res.status(404).json({ error: 'Factura no encontrada' });
        return;
      }

      res.json(result.rows[0]);
    } catch (err) {
      logger.error(err, 'Facturas suministros detail error');
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  }
);

router.get(
  '/facturas-suministros/:id/descargar',
  authMiddleware,
  async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id ?? '');
      if (!UUID_RE.test(id)) {
        res.status(404).json({ error: 'Factura no encontrada' });
        return;
      }

      const result = await query(
        'SELECT drive_file_id, nombre_archivo FROM facturas_suministro WHERE id = $1',
        [id]
      );

      if (result.rows.length === 0) {
        res.status(404).json({ error: 'Factura no encontrada' });
        return;
      }

      const factura = result.rows[0];
      if (!factura.drive_file_id) {
        res.status(404).json({ error: 'Esta factura no tiene archivo adjunto' });
        return;
      }

      // El stream se obtiene ANTES de tocar las cabeceras: si Drive falla, la
      // respuesta sigue siendo un JSON de error y no un PDF corrupto.
      const stream = await getPDFStream(factura.drive_file_id);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${nombreDescarga(factura.nombre_archivo)}"`
      );
      res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');

      // Solo cuenta como descarga si el PDF se ha podido abrir.
      facturasSuministrosDescargasTotal.inc({ client: clientFromRequest(req) });

      // Un fallo a mitad de transferencia (Drive cierra la conexión, timeout…)
      // sin listener de `error` tumbaría el proceso. Se destruye la respuesta
      // (el 200 ya está enviado) para cortar la descarga en el cliente.
      stream.on('error', (err: Error) => {
        logger.error(
          { err, facturaId: id },
          'Error al transmitir el PDF de una factura de suministros'
        );
        res.destroy();
      });

      stream.pipe(res);
    } catch (err) {
      logger.error(err, 'Download factura suministro PDF error');
      if (!res.headersSent) {
        res.status(500).json({ error: 'Error al descargar el archivo' });
      }
    }
  }
);

export default router;
