import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { medidas } from '../src/fotos.ts'
import {
  type Borrador, borradorDeFila, borradorNuevo, type Certificado, clasificarFuncion, type Empresa, empresaDelParte, empresaElegida, enviarParte, faltaEnParte,
  filaParte, formularioCertificado, type FilaParte, formularioFoto, type Foto, hoyLocal, type Instalacion, instalacionDelEnlace, type Llegada,
  leerCertificado, leerDatosParte, leerHoras, leerMateriales, loQueLleva, mueveRevision, NOMBRE_TIPO, puedeAdjuntarCertificado,
  type Revision, revisionesDe, sumarMeses, tiposDe, tituloCertificado,
} from '../src/parte.ts'

const guarda = 'c-guarda'
const calor = 'c-calor'
const revisiones: Revision[] = [
  { id: 'r1', instalacion_id: 'extintores', descripcion: 'Revisión por el titular', periodicidad_meses: 3, responsable_id: guarda, proxima: '2026-12-01' },
  { id: 'r2', instalacion_id: 'extintores', descripcion: 'Revisión anual', periodicidad_meses: 12, responsable_id: 'c-extintores', proxima: '2027-01-01' },
  { id: 'r3', instalacion_id: 'caldera', descripcion: 'Mantenimiento', periodicidad_meses: null, responsable_id: calor, proxima: null },
]
const conPeriodo = revisiones[0]
const sinPeriodo = revisiones[2]
const hoy = '2026-11-16'
const ayer = '2026-11-15'
const listo: Borrador = { ...borradorNuevo(hoy), instalacion: 'extintores', tipo: 'comprobacion', descripcion: 'Todo en orden' }

describe('tiposDe', () => {
  it('la guarda solo comprueba o avisa de una incidencia', () => {
    expect(tiposDe('guarda')).toEqual(['comprobacion', 'incidencia'])
  })
  it('una empresa no registra comprobaciones ni incidencias', () => {
    expect(tiposDe('empresa')).toEqual(['preventivo', 'correctivo', 'inspeccion', 'urgencia', 'elemento-nuevo'])
  })
  it('la administración, todos; la consulta, ninguno', () => {
    expect([...tiposDe('admin')].sort()).toEqual(Object.keys(NOMBRE_TIPO).sort())
    expect(tiposDe('admin')).toHaveLength(7)
    expect(tiposDe('consulta')).toEqual([])
  })
})

describe('revisionesDe', () => {
  it('la guarda solo ve las revisiones a su cargo', () => {
    expect(revisionesDe(revisiones, 'extintores', 'guarda', guarda).map(r => r.id)).toEqual(['r1'])
  })
  it('la administración ve todas las de la instalación', () => {
    expect(revisionesDe(revisiones, 'extintores', 'admin', null).map(r => r.id)).toEqual(['r1', 'r2'])
  })
  it('sin ficha de contacto no ve ninguna', () => {
    expect(revisionesDe(revisiones, 'caldera', 'empresa', null)).toEqual([])
  })
})

describe('sumarMeses', () => {
  it('suma meses y pasa de año', () => {
    expect(sumarMeses('2026-11-16', 3)).toBe('2027-02-16')
    expect(sumarMeses('2026-11-16', 12)).toBe('2027-11-16')
  })
  it('como PostgreSQL: el 31 de enero más un mes es el último día de febrero', () => {
    expect(sumarMeses('2026-01-31', 1)).toBe('2026-02-28')
    expect(sumarMeses('2028-01-31', 1)).toBe('2028-02-29')
  })
})

describe('hoyLocal', () => {
  it('usa la fecha del aparato', () => {
    expect(hoyLocal(new Date(2026, 10, 16, 0, 30))).toBe('2026-11-16')
  })
})

describe('borradorNuevo', () => {
  it('empieza con la fecha de hoy y nada más', () => {
    expect(borradorNuevo(hoy)).toEqual({
      fecha: hoy, instalacion: '', revision: '', tipo: '', descripcion: '', proxima: '', empresa: null, tecnico: '', horas: '', materiales: '',
    })
  })
})

describe('leerHoras', () => {
  it('vacío es que no se han escrito', () => {
    expect(leerHoras('')).toBeNull()
    expect(leerHoras('   ')).toBeNull()
  })
  it('admite la coma y el punto, y deja dos decimales como la base de datos', () => {
    expect(leerHoras('1,5')).toBe(1.5)
    expect(leerHoras(' 2 ')).toBe(2)
    expect(leerHoras('0.75')).toBe(0.75)
    expect(leerHoras(',5')).toBe(0.5)
    expect(leerHoras('0,333')).toBe(0.33)
    expect(leerHoras('9999,99')).toBe(9999.99)
  })
  it('lo que no es un número de horas no vale', () => {
    for (const mal of ['abc', '-1', '1,5 h', '1,2,3', '1e3', '10000']) expect(leerHoras(mal), mal).toBeNaN()
  })
})

describe('leerMateriales', () => {
  it('uno por línea, sin líneas vacías ni espacios de más', () => {
    expect(leerMateriales('Válvula de purga\n\n  Junta de goma  \n')).toEqual(['Válvula de purga', 'Junta de goma'])
    expect(leerMateriales('')).toEqual([])
  })
})

describe('mueveRevision', () => {
  const hecha = { ...conPeriodo, ultima: '2026-11-10' }
  it('una revisión que nunca se ha hecho la mueve cualquier parte', () => {
    expect(mueveRevision(conPeriodo, '2020-01-01')).toBe(true)
  })
  it('un parte del mismo día o posterior la mueve; uno anterior, no', () => {
    expect(mueveRevision(hecha, '2026-11-10')).toBe(true)
    expect(mueveRevision(hecha, hoy)).toBe(true)
    expect(mueveRevision(hecha, '2026-11-09')).toBe(false)
  })
})

describe('faltaEnParte', () => {
  it('pide dónde, qué y una frase', () => {
    expect(faltaEnParte(borradorNuevo(hoy), undefined, hoy, 'guarda')).toEqual({ motivo: expect.stringMatching(/Elige dónde/) })
    expect(faltaEnParte({ ...listo, descripcion: '   ' }, undefined, hoy, 'guarda')?.motivo).toMatch(/Elige dónde/)
  })
  it('un parte completo está listo', () => {
    expect(faltaEnParte(listo, conPeriodo, hoy, 'guarda')).toBeUndefined()
    expect(faltaEnParte({ ...listo, fecha: ayer }, conPeriodo, hoy, 'guarda')).toBeUndefined()
  })
  it('la fecha es obligatoria y no puede ser posterior a hoy', () => {
    expect(faltaEnParte({ ...listo, fecha: '' }, undefined, hoy, 'guarda')).toEqual({ motivo: expect.stringMatching(/Elige el día/), campo: 'fecha' })
    expect(faltaEnParte({ ...listo, fecha: '2026-11-17' }, undefined, hoy, 'guarda')).toEqual({ motivo: expect.stringMatching(/posterior a hoy/), campo: 'fecha' })
  })
  it('una revisión sin periodicidad pide una próxima fecha posterior a hoy', () => {
    expect(faltaEnParte(listo, sinPeriodo, hoy, 'admin')).toEqual({ motivo: expect.stringMatching(/próxima fecha/), campo: 'proxima' })
    expect(faltaEnParte({ ...listo, proxima: hoy }, sinPeriodo, hoy, 'admin')?.campo).toBe('proxima')
    expect(faltaEnParte({ ...listo, proxima: '2027-05-01' }, sinPeriodo, hoy, 'admin')).toBeUndefined()
  })
  it('aunque el parte sea de ayer, la próxima fecha tiene que ser posterior a hoy', () => {
    expect(faltaEnParte({ ...listo, fecha: ayer, proxima: hoy }, sinPeriodo, hoy, 'admin')?.campo).toBe('proxima')
  })
  it('si el parte no mueve la revisión, no pide la próxima fecha: no se usaría', () => {
    expect(faltaEnParte({ ...listo, fecha: ayer }, { ...sinPeriodo, ultima: hoy }, hoy, 'admin')).toBeUndefined()
  })
  it('una empresa tiene que poner el técnico; los demás, no', () => {
    expect(faltaEnParte(listo, undefined, hoy, 'empresa')).toEqual({ motivo: expect.stringMatching(/técnico/), campo: 'tecnico' })
    expect(faltaEnParte({ ...listo, tecnico: '   ' }, undefined, hoy, 'empresa')?.campo).toBe('tecnico')
    expect(faltaEnParte({ ...listo, tecnico: 'Técnico de Ejemplo' }, undefined, hoy, 'empresa')).toBeUndefined()
    expect(faltaEnParte(listo, undefined, hoy, 'admin')).toBeUndefined()
  })
  it('las horas, si se escriben, tienen que ser un número', () => {
    expect(faltaEnParte({ ...listo, horas: 'dos' }, undefined, hoy, 'guarda')).toEqual({ motivo: expect.stringMatching(/1,5/), campo: 'horas' })
    expect(faltaEnParte({ ...listo, horas: '2,5' }, undefined, hoy, 'guarda')).toBeUndefined()
  })
})

describe('la empresa del parte (#151)', () => {
  const instalaciones: Instalacion[] = [
    { id: 'caldera', nombre: 'Calefacción', empresa_id: calor }, { id: 'extintores', nombre: 'Incendios', empresa_id: 'c-extintores' },
    { id: 'cubierta', nombre: 'Cubierta', empresa_id: null },
    // Así la guardó en el móvil una versión anterior.
    { id: 'vieja', nombre: 'Instalación' },
  ]
  const empresas: Empresa[] = [{ id: calor, nombre: 'Calor Ficticio SL' }, { id: 'c-extintores', nombre: 'Extintores Ficticios SL' }]
  const en = (instalacion: string, empresa: string | null = null, tipo: Borrador['tipo'] = 'preventivo'): Borrador =>
    ({ ...listo, instalacion, empresa, tipo })
  const deQuien = (b: Borrador) => empresaDelParte(b, instalaciones, empresas)
  /** El borrador después de elegir esa empresa en el formulario. */
  const trasElegir = (b: Borrador, empresa: string): Borrador => ({ ...b, empresa: empresaElegida(b, empresa, instalaciones) })

  it('mientras no se elige otra, es la de la instalación', () => {
    expect(empresaDelParte(en('caldera'), instalaciones, empresas)).toBe(calor)
    for (const sin of ['cubierta', 'vieja', '']) expect(empresaDelParte(en(sin), instalaciones, empresas), sin).toBe('')
  })
  it('se puede elegir otra, o ninguna', () => {
    expect(empresaDelParte(en('caldera', 'c-extintores'), instalaciones, empresas)).toBe('c-extintores')
    expect(empresaDelParte(en('caldera', ''), instalaciones, empresas)).toBe('')
  })
  it('a quien no la puede decir no le sale ninguna', () => {
    expect(empresaDelParte(en('caldera'), instalaciones, [])).toBe('')
  })
  it('una empresa que ya no está no se manda: la base de datos rechazaría el parte', () => {
    expect(empresaDelParte(en('caldera', 'c-borrada'), instalaciones, empresas)).toBe('')
  })

  it('una comprobación o una incidencia empiezan sin empresa: nadie ha hecho un trabajo', () => {
    for (const tipo of tiposDe('admin')) {
      expect(deQuien(en('caldera', null, tipo)), tipo).toBe(tipo === 'comprobacion' || tipo === 'incidencia' ? '' : calor)
    }
    // Sin tipo todavía, la de la instalación.
    expect(deQuien(en('caldera', null, ''))).toBe(calor)
  })
  it('pero en esas dos también se puede elegir una', () => {
    for (const tipo of ['comprobacion', 'incidencia'] as const) expect(deQuien(trasElegir(en('caldera', null, tipo), calor)), tipo).toBe(calor)
  })
  it('la que elige la persona se respeta al cambiar de instalación y de tipo, las veces que sea', () => {
    const tipos = ['incidencia', 'correctivo', 'comprobacion', 'preventivo'] as const
    for (const elegida of ['c-extintores', '']) {
      let b = trasElegir(en('caldera'), elegida)
      for (const tipo of tipos) {
        b = { ...b, tipo, instalacion: 'cubierta' }
        expect(deQuien(b), `«${elegida}» con ${tipo}`).toBe(elegida)
      }
      expect(deQuien({ ...b, instalacion: 'caldera' })).toBe(elegida)
    }
    // También la de la instalación, si se ha elegido en una comprobación.
    expect(deQuien({ ...trasElegir(en('caldera', null, 'comprobacion'), calor), instalacion: 'extintores' })).toBe(calor)
  })
  it('volver a la que sale sola es como no haber elegido: sigue cambiando con la instalación y el tipo', () => {
    const b = trasElegir(trasElegir(en('caldera'), 'c-extintores'), calor)
    expect(b.empresa).toBeNull()
    expect(deQuien({ ...b, instalacion: 'extintores' })).toBe('c-extintores')
    expect(deQuien({ ...b, tipo: 'incidencia' })).toBe('')
  })
})

describe('leerDatosParte', () => {
  function supabaseFalso() {
    const pedidas: string[] = []
    const supabase = {
      from(tabla: string) {
        pedidas.push(tabla)
        const consulta = { select: () => consulta, neq: () => consulta, or: () => consulta, order: async () => ({ data: [{ id: tabla }], error: null }) }
        return consulta
      },
    } as unknown as SupabaseClient
    return { supabase, pedidas }
  }
  it('las empresas solo las pide la administración', async () => {
    const admin = supabaseFalso()
    expect((await leerDatosParte(admin.supabase, 'admin')).empresas).toEqual([{ id: 'contactos' }])
    for (const perfil of ['guarda', 'empresa'] as const) {
      const { supabase, pedidas } = supabaseFalso()
      expect(await leerDatosParte(supabase, perfil)).not.toHaveProperty('empresas')
      expect(pedidas).toEqual(['instalaciones', 'revisiones'])
    }
  })
})

describe('borradorDeFila', () => {
  it('devuelve lo que se rellenó: con él, filaParte da la misma fila', () => {
    const b: Borrador = {
      ...listo, fecha: ayer, instalacion: 'caldera', revision: 'r3', proxima: '2027-05-01',
      empresa: calor, tecnico: 'Técnico de Ejemplo', horas: '1,5', materiales: 'Válvula de purga\nJunta de goma',
    }
    const fila = filaParte('id-1', b, sinPeriodo, null, calor)
    expect(borradorDeFila(fila)).toEqual(b)
    expect(filaParte('id-1', borradorDeFila(fila), sinPeriodo, null, calor)).toEqual(fila)
  })
  it('si se envió sin empresa, sigue sin ella: no vuelve a salir la de la instalación (#151)', () => {
    expect(borradorDeFila(filaParte('id-1', listo, undefined)).empresa).toBe('')
  })
  it('las horas vuelven con coma, y sin horas queda vacío', () => {
    expect(borradorDeFila(filaParte('id-1', { ...listo, horas: '2.25' }, undefined)).horas).toBe('2,25')
    expect(borradorDeFila(filaParte('id-1', listo, undefined)).horas).toBe('')
  })
  it('un parte que guardó la versión anterior, sin técnico, horas, materiales ni empresa, los deja vacíos', () => {
    const vieja = {
      id: 'p1', instalacion_id: 'extintores', fecha: hoy, tipo: 'comprobacion', descripcion: 'Todo en orden',
      revision_id: null, proxima_revision: null, certificado_id: null,
    } as unknown as FilaParte
    expect(borradorDeFila(vieja)).toEqual({ ...listo, revision: '', proxima: '' })
  })
})

describe('filaParte', () => {
  it('lleva el identificador del móvil, la fecha y la descripción sin espacios de más', () => {
    const fila = filaParte('id-1', { ...listo, descripcion: '  Todo en orden ' }, undefined)
    expect(fila).toEqual({
      id: 'id-1', instalacion_id: 'extintores', fecha: hoy, tipo: 'comprobacion', descripcion: 'Todo en orden',
      tecnico: null, horas: null, materiales: [], revision_id: null, proxima_revision: null, certificado_id: null,
      empresa_id: null,
    })
  })
  it('lleva la fecha elegida, el técnico, las horas y los materiales', () => {
    const fila = filaParte('id-1', {
      ...listo, fecha: ayer, tecnico: '  Técnico de Ejemplo ', horas: '1,5', materiales: 'Válvula de purga\nJunta de goma',
    }, undefined)
    expect(fila).toMatchObject({ fecha: ayer, tecnico: 'Técnico de Ejemplo', horas: 1.5, materiales: ['Válvula de purga', 'Junta de goma'] })
  })
  it('apunta el certificado, si lo lleva', () => {
    expect(filaParte('id-1', listo, undefined, 'c1').certificado_id).toBe('c1')
  })
  it('lleva la empresa que dice la administración (#151)', () => {
    expect(filaParte('id-1', listo, undefined, null, calor).empresa_id).toBe(calor)
    expect(filaParte('id-1', listo, undefined, null, '').empresa_id).toBeNull()
  })
  it('con periodicidad no manda la próxima fecha: la calcula la base de datos', () => {
    const fila = filaParte('id-1', { ...listo, revision: 'r1', proxima: '2030-01-01' }, conPeriodo)
    expect(fila.revision_id).toBe('r1')
    expect(fila.proxima_revision).toBeNull()
  })
  it('sin periodicidad manda la próxima fecha que ha puesto la persona', () => {
    expect(filaParte('id-1', { ...listo, proxima: '2027-05-01' }, sinPeriodo).proxima_revision).toBe('2027-05-01')
  })
  it('si el parte no mueve la revisión, no manda la próxima fecha', () => {
    expect(filaParte('id-1', { ...listo, fecha: ayer, proxima: '2027-05-01' }, { ...sinPeriodo, ultima: hoy }).proxima_revision).toBeNull()
  })
})

const certificado: Certificado = {
  id: 'c1', archivo: new Blob(['%PDF-1.7 ficticio'], { type: 'application/pdf' }), nombre: 'revisión.pdf',
  titulo: 'Certificado: preventivo en Calefacción', fecha: hoy, instalacion: 'caldera',
}

/** Un error de la función como los de la librería: con la respuesta en `context`. */
const errorFuncion = (status: number, cuerpo?: object) =>
  ({ context: new Response(cuerpo ? JSON.stringify(cuerpo) : 'x', { status }) })

describe('certificado', () => {
  it('lo adjuntan la administración y las empresas; la guarda y la consulta, no', () => {
    expect(puedeAdjuntarCertificado('admin')).toBe(true)
    expect(puedeAdjuntarCertificado('empresa')).toBe(true)
    expect(puedeAdjuntarCertificado('guarda')).toBe(false)
    expect(puedeAdjuntarCertificado('consulta')).toBe(false)
  })
  it('su título dice qué se hizo y dónde, en 200 letras como mucho', () => {
    expect(tituloCertificado('correctivo', 'Calefacción')).toBe('Certificado: reparación en Calefacción')
    expect(tituloCertificado('elemento-nuevo', 'Calefacción')).toBe('Certificado: elemento nuevo en Calefacción')
    expect(tituloCertificado('preventivo', 'x'.repeat(300))).toHaveLength(200)
  })
  it('solo vale un PDF', async () => {
    expect(await leerCertificado(new File(['hola'], 'nota.txt'))).toEqual({ error: 'No es un PDF. Desde la web solo se suben PDF.' })
    const leido = await leerCertificado(new File(['%PDF-1.7 ficticio'], 'cert.pdf'))
    expect('copia' in leido && await leido.copia.text()).toBe('%PDF-1.7 ficticio')
  })
  it('se archiva como certificado de la instalación del parte', () => {
    const datos = formularioCertificado(certificado)
    expect([datos.get('id'), datos.get('tipo'), datos.get('fecha'), datos.getAll('instalaciones')])
      .toEqual(['c1', 'certificado', hoy, ['caldera']])
    expect((datos.get('archivo') as File).name).toBe('revisión.pdf')
  })
})

describe('clasificarFuncion', () => {
  it('sin respuesta es la red: se reintenta', async () => {
    expect(await clasificarFuncion(new Error('Failed to send a request'))).toEqual({ tipo: 'sin-conexion' })
  })
  it('la sesión y los fallos del servidor se reintentan', async () => {
    for (const status of [401, 408, 429, 500, 503]) expect((await clasificarFuncion(errorFuncion(status))).tipo).toBe('sin-conexion')
  })
  it('lo demás es un rechazo, con el motivo que da la función', async () => {
    const que = 'El certificado no se ha podido archivar'
    expect(await clasificarFuncion(errorFuncion(403, { error: 'No tienes permiso para archivar este documento.' }), que)).toEqual({
      tipo: 'rechazado', motivo: 'El certificado no se ha podido archivar: No tienes permiso para archivar este documento.',
    })
    expect(await clasificarFuncion(errorFuncion(413), que)).toEqual({
      tipo: 'rechazado', motivo: 'El certificado no se ha podido archivar: la función respondió 413',
    })
  })
  it('sin decir qué no ha llegado, el motivo es solo lo que dice la función', async () => {
    expect(await clasificarFuncion(errorFuncion(403, { error: 'Ese parte no es tuyo.' }))).toEqual({ tipo: 'rechazado', motivo: 'Ese parte no es tuyo.' })
  })
})

describe('fotos', () => {
  it('se reducen a 1600 píxeles por el lado largo, sin deformarse', () => {
    expect(medidas(4000, 3000)).toEqual({ ancho: 1600, alto: 1200 })
    expect(medidas(3000, 4000)).toEqual({ ancho: 1200, alto: 1600 })
  })
  it('una foto pequeña no se agranda', () => {
    expect(medidas(800, 600)).toEqual({ ancho: 800, alto: 600 })
  })
  it('se envían con su identificador y el de su parte, sin el nombre original', () => {
    const datos = formularioFoto({ id: 'f1', archivo: new Blob(['jpeg']), nombre: 'IMG_0042 de Ana.jpg' }, 'p1')
    expect([datos.get('id'), datos.get('parte')]).toEqual(['f1', 'p1'])
    expect((datos.get('archivo') as File).name).toBe('f1.jpg')
  })
  it('los mensajes dicen lo que lleva el parte', () => {
    expect(loQueLleva(false, 0)).toBe('')
    expect(loQueLleva(true, 0)).toBe('su certificado')
    expect(loQueLleva(false, 1)).toBe('una foto')
    expect(loQueLleva(true, 3)).toBe('su certificado y 3 fotos')
  })
})

/**
 * Un Supabase de mentira que apunta, en orden, qué le llega: el certificado, el parte y las fotos.
 * `errores` dice qué responde la función a un identificador, en vez de bien.
 */
function supabaseDeMentira(errorCertificado?: object, errores: Record<string, object> = {}) {
  const llegadas: string[] = []
  const supabase = {
    functions: {
      invoke: async (_nombre: string, { body }: { body: FormData }) => {
        const id = String(body.get('id'))
        if (body.has('parte')) {
          llegadas.push(`foto ${id} de ${body.get('parte')}`)
          return { error: errores[id] ?? null }
        }
        llegadas.push(`certificado ${id}`)
        return { error: errorCertificado ?? null }
      },
    },
    from: () => ({
      upsert: (f: { id: string }) => ({
        abortSignal: async () => { llegadas.push(`parte ${f.id}`); return { error: null } },
      }),
    }),
  } as unknown as SupabaseClient
  return { supabase, llegadas }
}

describe('enviarParte', () => {
  const fila = filaParte('p1', listo, undefined, 'c1')
  it('envía primero el certificado y después el parte', async () => {
    const { supabase, llegadas } = supabaseDeMentira()
    expect(await enviarParte(supabase, fila, certificado)).toEqual({ tipo: 'enviado' })
    expect(llegadas).toEqual(['certificado c1', 'parte p1'])
  })
  it('si el certificado no llega, el parte tampoco se envía', async () => {
    const { supabase, llegadas } = supabaseDeMentira(errorFuncion(503))
    expect(await enviarParte(supabase, fila, certificado)).toEqual({ tipo: 'sin-conexion' })
    expect(llegadas).toEqual(['certificado c1'])
  })
  it('se envía también en los navegadores que no tienen AbortSignal.timeout, como Safari 15', async () => {
    const timeout = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout')!
    Reflect.deleteProperty(AbortSignal, 'timeout')
    try {
      const { supabase, llegadas } = supabaseDeMentira()
      expect(await enviarParte(supabase, filaParte('p3', listo, undefined, hoy))).toEqual({ tipo: 'enviado' })
      expect(llegadas).toEqual(['parte p3'])
    } finally {
      Object.defineProperty(AbortSignal, 'timeout', timeout)
    }
  })
  it('sin certificado, solo el parte', async () => {
    const { supabase, llegadas } = supabaseDeMentira()
    await enviarParte(supabase, filaParte('p2', listo, undefined))
    expect(llegadas).toEqual(['parte p2'])
  })

  const foto = (id: string): Foto => ({ id, archivo: new Blob(['jpeg']), nombre: `${id}.jpg` })

  it('las fotos van después del parte, una a una, y avisa de cada cosa que llega', async () => {
    const { supabase, llegadas } = supabaseDeMentira()
    const avisos: Llegada[] = []
    const r = await enviarParte(supabase, fila, certificado, [foto('f1'), foto('f2')], async l => { avisos.push(l) })
    expect(r).toEqual({ tipo: 'enviado' })
    expect(llegadas).toEqual(['certificado c1', 'parte p1', 'foto f1 de p1', 'foto f2 de p1'])
    expect(avisos).toEqual([{ que: 'certificado' }, { que: 'parte' }, { que: 'foto', id: 'f1' }, { que: 'foto', id: 'f2' }])
  })
  it('si se corta la red en una foto, para ahí: las que faltan van en el siguiente intento', async () => {
    const { supabase, llegadas } = supabaseDeMentira(undefined, { f1: errorFuncion(503) })
    const avisos: Llegada[] = []
    const r = await enviarParte(supabase, filaParte('p2', listo, undefined), undefined, [foto('f1'), foto('f2')], async l => { avisos.push(l) })
    expect(r).toEqual({ tipo: 'sin-conexion' })
    expect(llegadas).toEqual(['parte p2', 'foto f1 de p2'])
    expect(avisos).toEqual([{ que: 'parte' }])
  })
  it('si se rechaza una foto, el parte cuenta como enviado, con un aviso, y siguen las demás', async () => {
    const plazo = errorFuncion(403, { error: 'Ese parte se recibió hace más de 7 días y ya no admite fotos.' })
    const { supabase, llegadas } = supabaseDeMentira(undefined, { f1: plazo })
    const r = await enviarParte(supabase, filaParte('p2', listo, undefined), undefined, [foto('f1'), foto('f2')])
    expect(r).toEqual({
      tipo: 'enviado',
      aviso: 'El parte ha llegado, pero una foto no se ha podido añadir: Ese parte se recibió hace más de 7 días y ya no admite fotos.',
    })
    expect(llegadas).toEqual(['parte p2', 'foto f1 de p2', 'foto f2 de p2'])
  })
  it('si se rechazan varias por lo mismo, el motivo se dice una vez', async () => {
    // Cada foto tiene su propia respuesta: una respuesta solo se puede leer una vez.
    const plazo = () => errorFuncion(403, { error: 'Ese parte se recibió hace más de 7 días y ya no admite fotos.' })
    const { supabase } = supabaseDeMentira(undefined, { f1: plazo(), f2: plazo() })
    const r = await enviarParte(supabase, filaParte('p2', listo, undefined), undefined, [foto('f1'), foto('f2')])
    expect(r).toEqual({
      tipo: 'enviado',
      aviso: 'El parte ha llegado, pero 2 fotos no se han podido añadir: Ese parte se recibió hace más de 7 días y ya no admite fotos.',
    })
  })
  it('si el parte ya había llegado, solo envía las fotos que faltan', async () => {
    const { supabase, llegadas } = supabaseDeMentira()
    const avisos: Llegada[] = []
    const r = await enviarParte(supabase, fila, certificado, [foto('f2')], async l => { avisos.push(l) }, true)
    expect(r).toEqual({ tipo: 'enviado' })
    // Ni el certificado ni el parte: así la base de datos no vuelve a comprobar el permiso del parte.
    expect(llegadas).toEqual(['foto f2 de p1'])
    expect(avisos).toEqual([{ que: 'foto', id: 'f2' }])
  })
  it('si el parte no llega, las fotos no se envían', async () => {
    const { supabase, llegadas } = supabaseDeMentira(errorFuncion(503))
    expect(await enviarParte(supabase, fila, certificado, [foto('f1')])).toEqual({ tipo: 'sin-conexion' })
    expect(llegadas).toEqual(['certificado c1'])
  })
})

describe('instalacionDelEnlace', () => {
  it('lee la instalación del enlace del QR', () => {
    expect(instalacionDelEnlace('?instalacion=17b0d1ce-27f1-5213-a55e-2c4f054f1276')).toBe('17b0d1ce-27f1-5213-a55e-2c4f054f1276')
    expect(instalacionDelEnlace('?instalacion=abc&equipo=2')).toBe('abc')
  })
  it('sin instalación en el enlace devuelve vacío', () => {
    expect(instalacionDelEnlace('')).toBe('')
    expect(instalacionDelEnlace('?equipo=2')).toBe('')
    expect(instalacionDelEnlace('?instalacion=')).toBe('')
  })
})
