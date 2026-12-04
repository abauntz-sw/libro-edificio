import type { SupabaseClient } from '@supabase/supabase-js'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { NOMBRE_PERFIL, type Perfil } from './acceso.ts'
import { fechaCorta as fecha, hoy, mensajeError, SIN_RED } from './archivo.ts'
import {
  activar, type Borrador, type Contacto, CONTACTO_NUEVO, contactosDe, estado, type Estado, guardar, invitar, leerUsuarios,
  llevaContacto, reenviar, type Usuario,
} from './usuarios.ts'

type Carga =
  | { paso: 'cargando' }
  | { paso: 'listo'; usuarios: Usuario[]; contactos: Contacto[] }
  | { paso: 'error'; mensaje: string }

const MARCA: Record<Estado, [clase: string, texto: string]> = {
  baja: ['', 'De baja'],
  caducado: ['crit', 'Acceso caducado'],
  'sin-entrar': ['aviso', 'No ha entrado'],
  activo: ['ok', 'Activo'],
}

/** Configuración › Usuarios: quién puede entrar y con qué perfil. Solo la ve la administración. */
export function Usuarios({ supabase, volver }: { supabase: SupabaseClient; volver: () => void }) {
  const [carga, setCarga] = useState<Carga>({ paso: 'cargando' })
  const [intento, setIntento] = useState(0)
  // El formulario sustituye a la lista: en el móvil, así no se abre fuera de la pantalla.
  const [abierto, setAbierto] = useState<Usuario | 'nuevo' | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let vigente = true
    leerUsuarios(supabase).then(
      datos => vigente && setCarga({ paso: 'listo', ...datos }),
      (e: Error) => vigente && setCarga({ paso: 'error', mensaje: mensajeError(e) }),
    )
    return () => { vigente = false }
  }, [supabase, intento])

  function abrir(quien: Usuario | 'nuevo' | null) {
    setAviso('')
    setError('')
    setAbierto(quien)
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

  return (
    <>
      <div>
        {abierto === null
          ? <button className="btn" onClick={volver}>← Inicio</button>
          : <button className="btn" onClick={() => abrir(null)} disabled={ocupado}>← Usuarios</button>}
      </div>
      <div className="pila">
        <p className="suave">Configuración</p>
        <h1>Usuarios</h1>
      </div>

      {aviso && <p className="hecho" role="status">{aviso}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {carga.paso === 'cargando' && <p className="suave">Cargando los usuarios…</p>}

      {carga.paso === 'error' && (
        <>
          <p className="error" role="alert">{carga.mensaje}</p>
          <div><button className="btn prim" onClick={() => { setCarga({ paso: 'cargando' }); setIntento(n => n + 1) }}>Reintentar</button></div>
        </>
      )}

      {carga.paso === 'listo' && abierto === null && (
        <>
          <p className="suave">Quién puede entrar y qué ve. Cada persona entra con su correo y un código, sin contraseña.</p>
          <div><button className="btn prim" onClick={() => abrir('nuevo')}>Invitar a una persona</button></div>
          <ul className="lista" aria-label="Usuarios">
            {carga.usuarios.map(u => {
              const [clase, texto] = MARCA[estado(u)]
              const contacto = carga.contactos.find(c => c.id === u.contacto)?.nombre
              return (
                <li key={u.id} className="item est">
                  <div>
                    <b>{u.nombre}</b>
                    <span className="suave peq nombre">
                      {[
                        NOMBRE_PERFIL[u.perfil],
                        u.correo ?? 'Sin correo',
                        contacto !== u.nombre && contacto,
                        u.caduca && `Caduca el ${fecha(u.caduca)}`,
                        u.ultimoAcceso && `Último acceso: ${fecha(u.ultimoAcceso)}`,
                      ].filter(Boolean).join(' · ')}
                    </span>
                    <span><span className={`chip ${clase}`}>{texto}</span></span>
                  </div>
                  <button className="btn" onClick={() => abrir(u)} aria-label={`Editar a ${u.nombre}`}>Editar</button>
                </li>
              )
            })}
          </ul>
        </>
      )}

      {carga.paso === 'listo' && abierto !== null && (
        <Formulario
          usuario={abierto === 'nuevo' ? null : abierto} contactos={carga.contactos} ocupado={ocupado}
          alGuardar={b => abierto === 'nuevo'
            ? hacer(() => invitar(supabase, b), `Invitación enviada a ${b.correo.trim()}.`)
            : hacer(() => guardar(supabase, abierto.id, b), `Guardado: ${b.nombre.trim()}.`)}
        />
      )}

      {carga.paso === 'listo' && abierto !== null && abierto !== 'nuevo' && (
        <div className="fila">
          {estado(abierto) === 'sin-entrar' && abierto.correo && (
            <button className="btn" disabled={ocupado}
              onClick={() => hacer(() => reenviar(supabase, abierto.id), `Invitación enviada otra vez a ${abierto.correo}.`)}>
              Reenviar invitación
            </button>
          )}
          {abierto.activo
            ? (
              <button className="btn peligro" disabled={ocupado}
                onClick={() => confirm(`${abierto.nombre} dejará de poder entrar. Sus partes y documentos se conservan. ¿Dar de baja?`)
                  && hacer(() => activar(supabase, abierto.id, false), `${abierto.nombre} está de baja.`)}>
                Dar de baja
              </button>
            )
            : (
              <button className="btn" disabled={ocupado}
                onClick={() => hacer(() => activar(supabase, abierto.id, true), `${abierto.nombre} puede volver a entrar.`)}>
                Reactivar
              </button>
            )}
        </div>
      )}
    </>
  )
}

/** Los datos de una persona. Sin `usuario`, es una invitación. */
function Formulario({ usuario, contactos, ocupado, alGuardar }: {
  usuario: Usuario | null
  contactos: Contacto[]
  ocupado: boolean
  alGuardar: (b: Borrador) => void
}) {
  const [b, setB] = useState<Borrador>({
    nombre: usuario?.nombre ?? '', correo: usuario?.correo ?? '', perfil: usuario?.perfil ?? 'consulta',
    contacto: usuario?.contacto ?? '', caduca: usuario?.caduca ?? '',
  })
  const cambiar = (cambios: Partial<Borrador>) => setB(previo => ({ ...previo, ...cambios }))
  // El botón que abrió el formulario ya no está: el foco pasa al título, para quien usa teclado o lector.
  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => titulo.current?.focus(), [])

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    alGuardar(b)
  }

  return (
    <form className="ficha" onSubmit={enviar} aria-labelledby="titulo-usuario">
      <h2 id="titulo-usuario" ref={titulo} tabIndex={-1}>{usuario ? usuario.nombre : 'Invitar a una persona'}</h2>
      <div className="campos">
        <label className="campo">
          Nombre
          <input name="nombre" required maxLength={200} autoComplete="off" value={b.nombre} onChange={e => cambiar({ nombre: e.target.value })} />
        </label>
        {/* El correo es el de su cuenta: solo se elige al invitar. */}
        {!usuario && (
          <label className="campo">
            Correo
            <input type="email" name="correo" required autoComplete="off" autoCapitalize="none" spellCheck={false}
              value={b.correo} onChange={e => cambiar({ correo: e.target.value })} />
          </label>
        )}
        <label className="campo">
          Perfil
          <select name="perfil" value={b.perfil} onChange={e => cambiar({ perfil: e.target.value as Perfil, contacto: '' })}>
            {Object.entries(NOMBRE_PERFIL).map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
          </select>
        </label>
        {llevaContacto(b.perfil) && (
          <label className="campo">
            {b.perfil === 'empresa' ? 'Empresa' : 'Persona'}
            <select name="contacto" required value={b.contacto} onChange={e => cambiar({ contacto: e.target.value })}>
              <option value="">Elige una</option>
              {!usuario && <option value={CONTACTO_NUEVO}>Nueva, con el nombre y el correo de arriba</option>}
              {contactosDe(b.perfil, contactos).map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </label>
        )}
        <label className="campo">
          Último día de acceso (opcional)
          <input type="date" name="caduca" min={usuario ? undefined : hoy()} value={b.caduca} onChange={e => cambiar({ caduca: e.target.value })} />
        </label>
      </div>
      <div>
        <button className="btn prim" disabled={ocupado}>
          {usuario ? (ocupado ? 'Guardando…' : 'Guardar cambios') : (ocupado ? 'Enviando…' : 'Enviar invitación')}
        </button>
      </div>
    </form>
  )
}
