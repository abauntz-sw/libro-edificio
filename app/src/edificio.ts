// Configuración › Edificio (issue #20): la ficha del edificio. En el piloto hay un solo edificio.
// Solo la administración la cambia. La base de datos lo comprueba igualmente, y no deja cambiar el repositorio:
// por eso aquí no se lee ni se envía.

import type { SupabaseClient } from '@supabase/supabase-js'

export type TipoEdificio = 'residencial' | 'alojamiento-colectivo' | 'equipamiento' | 'otro'

export const NOMBRE_TIPO: Record<TipoEdificio, string> = {
  residencial: 'Residencial',
  'alojamiento-colectivo': 'Alojamiento colectivo',
  equipamiento: 'Equipamiento',
  otro: 'Otro',
}

export interface Edificio {
  id: string
  nombre: string
  tipo: TipoEdificio
  via: string | null
  municipio: string
  provincia: string
  codigo_postal: string | null
  referencia_catastral: string | null
  ano_construccion: number | null
  ano_ultima_reforma: number | null
  capacidad_personas: number | null
  propiedad: string | null
  gestion: string | null
  temporada_apertura: string | null
  temporada_cierre: string | null
  notas: string | null
}

// Una sola cadena: Supabase deduce de ella los campos de la fila.
const CAMPOS = 'id, nombre, tipo, via, municipio, provincia, codigo_postal, referencia_catastral, ano_construccion, ano_ultima_reforma, capacidad_personas, propiedad, gestion, temporada_apertura, temporada_cierre, notas'

/** Lo que se rellena en el formulario: todo como texto, y lo vacío como ''. */
export type Borrador = { [C in Exclude<keyof Edificio, 'id' | 'tipo'>]: string } & { tipo: TipoEdificio }

export async function leerEdificio(supabase: SupabaseClient): Promise<Edificio> {
  const { data, error } = await supabase.from('edificios').select(CAMPOS).single()
  if (error) throw new Error(`No se pudo leer el edificio: ${error.message}`)
  return data as Edificio
}

export function borradorDe(e: Edificio): Borrador {
  const texto = (v: string | number | null) => v === null ? '' : String(v)
  return {
    nombre: e.nombre, tipo: e.tipo, via: texto(e.via), municipio: e.municipio, provincia: e.provincia,
    codigo_postal: texto(e.codigo_postal), referencia_catastral: texto(e.referencia_catastral),
    ano_construccion: texto(e.ano_construccion), ano_ultima_reforma: texto(e.ano_ultima_reforma),
    capacidad_personas: texto(e.capacidad_personas), propiedad: texto(e.propiedad), gestion: texto(e.gestion),
    temporada_apertura: texto(e.temporada_apertura), temporada_cierre: texto(e.temporada_cierre), notas: texto(e.notas),
  }
}

/**
 * Lo que no vale de cada campo, para decirlo junto a él. Vacío, si todo vale.
 * La base de datos rechaza igualmente un código postal o una capacidad mal puestos, pero sin decir por qué.
 */
export function faltas(b: Borrador, esteAno = new Date().getFullYear()): Partial<Record<keyof Borrador, string>> {
  const f: Partial<Record<keyof Borrador, string>> = {}
  if (!b.nombre.trim()) f.nombre = 'Escribe el nombre del edificio.'
  if (!b.municipio.trim()) f.municipio = 'Escribe el municipio.'
  if (!b.provincia.trim()) f.provincia = 'Escribe la provincia.'
  if (b.codigo_postal.trim() && !/^[0-9]{5}$/.test(b.codigo_postal.trim())) f.codigo_postal = 'El código postal tiene 5 cifras.'
  const ano = (v: string) => /^[0-9]{4}$/.test(v.trim()) && Number(v) <= esteAno
  if (b.ano_construccion.trim() && !ano(b.ano_construccion)) {
    f.ano_construccion = `Escribe un año de 4 cifras, como mucho ${esteAno}.`
  }
  if (b.ano_ultima_reforma.trim() && !ano(b.ano_ultima_reforma)) {
    f.ano_ultima_reforma = `Escribe un año de 4 cifras, como mucho ${esteAno}.`
  } else if (b.ano_ultima_reforma.trim() && ano(b.ano_construccion) && Number(b.ano_ultima_reforma) < Number(b.ano_construccion)) {
    f.ano_ultima_reforma = 'La última reforma no puede ser anterior a la construcción.'
  }
  if (b.capacidad_personas.trim() && !/^[0-9]{1,6}$/.test(b.capacidad_personas.trim())) {
    f.capacidad_personas = 'Escribe cuántas personas caben, sin decimales.'
  }
  return f
}

/** La fila que se guarda. Lo vacío va como null, no como texto vacío, y los números como números. */
export function filaDe(b: Borrador): Omit<Edificio, 'id'> {
  const texto = (v: string) => v.trim() || null
  const numero = (v: string) => v.trim() === '' ? null : Number(v.trim())
  return {
    nombre: b.nombre.trim(), tipo: b.tipo, via: texto(b.via), municipio: b.municipio.trim(), provincia: b.provincia.trim(),
    codigo_postal: texto(b.codigo_postal), referencia_catastral: texto(b.referencia_catastral),
    ano_construccion: numero(b.ano_construccion), ano_ultima_reforma: numero(b.ano_ultima_reforma),
    capacidad_personas: numero(b.capacidad_personas), propiedad: texto(b.propiedad), gestion: texto(b.gestion),
    temporada_apertura: texto(b.temporada_apertura), temporada_cierre: texto(b.temporada_cierre), notas: texto(b.notas),
  }
}

/** Guarda la ficha. Envía solo las columnas que la base de datos deja cambiar. */
export async function guardar(supabase: SupabaseClient, id: string, b: Borrador): Promise<void> {
  const { error, count } = await supabase.from('edificios').update(filaDe(b), { count: 'exact' }).eq('id', id)
  // 23514: una regla de la tabla, como el código postal. No debería pasar: faltas() lo mira antes.
  if (error?.code === '23514') throw new Error('No se ha podido guardar: revisa el código postal y la capacidad.')
  if (error) throw new Error(`No se ha podido guardar: ${error.message}`)
  if (count === 0) throw new Error('No se ha podido guardar: no tienes permiso.')
}
