// Aviso de status do pedido no WhatsApp, enviado sozinho quando o status muda (gatilho da SQL 0016).
// Publicar SEM verificação de JWT (quem chama é o próprio banco):
//   supabase functions deploy whatsapp-status --no-verify-jwt
// É seguro chamar quantas vezes for: só envia o texto do status ATUAL do pedido, e uma vez só.
// Custo zero: só envia dentro das 24 h desde a última mensagem da cliente no WhatsApp da loja.
import { json } from '../_shared/cors.ts'
import { clienteServico } from '../_shared/supabase.ts'
import { chaveTelefone, enviarTextoWa, janelaAberta } from '../_shared/whatsapp.ts'

const SITE_PADRAO = 'https://diiamond-acessorios.vercel.app'

function montarTexto(modelo: string, pedido: any, site: string) {
  const link = `${site.replace(/\/$/, '')}/pedido/${pedido.codigo}?t=${pedido.token}`
  return modelo
    .replaceAll('{nome}', String(pedido.cliente_nome || '').trim().split(/\s+/)[0] || '')
    .replaceAll('{codigo}', pedido.codigo)
    .replaceAll('{link}', link)
    .trim()
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ erro: 'método não permitido' }, 405)
  const { pedido_id } = await req.json().catch(() => ({}))
  if (!Number.isInteger(Number(pedido_id))) return json({ erro: 'pedido_id inválido' }, 400)

  const db = clienteServico()
  const [{ data: pedido }, { data: ia }, { data: loja }] = await Promise.all([
    db.from('pedidos').select('*').eq('id', pedido_id).maybeSingle(),
    db.from('ia_config').select('whatsapp_status_ativo, msgs_status').eq('id', 1).single(),
    db.from('config_loja').select('url_loja').eq('id', 1).single(),
  ])
  if (!pedido) return json({ erro: 'pedido não encontrado' }, 404)
  if (!ia?.whatsapp_status_ativo) return json({ ok: true, ignorado: 'desligado' })
  const modelo = String(ia.msgs_status?.[pedido.status] || '').trim()
  if (!modelo) return json({ ok: true, ignorado: 'sem texto para este status' })
  if (pedido.wa_status_enviado === pedido.status) return json({ ok: true, ignorado: 'já avisado' })

  const marcarErro = async (erro: string) => {
    await db.from('pedidos').update({ wa_status_erro: erro }).eq('id', pedido.id)
    return json({ ok: true, enviado: false, motivo: erro })
  }

  // conversa da cliente no WhatsApp da loja (o número pode vir com ou sem o 9)
  const chave = chaveTelefone(pedido.cliente_telefone)
  if (chave.length < 10) return marcarErro('sem_telefone')
  const { data: candidatas } = await db.from('ig_conversas').select('*')
    .eq('canal', 'whatsapp').like('ig_user_id', `%${chave.slice(-8)}`).order('cliente_ultima_em', { ascending: false })
  const conversa = (candidatas || []).find((c: any) => chaveTelefone(c.ig_user_id) === chave)
  if (!conversa) return marcarErro('sem_conversa')
  if (!janelaAberta(conversa.cliente_ultima_em)) return marcarErro('fora_24h')

  // "reserva" o aviso antes de enviar: duas chamadas ao mesmo tempo não mandam duas mensagens
  const { data: reservado } = await db.from('pedidos')
    .update({ wa_status_enviado: pedido.status, wa_status_em: new Date().toISOString(), wa_status_erro: null })
    .eq('id', pedido.id).eq('status', pedido.status)
    .or(`wa_status_enviado.is.null,wa_status_enviado.neq.${pedido.status}`)
    .select('id')
  if (!reservado?.length) return json({ ok: true, ignorado: 'já avisado' })

  const texto = montarTexto(modelo, pedido, loja?.url_loja || SITE_PADRAO)
  try {
    const id = await enviarTextoWa(conversa.ig_user_id, texto)
    await db.from('ig_mensagens').insert({
      conversa_id: conversa.id, ig_mid: id, autor: 'bot', texto,
      meta: { origem: 'status', pedido: pedido.codigo, status: pedido.status },
    })
    await db.from('ig_conversas').update({ ultima_mensagem: texto, ultima_em: new Date().toISOString() }).eq('id', conversa.id)
    return json({ ok: true, enviado: true })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('whatsapp-status:', msg)
    await db.from('pedidos').update({ wa_status_enviado: pedido.wa_status_enviado, wa_status_em: pedido.wa_status_em, wa_status_erro: msg.slice(0, 300) }).eq('id', pedido.id)
    return json({ ok: false, erro: msg }, 502)
  }
})
