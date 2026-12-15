-- Solo la administración dice de qué empresa es un parte (issue #151).
--
-- La administración también registra trabajos de una empresa: los del mantenedor que entra con ese perfil,
-- o los que llegan en un informe en papel. Para que consten como de esa empresa, el parte lleva empresa_id.
--
-- Hasta ahora la política no miraba empresa_id: cualquiera que registrase un parte podía mandar una.
--
-- - La administración pone la que quiera, o ninguna. No tiene que ser la de la instalación. La clave ajena
--   ya comprueba que sea un contacto de su edificio.
-- - A una empresa se le sigue poniendo la suya en completar_parte, que va antes que esta política.
--   Aquí se comprueba otra vez, para no depender solo del disparador.
-- - La guarda, vacía. Tampoco puede poner su propia ficha de contacto, que no es una empresa.
--
-- Los partes históricos (#81) se cargan sin usuario y sin pasar por esta política: no les afecta.

drop policy crear on public.partes;
create policy crear on public.partes for insert to authenticated
  with check (
    interno.puedo_registrar_parte(edificio_id, instalacion_id, tipo, revision_id)
    and case interno.mi_perfil()
      when 'admin' then true
      when 'empresa' then empresa_id = interno.mi_contacto()
      else empresa_id is null
    end
  );
