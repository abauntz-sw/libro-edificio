import { describe, expect, it } from 'vitest'
import { cifrasDe } from '../src/panel.ts'
import type { Aviso, Proxima, Resumen } from '../src/resumen.ts'

const HOY = '2026-12-12'

const aviso = (clase: Aviso['clase'], fecha: string): Aviso =>
  ({ clase, id: `${clase}-${fecha}`, titulo: 'Algo ficticio', fecha, instalacionId: null, instalacion: null })

const proxima = (fecha: string): Proxima =>
  ({ id: `r-${fecha}`, descripcion: 'Revisión ficticia', fecha, instalacionId: 'i-1', instalacion: 'Caldera', aCargo: false })

/** Un Inicio con 2 documentos caducados, 1 que caduca en 40 días, otro en 100, y 1 revisión vencida. */
const datos = (mas: Partial<Resumen> = {}): Resumen => ({
  avisos: [
    aviso('documento', '2026-11-01'), aviso('documento', '2026-12-11'), aviso('documento', '2027-01-21'),
    aviso('documento', '2027-03-22'), aviso('revision', '2026-12-01'), aviso('revision', '2026-12-20'),
  ],
  proximas: [proxima('2026-12-14'), proxima('2026-12-18'), proxima('2027-01-05'), proxima('2027-03-01')],
  partes: [],
  faltan: { documentos: 4, instalaciones: 2 },
  instalaciones: ['Caldera'],
  esperados: 22,
  revisiones: 12,
  revisionesSinFecha: 0,
  ...mas,
})

const sinNada = { pendientes: 0, rechazados: 0 }
const porClave = (c: ReturnType<typeof cifrasDe>) => Object.fromEntries(c.map(x => [x.clave, x]))

describe('cifrasDe', () => {
  it('la administración ve caducados, por caducar a 90 días, revisiones vencidas, rechazados y cuánto está completo', () => {
    const c = cifrasDe(datos(), 'admin', HOY, { pendientes: 0, rechazados: 1 })
    expect(c.map(x => x.clave)).toEqual(['caducados', 'por-caducar', 'revisiones-vencidas', 'rechazados', 'completa'])
    const x = porClave(c)
    expect(x.caducados).toMatchObject({ valor: '2', nombre: 'Documentos caducados', marca: { clase: 'crit', texto: 'Urgente' }, destino: 'caducados' })
    // El de 40 días cuenta; el de 100 no: como el filtro del Archivo.
    expect(x['por-caducar']).toMatchObject({ valor: '1', nombre: 'Caduca en 90 días', marca: { texto: 'Pronto' }, destino: 'caducados' })
    expect(x['revisiones-vencidas']).toMatchObject({ valor: '1', nombre: 'Revisión vencida', destino: 'avisos' })
    expect(x.rechazados).toMatchObject({ valor: '1', nombre: 'Parte rechazado en este móvil', destino: 'en-este-movil' })
    // 18 de 22: un 81,8 %, que se redondea hacia abajo.
    expect(x.completa).toMatchObject({ valor: '81 %', marca: { clase: 'aviso', texto: 'Faltan 4' }, destino: 'huecos' })
  })

  it('sin nada pendiente, lo dice y no lleva a una lista vacía', () => {
    const c = porClave(cifrasDe(datos({ avisos: [], faltan: { documentos: 0, instalaciones: 0 } }), 'admin', HOY, sinNada))
    expect(c.caducados.marca).toEqual({ clase: 'ok', texto: 'Ninguno' })
    expect(c.rechazados.destino).toBeUndefined()
    expect(c.completa).toMatchObject({ valor: '100 %', marca: { clase: 'ok', texto: 'Completa' } })
  })

  it('la guarda ve las revisiones de los próximos 7 días, lo que espera en el móvil y los avisos', () => {
    const c = porClave(cifrasDe(datos(), 'guarda', HOY, { pendientes: 2, rechazados: 0 }))
    expect(Object.keys(c)).toEqual(['semana', 'sin-enviar', 'avisos'])
    expect(c.semana).toMatchObject({ valor: '2', destino: 'proximas' })
    expect(c['sin-enviar']).toMatchObject({ valor: '2', marca: { texto: 'Se enviarán con red' }, destino: 'en-este-movil' })
    // Avisos de 30 días: 2 documentos y 1 revisión vencidos, y la revisión del 20 de diciembre.
    expect(c.avisos).toMatchObject({ valor: '4', marca: { clase: 'crit', texto: 'Urgente' }, destino: 'avisos' })
  })

  it('la empresa ve sus revisiones a 30 días, los documentos de su cuenta que caducan y sus partes de este año', () => {
    const c = porClave(cifrasDe(
      datos({ misDocumentos: ['2026-12-01', '2027-02-01', '2028-01-01'], misPartes: ['2026-03-01', '2026-11-30'] }), 'empresa', HOY, sinNada,
    ))
    expect(Object.keys(c)).toEqual(['revisiones', 'mis-documentos', 'mis-partes'])
    // Las del 14 y el 18 de diciembre y la del 5 de enero, a 24 días. La de marzo, no.
    expect(c.revisiones).toMatchObject({ valor: '3', nombre: 'Revisiones en 30 días', destino: 'proximas' })
    expect(c['mis-documentos']).toMatchObject({ valor: '2', marca: { clase: 'crit', texto: 'Urgente' }, destino: 'caducados' })
    expect(c['mis-partes']).toMatchObject({ valor: '2', nombre: 'Partes enviados este año', destino: 'partes' })
  })

  it('los partes de la empresa se cuentan con el año de hoy, aunque se leyeran el año pasado', () => {
    const c = porClave(cifrasDe(datos({ misPartes: ['2026-03-01'] }), 'empresa', '2027-01-02', sinNada))
    expect(c['mis-partes'].valor).toBe('0')
  })

  it('la consulta ve si el edificio está al día', () => {
    const c = porClave(cifrasDe(datos({ documentos: 40 }), 'consulta', HOY, sinNada))
    expect(Object.keys(c)).toEqual(['en-vigor', 'al-dia', 'completa'])
    expect(c['en-vigor']).toMatchObject({ valor: '95 %', marca: { clase: 'crit', texto: '2 caducados' }, destino: 'caducados' })
    expect(c['al-dia']).toMatchObject({ valor: '11 de 12', marca: { texto: '1 vencida' }, destino: 'avisos' })
  })

  it('una revisión sin fecha no cuenta como al día, y la marca lo dice', () => {
    const alDia = (mas: Partial<Resumen>) => porClave(cifrasDe(datos(mas), 'consulta', HOY, sinNada))['al-dia']
    const sinVencidas = { avisos: [], revisionesSinFecha: 3 }
    expect(alDia(sinVencidas)).toMatchObject({ valor: '9 de 12', marca: { clase: 'aviso', texto: '3 sin fecha' } })
    // Con una vencida, la marca es la de lo más urgente, y las que no tienen fecha tampoco cuentan.
    expect(alDia({ revisionesSinFecha: 3 })).toMatchObject({ valor: '8 de 12', marca: { clase: 'crit', texto: '1 vencida' } })
    // Al empezar, cuando aún no se ha registrado ningún parte, ninguna está al día.
    expect(alDia({ avisos: [], revisionesSinFecha: 12 })).toMatchObject({ valor: '0 de 12', marca: { clase: 'aviso', texto: '12 sin fecha' } })
    expect(alDia({ avisos: [] })).toMatchObject({ valor: '12 de 12', marca: { clase: 'ok', texto: 'Al día' } })
  })

  it('lo guardado por una versión anterior, sin lo nuevo, no da cifras a medias', () => {
    const viejo = datos({ esperados: undefined, revisiones: undefined })
    expect(cifrasDe(viejo, 'consulta', HOY, sinNada)).toEqual([])
    expect(cifrasDe(viejo, 'admin', HOY, sinNada).map(x => x.clave)).not.toContain('completa')
  })
})
