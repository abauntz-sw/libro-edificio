import type { SupabaseClient } from '@supabase/supabase-js'
import { useState } from 'react'
import { Accion, Acciones, Hoja, useConBarra } from './Acciones.tsx'
import { Contactos } from './Contactos.tsx'
import { FichaEdificio } from './FichaEdificio.tsx'
import { Instalaciones } from './Instalaciones.tsx'
import { TiposDocumento } from './TiposDocumento.tsx'
import { Usuarios } from './Usuarios.tsx'

type Pestana = 'instalaciones' | 'contactos' | 'tipos' | 'usuarios' | 'edificio'

/** Las pestañas, en el orden del prototipo. Edificio no está en él: la pide el #20, y va la última. */
const PESTANAS: [Pestana, string][] = [
  ['instalaciones', 'Instalaciones'], ['contactos', 'Empresas y personas'], ['tipos', 'Tipos de documento'], ['usuarios', 'Usuarios'],
  ['edificio', 'Edificio'],
]

/**
 * Configuración (issue #20): lo que la administración cambia del edificio sin entrar en Supabase.
 * Solo la ve la administración. (No confundir con configuracion.ts, que dice con qué Supabase se habla.)
 *
 * Las pestañas no se mueven al abrir una ficha: así el foco no se pierde al pasar de una a otra.
 * Al cambiar de pestaña, lo que no se haya guardado se pierde, como en el prototipo.
 *
 * En el móvil, las pestañas van en una hoja, que se abre con «Sección» en la barra de abajo (#131).
 * Arriba se ve el nombre de la sección, y cada pestaña pone en la barra su botón de añadir (ver Anadir).
 */
export function PantallaConfiguracion({ supabase, alRenombrar }: {
  supabase: SupabaseClient
  /** El edificio tiene otro nombre: el menú lo enseña. */
  alRenombrar: (nombre: string) => void
}) {
  const [pestana, setPestana] = useState<Pestana>('instalaciones')
  const conBarra = useConBarra()
  const [eligiendo, setEligiendo] = useState(false)

  const pestanas = (
    <div className={conBarra ? 'arbol' : 'fila'} role="group" aria-label="Qué configurar">
      {PESTANAS.map(([id, nombre]) => (
        <button key={id} className={conBarra ? 'nodo' : 'btn'} aria-pressed={pestana === id}
          onClick={() => { setPestana(id); setEligiendo(false) }}>{nombre}</button>
      ))}
    </div>
  )

  return (
    <>
      <h1>Configuración</h1>
      {conBarra
        ? <h2>{PESTANAS.find(([id]) => id === pestana)?.[1]}</h2>
        : pestanas}
      {conBarra && <Hoja titulo="Sección" abierta={eligiendo} cerrar={() => setEligiendo(false)}>{pestanas}</Hoja>}
      <Acciones><Accion icono="seccion" nombre="Sección" onClick={() => setEligiendo(true)} /></Acciones>

      {pestana === 'instalaciones' && <Instalaciones supabase={supabase} />}
      {pestana === 'contactos' && <Contactos supabase={supabase} />}
      {pestana === 'tipos' && <TiposDocumento supabase={supabase} />}
      {pestana === 'usuarios' && <Usuarios supabase={supabase} />}
      {pestana === 'edificio' && <FichaEdificio supabase={supabase} alRenombrar={alRenombrar} />}
    </>
  )
}
