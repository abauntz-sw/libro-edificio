import type { SupabaseClient } from '@supabase/supabase-js'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Anadir } from './Acciones.tsx'
import { mensajeError } from './archivo.ts'
import { enSuSitio, NUEVA } from './fichas.ts'
import { type Avisar, Fila, useCambios, useFicha } from './Fila.tsx'
import { borrar, type Datos, enUso, faltaEnNombre, guardar, leerTipos, resumen, type TipoDocumento } from './tipos-documento.ts'

type Carga = { paso: 'cargando' } | { paso: 'listo'; datos: Datos } | { paso: 'error'; mensaje: string }

/**
 * Configuración › Tipos de documento: los que se eligen al subir un archivo. Solo la ve la administración.
 * Cada tipo propio abre su ficha debajo, en la lista (#123). Los de serie no se cambian.
 */
export function TiposDocumento({ supabase }: { supabase: SupabaseClient }) {
  const [carga, setCarga] = useState<Carga>({ paso: 'cargando' })
  const [intento, setIntento] = useState(0)
  const ficha = useFicha('tipo', { alHacer: () => setIntento(n => n + 1) })

  useEffect(() => {
    let vigente = true
    leerTipos(supabase).then(
      datos => vigente && setCarga({ paso: 'listo', datos }),
      (e: Error) => vigente && setCarga({ paso: 'error', mensaje: mensajeError(e) }),
    )
    return () => { vigente = false }
  }, [supabase, intento])

  const datos = carga.paso === 'listo' ? carga.datos : null
  const error = ficha.error && <p className="error" role="alert">{ficha.error}</p>

  /** La ficha de un tipo propio: su nombre y, si no tiene documentos, borrarlo. */
  function fichaDe(datos: Datos, t: TipoDocumento) {
    const uso = enUso(t)
    return (
      <div className="ficha">
        <Formulario tipo={t} tipos={datos.tipos} ocupado={ficha.ocupado} avisar={ficha.cambiado} alCancelar={ficha.cerrar}
          alGuardar={nombre => ficha.hacer(() => guardar(supabase, datos.edificio, nombre, t.id), `Guardado: ${nombre.trim()}.`, { fila: t.id })} />
        {error}
        {uso
          ? <p className="suave peq">{uso} Mientras tenga documentos, no se puede borrar.</p>
          : (
            <div>
              <button className="btn peligro" disabled={ficha.ocupado}
                onClick={() => confirm(`¿Borrar el tipo «${t.nombre}»?`)
                  && ficha.hacer(() => borrar(supabase, t.id), `Borrado: ${t.nombre}.`, enSuSitio(datos.tipos.map(x => x.id), t.id))}>
                Borrar
              </button>
            </div>
          )}
      </div>
    )
  }

  return (
    <>
      {carga.paso === 'cargando' && <p className="suave">Cargando los tipos de documento…</p>}

      {carga.paso === 'error' && (
        <>
          <p className="error" role="alert">{carga.mensaje}</p>
          <div><button className="btn prim" onClick={() => { setCarga({ paso: 'cargando' }); setIntento(n => n + 1) }}>Reintentar</button></div>
        </>
      )}

      {datos && (
        <>
          <p className="suave">
            Las clases de documento que se eligen al subir un archivo. Las de serie sirven para cualquier edificio y se pueden añadir otras.
          </p>
          {/* Con su ficha abierta, no: sobra, y en la barra se confundiría con el botón de guardar. */}
          {ficha.abierta !== NUEVA && <Anadir nombre="Añadir tipo" onClick={() => ficha.abrir(NUEVA)} />}
          {ficha.hecho && <p className="hecho" role="status">{ficha.hecho.texto}</p>}
          {/* Lo nuevo aún no tiene fila: su ficha va arriba de la lista. */}
          {ficha.abierta === NUEVA && (
            <div className="ficha">
              <Formulario tipo={null} tipos={datos.tipos} ocupado={ficha.ocupado} avisar={ficha.cambiado} alCancelar={ficha.cerrar}
                alGuardar={nombre => ficha.hacer(() => guardar(supabase, datos.edificio, nombre), `Añadido: ${nombre.trim()}.`)} />
              {error}
            </div>
          )}
          <ul className="lista" aria-label="Tipos de documento">
            {datos.tipos.map(t => (
              <Fila key={t.id} id={ficha.idFila(t.id)} abierta={ficha.abierta === t.id} hecho={ficha.hechoEn(t.id)}
                alternar={t.deSerie ? undefined : () => ficha.abrir(t.id)}
                lado={t.deSerie && <span className="chip">De serie</span>}
                ficha={ficha.abierta === t.id && fichaDe(datos, t)}>
                <b>{t.nombre}</b>
                <span className="suave peq">{resumen(t)}</span>
              </Fila>
            ))}
          </ul>
        </>
      )}
    </>
  )
}

/**
 * El nombre de un tipo propio. Sin `tipo`, es uno nuevo, y lleva título: va arriba de la lista.
 * El de uno que ya existe va debajo de su fila, que ya dice cuál es.
 */
function Formulario({ tipo, tipos, ocupado, avisar, alGuardar, alCancelar }: {
  tipo: TipoDocumento | null
  tipos: TipoDocumento[]
  ocupado: boolean
  avisar: Avisar
  alGuardar: (nombre: string) => void
  alCancelar: () => void
}) {
  const [nombre, setNombre] = useState(tipo?.nombre ?? '')
  useCambios(nombre, avisar)
  // Uno nuevo se abre arriba, lejos de «Añadir tipo» si está en la barra de abajo: el foco pasa a su título.
  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => titulo.current?.focus(), [])
  const campo = useRef<HTMLInputElement>(null)

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    // Lo que no vale se dice junto al campo, como el año en Instalaciones.
    const falta = faltaEnNombre(nombre, tipos, tipo?.id)
    campo.current?.setCustomValidity(falta)
    if (falta) return void campo.current?.reportValidity()
    alGuardar(nombre)
  }

  return (
    <form className="pila" onSubmit={enviar} {...(tipo ? { 'aria-label': `Editar ${tipo.nombre}` } : { 'aria-labelledby': 'titulo-tipo' })}>
      {!tipo && <h2 id="titulo-tipo" ref={titulo} tabIndex={-1}>Añadir tipo</h2>}
      <label className="campo">
        Nombre del tipo
        <input ref={campo} name="nombre" required maxLength={100} value={nombre}
          onChange={e => { e.target.setCustomValidity(''); setNombre(e.target.value) }} />
      </label>
      <div className="fila">
        <button className="btn prim" disabled={ocupado}>
          {ocupado ? 'Guardando…' : tipo ? 'Guardar cambios' : 'Añadir'}
        </button>
        <button type="button" className="btn" disabled={ocupado} onClick={alCancelar}>Cancelar</button>
      </div>
    </form>
  )
}
