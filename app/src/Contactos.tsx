import type { SupabaseClient } from '@supabase/supabase-js'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { mensajeError, SIN_RED } from './archivo.ts'
import {
  borradorDe, type Borrador, borrar, type Contacto, type Datos, enUso, guardar, leerContactos, NOMBRE_ROL, NOMBRE_TIPO, papelFijo,
  resumen, type Rol, type Tipo,
} from './contactos.ts'

type Carga = { paso: 'cargando' } | { paso: 'listo'; datos: Datos } | { paso: 'error'; mensaje: string }

/** Configuración › Empresas y personas: quién trabaja en el edificio. Solo la ve la administración. */
export function Contactos({ supabase, volver }: { supabase: SupabaseClient; volver: () => void }) {
  const [carga, setCarga] = useState<Carga>({ paso: 'cargando' })
  const [intento, setIntento] = useState(0)
  // El formulario sustituye a la lista: en el móvil, así no se abre fuera de la pantalla.
  const [abierto, setAbierto] = useState<Contacto | 'nuevo' | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let vigente = true
    leerContactos(supabase).then(
      datos => vigente && setCarga({ paso: 'listo', datos }),
      (e: Error) => vigente && setCarga({ paso: 'error', mensaje: mensajeError(e) }),
    )
    return () => { vigente = false }
  }, [supabase, intento])

  function abrir(cual: Contacto | 'nuevo' | null) {
    setAviso('')
    setError('')
    setAbierto(cual)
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
        {abierto === null
          ? <button className="btn" onClick={volver}>← Inicio</button>
          : <button className="btn" onClick={() => abrir(null)} disabled={ocupado}>← Empresas y personas</button>}
      </div>
      <div className="pila">
        <p className="suave">Configuración</p>
        <h1>Empresas y personas</h1>
      </div>

      {aviso && <p className="hecho" role="status">{aviso}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {carga.paso === 'cargando' && <p className="suave">Cargando las empresas y personas…</p>}

      {carga.paso === 'error' && (
        <>
          <p className="error" role="alert">{carga.mensaje}</p>
          <div><button className="btn prim" onClick={() => { setCarga({ paso: 'cargando' }); setIntento(n => n + 1) }}>Reintentar</button></div>
        </>
      )}

      {datos && abierto === null && (
        <>
          <p className="suave">
            Quién trabaja en el edificio. Una empresa mantenedora ve las instalaciones que tiene a su cargo, sus documentos y sus partes.
          </p>
          <div><button className="btn prim" onClick={() => abrir('nuevo')}>Añadir empresa o persona</button></div>
          {datos.contactos.length === 0
            ? <p className="lista vacio">Todavía no hay empresas ni personas.</p>
            : (
              <ul className="lista" aria-label="Empresas y personas">
                {datos.contactos.map(c => (
                  <li key={c.id} className="item est">
                    <div>
                      <b>{c.nombre}</b>
                      <span className="suave peq">{resumen(c)}</span>
                    </div>
                    <button className="btn" onClick={() => abrir(c)} aria-label={`Editar ${c.nombre}`}>Editar</button>
                  </li>
                ))}
              </ul>
            )}
        </>
      )}

      {datos && abierto !== null && (
        <Formulario
          contacto={abierto === 'nuevo' ? null : abierto} ocupado={ocupado}
          alGuardar={b => abierto === 'nuevo'
            ? hacer(() => guardar(supabase, datos.edificio, b), `Añadido: ${b.nombre.trim()}.`)
            : hacer(() => guardar(supabase, datos.edificio, b, abierto.id), `Guardado: ${b.nombre.trim()}.`)}
        />
      )}

      {datos && abierto !== null && abierto !== 'nuevo' && (
        enUso(abierto)
          ? (
            <p className="suave peq">
              {enUso(abierto)} Mientras se use, no se puede borrar.
            </p>
          )
          : (
            <div>
              <button className="btn peligro" disabled={ocupado}
                onClick={() => confirm(`¿Borrar «${abierto.nombre}»?`) && hacer(() => borrar(supabase, abierto.id), `Borrado: ${abierto.nombre}.`)}>
                Borrar
              </button>
            </div>
          )
      )}
    </>
  )
}

/** Los datos de una empresa o persona. Sin `contacto`, es uno nuevo. */
function Formulario({ contacto, ocupado, alGuardar }: {
  contacto: Contacto | null
  ocupado: boolean
  alGuardar: (b: Borrador) => void
}) {
  const [b, setB] = useState(() => borradorDe(contacto ?? undefined))
  const cambiar = (cambios: Partial<Borrador>) => setB(previo => ({ ...previo, ...cambios }))
  // El botón que abrió el formulario ya no está: el foco pasa al título, para quien usa teclado o lector.
  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => titulo.current?.focus(), [])
  const fijo = contacto !== null && papelFijo(contacto)

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    alGuardar(b)
  }

  return (
    <form className="ficha" onSubmit={enviar} aria-labelledby="titulo-contacto">
      <h2 id="titulo-contacto" ref={titulo} tabIndex={-1}>{contacto ? contacto.nombre : 'Añadir empresa o persona'}</h2>
      <div className="campos">
        <label className="campo">
          Nombre
          <input name="nombre" required maxLength={200} value={b.nombre} onChange={e => cambiar({ nombre: e.target.value })} />
        </label>
        <label className="campo">
          Es
          <select name="tipo" value={b.tipo} onChange={e => cambiar({ tipo: e.target.value as Tipo })}>
            {Object.entries(NOMBRE_TIPO).map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
          </select>
        </label>
        <label className="campo">
          Papel en el edificio
          <select name="rol" value={b.rol} disabled={fijo} aria-describedby={fijo ? 'ayuda-rol' : undefined}
            onChange={e => cambiar({ rol: e.target.value as Rol })}>
            {Object.entries(NOMBRE_ROL).map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
          </select>
        </label>
        <label className="campo">
          Teléfono (opcional)
          <input name="telefono" type="tel" autoComplete="off" maxLength={50} value={b.telefono} onChange={e => cambiar({ telefono: e.target.value })} />
        </label>
        <label className="campo">
          Correo (opcional)
          <input name="email" type="email" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={200}
            value={b.email} onChange={e => cambiar({ email: e.target.value })} />
        </label>
      </div>
      {fijo && (
        <p id="ayuda-rol" className="suave peq">
          Su papel no se puede cambiar porque mantiene instalaciones o tiene una cuenta para entrar, y van con ese papel.
        </p>
      )}
      <div>
        <button className="btn prim" disabled={ocupado}>
          {ocupado ? 'Guardando…' : contacto ? 'Guardar cambios' : 'Añadir'}
        </button>
      </div>
    </form>
  )
}
