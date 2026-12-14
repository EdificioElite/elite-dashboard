import { Router, Request, Response } from 'express';
import { query } from '../db';
import { authMiddleware } from '../middleware/auth';
import { requireRole, requireAdmin } from '../middleware/roles';
import { logger } from '../lib/logger';
import { PARSER_NAMES } from '../lib/facturas/parsers/nombres';
import { adminReglasTotal } from '../lib/metrics';
import { registrarAuditoria, diffCampos } from '../lib/auditoria';
import type { ModoExtraccion, TipoSuministro } from '../lib/facturas/tipos';

const router = Router();

const TIPOS: TipoSuministro[] = ['electricidad', 'internet', 'agua'];
const MODOS: ModoExtraccion[] = ['adjunto', 'enlace'];
// Solo los nombres: cargar el registro de parsers arrastraría `pdf-parse` y
// `@napi-rs/canvas` en el arranque de la API, que no los necesita para validar.
const PARSER_VALIDOS = new Set<string>(PARSER_NAMES);

// Columnas editables, en el orden en que viajan como parámetros. La fila de
// respuesta es la de `reglas_correo` tal cual (snake_case), como en el resto
// de endpoints de administración.
const CAMPOS_REGLA = [
  'nombre',
  'activa',
  'tipo',
  'proveedor',
  'remitente',
  'asunto',
  'carpeta_imap',
  'modo',
  'adjunto_patron',
  'enlace_selector',
  'parser',
  'prioridad',
] as const;

const CAMPOS_LINEA = ['nombre', 'color', 'carpeta_drive'] as const;

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

interface ValoresRegla {
  nombre: string;
  activa: boolean;
  tipo: TipoSuministro;
  proveedor: string;
  remitente: string | null;
  asunto: string | null;
  carpeta_imap: string | null;
  modo: ModoExtraccion;
  adjunto_patron: string | null;
  enlace_selector: string | null;
  parser: string;
  prioridad: number;
}

/**
 * Lee un campo admitiendo el nombre SQL (`enlace_selector`) y su alias en
 * camelCase (`enlaceSelector`), que es lo que manda el formulario web.
 */
function leer(body: Record<string, unknown>, snake: string, camel?: string): unknown {
  if (body[snake] !== undefined) return body[snake];
  if (camel && body[camel] !== undefined) return body[camel];
  return undefined;
}

/**
 * Valor del parche o, si el campo no viene, el que ya tenía la fila. A
 * diferencia de `??`, un `null` explícito sirve para vaciar el campo.
 */
function fusionar(
  body: Record<string, unknown>,
  snake: string,
  camel: string | undefined,
  actual: unknown
): unknown {
  const valor = leer(body, snake, camel);
  return valor === undefined ? actual : valor;
}

function compilaRegex(patron: unknown): boolean {
  try {
    new RegExp(String(patron));
    return true;
  } catch {
    return false;
  }
}

/** Texto opcional: recorta, y convierte vacío en `null`. */
function textoOpcional(valor: unknown): string | null {
  if (valor === null || valor === undefined) return null;
  const texto = String(valor).trim();
  return texto === '' ? null : texto;
}

function validarRegla(
  entrada: Record<string, unknown>,
  opciones: { validarParser?: boolean; validarEnlaceSelector?: boolean } = {}
): { valores: ValoresRegla } | { error: string } {
  const nombre = textoOpcional(entrada.nombre);
  if (!nombre) return { error: 'El nombre es obligatorio' };
  if (nombre.length > 80) return { error: 'El nombre no puede superar 80 caracteres' };

  const tipo = entrada.tipo;
  if (typeof tipo !== 'string' || !TIPOS.includes(tipo as TipoSuministro)) {
    return { error: `tipo inválido. Valores permitidos: ${TIPOS.join(', ')}` };
  }

  const modo = entrada.modo;
  if (typeof modo !== 'string' || !MODOS.includes(modo as ModoExtraccion)) {
    return { error: `modo inválido. Valores permitidos: ${MODOS.join(', ')}` };
  }

  const proveedor = textoOpcional(entrada.proveedor);
  if (!proveedor) return { error: 'El proveedor es obligatorio' };
  if (proveedor.length > 40) {
    return { error: 'El proveedor no puede superar 40 caracteres' };
  }

  const parser = textoOpcional(entrada.parser);
  if (!parser) return { error: 'El parser es obligatorio' };
  if (parser.length > 40) return { error: 'El parser no puede superar 40 caracteres' };
  // En una edición parcial solo se valida el registro si el cuerpo trae
  // `parser`. Las reglas sembradas pueden apuntar a parsers que aún no están
  // desplegados (Task 15); eso no debe impedir activar/desactivar la regla.
  if (opciones.validarParser !== false && !PARSER_VALIDOS.has(parser)) {
    return { error: `El parser "${parser}" no existe` };
  }

  const remitente = textoOpcional(entrada.remitente);
  if (remitente !== null && !compilaRegex(remitente)) {
    return { error: 'El remitente no es una expresión regular válida' };
  }

  const asunto = textoOpcional(entrada.asunto);
  if (asunto !== null && !compilaRegex(asunto)) {
    return { error: 'El asunto no es una expresión regular válida' };
  }

  const adjuntoPatron = textoOpcional(entrada.adjunto_patron);
  if (adjuntoPatron !== null && !compilaRegex(adjuntoPatron)) {
    return { error: 'El patrón de adjunto no es una expresión regular válida' };
  }

  const enlaceSelector = textoOpcional(entrada.enlace_selector);
  // Igual que con `parser`: en una edición parcial solo se valida si el cuerpo
  // toca el selector o el modo. Una regla sembrada sin selector (o una regla
  // antigua) debe poder desactivarse sin reescribir el resto.
  if (opciones.validarEnlaceSelector !== false && modo === 'enlace' && enlaceSelector === null) {
    return { error: 'El selector de enlace es obligatorio en modo enlace' };
  }

  const activa = entrada.activa === undefined ? true : entrada.activa;
  if (typeof activa !== 'boolean') {
    return { error: 'activa debe ser booleano' };
  }

  const prioridadBruta = entrada.prioridad === undefined ? 100 : Number(entrada.prioridad);
  if (!Number.isInteger(prioridadBruta) || prioridadBruta < 0 || prioridadBruta > 32767) {
    return { error: 'prioridad debe ser un entero entre 0 y 32767' };
  }

  return {
    valores: {
      nombre,
      activa,
      tipo: tipo as TipoSuministro,
      proveedor,
      remitente,
      asunto,
      carpeta_imap: textoOpcional(entrada.carpeta_imap),
      modo: modo as ModoExtraccion,
      adjunto_patron: adjuntoPatron,
      enlace_selector: enlaceSelector,
      parser,
      prioridad: prioridadBruta,
    },
  };
}

/** Id entero positivo de la URL, o `null` si no lo es. */
function idDeRuta(valor: unknown): number | null {
  const id = Number(valor);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function esDuplicado(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505';
}

router.get(
  '/admin/reglas-correo',
  authMiddleware,
  requireRole('directiva', 'admin'),
  async (_req: Request, res: Response) => {
    try {
      const result = await query(
        'SELECT * FROM reglas_correo ORDER BY prioridad, id'
      );
      res.json(result.rows);
    } catch (err) {
      logger.error(err, 'Admin reglas list error');
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  }
);

router.post(
  '/admin/reglas-correo',
  authMiddleware,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const entrada = {
        nombre: leer(body, 'nombre'),
        activa: leer(body, 'activa'),
        tipo: leer(body, 'tipo'),
        proveedor: leer(body, 'proveedor'),
        remitente: leer(body, 'remitente'),
        asunto: leer(body, 'asunto'),
        carpeta_imap: leer(body, 'carpeta_imap', 'carpetaImap'),
        modo: leer(body, 'modo'),
        adjunto_patron: leer(body, 'adjunto_patron', 'adjuntoPatron'),
        enlace_selector: leer(body, 'enlace_selector', 'enlaceSelector'),
        parser: leer(body, 'parser'),
        prioridad: leer(body, 'prioridad'),
      };

      const validacion = validarRegla(entrada);
      if ('error' in validacion) {
        res.status(400).json({ error: validacion.error });
        return;
      }

      const v = validacion.valores;
      const result = await query(
        `INSERT INTO reglas_correo
           (${CAMPOS_REGLA.join(', ')})
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING *`,
        CAMPOS_REGLA.map((campo) => v[campo])
      );

      const regla = result.rows[0];
      adminReglasTotal.inc({ action: 'crear' });
      await registrarAuditoria(req, {
        action: 'regla.crear',
        entityType: 'regla',
        entityId: regla?.id ?? null,
        details: { after: regla ?? null },
      });

      res.status(201).json(regla);
    } catch (err) {
      if (esDuplicado(err)) {
        res.status(409).json({ error: 'Ya existe una regla con ese nombre' });
        return;
      }
      logger.error(err, 'Admin crear regla error');
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  }
);

router.put(
  '/admin/reglas-correo/:id',
  authMiddleware,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const id = idDeRuta(req.params.id);
      if (id === null) {
        res.status(404).json({ error: 'Regla no encontrada' });
        return;
      }

      const antes = await query('SELECT * FROM reglas_correo WHERE id = $1', [id]);
      if (antes.rows.length === 0) {
        res.status(404).json({ error: 'Regla no encontrada' });
        return;
      }

      const actual = antes.rows[0] as Record<string, unknown>;
      const body = (req.body ?? {}) as Record<string, unknown>;

      // Edición parcial: se valida la regla resultante, no solo el parche.
      const entrada = {
        nombre: fusionar(body, 'nombre', undefined, actual.nombre),
        activa: fusionar(body, 'activa', undefined, actual.activa),
        tipo: fusionar(body, 'tipo', undefined, actual.tipo),
        proveedor: fusionar(body, 'proveedor', undefined, actual.proveedor),
        remitente: fusionar(body, 'remitente', undefined, actual.remitente),
        asunto: fusionar(body, 'asunto', undefined, actual.asunto),
        carpeta_imap: fusionar(body, 'carpeta_imap', 'carpetaImap', actual.carpeta_imap),
        modo: fusionar(body, 'modo', undefined, actual.modo),
        adjunto_patron: fusionar(body, 'adjunto_patron', 'adjuntoPatron', actual.adjunto_patron),
        enlace_selector: fusionar(body, 'enlace_selector', 'enlaceSelector', actual.enlace_selector),
        parser: fusionar(body, 'parser', undefined, actual.parser),
        prioridad: fusionar(body, 'prioridad', undefined, actual.prioridad),
      };

      const validacion = validarRegla(entrada, {
        validarParser: leer(body, 'parser') !== undefined,
        validarEnlaceSelector:
          leer(body, 'enlace_selector', 'enlaceSelector') !== undefined ||
          leer(body, 'modo') !== undefined,
      });
      if ('error' in validacion) {
        res.status(400).json({ error: validacion.error });
        return;
      }

      const v = validacion.valores;
      const valores = CAMPOS_REGLA.map((campo) => v[campo]);
      const result = await query(
        `UPDATE reglas_correo SET
           ${CAMPOS_REGLA.map((campo, i) => `${campo} = $${i + 1}`).join(', ')},
           updated_at = NOW()
         WHERE id = $${valores.length + 1}
         RETURNING *`,
        [...valores, id]
      );

      const despues = result.rows[0];
      if (!despues) {
        res.status(404).json({ error: 'Regla no encontrada' });
        return;
      }

      adminReglasTotal.inc({ action: 'editar' });
      await registrarAuditoria(req, {
        action: 'regla.editar',
        entityType: 'regla',
        entityId: String(id),
        details: diffCampos(actual, despues, [...CAMPOS_REGLA]),
      });

      res.json(despues);
    } catch (err) {
      if (esDuplicado(err)) {
        res.status(409).json({ error: 'Ya existe una regla con ese nombre' });
        return;
      }
      logger.error(err, 'Admin editar regla error');
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  }
);

router.delete(
  '/admin/reglas-correo/:id',
  authMiddleware,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const id = idDeRuta(req.params.id);
      if (id === null) {
        res.status(404).json({ error: 'Regla no encontrada' });
        return;
      }

      const result = await query(
        'DELETE FROM reglas_correo WHERE id = $1 RETURNING *',
        [id]
      );
      if (result.rows.length === 0) {
        res.status(404).json({ error: 'Regla no encontrada' });
        return;
      }

      const regla = result.rows[0];
      adminReglasTotal.inc({ action: 'borrar' });
      await registrarAuditoria(req, {
        action: 'regla.borrar',
        entityType: 'regla',
        entityId: String(id),
        details: { before: regla },
      });

      res.json(regla);
    } catch (err) {
      logger.error(err, 'Admin borrar regla error');
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  }
);

router.get(
  '/admin/lineas-suministro',
  authMiddleware,
  requireRole('directiva', 'admin'),
  async (_req: Request, res: Response) => {
    try {
      const result = await query('SELECT * FROM lineas_suministro ORDER BY id');
      res.json(result.rows);
    } catch (err) {
      logger.error(err, 'Admin líneas list error');
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  }
);

router.put(
  '/admin/lineas-suministro/:id',
  authMiddleware,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const id = idDeRuta(req.params.id);
      if (id === null) {
        res.status(404).json({ error: 'Línea no encontrada' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const actualizaciones: string[] = [];
      const valores: unknown[] = [];

      for (const campo of CAMPOS_LINEA) {
        const valor = campo === 'carpeta_drive'
          ? leer(body, 'carpeta_drive', 'carpetaDrive')
          : leer(body, campo);
        if (valor === undefined) continue;

        if (campo === 'color') {
          if (valor !== null && (typeof valor !== 'string' || !COLOR_RE.test(valor))) {
            res.status(400).json({ error: 'color debe ser un hex #RRGGBB o null' });
            return;
          }
          actualizaciones.push(`${campo} = $${valores.length + 1}`);
          valores.push(valor);
          continue;
        }

        const texto = textoOpcional(valor);
        if (texto === null) {
          res.status(400).json({ error: `${campo} no puede estar vacío` });
          return;
        }
        if (campo === 'nombre' && texto.length > 80) {
          res.status(400).json({ error: 'nombre no puede superar 80 caracteres' });
          return;
        }
        actualizaciones.push(`${campo} = $${valores.length + 1}`);
        valores.push(texto);
      }

      if (actualizaciones.length === 0) {
        res.status(400).json({ error: 'Al menos un campo para actualizar es requerido' });
        return;
      }

      valores.push(id);
      const result = await query(
        `UPDATE lineas_suministro SET
           ${actualizaciones.join(', ')},
           updated_at = NOW()
         WHERE id = $${valores.length}
         RETURNING *`,
        valores
      );

      if (result.rows.length === 0) {
        res.status(404).json({ error: 'Línea no encontrada' });
        return;
      }

      const linea = result.rows[0];
      await registrarAuditoria(req, {
        action: 'linea.editar',
        entityType: 'linea',
        entityId: String(id),
        details: { after: linea },
      });

      res.json(linea);
    } catch (err) {
      logger.error(err, 'Admin editar línea error');
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  }
);

export default router;
