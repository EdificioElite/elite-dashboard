import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Readable } from 'stream';

const mockFiles = {
  create: vi.fn(),
  get: vi.fn(),
  delete: vi.fn(),
  update: vi.fn(),
  list: vi.fn(),
};

const mockOAuth2 = {
  setCredentials: vi.fn(),
};

vi.mock('googleapis', () => {
  return {
    google: {
      auth: {
        OAuth2: vi.fn(function () { return mockOAuth2; }),
      },
      drive: vi.fn(() => ({ files: mockFiles })),
    },
  };
});

vi.mock('../config', () => ({
  config: {
    googleClientId: 'test-client-id',
    googleClientSecret: 'test-client-secret',
    googleRefreshToken: 'test-refresh-token',
    googleDriveFolderId: 'test-folder-id',
  },
}));

import {
  subirArchivoDrive,
  buscarArchivoEnCarpeta,
  actualizarContenidoArchivoDrive,
} from '../lib/googleDrive';
import {
  carpetaFacturacionPeriodo,
  subirPdfRecibo,
  subirExcelResumen,
  actualizarPdfRecibo,
  actualizarExcelResumen,
} from '../lib/facturacion/drive';

const MIME_PDF = 'application/pdf';
const MIME_EXCEL =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

describe('googleDrive utilidades de facturación', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.values(mockFiles).forEach((fn) => fn.mockReset());
  });

  describe('subirArchivoDrive', () => {
    it('crea el archivo con parents, name y mimeType y devuelve el id', async () => {
      mockFiles.create.mockResolvedValueOnce({ data: { id: 'file-1' } });

      const buffer = Buffer.from('contenido');
      const id = await subirArchivoDrive(
        buffer,
        '2026-12.pdf',
        'carpeta-1',
        MIME_PDF
      );

      expect(id).toBe('file-1');
      expect(mockFiles.create).toHaveBeenCalledWith(
        expect.objectContaining({
          requestBody: { name: '2026-12.pdf', parents: ['carpeta-1'] },
          media: expect.objectContaining({
            mimeType: MIME_PDF,
            body: expect.any(Readable),
          }),
        })
      );
    });

    it('lanza error si Drive no devuelve id', async () => {
      mockFiles.create.mockResolvedValueOnce({ data: {} });

      await expect(
        subirArchivoDrive(Buffer.from('x'), 'a.pdf', 'carpeta-1', MIME_PDF)
      ).rejects.toThrow('Google Drive no devolvio ID');
    });

    it('propaga errores de Drive', async () => {
      mockFiles.create.mockRejectedValueOnce(new Error('drive caido'));

      await expect(
        subirArchivoDrive(Buffer.from('x'), 'a.pdf', 'carpeta-1', MIME_PDF)
      ).rejects.toThrow('drive caido');
    });
  });

  describe('buscarArchivoEnCarpeta', () => {
    it('devuelve el id del archivo encontrado', async () => {
      mockFiles.list.mockResolvedValueOnce({
        data: { files: [{ id: 'file-existente' }] },
      });

      const id = await buscarArchivoEnCarpeta('2026-12.pdf', 'carpeta-1');

      expect(id).toBe('file-existente');
      expect(mockFiles.list).toHaveBeenCalledWith({
        q: "name='2026-12.pdf' and 'carpeta-1' in parents and trashed=false",
        fields: 'files(id)',
        pageSize: 1,
      });
    });

    it('devuelve null si no existe', async () => {
      mockFiles.list.mockResolvedValueOnce({ data: { files: [] } });

      expect(await buscarArchivoEnCarpeta('2026-12.pdf', 'carpeta-1')).toBeNull();
    });

    it('escapa comillas en el nombre', async () => {
      mockFiles.list.mockResolvedValueOnce({ data: { files: [] } });

      await buscarArchivoEnCarpeta("recibo d'energia.pdf", 'carpeta-1');

      expect(mockFiles.list).toHaveBeenCalledWith(
        expect.objectContaining({
          q: "name='recibo d\\'energia.pdf' and 'carpeta-1' in parents and trashed=false",
        })
      );
    });

    it('propaga errores de Drive', async () => {
      mockFiles.list.mockRejectedValueOnce(new Error('list falla'));

      await expect(
        buscarArchivoEnCarpeta('2026-12.pdf', 'carpeta-1')
      ).rejects.toThrow('list falla');
    });
  });

  describe('actualizarContenidoArchivoDrive', () => {
    it('llama a files.update con media y mimeType', async () => {
      mockFiles.update.mockResolvedValueOnce({});

      await actualizarContenidoArchivoDrive(
        'file-1',
        Buffer.from('nuevo'),
        MIME_EXCEL
      );

      expect(mockFiles.update).toHaveBeenCalledWith({
        fileId: 'file-1',
        media: {
          mimeType: MIME_EXCEL,
          body: expect.any(Readable),
        },
      });
    });

    it('propaga errores de Drive', async () => {
      mockFiles.update.mockRejectedValueOnce(new Error('update falla'));

      await expect(
        actualizarContenidoArchivoDrive('file-1', Buffer.from('x'), MIME_PDF)
      ).rejects.toThrow('update falla');
    });
  });
});

describe('facturacion/drive', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.values(mockFiles).forEach((fn) => fn.mockReset());
  });

  describe('carpetaFacturacionPeriodo', () => {
    it('crea la carpeta Facturacion aerotermia y la del periodo', async () => {
      mockFiles.list
        .mockResolvedValueOnce({ data: { files: [] } })
        .mockResolvedValueOnce({ data: { files: [] } });
      mockFiles.create
        .mockResolvedValueOnce({ data: { id: 'root-facturacion' } })
        .mockResolvedValueOnce({ data: { id: 'carpeta-periodo' } });

      const id = await carpetaFacturacionPeriodo('FE-2026-001');

      expect(id).toBe('carpeta-periodo');
      expect(mockFiles.create).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          requestBody: expect.objectContaining({
            name: 'Facturacion aerotermia',
            parents: ['test-folder-id'],
          }),
        })
      );
      expect(mockFiles.create).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          requestBody: expect.objectContaining({
            name: 'FE-2026-001',
            parents: ['root-facturacion'],
          }),
        })
      );
    });

    it('resuelve la carpeta del periodo existente', async () => {
      mockFiles.list
        .mockResolvedValueOnce({ data: { files: [{ id: 'root-padre' }] } })
        .mockResolvedValueOnce({ data: { files: [{ id: 'periodo-existente' }] } });

      const id = await carpetaFacturacionPeriodo('FE-2026-002', 'padre-existente');

      expect(id).toBe('periodo-existente');
      expect(mockFiles.list).toHaveBeenCalledWith(
        expect.objectContaining({
          q: expect.stringContaining("'padre-existente' in parents"),
        })
      );
      expect(mockFiles.create).not.toHaveBeenCalled();
    });

    it('propaga errores de Drive', async () => {
      mockFiles.list.mockRejectedValueOnce(new Error('drive caido'));

      await expect(
        carpetaFacturacionPeriodo('FE-2026-003', 'padre-error')
      ).rejects.toThrow('drive caido');
    });
  });

  describe('subirPdfRecibo', () => {
    it('sube el buffer con mimeType PDF a la carpeta indicada', async () => {
      mockFiles.create.mockResolvedValueOnce({ data: { id: 'pdf-1' } });

      const id = await subirPdfRecibo(
        Buffer.from('%PDF'),
        'recibo-6D.pdf',
        'carpeta-periodo'
      );

      expect(id).toBe('pdf-1');
      expect(mockFiles.create).toHaveBeenCalledWith(
        expect.objectContaining({
          requestBody: { name: 'recibo-6D.pdf', parents: ['carpeta-periodo'] },
          media: expect.objectContaining({ mimeType: MIME_PDF }),
        })
      );
    });
  });

  describe('subirExcelResumen', () => {
    it('sube el buffer con mimeType Excel a la carpeta indicada', async () => {
      mockFiles.create.mockResolvedValueOnce({ data: { id: 'excel-1' } });

      const id = await subirExcelResumen(
        Buffer.from('xlsx'),
        'resumen.xlsx',
        'carpeta-periodo'
      );

      expect(id).toBe('excel-1');
      expect(mockFiles.create).toHaveBeenCalledWith(
        expect.objectContaining({
          requestBody: { name: 'resumen.xlsx', parents: ['carpeta-periodo'] },
          media: expect.objectContaining({ mimeType: MIME_EXCEL }),
        })
      );
    });
  });

  describe('actualizarPdfRecibo', () => {
    it('actualiza el contenido con mimeType PDF', async () => {
      mockFiles.update.mockResolvedValueOnce({});

      await actualizarPdfRecibo('pdf-1', Buffer.from('%PDF-v2'));

      expect(mockFiles.update).toHaveBeenCalledWith({
        fileId: 'pdf-1',
        media: {
          mimeType: MIME_PDF,
          body: expect.any(Readable),
        },
      });
    });
  });

  describe('actualizarExcelResumen', () => {
    it('actualiza el contenido con mimeType Excel', async () => {
      mockFiles.update.mockResolvedValueOnce({});

      await actualizarExcelResumen('excel-1', Buffer.from('xlsx-v2'));

      expect(mockFiles.update).toHaveBeenCalledWith({
        fileId: 'excel-1',
        media: {
          mimeType: MIME_EXCEL,
          body: expect.any(Readable),
        },
      });
    });
  });
});
