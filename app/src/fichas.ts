/**
 * Lo que comparten las listas que abren la ficha de cada fila debajo de ella (#122, #123).
 * La parte que se ve y el estado están en Fila.tsx.
 */

/** La ficha de algo que aún no existe. No tiene fila: se abre arriba de la lista. No puede ser un identificador. */
export const NUEVA = ':nueva'

/**
 * El error de un cambio que no se puede hacer porque otra persona ha cambiado algo después de abrir la lista:
 * por ejemplo, ha subido un documento del tipo que se iba a borrar. Al salir, la lista se vuelve a leer (#153).
 */
export class HaCambiado extends Error {}

/** Dónde se dice lo que se acaba de hacer: junto a una fila (debajo, o encima con `antes`), o sin `fila`, arriba de la lista. */
export type Donde = { fila?: string; antes?: boolean }

/** Lo que se acaba de hacer, como «Guardado: Antena.», y dónde se dice. Con `fallo`, es el error de lo que no se ha podido hacer. */
export type Hecho = Donde & { texto: string; fallo?: boolean }

/**
 * Dónde decir que se ha borrado una fila: en su sitio, para no mover a nadie de donde estaba.
 * Es debajo de la anterior. Si era la primera, encima de la siguiente. Si era la única, arriba de la lista.
 */
export function enSuSitio(ids: readonly string[], id: string): Donde {
  const i = ids.indexOf(id)
  if (i > 0) return { fila: ids[i - 1] }
  if (i === 0 && ids.length > 1) return { fila: ids[1], antes: true }
  return {}
}
