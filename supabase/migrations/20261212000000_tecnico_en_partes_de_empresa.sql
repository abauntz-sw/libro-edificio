-- Un parte de una empresa tiene que decir qué técnico hizo el trabajo (issue #97).
--
-- Las empresas comparten código de acceso (#18): sin el nombre, no se sabe quién hizo el parte.
-- La aplicación ya lo pide, pero la regla va también aquí para que no dependa solo de ella.
--
-- Mira quién se conecta, no autor_rol. Los partes de ejemplo y los históricos (#81) se cargan sin usuario
-- y algunos llevan autor_rol 'tecnico' sin nombre de técnico: a ellos no les afecta.
--
-- Va en un disparador y no en un check, como la fecha (#94), para que el motivo se entienda:
-- la aplicación lo enseña tal cual.

create function interno.comprobar_tecnico_parte() returns trigger
language plpgsql set search_path = '' as $$
begin
  if interno.mi_perfil() = 'empresa' and coalesce(btrim(new.tecnico), '') = '' then
    raise exception 'Falta el nombre del técnico que ha hecho el trabajo. Escríbelo en el parte y vuelve a enviarlo.'
      using errcode = '23514';
  end if;
  return new;
end $$;

create trigger comprobar_tecnico_parte before insert on public.partes
for each row execute function interno.comprobar_tecnico_parte();
