import type { SupabaseClient } from '@supabase/supabase-js'
import { type MouseEvent, type Ref, useEffect, useId, useRef, useState } from 'react'
import type { Acceso } from './acceso.ts'
import { Accion, Acciones, Hoja, useConBarra } from './Acciones.tsx'
import { bajarDocumento, fechaCorta as fecha, guardarPdf, mensajeError, SIN_RED } from './archivo.ts'
import { NOMBRE_TIPO } from './parte.ts'
import {
  bajarFoto, detalles, fechaYHora, juntar, leerNombres, leerParte, leerPartes, type Nombres, type ParteCompleto, textoHoras,
} from './partes.ts'
import { idDeFila, UltimosPartes } from './UltimosPartes.tsx'

type Carga =
  | { paso: 'cargando' }
  | { paso: 'listo'; partes: ParteCompleto[]; hayMas: boolean }
  | { paso: 'error'; mensaje: string }

/**
 * Los partes que ya han llegado al Libro (#80), de más nuevo a más viejo, de todas las instalaciones o de una.
 * Llegan de 20 en 20. Al tocar uno, su ficha se abre debajo, con sus fotos y su certificado.
 * No se cambia nada: un parte no se edita ni se borra.
 *
 * En el móvil, la instalación se elige en una hoja, desde la barra de abajo (#131).
 */
export function Partes({ supabase, acceso, inicial = '', registrar }: {
  supabase: SupabaseClient
  acceso: Acceso
  /** Un parte que se abre al llegar, desde los últimos partes de Inicio. */
  inicial?: string
  /** Para quien registra partes, en la barra de abajo del móvil: el formulario, con la instalación elegida. */
  registrar?: (instalacion: string) => void
}) {
  const [nombres, setNombres] = useState<Nombres | null>(null)
  // Los nombres se leen una vez: al cambiar de instalación solo se piden los partes.
  const nombresLeidos = useRef<Nombres | null>(null)
  const [instalacion, setInstalacion] = useState<string | null>(null)
  const [carga, setCarga] = useState<Carga>({ paso: 'cargando' })
  const [intento, setIntento] = useState(0)
  const [mas, setMas] = useState({ cargando: false, error: '' })
  const [abierto, setAbierto] = useState<string | null>(inicial || null)
  // El parte de Inicio, si ya no está entre los primeros de la lista: se enseña aparte, encima.
  const [suelto, setSuelto] = useState<ParteCompleto | null>(null)
  // Cada lista nueva (otra instalación, Reintentar) cuenta una vuelta: lo que llegue de una vuelta anterior se tira.
  const vuelta = useRef(0)
  const ficha = useRef<HTMLElement>(null)
  const conBarra = useConBarra()
  // En el móvil, la hoja para elegir la instalación.
  const [eligiendo, setEligiendo] = useState(false)

  useEffect(() => {
    let vigente = true
    vuelta.current++
    async function leer() {
      const n = nombresLeidos.current ?? await leerNombres(supabase)
      nombresLeidos.current = n
      const pagina = await leerPartes(supabase, acceso, n, instalacion, 0)
      if (!vigente) return
      setNombres(n)
      setCarga({ paso: 'listo', ...pagina })
    }
    leer().catch((error: Error) => vigente && setCarga({ paso: 'error', mensaje: mensajeError(error) }))
    return () => { vigente = false }
  }, [supabase, acceso, instalacion, intento])

  const listo = carga.paso === 'listo' ? carga : null

  // El parte de Inicio: si no está en la primera página, se pide solo. Una sola vez.
  const buscado = useRef(!inicial)
  useEffect(() => {
    if (buscado.current || !listo || !nombres) return
    buscado.current = true
    if (listo.partes.some(p => p.id === inicial)) return
    leerParte(supabase, acceso, nombres, inicial).then(p => p ? setSuelto(p) : setAbierto(null), () => setAbierto(null))
  }, [listo, nombres, supabase, acceso, inicial])

  // Si se llega con un parte elegido, se lleva la pantalla a su ficha en cuanto aparece. Una sola vez.
  const llevado = useRef(!inicial)
  const hayFicha = listo !== null && (suelto?.id === abierto || listo.partes.some(p => p.id === abierto))
  useEffect(() => {
    if (llevado.current || !hayFicha) return
    llevado.current = true
    ficha.current?.scrollIntoView({ block: 'nearest' })
  }, [hayFicha])

  function elegirInstalacion(id: string | null) {
    setInstalacion(id)
    setCarga({ paso: 'cargando' })
    setMas({ cargando: false, error: '' })
    setAbierto(null)
    setSuelto(null)
  }

  function reintentar() {
    setCarga({ paso: 'cargando' })
    setIntento(n => n + 1)
  }

  async function verMas() {
    if (!listo || !nombres) return
    const esta = vuelta.current
    setMas({ cargando: true, error: '' })
    try {
      const pagina = await leerPartes(supabase, acceso, nombres, instalacion, listo.partes.length)
      if (esta !== vuelta.current) return
      setCarga(c => c.paso === 'listo' ? { paso: 'listo', partes: juntar(c.partes, pagina.partes), hayMas: pagina.hayMas } : c)
      setMas({ cargando: false, error: '' })
    } catch (e) {
      if (esta === vuelta.current) setMas({ cargando: false, error: mensajeError(e as Error, SIN_RED) })
    }
  }

  /** Abre o cierra la ficha de un parte, debajo de su fila. */
  function alternar(id: string) {
    setAbierto(a => a === id ? null : id)
  }

  /** Cierra la ficha y deja el foco en su fila, para seguir por la lista desde ahí. */
  function cerrar(id: string) {
    setAbierto(null)
    document.getElementById(idDeFila(id))?.focus()
  }

  const unaInstalacion = instalacion !== null
  const nombreInstalacion = nombres?.instalaciones.find(i => i.id === instalacion)?.nombre

  return (
    <>
      {/* Con una ficha abierta, la barra es la de la ficha. */}
      {!hayFicha && (
        <Acciones>
          <Accion icono="instalacion" nombre="Instalación" disabled={!nombres} onClick={() => setEligiendo(true)} />
          {registrar && <Accion icono="anadir" nombre="Registrar parte" principal onClick={() => registrar(instalacion ?? '')} />}
        </Acciones>
      )}
      {conBarra && nombres && (
        <Hoja titulo="Instalación" abierta={eligiendo} cerrar={() => setEligiendo(false)}>
          <div className="arbol" role="group" aria-label="Instalaciones">
            {[{ id: null, nombre: 'Todas' }, ...nombres.instalaciones].map(i => (
              <button key={i.id ?? ''} className="nodo" aria-pressed={instalacion === i.id}
                onClick={() => { setEligiendo(false); if (instalacion !== i.id) elegirInstalacion(i.id) }}>{i.nombre}</button>
            ))}
          </div>
        </Hoja>
      )}

      <div className="pila">
        <h1>Partes</h1>
        {nombres && !conBarra && (
          <label className="campo filtro">
            Instalación
            <select value={instalacion ?? ''} onChange={e => elegirInstalacion(e.target.value || null)}>
              <option value="">Todas</option>
              {nombres.instalaciones.map(i => <option key={i.id} value={i.id}>{i.nombre}</option>)}
            </select>
          </label>
        )}
      </div>

      {carga.paso === 'cargando' && <p className="suave">Cargando los partes…</p>}

      {carga.paso === 'error' && (
        <>
          <p className="error" role="alert">{carga.mensaje}</p>
          <div><button className="btn prim" onClick={reintentar}>Reintentar</button></div>
        </>
      )}

      {listo && (
        <div className="pila">
          <p className="suave peq" role="status">
            {cuantos(listo.partes.length, listo.hayMas)}
            {/* En el móvil no se ve el selector: aquí se dice de qué instalación son. */}
            {conBarra && ` · ${unaInstalacion ? nombreInstalacion ?? 'una instalación' : 'todas las instalaciones'}`}
          </p>

          {suelto && suelto.id === abierto && (
            <FichaParte ref={ficha} supabase={supabase} parte={suelto} cerrar={() => { setAbierto(null); setSuelto(null) }} />
          )}

          {listo.partes.length === 0
            ? <p className="lista vacio">{unaInstalacion ? `Aún no hay partes de ${nombreInstalacion ?? 'esta instalación'}.` : 'Aún no hay partes.'}</p>
            : (
              <UltimosPartes
                partes={listo.partes} etiqueta="Partes" abrir={alternar} abierto={abierto} conInstalacion={!unaInstalacion}
                detalle={detalles}
                fichaDe={p => <FichaParte key={p.id} ref={ficha} supabase={supabase} parte={p} cerrar={() => cerrar(p.id)} />}
              />
            )}

          {mas.error && <p className="error" role="alert">{mas.error}</p>}
          {listo.hayMas && (
            <div>
              <button className="btn" onClick={verMas} disabled={mas.cargando}>
                {mas.cargando ? 'Cargando…' : 'Ver más partes'}
              </button>
            </div>
          )}
        </div>
      )}
    </>
  )
}

/** «6 partes», o «Los 20 más recientes» si quedan más por ver. */
function cuantos(n: number, hayMas: boolean): string {
  if (hayMas) return `Los ${n} más recientes`
  return n === 1 ? '1 parte' : `${n} partes`
}

/** La ficha de un parte: lo que se hizo, quién, cuándo, la revisión que cierra, el certificado y las fotos. */
function FichaParte({ ref, supabase, parte: p, cerrar }: {
  ref: Ref<HTMLElement>; supabase: SupabaseClient; parte: ParteCompleto; cerrar: () => void
}) {
  const [bajando, setBajando] = useState(false)
  const [error, setError] = useState('')
  const conBarra = useConBarra()

  async function descargar() {
    if (!p.certificado) return
    setBajando(true)
    setError('')
    try {
      guardarPdf(await bajarDocumento(supabase, p.certificado.id), p.certificado.nombre)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBajando(false)
    }
  }

  return (
    <article ref={ref} className="ficha" aria-label={`Ficha del parte del ${fecha(p.fecha)}`}>
      <div className="fila" style={{ justifyContent: 'space-between' }}>
        <h2>{NOMBRE_TIPO[p.tipo]} del {fecha(p.fecha)}</h2>
        {!conBarra && <button className="btn" onClick={cerrar}>Cerrar</button>}
      </div>
      <p className="frase">{p.descripcion}</p>
      <dl>
        <dt>Instalación</dt><dd>{p.instalacion}</dd>
        <dt>Quién</dt><dd>{p.quien}</dd>
        {p.revision && <><dt>Revisión que cierra</dt><dd>{p.revision}</dd></>}
        {p.proximaRevision && <><dt>Próxima revisión</dt><dd>{fecha(p.proximaRevision)}</dd></>}
        {p.horas !== null && <><dt>Horas</dt><dd>{textoHoras(p.horas)}</dd></>}
        {p.materiales.length > 0 && <><dt>Materiales</dt><dd>{p.materiales.join(', ')}</dd></>}
        <dt>Certificado</dt><dd>{p.certificado ? p.certificado.titulo : 'No lleva'}</dd>
        <dt>Recibido</dt><dd>{fechaYHora(p.recibido)}</dd>
      </dl>
      {error && <p className="error" role="alert">{error}</p>}
      {p.certificado && !conBarra && (
        <div>
          <button className="btn prim" onClick={descargar} disabled={bajando}>
            {bajando ? 'Descargando…' : 'Descargar el certificado'}
          </button>
        </div>
      )}
      {/* En el móvil, en la barra de abajo. */}
      <Acciones>
        <Accion icono="cerrar" nombre="Cerrar" onClick={cerrar} />
        {p.certificado && (
          <Accion icono="descargar" nombre={bajando ? 'Descargando…' : 'Certificado'} principal disabled={bajando} onClick={descargar} />
        )}
      </Acciones>
      {p.fotos.length > 0 && <Fotos supabase={supabase} ids={p.fotos} />}
    </article>
  )
}

type Foto = { url: string } | { error: string }

/**
 * Las fotos de un parte, en miniatura. Se bajan al abrir la ficha y se sueltan al cerrarla.
 * Al tocar una, se ve en grande en un diálogo, que se cierra con «Cerrar», con Escape, con «atrás» o tocando fuera.
 */
function Fotos({ supabase, ids }: { supabase: SupabaseClient; ids: string[] }) {
  const [fotos, setFotos] = useState<ReadonlyMap<string, Foto>>(new Map())
  const [intento, setIntento] = useState(0)
  const [grande, setGrande] = useState<number | null>(null)
  const dialogo = useRef<HTMLDialogElement>(null)
  const titulo = useId()

  useEffect(() => {
    let vigente = true
    const creadas: string[] = []
    const poner = (id: string, foto: Foto) => setFotos(antes => new Map(antes).set(id, foto))
    for (const id of ids) {
      bajarFoto(supabase, id).then(
        archivo => {
          if (!vigente) return
          const url = URL.createObjectURL(archivo)
          creadas.push(url)
          poner(id, { url })
        },
        (e: Error) => vigente && poner(id, { error: e.message }),
      )
    }
    return () => {
      vigente = false
      creadas.forEach(url => URL.revokeObjectURL(url))
    }
  }, [supabase, ids, intento])

  function ver(i: number) {
    setGrande(i)
    dialogo.current?.showModal()
  }

  // Donde el navegador no sabe de `closedby` (Safari), tocar fuera de la foto también la cierra.
  function tocarFuera(e: MouseEvent<HTMLDialogElement>) {
    if ('closedBy' in HTMLDialogElement.prototype || e.target !== e.currentTarget) return
    const caja = e.currentTarget.getBoundingClientRect()
    const dentro = caja.top <= e.clientY && e.clientY <= caja.bottom && caja.left <= e.clientX && e.clientX <= caja.right
    if (!dentro) e.currentTarget.close()
  }

  const fallos = [...fotos.values()].filter(f => 'error' in f) as { error: string }[]
  const enGrande = grande === null ? undefined : fotos.get(ids[grande])
  const total = ids.length

  return (
    <div className="pila">
      <h3>{total === 1 ? 'Foto' : `Fotos (${total})`}</h3>
      <ul className="fotos" aria-label="Fotos">
        {ids.map((id, i) => {
          const foto = fotos.get(id)
          return (
            <li key={id}>
              {foto && 'url' in foto
                ? (
                  <button className="miniatura" onClick={() => ver(i)} aria-label={`Ver en grande la foto ${i + 1} de ${total}`}>
                    <img src={foto.url} alt="" />
                  </button>
                )
                : <span className="miniatura vacia">{foto ? 'Sin foto' : 'Cargando…'}</span>}
            </li>
          )
        })}
      </ul>
      {fallos.length > 0 && (
        <>
          <p className="error" role="alert">
            {fallos.length === 1 ? 'Una foto no se ha podido bajar' : `${fallos.length} fotos no se han podido bajar`}: {fallos[0].error}
          </p>
          <div>
            <button className="btn" onClick={() => { setFotos(new Map()); setIntento(n => n + 1) }}>Reintentar las fotos</button>
          </div>
        </>
      )}

      <dialog ref={dialogo} className="foto-grande" closedby="any" aria-labelledby={titulo}
        onClose={() => setGrande(null)} onClick={tocarFuera}>
        <div className="fila" style={{ justifyContent: 'space-between' }}>
          <h1 id={titulo}>Foto {grande === null ? '' : grande + 1} de {total}</h1>
          <form method="dialog"><button className="btn" autoFocus>Cerrar</button></form>
        </div>
        {enGrande && 'url' in enGrande && <img src={enGrande.url} alt={`Foto ${(grande ?? 0) + 1} del parte`} />}
      </dialog>
    </div>
  )
}
