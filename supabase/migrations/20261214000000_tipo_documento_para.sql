-- El tipo de documento que se llama así y, si no está, uno nuevo (issue #137).
--
-- Los documentos reales traerán tipos que no están en la lista. Hasta ahora había que crearlos antes
-- en Configuración, y su identificador era un UUID. Como el identificador va en el nombre del archivo
-- del repositorio (<fecha>_<tipo>_…), no se entendía.
--
-- tipo_documento_para('Memoria técnica') devuelve el identificador del tipo con ese nombre, común o del
-- edificio. Si no hay ninguno, lo crea para el edificio, con un identificador legible: memoria-tecnica.
-- La usarán la carga local y la pantalla Subir. Solo la puede usar la administración.

-- Deja un texto en minúsculas, sin tildes y solo con a-z, 0-9 y guiones.
-- Hace lo mismo que limpiar(), en functions/_compartido/nombres.ts: si cambia una, cambia la otra.
create function interno.limpiar(p_texto text) returns text
language sql immutable set search_path = '' as $$
  select btrim(
    regexp_replace(
      -- NFKD separa la letra de su tilde (á = a + ´), y lo primero que se quita son las tildes sueltas.
      lower(regexp_replace(normalize(p_texto, NFKD), '[̀-ͯ]', '', 'g')),
      '[^a-z0-9]+', '-', 'g'),
    '-')
$$;

create function public.tipo_documento_para(p_nombre text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  edificio uuid := interno.mi_edificio();
  -- Como se escribió, pero sin espacios de más. NFC junta la letra con su tilde, que un Mac puede mandar separadas.
  nombre_nuevo text := btrim(regexp_replace(normalize(p_nombre, NFC), '[\s ]+', ' ', 'g'));
  limpio text := interno.limpiar(p_nombre);
  encontrado text;
  raiz text;
  candidato text;
  numero integer := 1;
begin
  -- security definer salta la seguridad por filas, así que el permiso se comprueba aquí.
  if not interno.soy_admin(edificio) then
    raise exception 'Solo la administración puede crear tipos de documento' using errcode = '42501';
  end if;
  if coalesce(limpio, '') = '' then
    raise exception 'Escribe el nombre del tipo de documento.' using errcode = '22023';
  end if;
  if length(nombre_nuevo) > 100 then
    raise exception 'El nombre del tipo de documento es demasiado largo: 100 caracteres como mucho.' using errcode = '22023';
  end if;

  -- De uno en uno: dos personas a la vez con el mismo nombre no crean dos tipos.
  perform pg_advisory_xact_lock(hashtext('tipo_documento_para'));

  -- Primero los comunes. Entre los propios puede haber dos casi iguales, creados antes: siempre sale el mismo.
  select t.id into encontrado
  from public.tipos_documento t
  where (t.edificio_id is null or t.edificio_id = edificio) and interno.limpiar(t.nombre) = limpio
  order by t.edificio_id nulls first, t.id
  limit 1;
  if found then
    return encontrado;
  end if;

  -- 40 caracteres como mucho, sin partir una palabra: con más, la ruta del archivo podría no caber en Windows.
  raiz := case when length(limpio) <= 40 then limpio
               else left(regexp_replace(left(limpio, 41), '-[^-]*$', ''), 40) end;

  -- El identificador es único entre todos los edificios: si está ocupado, memoria-tecnica-2.
  candidato := raiz;
  while exists (select 1 from public.tipos_documento t where t.id = candidato) loop
    numero := numero + 1;
    candidato := raiz || '-' || numero;
  end loop;

  insert into public.tipos_documento (id, edificio_id, nombre) values (candidato, edificio, nombre_nuevo);
  return candidato;
end $$;

grant execute on function public.tipo_documento_para(text) to authenticated;
