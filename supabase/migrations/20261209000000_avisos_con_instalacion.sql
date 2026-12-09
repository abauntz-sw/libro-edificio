-- Cada aviso trae su instalación, para enseñarla en Inicio (#111).
--
-- Una revisión es de una sola instalación. Un documento puede ser de varias, o de todo el edificio. Por eso:
--   instalacion_id  la instalación de la revisión. En un documento, nulo.
--   instalacion     el nombre de la instalación de la revisión, o los de las instalaciones del documento,
--                   separados por comas. Nulo si el documento es de todo el edificio.
--
-- La vista sigue con security_invoker: los nombres salen con los permisos de quien consulta. Una empresa
-- solo ve el nombre de su instalación, aunque el documento sea también de otras.
--
-- Las columnas nuevas van al final. «create or replace view» solo deja añadirlas ahí, y así lo que ya
-- leía la vista sigue igual. Los permisos de la vista no cambian.

create or replace view public.avisos with (security_invoker = true) as
  select d.edificio_id, 'documento' as clase, d.id as referencia_id, d.titulo as titulo, d.caduca as fecha,
         case when d.caduca < current_date then 'vencido' else 'pronto' end as estado,
         null::uuid as instalacion_id,
         (select string_agg(i.nombre, ', ' order by i.nombre)
          from public.documento_instalaciones di
          join public.instalaciones i on i.id = di.instalacion_id
          where di.documento_id = d.id) as instalacion
  from public.documentos d
  where d.eliminado_en is null and d.caduca < current_date + 90
  union all
  select r.edificio_id, 'revision', r.id, r.descripcion, r.proxima,
         case when r.proxima < current_date then 'vencido' else 'pronto' end,
         r.instalacion_id, i.nombre
  from public.revisiones r
  join public.instalaciones i on i.id = r.instalacion_id
  where i.estado <> 'no-aplica' and r.proxima < current_date + 90;
