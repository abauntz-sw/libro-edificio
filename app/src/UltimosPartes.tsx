import type { ReactNode } from 'react'
import { fechaCorta } from './archivo.ts'
import { Fila } from './Fila.tsx'
import { NOMBRE_TIPO } from './parte.ts'
import type { ParteVisto, Registro } from './resumen.ts'

/**
 * Una lista de partes que ya han llegado al Libro: la frase, la fecha, la instalación y quién lo hizo.
 * Si la administración lo registró en nombre de una empresa, dice las dos cosas (#151).
 * Los de la persona conectada llevan la marca «Tuyo». Está en Inicio (#111) y en la pantalla Partes (#80).
 * Con `abrir`, cada fila es un botón. Con `fichaDe`, además, la ficha del parte abierto se ve debajo de su fila (Fila.tsx).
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
        return (
          <Fila
            key={p.id} id={idDeFila(p.id)} alternar={abrir && (() => abrir(p.id))}
            abierta={fichaDe ? p.id === abierto : undefined} ficha={fichaDe && p.id === abierto && fichaDe(p)}
            lado={(
              <span className="chips">
                <span className="chip">{NOMBRE_TIPO[p.tipo]}</span>
                {p.mio && <span className="chip ok">Tuyo</span>}
              </span>
            )}
          >
            <b>{p.descripcion}</b>
            <span className="suave peq">
              {[fechaCorta(p.fecha), conInstalacion && p.instalacion, p.quien, p.registro && LO_REGISTRO[p.registro]].filter(Boolean).join(' · ')}
            </span>
            {linea && <span className="suave peq">{linea}</span>}
          </Fila>
        )
      })}
    </ul>
  )
}

const LO_REGISTRO: Record<Registro, string> = { Tú: 'Lo registraste tú', Administración: 'Lo registró la administración' }

/** Con este prefijo, la pantalla Partes lleva sus fichas con useFicha: así sus filas se llaman como las de aquí. */
export const PREFIJO = 'parte'

/** El identificador de la fila de un parte, para devolverle el foco al cerrar su ficha. */
const idDeFila = (id: string) => `${PREFIJO}-${id}`
