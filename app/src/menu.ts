// El menú lateral (#124): qué opciones ve cada perfil, en qué orden y cuál se marca.
//
// Es una propuesta de Iñigo sobre la del issue: en lugar de una barra arriba (y abajo en el móvil),
// un menú a la izquierda, como el de Claude. En el ordenador está siempre a la vista y se puede plegar.
// En el móvil se abre con ☰ por encima de la pantalla. Ver Menu.tsx.
//
// No lee nada de la red: sin conexión funciona igual.

import type { Perfil } from './acceso.ts'

/** Las pantallas de la aplicación. Cada una se apunta en el historial, para que «atrás» vuelva a la anterior (#93). */
export type Pantalla = 'inicio' | 'archivo' | 'papelera' | 'partes' | 'huecos' | 'subir' | 'parte' | 'configuracion'
export const PANTALLAS: readonly Pantalla[] = ['inicio', 'archivo', 'papelera', 'partes', 'huecos', 'subir', 'parte', 'configuracion']

export interface Opcion {
  pantalla: Pantalla
  nombre: string
}

const opcion = (pantalla: Pantalla, nombre: string): Opcion => ({ pantalla, nombre })
const INICIO = opcion('inicio', 'Inicio')
const ARCHIVO = opcion('archivo', 'Archivo')
const PARTES = opcion('partes', 'Partes')
const SUBIR = opcion('subir', 'Subir')
const FALTAN = opcion('huecos', 'Faltan')
const PARTE = opcion('parte', 'Registrar parte')

/**
 * Las opciones de cada perfil. `lista` va arriba; `abajo`, al pie, junto a la persona.
 * «Registrar parte» es la última de la lista y se ve destacada. «Configuración», solo para la administración, va abajo.
 * «Partes», los que ya han llegado (#80), va detrás del Archivo: todos los perfiles los consultan.
 * La Papelera no está: es un apartado del Archivo. La base de datos comprueba los permisos igualmente.
 */
export function opcionesDe(perfil: Perfil): { lista: Opcion[]; abajo: Opcion[] } {
  switch (perfil) {
    case 'admin': return { lista: [INICIO, ARCHIVO, PARTES, SUBIR, FALTAN, PARTE], abajo: [opcion('configuracion', 'Configuración')] }
    case 'guarda': return { lista: [INICIO, ARCHIVO, PARTES, FALTAN, PARTE], abajo: [] }
    case 'empresa': return { lista: [INICIO, opcion('archivo', 'Tus documentos'), PARTES, SUBIR, PARTE], abajo: [] }
    case 'consulta': return { lista: [INICIO, ARCHIVO, PARTES, FALTAN], abajo: [] }
  }
}

/** La opción del menú que se marca en cada pantalla. La Papelera es un apartado del Archivo. */
export const opcionDe = (pantalla: Pantalla): Pantalla => pantalla === 'papelera' ? 'archivo' : pantalla

/** El nombre de cada pantalla, para la barra de arriba del móvil. */
export function tituloDe(pantalla: Pantalla, perfil: Perfil): string {
  if (pantalla === 'archivo' && perfil === 'empresa') return 'Tus documentos'
  const titulos: Record<Pantalla, string> = {
    inicio: 'Inicio', archivo: 'Archivo', papelera: 'Papelera', partes: 'Partes', huecos: 'Documentos que faltan', subir: 'Subir documentos',
    parte: 'Registrar parte', configuracion: 'Configuración',
  }
  return titulos[pantalla]
}

/** Las palabras que no cuentan para las iniciales: «Guarda de Ejemplo» es GE. */
const ENLACES = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e'])

/** Las iniciales de una persona o empresa, para su círculo: dos letras como mucho. */
export function iniciales(nombre: string): string {
  const palabras = nombre.trim().split(/\s+/).filter(p => p !== '' && !ENLACES.has(p.toLowerCase()))
  return palabras.slice(0, 2).map(p => p[0].toLocaleUpperCase('es')).join('')
}
