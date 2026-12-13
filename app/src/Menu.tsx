import { type ReactNode, type Ref, useEffect, useId, useRef, useState } from 'react'
import { type Acceso, NOMBRE_PERFIL } from './acceso.ts'
import { iniciales, type Opcion, opcionDe, opcionesDe, type Pantalla } from './menu.ts'

/** Un icono de trazo, del color del texto. Es decoración: el nombre de la opción lo dice todo. */
function Icono({ children, ancho = 18 }: { children: ReactNode; ancho?: number }) {
  return (
    <svg width={ancho} height={ancho} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
  )
}

const ICONO: Partial<Record<Pantalla, ReactNode>> = {
  inicio: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  archivo: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  // Una llave inglesa: los partes son trabajos hechos.
  partes: <path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17l3 3 5.2-5.2a4 4 0 0 0 5.3-5.3l-2.4 2.4-2.3-.6-.6-2.3z" />,
  subir: <path d="M12 16V4M7 9l5-5 5 5M5 20h14" />,
  huecos: <path d="M9 3h6v3H9zM8 4.5H6a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V5.5a1 1 0 0 0-1-1h-2M9 12h6M9 16h4" />,
  parte: <path d="M12 5v14M5 12h14" />,
  configuracion: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
}

/**
 * El menú lateral (#124), como el de Claude. Ver menu.ts para qué opciones ve cada perfil.
 *
 * Es el mismo menú en el ordenador y en el móvil; cambia cómo se ve (estilos.css):
 * - En el ordenador está siempre a la izquierda. «Plegar» deja solo los iconos, y los nombres siguen ahí
 *   para el lector de pantalla.
 * - En el móvil está escondido. ☰ lo abre por encima de la pantalla, y lo demás queda inerte (ver Inicio.tsx).
 *   Se cierra con ✕, con Escape, tocando fuera o al elegir una opción.
 */
export function Menu({ acceso, pantalla, ir, abierto, cerrar, plegado, plegar, cerrarSesion, botonCerrar }: {
  acceso: Acceso
  pantalla: Pantalla
  /** Va a esa pantalla. Si hay algo a medias, pregunta antes (ver Inicio.tsx). */
  ir: (p: Pantalla) => void
  /** En el móvil, si está abierto. En el ordenador no cuenta: siempre se ve. */
  abierto: boolean
  cerrar: () => void
  /** En el ordenador, si solo enseña los iconos. */
  plegado: boolean
  plegar: () => void
  cerrarSesion: () => void
  /** El botón ✕: al abrir el menú en el móvil, el foco va a él. */
  botonCerrar: Ref<HTMLButtonElement>
}) {
  const { lista, abajo } = opcionesDe(acceso.perfil)
  const marcada = opcionDe(pantalla)
  const boton = (o: Opcion) => (
    <li key={o.pantalla}>
      <button className={o.pantalla === 'parte' ? 'opcion destacada' : 'opcion'} onClick={() => ir(o.pantalla)}
        aria-current={o.pantalla === marcada ? 'page' : undefined} title={plegado ? o.nombre : undefined}>
        <span className="opcion-icono"><Icono>{ICONO[o.pantalla]}</Icono></span>
        <span className="opcion-nombre">{o.nombre}</span>
      </button>
    </li>
  )

  return (
    <nav id="menu" aria-label="Menú" className={['lateral', plegado && 'plegado', abierto && 'abierto'].filter(Boolean).join(' ')}>
      <div className="lateral-cab">
        <div className="lateral-marca">
          <b>Libro del Edificio</b>
          <span>{acceso.edificio}</span>
        </div>
        <button className="icono solo-ordenador" onClick={plegar} aria-expanded={!plegado}
          aria-label={plegado ? 'Desplegar el menú' : 'Plegar el menú'} title={plegado ? 'Desplegar el menú' : 'Plegar el menú'}>
          <Icono ancho={20}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></Icono>
        </button>
        <button ref={botonCerrar} className="icono solo-movil" onClick={cerrar} aria-label="Cerrar el menú">
          <Icono ancho={20}><path d="M6 6l12 12M18 6 6 18" /></Icono>
        </button>
      </div>

      <ul className="menu-lista">{lista.map(boton)}</ul>

      <div className="lateral-pie">
        {abajo.length > 0 && <ul className="menu-lista">{abajo.map(boton)}</ul>}
        <Cuenta acceso={acceso} plegado={plegado} cerrarSesion={cerrarSesion} />
      </div>
    </nav>
  )
}

/**
 * La persona conectada, al pie del menú. Al pulsarla se abre un menú pequeño con «Cerrar sesión».
 * Dentro de un menú no se pulsa sin querer, que era el problema del botón de antes.
 * Se cierra con Escape, tocando fuera o al salir de él con el tabulador.
 */
function Cuenta({ acceso, plegado, cerrarSesion }: { acceso: Acceso; plegado: boolean; cerrarSesion: () => void }) {
  const [abierta, setAbierta] = useState(false)
  const id = useId()
  const caja = useRef<HTMLDivElement>(null)
  const boton = useRef<HTMLButtonElement>(null)
  const perfil = NOMBRE_PERFIL[acceso.perfil]

  useEffect(() => {
    if (!abierta) return
    const fuera = (e: PointerEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierta(false) }
    document.addEventListener('pointerdown', fuera)
    return () => document.removeEventListener('pointerdown', fuera)
  }, [abierta])

  return (
    <div className="cuenta" ref={caja}
      onKeyDown={e => {
        if (e.key !== 'Escape' || !abierta) return
        // Escape cierra este menú, y no también el menú lateral del móvil.
        e.preventDefault()
        setAbierta(false)
        boton.current?.focus()
      }}
      onBlur={e => { if (!caja.current?.contains(e.relatedTarget as Node | null)) setAbierta(false) }}>
      {abierta && (
        <div id={id} className="cuenta-menu">
          <button className="opcion" onClick={() => { setAbierta(false); cerrarSesion() }}>
            <span className="opcion-icono"><Icono><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h10" /></Icono></span>
            <span>Cerrar sesión</span>
          </button>
        </div>
      )}
      <button ref={boton} className="cuenta-boton" onClick={() => setAbierta(a => !a)} aria-expanded={abierta} aria-controls={id}
        title={plegado ? `${acceso.persona} · ${perfil}` : undefined}>
        <span className="avatar" aria-hidden="true">{iniciales(acceso.persona)}</span>
        <span className="cuenta-nombre"><b>{acceso.persona}</b> <span>· {perfil}</span></span>
        <span className="cuenta-flecha"><Icono ancho={16}><path d="M6 15l6-6 6 6" /></Icono></span>
      </button>
    </div>
  )
}
