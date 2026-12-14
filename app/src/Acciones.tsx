// La barra de abajo del móvil (#131): lo que se puede hacer en la pantalla en la que se está, al alcance del pulgar.
//
// La barra está en el marco (Inicio.tsx), pero sus botones los pone cada pantalla, porque dependen de su estado:
// si hay una ficha abierta, si hay PDF elegidos, si se está enviando… Cada pantalla los pinta dentro de <Acciones>,
// que los lleva al hueco de la barra con createPortal. Así la lógica se queda en la pantalla.
//
// En el ordenador no hay barra: <Acciones> no pinta nada, y cada pantalla enseña sus botones como antes.

import { type ChangeEvent, createContext, type MouseEvent, type ReactNode, useContext, useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'

/** El hueco de la barra. `null` si no hay barra, en el ordenador. Lo da Inicio.tsx. */
export const HuecoAcciones = createContext<HTMLElement | null>(null)

/** Si la pantalla tiene la barra de abajo (en el móvil). Entonces lo que va en la barra no se repite en la pantalla. */
export const useConBarra = () => useContext(HuecoAcciones) !== null

/** Lleva sus botones a la barra de abajo. Sin barra, no pinta nada. */
export function Acciones({ children }: { children: ReactNode }) {
  const hueco = useContext(HuecoAcciones)
  return hueco ? createPortal(children, hueco) : null
}

/** Los iconos de la barra: un solo trazo cada uno, del color del texto. */
const ICONO = {
  anadir: 'M12 5v14M5 12h14',
  archivo: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  buscar: 'M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13zM20 20l-4.8-4.8',
  caducados: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7v5l3 2',
  cerrar: 'M6 6l12 12M18 6 6 18',
  certificado: 'M12 3a5 5 0 1 0 0 10a5 5 0 1 0 0-10zM9 12l-2 9 5-3 5 3-2-9',
  descargar: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  elegir: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M12 11v6M9 14h6',
  enviar: 'M21 3 3 10l7 3 3 7zM10 13 21 3',
  foto: 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z',
  guardar: 'M5 12.5 10 17 19 7',
  instalacion: 'M12 21s-6-5.5-6-10a6 6 0 1 1 12 0c0 4.5-6 10-6 10zM12 9a2 2 0 1 0 0 4a2 2 0 1 0 0-4z',
  organizar: 'M4 6h16M7 12h10M10 18h4',
  papelera: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  seccion: 'M4 6h16M4 12h16M4 18h10',
  subir: 'M12 16V4M7 9l5-5 5 5M5 20h14',
} as const

export type Icono = keyof typeof ICONO

function Dibujo({ icono }: { icono: Icono }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true"><path d={ICONO[icono]} /></svg>
  )
}

interface Comun {
  icono: Icono
  nombre: string
  /** La acción principal: a la derecha, en verde y más ancha. Una por barra como mucho. */
  principal?: boolean
  /** La principal, en rojo: para confirmar algo que se quita, como enviar a la papelera. */
  peligro?: boolean
  disabled?: boolean
}

const clases = (principal?: boolean, peligro?: boolean, apagado?: boolean, marcado?: boolean) =>
  ['accion', principal && 'principal', peligro && 'peligro', apagado && 'apagado', marcado && 'marcado'].filter(Boolean).join(' ')

/** Un botón de la barra, con icono y texto. `pulsado` lo deja marcado mientras está activo, como «Caducados». */
export function Accion({ icono, nombre, principal, peligro, disabled, pulsado, autoFocus, onClick }: Comun & {
  pulsado?: boolean
  autoFocus?: boolean
  onClick: () => void
}) {
  return (
    <button type="button" className={clases(principal, peligro)} aria-pressed={pulsado} disabled={disabled} autoFocus={autoFocus}
      onClick={onClick}>
      <Dibujo icono={icono} />
      <span className="accion-nombre">{nombre}</span>
    </button>
  )
}

/**
 * Un botón de la barra que abre el selector de archivos del móvil, como «Foto» o «Elegir PDF».
 * Sigue siendo un <input type="file"> dentro de su <label>: así lo abre cualquier navegador.
 * El campo no se ve, pero se llega a él con el tabulador, y entonces se marca el botón entero.
 * `marcado` lo deja marcado cuando ya hay un archivo, como el certificado del parte. Al pulsarlo, se elige otro.
 */
export function AccionArchivo({ icono, nombre, principal, disabled, marcado, accept, multiple, alElegir }: Comun & {
  marcado?: boolean
  accept: string
  multiple?: boolean
  alElegir: (e: ChangeEvent<HTMLInputElement>) => void
}) {
  return (
    <label className={clases(principal, false, disabled, marcado)}>
      <input type="file" className="oculto" accept={accept} multiple={multiple} disabled={disabled} onChange={alElegir} />
      <Dibujo icono={icono} />
      <span className="accion-nombre">{nombre}</span>
    </label>
  )
}

/**
 * El botón para añadir a una lista de Configuración, como «Añadir instalación».
 * En el ordenador va encima de la lista, como antes. En el móvil es la acción principal de la barra.
 */
export function Anadir({ nombre, onClick }: { nombre: string; onClick: () => void }) {
  return useConBarra()
    ? <Acciones><Accion icono="anadir" nombre={nombre} principal onClick={onClick} /></Acciones>
    : <div><button className="btn prim" onClick={onClick}>{nombre}</button></div>
}

/**
 * La hoja que sube desde abajo, para lo secundario: organizar, elegir la instalación, cambiar de sección.
 * Es un <dialog> modal: el foco se queda dentro, y se cierra con Escape, con «Listo» y tocando fuera.
 * Quien la usa la cierra también al elegir.
 */
export function Hoja({ titulo, abierta, cerrar, children }: {
  titulo: string
  abierta: boolean
  cerrar: () => void
  children: ReactNode
}) {
  const dialogo = useRef<HTMLDialogElement>(null)
  const id = useId()

  useEffect(() => {
    const d = dialogo.current
    if (!d) return
    if (abierta && !d.open) d.showModal()
    else if (!abierta && d.open) d.close()
  }, [abierta])

  // Donde el navegador no sabe de `closedby` (Safari, Chrome antes del 134), tocar fuera también la cierra.
  function tocarFuera(e: MouseEvent<HTMLDialogElement>) {
    if ('closedBy' in HTMLDialogElement.prototype || e.target !== e.currentTarget) return
    const caja = e.currentTarget.getBoundingClientRect()
    const dentro = caja.top <= e.clientY && e.clientY <= caja.bottom && caja.left <= e.clientX && e.clientX <= caja.right
    if (!dentro) e.currentTarget.close()
  }

  return (
    <dialog ref={dialogo} className="hoja" closedby="any" aria-labelledby={id} onClose={cerrar} onClick={tocarFuera}>
      <div className="hoja-cab">
        <h2 id={id}>{titulo}</h2>
        <button type="button" className="btn" onClick={cerrar}>Listo</button>
      </div>
      {children}
    </dialog>
  )
}
