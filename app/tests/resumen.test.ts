import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import type { Acceso } from '../src/acceso.ts'
import {
  type Aviso, avisosDeHoy, cuando, esMio, type FilaParte, leerResumen, type Proxima, proximasDeHoy, quienLoHizo, quienLoRegistro, textoFaltan,
} from '../src/resumen.ts'

const dia = '2026-12-09'

const aviso = (fecha: string, cambios: Partial<Aviso> = {}): Aviso => ({
  clase: 'documento', id: fecha, titulo: `Aviso del ${fecha}`, fecha, instalacionId: null, instalacion: null, ...cambios,
})

const acceso = (perfil: Acceso['perfil'], cambios: Partial<Acceso> = {}): Acceso => ({
  id: `u-${perfil}`, persona: 'Persona de Ejemplo', perfil, edificio: 'Albergue de Ejemplo (ficticio)',
  contactoId: perfil === 'guarda' ? 'c-guarda' : perfil === 'empresa' ? 'c-calor' : null, ...cambios,
})

const parte = (cambios: Partial<FilaParte> = {}): FilaParte => ({
  id: 'p1', instalacion_id: 'i-calor', fecha: '2026-12-01', tipo: 'comprobacion', autor_rol: 'guarda', autor_id: 'u-otra',
  empresa_id: null, tecnico: null, descripcion: 'Todo bien.', ...cambios,
})

const empresas = new Map([['c-calor', 'Calor Ficticio SL'], ['c-extintores', 'Extintores Ficticios SL']])

describe('avisosDeHoy', () => {
  it('enseña lo vencido y lo que vence en menos de 30 días, y no lo que vence a los 30', () => {
    const lista = [aviso('2027-01-08'), aviso('2027-01-07'), aviso('2026-11-01'), aviso('2026-12-09')]
    expect(avisosDeHoy(lista, dia).map(a => a.fecha)).toEqual(['2026-11-01', '2026-12-09', '2027-01-07'])
  })
  it('lo vencido va primero, empezando por lo más antiguo', () => {
    const lista = [aviso('2026-12-20'), aviso('2026-12-01'), aviso('2026-10-15')]
    expect(avisosDeHoy(lista, dia).map(a => a.fecha)).toEqual(['2026-10-15', '2026-12-01', '2026-12-20'])
  })
})

describe('cuando', () => {
  it('un documento caduca', () => {
    expect(cuando(aviso('2026-11-27'), dia)).toBe('Caducó hace 12 días')
    expect(cuando(aviso('2026-12-08'), dia)).toBe('Caducó ayer')
    expect(cuando(aviso('2026-12-09'), dia)).toBe('Caduca hoy')
    expect(cuando(aviso('2026-12-10'), dia)).toBe('Caduca mañana')
    expect(cuando(aviso('2027-01-03'), dia)).toBe('Caduca el 3 ene')
  })
  it('una revisión vence', () => {
    const revision = (fecha: string) => aviso(fecha, { clase: 'revision' })
    expect(cuando(revision('2026-12-06'), dia)).toBe('Vencida hace 3 días')
    expect(cuando(revision('2026-12-08'), dia)).toBe('Vencida ayer')
    expect(cuando(revision('2026-12-09'), dia)).toBe('Vence hoy')
    expect(cuando(revision('2026-12-15'), dia)).toBe('Vence el 15 dic')
  })
  it('cuenta bien los días aunque cambie la hora (finales de marzo)', () => {
    expect(cuando(aviso('2027-04-01'), '2027-03-20')).toBe('Caduca el 1 abr')
    expect(cuando(aviso('2027-03-20'), '2027-04-01')).toBe('Caducó hace 12 días')
  })
})

describe('proximasDeHoy', () => {
  const proxima = (fecha: string): Proxima => ({
    id: fecha, descripcion: 'Revisión', fecha, instalacionId: 'i', instalacion: 'Instalación', aCargo: false,
  })
  it('desde hoy, aunque falten más de 30 días, y como mucho 5', () => {
    const lista = ['2026-12-08', '2026-12-09', '2026-12-20', '2027-03-01', '2027-06-01', '2027-09-01', '2027-12-01'].map(proxima)
    expect(proximasDeHoy(lista, dia).map(p => p.fecha)).toEqual(['2026-12-09', '2026-12-20', '2027-03-01', '2027-06-01', '2027-09-01'])
  })
})

describe('quién hizo un parte', () => {
  it('lo de la persona conectada es «Tú», y a la guarda se le marca', () => {
    const guarda = acceso('guarda')
    const suyo = parte({ autor_id: guarda.id })
    expect(quienLoHizo(suyo, empresas, guarda)).toBe('Tú')
    expect(esMio(suyo, guarda)).toBe(true)
    expect(quienLoHizo(parte(), empresas, guarda)).toBe('Guarda')
    expect(esMio(parte(), guarda)).toBe(false)
  })
  it('a una empresa se le marcan los de su empresa, aunque los haya hecho otro técnico', () => {
    const calor = acceso('empresa')
    const deSuEmpresa = parte({ autor_rol: 'tecnico', autor_id: 'u-tecnico', empresa_id: 'c-calor', tecnico: 'Ana Ejemplo' })
    expect(quienLoHizo(deSuEmpresa, empresas, calor)).toBe('Ana Ejemplo (tu empresa)')
    expect(quienLoHizo({ ...deSuEmpresa, tecnico: null }, empresas, calor)).toBe('Tu empresa')
    expect(esMio(deSuEmpresa, calor)).toBe(true)
    // Un parte de la guarda en su instalación no es suyo.
    expect(esMio(parte(), calor)).toBe(false)
  })
  it('para la administración, la empresa y el técnico; si no hay, el perfil', () => {
    const admin = acceso('admin')
    expect(quienLoHizo(parte({ autor_rol: 'tecnico', empresa_id: 'c-calor', tecnico: 'Ana Ejemplo' }), empresas, admin))
      .toBe('Ana Ejemplo (Calor Ficticio SL)')
    expect(quienLoHizo(parte({ autor_rol: 'tecnico', empresa_id: 'c-calor' }), empresas, admin)).toBe('Calor Ficticio SL')
    expect(quienLoHizo(parte({ autor_rol: 'tecnico', autor_id: null, tecnico: 'Técnico de Ejemplo' }), empresas, admin)).toBe('Técnico de Ejemplo')
    expect(quienLoHizo(parte({ autor_rol: 'administrador' }), empresas, admin)).toBe('Administración')
    // Una empresa que no se puede leer: queda el perfil.
    expect(quienLoHizo(parte({ autor_rol: 'tecnico', empresa_id: 'c-otra' }), empresas, admin)).toBe('Técnico')
    expect(esMio(parte({ autor_id: admin.id }), admin)).toBe(false)
  })
  it('si la administración lo registró en nombre de una empresa, dice la empresa y quién lo registró (#151)', () => {
    const admin = acceso('admin')
    const suyo = parte({ autor_rol: 'administrador', autor_id: admin.id, empresa_id: 'c-calor' })
    const quien = (p: FilaParte, quienMira: Acceso) => [quienLoHizo(p, empresas, quienMira), quienLoRegistro(p, quienMira)]
    expect(quien(suyo, admin)).toEqual(['Calor Ficticio SL', 'Tú'])
    expect(quien({ ...suyo, tecnico: 'Ana Ejemplo' }, admin)).toEqual(['Ana Ejemplo (Calor Ficticio SL)', 'Tú'])
    expect(quien(suyo, acceso('guarda'))).toEqual(['Calor Ficticio SL', 'Administración'])
    // A esa empresa le cuenta como suyo. Otra, que no puede leer su nombre, sabe al menos que es de otra.
    expect(quien(suyo, acceso('empresa'))).toEqual(['Tu empresa', 'Administración'])
    expect(esMio(suyo, acceso('empresa'))).toBe(true)
    const deOtra = { ...suyo, empresa_id: 'c-otra' }
    expect(quien(deOtra, acceso('empresa'))).toEqual(['Otra empresa', 'Administración'])
  })
  it('si quien lo registró es quien lo hizo, no se dice dos veces', () => {
    const admin = acceso('admin')
    expect(quienLoHizo(parte({ autor_rol: 'administrador', autor_id: admin.id }), empresas, admin)).toBe('Tú')
    expect(quienLoRegistro(parte({ autor_rol: 'administrador', autor_id: admin.id }), admin)).toBeNull()
    expect(quienLoRegistro(parte({ autor_rol: 'tecnico', empresa_id: 'c-calor' }), admin)).toBeNull()
    expect(quienLoRegistro(parte(), admin)).toBeNull()
  })
})

describe('textoFaltan', () => {
  it('en singular y en plural', () => {
    expect(textoFaltan({ documentos: 0, instalaciones: 0 })).toBe('No falta ningún documento de los que pide la plantilla.')
    expect(textoFaltan({ documentos: 1, instalaciones: 1 })).toBe('Falta 1 documento en 1 instalación.')
    expect(textoFaltan({ documentos: 7, instalaciones: 3 })).toBe('Faltan 7 documentos en 3 instalaciones.')
  })
})

/**
 * Un Supabase de mentira que contesta cada tabla con sus filas, o con un error.
 * Como el de verdad, no devuelve más de 1.000 filas (max_rows), pero con `count` sí dice cuántas hay.
 */
function supabaseFalso(tablas: Record<string, unknown[]>, errores: Record<string, string> = {}) {
  const pedidas: string[] = []
  const supabase = {
    from(tabla: string) {
      pedidas.push(tabla)
      const filas = tablas[tabla] ?? []
      const respuesta: Record<string, unknown> = errores[tabla]
        ? { data: null, count: null, error: { message: errores[tabla] } }
        : { data: filas.slice(0, 1000), count: null, error: null }
      const consulta = {
        select: (_campos: string, opciones: { count?: string; head?: boolean } = {}) => {
          if (opciones.count && !errores[tabla]) respuesta.count = filas.length
          if (opciones.head) respuesta.data = null
          return consulta
        },
        order: () => consulta, gte: () => consulta, limit: () => consulta, eq: () => consulta, is: () => consulta,
        then: (bien: (r: unknown) => unknown, mal?: (e: unknown) => unknown) => Promise.resolve(respuesta).then(bien, mal),
      }
      return consulta
    },
  } as unknown as SupabaseClient
  return { supabase, pedidas }
}

describe('leerResumen', () => {
  const tablas = {
    avisos: [{
      clase: 'revision', referencia_id: 'r-caldera', titulo: 'Mantenimiento de la caldera', fecha: '2026-11-20',
      instalacion_id: 'i-calor', instalacion: 'Calefacción y agua caliente',
    }],
    revisiones: [
      { id: 'r-1', instalacion_id: 'i-calor', descripcion: 'Revisión de la caldera', proxima: '2026-12-20', responsable_id: 'c-calor' },
      { id: 'r-2', instalacion_id: 'i-pozo', descripcion: 'Revisión del pozo', proxima: '2026-12-21', responsable_id: null },
      { id: 'r-4', instalacion_id: 'i-grupo', descripcion: 'Revisión del grupo electrógeno', proxima: '2026-12-22', responsable_id: 'c-calor' },
      // Con la periodicidad por definir: sin fecha.
      { id: 'r-3', instalacion_id: 'i-calor', descripcion: 'Revisión por definir', proxima: null, responsable_id: null },
    ],
    partes: [parte({ id: 'p-1', autor_id: 'u-guarda' })],
    huecos: [{ instalacion_id: 'i-calor' }, { instalacion_id: 'i-calor' }, { instalacion_id: 'i-incendios' }],
    instalaciones: [
      { id: 'i-calor', nombre: 'Calefacción y agua caliente', estado: 'activa', tipo_id: 'calefaccion-acs' },
      { id: 'i-incendios', nombre: 'Protección contra incendios', estado: 'activa', tipo_id: 'contraincendios' },
      { id: 'i-pozo', nombre: 'Pozo', estado: 'no-aplica', tipo_id: 'agua' },
      { id: 'i-grupo', nombre: 'Grupo electrógeno', estado: 'fuera-de-servicio', tipo_id: 'electricidad' },
    ],
    contactos: [{ id: 'c-calor', nombre: 'Calor Ficticio SL' }],
    // La caldera pide 3 documentos; los extintores, 2; el pozo, 1, pero no aplica.
    plantilla_documentos: [
      { tipo_instalacion_id: 'calefaccion-acs' }, { tipo_instalacion_id: 'calefaccion-acs' }, { tipo_instalacion_id: 'calefaccion-acs' },
      { tipo_instalacion_id: 'contraincendios' }, { tipo_instalacion_id: 'contraincendios' }, { tipo_instalacion_id: 'agua' },
    ],
    documentos: [{ id: 'd-1', caduca: '2027-01-01' }, { id: 'd-2', caduca: null }],
  }

  it('junta lo de cada tabla, con los nombres de las instalaciones', async () => {
    const { supabase } = supabaseFalso(tablas)
    const r = await leerResumen(supabase, acceso('guarda'), dia)
    expect(r.avisos).toEqual([{
      clase: 'revision', id: 'r-caldera', titulo: 'Mantenimiento de la caldera', fecha: '2026-11-20',
      instalacionId: 'i-calor', instalacion: 'Calefacción y agua caliente',
    }])
    expect(r.partes).toEqual([{
      id: 'p-1', fecha: '2026-12-01', tipo: 'comprobacion', instalacion: 'Calefacción y agua caliente', quien: 'Tú', registro: null, mio: true,
      descripcion: 'Todo bien.',
    }])
    expect(r.faltan).toEqual({ documentos: 3, instalaciones: 2 })
  })

  it('una revisión de una instalación que no aplica o está fuera de servicio no sale entre las próximas (#116)', async () => {
    const { supabase } = supabaseFalso(tablas)
    const r = await leerResumen(supabase, acceso('empresa'), dia)
    expect(r.proximas).toEqual([{
      id: 'r-1', descripcion: 'Revisión de la caldera', fecha: '2026-12-20', instalacionId: 'i-calor',
      instalacion: 'Calefacción y agua caliente', aCargo: true,
    }])
  })

  it('para las cifras (#125), cuenta lo que pide la plantilla y las revisiones que aplican', async () => {
    const { supabase, pedidas } = supabaseFalso(tablas)
    const r = await leerResumen(supabase, acceso('admin'), dia)
    expect(r.esperados).toBe(5)
    // La de la caldera y la que no tiene fecha. La del pozo no, porque no aplica; ni la del grupo, que está fuera de servicio.
    expect(r.revisiones).toBe(2)
    expect(r.revisionesSinFecha).toBe(1)
    // La administración no lee los documentos ni los partes de nadie en concreto.
    expect(r.documentos).toBeUndefined()
    expect(r.misDocumentos).toBeUndefined()
    expect(pedidas.filter(t => t === 'documentos')).toEqual([])
  })

  it('al volver a «Activa», una instalación cuenta otra vez sus revisiones (#116)', async () => {
    const activa = tablas.instalaciones.map(i => i.id === 'i-grupo' ? { ...i, estado: 'activa' } : i)
    const r = await leerResumen(supabaseFalso({ ...tablas, instalaciones: activa }).supabase, acceso('admin'), dia)
    expect(r.proximas.map(p => p.id)).toEqual(['r-1', 'r-4'])
    expect(r.revisiones).toBe(3)
  })

  it('la consulta cuenta los documentos, y la empresa lee lo suyo', async () => {
    expect((await leerResumen(supabaseFalso(tablas).supabase, acceso('consulta'), dia)).documentos).toBe(2)
    const empresa = await leerResumen(supabaseFalso(tablas).supabase, acceso('empresa'), dia)
    // Solo los que caducan: uno sin caducidad no cuenta.
    expect(empresa.misDocumentos).toEqual(['2027-01-01'])
    expect(empresa.misPartes).toEqual(['2026-12-01'])
  })

  it('la consulta cuenta bien los documentos aunque haya más de 1.000', async () => {
    const muchos = Array.from({ length: 1200 }, (_, i) => ({ id: `d-${i}`, caduca: null }))
    const { supabase } = supabaseFalso({ ...tablas, documentos: muchos })
    expect((await leerResumen(supabase, acceso('consulta'), dia)).documentos).toBe(1200)
  })

  it('si no se pueden contar los documentos, lo dice', async () => {
    const { supabase } = supabaseFalso(tablas, { documentos: 'sin permiso' })
    await expect(leerResumen(supabase, acceso('consulta'), dia)).rejects.toThrow('No se pudieron leer los documentos: sin permiso')
  })

  it('si una lectura falla, dice cuál', async () => {
    const { supabase } = supabaseFalso(tablas, { partes: 'permission denied for table partes' })
    await expect(leerResumen(supabase, acceso('admin'), dia))
      .rejects.toThrow('No se pudieron leer los últimos partes: permission denied for table partes')
  })
})
