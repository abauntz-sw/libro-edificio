// Lo que cada persona ve en Inicio (#111): avisos, próximas revisiones, últimos partes y cuántos
// documentos faltan.
//
// No se filtra por perfil: la base de datos devuelve a cada persona lo suyo. Las vistas `avisos` y
// `huecos` usan los permisos de quien consulta (security_invoker), y las tablas, `veo_instalacion`.
// Una empresa solo recibe lo de sus instalaciones.
//
// Se lee todo de una vez y se guarda en el móvil con conRecuerdo: sin red, se ve lo de la última vez.
// Lo que depende del día (qué está vencido, qué vence en 30 días) se calcula al pintar, con la fecha
// de hoy, para que lo guardado de ayer se lea bien hoy.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Acceso } from './acceso.ts'
import type { TipoParte } from './parte.ts'

/** Los días hacia delante en que Inicio avisa. La vista `avisos` trae 90: aquí se recortan. */
export const DIAS_AVISO_INICIO = 30
/** Cuántas próximas revisiones se enseñan. */
export const CUANTAS_PROXIMAS = 5
/** Cuántos partes se enseñan. */
export const CUANTOS_PARTES = 5

export interface Aviso {
  clase: 'documento' | 'revision'
  /** El identificador del documento o de la revisión. */
  id: string
  titulo: string
  /** La fecha de caducidad del documento o la prevista de la revisión, como 2026-12-15. */
  fecha: string
  /** La instalación de la revisión. Un documento no la tiene: puede ser de varias. */
  instalacionId: string | null
  /** El nombre de la instalación, o los de las del documento. Nulo en un documento de todo el edificio. */
  instalacion: string | null
}

export interface Proxima {
  id: string
  descripcion: string
  fecha: string
  instalacionId: string
  instalacion: string
  /** Si la tiene a su cargo la persona conectada (la guarda o la empresa). */
  aCargo: boolean
}

/** Un parte, tal como se enseña en una lista. */
export interface ParteVisto {
  id: string
  fecha: string
  tipo: TipoParte
  instalacion: string
  /** Quién lo hizo: «Tú», la empresa, el técnico o el perfil. */
  quien: string
  /** Si es de la persona conectada: suyo, si es la guarda; de su empresa, si es una empresa. */
  mio: boolean
  descripcion: string
}

export interface Resumen {
  avisos: Aviso[]
  proximas: Proxima[]
  partes: ParteVisto[]
  /** Cuántos documentos faltan, y en cuántas instalaciones. */
  faltan: { documentos: number; instalaciones: number }
  /** Los nombres de las instalaciones que ve, por orden. A la empresa se le enseñan: son solo las suyas. */
  instalaciones: string[]
}

/** Una fila de `partes`, con lo que hace falta para enseñarla. */
export interface FilaParte {
  id: string
  instalacion_id: string
  fecha: string
  tipo: TipoParte
  autor_rol: 'administrador' | 'guarda' | 'tecnico'
  autor_id: string | null
  empresa_id: string | null
  tecnico: string | null
  descripcion: string
}

/** Quién hizo un parte, si no hay empresa ni técnico. */
const AUTOR: Record<FilaParte['autor_rol'], string> = { administrador: 'Administración', guarda: 'Guarda', tecnico: 'Técnico' }

/**
 * Quién hizo el parte. Los nombres de las personas no se pueden leer (solo la administración ve `usuarios`):
 * por eso sale la empresa, el técnico que se apuntó o el perfil.
 */
export function quienLoHizo(p: FilaParte, empresas: Map<string, string>, acceso: Acceso): string {
  if (p.autor_id !== null && p.autor_id === acceso.id) return 'Tú'
  if (esDeMiEmpresa(p, acceso)) return p.tecnico ? `${p.tecnico} (tu empresa)` : 'Tu empresa'
  const empresa = p.empresa_id ? empresas.get(p.empresa_id) : undefined
  if (p.tecnico && empresa) return `${p.tecnico} (${empresa})`
  return p.tecnico ?? empresa ?? AUTOR[p.autor_rol]
}

const esDeMiEmpresa = (p: FilaParte, acceso: Acceso) =>
  acceso.perfil === 'empresa' && p.empresa_id !== null && p.empresa_id === acceso.contactoId

/** Si el parte se marca como suyo. La guarda, los que ha escrito ella. Una empresa, los de su empresa. */
export function esMio(p: FilaParte, acceso: Acceso): boolean {
  if (acceso.perfil === 'guarda') return p.autor_id !== null && p.autor_id === acceso.id
  return esDeMiEmpresa(p, acceso)
}

/** Lee todo lo de Inicio. `dia` es hoy, como 2026-12-09: las próximas revisiones se piden desde ese día. */
export async function leerResumen(supabase: SupabaseClient, acceso: Acceso, dia: string): Promise<Resumen> {
  const [avisos, revisiones, partes, huecos, instalaciones, contactos] = await Promise.all([
    supabase.from('avisos').select('clase, referencia_id, titulo, fecha, instalacion_id, instalacion').order('fecha'),
    // Unas cuantas de más: se quitan las de instalaciones que no aplican, y con los días se van pasando.
    supabase.from('revisiones').select('id, instalacion_id, descripcion, proxima, responsable_id')
      .gte('proxima', dia).order('proxima').limit(50),
    supabase.from('partes').select('id, instalacion_id, fecha, tipo, autor_rol, autor_id, empresa_id, tecnico, descripcion')
      .order('fecha', { ascending: false }).order('recibido_en', { ascending: false }).limit(CUANTOS_PARTES),
    supabase.from('huecos').select('instalacion_id'),
    supabase.from('instalaciones').select('id, nombre, estado').order('nombre'),
    // La guarda, la consulta y la administración ven todas las empresas. Una empresa, solo la suya.
    supabase.from('contactos').select('id, nombre'),
  ])

  const filasAvisos = filasDe<{
    clase: Aviso['clase']; referencia_id: string; titulo: string; fecha: string; instalacion_id: string | null; instalacion: string | null
  }>(avisos, 'los avisos')
  const filasRevisiones = filasDe<{
    id: string; instalacion_id: string; descripcion: string; proxima: string; responsable_id: string | null
  }>(revisiones, 'las revisiones')
  const filasPartes = filasDe<FilaParte>(partes, 'los últimos partes')
  const filasHuecos = filasDe<{ instalacion_id: string }>(huecos, 'qué documentos faltan')
  const inst = new Map(filasDe<{ id: string; nombre: string; estado: string }>(instalaciones, 'las instalaciones').map(i => [i.id, i]))
  const empresas = new Map(filasDe<{ id: string; nombre: string }>(contactos, 'las empresas').map(c => [c.id, c.nombre]))
  const nombre = (id: string) => inst.get(id)?.nombre ?? 'Instalación'

  return {
    avisos: filasAvisos.map(a => ({
      clase: a.clase, id: a.referencia_id, titulo: a.titulo, fecha: a.fecha,
      instalacionId: a.instalacion_id, instalacion: a.instalacion,
    })),
    proximas: filasRevisiones
      // Como en la vista `avisos`: las de una instalación que no aplica no cuentan.
      .filter(r => inst.has(r.instalacion_id) && inst.get(r.instalacion_id)?.estado !== 'no-aplica')
      .map(r => ({
        id: r.id, descripcion: r.descripcion, fecha: r.proxima, instalacionId: r.instalacion_id,
        instalacion: nombre(r.instalacion_id), aCargo: acceso.contactoId !== null && r.responsable_id === acceso.contactoId,
      })),
    partes: filasPartes.map(p => ({
      id: p.id, fecha: p.fecha, tipo: p.tipo, instalacion: nombre(p.instalacion_id),
      quien: quienLoHizo(p, empresas, acceso), mio: esMio(p, acceso), descripcion: p.descripcion,
    })),
    faltan: {
      documentos: filasHuecos.length,
      instalaciones: new Set(filasHuecos.map(h => h.instalacion_id)).size,
    },
    instalaciones: [...inst.values()].map(i => i.nombre),
  }
}

/** Las filas de una respuesta. Si la base de datos da un error, lo dice con lo que se estaba leyendo. */
function filasDe<T>(r: { data: unknown[] | null; error: { message: string } | null }, que: string): T[] {
  if (r.error) throw new Error(`No se pudieron leer ${que}: ${r.error.message}`)
  return (r.data ?? []) as T[]
}

/** Días de una fecha a otra, las dos como 2026-12-09. */
const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000)

/** Si un aviso ya ha pasado su fecha. */
export const vencido = (a: Aviso, dia: string) => a.fecha < dia

/** Los avisos de Inicio: lo vencido y lo que vence en los próximos 30 días. Lo más antiguo, primero. */
export function avisosDeHoy(avisos: Aviso[], dia: string): Aviso[] {
  return avisos
    .filter(a => diasEntre(dia, a.fecha) < DIAS_AVISO_INICIO)
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.titulo.localeCompare(b.titulo, 'es'))
}

/** Las próximas revisiones desde hoy, aunque falten más de 30 días. Las vencidas ya salen en los avisos. */
export const proximasDeHoy = (proximas: Proxima[], dia: string): Proxima[] =>
  proximas.filter(p => p.fecha >= dia).slice(0, CUANTAS_PROXIMAS)

/** Una fecha como «3 ene», sin el año: en Inicio las fechas de los avisos están cerca. */
const diaYMes = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })

/**
 * Cuándo vence un aviso, dicho con palabras: «Caducó hace 12 días», «Vencida ayer», «Caduca hoy»,
 * «Vence mañana», «Vence el 3 ene». Un documento caduca; una revisión vence.
 */
export function cuando(a: Aviso, dia: string): string {
  const dias = diasEntre(dia, a.fecha)
  const doc = a.clase === 'documento'
  if (dias < 0) {
    const hace = dias === -1 ? 'ayer' : `hace ${-dias} días`
    return `${doc ? 'Caducó' : 'Vencida'} ${hace}`
  }
  const verbo = doc ? 'Caduca' : 'Vence'
  if (dias === 0) return `${verbo} hoy`
  if (dias === 1) return `${verbo} mañana`
  return `${verbo} el ${diaYMes(a.fecha)}`
}

/** «Faltan 7 documentos en 3 instalaciones», en singular cuando toca. */
export function textoFaltan(f: Resumen['faltan']): string {
  if (f.documentos === 0) return 'No falta ningún documento de los que pide la plantilla.'
  const docs = f.documentos === 1 ? 'Falta 1 documento' : `Faltan ${f.documentos} documentos`
  return `${docs} en ${f.instalaciones === 1 ? '1 instalación' : `${f.instalaciones} instalaciones`}.`
}
