import type { SupabaseClient } from '@supabase/supabase-js'
import { type FormEvent, type RefObject, useEffect, useRef, useState } from 'react'
import { fechaCorta, mensajeError } from './archivo.ts'
import { enSuSitio, NUEVA } from './fichas.ts'
import { type Avisar, Aviso, Fila, useCambios, useFicha, useLectura, useQuitarSiNoEsta } from './Fila.tsx'
import { hoyLocal } from './parte.ts'
import {
  borradorDe, type Borrador, borrar, type Campo, type Contacto, faltaEnRevision, guardar, leerRevisiones,
  preguntaBorrar, proximaDe, resumen, type Revision,
} from './revisiones.ts'

type Carga = { paso: 'cargando' } | { paso: 'listo'; revisiones: Revision[]; contactos: Contacto[] } | { paso: 'error'; mensaje: string }

/**
 * Las revisiones previstas de una instalación, dentro de su ficha en Configuración › Instalaciones.
 * Como en la lista de instalaciones, cada una abre su ficha debajo (#123).
 * Tras cada cambio avisa con `alCambiar`, para que la lista cuente otra vez sus revisiones.
 * Con `avisar`, sus cambios sin guardar cuentan también en la ficha de la instalación: abrir otra pregunta antes de perderlos.
 */
export function Revisiones({ supabase, edificio, instalacion, avisar, alCambiar }: {
  supabase: SupabaseClient
  edificio: string
  instalacion: { id: string; nombre: string }
  avisar?: Avisar
  alCambiar: () => void
}) {
  const [carga, setCarga] = useState<Carga>({ paso: 'cargando' })
  const { lectura, releer } = useLectura()
  const ficha = useFicha('revision', {
    alHacer: trasFallo => {
      releer(trasFallo)
      if (!trasFallo) alCambiar()
    },
    arriba: avisar,
  })

  useEffect(() => {
    let vigente = true
    leerRevisiones(supabase, instalacion.id).then(
      datos => vigente && setCarga({ paso: 'listo', ...datos }),
      (e: Error) => vigente && !lectura.trasFallo && setCarga({ paso: 'error', mensaje: mensajeError(e) }),
    )
    return () => { vigente = false }
  }, [supabase, instalacion.id, lectura])

  const error = ficha.error && <p className="error" role="alert">{ficha.error}</p>

  return (
    <section className="pila" aria-labelledby="titulo-revisiones">
      <h2 id="titulo-revisiones">Revisiones previstas</h2>
      <p className="suave peq">
        Avisan en Inicio cuando se acerca su fecha. Al registrar el parte de una revisión, su próxima fecha se mueve sola.
      </p>

      {carga.paso === 'cargando' && <p className="suave">Cargando las revisiones…</p>}

      {carga.paso === 'error' && (
        <>
          <p className="error" role="alert">{carga.mensaje}</p>
          <div><button className="btn" onClick={() => { setCarga({ paso: 'cargando' }); releer() }}>Reintentar</button></div>
        </>
      )}

      {carga.paso === 'listo' && (
        <>
          {carga.revisiones.length === 0
            ? <p className="lista vacio">Todavía no tiene revisiones previstas.</p>
            : (
              <ul className="lista" aria-label={`Revisiones previstas de ${instalacion.nombre}`}>
                {carga.revisiones.map(r => (
                  <Fila key={r.id} id={ficha.idFila(r.id)} abierta={ficha.abierta === r.id} hecho={ficha.hechoEn(r.id)}
                    alternar={() => ficha.abrir(r.id)}
                    ficha={ficha.abierta === r.id && (
                      <div className="ficha">
                        <Formulario
                          revision={r} contactos={carga.contactos} ocupado={ficha.ocupado} avisar={ficha.cambiado} alCancelar={ficha.cerrar}
                          alGuardar={b => ficha.hacer(() => guardar(supabase, edificio, instalacion.id, b, r.id),
                            `Guardada: ${b.descripcion.trim()}.`, { fila: r.id })}
                          alBorrar={() => ficha.hacer(() => borrar(supabase, r.id), `Borrada: ${r.descripcion}.`,
                            enSuSitio(carga.revisiones.map(x => x.id), r.id))}
                        />
                        {error}
                      </div>
                    )}>
                    <b>{r.descripcion}</b>
                    <span className="suave peq">{resumen(r, carga.contactos)}</span>
                    <span>
                      <span className={`chip ${r.verificado ? 'ok' : 'aviso'}`}>{r.verificado ? 'Confirmada' : 'Sin confirmar'}</span>
                    </span>
                  </Fila>
                ))}
              </ul>
            )}
          {/* «Añadir revisión» está debajo de la lista: la nueva se abre en su sitio. */}
          <Aviso hecho={ficha.hecho} />
          {ficha.abierta === NUEVA
            ? (
              <div className="ficha">
                <Formulario
                  revision={null} contactos={carga.contactos} ocupado={ficha.ocupado} avisar={ficha.cambiado} alCancelar={ficha.cerrar}
                  alGuardar={b => ficha.hacer(() => guardar(supabase, edificio, instalacion.id, b), `Añadida: ${b.descripcion.trim()}.`)}
                />
                {error}
              </div>
            )
            : <div><button className="btn" onClick={() => ficha.abrir(NUEVA)}>Añadir revisión</button></div>}
        </>
      )}
    </section>
  )
}

/**
 * Los datos de una revisión. Sin `revision`, es una nueva, y lleva título.
 * La de una que ya existe va debajo de su fila, que ya dice cuál es.
 */
function Formulario({ revision, contactos, ocupado, avisar, alGuardar, alCancelar, alBorrar }: {
  revision: Revision | null
  contactos: Contacto[]
  ocupado: boolean
  avisar: Avisar
  alGuardar: (b: Borrador) => void
  alCancelar: () => void
  alBorrar?: () => void
}) {
  const [b, setB] = useState(() => borradorDe(revision ?? undefined))
  useCambios(b, avisar)
  useQuitarSiNoEsta(contactos, b.responsable, () => setB(previo => ({ ...previo, responsable: '' })))
  // Una nueva se abre donde estaba «Añadir revisión», que ya no está: el foco pasa a su título.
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
    <form className="pila" onSubmit={enviar}
      {...(revision ? { 'aria-label': `Editar ${revision.descripcion}` } : { 'aria-labelledby': 'titulo-revision' })}>
      {!revision && <h3 id="titulo-revision" ref={titulo} tabIndex={-1}>Añadir revisión</h3>}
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
