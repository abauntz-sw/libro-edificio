import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { type Acceso, leerAcceso } from './acceso.ts'
import { Accion, Acciones, HuecoAcciones } from './Acciones.tsx'
import { Apartados, Archivo } from './Archivo.tsx'
import { almacenIndexedDB, Cola, type Pendiente, pedirAlmacenPersistente, type Recuento } from './cola.ts'
import { Huecos } from './Huecos.tsx'
import { Menu } from './Menu.tsx'
import { PANTALLAS, type Pantalla, tituloDe } from './menu.ts'
import { PantallaConfiguracion } from './PantallaConfiguracion.tsx'
import { Parte } from './Parte.tsx'
import { Partes } from './Partes.tsx'
import { enviarParte, instalacionDelEnlace } from './parte.ts'
import { Papelera } from './Papelera.tsx'
import { Pendientes } from './Pendientes.tsx'
import { CLAVE, conRecuerdo } from './recuerdo.ts'
import { Resumen } from './Resumen.tsx'
import { Subir } from './Subir.tsx'

/**
 * Lo que guarda cada entrada del historial: la pantalla, y cuántas entradas tiene detrás hasta Inicio.
 * Con `n`, «Inicio» del menú vuelve a la entrada de Inicio en vez de apuntar otra (ver volverAInicio).
 */
interface Entrada { pantalla: Pantalla; n: number }

/** La entrada del historial. Si no guarda ninguna pantalla, Inicio. */
function entradaDe(estado: unknown): Entrada {
  const e = estado as { pantalla?: unknown; n?: unknown } | null
  const pantalla = PANTALLAS.find(p => p === e?.pantalla) ?? 'inicio'
  const n = typeof e?.n === 'number' && e.n > 0 ? e.n : 0
  return { pantalla, n }
}

/** El ancho en el que el menú deja de estar a la izquierda y se abre con ☰. Es el mismo que en estilos.css. */
const MOVIL = '(max-width: 760px)'
const escucharAncho = (avisar: () => void) => {
  const m = window.matchMedia(MOVIL)
  m.addEventListener('change', avisar)
  return () => m.removeEventListener('change', avisar)
}
const esMovil = () => window.matchMedia(MOVIL).matches

/** En el ordenador, si el menú está plegado. Se recuerda en este navegador. */
const PLEGADO = 'menu-plegado'
function leerPlegado() {
  try { return localStorage.getItem(PLEGADO) === 'si' } catch { return false }
}

type Carga =
  | { paso: 'cargando' }
  /** `deMemoria`: sin conexión, con los datos de la última vez. */
  | { paso: 'listo'; acceso: Acceso; deMemoria: boolean }
  | { paso: 'sin-acceso' }
  | { paso: 'error'; mensaje: string }

/**
 * Lo que se ve tras iniciar sesión: el menú (ver Menu.tsx) y la pantalla elegida.
 * En Inicio, lo que necesita atención (ver Resumen.tsx).
 */
export function Inicio({ supabase, authId }: { supabase: SupabaseClient; authId: string }) {
  const [carga, setCarga] = useState<Carga>({ paso: 'cargando' })
  const [intento, setIntento] = useState(0)
  // Un QR de instalación abre directamente el formulario de parte con esa instalación (tarea 2.2).
  const [delQR, setDelQR] = useState(() => instalacionDelEnlace(window.location.search))
  const [pantalla, setPantalla] = useState<Pantalla>(delQR ? 'parte' : 'inicio')
  // Un aviso de un documento abre el Archivo con su ficha.
  const [documentoInicial, setDocumentoInicial] = useState('')
  // Un parte de los últimos de Inicio abre la pantalla Partes con su ficha.
  const [parteInicial, setParteInicial] = useState('')
  // «Buscar», en la barra de abajo de Inicio, abre el Archivo con el buscador listo para escribir.
  const [buscarAlEntrar, setBuscarAlEntrar] = useState(false)
  // Al llegar al Archivo desde una cifra de Inicio (#125): con «Caducados o por caducar» ya elegido.
  const [caducadosAlEntrar, setCaducadosAlEntrar] = useState(false)
  // «Corregir», en un parte rechazado, lo abre en el formulario (#97). `vezParte` es la clave del formulario:
  // al cambiar, se vuelve a montar desde cero, aunque ya estuviera abierto.
  const [correccion, setCorreccion] = useState<Pendiente | null>(null)
  const [vezParte, setVezParte] = useState(0)
  // El parte abierto en el formulario. Si la base de datos lo ha rechazado, el aviso de arriba no lo repite.
  const [parteAbierto, setParteAbierto] = useState('')
  // Cada pantalla se apunta en el historial, para que «atrás» vuelva a la anterior y no cierre la app (#93).
  // Si la pantalla tiene algo que se perdería al salir, deja aquí la pregunta que hay que confirmar.
  const confirmarSalida = useRef<string | null>(null)
  const pantallaActual = useRef(pantalla)
  pantallaActual.current = pantalla
  const enEntrada = useRef(0)
  // El menú: en el móvil, si está abierto; en el ordenador, si está plegado.
  const movil = useSyncExternalStore(escucharAncho, esMovil)
  const [menuAbierto, setMenuAbierto] = useState(false)
  const [plegado, setPlegado] = useState(leerPlegado)
  const botonMenu = useRef<HTMLButtonElement>(null)
  const botonCerrarMenu = useRef<HTMLButtonElement>(null)
  const menuEncima = movil && menuAbierto
  // En el móvil, el hueco de la barra de abajo, donde cada pantalla pone sus acciones (ver Acciones.tsx).
  const [hueco, setHueco] = useState<HTMLDivElement | null>(null)
  // La cola de partes de este móvil. Ver cola.ts.
  const cola = useMemo(() => new Cola(almacenIndexedDB(),
    (fila, certificado, fotos, llega, parteLlegado) => enviarParte(supabase, fila, certificado, fotos, llega, parteLlegado)), [supabase])
  const [recuento, setRecuento] = useState<Recuento>({ pendientes: 0, rechazados: [] })

  useEffect(() => {
    let vigente = true
    const contar = () => { cola.recuento(authId).then(r => vigente && setRecuento(r), () => {}) }
    const dejar = cola.escuchar(contar)
    // Se reintenta al abrir, al volver la conexión y al volver a la aplicación. No se depende de que
    // el navegador envíe en segundo plano, porque Safari no lo hace.
    const reintentar = () => { if (document.visibilityState === 'visible') cola.reintentar(authId) }
    reintentar()
    contar()
    window.addEventListener('online', reintentar)
    document.addEventListener('visibilitychange', reintentar)
    pedirAlmacenPersistente()
    return () => {
      vigente = false
      dejar()
      window.removeEventListener('online', reintentar)
      document.removeEventListener('visibilitychange', reintentar)
    }
  }, [cola, authId])

  useEffect(() => {
    // Debajo de todo, Inicio. El QR se quita de la dirección: al recargar ya no se elige otra vez.
    window.history.replaceState({ pantalla: 'inicio', n: 0 }, '', window.location.pathname)
    enEntrada.current = 0
    if (pantallaActual.current !== 'inicio') {
      window.history.pushState({ pantalla: pantallaActual.current, n: 1 }, '')
      enEntrada.current = 1
    }
  }, [])

  useEffect(() => {
    function alVolver(e: PopStateEvent) {
      const entrada = entradaDe(e.state)
      const pregunta = confirmarSalida.current
      if (pregunta && !confirm(pregunta)) {
        // Se queda: se vuelve a apuntar la pantalla de la que no ha salido.
        window.history.pushState({ pantalla: pantallaActual.current, n: entrada.n + 1 }, '')
        enEntrada.current = entrada.n + 1
        return
      }
      confirmarSalida.current = null
      enEntrada.current = entrada.n
      setDelQR('')
      setDocumentoInicial('')
      setParteInicial('')
      setBuscarAlEntrar(false)
      setCaducadosAlEntrar(false)
      setCorreccion(null)
      setMenuAbierto(false)
      setPantalla(entrada.pantalla)
    }
    window.addEventListener('popstate', alVolver)
    return () => window.removeEventListener('popstate', alVolver)
  }, [])

  // El menú abierto en el móvil: el foco va a su ✕, y Escape lo cierra. Al cerrarse, el foco vuelve a ☰.
  // Lo de detrás queda inerte (ver el `inert` de abajo): ni se toca ni se llega con el tabulador.
  useEffect(() => {
    if (!menuEncima) return
    botonCerrarMenu.current?.focus()
    // Si Escape ya ha cerrado algo dentro del menú (el de la cuenta), el menú sigue abierto.
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) setMenuAbierto(false) }
    document.addEventListener('keydown', tecla)
    const boton = botonMenu.current
    return () => {
      document.removeEventListener('keydown', tecla)
      boton?.focus()
    }
  }, [menuEncima])

  function ir(p: Pantalla) {
    const n = enEntrada.current + 1
    window.history.pushState({ pantalla: p, n }, '')
    enEntrada.current = n
    setPantalla(p)
  }

  /** El formulario de parte con esa instalación elegida, como al escanear su QR. Sin instalación, vacío. */
  function registrarEn(instalacion: string) {
    setDelQR(instalacion)
    setCorreccion(null)
    ir('parte')
  }

  /** «Corregir» un parte rechazado: el formulario, con todo lo que llevaba. Si había otro a medias, pregunta antes. */
  function corregir(p: Pendiente) {
    const pregunta = confirmarSalida.current
    if (pregunta && !confirm(pregunta)) return
    confirmarSalida.current = null
    setDelQR('')
    setCorreccion(p)
    setVezParte(n => n + 1)
    if (pantalla !== 'parte') ir('parte')
  }

  function abrirDocumento(id: string) {
    setDocumentoInicial(id)
    setBuscarAlEntrar(false)
    setCaducadosAlEntrar(false)
    ir('archivo')
  }

  /** «Buscar», en la barra de abajo de Inicio: el Archivo, con el buscador listo para escribir. */
  function buscar() {
    setDocumentoInicial('')
    setBuscarAlEntrar(true)
    setCaducadosAlEntrar(false)
    ir('archivo')
  }

  /** Una cifra de Inicio de documentos caducados o por caducar: el Archivo, con ese filtro (#125). */
  function verCaducados() {
    setDocumentoInicial('')
    setBuscarAlEntrar(false)
    setCaducadosAlEntrar(true)
    ir('archivo')
  }

  function abrirParte(id: string) {
    setParteInicial(id)
    ir('partes')
  }

  /**
   * «Inicio» del menú: vuelve a la entrada de Inicio, como hacía el botón «← Inicio».
   * Así Inicio está siempre debajo de todo, y «atrás» desde Inicio sale de la aplicación, como antes (#93).
   */
  function volverAInicio() {
    const n = enEntrada.current
    if (n > 0) {
      // Al llegar, alVolver pone Inicio.
      window.history.go(-n)
      return
    }
    // Una entrada sin `n`, de antes de este cambio: se cambia por Inicio.
    window.history.replaceState({ pantalla: 'inicio', n: 0 }, '')
    setDelQR('')
    setDocumentoInicial('')
    setParteInicial('')
    setBuscarAlEntrar(false)
    setCaducadosAlEntrar(false)
    setCorreccion(null)
    setPantalla('inicio')
  }

  /** Una opción del menú. Si la pantalla tiene algo a medias, pregunta antes, como «atrás». */
  function elegir(p: Pantalla) {
    setMenuAbierto(false)
    if (p === vista) return
    const pregunta = confirmarSalida.current
    if (pregunta && !confirm(pregunta)) return
    confirmarSalida.current = null
    setDocumentoInicial('')
    setParteInicial('')
    setBuscarAlEntrar(false)
    setCaducadosAlEntrar(false)
    setCorreccion(null)
    if (p === 'inicio') volverAInicio()
    else if (p === 'parte') registrarEn('')
    else ir(p)
  }

  /** Los apartados del Archivo, Documentos y Papelera: se cambia de uno a otro sin apuntar otra entrada. */
  function cambiarApartado(p: 'archivo' | 'papelera') {
    window.history.replaceState({ pantalla: p, n: enEntrada.current }, '')
    setDocumentoInicial('')
    setBuscarAlEntrar(false)
    setCaducadosAlEntrar(false)
    setPantalla(p)
  }

  function plegar() {
    setPlegado(antes => {
      try { localStorage.setItem(PLEGADO, antes ? 'no' : 'si') } catch { /* Sin almacén: se pliega igual, pero no se recuerda. */ }
      return !antes
    })
  }

  const proteger = useCallback((pregunta: string | null) => { confirmarSalida.current = pregunta }, [])

  useEffect(() => {
    // Si la persona sale antes de que llegue la respuesta, la respuesta se descarta.
    let vigente = true
    conRecuerdo(CLAVE.acceso(authId), () => leerAcceso(supabase, authId)).then(
      ({ datos: acceso, deMemoria }) => {
        if (!vigente) return
        setCarga(acceso ? { paso: 'listo', acceso, deMemoria } : { paso: 'sin-acceso' })
        // Para que la administración vea quién no ha entrado nunca. Si falla, no importa: se apuntará la próxima vez.
        if (acceso && !deMemoria) supabase.rpc('anotar_acceso').then(() => {}, () => {})
      },
      (error: Error) => vigente && setCarga({
        paso: 'error',
        mensaje: navigator.onLine ? error.message : 'No hay conexión. Cuando vuelva, pulsa Reintentar.',
      }),
    )
    return () => { vigente = false }
  }, [supabase, authId, intento])

  function reintentar() {
    setCarga({ paso: 'cargando' })
    setIntento(n => n + 1)
  }

  const acceso = carga.paso === 'listo' ? carga.acceso : null

  /** El edificio ha cambiado de nombre en Configuración: el menú lo enseña ya, sin volver a cargar. */
  function renombrar(edificio: string) {
    setCarga(c => c.paso === 'listo' ? { ...c, acceso: { ...c.acceso, edificio } } : c)
  }

  // La consulta no registra partes: si escanea un QR, ve el inicio.
  const enInicio = pantalla === 'inicio' || (pantalla === 'parte' && acceso?.perfil === 'consulta')
  const vista: Pantalla = enInicio ? 'inicio' : pantalla

  /** Cerrar la sesión en este aparato. Está en el menú de la persona, para no pulsarlo sin querer. */
  function cerrarSesion() {
    // Los partes sin enviar no se borran: se enviarán cuando esta persona vuelva a entrar aquí.
    const quedan = recuento.pendientes + recuento.rechazados.length
    const partes = quedan > 0
      ? `Tienes ${quedan === 1 ? 'un parte' : `${quedan} partes`} sin enviar en este móvil. Se enviarán cuando vuelvas a entrar. `
      : ''
    if (!confirm(`${partes}Para volver a entrar te pediremos un código nuevo por correo. ¿Cerrar la sesión?`)) return
    // scope 'local': cierra la sesión solo en este aparato.
    supabase.auth.signOut({ scope: 'local' })
  }

  // Sin acceso todavía no hay menú: la cabecera de siempre y, si no se puede entrar, cómo cerrar la sesión.
  if (carga.paso !== 'listo') {
    const botonCerrarSesion = (
      <div className="pie-sesion">
        <button className="enlace" onClick={cerrarSesion}>Cerrar sesión</button>
      </div>
    )
    return (
      <>
        <header>
          <div className="cab ancho gutter">
            <div className="marca"><b>Libro del Edificio</b></div>
          </div>
        </header>
        <main className="ancho gutter pila">
          {carga.paso === 'cargando' && <p className="suave">Cargando el edificio…</p>}

          {carga.paso === 'sin-acceso' && (
            <>
              <h1>No tienes acceso</h1>
              <p>Tu cuenta no está dada de alta en ningún edificio, o está desactivada. Habla con la persona que administra el Libro.</p>
              {botonCerrarSesion}
            </>
          )}

          {carga.paso === 'error' && (
            <>
              <h1>No se pudo cargar</h1>
              <p className="error" role="alert">{carga.mensaje}</p>
              <div><button className="btn prim" onClick={reintentar}>Reintentar</button></div>
              {botonCerrarSesion}
            </>
          )}
        </main>
      </>
    )
  }

  const { perfil } = carga.acceso
  const registra = perfil !== 'consulta'
  // La guarda y las empresas, sobre todo, registran partes: en Inicio tienen el botón arriba y grande.
  // En el móvil no hace falta: lo tienen abajo, en la barra.
  const botonGrande = enInicio && !movil && (perfil === 'guarda' || perfil === 'empresa')
  // En el móvil, la Papelera y la vuelta a Documentos están en la barra de abajo.
  const apartados = (en: 'archivo' | 'papelera') => perfil === 'admin' && !movil && <Apartados en={en} cambiar={cambiarApartado} />

  return (
    <div className="app">
      <Menu acceso={carga.acceso} pantalla={vista} ir={elegir} abierto={menuEncima} cerrar={() => setMenuAbierto(false)}
        plegado={plegado && !movil} plegar={plegar} cerrarSesion={cerrarSesion} botonCerrar={botonCerrarMenu} />
      {menuEncima && <div className="velo" onClick={() => setMenuAbierto(false)} />}

      <div className="contenido" inert={menuEncima}>
        {/* En el móvil, arriba: ☰ para el menú y dónde se está. Lo que se puede hacer va abajo, en la barra. */}
        <header className="barra solo-movil">
          <button ref={botonMenu} className="icono" onClick={() => setMenuAbierto(true)} aria-label="Abrir el menú"
            aria-expanded={menuEncima} aria-controls="menu">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
          <span className="barra-titulo">{pantalla === 'parte' && correccion ? 'Corregir parte' : tituloDe(vista, perfil)}</span>
        </header>

        <HuecoAcciones.Provider value={movil ? hueco : null}>
        <main className="ancho gutter pila">
          {carga.deMemoria && (
            <p className="sin-red" role="status">Sin conexión. Ves los datos de la última vez que hubo red.</p>
          )}
          <Pendientes cola={cola} authId={authId} recuento={recuento} corregir={registra ? corregir : undefined}
            enFormulario={pantalla === 'parte' ? parteAbierto : undefined} />

          {enInicio && (
            <>
              <h1>Inicio</h1>
              {botonGrande && <button className="btn prim grande" onClick={() => registrarEn('')}>Registrar parte</button>}
              <Acciones>
                <Accion icono="buscar" nombre="Buscar" onClick={buscar} />
                {registra && <Accion icono="anadir" nombre="Registrar parte" principal onClick={() => registrarEn('')} />}
              </Acciones>
              <Resumen supabase={supabase} authId={authId} acceso={carga.acceso} accesoDeMemoria={carga.deMemoria}
                actualizar={recuento.pendientes} abrirDocumento={abrirDocumento} registrarEn={registrarEn}
                verHuecos={() => ir('huecos')} abrirParte={abrirParte} verPartes={() => ir('partes')} verCaducados={verCaducados}
                movil={{ pendientes: recuento.pendientes, rechazados: recuento.rechazados.length }} />
            </>
          )}

          {pantalla === 'archivo' && (
            <Archivo supabase={supabase} acceso={carga.acceso} inicial={documentoInicial} enfocar={buscarAlEntrar} caducados={caducadosAlEntrar}
              apartados={apartados('archivo')} verPapelera={perfil === 'admin' ? () => cambiarApartado('papelera') : undefined} />
          )}

          {/* La papelera solo la ve la administración. La base de datos lo comprueba igualmente. */}
          {pantalla === 'papelera' && perfil === 'admin' && (
            <>
              <Papelera supabase={supabase} apartados={apartados('papelera')} />
              <Acciones><Accion icono="archivo" nombre="Documentos" onClick={() => cambiarApartado('archivo')} /></Acciones>
            </>
          )}

          {pantalla === 'configuracion' && perfil === 'admin' && (
            <PantallaConfiguracion supabase={supabase} alRenombrar={renombrar} />
          )}

          {pantalla === 'partes' && (
            <Partes supabase={supabase} acceso={carga.acceso} inicial={parteInicial} registrar={registra ? registrarEn : undefined} />
          )}

          {pantalla === 'huecos' && <Huecos supabase={supabase} subir={perfil === 'admin' ? () => ir('subir') : undefined} />}

          {pantalla === 'parte' && perfil !== 'consulta' && (
            <Parte key={vezParte} supabase={supabase} authId={authId} acceso={carga.acceso} cola={cola} instalacionInicial={delQR}
              proteger={proteger} rechazado={correccion ?? undefined} alCorregido={() => setCorreccion(null)} abierto={setParteAbierto} />
          )}

          {pantalla === 'subir' && (
            <Subir supabase={supabase} esEmpresa={perfil === 'empresa'} proteger={proteger} />
          )}
        </main>

        {/* La barra de abajo del móvil (#131). Cada pantalla pone aquí sus acciones; sin ninguna, no se ve. */}
        {movil && <div ref={setHueco} className="acciones" role="group" aria-label={`Acciones de ${tituloDe(vista, perfil)}`} />}
        </HuecoAcciones.Provider>
      </div>
    </div>
  )
}
