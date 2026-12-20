-- Una instalación «Fuera de servicio» no avisa de sus revisiones (#116), igual que una que «no aplica».
--
-- Solo cambia el filtro de las revisiones. La revisión y su fecha no se tocan: al volver a poner la instalación
-- «Activa» o «Por confirmar», sus avisos vuelven solos.
--
-- Los documentos que caducan siguen avisando, sea cual sea el estado de sus instalaciones: un documento puede
-- ser de varias, o de todo el edificio.
--
-- El resto, como en 20261209000000_avisos_con_instalacion.sql: las mismas columnas en el mismo orden,
-- security_invoker y los mismos permisos.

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
  where i.estado not in ('no-aplica', 'fuera-de-servicio') and r.proxima < current_date + 90;
