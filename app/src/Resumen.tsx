import type { SupabaseClient } from '@supabase/supabase-js'
import { type ReactNode, useEffect, useState } from 'react'
import type { Acceso } from './acceso.ts'
import { fechaCorta, hoy, mensajeError } from './archivo.ts'
import { CLAVE, conRecuerdo } from './recuerdo.ts'
import {
  type Aviso, avisosDeHoy, cuando, DIAS_AVISO_INICIO, leerResumen, proximasDeHoy, type Resumen as Datos, textoFaltan, vencido,
} from './resumen.ts'
import { UltimosPartes } from './UltimosPartes.tsx'

type Carga =
  | { paso: 'cargando' }
  /**
   * `deMemoria`: con lo de la última vez, porque no se ha podido leer lo de ahora.
   * `sinRed`: el móvil sabía que no tenía red. Si no, la lectura ha fallado por otra cosa (#115).
   */
  | { paso: 'listo'; datos: Datos; deMemoria: boolean; sinRed: boolean }
  | { paso: 'error'; mensaje: string }

/** Una fila de una lista. Si se puede tocar, es un botón; si no, solo se lee. */
function Fila({ accion, children }: { accion?: () => void; children: ReactNode }) {
  return accion
    ? <button className="item" onClick={accion}>{children}</button>
    : <div className="item est">{children}</div>
}

/**
 * Lo que necesita atención, en Inicio (#111): avisos, próximas revisiones, últimos partes y cuántos documentos faltan.
 * Cada persona ve lo suyo, porque la base de datos solo le devuelve eso.
 */
export function Resumen({
  supabase, authId, acceso, accesoDeMemoria, actualizar, abrirDocumento, registrarEn, verHuecos, abrirParte, verPartes,
}: {
  supabase: SupabaseClient
  authId: string
  acceso: Acceso
  /** Si Inicio ya avisa de que no hay conexión: entonces aquí no se repite. */
  accesoDeMemoria: boolean
  /** Cambia cuando llega un parte de este móvil: entonces se vuelve a leer, para que salga entre los últimos. */
  actualizar: number
  abrirDocumento: (id: string) => void
  /** Abre el formulario de parte con esa instalación elegida, como un QR. */
  registrarEn: (instalacion: string) => void
  verHuecos: () => void
  /** Abre la ficha de un parte, en la pantalla Partes. */
  abrirParte: (id: string) => void
  verPartes: () => void
}) {
  const [carga, setCarga] = useState<Carga>({ paso: 'cargando' })
  const [intento, setIntento] = useState(0)
  const dia = hoy()

  useEffect(() => {
    // Al volver a leer se sigue viendo lo anterior hasta que llega lo nuevo: así la pantalla no salta.
    let vigente = true
    conRecuerdo(CLAVE.resumen(authId), () => leerResumen(supabase, acceso, dia)).then(
      ({ datos, deMemoria }) => vigente && setCarga({ paso: 'listo', datos, deMemoria, sinRed: globalThis.navigator?.onLine === false }),
      (error: Error) => vigente && setCarga({ paso: 'error', mensaje: mensajeError(error) }),
    )
    return () => { vigente = false }
  }, [supabase, authId, acceso, dia, intento, actualizar])

  if (carga.paso === 'cargando') return <p className="suave">Cargando los avisos…</p>
  if (carga.paso === 'error') {
    return (
      <div className="pila">
        <p className="error" role="alert">{carga.mensaje}</p>
        <div>
          <button className="btn" onClick={() => { setCarga({ paso: 'cargando' }); setIntento(n => n + 1) }}>Reintentar</button>
        </div>
      </div>
    )
  }

  const { datos } = carga
  const avisos = avisosDeHoy(datos.avisos, dia)
  const proximas = proximasDeHoy(datos.proximas, dia)
  // La consulta solo mira: una revisión no le lleva a registrar el parte.
  const registra = acceso.perfil !== 'consulta'
  const accionDe = (a: Aviso) =>
    a.clase === 'documento' ? () => abrirDocumento(a.id)
    : registra && a.instalacionId ? () => registrarEn(a.instalacionId as string)
    : undefined

  return (
    <>
      {carga.deMemoria && !accesoDeMemoria && (
        <p className="sin-red" role="status">
          {carga.sinRed ? 'Sin conexión. Ves los avisos de la última vez que hubo red.'
            : 'No se ha podido leer lo de ahora. Ves los avisos de la última vez.'}
        </p>
      )}
      {acceso.perfil === 'empresa' && (
        <p>Tus instalaciones: <b>{datos.instalaciones.join(', ') || 'ninguna'}</b>.</p>
      )}

      <section className="pila seccion" aria-labelledby="t-avisos">
        <h2 id="t-avisos">Avisos</h2>
        {avisos.length === 0 ? <p className="suave">No hay nada vencido ni que venza en {DIAS_AVISO_INICIO} días.</p> : (
          <>
            <p className="suave peq">
              {registra ? 'Toca un documento para ver su ficha, o una revisión para registrar su parte.' : 'Toca un documento para ver su ficha.'}
            </p>
            <ul className="lista" aria-labelledby="t-avisos">
              {avisos.map(a => (
                <li key={`${a.clase}-${a.id}`}>
                  <Fila accion={accionDe(a)}>
                    <div>
                      <b>{a.titulo}</b>
                      <span className="suave peq">{cuando(a, dia)}{a.instalacion ? ` · ${a.instalacion}` : ''}</span>
                    </div>
                    <span className={`chip ${vencido(a, dia) ? 'crit' : 'aviso'}`}>{vencido(a, dia) ? 'Urgente' : 'Pronto'}</span>
                  </Fila>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="pila seccion" aria-labelledby="t-proximas">
        <h2 id="t-proximas">Próximas revisiones</h2>
        {proximas.length === 0 ? <p className="suave">No hay revisiones con fecha prevista.</p> : (
          <>
            {registra && <p className="suave peq">Toca una para registrar su parte.</p>}
            <ul className="lista" aria-labelledby="t-proximas">
              {proximas.map(p => (
                <li key={p.id}>
                  <Fila accion={registra ? () => registrarEn(p.instalacionId) : undefined}>
                    <div>
                      <b>{p.descripcion}</b>
                      <span className="suave peq">{p.instalacion}{p.aCargo ? ' · A tu cargo' : ''}</span>
                    </div>
                    <span className="chip">{fechaCorta(p.fecha)}</span>
                  </Fila>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="pila seccion" aria-labelledby="t-partes">
        <h2 id="t-partes">Últimos partes</h2>
        <p className="suave peq">Los que ya han llegado al Libro. Toca uno para ver su ficha, con sus fotos.</p>
        <UltimosPartes partes={datos.partes} etiqueta="Últimos partes" abrir={abrirParte} />
        <div><button className="btn" onClick={verPartes}>Ver todos los partes</button></div>
      </section>

      <section className="pila seccion" aria-labelledby="t-faltan">
        <h2 id="t-faltan">Documentación que falta</h2>
        <p>{textoFaltan(datos.faltan)}</p>
        {datos.faltan.documentos > 0 && <div><button className="btn" onClick={verHuecos}>Ver qué falta</button></div>}
      </section>
    </>
  )
}
