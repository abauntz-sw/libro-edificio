import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type Acceso, leerAcceso, NOMBRE_PERFIL } from './acceso.ts'
import { Archivo } from './Archivo.tsx'
import { almacenIndexedDB, Cola, pedirAlmacenPersistente, type Recuento } from './cola.ts'
import { Contactos } from './Contactos.tsx'
import { Huecos } from './Huecos.tsx'
import { Instalaciones } from './Instalaciones.tsx'
import { Parte } from './Parte.tsx'
import { enviarParte, instalacionDelEnlace } from './parte.ts'
import { Papelera } from './Papelera.tsx'
import { Pendientes } from './Pendientes.tsx'
import { CLAVE, conRecuerdo } from './recuerdo.ts'
import { Resumen } from './Resumen.tsx'
import { Subir } from './Subir.tsx'
import { Usuarios } from './Usuarios.tsx'

type Pantalla = 'inicio' | 'archivo' | 'papelera' | 'huecos' | 'subir' | 'parte' | 'instalaciones' | 'contactos' | 'usuarios'
const PANTALLAS: readonly string[] = ['inicio', 'archivo', 'papelera', 'huecos', 'subir', 'parte', 'instalaciones', 'contactos', 'usuarios']

/** La pantalla que guarda una entrada del historial. Si no guarda ninguna, Inicio. */
function pantallaDe(estado: unknown): Pantalla {
  const p = (estado as { pantalla?: unknown } | null)?.pantalla
  return typeof p === 'string' && PANTALLAS.includes(p) ? p as Pantalla : 'inicio'
}

type Carga =
  | { paso: 'cargando' }
  /** `deMemoria`: sin conexión, con los datos de la última vez. */
  | { paso: 'listo'; acceso: Acceso; deMemoria: boolean }
  | { paso: 'sin-acceso' }
  | { paso: 'error'; mensaje: string }

/**
 * Lo que se ve tras iniciar sesión: en Inicio, lo que necesita atención (ver Resumen.tsx) y los botones
 * para ir a cada pantalla: el Archivo, el informe de huecos, la subida de documentos y los partes.
 */
export function Inicio({ supabase, authId }: { supabase: SupabaseClient; authId: string }) {
  const [carga, setCarga] = useState<Carga>({ paso: 'cargando' })
  const [intento, setIntento] = useState(0)
  // Un QR de instalación abre directamente el formulario de parte con esa instalación (tarea 2.2).
  const [delQR, setDelQR] = useState(() => instalacionDelEnlace(window.location.search))
  const [pantalla, setPantalla] = useState<Pantalla>(delQR ? 'parte' : 'inicio')
  // Un aviso de un documento abre el Archivo con su ficha.
  const [documentoInicial, setDocumentoInicial] = useState('')
  // Cada pantalla se apunta en el historial, para que «atrás» vuelva a la anterior y no cierre la app (#93).
  // Si la pantalla tiene algo que se perdería al salir, deja aquí la pregunta que hay que confirmar.
  const confirmarSalida = useRef<string | null>(null)
  const pantallaActual = useRef(pantalla)
  pantallaActual.current = pantalla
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
    window.history.replaceState({ pantalla: 'inicio' }, '', window.location.pathname)
    if (pantallaActual.current !== 'inicio') window.history.pushState({ pantalla: pantallaActual.current }, '')
  }, [])

  useEffect(() => {
    function alVolver(e: PopStateEvent) {
      const pregunta = confirmarSalida.current
      if (pregunta && !confirm(pregunta)) {
        // Se queda: se vuelve a apuntar la pantalla de la que no ha salido.
        window.history.pushState({ pantalla: pantallaActual.current }, '')
        return
      }
      confirmarSalida.current = null
      setDelQR('')
      setDocumentoInicial('')
      setPantalla(pantallaDe(e.state))
    }
    window.addEventListener('popstate', alVolver)
    return () => window.removeEventListener('popstate', alVolver)
  }, [])

  function ir(p: Pantalla) {
    window.history.pushState({ pantalla: p }, '')
    setPantalla(p)
  }

  /** El formulario de parte con esa instalación elegida, como al escanear su QR. Sin instalación, vacío. */
  function registrarEn(instalacion: string) {
    setDelQR(instalacion)
    ir('parte')
  }

  function abrirDocumento(id: string) {
    setDocumentoInicial(id)
    ir('archivo')
  }

  /** El botón «← Inicio»: es lo mismo que «atrás», pero sin preguntar, como hasta ahora. */
  function volver() {
    confirmarSalida.current = null
    window.history.back()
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

  // La consulta no registra partes: si escanea un QR, ve el inicio.
  const enInicio = pantalla === 'inicio' || (pantalla === 'parte' && acceso?.perfil === 'consulta')

  /**
   * «Salir» de la cabecera: vuelve a la pantalla anterior, como «atrás». Antes cerraba la sesión y se
   * pulsaba sin querer. Si la pantalla tiene algo a medias, «atrás» pregunta antes de salir.
   */
  function salir() {
    window.history.back()
  }

  /** Cerrar la sesión en este aparato. Está al final de Inicio, para no pulsarlo sin querer. */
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

  const botonCerrarSesion = (
    <div className="pie-sesion">
      <button className="enlace" onClick={cerrarSesion}>Cerrar sesión</button>
    </div>
  )

  return (
    <>
      <header>
        <div className="cab ancho gutter">
          <div className="marca">
            <b>Libro del Edificio</b>
            {acceso && <span>{acceso.edificio}</span>}
          </div>
          <div className="fila peq suave">
            {acceso && <span>{acceso.persona} · {NOMBRE_PERFIL[acceso.perfil]}</span>}
            {carga.paso === 'listo' && !enInicio && <button className="btn" onClick={salir}>Salir</button>}
          </div>
        </div>
      </header>

      <main className="ancho gutter pila">
        {carga.paso === 'cargando' && <p className="suave">Cargando el edificio…</p>}

        {carga.paso === 'listo' && carga.deMemoria && (
          <p className="sin-red" role="status">Sin conexión. Ves los datos de la última vez que hubo red.</p>
        )}
        {carga.paso === 'listo' && <Pendientes cola={cola} authId={authId} recuento={recuento} />}

        {carga.paso === 'listo' && enInicio && (
          <>
            <h1>Inicio</h1>
            {/* La guarda y las empresas, sobre todo, registran partes: para ellas va arriba y grande. */}
            {(carga.acceso.perfil === 'guarda' || carga.acceso.perfil === 'empresa') && (
              <button className="btn prim grande" onClick={() => registrarEn('')}>Registrar parte</button>
            )}
            <div className="fila">
              {carga.acceso.perfil === 'admin' && (
                <button className="btn prim" onClick={() => registrarEn('')}>Registrar parte</button>
              )}
              <button className="btn" onClick={() => ir('archivo')}>
                {carga.acceso.perfil === 'empresa' ? 'Tus documentos' : 'Archivo'}
              </button>
              <button className="btn" onClick={() => ir('huecos')}>Ver qué documentos faltan</button>
              {/* Solo la administración y las empresas pueden archivar. La base de datos lo comprueba igualmente. */}
              {puedeSubir(carga.acceso) && <button className="btn" onClick={() => ir('subir')}>Subir documentos</button>}
              {/* La papelera solo la ve la administración. */}
              {carga.acceso.perfil === 'admin' && <button className="btn" onClick={() => ir('papelera')}>Papelera</button>}
              {carga.acceso.perfil === 'admin' && <button className="btn" onClick={() => ir('instalaciones')}>Instalaciones</button>}
              {carga.acceso.perfil === 'admin' && <button className="btn" onClick={() => ir('contactos')}>Empresas y personas</button>}
              {carga.acceso.perfil === 'admin' && <button className="btn" onClick={() => ir('usuarios')}>Usuarios</button>}
            </div>
            <Resumen supabase={supabase} authId={authId} acceso={carga.acceso} accesoDeMemoria={carga.deMemoria}
              actualizar={recuento.pendientes} abrirDocumento={abrirDocumento} registrarEn={registrarEn}
              verHuecos={() => ir('huecos')} />
            {botonCerrarSesion}
          </>
        )}

        {carga.paso === 'listo' && pantalla === 'archivo' && (
          <Archivo supabase={supabase} acceso={carga.acceso} inicial={documentoInicial} volver={volver} />
        )}

        {carga.paso === 'listo' && pantalla === 'papelera' && (
          <Papelera supabase={supabase} volver={volver} />
        )}

        {carga.paso === 'listo' && pantalla === 'instalaciones' && carga.acceso.perfil === 'admin' && (
          <Instalaciones supabase={supabase} volver={volver} />
        )}

        {carga.paso === 'listo' && pantalla === 'contactos' && carga.acceso.perfil === 'admin' && (
          <Contactos supabase={supabase} volver={volver} />
        )}

        {carga.paso === 'listo' && pantalla === 'usuarios' && carga.acceso.perfil === 'admin' && (
          <Usuarios supabase={supabase} volver={volver} />
        )}

        {carga.paso === 'listo' && pantalla === 'huecos' && (
          <Huecos supabase={supabase} volver={volver} />
        )}

        {carga.paso === 'listo' && pantalla === 'parte' && carga.acceso.perfil !== 'consulta' && (
          <Parte supabase={supabase} authId={authId} acceso={carga.acceso} cola={cola} instalacionInicial={delQR}
            proteger={proteger} volver={volver} />
        )}

        {carga.paso === 'listo' && pantalla === 'subir' && (
          <Subir supabase={supabase} esEmpresa={carga.acceso.perfil === 'empresa'} proteger={proteger}
            volver={volver} />
        )}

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

const puedeSubir = (acceso: Acceso) => acceso.perfil === 'admin' || acceso.perfil === 'empresa'
