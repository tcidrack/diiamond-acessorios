// Aviso de PEDIDO NOVO para a dona: notificação no celular (Web Push) + WhatsApp (modelo aprovado).
// Quem chama é o próprio banco (gatilho da SQL 0019), então publicar SEM verificação de JWT:
//   supabase functions deploy aviso-pedido --no-verify-jwt
// Segredos: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:...) e os do WhatsApp (WA_TOKEN, WA_PHONE_ID).
//
// Corpo aceito:
//   { pedido_id }      → avisa o pedido (uma vez só: chamar de novo não repete)
//   { acao: 'chave' }  → devolve a chave pública VAPID (o painel usa para ativar a notificação)
//   { acao: 'teste' }  → só admin logado: manda um aviso de teste para todos os canais
import webpush from 'npm:web-push@3.6.7'
import { corsHeaders, json } from '../_shared/cors.ts'
import { clienteServico, exigirAdmin } from '../_shared/supabase.ts'
import { chaveTelefone, enviarTemplateWa } from '../_shared/whatsapp.ts'

const SITE_PADRAO = 'https://diiamond-acessorios.vercel.app'
const PAGAMENTO: Record<string, string> = {
  pix: 'Pix', dinheiro: 'Dinheiro', cartao_online: 'Cartão online', cartao: 'Cartão na maquininha',
}

type Aviso = { titulo: string; corpo: string; url: string; params: string[] }

const brl = (v: unknown) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

function montarAviso(p: any, site: string): Aviso {
  const nome = String(p.cliente_nome || 'Cliente').trim()
  const tipo = p.tipo_entrega === 'entrega' ? `Entrega${p.bairro_nome ? ` (${p.bairro_nome})` : ''}` : 'Retirada'
  const pagamento = PAGAMENTO[p.forma_pagamento] || p.forma_pagamento || ''
  return {
    titulo: `Novo pedido ${p.codigo} 💎`,
    corpo: `${nome} · ${brl(p.total)} · ${tipo} · ${pagamento}`,
    url: `/admin/pedidos/${p.id}`,
    // modelo do WhatsApp: {{1}} código, {{2}} cliente, {{3}} total, {{4}} entrega/retirada e pagamento, {{5}} link
    params: [p.codigo, nome, brl(p.total), `${tipo} · ${pagamento}`, `${site.replace(/\/$/, '')}/admin/pedidos/${p.id}`],
  }
}

/** Número como a Meta espera: 55 + DDD + número. */
function numeroWa(t: string) {
  const d = String(t || '').replace(/\D/g, '')
  return d.length === 10 || d.length === 11 ? `55${d}` : d
}

async function enviarPush(db: ReturnType<typeof clienteServico>, aviso: Aviso) {
  const pub = Deno.env.get('VAPID_PUBLIC_KEY')
  const priv = Deno.env.get('VAPID_PRIVATE_KEY')
  if (!pub || !priv) return { enviados: 0, erro: 'VAPID não configurado' }
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') || 'mailto:contato@example.com', pub, priv)

  const { data: inscricoes } = await db.from('push_inscricoes').select('*')
  const payload = JSON.stringify({ titulo: aviso.titulo, corpo: aviso.corpo, url: aviso.url })
  let enviados = 0
  const erros: string[] = []
  await Promise.all((inscricoes || []).map(async (i: any) => {
    try {
      await webpush.sendNotification(
        { endpoint: i.endpoint, keys: { p256dh: i.p256dh, auth: i.auth } },
        payload,
        { TTL: 60 * 60 * 24, urgency: 'high' },
      )
      enviados++
    } catch (e: any) {
      // 404/410: o aparelho desativou ou desinstalou → tira da lista
      if (e?.statusCode === 404 || e?.statusCode === 410) await db.from('push_inscricoes').delete().eq('id', i.id)
      else erros.push(`${e?.statusCode || ''} ${e?.body || e?.message || e}`.trim())
    }
  }))
  if (erros.length) console.error('aviso-pedido push:', erros)
  return { enviados, aparelhos: inscricoes?.length || 0, erros }
}

async function enviarWhatsapp(db: ReturnType<typeof clienteServico>, aviso: Aviso) {
  const [{ data: ia }, { data: loja }] = await Promise.all([
    db.from('ia_config').select('telefones_aviso, wa_template_pedido').eq('id', 1).single(),
    db.from('config_loja').select('whatsapp').eq('id', 1).single(),
  ])
  if (!Deno.env.get('WA_TOKEN') || !Deno.env.get('WA_PHONE_ID')) return { enviados: 0, erro: 'WhatsApp não configurado' }
  const template = String(ia?.wa_template_pedido || '').trim()
  if (!template) return { enviados: 0, erro: 'sem modelo' }
  const daLoja = chaveTelefone(loja?.whatsapp)
  // o número da loja não consegue mandar mensagem para ele mesmo: pula
  const numeros = [...new Set((ia?.telefones_aviso || []).map(numeroWa).filter((n: string) => n.length >= 12))]
    .filter((n) => chaveTelefone(n) !== daLoja)
  let enviados = 0
  const erros: string[] = []
  for (const n of numeros) {
    try {
      await enviarTemplateWa(n, template, 'pt_BR', aviso.params)
      enviados++
    } catch (e) {
      erros.push(`${n.slice(-4)}: ${e instanceof Error ? e.message : e}`)
    }
  }
  if (erros.length) console.error('aviso-pedido whatsapp:', erros)
  return { enviados, numeros: numeros.length, erros }
}

async function avisar(db: ReturnType<typeof clienteServico>, aviso: Aviso) {
  // cada canal é independente: se um falhar, o outro segue
  const [push, whatsapp] = await Promise.all([
    enviarPush(db, aviso).catch((e) => ({ enviados: 0, erro: String(e?.message || e) })),
    enviarWhatsapp(db, aviso).catch((e) => ({ enviados: 0, erro: String(e?.message || e) })),
  ])
  return { push, whatsapp }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ erro: 'método não permitido' }, 405)
  const corpo = await req.json().catch(() => ({}))
  const db = clienteServico()

  if (corpo.acao === 'chave') return json({ chave: Deno.env.get('VAPID_PUBLIC_KEY') || null })

  if (corpo.acao === 'teste') {
    if (!(await exigirAdmin(req))) return json({ erro: 'só para quem está logado no painel' }, 401)
    const { data: loja } = await db.from('config_loja').select('url_loja').eq('id', 1).single()
    const aviso = montarAviso(
      { id: 0, codigo: 'TESTE', cliente_nome: 'Cliente de teste', total: 99.9, tipo_entrega: 'retirada', forma_pagamento: 'pix' },
      loja?.url_loja || SITE_PADRAO,
    )
    aviso.url = '/admin/pedidos'
    aviso.params[4] = `${(loja?.url_loja || SITE_PADRAO).replace(/\/$/, '')}/admin/pedidos`
    return json({ ok: true, ...(await avisar(db, aviso)) })
  }

  const pedidoId = Number(corpo.pedido_id)
  if (!Number.isInteger(pedidoId)) return json({ erro: 'pedido_id inválido' }, 400)

  // "reserva" o aviso: chamadas repetidas não mandam de novo
  const { data: reservado } = await db.from('pedidos')
    .update({ aviso_enviado_em: new Date().toISOString() })
    .eq('id', pedidoId).is('aviso_enviado_em', null).neq('origem', 'manual')
    .select('*')
  const pedido = reservado?.[0]
  if (!pedido) return json({ ok: true, ignorado: 'já avisado ou não encontrado' })

  const { data: loja } = await db.from('config_loja').select('url_loja').eq('id', 1).single()
  const resultado = await avisar(db, montarAviso(pedido, loja?.url_loja || SITE_PADRAO))
  return json({ ok: true, ...resultado })
})
