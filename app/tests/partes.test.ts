import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import type { Acceso } from '../src/acceso.ts'
import { SIN_RED } from '../src/archivo.ts'
import {
  aParte, bajarFoto, detalles, type FilaFicha, juntar, leerParte, leerPartes, type Nombres, type ParteCompleto, POR_PAGINA, textoHoras,
} from '../src/partes.ts'

const acceso = (perfil: Acceso['perfil'], cambios: Partial<Acceso> = {}): Acceso => ({
  id: `u-${perfil}`, persona: 'Persona de Ejemplo', perfil, edificio: 'Albergue de Ejemplo (ficticio)',
  contactoId: perfil === 'guarda' ? 'c-guarda' : perfil === 'empresa' ? 'c-calor' : null, ...cambios,
})

const nombres: Nombres = {
  instalaciones: [{ id: 'i-calor', nombre: 'Calefacción y agua caliente' }, { id: 'i-incendios', nombre: 'Protección contra incendios' }],
  empresas: new Map([['c-calor', 'Calor Ficticio SL']]),
}

const fila = (cambios: Partial<FilaFicha> = {}): FilaFicha => ({
  id: 'p1', instalacion_id: 'i-calor', fecha: '2026-12-01', tipo: 'correctivo', autor_rol: 'tecnico', autor_id: 'u-otro',
  empresa_id: 'c-calor', tecnico: 'Técnico de Ejemplo', descripcion: 'Purga del circuito.', horas: null, materiales: [],
  revision_id: null, proxima_revision: null, certificado_id: null, recibido_en: '2026-12-01T10:00:00Z',
  revision: null, certificado: null, fotos: [], ...cambios,
})

const parte = (id: string, cambios: Partial<ParteCompleto> = {}): ParteCompleto => ({ ...aParte(fila({ id }), nombres, acceso('admin')), ...cambios })

describe('aParte', () => {
  it('pone los nombres y junta lo de la ficha: la revisión, el certificado y las fotos', () => {
    const p = aParte(fila({
      horas: 1.5, materiales: ['Válvula de purga'], revision_id: 'r1', revision: { descripcion: 'Revisión de la caldera' },
      certificado_id: 'd1', certificado: { titulo: 'Revisión de la caldera', nombre_original: 'scan0015.pdf' },
      fotos: [{ id: 'f1' }, { id: 'f2' }],
    }), nombres, acceso('empresa'))
    expect(p).toMatchObject({
      instalacionId: 'i-calor', instalacion: 'Calefacción y agua caliente', quien: 'Técnico de Ejemplo (tu empresa)', mio: true,
      revision: 'Revisión de la caldera', horas: 1.5, materiales: ['Válvula de purga'],
      certificado: { id: 'd1', titulo: 'Revisión de la caldera', nombre: 'scan0015.pdf' }, fotos: ['f1', 'f2'],
      recibido: '2026-12-01T10:00:00Z',
    })
  })

  it('dice quién lo registró, si la administración lo hizo en nombre de una empresa (#151)', () => {
    expect(aParte(fila({ autor_rol: 'administrador', tecnico: null }), nombres, acceso('guarda')))
      .toMatchObject({ quien: 'Calor Ficticio SL', registro: 'Administración' })
    expect(aParte(fila(), nombres, acceso('guarda')).registro).toBeNull()
  })

  it('si no llega el documento del certificado, lo llama «Certificado» y se puede intentar bajar', () => {
    expect(aParte(fila({ certificado_id: 'd1' }), nombres, acceso('guarda')).certificado)
      .toEqual({ id: 'd1', titulo: 'Certificado', nombre: 'certificado.pdf' })
  })

  it('una revisión que no llega sigue diciendo que cierra una', () => {
    expect(aParte(fila({ revision_id: 'r1' }), nombres, acceso('guarda')).revision).toBe('Una revisión')
    expect(aParte(fila(), nombres, acceso('guarda')).revision).toBeNull()
  })

  it('las horas llegan como número aunque la base de datos las dé como texto', () => {
    expect(aParte(fila({ horas: '2.50' as unknown as number }), nombres, acceso('admin')).horas).toBe(2.5)
  })
})

describe('detalles', () => {
  it('dice qué revisión cierra, si lleva certificado y cuántas fotos', () => {
    expect(detalles(parte('a', { revision: 'Revisión anual', certificado: { id: 'd', titulo: 'C', nombre: 'c.pdf' }, fotos: ['f1', 'f2'] })))
      .toBe('Cierra: Revisión anual · Con certificado · 2 fotos')
    expect(detalles(parte('b', { fotos: ['f1'] }))).toBe('Una foto')
    expect(detalles(parte('c'))).toBe('')
  })
})

describe('juntar', () => {
  it('añade la página siguiente sin repetir el que ha bajado un puesto', () => {
    const antes = [parte('a'), parte('b')]
    expect(juntar(antes, [parte('b'), parte('c')]).map(p => p.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('textoHoras', () => {
  it('con coma, como se escribe en español', () => {
    expect(textoHoras(1.5)).toBe('1,5 h')
    expect(textoHoras(2)).toBe('2 h')
  })
})

/** Un cliente que apunta lo que se le pide y devuelve siempre la misma respuesta. */
function supabaseFalso(respuesta: { data: unknown; error: { message: string } | null }) {
  const llamadas: unknown[][] = []
  const consulta: Record<string, unknown> = {
    then: (bien: (r: unknown) => unknown, mal?: (e: unknown) => unknown) => Promise.resolve(respuesta).then(bien, mal),
  }
  for (const metodo of ['select', 'eq', 'order', 'range', 'maybeSingle']) {
    consulta[metodo] = (...args: unknown[]) => { llamadas.push([metodo, ...args]); return consulta }
  }
  const supabase = { from: (tabla: string) => { llamadas.push(['from', tabla]); return consulta } } as unknown as SupabaseClient
  return { supabase, llamadas }
}

describe('leerPartes', () => {
  it('pide una página de una instalación, de más nuevo a más viejo, y uno de más para saber si quedan', async () => {
    const filas = Array.from({ length: POR_PAGINA + 1 }, (_, i) => fila({ id: `p${i}` }))
    const { supabase, llamadas } = supabaseFalso({ data: filas, error: null })
    const pagina = await leerPartes(supabase, acceso('admin'), nombres, 'i-calor', 40)
    expect(pagina.partes).toHaveLength(POR_PAGINA)
    expect(pagina.hayMas).toBe(true)
    expect(llamadas).toContainEqual(['eq', 'instalacion_id', 'i-calor'])
    expect(llamadas).toContainEqual(['order', 'fecha', { ascending: false }])
    expect(llamadas).toContainEqual(['range', 40, 40 + POR_PAGINA])
  })

  it('sin instalación pide las de todas, y con la última página ya no quedan más', async () => {
    const { supabase, llamadas } = supabaseFalso({ data: [fila()], error: null })
    const pagina = await leerPartes(supabase, acceso('admin'), nombres, null, 0)
    expect(pagina.hayMas).toBe(false)
    expect(llamadas.some(([metodo]) => metodo === 'eq')).toBe(false)
  })

  it('si la base de datos falla, lo dice', async () => {
    const { supabase } = supabaseFalso({ data: null, error: { message: 'permission denied for table partes' } })
    await expect(leerPartes(supabase, acceso('admin'), nombres, null, 0))
      .rejects.toThrow('No se pudieron leer los partes: permission denied for table partes')
  })
})

describe('leerParte', () => {
  it('pide un parte por su id, y si no lo ve, nulo', async () => {
    const { supabase, llamadas } = supabaseFalso({ data: null, error: null })
    expect(await leerParte(supabase, acceso('guarda'), nombres, 'p9')).toBeNull()
    expect(llamadas).toContainEqual(['eq', 'id', 'p9'])
    expect(llamadas).toContainEqual(['maybeSingle'])
  })
})

describe('bajarFoto', () => {
  const config = { url: 'https://ejemplo.supabase.co/', clavePublica: 'sb_publishable_ejemplo' }
  const conSesion = (token: string | null) => ({
    auth: { getSession: async () => ({ data: { session: token ? { access_token: token } : null } }) },
  }) as unknown as SupabaseClient
  const responde = (respuesta: () => Response | Promise<Response>) => {
    const pedidas: { url: string; init?: RequestInit }[] = []
    const traer = (async (url: string | URL | Request, init?: RequestInit) => {
      pedidas.push({ url: String(url), init })
      return respuesta()
    }) as typeof fetch
    return { traer, pedidas }
  }

  it('la pide con la sesión y la clave pública, y la devuelve entera', async () => {
    // Bytes que no son texto: si se leyeran como texto, cambiarían.
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x80, 0xfe, 0xff, 0xd9])
    const { traer, pedidas } = responde(() => new Response(bytes, { headers: { 'content-type': 'image/jpeg' } }))
    const foto = await bajarFoto(conSesion('jwt-de-ejemplo'), 'f-1', config, traer)
    expect(new Uint8Array(await foto.arrayBuffer())).toEqual(bytes)
    expect(pedidas[0].url).toBe('https://ejemplo.supabase.co/functions/v1/archivos?foto=f-1')
    expect(pedidas[0].init?.headers).toEqual({ Authorization: 'Bearer jwt-de-ejemplo', apikey: 'sb_publishable_ejemplo' })
  })

  it('se baja también en los navegadores que no tienen AbortSignal.timeout, como Safari 15', async () => {
    const timeout = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout')!
    Reflect.deleteProperty(AbortSignal, 'timeout')
    try {
      const { traer, pedidas } = responde(() => new Response('jpeg'))
      const foto = await bajarFoto(conSesion('jwt'), 'f-1', config, traer)
      expect(await foto.text()).toBe('jpeg')
      // Sigue llevando la señal que corta la petición si se queda colgada.
      expect(pedidas[0].init?.signal).toBeInstanceOf(AbortSignal)
    } finally {
      Object.defineProperty(AbortSignal, 'timeout', timeout)
    }
  })

  it('si la función dice que no, da su motivo', async () => {
    const { traer } = responde(() => Response.json({ error: 'No se encuentra esa foto.' }, { status: 404 }))
    await expect(bajarFoto(conSesion('jwt'), 'f-1', config, traer)).rejects.toThrow('No se encuentra esa foto.')
  })

  it('sin red, lo dice así', async () => {
    const { traer } = responde(() => { throw new TypeError('Failed to fetch') })
    await expect(bajarFoto(conSesion('jwt'), 'f-1', config, traer)).rejects.toThrow(SIN_RED)
  })

  it('sin sesión no la pide', async () => {
    const { traer, pedidas } = responde(() => new Response(''))
    await expect(bajarFoto(conSesion(null), 'f-1', config, traer)).rejects.toThrow('La sesión ha caducado. Vuelve a entrar.')
    expect(pedidas).toEqual([])
  })
})
