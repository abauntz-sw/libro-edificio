import { fechaCorta } from './archivo.ts'
import { NOMBRE_TIPO } from './parte.ts'
import type { ParteVisto } from './resumen.ts'

/**
 * Una lista de partes que ya han llegado al Libro: la frase, la fecha, la instalación y quién lo hizo.
 * Los de la persona conectada llevan la marca «Tuyo». Está en Inicio (#111), y la usará el #80 para
 * los partes de una instalación. Cuando exista la ficha de un parte, cada fila llevará a ella.
 */
export function UltimosPartes({ partes, etiqueta }: { partes: ParteVisto[]; etiqueta: string }) {
  if (partes.length === 0) return <p className="suave">Aún no hay partes.</p>
  return (
    <ul className="lista" aria-label={etiqueta}>
      {partes.map(p => (
        <li key={p.id}>
          <div className="item est">
            <div>
              <b>{p.descripcion}</b>
              <span className="suave peq">{fechaCorta(p.fecha)} · {p.instalacion} · {p.quien}</span>
            </div>
            <span className="chips">
              <span className="chip">{NOMBRE_TIPO[p.tipo]}</span>
              {p.mio && <span className="chip ok">Tuyo</span>}
            </span>
          </div>
        </li>
      ))}
    </ul>
  )
}
