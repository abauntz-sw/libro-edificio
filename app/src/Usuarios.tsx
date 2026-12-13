import type { SupabaseClient } from '@supabase/supabase-js'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { NOMBRE_PERFIL, type Perfil } from './acceso.ts'
import { Anadir } from './Acciones.tsx'
import { fechaCorta as fecha, hoy, mensajeError } from './archivo.ts'
import { NUEVA } from './fichas.ts'
import { type Avisar, Fila, useCambios, useFicha } from './Fila.tsx'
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

/**
 * Configuración › Usuarios: quién puede entrar y con qué perfil. Solo la ve la administración.
 * Cada persona abre su ficha debajo, en la lista (#123).
 */
export function Usuarios({ supabase }: { supabase: SupabaseClient }) {
  const [carga, setCarga] = useState<Carga>({ paso: 'cargando' })
  const [intento, setIntento] = useState(0)
  const ficha = useFicha('usuario', { alHacer: () => setIntento(n => n + 1) })

  useEffect(() => {
    let vigente = true
    leerUsuarios(supabase).then(
      datos => vigente && setCarga({ paso: 'listo', ...datos }),
      (e: Error) => vigente && setCarga({ paso: 'error', mensaje: mensajeError(e) }),
    )
    return () => { vigente = false }
  }, [supabase, intento])

  const error = ficha.error && <p className="error" role="alert">{ficha.error}</p>

  /** La ficha de una persona: sus datos, reenviar la invitación y darla de baja o reactivarla. */
  function fichaDe(contactos: Contacto[], u: Usuario) {
    // Lo hecho se dice junto a su fila, y el foco vuelve a ella.
    const hacer = (cambio: () => Promise<unknown>, texto: string) => ficha.hacer(cambio, texto, { fila: u.id })
    return (
      <div className="ficha">
        <Formulario usuario={u} contactos={contactos} ocupado={ficha.ocupado} avisar={ficha.cambiado} alCancelar={ficha.cerrar}
          alGuardar={b => hacer(() => guardar(supabase, u.id, b), `Guardado: ${b.nombre.trim()}.`)} />
        {error}
        <div className="fila">
          {estado(u) === 'sin-entrar' && u.correo && (
            <button className="btn" disabled={ficha.ocupado}
              onClick={() => hacer(() => reenviar(supabase, u.id), `Invitación enviada otra vez a ${u.correo}.`)}>
              Reenviar invitación
            </button>
          )}
          {u.activo
            ? (
              <button className="btn peligro" disabled={ficha.ocupado}
                onClick={() => confirm(`${u.nombre} dejará de poder entrar. Sus partes y documentos se conservan. ¿Dar de baja?`)
                  && hacer(() => activar(supabase, u.id, false), `${u.nombre} está de baja.`)}>
                Dar de baja
              </button>
            )
            : (
              <button className="btn" disabled={ficha.ocupado}
                onClick={() => hacer(() => activar(supabase, u.id, true), `${u.nombre} puede volver a entrar.`)}>
                Reactivar
              </button>
            )}
        </div>
      </div>
    )
  }

  return (
    <>
      {carga.paso === 'cargando' && <p className="suave">Cargando los usuarios…</p>}

      {carga.paso === 'error' && (
        <>
          <p className="error" role="alert">{carga.mensaje}</p>
          <div><button className="btn prim" onClick={() => { setCarga({ paso: 'cargando' }); setIntento(n => n + 1) }}>Reintentar</button></div>
        </>
      )}

      {carga.paso === 'listo' && (
        <>
          <p className="suave">Quién puede entrar y qué ve. Cada persona entra con su correo y un código, sin contraseña.</p>
          {/* Con su ficha abierta, no: sobra, y en la barra se confundiría con el botón de guardar. */}
          {ficha.abierta !== NUEVA && <Anadir nombre="Invitar a una persona" onClick={() => ficha.abrir(NUEVA)} />}
          {ficha.hecho && <p className="hecho" role="status">{ficha.hecho.texto}</p>}
          {/* La invitación aún no tiene fila: su ficha va arriba de la lista. */}
          {ficha.abierta === NUEVA && (
            <div className="ficha">
              <Formulario usuario={null} contactos={carga.contactos} ocupado={ficha.ocupado} avisar={ficha.cambiado} alCancelar={ficha.cerrar}
                alGuardar={b => ficha.hacer(() => invitar(supabase, b), `Invitación enviada a ${b.correo.trim()}.`)} />
              {error}
            </div>
          )}
          <ul className="lista" aria-label="Usuarios">
            {carga.usuarios.map(u => {
              const [clase, texto] = MARCA[estado(u)]
              const contacto = carga.contactos.find(c => c.id === u.contacto)?.nombre
              return (
                <Fila key={u.id} id={ficha.idFila(u.id)} abierta={ficha.abierta === u.id} hecho={ficha.hechoEn(u.id)}
                  alternar={() => ficha.abrir(u.id)} ficha={ficha.abierta === u.id && fichaDe(carga.contactos, u)}>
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
                </Fila>
              )
            })}
          </ul>
        </>
      )}
    </>
  )
}

/**
 * Los datos de una persona. Sin `usuario`, es una invitación, y lleva título: va arriba de la lista.
 * La de una que ya existe va debajo de su fila, que ya dice quién es.
 */
function Formulario({ usuario, contactos, ocupado, avisar, alGuardar, alCancelar }: {
  usuario: Usuario | null
  contactos: Contacto[]
  ocupado: boolean
  avisar: Avisar
  alGuardar: (b: Borrador) => void
  alCancelar: () => void
}) {
  const [b, setB] = useState<Borrador>({
    nombre: usuario?.nombre ?? '', correo: usuario?.correo ?? '', perfil: usuario?.perfil ?? 'consulta',
    contacto: usuario?.contacto ?? '', caduca: usuario?.caduca ?? '',
  })
  useCambios(b, avisar)
  const cambiar = (cambios: Partial<Borrador>) => setB(previo => ({ ...previo, ...cambios }))
  // La invitación se abre arriba, lejos de su botón si está en la barra de abajo: el foco pasa a su título.
  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => titulo.current?.focus(), [])

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    alGuardar(b)
  }

  return (
    <form className="pila" onSubmit={enviar}
      {...(usuario ? { 'aria-label': `Editar a ${usuario.nombre}` } : { 'aria-labelledby': 'titulo-usuario' })}>
      {!usuario && <h2 id="titulo-usuario" ref={titulo} tabIndex={-1}>Invitar a una persona</h2>}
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
      <div className="fila">
        <button className="btn prim" disabled={ocupado}>
          {usuario ? (ocupado ? 'Guardando…' : 'Guardar cambios') : (ocupado ? 'Enviando…' : 'Enviar invitación')}
        </button>
        <button type="button" className="btn" disabled={ocupado} onClick={alCancelar}>Cancelar</button>
      </div>
    </form>
  )
}
