// Los partes que ya han llegado al Libro (#80): la lista, de más nuevo a más viejo y por instalación,
// y la ficha de cada uno, con sus fotos y su certificado.
//
// No se filtra por perfil: la base de datos devuelve a cada persona lo que ve. La política `leer` de
// `partes` usa `veo_instalacion`, y la de `parte_fotos`, `veo_parte`. Una empresa solo recibe los
// partes de sus instalaciones. Un parte no se cambia ni se borra: aquí solo se consulta.
//
// Los partes se piden de 20 en 20, no todos de golpe: con los años, una instalación tendrá cientos.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Acceso } from './acceso.ts'
import { motivoFuncion, SIN_RED } from './archivo.ts'
import { type Configuracion, leerConfiguracion } from './configuracion.ts'
import { cortarA } from './parte.ts'
import { esMio, type FilaParte, type ParteVisto, quienLoHizo, quienLoRegistro } from './resumen.ts'

/** Cuántos partes se piden de una vez. Los siguientes llegan con «Ver más partes». */
export const POR_PAGINA = 20

/**
 * Lo que se pide de cada parte. Con el parte vienen el nombre de la revisión que cierra, el título del
 * certificado y los identificadores de sus fotos. Cada uno, si esta persona puede verlo.
 */
const COLUMNAS = 'id, instalacion_id, fecha, tipo, autor_rol, autor_id, empresa_id, tecnico, descripcion, horas, materiales, '
  + 'revision_id, proxima_revision, certificado_id, recibido_en, '
  + 'revision:revisiones(descripcion), certificado:documentos(titulo, nombre_original), fotos:parte_fotos(id)'

/** Una fila de `partes`, con lo que se pide para su ficha. */
export interface FilaFicha extends FilaParte {
  horas: number | null
  materiales: string[] | null
  revision_id: string | null
  proxima_revision: string | null
  certificado_id: string | null
  recibido_en: string
  revision: { descripcion: string } | null
  certificado: { titulo: string; nombre_original: string } | null
  fotos: { id: string }[] | null
}

/** Un parte con todo lo de su ficha. */
export interface ParteCompleto extends ParteVisto {
  instalacionId: string
  /** El nombre de la revisión que cierra, si cierra una. */
  revision: string | null
  /** La fecha que se apuntó para la próxima vez, en una revisión sin periodicidad. */
  proximaRevision: string | null
  horas: number | null
  materiales: string[]
  /** El certificado que lleva, con su título y el nombre del archivo, para descargarlo. */
  certificado: { id: string; titulo: string; nombre: string } | null
  /** Los identificadores de sus fotos. */
  fotos: string[]
  /** Cuándo llegó al Libro, con hora. */
  recibido: string
}

/** Los nombres de las instalaciones y de las empresas: los partes solo traen sus identificadores. */
export interface Nombres {
  /** Las instalaciones que ve esta persona, por orden de nombre. Son las que se pueden elegir. */
  instalaciones: { id: string; nombre: string }[]
  empresas: Map<string, string>
}

export async function leerNombres(supabase: SupabaseClient): Promise<Nombres> {
  const [instalaciones, contactos] = await Promise.all([
    supabase.from('instalaciones').select('id, nombre').order('nombre'),
    supabase.from('contactos').select('id, nombre'),
  ])
  if (instalaciones.error) throw new Error(`No se pudieron leer las instalaciones: ${instalaciones.error.message}`)
  if (contactos.error) throw new Error(`No se pudieron leer las empresas: ${contactos.error.message}`)
  const empresas = (contactos.data ?? []) as { id: string; nombre: string }[]
  return {
    instalaciones: (instalaciones.data ?? []) as Nombres['instalaciones'],
    empresas: new Map(empresas.map(c => [c.id, c.nombre])),
  }
}

/** Un parte tal como llega, con los nombres que se enseñan. */
export function aParte(f: FilaFicha, nombres: Nombres, acceso: Acceso): ParteCompleto {
  const certificado = f.certificado_id === null ? null : {
    id: f.certificado_id,
    // Si la persona no puede leer el documento, no llega su título. La descarga lo dirá.
    titulo: f.certificado?.titulo ?? 'Certificado',
    nombre: f.certificado?.nombre_original ?? 'certificado.pdf',
  }
  return {
    id: f.id,
    fecha: f.fecha,
    tipo: f.tipo,
    instalacionId: f.instalacion_id,
    instalacion: nombres.instalaciones.find(i => i.id === f.instalacion_id)?.nombre ?? 'Instalación',
    quien: quienLoHizo(f, nombres.empresas, acceso),
    registro: quienLoRegistro(f, acceso),
    mio: esMio(f, acceso),
    descripcion: f.descripcion,
    revision: f.revision?.descripcion ?? (f.revision_id ? 'Una revisión' : null),
    proximaRevision: f.proxima_revision,
    horas: f.horas === null ? null : Number(f.horas),
    materiales: f.materiales ?? [],
    certificado,
    fotos: (f.fotos ?? []).map(x => x.id),
    recibido: f.recibido_en,
  }
}

/**
 * Una página de partes, de más nuevo a más viejo. `instalacion` nula: los de todas.
 * Pide uno de más para saber si quedan otros detrás.
 */
export async function leerPartes(
  supabase: SupabaseClient, acceso: Acceso, nombres: Nombres, instalacion: string | null, desde: number,
): Promise<{ partes: ParteCompleto[]; hayMas: boolean }> {
  let consulta = supabase.from('partes').select(COLUMNAS)
  if (instalacion !== null) consulta = consulta.eq('instalacion_id', instalacion)
  // El id desempata: así dos partes del mismo día y la misma hora salen siempre en el mismo orden.
  const { data, error } = await consulta
    .order('fecha', { ascending: false }).order('recibido_en', { ascending: false }).order('id')
    .range(desde, desde + POR_PAGINA)
  if (error) throw new Error(`No se pudieron leer los partes: ${error.message}`)
  const filas = (data ?? []) as unknown as FilaFicha[]
  return { partes: filas.slice(0, POR_PAGINA).map(f => aParte(f, nombres, acceso)), hayMas: filas.length > POR_PAGINA }
}

/** Un parte suelto, por ejemplo uno de Inicio que ya no está entre los primeros. Nulo si no lo ve. */
export async function leerParte(supabase: SupabaseClient, acceso: Acceso, nombres: Nombres, id: string): Promise<ParteCompleto | null> {
  const { data, error } = await supabase.from('partes').select(COLUMNAS).eq('id', id).maybeSingle()
  if (error) throw new Error(`No se pudo leer el parte: ${error.message}`)
  return data ? aParte(data as unknown as FilaFicha, nombres, acceso) : null
}

/**
 * Añade una página a la lista, sin repetir ninguno. Si entretanto ha llegado un parte nuevo,
 * los demás bajan un puesto y el último de antes vuelve a venir. Nunca se salta ninguno: los partes no se borran.
 */
export function juntar(antes: ParteCompleto[], nuevos: ParteCompleto[]): ParteCompleto[] {
  const ya = new Set(antes.map(p => p.id))
  return [...antes, ...nuevos.filter(p => !ya.has(p.id))]
}

/** Lo que lleva un parte, para su fila: «Cierra: Revisión anual · Con certificado · 2 fotos», como dice el formulario. */
export function detalles(p: ParteCompleto): string {
  const fotos = p.fotos.length === 1 ? 'Una foto' : `${p.fotos.length} fotos`
  return [
    p.revision && `Cierra: ${p.revision}`,
    p.certificado && 'Con certificado',
    p.fotos.length > 0 && fotos,
  ].filter(Boolean).join(' · ')
}

/** Las horas de un parte, como «1,5 h». */
export const textoHoras = (horas: number) => `${horas.toLocaleString('es-ES')} h`

/** Cuándo llegó un parte, como «9 dic 2026, 10:05», en la hora de este aparato. */
export const fechaYHora = (iso: string) => new Date(iso).toLocaleString('es-ES', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
})

/**
 * Baja una foto de un parte. La función `archivos` comprueba que quien la pide ve su parte.
 *
 * No va con `supabase.functions.invoke`, como los documentos: la librería solo entrega como archivo un PDF
 * o un `application/octet-stream`. Una `image/jpeg` la lee como texto, y eso estropea la foto. Por eso
 * se pide con `fetch`, con las mismas cabeceras que pondría la librería: la sesión y la clave pública.
 */
export async function bajarFoto(
  supabase: SupabaseClient, id: string,
  { url, clavePublica }: Configuracion = leerConfiguracion(import.meta.env), traer: typeof fetch = fetch,
): Promise<Blob> {
  // getSession renueva la sesión si ha caducado.
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('La sesión ha caducado. Vuelve a entrar.')
  const direccion = `${url.replace(/\/+$/, '')}/functions/v1/archivos?foto=${encodeURIComponent(id)}`
  let respuesta: Response
  try {
    // Una foto pesa poco, pero con poca cobertura tarda: un minuto.
    respuesta = await traer(direccion, {
      headers: { Authorization: `Bearer ${token}`, apikey: clavePublica },
      signal: cortarA(60_000),
    })
  } catch {
    throw new Error(SIN_RED)
  }
  if (!respuesta.ok) throw new Error(await motivoFuncion({ context: respuesta }, 'No se ha podido bajar la foto'))
  try {
    return await respuesta.blob()
  } catch {
    throw new Error(SIN_RED)
  }
}
