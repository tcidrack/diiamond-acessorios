-- Venda feita fora do site (ex.: fechada pelo WhatsApp) registrada pelo painel.
-- Vira um pedido com status "concluido": entra em "Vendas no mês" e "Pedidos hoje" do dashboard.
-- Rode no SQL Editor do Supabase (pode rodar mais de uma vez).

-- ---------------------------------------------------------------------
-- Origem do pedido: 'site' (loja) ou 'manual' (venda registrada no painel)
-- ---------------------------------------------------------------------
alter table pedidos add column if not exists origem text not null default 'site';
alter table pedidos drop constraint if exists pedidos_origem_check;
alter table pedidos add constraint pedidos_origem_check check (origem in ('site', 'manual'));

-- ---------------------------------------------------------------------
-- Aviso de WhatsApp: venda manual nunca avisa (não tem cliente no site)
-- ---------------------------------------------------------------------
create or replace function avisar_status_whatsapp() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_ativo boolean;
  v_msgs jsonb;
begin
  if new.status is not distinct from old.status then return new; end if;
  if new.origem = 'manual' then return new; end if;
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

-- ---------------------------------------------------------------------
-- Registrar venda (só admin). p = { produto_id, quantidade, valor, forma_pagamento,
--   cliente_nome?, cliente_telefone?, observacao? }
-- "valor" é o total cobrado (já com o desconto combinado). A diferença para o preço
-- de tabela vira "desconto" no pedido. Se o produto controla estoque, desconta.
-- ---------------------------------------------------------------------
create or replace function registrar_venda_manual(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  prod produtos;
  v_qtd int := coalesce(nullif(p->>'quantidade', '')::int, 1);
  v_valor numeric := round((p->>'valor')::numeric, 2);
  v_pag text := coalesce(nullif(p->>'forma_pagamento', ''), 'pix');
  v_tabela numeric;
  v_desconto numeric;
  v_img text;
  v_pedido pedidos;
begin
  if not is_admin() then raise exception 'Sem permissão para registrar vendas.'; end if;

  select * into prod from produtos where id = (p->>'produto_id')::bigint for update;
  if not found then raise exception 'Produto não encontrado.'; end if;
  if v_qtd < 1 or v_qtd > 50 then raise exception 'Quantidade inválida.'; end if;
  if v_valor is null or v_valor <= 0 then raise exception 'Informe o valor da venda.'; end if;
  if v_pag not in ('pix', 'dinheiro', 'cartao') then raise exception 'Escolha a forma de pagamento.'; end if;
  if prod.estoque is not null and prod.estoque < v_qtd then
    raise exception 'Estoque insuficiente de "%" (restam %).', prod.nome, prod.estoque; end if;

  v_tabela := (case when prod.preco_promocional is not null and prod.preco_promocional < prod.preco
                    then prod.preco_promocional else prod.preco end) * v_qtd;
  v_desconto := greatest(v_tabela - v_valor, 0);
  select url into v_img from produto_imagens where produto_id = prod.id order by ordem, id limit 1;

  insert into pedidos (cliente_nome, cliente_telefone, tipo_entrega, observacao, forma_pagamento,
    subtotal, desconto, taxa_entrega, total, status, origem)
  values (
    left(coalesce(nullif(trim(p->>'cliente_nome'), ''), 'Venda avulsa'), 80),
    regexp_replace(coalesce(p->>'cliente_telefone', ''), '\D', '', 'g'),
    'retirada',
    left(trim(coalesce(p->>'observacao', '')), 500),
    v_pag,
    v_valor + v_desconto, v_desconto, 0, v_valor, 'concluido', 'manual')
  returning * into v_pedido;

  insert into pedido_itens (pedido_id, produto_id, nome, imagem_url, preco_unitario, quantidade, subtotal)
  values (v_pedido.id, prod.id, prod.nome, v_img, round(v_valor / v_qtd, 2), v_qtd, v_valor);

  if prod.estoque is not null then
    update produtos set estoque = estoque - v_qtd where id = prod.id;
  end if;

  return jsonb_build_object(
    'codigo', v_pedido.codigo,
    'total', v_pedido.total,
    'estoque', case when prod.estoque is null then null else prod.estoque - v_qtd end
  );
end $$;

grant execute on function registrar_venda_manual(jsonb) to authenticated;
