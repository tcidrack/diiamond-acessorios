-- Agente também no WhatsApp (API oficial da Meta) + status do pedido enviado sozinho no WhatsApp.
-- Rode no SQL Editor do Supabase (pode rodar mais de uma vez).

-- ---------------------------------------------------------------------
-- Conversas: a mesma tabela do Direct passa a guardar os dois canais
-- (no WhatsApp, ig_user_id = telefone com DDI, ex.: 5585999998888)
-- ---------------------------------------------------------------------
alter table ig_conversas add column if not exists canal text not null default 'instagram';
alter table ig_conversas drop constraint if exists ig_conversas_canal_check;
alter table ig_conversas add constraint ig_conversas_canal_check check (canal in ('instagram', 'whatsapp'));
-- última mensagem DA CLIENTE: a Meta só deixa mandar mensagem grátis até 24 h depois dela
alter table ig_conversas add column if not exists cliente_ultima_em timestamptz;
alter table ig_conversas drop constraint if exists ig_conversas_ig_user_id_key;
alter table ig_conversas drop constraint if exists ig_conversas_canal_usuario_key;
alter table ig_conversas add constraint ig_conversas_canal_usuario_key unique (canal, ig_user_id);
create index if not exists idx_ig_conversas_canal on ig_conversas(canal, ultima_em desc);

-- ---------------------------------------------------------------------
-- Configuração do WhatsApp
-- ---------------------------------------------------------------------
alter table ia_config add column if not exists whatsapp_ativo boolean not null default false;
alter table ia_config add column if not exists whatsapp_status_ativo boolean not null default false;
-- modo teste no WhatsApp: só responde estes telefones (com DDD)
alter table ia_config add column if not exists telefones_teste text[] not null default '{}';
alter table ia_config add column if not exists msgs_status jsonb not null default jsonb_build_object(
  'confirmado',   'Oi {nome}! Recebemos o pagamento do seu pedido {codigo} 💖 Já vamos separar tudo! Acompanhe por aqui: {link}',
  'separando',    'Oi {nome}! Seu pedido {codigo} já está sendo preparado ✨ Acompanhe por aqui: {link}',
  'pronto',       'Oi {nome}! Seu pedido {codigo} está pronto 💎 Acompanhe por aqui: {link}',
  'saiu_entrega', 'Oi {nome}! Seu pedido {codigo} saiu para entrega 🛵💖 Acompanhe por aqui: {link}',
  'concluido',    'Oi {nome}! Obrigada pela compra 💖 Esperamos que ame suas peças! Se puder, marca a gente no Instagram ✨',
  'cancelado',    'Oi {nome}! Seu pedido {codigo} foi cancelado. Qualquer dúvida é só chamar 💖'
);

-- ---------------------------------------------------------------------
-- Pedido: registro do aviso de status no WhatsApp
-- ---------------------------------------------------------------------
alter table pedidos add column if not exists wa_status_enviado text;   -- status que já foi avisado
alter table pedidos add column if not exists wa_status_em timestamptz;
alter table pedidos add column if not exists wa_status_erro text;      -- ex.: 'fora_24h', 'sem_conversa'

-- ---------------------------------------------------------------------
-- Status mudou → chama a função whatsapp-status (ela confere tudo e envia uma vez só)
-- Vale para o painel, Pix informado pela cliente e cartão pago (InfinitePay).
-- ---------------------------------------------------------------------
create extension if not exists pg_net with schema extensions;

create or replace function avisar_status_whatsapp() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_ativo boolean;
  v_msgs jsonb;
begin
  if new.status is not distinct from old.status then return new; end if;
  select whatsapp_status_ativo, msgs_status into v_ativo, v_msgs from ia_config where id = 1;
  if not coalesce(v_ativo, false) or coalesce(v_msgs->>new.status, '') = '' then return new; end if;
  perform net.http_post(
    url := 'https://wlafozuiyzrtsdniiaaw.supabase.co/functions/v1/whatsapp-status',
    body := jsonb_build_object('pedido_id', new.id),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
  return new;
exception when others then
  return new; -- o aviso nunca impede de mudar o status
end $$;

drop trigger if exists trg_pedidos_whatsapp on pedidos;
create trigger trg_pedidos_whatsapp after update of status on pedidos
  for each row execute function avisar_status_whatsapp();
