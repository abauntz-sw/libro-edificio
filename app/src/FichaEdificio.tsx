import type { SupabaseClient } from '@supabase/supabase-js'
import { type FormEvent, type InputHTMLAttributes, useEffect, useState } from 'react'
import { mensajeError, SIN_RED } from './archivo.ts'
import { type Borrador, borradorDe, type Edificio, faltas, guardar, leerEdificio, NOMBRE_TIPO, type TipoEdificio } from './edificio.ts'

type Carga = { paso: 'cargando' } | { paso: 'listo'; edificio: Edificio } | { paso: 'error'; mensaje: string }

/** Configuración › Edificio: la ficha del edificio. Solo la ve la administración. */
export function FichaEdificio({ supabase, alRenombrar }: {
  supabase: SupabaseClient
  /** Se ha guardado la ficha: la cabecera enseña el nombre nuevo sin volver a cargar. */
  alRenombrar: (nombre: string) => void
}) {
  const [carga, setCarga] = useState<Carga>({ paso: 'cargando' })
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    let vigente = true
    leerEdificio(supabase).then(
      edificio => vigente && setCarga({ paso: 'listo', edificio }),
      (e: Error) => vigente && setCarga({ paso: 'error', mensaje: mensajeError(e) }),
    )
    return () => { vigente = false }
  }, [supabase, intento])

  return (
    <>
      <p className="suave">Los datos del edificio. El nombre es el que sale arriba, en la cabecera.</p>

      {carga.paso === 'cargando' && <p className="suave">Cargando la ficha del edificio…</p>}

      {carga.paso === 'error' && (
        <>
          <p className="error" role="alert">{carga.mensaje}</p>
          <div><button className="btn prim" onClick={() => { setCarga({ paso: 'cargando' }); setIntento(n => n + 1) }}>Reintentar</button></div>
        </>
      )}

      {carga.paso === 'listo' && <Formulario supabase={supabase} edificio={carga.edificio} alRenombrar={alRenombrar} />}
    </>
  )
}

/** Los campos de la ficha. Lo que no vale se dice junto a su campo, como el año en Instalaciones. */
function Formulario({ supabase, edificio, alRenombrar }: {
  supabase: SupabaseClient
  edificio: Edificio
  alRenombrar: (nombre: string) => void
}) {
  const [b, setB] = useState(() => borradorDe(edificio))
  const [ocupado, setOcupado] = useState(false)
  // El aviso va junto al botón: la ficha es larga y, en el móvil, lo de arriba ya no se ve.
  const [aviso, setAviso] = useState('')
  const [error, setError] = useState('')

  function cambiar(cambios: Partial<Borrador>) {
    setAviso('')
    setB(previo => ({ ...previo, ...cambios }))
  }

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const formulario = evento.currentTarget
    const falta = faltas(b)
    for (const campo of Object.keys(b) as (keyof Borrador)[]) {
      const elemento = formulario.elements.namedItem(campo)
      if (elemento instanceof HTMLInputElement) elemento.setCustomValidity(falta[campo] ?? '')
    }
    if (!formulario.reportValidity()) return
    setOcupado(true)
    setError('')
    try {
      await guardar(supabase, edificio.id, b)
      setAviso('Guardado.')
      alRenombrar(b.nombre.trim())
    } catch (e) {
      setError(mensajeError(e as Error, SIN_RED))
    } finally {
      setOcupado(false)
    }
  }

  type CampoDeTexto = Exclude<keyof Borrador, 'tipo' | 'notas'>
  const texto = (campo: CampoDeTexto, etiqueta: string, extra: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="campo">
      {etiqueta}
      <input name={campo} maxLength={200} {...extra} value={b[campo]}
        onChange={e => { e.target.setCustomValidity(''); cambiar({ [campo]: e.target.value }) }} />
    </label>
  )
  const numero = { inputMode: 'numeric', autoComplete: 'off' } as const

  return (
    <form className="ficha" onSubmit={enviar} aria-labelledby="titulo-edificio">
      <h2 id="titulo-edificio">Ficha del edificio</h2>
      <div className="campos">
        {texto('nombre', 'Nombre', { required: true })}
        <label className="campo">
          Tipo de edificio
          <select name="tipo" value={b.tipo} onChange={e => cambiar({ tipo: e.target.value as TipoEdificio })}>
            {Object.entries(NOMBRE_TIPO).map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
          </select>
        </label>
        {texto('capacidad_personas', 'Capacidad, en personas (opcional)', { ...numero, maxLength: 6 })}
      </div>

      <fieldset className="pila">
        <legend><h3>Dónde está</h3></legend>
        <div className="campos">
          {texto('via', 'Dirección (opcional)')}
          {texto('municipio', 'Municipio', { required: true })}
          {texto('provincia', 'Provincia', { required: true })}
          {texto('codigo_postal', 'Código postal (opcional)', { ...numero, maxLength: 5 })}
          {texto('referencia_catastral', 'Referencia catastral (opcional)', { autoComplete: 'off', spellCheck: false })}
        </div>
      </fieldset>

      <fieldset className="pila">
        <legend><h3>Construcción</h3></legend>
        <div className="campos">
          {texto('ano_construccion', 'Año de construcción (opcional)', { ...numero, maxLength: 4 })}
          {texto('ano_ultima_reforma', 'Año de la última reforma (opcional)', { ...numero, maxLength: 4 })}
        </div>
      </fieldset>

      <fieldset className="pila">
        <legend><h3>Propiedad y gestión</h3></legend>
        <div className="campos">
          {texto('propiedad', 'De quién es (opcional)')}
          {texto('gestion', 'Quién lo gestiona (opcional)')}
        </div>
      </fieldset>

      <fieldset className="pila" aria-describedby="ayuda-temporada">
        <legend><h3>Temporada</h3></legend>
        <div className="campos">
          {texto('temporada_apertura', 'Abre en (opcional)')}
          {texto('temporada_cierre', 'Cierra en (opcional)')}
        </div>
        <p id="ayuda-temporada" className="suave peq">Por ejemplo, «abril». Si abre todo el año, déjalo vacío.</p>
      </fieldset>

      <label className="campo">
        Notas (opcional)
        <textarea name="notas" value={b.notas} onChange={e => cambiar({ notas: e.target.value })} />
      </label>

      <div>
        <button className="btn prim" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar cambios'}</button>
      </div>
      {aviso && <p className="hecho" role="status">{aviso}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  )
}
