import type { SupabaseClient } from '@supabase/supabase-js'
import { useState } from 'react'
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
 */
export function PantallaConfiguracion({ supabase, volver, alRenombrar }: {
  supabase: SupabaseClient
  volver: () => void
  /** El edificio tiene otro nombre: la cabecera lo enseña. */
  alRenombrar: (nombre: string) => void
}) {
  const [pestana, setPestana] = useState<Pestana>('instalaciones')
  return (
    <>
      <div><button className="btn" onClick={volver}>← Inicio</button></div>
      <h1>Configuración</h1>
      <div className="fila" role="group" aria-label="Qué configurar">
        {PESTANAS.map(([id, nombre]) => (
          <button key={id} className="btn" aria-pressed={pestana === id} onClick={() => setPestana(id)}>{nombre}</button>
        ))}
      </div>
      {pestana === 'instalaciones' && <Instalaciones supabase={supabase} />}
      {pestana === 'contactos' && <Contactos supabase={supabase} />}
      {pestana === 'tipos' && <TiposDocumento supabase={supabase} />}
      {pestana === 'usuarios' && <Usuarios supabase={supabase} />}
      {pestana === 'edificio' && <FichaEdificio supabase={supabase} alRenombrar={alRenombrar} />}
    </>
  )
}
