import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { mensajeError, SIN_RED } from './archivo.ts'
import { type Donde, HaCambiado, type Hecho, NUEVA } from './fichas.ts'

/** Un formulario avisa así de si tiene cambios sin guardar. `quien` lo distingue de otro abierto en la misma ficha. */
export type Avisar = (quien: string, hay: boolean) => void

/** El aviso de lo que se acaba de hacer en una lista, o el error si ha fallado. */
export function Aviso({ hecho }: { hecho?: Hecho | null }) {
  if (!hecho) return null
  return hecho.fallo
    ? <p className="error" role="alert">{hecho.texto}</p>
    : <p className="hecho" role="status">{hecho.texto}</p>
}

/**
 * Una fila de lista que abre su ficha justo debajo, sin salir de la lista (#122, #123). Es la forma de toda la aplicación.
 * La fila es un botón con aria-expanded. La abierta se marca con algo más que el color: negrita y la flecha hacia arriba.
 * Sin `alternar`, la fila no se abre: por ejemplo, un tipo de documento de serie.
 * Con `alternar` pero sin `abierta`, es un botón que lleva a otro sitio, como los últimos partes de Inicio.
 * Qué fila está abierta lo lleva la lista, con useFicha.
 */
export function Fila({ id, abierta, alternar, lado, ficha, hecho, children }: {
  /** El identificador de la fila en la página: el que da useFicha. */
  id: string
  abierta?: boolean
  alternar?: () => void
  /** Lo que va a la derecha de la fila: chips o una marca. */
  lado?: ReactNode
  /** La ficha, que se ve debajo de la fila cuando está abierta. */
  ficha?: ReactNode
  /** Lo que se acaba de hacer, debajo de la fila. Con `antes`, encima: en el sitio de la fila que se ha borrado. */
  hecho?: Hecho
  /** El nombre y los datos de la fila. */
  children: ReactNode
}) {
  const aviso = <Aviso hecho={hecho} />
  const contenido = <><div>{children}</div>{lado}</>
  return (
    <li className={abierta ? 'abierta' : undefined}>
      {hecho?.antes && aviso}
      {alternar
        ? (
          <button id={id} type="button" className="item" aria-expanded={abierta} onClick={alternar}>
            {contenido}
            {abierta !== undefined && (
              <span className="flecha" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
                  strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
              </span>
            )}
          </button>
        )
        : <div id={id} className="item est">{contenido}</div>}
      {!hecho?.antes && aviso}
      {abierta && ficha}
    </li>
  )
}

/**
 * Qué ficha de una lista está abierta, y cómo se abre y se cierra (#123). Es lo mismo en todas las listas:
 * - Solo una a la vez. Al abrir otra, la anterior se cierra. Tocar la fila abierta la cierra.
 * - Al abrirla, la pantalla la trae a la vista sin saltar: si ya se ve, no se mueve.
 * - Al cerrarla, el foco vuelve a su fila, para seguir por la lista desde ahí.
 * - Si tiene cambios sin guardar, pregunta antes de perderlos.
 * - Tras guardar o borrar, dice lo hecho junto a la fila, no arriba del todo.
 * - Si falla, el error sale en la ficha que falló. Si ya no está abierta, junto a su fila, y nunca en otra ficha.
 * - Si falla porque otra persona ha cambiado algo, la lista se vuelve a leer, sin cerrar la ficha ni perder lo escrito.
 * `prefijo` distingue las filas de esta lista de las de otra en la misma página.
 * Con `arriba`, los cambios sin guardar cuentan también en la ficha que contiene la lista: las revisiones de una instalación.
 */
export function useFicha(prefijo: string, { inicial = null, alHacer, arriba }: {
  /** La ficha abierta al llegar: por ejemplo, el documento elegido en Inicio. */
  inicial?: string | null
  /**
   * Tras cada cambio hecho con `hacer`, para volver a leer la lista. Con `trasFallo`, el cambio no se ha hecho porque
   * otra persona ha cambiado algo (`HaCambiado`): si entonces no se puede leer, hay que dejar la lista como estaba.
   */
  alHacer?: (trasFallo: boolean) => void
  arriba?: Avisar
} = {}) {
  const [abierta, ponerAbierta] = useState<string | null>(inicial)
  // La abierta ahora mismo. Al terminar algo que tardó, puede ser ya otra: la que se abrió mientras tanto.
  const ahora = useRef(inicial)
  function setAbierta(id: string | null) {
    ahora.current = id
    ponerAbierta(id)
  }
  const [hecho, setHecho] = useState<Hecho | null>(null)
  const [ocupado, setOcupado] = useState(false)
  // El error del último cambio, y de qué ficha era: cuando llega, puede haber ya otra abierta.
  const [fallo, setFallo] = useState<{ de: string | null; texto: string } | null>(null)
  // Los formularios de la ficha abierta que tienen cambios sin guardar.
  const cambios = useRef(new Set<string>())

  const idFila = (id: string) => `${prefijo}-${id}`
  const fila = (id: string) => document.getElementById(idFila(id))

  const cambiado = useCallback<Avisar>((quien, hay) => {
    if (hay) cambios.current.add(quien)
    else cambios.current.delete(quien)
    arriba?.(quien, hay)
  }, [arriba])

  /** ¿Se puede dejar la ficha abierta? Si tiene cambios sin guardar, se pregunta. */
  const soltar = () => cambios.current.size === 0 || confirm('Hay cambios sin guardar. Si sigues, se pierden. ¿Seguir?')

  /** Lleva la pantalla a la fila y a su ficha. Si ya se ven, no la mueve. */
  function llevar(id: string) {
    fila(id)?.closest('li')?.scrollIntoView({ block: 'nearest' })
  }

  function enfocar(id: string) {
    fila(id)?.focus({ preventScroll: true })
    llevar(id)
  }

  /** Abre una ficha, o cierra la abierta si se toca otra vez su fila. Con NUEVA, abre la de algo nuevo, arriba de la lista. */
  function abrir(id: string) {
    if (id === abierta) {
      if (id !== NUEVA) cerrar()
      return
    }
    if (!soltar()) return
    // flushSync pinta la ficha ya. Sin él, aún no estaría al llevar la pantalla hasta ella.
    flushSync(() => {
      setAbierta(id)
      setHecho(null)
      setFallo(null)
    })
    if (id !== NUEVA) llevar(id)
  }

  /** Cierra la ficha abierta y deja el foco en su fila. */
  function cerrar() {
    if (!soltar()) return
    const era = abierta
    flushSync(() => {
      setAbierta(null)
      setFallo(null)
    })
    if (era && era !== NUEVA) enfocar(era)
  }

  /**
   * Tras guardar o borrar lo de la ficha `de`: la cierra sin preguntar y dice lo hecho en `donde`.
   * Si es junto a una fila, el foco va a ella. Pero si mientras tanto se ha abierto otra ficha, esa sigue abierta y con el foco.
   */
  function terminar(texto: string, donde: Donde = {}, de = ahora.current) {
    const cierra = ahora.current === de
    flushSync(() => {
      if (cierra) setAbierta(null)
      setHecho({ texto, ...donde })
    })
    if (cierra && donde.fila) enfocar(donde.fila)
  }

  /** Hace un cambio. Si sale bien, termina. Si falla, la ficha se queda como estaba y dice el error: ver `fallo`. */
  async function hacer(cambio: () => Promise<unknown>, texto: string, donde?: Donde) {
    const de = ahora.current
    setOcupado(true)
    setFallo(null)
    try {
      await cambio()
      terminar(texto, donde, de)
      alHacer?.(false)
    } catch (e) {
      setFallo({ de, texto: mensajeError(e as Error, SIN_RED) })
      if (e instanceof HaCambiado) alHacer?.(true)
    } finally {
      setOcupado(false)
    }
  }

  /**
   * Hace algo que no cambia la lista, como descargar: no cierra la ficha ni dice nada si sale bien.
   * Si falla, el error se dice como en `hacer`. El de otra ficha no se quita: quizá aún no se ha leído.
   */
  async function intentar(accion: () => Promise<unknown>) {
    const de = ahora.current
    setFallo(f => f?.de === de ? null : f)
    try {
      await accion()
    } catch (e) {
      setFallo({ de, texto: mensajeError(e as Error, SIN_RED) })
    }
  }

  const enSuFicha = fallo !== null && fallo.de === abierta
  // Lo que se dice en la lista: el error de una ficha que ya no está abierta o, si no hay, lo último hecho.
  // Algo nuevo no tiene fila, así que su error se dice arriba de la lista.
  const dicho: Hecho | null = fallo && !enSuFicha
    ? { texto: fallo.texto, fallo: true, fila: fallo.de && fallo.de !== NUEVA ? fallo.de : undefined }
    : hecho

  return {
    abierta, abrir, cerrar, hacer, intentar, ocupado, idFila, cambiado, llevar,
    /** El error de la ficha abierta. El de otra se dice en la lista, con `hecho` y `hechoEn`. */
    error: enSuFicha ? fallo.texto : '',
    /** Cierra sin preguntar ni mover el foco: cuando cambia la lista entera. */
    quitar: () => setAbierta(null),
    /** Lo hecho que no es de ninguna fila, como algo nuevo: se dice arriba de la lista. */
    hecho: dicho && !dicho.fila ? dicho : null,
    /** Lo hecho que se dice junto a la fila `id`. */
    hechoEn: (id: string) => dicho?.fila === id ? dicho : undefined,
    /** Lo hecho que no es de ninguna de estas filas. Para una lista con buscador: la fila puede no estar a la vista. */
    hechoFueraDe: (ids: readonly string[]) => dicho?.fila && ids.includes(dicho.fila) ? null : dicho,
  }
}

/**
 * Cuándo leer una lista: al llegar y cada vez que se llama a `releer`. `lectura` va en las dependencias del efecto que lee.
 * Con `trasFallo`, hay una ficha abierta con un error: si no se puede leer, se deja lo que había, para no perder lo escrito.
 */
export function useLectura() {
  const [lectura, setLectura] = useState({ veces: 0, trasFallo: false })
  const releer = (trasFallo = false) => setLectura(l => ({ veces: l.veces + 1, trasFallo }))
  return { lectura, releer }
}

/**
 * Quita lo elegido en un desplegable si, al volver a leer la lista, ya no está entre las opciones (#153).
 * Si no, el navegador enseñaría la primera opción, pero se guardaría la de antes.
 */
export function useQuitarSiNoEsta(opciones: readonly { id: string }[], elegida: string, quitar: () => void) {
  const [antes, setAntes] = useState(opciones)
  if (antes === opciones) return
  setAntes(opciones)
  if (antes.some(o => o.id === elegida) && !opciones.some(o => o.id === elegida)) quitar()
}

/**
 * Avisa a la lista de si un formulario tiene cambios sin guardar: compara lo que hay con lo que había al abrirlo.
 * Al cerrarse el formulario, deja de contar.
 */
export function useCambios(valor: unknown, avisar?: Avisar) {
  const quien = useId()
  const [inicial] = useState(() => JSON.stringify(valor))
  const hay = JSON.stringify(valor) !== inicial
  useEffect(() => {
    avisar?.(quien, hay)
    return () => avisar?.(quien, false)
  }, [avisar, quien, hay])
}
