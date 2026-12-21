import type { SupabaseClient } from '@supabase/supabase-js'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Anadir } from './Acciones.tsx'
import { mensajeError } from './archivo.ts'
import { enSuSitio, NUEVA } from './fichas.ts'
import { type Avisar, Aviso, Fila, useCambios, useFicha, useLectura, useQuitarSiNoEsta } from './Fila.tsx'
import {
  borradorDe, type Borrador, borrar, cuenta, type Datos, EMPRESA_NUEVA, enlaceQR, type Estado, faltaEnAno, guardar,
  type Instalacion, leerInstalaciones, NOMBRE_ESTADO, porTipo,
} from './instalaciones.ts'
import { Revisiones } from './Revisiones.tsx'

type Carga = { paso: 'cargando' } | { paso: 'listo'; datos: Datos } | { paso: 'error'; mensaje: string }

const MARCA: Record<Estado, string> = { activa: 'ok', 'por-confirmar': 'aviso', 'fuera-de-servicio': 'crit', 'no-aplica': '' }

/**
 * Configuración › Instalaciones: lo que hay en el edificio. Solo la ve la administración.
 * Cada una abre su ficha debajo, en la lista (#123), con sus revisiones previstas dentro.
 */
export function Instalaciones({ supabase }: { supabase: SupabaseClient }) {
  const [carga, setCarga] = useState<Carga>({ paso: 'cargando' })
  const { lectura, releer } = useLectura()
  const ficha = useFicha('instalacion', { alHacer: releer })

  useEffect(() => {
    let vigente = true
    leerInstalaciones(supabase).then(
      datos => vigente && setCarga({ paso: 'listo', datos }),
      (e: Error) => vigente && !lectura.trasFallo && setCarga({ paso: 'error', mensaje: mensajeError(e) }),
    )
    return () => { vigente = false }
  }, [supabase, lectura])

  const datos = carga.paso === 'listo' ? carga.datos : null
  const error = ficha.error && <p className="error" role="alert">{ficha.error}</p>

  /**
   * La ficha de una instalación: sus datos, sus revisiones previstas, el enlace de su QR y, si no tiene documentos ni partes,
   * borrarla. `grupo` son las de su tipo: si se borra, el aviso sale en su sitio.
   */
  function fichaDe(datos: Datos, i: Instalacion, grupo: Instalacion[]) {
    return (
      <div className="ficha">
        <Formulario instalacion={i} datos={datos} ocupado={ficha.ocupado} avisar={ficha.cambiado} alCancelar={ficha.cerrar}
          alGuardar={b => ficha.hacer(() => guardar(supabase, datos.edificio, b, i.id), `Guardado: ${b.nombre.trim()}.`, { fila: i.id })} />
        {error}
        {/* Al cambiar sus revisiones, se vuelve a leer la lista, para que la fila cuente las que tiene ahora. */}
        <Revisiones supabase={supabase} edificio={datos.edificio} instalacion={i} avisar={ficha.cambiado}
          alCambiar={() => releer()} />
        <div className="pila">
          <p className="peq">
            Enlace para su código QR: <span className="nombre">{enlaceQR(i.id)}</span>
          </p>
          {i.documentos + i.partes === 0
            ? (
              <div>
                <button className="btn peligro" disabled={ficha.ocupado}
                  onClick={() => confirm(`¿Borrar «${i.nombre}»?${i.revisiones > 0
                    ? ` También se borrarán sus ${cuenta(i.revisiones, 'revisión prevista', 'revisiones previstas')}.` : ''}`)
                    && ficha.hacer(() => borrar(supabase, i.id), `Borrada: ${i.nombre}.`, enSuSitio(grupo.map(x => x.id), i.id))}>
                  Borrar instalación
                </button>
              </div>
            )
            : (
              <p className="suave peq">
                Tiene {[
                  i.documentos > 0 && cuenta(i.documentos, 'documento', 'documentos'),
                  i.partes > 0 && cuenta(i.partes, 'parte', 'partes'),
                ].filter(Boolean).join(' y ')}, así que no se puede borrar. Si ya no se usa, márcala como «Fuera de servicio» o «No aplica».
              </p>
            )}
        </div>
      </div>
    )
  }

  return (
    <>
      {carga.paso === 'cargando' && <p className="suave">Cargando las instalaciones…</p>}

      {carga.paso === 'error' && (
        <>
          <p className="error" role="alert">{carga.mensaje}</p>
          <div><button className="btn prim" onClick={() => { setCarga({ paso: 'cargando' }); releer() }}>Reintentar</button></div>
        </>
      )}

      {datos && (
        <>
          <p className="suave">Lo que hay en el edificio. Todas salen en el formulario de parte, menos las que «no aplican».</p>
          {/* Con su ficha abierta, no: sobra, y en la barra se confundiría con el botón de guardar. */}
          {ficha.abierta !== NUEVA && <Anadir nombre="Añadir instalación" onClick={() => ficha.abrir(NUEVA)} />}
          <Aviso hecho={ficha.hecho} />
          {/* La nueva aún no tiene fila: su ficha va arriba de la lista. */}
          {ficha.abierta === NUEVA && (
            <div className="ficha">
              <Formulario instalacion={null} datos={datos} ocupado={ficha.ocupado} avisar={ficha.cambiado} alCancelar={ficha.cerrar}
                alGuardar={b => ficha.hacer(() => guardar(supabase, datos.edificio, b), `Añadida: ${b.nombre.trim()}.`)} />
              {error}
            </div>
          )}
          {datos.instalaciones.length === 0 && <p className="lista vacio">Todavía no hay instalaciones.</p>}
          {porTipo(datos.instalaciones, datos.tipos).map(grupo => (
            <section key={grupo.tipo} className="pila" aria-labelledby={`tipo-${grupo.tipo}`}>
              <h2 id={`tipo-${grupo.tipo}`}>{grupo.nombre}</h2>
              <ul className="lista" aria-label={grupo.nombre}>
                {grupo.instalaciones.map(i => (
                  <Fila key={i.id} id={ficha.idFila(i.id)} abierta={ficha.abierta === i.id} hecho={ficha.hechoEn(i.id)}
                    alternar={() => ficha.abrir(i.id)} ficha={ficha.abierta === i.id && fichaDe(datos, i, grupo.instalaciones)}>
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
                  </Fila>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </>
  )
}

/**
 * Los datos de una instalación. Sin `instalacion`, es una nueva, y lleva título: va arriba de la lista.
 * La de una que ya existe va debajo de su fila, que ya dice cuál es.
 */
function Formulario({ instalacion, datos, ocupado, avisar, alGuardar, alCancelar }: {
  instalacion: Instalacion | null
  datos: Datos
  ocupado: boolean
  avisar: Avisar
  alGuardar: (b: Borrador) => void
  alCancelar: () => void
}) {
  const [b, setB] = useState(() => borradorDe(instalacion ?? undefined))
  useCambios(b, avisar)
  const cambiar = (cambios: Partial<Borrador>) => setB(previo => ({ ...previo, ...cambios }))
  useQuitarSiNoEsta(datos.empresas, b.empresa, () => cambiar({ empresa: '' }))
  const cambiarEmpresa = (cambios: Partial<Borrador['empresaNueva']>) =>
    setB(previo => ({ ...previo, empresaNueva: { ...previo.empresaNueva, ...cambios } }))
  // Una nueva se abre arriba, lejos de «Añadir» si está en la barra de abajo: el foco pasa a su título.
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
    <form className="pila" onSubmit={enviar}
      {...(instalacion ? { 'aria-label': `Editar ${instalacion.nombre}` } : { 'aria-labelledby': 'titulo-instalacion' })}>
      {!instalacion && <h2 id="titulo-instalacion" ref={titulo} tabIndex={-1}>Añadir instalación</h2>}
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
          <select name="estado" value={b.estado} onChange={e => cambiar({ estado: e.target.value as Estado })} aria-describedby="ayuda-estado">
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
      <p id="ayuda-estado" className="suave peq">
        Si está «Fuera de servicio» o «No aplica», no avisa de sus revisiones. Al volver a «Activa», avisa otra vez.
      </p>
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
      <div className="fila">
        <button className="btn prim" disabled={ocupado}>
          {ocupado ? 'Guardando…' : instalacion ? 'Guardar cambios' : 'Añadir instalación'}
        </button>
        <button type="button" className="btn" disabled={ocupado} onClick={alCancelar}>Cancelar</button>
      </div>
    </form>
  )
}
