import type { SupabaseClient } from '@supabase/supabase-js'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { mensajeError, SIN_RED } from './archivo.ts'
import {
  borradorDe, type Borrador, borrar, cuenta, type Datos, EMPRESA_NUEVA, enlaceQR, type Estado, faltaEnAno, guardar,
  type Instalacion, leerInstalaciones, NOMBRE_ESTADO, porTipo,
} from './instalaciones.ts'
import { Revisiones } from './Revisiones.tsx'

type Carga = { paso: 'cargando' } | { paso: 'listo'; datos: Datos } | { paso: 'error'; mensaje: string }

const MARCA: Record<Estado, string> = { activa: 'ok', 'por-confirmar': 'aviso', 'fuera-de-servicio': 'crit', 'no-aplica': '' }

/** Configuración › Instalaciones: lo que hay en el edificio. Solo la ve la administración. */
export function Instalaciones({ supabase, volver }: { supabase: SupabaseClient; volver: () => void }) {
  const [carga, setCarga] = useState<Carga>({ paso: 'cargando' })
  const [intento, setIntento] = useState(0)
  // El formulario sustituye a la lista: en el móvil, así no se abre fuera de la pantalla.
  const [abierta, setAbierta] = useState<Instalacion | 'nueva' | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let vigente = true
    leerInstalaciones(supabase).then(
      datos => {
        if (!vigente) return
        setCarga({ paso: 'listo', datos })
        // La que está abierta se queda con sus datos al día: por ejemplo, cuántas revisiones tiene ahora.
        setAbierta(a => a && a !== 'nueva' ? datos.instalaciones.find(i => i.id === a.id) ?? a : a)
      },
      (e: Error) => vigente && setCarga({ paso: 'error', mensaje: mensajeError(e) }),
    )
    return () => { vigente = false }
  }, [supabase, intento])

  function abrir(cual: Instalacion | 'nueva' | null) {
    setAviso('')
    setError('')
    setAbierta(cual)
  }

  /** Hace un cambio. Si sale bien, vuelve a la lista al día. Si falla, deja el formulario como estaba. */
  async function hacer(cambio: () => Promise<void>, hecho: string) {
    setOcupado(true)
    setError('')
    try {
      await cambio()
      abrir(null)
      setAviso(hecho)
      setIntento(n => n + 1)
    } catch (e) {
      setError(mensajeError(e as Error, SIN_RED))
    } finally {
      setOcupado(false)
    }
  }

  const datos = carga.paso === 'listo' ? carga.datos : null

  return (
    <>
      <div>
        {abierta === null
          ? <button className="btn" onClick={volver}>← Inicio</button>
          : <button className="btn" onClick={() => abrir(null)} disabled={ocupado}>← Instalaciones</button>}
      </div>
      <div className="pila">
        <p className="suave">Configuración</p>
        <h1>Instalaciones</h1>
      </div>

      {aviso && <p className="hecho" role="status">{aviso}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {carga.paso === 'cargando' && <p className="suave">Cargando las instalaciones…</p>}

      {carga.paso === 'error' && (
        <>
          <p className="error" role="alert">{carga.mensaje}</p>
          <div><button className="btn prim" onClick={() => { setCarga({ paso: 'cargando' }); setIntento(n => n + 1) }}>Reintentar</button></div>
        </>
      )}

      {datos && abierta === null && (
        <>
          <p className="suave">Lo que hay en el edificio. Todas salen en el formulario de parte, menos las que «no aplican».</p>
          <div><button className="btn prim" onClick={() => abrir('nueva')}>Añadir instalación</button></div>
          {datos.instalaciones.length === 0 && <p className="lista vacio">Todavía no hay instalaciones.</p>}
          {porTipo(datos.instalaciones, datos.tipos).map(grupo => (
            <section key={grupo.tipo} className="pila" aria-labelledby={`tipo-${grupo.tipo}`}>
              <h2 id={`tipo-${grupo.tipo}`}>{grupo.nombre}</h2>
              <ul className="lista" aria-label={grupo.nombre}>
                {grupo.instalaciones.map(i => (
                  <li key={i.id} className="item est">
                    <div>
                      <b>{i.nombre}</b>
                      <span className="suave peq">
                        {[
                          datos.empresas.find(e => e.id === i.empresa)?.nombre ?? 'Sin empresa',
                          i.ubicacion,
                          cuenta(i.documentos, 'documento', 'documentos'),
                          cuenta(i.partes, 'parte', 'partes'),
                          cuenta(i.revisiones, 'revisión', 'revisiones'),
                        ].filter(Boolean).join(' · ')}
                      </span>
                      <span><span className={`chip ${MARCA[i.estado]}`}>{NOMBRE_ESTADO[i.estado]}</span></span>
                    </div>
                    <button className="btn" onClick={() => abrir(i)} aria-label={`Editar ${i.nombre}`}>Editar</button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}

      {datos && abierta !== null && (
        <Formulario
          instalacion={abierta === 'nueva' ? null : abierta} datos={datos} ocupado={ocupado}
          alGuardar={b => abierta === 'nueva'
            ? hacer(() => guardar(supabase, datos.edificio, b), `Añadida: ${b.nombre.trim()}.`)
            : hacer(() => guardar(supabase, datos.edificio, b, abierta.id), `Guardado: ${b.nombre.trim()}.`)}
        />
      )}

      {datos && abierta !== null && abierta !== 'nueva' && (
        <Revisiones supabase={supabase} edificio={datos.edificio} instalacion={abierta} alCambiar={() => setIntento(n => n + 1)} />
      )}

      {datos && abierta !== null && abierta !== 'nueva' && (
        <div className="pila">
          <p className="peq">
            Enlace para su código QR: <span className="nombre">{enlaceQR(abierta.id)}</span>
          </p>
          {abierta.documentos + abierta.partes === 0
            ? (
              <div>
                <button className="btn peligro" disabled={ocupado}
                  onClick={() => confirm(`¿Borrar «${abierta.nombre}»?${abierta.revisiones > 0
                    ? ` También se borrarán sus ${cuenta(abierta.revisiones, 'revisión prevista', 'revisiones previstas')}.` : ''}`)
                    && hacer(() => borrar(supabase, abierta.id), `Borrada: ${abierta.nombre}.`)}>
                  Borrar instalación
                </button>
              </div>
            )
            : (
              <p className="suave peq">
                Tiene {[
                  abierta.documentos > 0 && cuenta(abierta.documentos, 'documento', 'documentos'),
                  abierta.partes > 0 && cuenta(abierta.partes, 'parte', 'partes'),
                ].filter(Boolean).join(' y ')}, así que no se puede borrar. Si ya no se usa, márcala como «Fuera de servicio» o «No aplica».
              </p>
            )}
        </div>
      )}
    </>
  )
}

/** Los datos de una instalación. Sin `instalacion`, es una nueva. */
function Formulario({ instalacion, datos, ocupado, alGuardar }: {
  instalacion: Instalacion | null
  datos: Datos
  ocupado: boolean
  alGuardar: (b: Borrador) => void
}) {
  const [b, setB] = useState(() => borradorDe(instalacion ?? undefined))
  const cambiar = (cambios: Partial<Borrador>) => setB(previo => ({ ...previo, ...cambios }))
  const cambiarEmpresa = (cambios: Partial<Borrador['empresaNueva']>) =>
    setB(previo => ({ ...previo, empresaNueva: { ...previo.empresaNueva, ...cambios } }))
  // El botón que abrió el formulario ya no está: el foco pasa al título, para quien usa teclado o lector.
  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => titulo.current?.focus(), [])
  const ano = useRef<HTMLInputElement>(null)

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    const falta = faltaEnAno(b.ano)
    ano.current?.setCustomValidity(falta ?? '')
    if (falta) return void ano.current?.reportValidity()
    alGuardar(b)
  }

  const texto = (campo: 'ubicacion' | 'marca' | 'modelo' | 'numeroSerie', etiqueta: string) => (
    <label className="campo">
      {etiqueta}
      <input name={campo} maxLength={200} value={b[campo]} onChange={e => cambiar({ [campo]: e.target.value })} />
    </label>
  )

  return (
    <form className="ficha" onSubmit={enviar} aria-labelledby="titulo-instalacion">
      <h2 id="titulo-instalacion" ref={titulo} tabIndex={-1}>{instalacion ? instalacion.nombre : 'Añadir instalación'}</h2>
      <div className="campos">
        <label className="campo">
          Nombre
          <input name="nombre" required maxLength={200} value={b.nombre} onChange={e => cambiar({ nombre: e.target.value })} />
        </label>
        <label className="campo">
          Tipo
          <select name="tipo" required value={b.tipo} onChange={e => cambiar({ tipo: e.target.value })}>
            <option value="">Elige uno</option>
            {datos.tipos.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
          </select>
        </label>
        <label className="campo">
          Estado
          <select name="estado" value={b.estado} onChange={e => cambiar({ estado: e.target.value as Estado })}>
            {Object.entries(NOMBRE_ESTADO).map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
          </select>
        </label>
        <label className="campo">
          Empresa responsable
          <select name="empresa" value={b.empresa} onChange={e => cambiar({ empresa: e.target.value })} aria-describedby="ayuda-empresa">
            <option value="">Sin empresa</option>
            {datos.empresas.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
            <option value={EMPRESA_NUEVA}>Otra empresa, nueva…</option>
          </select>
        </label>
      </div>
      <p id="ayuda-empresa" className="suave peq">
        La empresa responsable ve esta instalación, sus documentos y sus partes, y puede registrar partes en ella.
      </p>

      {b.empresa === EMPRESA_NUEVA && (
        <fieldset className="pila">
          <legend>Empresa nueva</legend>
          <div className="campos">
            <label className="campo">
              Nombre de la empresa
              <input name="empresa-nombre" required maxLength={200} value={b.empresaNueva.nombre}
                onChange={e => cambiarEmpresa({ nombre: e.target.value })} />
            </label>
            <label className="campo">
              Teléfono (opcional)
              <input name="empresa-telefono" type="tel" autoComplete="off" value={b.empresaNueva.telefono}
                onChange={e => cambiarEmpresa({ telefono: e.target.value })} />
            </label>
            <label className="campo">
              Correo (opcional)
              <input name="empresa-correo" type="email" autoComplete="off" autoCapitalize="none" spellCheck={false}
                value={b.empresaNueva.email} onChange={e => cambiarEmpresa({ email: e.target.value })} />
            </label>
          </div>
        </fieldset>
      )}

      <div className="campos">
        {texto('ubicacion', 'Dónde está (opcional)')}
        {texto('marca', 'Marca (opcional)')}
        {texto('modelo', 'Modelo (opcional)')}
        {texto('numeroSerie', 'N.º de serie (opcional)')}
        <label className="campo">
          Año de instalación (opcional)
          <input ref={ano} name="ano" inputMode="numeric" maxLength={4} value={b.ano}
            onChange={e => { e.target.setCustomValidity(''); cambiar({ ano: e.target.value }) }} />
        </label>
      </div>
      <label className="campo">
        Notas (opcional)
        <textarea name="notas" value={b.notas} onChange={e => cambiar({ notas: e.target.value })} />
      </label>
      <div>
        <button className="btn prim" disabled={ocupado}>
          {ocupado ? 'Guardando…' : instalacion ? 'Guardar cambios' : 'Añadir instalación'}
        </button>
      </div>
    </form>
  )
}
