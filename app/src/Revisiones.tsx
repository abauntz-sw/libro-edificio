import type { SupabaseClient } from '@supabase/supabase-js'
import { type FormEvent, type RefObject, useEffect, useRef, useState } from 'react'
import { fechaCorta, mensajeError, SIN_RED } from './archivo.ts'
import { hoyLocal } from './parte.ts'
import {
  borradorDe, type Borrador, borrar, type Campo, type Contacto, faltaEnRevision, guardar, leerRevisiones,
  preguntaBorrar, proximaDe, resumen, type Revision,
} from './revisiones.ts'

type Carga = { paso: 'cargando' } | { paso: 'listo'; revisiones: Revision[]; contactos: Contacto[] } | { paso: 'error'; mensaje: string }

/**
 * Las revisiones previstas de una instalación, dentro de su ficha en Configuración › Instalaciones.
 * Tras cada cambio avisa con `alCambiar`, para que la ficha cuente otra vez sus revisiones.
 */
export function Revisiones({ supabase, edificio, instalacion, alCambiar }: {
  supabase: SupabaseClient
  edificio: string
  instalacion: { id: string; nombre: string }
  alCambiar: () => void
}) {
  const [carga, setCarga] = useState<Carga>({ paso: 'cargando' })
  const [intento, setIntento] = useState(0)
  // Como en la lista de instalaciones, el formulario sustituye a la lista de revisiones.
  const [abierta, setAbierta] = useState<Revision | 'nueva' | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let vigente = true
    leerRevisiones(supabase, instalacion.id).then(
      datos => vigente && setCarga({ paso: 'listo', ...datos }),
      (e: Error) => vigente && setCarga({ paso: 'error', mensaje: mensajeError(e) }),
    )
    return () => { vigente = false }
  }, [supabase, instalacion.id, intento])

  function abrir(cual: Revision | 'nueva' | null) {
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
      alCambiar()
    } catch (e) {
      setError(mensajeError(e as Error, SIN_RED))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <section className="pila" aria-labelledby="titulo-revisiones">
      <h2 id="titulo-revisiones">Revisiones previstas</h2>
      <p className="suave peq">
        Avisan en Inicio cuando se acerca su fecha. Al registrar el parte de una revisión, su próxima fecha se mueve sola.
      </p>

      {aviso && <p className="hecho" role="status">{aviso}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {carga.paso === 'cargando' && <p className="suave">Cargando las revisiones…</p>}

      {carga.paso === 'error' && (
        <>
          <p className="error" role="alert">{carga.mensaje}</p>
          <div><button className="btn" onClick={() => { setCarga({ paso: 'cargando' }); setIntento(n => n + 1) }}>Reintentar</button></div>
        </>
      )}

      {carga.paso === 'listo' && abierta === null && (
        <>
          {carga.revisiones.length === 0
            ? <p className="lista vacio">Todavía no tiene revisiones previstas.</p>
            : (
              <ul className="lista" aria-label={`Revisiones previstas de ${instalacion.nombre}`}>
                {carga.revisiones.map(r => (
                  <li key={r.id} className="item est">
                    <div>
                      <b>{r.descripcion}</b>
                      <span className="suave peq">{resumen(r, carga.contactos)}</span>
                      <span>
                        <span className={`chip ${r.verificado ? 'ok' : 'aviso'}`}>{r.verificado ? 'Confirmada' : 'Sin confirmar'}</span>
                      </span>
                    </div>
                    <button className="btn" onClick={() => abrir(r)} aria-label={`Editar ${r.descripcion}`}>Editar</button>
                  </li>
                ))}
              </ul>
            )}
          <div><button className="btn" onClick={() => abrir('nueva')}>Añadir revisión</button></div>
        </>
      )}

      {carga.paso === 'listo' && abierta !== null && (
        <Formulario
          revision={abierta === 'nueva' ? null : abierta} contactos={carga.contactos} ocupado={ocupado}
          alCancelar={() => abrir(null)}
          alGuardar={b => abierta === 'nueva'
            ? hacer(() => guardar(supabase, edificio, instalacion.id, b), `Añadida: ${b.descripcion.trim()}.`)
            : hacer(() => guardar(supabase, edificio, instalacion.id, b, abierta.id), `Guardada: ${b.descripcion.trim()}.`)}
          alBorrar={abierta === 'nueva' ? undefined
            : () => hacer(() => borrar(supabase, abierta.id), `Borrada: ${abierta.descripcion}.`)}
        />
      )}
    </section>
  )
}

/** Los datos de una revisión. Sin `revision`, es una nueva. */
function Formulario({ revision, contactos, ocupado, alGuardar, alCancelar, alBorrar }: {
  revision: Revision | null
  contactos: Contacto[]
  ocupado: boolean
  alGuardar: (b: Borrador) => void
  alCancelar: () => void
  alBorrar?: () => void
}) {
  const [b, setB] = useState(() => borradorDe(revision ?? undefined))
  // El botón que abrió el formulario ya no está: el foco pasa al título, para quien usa teclado o lector.
  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => titulo.current?.focus(), [])

  // Cada aviso se enseña en su campo. Se quitan todos al cambiar cualquier cosa: un aviso puede depender
  // de otro campo (confirmarla pide la fuente), y si se quedara puesto, el navegador no dejaría enviar.
  const campos: Record<Campo, RefObject<HTMLInputElement | null>> = {
    meses: useRef<HTMLInputElement>(null), ultima: useRef<HTMLInputElement>(null),
    proxima: useRef<HTMLInputElement>(null), verificado: useRef<HTMLInputElement>(null),
  }
  function cambiar(cambios: Partial<Borrador>) {
    for (const campo of Object.values(campos)) campo.current?.setCustomValidity('')
    setB(previo => ({ ...previo, ...cambios }))
  }

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    const falta = faltaEnRevision(b, hoyLocal())
    if (falta) {
      campos[falta.campo].current?.setCustomValidity(falta.mensaje)
      return void campos[falta.campo].current?.reportValidity()
    }
    alGuardar(b)
  }

  const calculada = b.proxima ? '' : proximaDe(b)

  return (
    <form className="ficha" onSubmit={enviar} aria-labelledby="titulo-revision">
      <h3 id="titulo-revision" ref={titulo} tabIndex={-1}>{revision ? 'Editar revisión' : 'Añadir revisión'}</h3>
      <label className="campo">
        Qué se revisa
        <input name="descripcion" required maxLength={300} value={b.descripcion} onChange={e => cambiar({ descripcion: e.target.value })} />
      </label>
      <div className="campos">
        <label className="campo">
          Cada cuántos meses (opcional)
          <input ref={campos.meses} name="meses" inputMode="numeric" maxLength={3} value={b.meses}
            onChange={e => cambiar({ meses: e.target.value })} />
        </label>
        <label className="campo">
          Responsable
          <select name="responsable" value={b.responsable} onChange={e => cambiar({ responsable: e.target.value })}>
            <option value="">Sin responsable</option>
            {contactos.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </label>
        <label className="campo">
          Última vez (opcional)
          <input ref={campos.ultima} name="ultima" type="date" value={b.ultima} onChange={e => cambiar({ ultima: e.target.value })} />
        </label>
        <label className="campo">
          Próxima
          <input ref={campos.proxima} name="proxima" type="date" value={b.proxima} aria-describedby="ayuda-proxima"
            onChange={e => cambiar({ proxima: e.target.value })} />
        </label>
      </div>
      <p id="ayuda-proxima" className="suave peq">
        Si la dejas vacía, se calcula con la última vez y cada cuántos meses.
        {calculada && ` Quedará el ${fechaCorta(calculada)}.`}
      </p>
      <label className="campo">
        Fuente o norma (opcional)
        <input name="fuente" maxLength={300} value={b.fuente} aria-describedby="ayuda-fuente" onChange={e => cambiar({ fuente: e.target.value })} />
      </label>
      <div className="marcas">
        <label>
          <input ref={campos.verificado} type="checkbox" name="verificado" checked={b.verificado} aria-describedby="ayuda-fuente"
            onChange={e => cambiar({ verificado: e.target.checked })} />
          Confirmada por un técnico competente
        </label>
      </div>
      <p id="ayuda-fuente" className="suave peq">
        De dónde sale la periodicidad: la norma, el contrato o el manual. Márcala como confirmada solo cuando un técnico competente
        la haya comprobado con esa fuente.
      </p>
      <div className="fila">
        <button className="btn prim" disabled={ocupado}>{ocupado ? 'Guardando…' : revision ? 'Guardar revisión' : 'Añadir revisión'}</button>
        <button type="button" className="btn" disabled={ocupado} onClick={alCancelar}>Cancelar</button>
        {revision && alBorrar && (
          <button type="button" className="btn peligro" disabled={ocupado} onClick={() => confirm(preguntaBorrar(revision)) && alBorrar()}>
            Borrar revisión
          </button>
        )}
      </div>
    </form>
  )
}
