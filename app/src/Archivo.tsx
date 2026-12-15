import type { SupabaseClient } from '@supabase/supabase-js'
import { Fragment, type ReactNode, type Ref, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Acceso } from './acceso.ts'
import { Accion, Acciones, Hoja, useConBarra } from './Acciones.tsx'
import {
  type Agrupar, aPapelera, bajarDocumento, buscar, type Caducidad, caducidad, type Catalogo, type Documento, enGrupo,
  fechaCorta as fecha, grupos, guardarPdf, hoy, leerCatalogo, leerDocumentos, mensajeError as sinConexion, nombresInstalaciones,
  pideAtencion, textoCaducidad,
} from './archivo.ts'
import { enSuSitio } from './fichas.ts'
import { Aviso, Fila, useFicha } from './Fila.tsx'

type Carga =
  | { paso: 'cargando' }
  /** `completo`: ya han llegado todas las tandas. */
  | { paso: 'listo'; documentos: Documento[]; catalogo: Catalogo; completo: boolean }
  | { paso: 'error'; mensaje: string }

/** Cuántos documentos se pintan de una vez. Con cientos, la lista se alarga con «Ver más». */
const DE_UNA_VEZ = 50

const CLASE: Record<Caducidad['estado'], string> = { caducado: 'crit', pronto: 'aviso', vigente: 'ok', sin: '' }

/** La marca de caducidad. Un documento sin caducidad no lleva ninguna en la lista. */
function Marca({ c }: { c: Caducidad }) {
  return c.estado === 'sin' ? null : <span className={`chip ${CLASE[c.estado]}`}>{textoCaducidad(c)}</span>
}

/**
 * El Archivo: los documentos del Libro que ve esta persona, con buscador, organizados por instalación,
 * tipo o año. Al abrir uno se ve su ficha, debajo de él en la lista (#122), y se puede descargar.
 * La administración, además, lo manda a la papelera.
 *
 * En el móvil, «Organizar», «Caducados» y la Papelera van en la barra de abajo, y los grupos, en una hoja (#131).
 */
export function Archivo({ supabase, acceso, inicial = '', enfocar = false, caducados = false, porTipo = false, apartados, verPapelera }: {
  supabase: SupabaseClient
  acceso: Acceso
  /** Un documento que se abre al llegar, por ejemplo desde un aviso de Inicio. */
  inicial?: string
  /** Al llegar, el buscador queda listo para escribir: viene de «Buscar», en Inicio. */
  enfocar?: boolean
  /** Al llegar, con «Caducados o por caducar» ya elegido: viene de una cifra de Inicio (#125). */
  caducados?: boolean
  /** Al llegar, organizado por tipo: viene de Subir (#137). En el móvil los grupos están en la hoja «Organizar», y llega abierta. */
  porTipo?: boolean
  /** Para la administración, los apartados Documentos y Papelera (ver Apartados). */
  apartados?: ReactNode
  /** Para la administración, en la barra de abajo del móvil: ir a la Papelera. */
  verPapelera?: () => void
}) {
  const [carga, setCarga] = useState<Carga>({ paso: 'cargando' })
  const [intento, setIntento] = useState(0)
  const [texto, setTexto] = useState('')
  const [agrupar, setAgrupar] = useState<Agrupar>(porTipo ? 'tipo' : 'instalacion')
  const [grupo, setGrupo] = useState<string | null>(null)
  const [soloAtencion, setSoloAtencion] = useState(caducados)
  const [mostrar, setMostrar] = useState(DE_UNA_VEZ)
  const ficha = useFicha('documento', { inicial: inicial || null })
  const abierto = ficha.abierta
  // La ficha que no está en la lista: el documento de Inicio, si la búsqueda o el grupo lo dejan fuera, o no está entre los primeros.
  const suelta = useRef<HTMLElement>(null)
  const buscador = useRef<HTMLInputElement>(null)
  const esEmpresa = acceso.perfil === 'empresa'
  const conBarra = useConBarra()
  // En el móvil, la hoja con los grupos.
  const [organizando, setOrganizando] = useState(porTipo && conBarra)

  // Antes de pintar, para que el móvil saque el teclado: lo hace si el foco llega en la misma pulsación.
  const enfocarAlLlegar = useRef(enfocar)
  useLayoutEffect(() => {
    if (enfocarAlLlegar.current) buscador.current?.focus()
  }, [])

  useEffect(() => {
    let vigente = true
    leerCatalogo(supabase)
      .then(catalogo => leerDocumentos(supabase, false, hasta => {
        // Cada tanda que llega se enseña ya: no hace falta esperar a las demás.
        if (vigente) setCarga({ paso: 'listo', documentos: hasta, catalogo, completo: false })
      }).then(documentos => vigente && setCarga({ paso: 'listo', documentos, catalogo, completo: true })))
      .catch((error: Error) => vigente && setCarga({ paso: 'error', mensaje: sinConexion(error) }))
    return () => { vigente = false }
  }, [supabase, intento])

  const dia = hoy()
  const listo = carga.paso === 'listo' ? carga : null
  const encontrados = useMemo(() => {
    if (!listo) return []
    return buscar(listo.documentos, texto, listo.catalogo)
      .filter(d => enGrupo(d, agrupar, grupo))
      .filter(d => !soloAtencion || pideAtencion(d, dia))
  }, [listo, texto, agrupar, grupo, soloAtencion, dia])
  const documento = listo?.documentos.find(d => d.id === abierto)
  const visibles = encontrados.slice(0, mostrar)
  const enLista = visibles.some(d => d.id === abierto)

  // Si se llega con un documento elegido, se lleva la pantalla a su ficha en cuanto llega su tanda. Una sola vez.
  const llevado = useRef(!inicial)
  useEffect(() => {
    if (llevado.current || !documento) return
    llevado.current = true
    if (enLista) ficha.llevar(documento.id)
    else suelta.current?.scrollIntoView()
  }, [documento, enLista, ficha])

  /** Cualquier cambio de búsqueda o de grupo vuelve a los primeros de la lista. */
  const desdeArriba = <T,>(poner: (valor: T) => void) => (valor: T) => { poner(valor); setMostrar(DE_UNA_VEZ) }

  /** Lo manda a la papelera. Si sale bien, se quita de la lista, y el aviso sale en su sitio. Si falla, sigue en ella (#152). */
  const eliminar = (d: Documento) => ficha.hacer(async () => {
    await aPapelera(supabase, d.id, acceso.id ?? null)
    // Con lo que haya en este momento, no con lo que había al pulsar: entretanto puede haber cambiado.
    setCarga(c => c.paso === 'listo' ? { ...c, documentos: c.documentos.filter(x => x.id !== d.id) } : c)
  }, `«${d.titulo}» está en la papelera. Se puede recuperar desde allí.`, enSuSitio(visibles.map(v => v.id), d.id))

  /** Lo que se dice arriba de la lista: lo que no es de ninguna fila que se vea. Si es un error, dice de qué documento. */
  function arriba() {
    const h = ficha.hechoFueraDe(visibles.map(v => v.id))
    const suyo = h?.fallo && listo?.documentos.find(d => d.id === h.fila)
    return suyo ? { ...h, texto: `«${suyo.titulo}»: ${h.texto}` } : h
  }

  const fichaDe = (d: Documento, ref?: Ref<HTMLElement>) => listo && (
    // key: cada documento estrena su ficha, sin la espera del anterior. Su error lo lleva useFicha.
    <Ficha
      key={d.id} ref={ref}
      acceso={acceso} documento={d} catalogo={listo.catalogo} dia={dia} error={ficha.error}
      eliminable={listo.completo && !ficha.ocupado} cerrar={ficha.cerrar} eliminar={() => eliminar(d)}
      descargar={() => ficha.intentar(async () => guardarPdf(await bajarDocumento(supabase, d.id), d.nombreOriginal))}
    />
  )

  const losGrupos = listo ? grupos(listo.documentos, agrupar, listo.catalogo, esEmpresa) : []

  /** Cómo organizar y qué grupo ver. En el ordenador, a la izquierda; en el móvil, en la hoja «Organizar». */
  const organizar = listo && (
    <>
      <div className="grupos" role="group" aria-label="Organizar por">
        {([['instalacion', 'Instalación'], ['tipo', 'Tipo'], ['ano', 'Año']] as const).map(([clave, nombre]) => (
          <button key={clave} className="btn" aria-pressed={agrupar === clave}
            onClick={() => { desdeArriba(setAgrupar)(clave); setGrupo(null) }}>{nombre}</button>
        ))}
      </div>
      {/* En el móvil, elegir un grupo cierra la hoja: ya se ve la lista. */}
      <div className="arbol" role="group" aria-label="Grupos">
        <button className="nodo" aria-pressed={grupo === null} onClick={() => { desdeArriba(setGrupo)(null); setOrganizando(false) }}>
          <span>Todos</span><span className="suave">{listo.documentos.length}</span>
        </button>
        {losGrupos.map(g => (
          <button key={g.clave} className="nodo" aria-pressed={grupo === g.clave}
            onClick={() => { desdeArriba(setGrupo)(g.clave); setOrganizando(false) }}>
            <span>{g.nombre}</span><span className="suave">{g.cuenta}</span>
          </button>
        ))}
      </div>
    </>
  )

  // En el móvil no se ven los grupos ni los filtros: aquí se dice qué se está viendo.
  const filtro = [
    grupo !== null && (losGrupos.find(g => g.clave === grupo)?.nombre ?? grupo),
    soloAtencion && 'caducados o por caducar',
  ].filter(Boolean).join(' · ')

  return (
    <>
      <div className="pila">
        <h1>{esEmpresa ? 'Tus documentos' : 'Archivo'}</h1>
        {apartados}
        <input
          ref={buscador} className="buscar" type="search" value={texto} onChange={e => desdeArriba(setTexto)(e.target.value)}
          placeholder="Busca por título, empresa, tipo o instalación" aria-label="Buscar documentos"
        />
        {conBarra && filtro && (
          <p className="fila peq">
            <span className="suave">Viendo:</span> <b>{filtro}</b>
            <button className="btn chico" onClick={() => { desdeArriba(setGrupo)(null); setSoloAtencion(false) }}>Quitar</button>
          </p>
        )}
      </div>

      {/* Con una ficha abierta, la barra es la de la ficha. */}
      {!documento && (
        <Acciones>
          <Accion icono="buscar" nombre="Buscar" onClick={() => buscador.current?.focus()} />
          <Accion icono="organizar" nombre="Organizar" disabled={!listo} onClick={() => setOrganizando(true)} />
          <Accion icono="caducados" nombre="Caducados" pulsado={soloAtencion} onClick={() => desdeArriba(setSoloAtencion)(!soloAtencion)} />
          {verPapelera && <Accion icono="papelera" nombre="Papelera" onClick={verPapelera} />}
        </Acciones>
      )}
      {conBarra && <Hoja titulo="Organizar" abierta={organizando} cerrar={() => setOrganizando(false)}>{organizar}</Hoja>}

      {carga.paso === 'cargando' && <p className="suave">Cargando los documentos…</p>}

      {carga.paso === 'error' && (
        <>
          <p className="error" role="alert">{carga.mensaje}</p>
          <div><button className="btn prim" onClick={() => { setCarga({ paso: 'cargando' }); setIntento(n => n + 1) }}>Reintentar</button></div>
        </>
      )}

      {listo && (
        <div className="lat">
          {!conBarra && <aside className="pila">{organizar}</aside>}

          <div className="pila">
            <div className="fila">
              {!conBarra && (
                <>
                  <button className="btn" aria-pressed={!soloAtencion} onClick={() => desdeArriba(setSoloAtencion)(false)}>Todos</button>
                  <button className="btn" aria-pressed={soloAtencion} onClick={() => desdeArriba(setSoloAtencion)(true)}>Caducados o por caducar</button>
                </>
              )}
              <span className="suave peq" role="status">
                {encontrados.length} {encontrados.length === 1 ? 'documento' : 'documentos'}
                {!listo.completo && ' (siguen llegando…)'}
              </span>
            </div>

            {/* El aviso de un documento que no está en la lista que se ve sale donde estaba su ficha. */}
            <Aviso hecho={arriba()} />

            {/* Un documento abierto que no está en la lista: su ficha va encima de ella. */}
            {documento && !enLista && fichaDe(documento, suelta)}

            {encontrados.length === 0
              ? <p className="lista vacio">No hay documentos con esa búsqueda. Prueba con otra palabra o quita el filtro.</p>
              : (
                <ul className="lista" aria-label="Documentos">
                  {visibles.map(d => (
                    <Fila key={d.id} id={ficha.idFila(d.id)} abierta={d.id === abierto} alternar={() => ficha.abrir(d.id)}
                      lado={<Marca c={caducidad(d.caduca, dia)} />} hecho={ficha.hechoEn(d.id)} ficha={d.id === abierto && fichaDe(d)}>
                      <b>{d.titulo}</b>
                      <span className="suave peq">
                        {listo.catalogo.tipos.get(d.tipo) ?? d.tipo} · {fecha(d.fecha)}{d.emisor && ` · ${d.emisor}`}
                      </span>
                    </Fila>
                  ))}
                </ul>
              )}
            {encontrados.length > mostrar && (
              <div><button className="btn" onClick={() => setMostrar(n => n + DE_UNA_VEZ)}>
                Ver {Math.min(DE_UNA_VEZ, encontrados.length - mostrar)} más (quedan {encontrados.length - mostrar})
              </button></div>
            )}
          </div>
        </div>
      )}
    </>
  )
}

/** La ficha de un documento: sus datos, la descarga y, para la administración, la papelera. */
function Ficha({ ref, acceso, documento: d, catalogo, dia, error, eliminable, cerrar, eliminar, descargar }: {
  ref?: Ref<HTMLElement>; acceso: Acceso; documento: Documento; catalogo: Catalogo; dia: string
  /** Por qué no se ha podido descargar o eliminar. */
  error: string
  /** Ya han llegado todos los documentos, y no se está enviando ninguno a la papelera. */
  eliminable: boolean
  cerrar: () => void; eliminar: () => Promise<void>; descargar: () => Promise<void>
}) {
  // Lo que está haciendo esta ficha. Descargar no espera a lo que se haga en otra.
  const [ocupado, setOcupado] = useState<'' | 'bajando' | 'borrando'>('')
  const [confirmar, setConfirmar] = useState(false)
  const c = caducidad(d.caduca, dia)
  const instalaciones = nombresInstalaciones(d, catalogo)
  const conBarra = useConBarra()
  const esAdmin = acceso.perfil === 'admin'

  /** Las dos dicen su error, si fallan: aquí solo se espera a que acaben. */
  async function esperar(que: 'bajando' | 'borrando', accion: () => Promise<void>) {
    setOcupado(que)
    await accion()
    setOcupado('')
  }

  return (
    <article ref={ref} className="ficha" aria-label={`Ficha de ${d.titulo}`}>
      <div className="fila" style={{ justifyContent: 'space-between' }}>
        <h2>{d.titulo}</h2>
        {!conBarra && <button className="btn" onClick={cerrar}>Cerrar</button>}
      </div>
      <dl>
        <dt>Tipo</dt><dd>{catalogo.tipos.get(d.tipo) ?? d.tipo}</dd>
        <dt>Fecha</dt><dd>{fecha(d.fecha)}</dd>
        <dt>Emisor</dt><dd>{d.emisor || 'Sin indicar'}</dd>
        <dt>Caduca</dt><dd>{d.caduca ? <>{fecha(d.caduca)} <Marca c={c} /></> : 'No caduca'}</dd>
        <dt>Instalación</dt><dd>{d.instalaciones.length === 0 ? 'Todo el edificio' : instalaciones.join(', ') || 'Otras instalaciones'}</dd>
        <dt>Nombre recibido</dt><dd>{d.nombreOriginal}</dd>
      </dl>
      {error && <p className="error" role="alert">{error}</p>}
      {/* Solo la administración manda a la papelera. La base de datos lo comprueba igualmente.
          Mientras siguen llegando documentos no se puede: el eliminado reaparecería y otro se saltaría.
          Mientras se envía otro, tampoco: se dice el error de uno, y con dos a la vez se perdería el del primero. */}
      {!conBarra && (
        <div className="fila">
          <button className="btn prim" onClick={() => esperar('bajando', descargar)} disabled={ocupado !== ''}>
            {ocupado === 'bajando' ? 'Descargando…' : 'Descargar'}
          </button>
          {esAdmin && !confirmar && (
            <button className="btn peligro" onClick={() => setConfirmar(true)} disabled={ocupado !== '' || !eliminable}>Eliminar</button>
          )}
          {esAdmin && confirmar && (
            <>
              <span className="peq">¿Enviar a la papelera?</span>
              <button className="btn peligro" onClick={() => esperar('borrando', eliminar)} disabled={ocupado !== '' || !eliminable}>
                {ocupado === 'borrando' ? 'Enviando…' : 'Sí, a la papelera'}
              </button>
              <button className="btn" onClick={() => setConfirmar(false)} disabled={ocupado !== ''}>No</button>
            </>
          )}
        </div>
      )}
      {/* En el móvil, las acciones de la ficha van en la barra de abajo. Al pulsar Eliminar, la barra pregunta.
          Cada grupo lleva su clave: así son botones nuevos, y el foco va a «No», no al botón que estaba en su sitio. */}
      {conBarra && confirmar && <p className="peq" role="status">¿Enviar a la papelera? Se puede recuperar desde allí.</p>}
      <Acciones>
        {confirmar
          ? (
            <Fragment key="confirmar">
              <Accion icono="cerrar" nombre="No" autoFocus disabled={ocupado !== ''} onClick={() => setConfirmar(false)} />
              <Accion icono="papelera" nombre={ocupado === 'borrando' ? 'Enviando…' : 'Sí, a la papelera'} principal peligro
                disabled={ocupado !== '' || !eliminable} onClick={() => esperar('borrando', eliminar)} />
            </Fragment>
          )
          : (
            <Fragment key="ficha">
              <Accion icono="cerrar" nombre="Cerrar" onClick={cerrar} />
              {esAdmin && (
                <Accion icono="papelera" nombre="Eliminar" disabled={ocupado !== '' || !eliminable} onClick={() => setConfirmar(true)} />
              )}
              <Accion icono="descargar" nombre={ocupado === 'bajando' ? 'Descargando…' : 'Descargar'} principal disabled={ocupado !== ''}
                onClick={() => esperar('bajando', descargar)} />
            </Fragment>
          )}
      </Acciones>
    </article>
  )
}

/**
 * Para la administración, el Archivo tiene dos apartados: sus documentos y la Papelera (#124).
 * Antes la Papelera era un botón más de Inicio. Son botones que se quedan pulsados, como las pestañas de Configuración.
 */
export function Apartados({ en, cambiar }: { en: 'archivo' | 'papelera'; cambiar: (a: 'archivo' | 'papelera') => void }) {
  return (
    <div className="fila" role="group" aria-label="Qué ver">
      {([['archivo', 'Documentos'], ['papelera', 'Papelera']] as const).map(([a, nombre]) => (
        <button key={a} className="btn" aria-pressed={en === a} onClick={() => { if (en !== a) cambiar(a) }}>{nombre}</button>
      ))}
    </div>
  )
}
