// Registrar un parte de trabajo (tarea 1.6).
//
// El parte se inserta en la tabla `partes`. La base de datos pone sola el edificio, el autor y, a quien entra
// como empresa, la suya, y comprueba que cada perfil registre solo lo suyo. Solo la administración dice de qué
// empresa es un parte (#151). Si el parte cierra una revisión, la base de datos
// mueve su próxima fecha. Aquí solo se ofrece a cada uno lo que puede elegir, para no llevarle a un error.
//
// El certificado, si lo hay, es un PDF que se archiva como documento con la función «archivos»,
// antes que el parte: el parte lo apunta en `certificado_id`, y la base de datos no deja apuntar
// un documento que todavía no existe.
//
// Las fotos van al revés: después del parte, una a una, porque cada foto apunta a su parte.
// Se comprimen en el móvil al elegirlas (ver fotos.ts).

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from './acceso.ts'
import { clasificar, type Resultado } from './cola.ts'
import { comprobarArchivo } from './subida.ts'

export type TipoParte = 'preventivo' | 'correctivo' | 'inspeccion' | 'urgencia' | 'comprobacion' | 'incidencia' | 'elemento-nuevo'

/** Los nombres que ve la persona, los mismos que en el prototipo. «Elemento nuevo», lo que se instala, es del #150. */
export const NOMBRE_TIPO: Record<TipoParte, string> = {
  preventivo: 'Preventivo',
  correctivo: 'Reparación',
  inspeccion: 'Inspección',
  urgencia: 'Urgencia',
  comprobacion: 'Comprobación',
  incidencia: 'Incidencia',
  'elemento-nuevo': 'Elemento nuevo',
}

/** Qué tipos puede registrar cada perfil. Es la misma regla que `puedo_registrar_parte` en la base de datos. */
export function tiposDe(perfil: Perfil): TipoParte[] {
  switch (perfil) {
    case 'admin': return ['preventivo', 'correctivo', 'inspeccion', 'urgencia', 'comprobacion', 'incidencia', 'elemento-nuevo']
    case 'guarda': return ['comprobacion', 'incidencia']
    case 'empresa': return ['preventivo', 'correctivo', 'inspeccion', 'urgencia', 'elemento-nuevo']
    case 'consulta': return []
  }
}

export interface Instalacion {
  id: string
  nombre: string
  /** La empresa que la mantiene. Puede faltar en lo que guardó en el móvil una versión anterior. */
  empresa_id?: string | null
}

/** Una empresa de las que puede ser un parte (#151). */
export interface Empresa {
  id: string
  nombre: string
}

export interface Revision {
  id: string
  instalacion_id: string
  descripcion: string
  periodicidad_meses: number | null
  responsable_id: string | null
  proxima: string | null
  /** La última vez que se hizo. Puede faltar en lo que guardó en el móvil una versión anterior. */
  ultima?: string | null
}

/**
 * Las revisiones que la persona puede cerrar en esa instalación.
 * La administración, todas. La guarda y las empresas, solo las que tienen a su cargo.
 */
export function revisionesDe(revisiones: Revision[], instalacion: string, perfil: Perfil, contactoId: string | null): Revision[] {
  return revisiones.filter(r =>
    r.instalacion_id === instalacion && (perfil === 'admin' || (contactoId !== null && r.responsable_id === contactoId)))
}

/** La fecha de hoy en el aparato, como 2026-11-16. No en hora universal: a las 00:30 en España aún sería ayer. */
export function hoyLocal(ahora = new Date()): string {
  const dos = (n: number) => String(n).padStart(2, '0')
  return `${ahora.getFullYear()}-${dos(ahora.getMonth() + 1)}-${dos(ahora.getDate())}`
}

/**
 * Suma meses a una fecha, igual que PostgreSQL: el 31 de enero más un mes es el 28 o 29 de febrero.
 * JavaScript, en cambio, pasaría al 3 de marzo. Sirve para avisar de la próxima fecha antes de enviar.
 */
export function sumarMeses(fecha: string, meses: number): string {
  const [ano, mes, dia] = fecha.split('-').map(Number)
  const total = mes - 1 + meses
  const anoNuevo = ano + Math.floor(total / 12)
  const mesNuevo = ((total % 12) + 12) % 12
  const ultimoDia = new Date(Date.UTC(anoNuevo, mesNuevo + 1, 0)).getUTCDate()
  const dos = (n: number) => String(n).padStart(2, '0')
  return `${anoNuevo}-${dos(mesNuevo + 1)}-${dos(Math.min(dia, ultimoDia))}`
}

/** Lo que la persona ha rellenado. */
export interface Borrador {
  /** El día del trabajo. Empieza siendo hoy (ver `borradorNuevo`). */
  fecha: string
  instalacion: string
  revision: string
  tipo: TipoParte | ''
  descripcion: string
  /** Solo para una revisión sin periodicidad: la persona dice cuándo toca la siguiente. */
  proxima: string
  /**
   * De qué empresa es el trabajo. Solo lo dice la administración (#151). Vacía, de ninguna.
   * `null`: la persona no ha elegido, y vale la que sale sola (ver `empresaDelParte`).
   */
  empresa: string | null
  /** Quién ha hecho el trabajo. Las empresas comparten código (#18): para ellas es obligatorio. */
  tecnico: string
  /** Tal como se escriben, con coma o con punto: «1,5». */
  horas: string
  /** Uno por línea. */
  materiales: string
}

/** Un parte nuevo: con la fecha de hoy y nada más. */
export function borradorNuevo(hoy = hoyLocal()): Borrador {
  return { fecha: hoy, instalacion: '', revision: '', tipo: '', descripcion: '', proxima: '', empresa: null, tecnico: '', horas: '', materiales: '' }
}

/**
 * Lo que se había rellenado, sacado de la fila de un parte guardado en el móvil: para corregir uno rechazado.
 * Las horas vuelven a escribirse con coma, y los materiales, uno por línea. Lo que guardó la versión
 * anterior de la aplicación no lleva técnico, horas ni materiales: se quedan vacíos. Si no lleva empresa,
 * vale la que sale sola, como en un parte nuevo.
 */
export function borradorDeFila(fila: FilaParte): Borrador {
  const horas = fila.horas ?? null
  return {
    fecha: fila.fecha,
    instalacion: fila.instalacion_id,
    revision: fila.revision_id ?? '',
    tipo: fila.tipo,
    descripcion: fila.descripcion,
    proxima: fila.proxima_revision ?? '',
    empresa: fila.empresa_id === undefined ? null : fila.empresa_id ?? '',
    tecnico: fila.tecnico ?? '',
    horas: horas === null ? '' : String(horas).replace('.', ','),
    materiales: (fila.materiales ?? []).join('\n'),
  }
}

/**
 * La empresa que sale sola: la que mantiene la instalación. En una comprobación o una incidencia, ninguna:
 * si no, constarían como trabajo de una empresa que no ha hecho nada, y un parte no se puede corregir.
 */
function empresaSola(b: Borrador, instalaciones: Instalacion[]): string {
  if (b.tipo === 'comprobacion' || b.tipo === 'incidencia') return ''
  return instalaciones.find(i => i.id === b.instalacion)?.empresa_id ?? ''
}

/**
 * De qué empresa es el parte, o '' si de ninguna (#151). Mientras la persona no elija, la que sale sola,
 * que cambia con la instalación y con el tipo. Lo que ha elegido no cambia.
 * `empresas` son las que puede elegir: solo la administración tiene alguna. Si la elegida ya no está, de ninguna.
 */
export function empresaDelParte(b: Borrador, instalaciones: Instalacion[], empresas: Empresa[]): string {
  const id = b.empresa ?? empresaSola(b, instalaciones)
  return empresas.some(e => e.id === id) ? id : ''
}

/**
 * Lo que se apunta en `Borrador.empresa` al elegir `empresa`. Si es la que sale sola, `null`: volver a ella
 * es como no haber elegido. Sirve también al corregir un parte, que no dice si su empresa se eligió.
 */
export const empresaElegida = (b: Borrador, empresa: string, instalaciones: Instalacion[]): string | null =>
  empresa === empresaSola(b, instalaciones) ? null : empresa

/**
 * Si el parte mueve la revisión que cierra. Uno con fecha anterior a la última vez que se hizo, no:
 * la base de datos no deja que una revisión vaya hacia atrás (`actualizar_revision`).
 */
export const mueveRevision = (r: Revision, fecha: string) => !r.ultima || fecha >= r.ultima

/**
 * Las horas escritas («1,5», «2», «0.75») como número, con dos decimales como en la base de datos.
 * `null` si no se han escrito; `NaN` si no son un número de horas válido.
 */
export function leerHoras(texto: string): number | null {
  const t = texto.trim().replace(',', '.')
  if (t === '') return null
  if (!/^(\d+(\.\d+)?|\.\d+)$/.test(t)) return Number.NaN
  const horas = Math.round(Number(t) * 100) / 100
  // La columna es numeric(6, 2): hasta 9999,99.
  return horas < 10_000 ? horas : Number.NaN
}

/** Los materiales, uno por línea, sin líneas vacías ni espacios de más. */
export function leerMateriales(texto: string): string[] {
  return texto.split('\n').map(m => m.trim()).filter(Boolean)
}

/**
 * La instalación que trae el enlace de un código QR (`?instalacion=<id>`), o '' si no trae ninguna (tarea 2.2).
 * Solo la lee: si la persona la tiene a su cargo lo decide el formulario con sus instalaciones.
 */
export function instalacionDelEnlace(busqueda: string): string {
  return new URLSearchParams(busqueda).get('instalacion')?.trim() ?? ''
}

/** Un campo del formulario que se puede señalar como mal rellenado. */
export type Campo = 'fecha' | 'proxima' | 'tecnico' | 'horas'

/** Lo que falta para poder enviar, y en qué campo, si es uno concreto. */
export interface Falta {
  motivo: string
  campo?: Campo
}

/**
 * Dice qué falta para poder enviar, o `undefined` si el parte está listo. Mira los campos en el orden
 * del formulario, para señalar el primero que está mal.
 */
export function faltaEnParte(b: Borrador, revision: Revision | undefined, hoy: string, perfil: Perfil): Falta | undefined {
  const { fecha } = b
  // Vacía mientras se escribe a medias, o si se borra: no se pone hoy por su cuenta, se avisa.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { motivo: 'Elige el día en que se hizo el trabajo.', campo: 'fecha' }
  // La base de datos tampoco lo admite (#95). Aquí se dice antes y sin gastar el envío.
  if (fecha > hoy) return { motivo: 'La fecha no puede ser posterior a hoy.', campo: 'fecha' }
  if (!b.instalacion || !b.tipo || !b.descripcion.trim()) return { motivo: 'Elige dónde y qué has hecho, y cuéntalo en una frase.' }
  // La próxima fecha sigue siendo posterior a hoy, aunque el parte sea de otro día. Si el parte no mueve
  // la revisión, no se pide: la base de datos no la usaría.
  if (revision && revision.periodicidad_meses === null && mueveRevision(revision, fecha) && !(b.proxima > hoy)) {
    return { motivo: 'Indica una próxima fecha posterior a hoy para esta revisión.', campo: 'proxima' }
  }
  if (perfil === 'empresa' && !b.tecnico.trim()) return { motivo: 'Escribe el nombre del técnico que ha hecho el trabajo.', campo: 'tecnico' }
  if (Number.isNaN(leerHoras(b.horas))) return { motivo: 'Escribe las horas como un número, por ejemplo 1,5.', campo: 'horas' }
  return undefined
}

/**
 * La fila que se inserta. El identificador lo crea el móvil, así reenviar el parte no lo duplica.
 * `empresa` es la de `empresaDelParte`. Va vacía si no la dice la administración: a una empresa,
 * la base de datos le pone la suya, y a la guarda no le admite ninguna.
 */
export function filaParte(id: string, b: Borrador, revision: Revision | undefined, certificadoId: string | null = null, empresa = '') {
  const { fecha } = b
  return {
    id,
    instalacion_id: b.instalacion,
    fecha,
    tipo: b.tipo,
    descripcion: b.descripcion.trim(),
    tecnico: b.tecnico.trim() || null,
    horas: leerHoras(b.horas),
    materiales: leerMateriales(b.materiales),
    revision_id: revision?.id ?? null,
    // La próxima fecha solo se manda si la revisión no tiene periodicidad y el parte la mueve.
    // Si la tiene, la calcula la base de datos.
    proxima_revision: revision && revision.periodicidad_meses === null && mueveRevision(revision, fecha) ? b.proxima : null,
    certificado_id: certificadoId,
    empresa_id: empresa || null,
  }
}

/** El certificado de un parte, tal como se guarda en el móvil hasta que llega. */
export interface Certificado {
  /** El identificador del documento. Se crea al elegir el archivo: si el envío se repite, no se duplica. */
  id: string
  /** Una copia del PDF. Así sigue ahí aunque el archivo original se mueva o se borre del móvil. */
  archivo: Blob
  nombre: string
  titulo: string
  fecha: string
  instalacion: string
}

/**
 * Quién puede adjuntar un certificado: la administración y las empresas, como en el prototipo.
 * La guarda no archiva documentos (`puedo_archivar`), y la consulta no registra partes.
 */
export const puedeAdjuntarCertificado = (perfil: Perfil) => perfil === 'admin' || perfil === 'empresa'

/** El título del certificado en el Archivo. Corto y con lo que lo distingue: qué se hizo y dónde. */
export function tituloCertificado(tipo: TipoParte, instalacion: string): string {
  return `Certificado: ${NOMBRE_TIPO[tipo].toLowerCase()} en ${instalacion}`.slice(0, 200)
}

/**
 * Prepara el certificado elegido. Devuelve por qué no vale (vacío, demasiado grande o no es un PDF)
 * o una copia del archivo.
 */
export async function leerCertificado(archivo: File): Promise<{ error: string } | { copia: Blob }> {
  const error = await comprobarArchivo(archivo)
  if (error) return { error }
  return { copia: new Blob([await archivo.arrayBuffer()], { type: 'application/pdf' }) }
}

/** El formulario que espera la función «archivos»: un documento de tipo certificado, de la instalación del parte. */
export function formularioCertificado(c: Certificado): FormData {
  const datos = new FormData()
  datos.append('archivo', c.archivo, c.nombre)
  datos.append('id', c.id)
  datos.append('tipo', 'certificado')
  datos.append('titulo', c.titulo)
  datos.append('fecha', c.fecha)
  datos.append('instalaciones', c.instalacion)
  return datos
}

/**
 * Decide si un fallo de la función «archivos» es pasajero o definitivo, como `clasificar` con la base de datos.
 * Sin respuesta, es la red. 401 es la sesión, que se renueva sola; 408, 429 y los 5xx, el servidor.
 * El resto (sin permiso, no es un PDF, demasiado grande) no se arregla reintentando.
 * `que` dice qué no ha llegado, para empezar el motivo. Sin `que`, el motivo es solo lo que dice la función.
 */
export async function clasificarFuncion(error: unknown, que?: string): Promise<Resultado> {
  const respuesta: unknown = (error as { context?: unknown } | null)?.context
  if (!(respuesta instanceof Response)) return { tipo: 'sin-conexion' }
  const { status } = respuesta
  if (status === 401 || status === 408 || status === 429 || status >= 500) return { tipo: 'sin-conexion' }
  const cuerpo = await respuesta.json().catch(() => null) as { error?: string } | null
  const motivo = cuerpo?.error ?? `la función respondió ${status}`
  return { tipo: 'rechazado', motivo: que ? `${que}: ${motivo}` : motivo }
}

/** Archiva el certificado. Si ya estaba (el mismo identificador y el mismo archivo), la función no hace nada. */
export async function subirCertificado(supabase: SupabaseClient, c: Certificado): Promise<Resultado> {
  try {
    // Un PDF tarda más que un parte. Con poca cobertura se le dan 2 minutos.
    const { error } = await supabase.functions.invoke('archivos', { body: formularioCertificado(c), timeout: 120_000 })
    return error ? await clasificarFuncion(error, 'El certificado no se ha podido archivar') : { tipo: 'enviado' }
  } catch {
    return { tipo: 'sin-conexion' }
  }
}

/** Una foto de un parte, tal como se guarda en el móvil hasta que llega. */
export interface Foto {
  /** El identificador de la foto. Se crea al elegirla: si el envío se repite, no se duplica. */
  id: string
  /** La foto ya comprimida, en JPEG. */
  archivo: Blob
  /** El nombre del archivo elegido, para que la persona la reconozca. No se envía. */
  nombre: string
}

/** El formulario que espera la función «archivos» para una foto: la foto, su identificador y su parte. */
export function formularioFoto(f: Foto, parte: string): FormData {
  const datos = new FormData()
  datos.append('archivo', f.archivo, `${f.id}.jpg`)
  datos.append('id', f.id)
  datos.append('parte', parte)
  return datos
}

/**
 * Sube una foto de un parte que ya ha llegado. Si ya estaba, la función no hace nada.
 * Si la función la rechaza, el motivo es solo lo que dice la función: `enviarParte` lo completa.
 */
export async function subirFoto(supabase: SupabaseClient, f: Foto, parte: string): Promise<Resultado> {
  try {
    const { error } = await supabase.functions.invoke('archivos', { body: formularioFoto(f, parte), timeout: 60_000 })
    return error ? await clasificarFuncion(error) : { tipo: 'enviado' }
  } catch {
    return { tipo: 'sin-conexion' }
  }
}

/** Lo que acompaña al parte, para los mensajes: «su certificado y 2 fotos». Vacío si no lleva nada. */
export function loQueLleva(certificado: boolean, fotos: number): string {
  const cosas: string[] = []
  if (certificado) cosas.push('su certificado')
  if (fotos > 0) cosas.push(fotos === 1 ? 'una foto' : `${fotos} fotos`)
  return cosas.join(' y ')
}

/** Lo que ya ha llegado de un parte, para que la cola no lo vuelva a enviar. */
export type Llegada = { que: 'certificado' } | { que: 'parte' } | { que: 'foto'; id: string }

/** Lo que hace falta para rellenar un parte. */
export interface DatosParte {
  /** Las instalaciones que la persona ve, menos las que no aplican. */
  instalaciones: Instalacion[]
  revisiones: Revision[]
  /** Solo la administración: las empresas de las que puede ser un parte. Puede faltar en lo que guardó una versión anterior. */
  empresas?: Empresa[]
}

export async function leerDatosParte(supabase: SupabaseClient, perfil: Perfil): Promise<DatosParte> {
  const [instalaciones, revisiones, empresas] = await Promise.all([
    supabase.from('instalaciones').select('id, nombre, empresa_id').neq('estado', 'no-aplica').order('nombre'),
    supabase.from('revisiones').select('id, instalacion_id, descripcion, periodicidad_meses, responsable_id, proxima, ultima').order('proxima'),
    // Las empresas y también quien mantiene una instalación sin serlo, por ejemplo un autónomo.
    perfil === 'admin'
      ? supabase.from('contactos').select('id, nombre').or('tipo.eq.empresa,rol.eq.mantenedora').order('nombre')
      : null,
  ])
  if (instalaciones.error) throw new Error(`No se pudieron leer las instalaciones: ${instalaciones.error.message}`)
  if (revisiones.error) throw new Error(`No se pudieron leer las revisiones: ${revisiones.error.message}`)
  if (empresas?.error) throw new Error(`No se pudieron leer las empresas: ${empresas.error.message}`)
  return { instalaciones: instalaciones.data, revisiones: revisiones.data, ...empresas && { empresas: empresas.data } }
}

/**
 * La fila que se inserta en `partes`. Un parte que guardó en el móvil una versión anterior puede no traer
 * técnico, horas ni materiales: se envía igual, y la base de datos les pone su valor por defecto.
 */
export type FilaParte = ReturnType<typeof filaParte>

/**
 * Una señal que corta la petición a los `ms` milisegundos. Hace lo que `AbortSignal.timeout`, que no existe
 * en Safari 15 ni en Chrome 102 o anteriores. Allí fallaba siempre, como si no hubiera red: los partes no se enviaban
 * y sus fotos no se veían. Toda petición con límite de tiempo debe usar esta.
 */
export function cortarA(ms: number): AbortSignal {
  const control = new AbortController()
  setTimeout(() => control.abort(), ms)
  return control.signal
}

/**
 * Envía el parte: antes su certificado, si lo lleva, y después sus fotos. Si el parte ya había llegado
 * (el mismo identificador), la base de datos no hace nada: `on conflict do nothing`. Con el certificado
 * y las fotos pasa lo mismo en la función «archivos».
 *
 * Con `parteLlegado`, la cola ya sabe que el parte está: solo se envían las fotos que faltan. Reenviarlo
 * no lo duplicaría, pero la base de datos volvería a comprobar el permiso. Si entretanto la revisión
 * ha cambiado de responsable, rechazaría el parte por algo que no tiene que ver con las fotos.
 *
 * Dice si ha llegado, si hay que reintentarlo más tarde o si la base de datos lo rechaza.
 * Cada cosa que llega se avisa con `llega`, para que la cola no la vuelva a enviar.
 *
 * Si el parte llega pero una foto se rechaza, el parte cuenta como enviado, con un aviso:
 * el parte ya está en la base de datos y reintentar no arreglaría la foto.
 */
export async function enviarParte(
  supabase: SupabaseClient, fila: FilaParte, certificado?: Certificado, fotos: Foto[] = [],
  llega: (l: Llegada) => Promise<void> = async () => {}, parteLlegado = false,
): Promise<Resultado> {
  if (!parteLlegado) {
    if (certificado) {
      const resultado = await subirCertificado(supabase, certificado)
      if (resultado.tipo !== 'enviado') return resultado
      await llega({ que: 'certificado' })
    }
    try {
      // Con una raya de cobertura, una petición puede quedarse colgada. A los 20 segundos se da por no llegada.
      // Si en realidad llegó, reenviarla no duplica nada.
      const { error } = await supabase.from('partes').upsert(fila, { onConflict: 'id', ignoreDuplicates: true })
        .abortSignal(cortarA(20_000))
      if (error) return clasificar(error)
    } catch {
      // Sin red, la librería a veces lanza en vez de devolver el error.
      return { tipo: 'sin-conexion' }
    }
    await llega({ que: 'parte' })
  }

  const rechazos: string[] = []
  for (const foto of fotos) {
    const resultado = await subirFoto(supabase, foto, fila.id)
    // Sin red, se para: las que faltan se envían en el siguiente intento.
    if (resultado.tipo === 'sin-conexion') return resultado
    if (resultado.tipo === 'rechazado') rechazos.push(resultado.motivo)
    else await llega({ que: 'foto', id: foto.id })
  }
  if (rechazos.length === 0) return { tipo: 'enviado' }
  const cuantas = rechazos.length === 1 ? 'una foto no se ha podido añadir' : `${rechazos.length} fotos no se han podido añadir`
  // Los motivos suelen ser el mismo (por ejemplo, el plazo): basta con decirlo una vez.
  return { tipo: 'enviado', aviso: `El parte ha llegado, pero ${cuantas}: ${[...new Set(rechazos)].join(' ')}` }
}
