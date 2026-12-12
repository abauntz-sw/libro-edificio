import type { ReactNode } from 'react'
import { fechaCorta } from './archivo.ts'
import { NOMBRE_TIPO } from './parte.ts'
import type { ParteVisto } from './resumen.ts'

/**
 * Una lista de partes que ya han llegado al Libro: la frase, la fecha, la instalación y quién lo hizo.
 * Los de la persona conectada llevan la marca «Tuyo». Está en Inicio (#111) y en la pantalla Partes (#80).
 * Con `abrir`, cada fila es un botón. Con `fichaDe`, además, la ficha del parte abierto se ve debajo de su fila.
 */
export function UltimosPartes<P extends ParteVisto>({ partes, etiqueta, abrir, abierto = null, conInstalacion = true, detalle, fichaDe }: {
  partes: P[]
  etiqueta: string
  abrir?: (id: string) => void
  /** El parte abierto. Con `fichaDe`, su ficha va debajo de su fila. */
  abierto?: string | null
  /** Sin la instalación en cada fila, cuando todos son de la misma. */
  conInstalacion?: boolean
  /** Una línea más en cada fila, por ejemplo qué revisión cierra y cuántas fotos lleva. */
  detalle?: (parte: P) => string
  /** La ficha del parte abierto, que va debajo de su fila. */
  fichaDe?: (parte: P) => ReactNode
}) {
  if (partes.length === 0) return <p className="suave">Aún no hay partes.</p>
  return (
    <ul className="lista" aria-label={etiqueta}>
      {partes.map(p => {
        const linea = detalle?.(p)
        const contenido = (
          <>
            <div>
              <b>{p.descripcion}</b>
              <span className="suave peq">
                {[fechaCorta(p.fecha), conInstalacion && p.instalacion, p.quien].filter(Boolean).join(' · ')}
              </span>
              {linea && <span className="suave peq">{linea}</span>}
            </div>
            <span className="chips">
              <span className="chip">{NOMBRE_TIPO[p.tipo]}</span>
              {p.mio && <span className="chip ok">Tuyo</span>}
            </span>
          </>
        )
        return (
          <li key={p.id}>
            {abrir
              ? (
                <button id={idDeFila(p.id)} className="item" onClick={() => abrir(p.id)}
                  aria-expanded={fichaDe ? p.id === abierto : undefined}>{contenido}</button>
              )
              : <div className="item est">{contenido}</div>}
            {fichaDe && p.id === abierto && fichaDe(p)}
          </li>
        )
      })}
    </ul>
  )
}

/** El identificador de la fila de un parte, para devolverle el foco al cerrar su ficha. */
export const idDeFila = (id: string) => `parte-${id}`
