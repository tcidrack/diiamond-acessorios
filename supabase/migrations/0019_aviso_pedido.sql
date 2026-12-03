-- Aviso de PEDIDO NOVO para a dona, mesmo com o site fechado:
--   1) notificação no celular (Web Push no painel instalado na tela de início)
--   2) WhatsApp (modelo aprovado pela Meta) para os números da lista
-- Rode no SQL Editor do Supabase (pode rodar mais de uma vez).
-- Depois publique: supabase functions deploy aviso-pedido --no-verify-jwt

-- ---------------------------------------------------------------------
-- Aparelhos que ativaram a notificação no painel
-- ---------------------------------------------------------------------
create table if not exists push_inscricoes (
  id bigserial primary key,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  aparelho text,
  created_at timestamptz not null default now()
);
alter table push_inscricoes enable row level security;
drop policy if exists admin_all on push_inscricoes;
create policy admin_all on push_inscricoes for all to authenticated using (is_admin()) with check (is_admin());

-- ---------------------------------------------------------------------
-- Configuração (ia_config é só de admin; config_loja é pública)
-- ---------------------------------------------------------------------
alter table ia_config add column if not exists avisar_pedido_ativo boolean not null default true;
alter table ia_config add column if not exists telefones_aviso text[] not null default '{}';
alter table ia_config add column if not exists wa_template_pedido text not null default 'novo_pedido';

-- cada pedido avisa uma vez só
alter table pedidos add column if not exists aviso_enviado_em timestamptz;

-- ---------------------------------------------------------------------
-- Pedido criado → chama a função aviso-pedido (o pg_net só envia depois do commit)
-- ---------------------------------------------------------------------
create extension if not exists pg_net with schema extensions;

create or replace function avisar_pedido_novo() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_ativo boolean;
begin
  if new.origem = 'manual' then return new; end if;
  select avisar_pedido_ativo into v_ativo from ia_config where id = 1;
  if not coalesce(v_ativo, true) then return new; end if;
  perform net.http_post(
    url := 'https://wlafozuiyzrtsdniiaaw.supabase.co/functions/v1/aviso-pedido',
    body := jsonb_build_object('pedido_id', new.id),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
  return new;
exception when others then
  return new; -- o aviso nunca impede de criar o pedido
end $$;

drop trigger if exists trg_pedidos_aviso on pedidos;
create trigger trg_pedidos_aviso after insert on pedidos
  for each row execute function avisar_pedido_novo();
