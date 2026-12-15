// Un Supabase de mentira para los tests de extremo a extremo.
//
// Contesta, desde el propio test, las peticiones que la web hace a Supabase, con datos ficticios.
// Como la base de datos de verdad, ignora un parte cuyo identificador ya tiene (`on conflict do nothing`).
// Así se comprueba lo que importa en la 1.7: cuántas veces llega cada parte.
// También contesta por la función «archivos», para los certificados y las fotos de los partes,
// y para bajar los documentos del Archivo.

import { type BrowserContext, expect, type Page, type Route } from '@playwright/test'
import { limpiar } from '../../supabase/functions/_compartido/nombres.ts'
import { leerCabeceraJpeg } from '../src/cabecera-jpeg.ts'

export const SUPABASE = 'http://supabase.prueba'
const GUARDA = '33333333-3333-4333-8333-333333333333'

/** Cómo contesta al enviar un parte. */
export type Modo =
  /** Lo guarda y responde bien. */
  | 'aceptar'
  /** Lo guarda, pero la respuesta no llega: como si se cortara la cobertura justo después. */
  | 'perder-respuesta'
  /** Lo rechaza como la base de datos cuando no hay permiso. */
  | 'rechazar'

/** Cómo contesta al subir una foto. */
export type ModoFotos =
  /** La guarda y responde bien. */
  | 'aceptar'
  /** La rechaza como la función cuando el parte se recibió hace más de 7 días. */
  | 'fuera-de-plazo'

/**
 * Con qué perfil entra el test. La guarda no puede adjuntar certificados; la administración, sí.
 * La consulta solo mira, y la empresa es Calor Ficticio SL.
 */
export type PerfilFalso = 'guarda' | 'admin' | 'consulta' | 'empresa'

const USUARIOS: Record<PerfilFalso, { id: string; nombre: string; perfil: PerfilFalso; edificio_id: string; contacto_id: string | null }> = {
  guarda: { id: 'u-guarda', nombre: 'Guarda de Ejemplo', perfil: 'guarda', edificio_id: 'e1', contacto_id: 'c-guarda' },
  admin: { id: 'u-admin', nombre: 'Administración de Ejemplo', perfil: 'admin', edificio_id: 'e1', contacto_id: null },
  consulta: { id: 'u-consulta', nombre: 'Vocal de Ejemplo', perfil: 'consulta', edificio_id: 'e1', contacto_id: null },
  empresa: { id: 'u-calor', nombre: 'Calor Ficticio SL', perfil: 'empresa', edificio_id: 'e1', contacto_id: 'c-calor' },
}

/** Una fecha a tantos días de hoy, como 2026-11-23. */
const aDias = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10)

/** La ficha del edificio, inventada, con lo que se puede cambiar desde la aplicación. Sin el repositorio. */
const EDIFICIO = {
  id: 'e1', nombre: 'Albergue de Ejemplo (ficticio)', tipo: 'alojamiento-colectivo', via: 'Paraje Ficticio, s/n',
  municipio: 'Villaficticia', provincia: 'Ejemplo', codigo_postal: null, referencia_catastral: null, ano_construccion: 1975,
  ano_ultima_reforma: 2021, capacidad_personas: 40, propiedad: 'Ayuntamiento de Villaficticia', gestion: 'Asociación Ficticia de Montaña',
  temporada_apertura: 'abril', temporada_cierre: 'noviembre', notas: null,
}

const TABLAS: Record<string, unknown[]> = {
  instalaciones: [
    { id: 'i-incendios', nombre: 'Protección contra incendios', tipo_id: 'contraincendios', estado: 'activa', empresa_id: null },
    { id: 'i-calor', nombre: 'Calefacción y agua caliente', tipo_id: 'calefaccion-acs', estado: 'activa', empresa_id: 'c-calor' },
  ],
  tipos_instalacion: [
    { id: 'calefaccion-acs', nombre: 'Calefacción y agua caliente' }, { id: 'contraincendios', nombre: 'Contraincendios' },
    { id: 'electricidad', nombre: 'Electricidad' },
  ],
  // De serie: sin edificio.
  tipos_documento: [
    { id: 'certificado', nombre: 'Certificado', edificio_id: null }, { id: 'contrato-mantenimiento', nombre: 'Contrato de mantenimiento', edificio_id: null },
    { id: 'licencia', nombre: 'Licencia', edificio_id: null },
  ],
  // Una vence en 6 días: sale en los avisos de Inicio. La otra, en 4 meses: solo entre las próximas.
  revisiones: [{
    id: 'r-extintores', instalacion_id: 'i-incendios', descripcion: 'Revisión de extintores y equipos por el titular',
    periodicidad_meses: 3, responsable_id: 'c-guarda', proxima: aDias(6),
  }, {
    id: 'r-anual', instalacion_id: 'i-incendios', descripcion: 'Revisión anual por empresa mantenedora',
    periodicidad_meses: 12, responsable_id: 'c-extintores', proxima: aDias(120),
  }],
  // Lo que pide la plantilla a cada tipo de instalación: a la caldera, 3 documentos; a los extintores, 2.
  // Con los 3 que faltan, la documentación está completa en un 40 % (#125).
  plantilla_documentos: [
    { tipo_instalacion_id: 'calefaccion-acs' }, { tipo_instalacion_id: 'calefaccion-acs' }, { tipo_instalacion_id: 'calefaccion-acs' },
    { tipo_instalacion_id: 'contraincendios' }, { tipo_instalacion_id: 'contraincendios' },
  ],
  // Lo que pide la plantilla y falta: 3 documentos en 2 instalaciones.
  huecos: [
    { instalacion_id: 'i-calor', instalacion: 'Calefacción y agua caliente', tipo_documento_id: 'contrato-mantenimiento', falta: 'Contrato de mantenimiento' },
    { instalacion_id: 'i-calor', instalacion: 'Calefacción y agua caliente', tipo_documento_id: 'certificado-instalacion', falta: 'Certificado de instalación' },
    { instalacion_id: 'i-incendios', instalacion: 'Protección contra incendios', tipo_documento_id: 'plano-evacuacion', falta: 'Plano de evacuación' },
  ],
}

/**
 * La vista `avisos`, como la daría la base de datos con los documentos y revisiones de ejemplo: el contrato
 * caducado, la revisión que vence en 6 días y el certificado que caduca en 40, que Inicio no enseña.
 */
const avisosDeEjemplo = () => [
  { clase: 'documento', referencia_id: 'd-calor', titulo: 'Contrato de calefacción', fecha: aDias(-30), estado: 'vencido', instalacion_id: null, instalacion: 'Calefacción y agua caliente' },
  { clase: 'revision', referencia_id: 'r-extintores', titulo: 'Revisión de extintores y equipos por el titular', fecha: aDias(6), estado: 'pronto', instalacion_id: 'i-incendios', instalacion: 'Protección contra incendios' },
  { clase: 'documento', referencia_id: 'd-extintores', titulo: 'Revisión anual de extintores', fecha: aDias(40), estado: 'pronto', instalacion_id: null, instalacion: 'Protección contra incendios' },
]

/** Lo que tiene un parte que no lleva nada más que la frase. */
const SIN_FICHA = { horas: null, materiales: [], revision_id: null, proxima_revision: null, certificado_id: null }

/**
 * Seis partes ya recibidos, de más nuevo a más viejo. Inicio enseña los cinco primeros.
 * El primero es de Calor Ficticio SL, pero lo escribió otro técnico, no la cuenta con la que entra el test.
 * Lleva horas, un material y el certificado de la caldera. El anual de extintores cierra una revisión.
 */
const partesDeEjemplo = () => [
  ['p-purga', 'i-calor', -3, 'correctivo', 'tecnico', 'u-tecnico-calor', 'c-calor', 'Técnico de Ejemplo', 'Purga del circuito y ajuste de presión.'],
  ['p-extintores', 'i-incendios', -10, 'comprobacion', 'guarda', 'u-guarda', null, null, 'Revisión visual de extintores y accesos.'],
  ['p-arranque', 'i-calor', -20, 'comprobacion', 'guarda', 'u-guarda', null, null, 'Prueba de arranque antes de temporada fría.'],
  ['p-anual', 'i-incendios', -30, 'preventivo', 'tecnico', null, 'c-extintores', null, 'Revisión anual de extintores.'],
  ['p-admin', 'i-calor', -40, 'inspeccion', 'administrador', 'u-admin', null, null, 'Inspección del cuarto de calderas.'],
  ['p-luces', 'i-incendios', -60, 'comprobacion', 'guarda', 'u-guarda', null, null, 'Comprobación de luces de emergencia.'],
].map(([id, instalacion_id, dias, tipo, autor_rol, autor_id, empresa_id, tecnico, descripcion]) => ({
  ...SIN_FICHA, id, instalacion_id, fecha: aDias(dias as number), tipo, autor_rol, autor_id, empresa_id, tecnico, descripcion,
  recibido_en: `${aDias(dias as number)}T10:00:00Z`,
  ...{
    'p-purga': { horas: 1.5, materiales: ['Válvula de purga'], certificado_id: 'd-caldera' },
    'p-anual': { revision_id: 'r-anual' },
  }[id as string],
}))

/** Un documento del Archivo, como lo devuelve la base de datos con sus instalaciones. */
export interface DocumentoFalso {
  id: string; tipo_id: string; titulo: string; fecha: string; emisor: string; caduca: string | null
  nombre_original: string; eliminado_en: string | null; eliminado_por: string | null
  /** Quién lo subió. El contrato caducado lo subió la cuenta de Calor Ficticio SL: es suyo, para su Inicio (#125). */
  subido_por?: string | null
  documento_instalaciones: { instalacion_id: string }[]
}

/** Unos documentos ficticios: uno caducado, uno que caduca pronto, uno vigente y uno de todo el edificio. */
const documentosDeEjemplo = (): DocumentoFalso[] => [
  ['d-calor', 'contrato-mantenimiento', 'Contrato de calefacción', aDias(-400), 'Calor Ficticio SL', aDias(-30), 'contrato_calefaccion.pdf', ['i-calor']],
  ['d-extintores', 'certificado', 'Revisión anual de extintores', aDias(-300), 'Extintores Ficticios SL', aDias(40), 'extintores ultima.pdf', ['i-incendios']],
  ['d-caldera', 'certificado', 'Revisión de la caldera', aDias(-20), 'Calor Ficticio SL', aDias(345), 'scan0015.pdf', ['i-calor']],
  ['d-licencia', 'licencia', 'Licencia de actividad', '2021-06-02', 'Ayuntamiento de Villaficticia', null, 'scan0013.pdf', []],
].map(([id, tipo_id, titulo, fecha, emisor, caduca, nombre_original, instalaciones]) => ({
  id, tipo_id, titulo, fecha, emisor, caduca, nombre_original, eliminado_en: null, eliminado_por: null,
  subido_por: id === 'd-calor' ? 'u-calor' : 'u-admin',
  documento_instalaciones: (instalaciones as string[]).map(instalacion_id => ({ instalacion_id })),
}) as DocumentoFalso)

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

/** Una sesión con forma de verdad, que no caduca durante el test. Supabase no la comprueba aquí: no hay Supabase. */
function sesion() {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const exp = Math.floor(Date.now() / 1000) + 24 * 3600
  return {
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: GUARDA, role: 'authenticated', exp })}.firma`,
    refresh_token: 'renovar', token_type: 'bearer', expires_in: 24 * 3600, expires_at: exp,
    user: { id: GUARDA, aud: 'authenticated', role: 'authenticated', email: 'guarda@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
  }
}

export class SupabaseFalso {
  /** Los partes guardados, por identificador. */
  partes = new Map<string, Record<string, unknown>>()
  /** Cada envío de un parte que ha llegado al servidor, con su identificador. Incluye los repetidos. */
  envios: string[] = []
  /** Lo que llega al servidor, en orden: «certificado <id>», «parte <id>» o «foto <id>». */
  llegadas: string[] = []
  /** Los certificados guardados, por identificador, con su ficha. */
  certificados = new Map<string, Record<string, string | string[]>>()
  /** Las fotos guardadas, por identificador: su parte y sus bytes tal como llegan. Un test puede poner más. */
  fotos = new Map<string, { parte: string; bytes: Buffer }>()
  /** Las fotos que se han pedido para verlas, en orden. */
  fotosBajadas: string[] = []
  /** Partes antiguos, además de los de ejemplo, para ver la lista por páginas. Ver anadirPartesViejos. */
  partesViejos: Record<string, unknown>[] = []
  /** Los documentos del Archivo y de la Papelera. Se cambian al mandarlos a la papelera o recuperarlos. */
  documentos = documentosDeEjemplo()
  /**
   * Las instalaciones del edificio. Un test puede añadir más. Cada una, copiada: al cambiarla, Object.assign no debe
   * tocar la de ejemplo, que comparten los tests que van después en el mismo proceso.
   */
  instalaciones = TABLAS.instalaciones.map(i => ({ ...i as object })) as Record<string, unknown>[]
  /** Las revisiones previstas de todas las instalaciones. Se borran con ella. Un test puede añadir más. */
  revisionesPrevistas = TABLAS.revisiones.map(r => ({ fuente: 'pendiente', verificado: false, ultima: null, ...r as object })) as
    Record<string, unknown>[]
  /** Las empresas y personas del edificio. Se añaden al crear una empresa desde Instalaciones. */
  contactos: Record<string, unknown>[] = [
    { id: 'c-guarda', nombre: 'Guarda de Ejemplo', tipo: 'persona', rol: 'guarda' },
    { id: 'c-calor', nombre: 'Calor Ficticio SL', tipo: 'empresa', rol: 'mantenedora' },
    { id: 'c-extintores', nombre: 'Extintores Ficticios SL', tipo: 'empresa', rol: 'mantenedora' },
  ]
  /** Los tipos de documento: los de serie, y los propios que se añadan desde Configuración. */
  tiposDocumento = [...TABLAS.tipos_documento] as Record<string, unknown>[]
  /** Los nombres con los que se ha pedido un tipo a `tipo_documento_para`, en orden. */
  tiposPedidos: string[] = []
  /** Si no está vacío, `tipo_documento_para` contesta con este error. */
  errorTipo = ''
  /** La ficha del edificio. Se cambia desde Configuración. */
  edificio: Record<string, unknown> = { ...EDIFICIO }
  /** Lo que devuelve la vista `avisos`. Un test puede vaciarla. */
  avisos: Record<string, unknown>[] = avisosDeEjemplo()
  /** La lista de Configuración › Usuarios. */
  usuarios: Record<string, unknown>[] = [{
    id: 'u-admin', nombre: 'Administración de Ejemplo', email: 'admin@example.com', perfil: 'admin', contacto_id: null,
    acceso_caduca: null, activo: true, ultimo_acceso: '2026-12-01T10:00:00Z',
  }]
  /** Lo que ha recibido la función «usuarios», en orden. */
  invitaciones: Record<string, string>[] = []
  /** Si no está vacío, la función «usuarios» contesta con este error. */
  errorInvitar = ''
  /** Cuántas veces se ha apuntado el acceso. */
  accesos = 0
  /** Los documentos que se han bajado, por identificador, en orden. */
  bajados: string[] = []
  modo: Modo = 'aceptar'
  modoFotos: ModoFotos = 'aceptar'
  /**
   * El día de hoy para este Supabase, si no es el de verdad. Como la base de datos (#94), no admite un parte
   * con fecha posterior a mañana. Con un hoy atrasado, se prueba un móvil con el reloj adelantado.
   */
  hoy?: string
  /** Peticiones que no sabe contestar. Si hay alguna, el test lo dice. */
  desconocidas: string[] = []
  private contexto?: BrowserContext
  private sinRed = false
  private perfil: PerfilFalso

  constructor(perfil: PerfilFalso = 'guarda') {
    this.perfil = perfil
  }

  /**
   * Corta o devuelve la red. Playwright deja el navegador sin conexión, pero sigue pasando las peticiones
   * a este Supabase de mentira, así que también tiene que dejar de contestar.
   */
  async red(hay: boolean) {
    this.sinRed = !hay
    await this.contexto?.setOffline(!hay)
  }

  /** Contesta por Supabase en todo el contexto y deja la sesión de la guarda en el navegador. */
  async instalar(contexto: BrowserContext) {
    await contexto.addInitScript(([clave, valor]) => {
      // Solo la primera vez: si el test recarga la página, la sesión ya está.
      if (!localStorage.getItem(clave)) localStorage.setItem(clave, valor)
    }, ['sb-supabase-auth-token', JSON.stringify(sesion())])
    this.contexto = contexto
    await contexto.route(`${SUPABASE}/**`, ruta => this.contestar(ruta))
  }

  private async contestar(ruta: Route) {
    const peticion = ruta.request()
    const url = new URL(peticion.url())
    if (this.sinRed) return ruta.abort('internetdisconnected')
    if (peticion.method() === 'OPTIONS') return ruta.fulfill({ status: 204, headers: CORS })

    const tabla = url.pathname.match(/^\/rest\/v1\/(\w+)$/)?.[1]
    // Por auth_id, la aplicación pide la ficha de quien ha entrado. Sin él, la lista de usuarios.
    const filas = tabla === 'usuarios' ? (url.searchParams.has('auth_id') ? [USUARIOS[this.perfil]] : this.usuarios)
      : tabla === 'instalaciones' ? this.instalaciones
      : tabla === 'avisos' ? this.avisos
      // Instalaciones pide solo las empresas mantenedoras (rol=eq.mantenedora). Usuarios e Inicio, todos.
      // El formulario de parte, las empresas y quien mantiene alguna instalación (#151).
      : tabla === 'contactos' ? this.contactos.filter(c =>
        (!url.searchParams.has('rol') || url.searchParams.get('rol') === `eq.${c.rol}`)
        && (url.searchParams.get('or') !== '(tipo.eq.empresa,rol.eq.mantenedora)' || c.tipo === 'empresa' || c.rol === 'mantenedora'))
      : tabla === 'tipos_documento' ? this.tiposDocumento
      : tabla === 'edificios' ? [this.edificio]
      : tabla && TABLAS[tabla]
    if (tabla === 'partes' && peticion.method() === 'GET') return this.contestarPartes(ruta, url)
    // La pantalla Instalaciones pide además cuántos documentos, partes y revisiones tiene cada una.
    if (tabla === 'instalaciones' && (peticion.method() !== 'GET' || url.searchParams.get('select')?.includes('(count)'))) {
      return this.contestarInstalaciones(ruta, url)
    }
    if (tabla === 'revisiones') return this.contestarRevisiones(ruta, url)
    // Empresas y personas pide además dónde se usa cada uno, y los cambia y los borra.
    if (tabla === 'contactos' && (['PATCH', 'DELETE'].includes(peticion.method()) || url.searchParams.get('select')?.includes('(count)'))) {
      return this.contestarContactos(ruta, url)
    }
    if (tabla === 'contactos' && peticion.method() === 'POST') {
      const contacto = { id: `c-${this.contactos.length}`, ...peticion.postDataJSON() as Record<string, unknown> }
      this.contactos.push(contacto)
      return ruta.fulfill({ status: 201, headers: CORS, json: { id: contacto.id } })
    }
    // Tipos de documento pide además cuántos documentos tiene cada uno, y los añade, los cambia y los borra.
    if (tabla === 'tipos_documento' && (peticion.method() !== 'GET' || url.searchParams.get('select')?.includes('(count)'))) {
      return this.contestarTipos(ruta, url)
    }
    if (tabla === 'edificios' && peticion.method() === 'PATCH') return this.cambiarEdificio(ruta)

    if (filas && peticion.method() === 'GET') {
      // Con .maybeSingle() la librería pide un solo objeto.
      const unoSolo = (peticion.headers().accept ?? '').includes('vnd.pgrst.object')
      return ruta.fulfill({ status: 200, headers: CORS, json: unoSolo ? filas[0] : filas })
    }

    if (tabla === 'documentos') return this.contestarDocumentos(ruta, url)

    if (url.pathname === '/rest/v1/rpc/anotar_acceso') {
      this.accesos++
      return ruta.fulfill({ status: 204, headers: CORS, body: '' })
    }

    if (url.pathname === '/rest/v1/rpc/tipo_documento_para') return this.darTipo(ruta)

    if (tabla === 'usuarios' && peticion.method() === 'PATCH') {
      const usuario = this.usuarios.find(u => `eq.${u.id}` === url.searchParams.get('id'))
      const cambios = peticion.postDataJSON() as Record<string, unknown>
      // Como proteger_ultimo_admin, con una sola persona administradora.
      if (usuario?.perfil === 'admin' && (cambios.activo === false || (cambios.perfil ?? 'admin') !== 'admin')) {
        return ruta.fulfill({ status: 400, headers: CORS, json: { code: 'P0001', message: 'El edificio debe conservar al menos una persona administradora activa', details: null, hint: null } })
      }
      if (usuario) Object.assign(usuario, cambios)
      return ruta.fulfill({ status: 204, headers: { ...CORS, 'access-control-expose-headers': 'content-range', 'content-range': `*/${usuario ? 1 : 0}` }, body: '' })
    }

    if (url.pathname === '/functions/v1/usuarios') {
      if (this.errorInvitar) return ruta.fulfill({ status: 409, headers: CORS, json: { error: this.errorInvitar } })
      const datos = peticion.postDataJSON() as Record<string, string>
      this.invitaciones.push(datos)
      if (datos.accion === 'invitar') {
        this.usuarios.push({
          id: `u-${this.usuarios.length}`, nombre: datos.nombre, email: datos.correo, perfil: datos.perfil, contacto_id: null,
          acceso_caduca: datos.caduca || null, activo: true, ultimo_acceso: null,
        })
      }
      return ruta.fulfill({ status: 201, headers: CORS, json: { id: 'u' } })
    }

    if (url.pathname === '/functions/v1/archivos' && peticion.method() === 'GET' && url.searchParams.has('foto')) {
      // Como la función de verdad: entrega la foto, en JPEG, y si no está, 404.
      const id = url.searchParams.get('foto') ?? ''
      this.fotosBajadas.push(id)
      const foto = this.fotos.get(id)
      if (!foto) return ruta.fulfill({ status: 404, headers: CORS, json: { error: 'No se encuentra esa foto.' } })
      return ruta.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'image/jpeg' }, body: foto.bytes })
    }

    if (url.pathname === '/functions/v1/archivos' && peticion.method() === 'GET') {
      // Como la función de verdad: entrega el PDF de un documento que se ve, y si no, 404.
      const id = url.searchParams.get('id') ?? ''
      this.bajados.push(id)
      const documento = this.documentos.find(d => d.id === id && d.eliminado_en === null)
      if (!documento) return ruta.fulfill({ status: 404, headers: CORS, json: { error: 'No se encuentra ese documento.' } })
      return ruta.fulfill({
        status: 200, headers: { ...CORS, 'content-type': 'application/pdf' }, body: Buffer.from(`%PDF-1.7 ${documento.titulo}`),
      })
    }

    if (url.pathname === '/functions/v1/archivos' && peticion.method() === 'POST') {
      // Como la función de verdad: repetir la subida del mismo documento o de la misma foto no la duplica.
      const { campos, archivo } = leerFormulario(peticion.postDataBuffer() ?? Buffer.alloc(0), peticion.headers()['content-type'] ?? '')
      const id = String(campos.id)
      if (campos.parte !== undefined) {
        this.llegadas.push(`foto ${id}`)
        if (this.modoFotos === 'fuera-de-plazo') {
          return ruta.fulfill({ status: 403, headers: CORS, json: { error: 'Ese parte se recibió hace más de 7 días y ya no admite fotos.' } })
        }
        const yaEstaba = this.fotos.has(id)
        if (!yaEstaba) this.fotos.set(id, { parte: String(campos.parte), bytes: archivo ?? Buffer.alloc(0) })
        return ruta.fulfill({ status: yaEstaba ? 200 : 201, headers: CORS, json: { id, yaEstaba } })
      }
      this.llegadas.push(`certificado ${id}`)
      const yaEstaba = this.certificados.has(id)
      if (!yaEstaba) this.certificados.set(id, campos)
      return ruta.fulfill({ status: yaEstaba ? 200 : 201, headers: CORS, json: { id, yaEstaba } })
    }

    if (tabla === 'partes' && peticion.method() === 'POST') {
      const fila = peticion.postDataJSON() as Record<string, unknown>
      const id = String(fila.id)
      this.envios.push(id)
      this.llegadas.push(`parte ${id}`)
      if (String(fila.fecha) > manana(this.hoy)) {
        const message = `La fecha del parte (${fila.fecha}) es posterior a hoy. Revisa la fecha del móvil y vuelve a registrarlo.`
        return ruta.fulfill({ status: 400, headers: CORS, json: { code: '23514', message, details: null, hint: null } })
      }
      // La guarda no puede decir de qué empresa es un parte (#151).
      if (this.modo === 'rechazar' || (this.perfil === 'guarda' && (fila.empresa_id ?? null) !== null)) {
        return ruta.fulfill({ status: 403, headers: CORS, json: { code: '42501', message: 'new row violates row-level security policy for table "partes"', details: null, hint: null } })
      }
      if (!this.partes.has(id)) this.partes.set(id, fila)
      if (this.modo === 'perder-respuesta') return ruta.abort('connectionreset')
      return ruta.fulfill({ status: 201, headers: CORS, body: '' })
    }

    // Cerrar sesión: la librería avisa a Auth aunque sea solo en este aparato.
    if (url.pathname === '/auth/v1/logout' && peticion.method() === 'POST') return ruta.fulfill({ status: 204, headers: CORS, body: '' })

    this.desconocidas.push(`${peticion.method()} ${url.pathname}`)
    return ruta.fulfill({ status: 404, headers: CORS, json: { message: 'No existe en el Supabase de mentira' } })
  }

  /**
   * Leer `partes`: los de ejemplo, los viejos y los que han llegado en el test. A estos les pone lo que pondría la base
   * de datos: quién lo ha escrito, su empresa y cuándo llegó. Filtra por instalación o por id, ordena y corta como PostgREST.
   * La pantalla Partes pide además la revisión que cierra, el certificado y las fotos (`parte_fotos`): se los añade.
   */
  private async contestarPartes(ruta: Route, url: URL) {
    const yo = USUARIOS[this.perfil]
    const rol = { admin: 'administrador', guarda: 'guarda', empresa: 'tecnico', consulta: 'administrador' }[this.perfil]
    const llegados = [...this.partes.values()].map(fila => ({
      tecnico: null, ...SIN_FICHA, ...fila, autor_rol: rol, autor_id: yo.id,
      // A una empresa, la suya. La administración dice cuál (#151).
      empresa_id: this.perfil === 'empresa' ? yo.contacto_id : fila.empresa_id ?? null,
      recibido_en: new Date().toISOString(),
    }))
    const todos = [...partesDeEjemplo(), ...this.partesViejos, ...llegados] as Record<string, unknown>[]
    // Inicio pide además los de una empresa desde el 1 de enero (#125): empresa_id=eq. y fecha=gte.
    const filtrados = todos.filter(p => ['instalacion_id', 'id', 'empresa_id', 'fecha'].every(campo => {
      const filtro = url.searchParams.get(campo)
      if (filtro?.startsWith('gte.')) return String(p[campo]) >= filtro.slice(4)
      return filtro === null || filtro === `eq.${p[campo]}`
    }))
    const desde = Number(url.searchParams.get('offset') ?? 0)
    const filas = ordenar(filtrados, url.searchParams.get('order') ?? '')
      .slice(desde, desde + Number(url.searchParams.get('limit') ?? Infinity))
    if (!url.searchParams.get('select')?.includes('parte_fotos')) return ruta.fulfill({ status: 200, headers: CORS, json: filas })
    return ruta.fulfill({ status: 200, headers: CORS, json: filas.map(p => ({ ...p, ...this.fichaDe(p) })) })
  }

  /** Lo que PostgREST junta con cada parte: la revisión que cierra, su certificado y sus fotos. */
  private fichaDe(p: Record<string, unknown>) {
    const revision = this.revisionesPrevistas.find(r => r.id === p.revision_id)
    const documento = this.documentos.find(d => d.id === p.certificado_id)
    const subido = this.certificados.get(String(p.certificado_id))
    return {
      revision: revision ? { descripcion: revision.descripcion } : null,
      certificado: documento ? { titulo: documento.titulo, nombre_original: documento.nombre_original }
        : subido ? { titulo: subido.titulo, nombre_original: subido.nombre_archivo } : null,
      fotos: [...this.fotos].filter(([, f]) => f.parte === p.id).map(([id]) => ({ id })),
    }
  }

  /** Añade partes de comprobación, uno por día desde hace 100 días hacia atrás, para ver la lista por páginas. */
  anadirPartesViejos(cuantos: number, instalacion = 'i-calor') {
    for (let i = 0; i < cuantos; i++) {
      const fecha = aDias(-100 - i)
      this.partesViejos.push({
        ...SIN_FICHA, id: `p-viejo-${i + 1}`, instalacion_id: instalacion, fecha, tipo: 'comprobacion', autor_rol: 'guarda',
        autor_id: 'u-guarda', empresa_id: null, tecnico: null, descripcion: `Comprobación rutinaria ${i + 1}.`,
        recibido_en: `${fecha}T10:00:00Z`,
      })
    }
  }

  /**
   * Las instalaciones de la pantalla de Configuración: leerlas con lo que tienen, darlas de alta, cambiarlas y borrarlas.
   * Como la base de datos: el nombre no se repite, su empresa tiene que existir, y no se borra una con documentos o partes.
   */
  private async contestarInstalaciones(ruta: Route, url: URL) {
    const peticion = ruta.request()
    const id = url.searchParams.get('id')?.replace(/^eq\./, '')
    const fallo = (code: string, message: string) => ruta.fulfill({ status: 409, headers: CORS, json: { code, message, details: null, hint: null } })
    const hecho = (status: number, n: number) => ruta.fulfill({ status, headers: { ...CORS, 'content-range': `*/${n}` }, body: '' })
    const documentos = (i: string) => this.documentos.filter(d => d.documento_instalaciones.some(x => x.instalacion_id === i)).length
    const partes = (i: string) => [...this.partes.values()].filter(p => p.instalacion_id === i).length
    if (peticion.method() === 'GET') {
      const vacia = { tipo_id: 'otro', estado: 'activa', ubicacion: null, marca: null, modelo: null, numero_serie: null, ano_instalacion: null, empresa_id: null, notas: null }
      return ruta.fulfill({
        status: 200, headers: CORS, json: this.instalaciones.map(i => ({
          ...vacia, ...i, documento_instalaciones: [{ count: documentos(String(i.id)) }], partes: [{ count: partes(String(i.id)) }], revisiones: [{ count: this.revisionesPrevistas.filter(r => r.instalacion_id === i.id).length }],
        })),
      })
    }
    const cambios = (peticion.method() === 'DELETE' ? {} : peticion.postDataJSON()) as Record<string, unknown>
    if (cambios.nombre !== undefined && this.instalaciones.some(i => i.nombre === cambios.nombre && i.id !== id)) {
      return fallo('23505', 'duplicate key value violates unique constraint "instalaciones_edificio_id_nombre_key"')
    }
    if (cambios.empresa_id && !this.contactos.some(c => c.id === cambios.empresa_id)) {
      return fallo('23503', 'insert or update on table "instalaciones" violates foreign key constraint "instalaciones_edificio_id_empresa_id_fkey"')
    }
    if (peticion.method() === 'POST') {
      this.instalaciones.push({ id: `i-${this.instalaciones.length}`, ...cambios } as never)
      return hecho(201, 1)
    }
    const i = this.instalaciones.find(x => x.id === id)
    if (peticion.method() === 'PATCH') {
      if (i) Object.assign(i, cambios)
      return hecho(204, i ? 1 : 0)
    }
    if (i && documentos(String(i.id)) + partes(String(i.id)) > 0) {
      return fallo('23503', 'update or delete on table "instalaciones" violates foreign key constraint')
    }
    this.instalaciones = this.instalaciones.filter(x => x !== i)
    this.revisionesPrevistas = this.revisionesPrevistas.filter(r => r.instalacion_id !== id)
    return hecho(204, i ? 1 : 0)
  }

  /**
   * Las revisiones previstas: leerlas (las de una instalación, o todas para el formulario de parte), con cuántos
   * partes las han cerrado, darlas de alta, cambiarlas y borrarlas. Como la base de datos, su instalación y su
   * responsable tienen que existir, y al borrar una revisión sus partes se quedan, sin el enlace a ella (`on delete set null`).
   */
  private async contestarRevisiones(ruta: Route, url: URL) {
    const peticion = ruta.request()
    const filtro = (campo: string) => url.searchParams.get(campo)?.replace(/^eq\./, '')
    const instalacion = filtro('instalacion_id')
    const id = filtro('id')
    const hecho = (status: number, n: number) =>
      ruta.fulfill({ status, headers: { ...CORS, 'access-control-expose-headers': 'content-range', 'content-range': `*/${n}` }, body: '' })
    const partes = (revision: unknown) => [...this.partes.values()].filter(p => p.revision_id === revision).length
    if (peticion.method() === 'GET') {
      return ruta.fulfill({
        status: 200, headers: CORS, json: this.revisionesPrevistas
          .filter(r => !instalacion || r.instalacion_id === instalacion)
          .map(r => ({ ...r, partes: [{ count: partes(r.id) }] })),
      })
    }
    const cambios = (peticion.method() === 'DELETE' ? {} : peticion.postDataJSON()) as Record<string, unknown>
    const falta = cambios.responsable_id && !this.contactos.some(c => c.id === cambios.responsable_id) ? 'responsable_id'
      : cambios.instalacion_id && !this.instalaciones.some(i => i.id === cambios.instalacion_id) ? 'instalacion_id' : null
    if (falta) {
      return ruta.fulfill({
        status: 409, headers: CORS, json: {
          code: '23503', details: null, hint: null,
          message: `insert or update on table "revisiones" violates foreign key constraint "revisiones_edificio_id_${falta}_fkey"`,
        },
      })
    }
    if (peticion.method() === 'POST') {
      this.revisionesPrevistas.push({ id: `r-${this.revisionesPrevistas.length}`, ...cambios })
      return hecho(201, 1)
    }
    const r = this.revisionesPrevistas.find(x => x.id === id)
    if (peticion.method() === 'PATCH') {
      if (r) Object.assign(r, cambios)
      return hecho(204, r ? 1 : 0)
    }
    this.revisionesPrevistas = this.revisionesPrevistas.filter(x => x !== r)
    for (const p of this.partes.values()) if (p.revision_id === id) p.revision_id = null
    return hecho(204, r ? 1 : 0)
  }

  /**
   * Empresas y personas: leerlas con dónde se usa cada una, cambiarlas y borrarlas. Como la base de datos,
   * no se borra un contacto que usa una instalación, una revisión, un parte o una cuenta para entrar.
   */
  private async contestarContactos(ruta: Route, url: URL) {
    const peticion = ruta.request()
    const id = url.searchParams.get('id')?.replace(/^eq\./, '')
    const hecho = (status: number, n: number) =>
      ruta.fulfill({ status, headers: { ...CORS, 'access-control-expose-headers': 'content-range', 'content-range': `*/${n}` }, body: '' })
    const usos = (c: unknown) => ({
      instalaciones: this.instalaciones.filter(i => i.empresa_id === c).map(i => ({ nombre: i.nombre })),
      revisiones: [{ count: this.revisionesPrevistas.filter(r => r.responsable_id === c).length }],
      partes: [{ count: [...this.partes.values()].filter(p => p.empresa_id === c).length }],
      usuarios: [{ count: this.usuarios.filter(u => u.contacto_id === c).length }],
    })
    if (peticion.method() === 'GET') {
      return ruta.fulfill({ status: 200, headers: CORS, json: this.contactos.map(c => ({ telefono: null, email: null, ...c, ...usos(c.id) })) })
    }
    const c = this.contactos.find(x => x.id === id)
    if (peticion.method() === 'PATCH') {
      if (c) Object.assign(c, peticion.postDataJSON())
      return hecho(204, c ? 1 : 0)
    }
    const u = c && usos(c.id)
    if (u && u.instalaciones.length + u.revisiones[0].count + u.partes[0].count + u.usuarios[0].count > 0) {
      return ruta.fulfill({
        status: 409, headers: CORS,
        json: { code: '23503', message: 'update or delete on table "contactos" violates foreign key constraint', details: null, hint: null },
      })
    }
    this.contactos = this.contactos.filter(x => x !== c)
    return hecho(204, c ? 1 : 0)
  }

  /**
   * El tipo con ese nombre y, si no está, uno nuevo del edificio. Con las reglas de tipo_documento_para: solo la
   * administración, primero los de serie, y un identificador legible que no esté ocupado.
   */
  private async darTipo(ruta: Route) {
    const nombre = String((ruta.request().postDataJSON() as { p_nombre: string }).p_nombre)
    this.tiposPedidos.push(nombre)
    const falla = (status: number, code: string, message: string) => ruta.fulfill({ status, headers: CORS, json: { code, message, details: null, hint: null } })
    if (this.errorTipo) return falla(500, 'XX000', this.errorTipo)
    if (this.perfil !== 'admin') return falla(403, '42501', 'Solo la administración puede crear tipos de documento')
    const limpio = limpiar(nombre)
    if (limpio === '') return falla(400, '22023', 'Escribe el nombre del tipo de documento.')
    const deSeriePrimero = [...this.tiposDocumento].sort((a, b) => Number(a.edificio_id !== null) - Number(b.edificio_id !== null))
    const yaEsta = deSeriePrimero.find(t => limpiar(String(t.nombre)) === limpio)
    if (yaEsta) return ruta.fulfill({ status: 200, headers: CORS, json: yaEsta.id })
    let id = limpio
    for (let n = 2; this.tiposDocumento.some(t => t.id === id); n++) id = `${limpio}-${n}`
    this.tiposDocumento.push({ id, edificio_id: 'e1', nombre: nombre.trim().replace(/\s+/g, ' ') })
    return ruta.fulfill({ status: 200, headers: CORS, json: id })
  }

  /**
   * Los tipos de documento: leerlos con cuántos documentos tiene cada uno, cambiarlos y borrarlos. Añadirlos, con `darTipo`.
   * Como la base de datos: los de serie no se cambian, no hay dos propios con el mismo nombre, y no se borra uno con documentos.
   */
  private async contestarTipos(ruta: Route, url: URL) {
    const peticion = ruta.request()
    const id = url.searchParams.get('id')?.replace(/^eq\./, '')
    const hecho = (status: number, n: number) =>
      ruta.fulfill({ status, headers: { ...CORS, 'access-control-expose-headers': 'content-range', 'content-range': `*/${n}` }, body: '' })
    const falla = (code: string, message: string) => ruta.fulfill({ status: 409, headers: CORS, json: { code, message, details: null, hint: null } })
    const documentos = (tipo: unknown) => this.documentos.filter(d => d.tipo_id === tipo).length
    const repetido = (nombre: unknown, salvo?: unknown) => this.tiposDocumento.some(t => t.edificio_id === 'e1' && t.nombre === nombre && t.id !== salvo)
    if (peticion.method() === 'GET') {
      return ruta.fulfill({ status: 200, headers: CORS, json: this.tiposDocumento.map(t => ({ ...t, documentos: [{ count: documentos(t.id) }] })) })
    }
    const fila = peticion.method() === 'DELETE' ? {} : peticion.postDataJSON() as Record<string, unknown>
    if (peticion.method() === 'POST') {
      this.desconocidas.push('POST /rest/v1/tipos_documento: los tipos se crean con tipo_documento_para')
      return falla('42501', 'los tipos se crean con tipo_documento_para')
    }
    // Los de serie no son de ningún edificio: para la administración, como si no estuvieran.
    const t = this.tiposDocumento.find(x => x.id === id && x.edificio_id !== null)
    if (peticion.method() === 'PATCH') {
      if (t && repetido(fila.nombre, t.id)) return falla('23505', 'duplicate key value violates unique constraint')
      if (t) Object.assign(t, fila)
      return hecho(204, t ? 1 : 0)
    }
    if (t && documentos(t.id) > 0) return falla('23503', 'update or delete on table "tipos_documento" violates foreign key constraint')
    this.tiposDocumento = this.tiposDocumento.filter(x => x !== t)
    return hecho(204, t ? 1 : 0)
  }

  /** La ficha del edificio. Como la base de datos, solo deja cambiar sus datos: ni el identificador ni el repositorio. */
  private async cambiarEdificio(ruta: Route) {
    const cambios = ruta.request().postDataJSON() as Record<string, unknown>
    const ajenas = Object.keys(cambios).filter(campo => campo === 'id' || !(campo in EDIFICIO))
    if (ajenas.length > 0) {
      return ruta.fulfill({
        status: 403, headers: CORS, json: { code: '42501', message: `permission denied for table edificios (${ajenas.join(', ')})`, details: null, hint: null },
      })
    }
    Object.assign(this.edificio, cambios)
    return ruta.fulfill({ status: 204, headers: { ...CORS, 'access-control-expose-headers': 'content-range', 'content-range': '*/1' }, body: '' })
  }

  /**
   * La tabla `documentos`: leer el Archivo o la Papelera (por `eliminado_en`) y cambiar `eliminado_en`.
   * No mira permisos: eso lo decide la base de datos de verdad, y lo comprueba comprobar.mjs.
   */
  private async contestarDocumentos(ruta: Route, url: URL) {
    const peticion = ruta.request()
    const filtro = url.searchParams.get('eliminado_en')
    // Inicio de la consulta pide solo cuántos hay (#125): la librería lo lee de Content-Range.
    if (peticion.method() === 'HEAD') {
      const cuantos = this.documentos.filter(d => filtro !== 'is.null' || d.eliminado_en === null).length
      return ruta.fulfill({
        status: 200, headers: { ...CORS, 'access-control-expose-headers': 'content-range', 'content-range': `*/${cuantos}` }, body: '',
      })
    }
    if (peticion.method() === 'GET') {
      // Inicio de una empresa pide los que subió su cuenta (#125).
      const subidoPor = url.searchParams.get('subido_por')?.replace(/^eq\./, '')
      const filas = this.documentos
        .filter(d => filtro === 'is.null' ? d.eliminado_en === null : filtro === 'not.is.null' ? d.eliminado_en !== null : true)
        .filter(d => !subidoPor || d.subido_por === subidoPor)
      // Por tandas, como PostgREST: offset=500&limit=500.
      const desde = Number(url.searchParams.get('offset') ?? 0)
      const cuantas = Number(url.searchParams.get('limit') ?? Infinity)
      return ruta.fulfill({
        status: 200, headers: CORS, json: ordenar(filas, url.searchParams.get('order') ?? '').slice(desde, desde + cuantas),
      })
    }
    if (peticion.method() === 'PATCH') {
      const id = url.searchParams.get('id')?.replace(/^eq\./, '')
      const documento = this.documentos.find(d => d.id === id)
      if (documento) Object.assign(documento, peticion.postDataJSON())
      // Con count: 'exact', la librería lee cuántas filas han cambiado de Content-Range.
      return ruta.fulfill({ status: 204, headers: { ...CORS, 'content-range': `*/${documento ? 1 : 0}` }, body: '' })
    }
    this.desconocidas.push(`${peticion.method()} ${url.pathname}`)
    return ruta.fulfill({ status: 404, headers: CORS, json: { message: 'No existe en el Supabase de mentira' } })
  }
}

/** Ordena como PostgREST: `order=fecha.desc,id.asc`. */
/** El día siguiente a `hoy`, o a hoy en hora universal como la base de datos, en AAAA-MM-DD. */
function manana(hoy?: string): string {
  const d = hoy ? new Date(`${hoy}T00:00:00Z`) : new Date()
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

function ordenar<T extends object>(filas: T[], orden: string): T[] {
  const criterios = orden.split(',').filter(c => c !== '').map(c => c.split('.') as [keyof T, string])
  return [...filas].sort((a, b) => {
    for (const [campo, sentido] of criterios) {
      const x = String(a[campo] ?? ''), y = String(b[campo] ?? '')
      if (x !== y) return (x < y ? -1 : 1) * (sentido === 'desc' ? -1 : 1)
    }
    return 0
  })
}

/**
 * Lee los campos de texto de un formulario multipart. De un archivo, guarda su nombre y su contenido como texto,
 * que basta para los PDF ficticios de los tests, y aparte sus bytes, para las fotos.
 */
function leerFormulario(cuerpo: Buffer, tipo: string): { campos: Record<string, string | string[]>; archivo?: Buffer } {
  const frontera = tipo.match(/boundary=(.+)$/)?.[1]
  const campos: Record<string, string | string[]> = {}
  let bytes: Buffer | undefined
  if (!frontera) return { campos }
  for (const parte of cuerpo.toString('latin1').split(`--${frontera}`)) {
    const [cabecera, ...resto] = parte.split('\r\n\r\n')
    const nombre = cabecera.match(/name="([^"]+)"/)?.[1]
    if (!nombre) continue
    const crudo = Buffer.from(resto.join('\r\n\r\n').replace(/\r\n$/, ''), 'latin1')
    const valor = crudo.toString('utf8')
    const archivo = cabecera.match(/filename="([^"]*)"/)?.[1]
    if (archivo !== undefined) {
      campos.nombre_archivo = Buffer.from(archivo, 'latin1').toString('utf8')
      campos.contenido = valor
      bytes = crudo
      continue
    }
    const previo = campos[nombre]
    campos[nombre] = previo === undefined ? valor : [...[previo].flat(), valor]
  }
  return { campos, archivo: bytes }
}

/** El ancho y el alto de un JPEG, leídos de su cabecera con el mismo lector que usa la app. */
export function medidasJpeg(bytes: Buffer): { ancho: number; alto: number } | null {
  const cabecera = leerCabeceraJpeg(bytes)
  return cabecera && { ancho: cabecera.ancho, alto: cabecera.alto }
}

/** Abre la web y espera a Inicio. */
export async function abrir(pagina: Page) {
  await pagina.goto('/')
  await pagina.getByRole('heading', { name: 'Inicio' }).waitFor()
}

/** El menú (#124). En el móvil está escondido: ver abrirMenu. */
export const menu = (pagina: Page) => pagina.getByRole('navigation', { name: 'Menú' })

/** Deja el menú a la vista: en el móvil, lo abre con ☰. En el ordenador ya se ve. */
export async function abrirMenu(pagina: Page) {
  const boton = pagina.getByRole('button', { name: 'Abrir el menú' })
  if (await boton.isVisible()) await boton.click()
  await menu(pagina).waitFor()
  return menu(pagina)
}

/** Elige una opción del menú, como «Inicio» o «Registrar parte». */
export async function irA(pagina: Page, opcion: string) {
  await (await abrirMenu(pagina)).getByRole('button', { name: opcion, exact: true }).click()
}

/** La barra de abajo del móvil (#131), con las acciones de la pantalla. En el ordenador no está. */
export const barra = (pagina: Page) => pagina.getByRole('group', { name: /^Acciones de / })

/**
 * El botón de una fila que abre su ficha debajo (#123), por el nombre con que empieza.
 * Su nombre accesible es la fila entera: el nombre, sus datos y sus marcas.
 */
export const fila = (pagina: Page, nombre: string) =>
  pagina.getByRole('button', { name: new RegExp(`^${nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) })

/**
 * Abre la web, entra en Configuración, como la administración, y elige una pestaña.
 * En el móvil, las pestañas están en la hoja «Sección», que se abre desde la barra de abajo.
 */
export async function abrirConfiguracion(pagina: Page, pestana: string) {
  await abrir(pagina)
  await irA(pagina, 'Configuración')
  await pagina.getByRole('heading', { name: 'Configuración', level: 1 }).waitFor()
  const seccion = barra(pagina).getByRole('button', { name: 'Sección' })
  const movil = await seccion.isVisible()
  if (movil) await seccion.click()
  await pestanaDe(pagina, pestana).click()
  if (movil) {
    // La hoja se cierra al elegir, y arriba se ve el nombre de la sección.
    await expect(pagina.getByRole('dialog', { name: 'Sección' })).toBeHidden()
    await expect(pagina.getByRole('heading', { name: pestana, level: 2, exact: true })).toBeVisible()
  } else {
    await expect(pestanaDe(pagina, pestana)).toHaveAttribute('aria-pressed', 'true')
  }
}

/** Una pestaña de Configuración. Sus nombres se repiten en las listas: por eso se busca en su grupo. */
export const pestanaDe = (pagina: Page, pestana: string) =>
  pagina.getByRole('group', { name: 'Qué configurar' }).getByRole('button', { name: pestana, exact: true })

/** La lista desplegable «¿Dónde?» del formulario de parte. */
export const donde = (pagina: Page) => pagina.getByRole('combobox', { name: '¿Dónde?' })

/** La instalación elegida en «¿Dónde?». Sin elegir, «Elige la instalación». */
export const instalacionElegida = (pagina: Page) => donde(pagina).locator('option:checked')

/** Elige una instalación en «¿Dónde?». */
export const elegirDonde = (pagina: Page, instalacion: string) => donde(pagina).selectOption({ label: instalacion })

/** Rellena un parte que cierra la revisión de extintores. */
export async function rellenarParte(pagina: Page, frase: string) {
  await elegirDonde(pagina, 'Protección contra incendios')
  await pagina.getByRole('button', { name: /Revisión de extintores/ }).click()
  await pagina.getByRole('button', { name: 'Comprobación' }).click()
  await pagina.getByLabel('Cuéntalo en una frase').fill(frase)
}
