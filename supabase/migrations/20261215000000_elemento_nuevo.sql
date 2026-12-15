-- Un tipo de parte nuevo, «Elemento nuevo», para lo que se instala (issue #150).
--
-- Hasta ahora había que registrarlo como reparación, y no se distinguía de un arreglo.
-- Lo registran la administración y las empresas. La guarda, no: sus partes son comprobaciones e incidencias.
-- El parte queda como registro. No da de alta un equipo ni una instalación.

alter table public.partes drop constraint partes_tipo_check;
alter table public.partes add constraint partes_tipo_check
  check (tipo in ('preventivo', 'correctivo', 'inspeccion', 'urgencia', 'comprobacion', 'incidencia', 'elemento-nuevo'));

-- La misma función del esquema inicial, con el tipo nuevo para las empresas. La administración ya puede con todos.
create or replace function interno.puedo_registrar_parte(
  p_edificio uuid, p_instalacion uuid, p_tipo text, p_revision uuid
) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_edificio = interno.mi_edificio()
    and interno.veo_instalacion(p_instalacion)
    and case interno.mi_perfil()
      when 'admin' then true
      when 'guarda' then p_tipo in ('comprobacion', 'incidencia')
      when 'empresa' then p_tipo in ('preventivo', 'correctivo', 'inspeccion', 'urgencia', 'elemento-nuevo')
      else false
    end
    and (
      p_revision is null
      or interno.mi_perfil() = 'admin'
      or exists (
        select 1 from public.revisiones r
        where r.id = p_revision and r.responsable_id = interno.mi_contacto()
      )
    )
$$;

-- La misma función de 20261116000000, con un cambio: en partes.csv, el tipo va sin guion, «elemento nuevo».
-- Ningún otro tipo lleva guion, así que las filas de antes salen iguales.
-- «create or replace» conserva los permisos: solo la clave de servicio.
create or replace function public.exportar_indice(p_edificio uuid)
returns table (archivo text, contenido text)
language sql stable security definer set search_path = '' as $$

  -- Los documentos de la papelera no salen: no forman parte del Libro.
  select 'indice/documentos.csv', interno.csv_archivo(
    'ruta;tipo;titulo;fecha;emisor;caduca;instalaciones;nombre_original;sha256',
    array(
      select interno.csv_fila(
        d.ruta, t.nombre, d.titulo, d.fecha::text, d.emisor, d.caduca::text,
        (select string_agg(i.nombre, ', ' order by i.nombre)
           from public.documento_instalaciones di
           join public.instalaciones i on i.id = di.instalacion_id
          where di.documento_id = d.id),
        d.nombre_original, d.sha256)
      from public.documentos d
      join public.tipos_documento t on t.id = d.tipo_id
      where d.edificio_id = p_edificio and d.eliminado_en is null
      order by d.fecha, d.ruta))

  union all
  select 'indice/instalaciones.csv', interno.csv_archivo(
    'nombre;tipo;estado;ubicacion;marca;modelo;numero_serie;ano_instalacion;empresa;notas',
    array(
      select interno.csv_fila(
        i.nombre, ti.nombre, i.estado, i.ubicacion, i.marca, i.modelo, i.numero_serie,
        i.ano_instalacion::text, c.nombre, i.notas)
      from public.instalaciones i
      join public.tipos_instalacion ti on ti.id = i.tipo_id
      left join public.contactos c on c.id = i.empresa_id
      where i.edificio_id = p_edificio
      order by i.nombre))

  union all
  select 'indice/revisiones.csv', interno.csv_archivo(
    'instalacion;descripcion;periodicidad_meses;responsable;ultima;proxima;verificado;fuente',
    array(
      select interno.csv_fila(
        i.nombre, r.descripcion, r.periodicidad_meses::text, c.nombre, r.ultima::text, r.proxima::text,
        case when r.verificado then 'si' else 'no' end, r.fuente)
      from public.revisiones r
      join public.instalaciones i on i.id = r.instalacion_id
      left join public.contactos c on c.id = r.responsable_id
      where r.edificio_id = p_edificio
      order by i.nombre, r.descripcion, r.id))

  -- La hora de recepción, en la hora de España, para que cuadre con la del refugio.
  union all
  select 'indice/partes.csv', interno.csv_archivo(
    'fecha;instalacion;tipo;autor;empresa;tecnico;descripcion;horas;materiales;revision;proxima_revision;certificado;firma;fotos;recibido_en',
    array(
      select interno.csv_fila(
        p.fecha::text, i.nombre, replace(p.tipo, '-', ' '), p.autor_rol, c.nombre, p.tecnico, p.descripcion, p.horas::text,
        array_to_string(p.materiales, ', '), r.descripcion, p.proxima_revision::text, d.ruta, p.firma_ruta,
        (select string_agg(f.ruta, ', ' order by f.ruta) from public.parte_fotos f where f.parte_id = p.id),
        to_char(p.recibido_en at time zone 'Europe/Madrid', 'YYYY-MM-DD HH24:MI'))
      from public.partes p
      join public.instalaciones i on i.id = p.instalacion_id
      left join public.contactos c on c.id = p.empresa_id
      left join public.revisiones r on r.id = p.revision_id
      left join public.documentos d on d.id = p.certificado_id
      where p.edificio_id = p_edificio
      order by p.fecha, p.recibido_en, p.id))
$$;
