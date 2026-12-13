import type { SupabaseClient } from '@supabase/supabase-js'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Anadir } from './Acciones.tsx'
import { mensajeError } from './archivo.ts'
import {
  borradorDe, type Borrador, borrar, type Contacto, type Datos, enUso, guardar, leerContactos, NOMBRE_ROL, NOMBRE_TIPO, papelFijo,
  resumen, type Rol, type Tipo,
} from './contactos.ts'
import { enSuSitio, NUEVA } from './fichas.ts'
import { type Avisar, Fila, useCambios, useFicha } from './Fila.tsx'

type Carga = { paso: 'cargando' } | { paso: 'listo'; datos: Datos } | { paso: 'error'; mensaje: string }

/**
 * Configuración › Empresas y personas: quién trabaja en el edificio. Solo la ve la administración.
 * Cada una abre su ficha debajo, en la lista (#123).
 */
export function Contactos({ supabase }: { supabase: SupabaseClient }) {
  const [carga, setCarga] = useState<Carga>({ paso: 'cargando' })
  const [intento, setIntento] = useState(0)
  const ficha = useFicha('contacto', { alHacer: () => setIntento(n => n + 1) })

  useEffect(() => {
    let vigente = true
    leerContactos(supabase).then(
      datos => vigente && setCarga({ paso: 'listo', datos }),
      (e: Error) => vigente && setCarga({ paso: 'error', mensaje: mensajeError(e) }),
    )
    return () => { vigente = false }
  }, [supabase, intento])

  const datos = carga.paso === 'listo' ? carga.datos : null
  const error = ficha.error && <p className="error" role="alert">{ficha.error}</p>

  /** La ficha de una empresa o persona: sus datos y, si no se usa en ningún sitio, borrarla. */
  function fichaDe(datos: Datos, c: Contacto) {
    const uso = enUso(c)
    return (
      <div className="ficha">
        <Formulario contacto={c} ocupado={ficha.ocupado} avisar={ficha.cambiado} alCancelar={ficha.cerrar}
          alGuardar={b => ficha.hacer(() => guardar(supabase, datos.edificio, b, c.id), `Guardado: ${b.nombre.trim()}.`, { fila: c.id })} />
        {error}
        {uso
          ? <p className="suave peq">{uso} Mientras se use, no se puede borrar.</p>
          : (
            <div>
              <button className="btn peligro" disabled={ficha.ocupado}
                onClick={() => confirm(`¿Borrar «${c.nombre}»?`)
                  && ficha.hacer(() => borrar(supabase, c.id), `Borrado: ${c.nombre}.`, enSuSitio(datos.contactos.map(x => x.id), c.id))}>
                Borrar
              </button>
            </div>
          )}
      </div>
    )
  }

  return (
    <>
      {carga.paso === 'cargando' && <p className="suave">Cargando las empresas y personas…</p>}

      {carga.paso === 'error' && (
        <>
          <p className="error" role="alert">{carga.mensaje}</p>
          <div><button className="btn prim" onClick={() => { setCarga({ paso: 'cargando' }); setIntento(n => n + 1) }}>Reintentar</button></div>
        </>
      )}

      {datos && (
        <>
          <p className="suave">
            Quién trabaja en el edificio. Una empresa mantenedora ve las instalaciones que tiene a su cargo, sus documentos y sus partes.
          </p>
          {/* Con su ficha abierta, no: sobra, y en la barra se confundiría con el botón de guardar. */}
          {ficha.abierta !== NUEVA && <Anadir nombre="Añadir empresa o persona" onClick={() => ficha.abrir(NUEVA)} />}
          {ficha.hecho && <p className="hecho" role="status">{ficha.hecho.texto}</p>}
          {/* Lo nuevo aún no tiene fila: su ficha va arriba de la lista. */}
          {ficha.abierta === NUEVA && (
            <div className="ficha">
              <Formulario contacto={null} ocupado={ficha.ocupado} avisar={ficha.cambiado} alCancelar={ficha.cerrar}
                alGuardar={b => ficha.hacer(() => guardar(supabase, datos.edificio, b), `Añadido: ${b.nombre.trim()}.`)} />
              {error}
            </div>
          )}
          {datos.contactos.length === 0
            ? <p className="lista vacio">Todavía no hay empresas ni personas.</p>
            : (
              <ul className="lista" aria-label="Empresas y personas">
                {datos.contactos.map(c => (
                  <Fila key={c.id} id={ficha.idFila(c.id)} abierta={ficha.abierta === c.id} hecho={ficha.hechoEn(c.id)}
                    alternar={() => ficha.abrir(c.id)} ficha={ficha.abierta === c.id && fichaDe(datos, c)}>
                    <b>{c.nombre}</b>
                    <span className="suave peq">{resumen(c)}</span>
                  </Fila>
                ))}
              </ul>
            )}
        </>
      )}
    </>
  )
}

/**
 * Los datos de una empresa o persona. Sin `contacto`, es una nueva, y lleva título: va arriba de la lista.
 * La de una que ya existe va debajo de su fila, que ya dice cuál es.
 */
function Formulario({ contacto, ocupado, avisar, alGuardar, alCancelar }: {
  contacto: Contacto | null
  ocupado: boolean
  avisar: Avisar
  alGuardar: (b: Borrador) => void
  alCancelar: () => void
}) {
  const [b, setB] = useState(() => borradorDe(contacto ?? undefined))
  useCambios(b, avisar)
  const cambiar = (cambios: Partial<Borrador>) => setB(previo => ({ ...previo, ...cambios }))
  // Una nueva se abre arriba, lejos de «Añadir» si está en la barra de abajo: el foco pasa a su título.
  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => titulo.current?.focus(), [])
  const fijo = contacto !== null && papelFijo(contacto)

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    alGuardar(b)
  }

  return (
    <form className="pila" onSubmit={enviar}
      {...(contacto ? { 'aria-label': `Editar ${contacto.nombre}` } : { 'aria-labelledby': 'titulo-contacto' })}>
      {!contacto && <h2 id="titulo-contacto" ref={titulo} tabIndex={-1}>Añadir empresa o persona</h2>}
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
      <div className="fila">
        <button className="btn prim" disabled={ocupado}>
          {ocupado ? 'Guardando…' : contacto ? 'Guardar cambios' : 'Añadir'}
        </button>
        <button type="button" className="btn" disabled={ocupado} onClick={alCancelar}>Cancelar</button>
      </div>
    </form>
  )
}
