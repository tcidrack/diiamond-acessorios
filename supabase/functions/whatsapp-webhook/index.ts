// Webhook do WhatsApp (Cloud API oficial): recebe cada mensagem, guarda no banco e (se ligado) responde com
// as respostas prontas / IA — o mesmo "cérebro" do Direct do Instagram.
// Publicar SEM verificação de JWT (a Meta não manda token do Supabase):
//   supabase functions deploy whatsapp-webhook --no-verify-jwt
import { clienteServico } from '../_shared/supabase.ts'
import { decidirResposta, type MensagemConversa } from '../_shared/agente.ts'
import { dentroDoHorario } from '../_shared/meta.ts'
import { assinaturaValidaWa, baixarMidiaWa, chaveTelefone, enviarTextoWa } from '../_shared/whatsapp.ts'

const ESPERA_MS = 6000 // a cliente costuma mandar 2-3 mensagens seguidas: espera e responde tudo junto
const TEXTO_AUDIO = '🎤 áudio' // trocado pela transcrição depois que a IA ouve

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))
type Db = ReturnType<typeof clienteServico>

async function conversaDe(db: Db, telefone: string, nome: string | null) {
  const { data: existente } = await db.from('ig_conversas').select('*').eq('canal', 'whatsapp').eq('ig_user_id', telefone).maybeSingle()
  if (existente) {
    if (nome && !existente.nome) await db.from('ig_conversas').update({ nome }).eq('id', existente.id)
    return existente
  }
  const { data } = await db.from('ig_conversas')
    .upsert({ canal: 'whatsapp', ig_user_id: telefone, nome }, { onConflict: 'canal,ig_user_id' })
    .select().single()
  return data
}

/** Texto para guardar/mostrar de cada tipo de mensagem do WhatsApp. */
function textoDaMensagem(msg: any): string {
  switch (msg.type) {
    case 'text': return msg.text?.body || ''
    case 'audio': return TEXTO_AUDIO
    case 'button': return msg.button?.text || ''
    case 'interactive': return msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || ''
    case 'image': return msg.image?.caption ? `[foto] ${msg.image.caption}` : '[foto]'
    case 'video': return msg.video?.caption ? `[vídeo] ${msg.video.caption}` : '[vídeo]'
    case 'document': return `[arquivo] ${msg.document?.filename || ''}`.trim()
    case 'sticker': return '[figurinha]'
    case 'location': return '[localização]'
    case 'reaction': return msg.reaction?.emoji || ''
    default: return `[${msg.type || 'mensagem'}]`
  }
}

async function processarMensagem(msg: any, contatos: any[]) {
  if (!msg?.from || !msg.id || msg.type === 'reaction' || msg.type === 'unsupported') return
  const db = clienteServico()
  const telefone = String(msg.from)
  const nome = contatos.find((c) => c.wa_id === telefone)?.profile?.name || null
  const conversa = await conversaDe(db, telefone, nome)
  if (!conversa) return

  const texto = textoDaMensagem(msg)
  const agora = new Date().toISOString()
  const anexos = msg.type === 'audio' ? [{ type: 'audio', media_id: msg.audio?.id, mime: msg.audio?.mime_type }] : []

  // o índice único de ig_mid ignora reentregas da Meta
  const { data: inserida, error } = await db.from('ig_mensagens')
    .insert({ conversa_id: conversa.id, ig_mid: msg.id, autor: 'cliente', texto, meta: anexos.length || msg.context ? { anexos, reply_to: msg.context || null } : null })
    .select('id').single()
  if (error || !inserida) return
  await db.from('ig_conversas').update({ ultima_mensagem: texto, ultima_em: agora, cliente_ultima_em: agora }).eq('id', conversa.id)

  const { data: ia } = await db.from('ia_config').select('*').eq('id', 1).single()
  if (!ia?.ativo || !ia?.whatsapp_ativo || !dentroDoHorario(ia.horario_inicio, ia.horario_fim)) return

  // modo teste: só responde os telefones liberados (a mensagem dos outros fica salva no painel)
  if (ia.modo_teste) {
    const liberados = (ia.telefones_teste || []).map(chaveTelefone)
    if (!liberados.includes(chaveTelefone(telefone))) return
  }

  // a dona assumiu: só volta para o bot depois da pausa
  if (conversa.modo === 'dona') {
    if (conversa.pausado_ate && new Date(conversa.pausado_ate) > new Date()) return
    if (conversa.precisa_dona) return
    await db.from('ig_conversas').update({ modo: 'bot', pausado_ate: null }).eq('id', conversa.id)
  }

  await espera(ESPERA_MS)
  // chegou mensagem mais nova? a execução dela responde por todas
  const { data: maisNova } = await db.from('ig_mensagens').select('id')
    .eq('conversa_id', conversa.id).eq('autor', 'cliente').gt('id', inserida.id).limit(1)
  if (maisNova?.length) return
  const { data: atual } = await db.from('ig_conversas').select('modo').eq('id', conversa.id).single()
  if (atual?.modo !== 'bot') return

  const { data: linhas } = await db.from('ig_mensagens').select('id, autor, texto, meta')
    .eq('conversa_id', conversa.id).order('created_at', { ascending: false }).limit(24)
  const historico = (linhas || []).reverse()

  // áudios ainda não transcritos: baixa do WhatsApp (precisa do token) e manda o arquivo para o Gemini
  const conversaIA: MensagemConversa[] = []
  for (const m of historico as any[]) {
    const audio = m.autor === 'cliente' && m.texto === TEXTO_AUDIO ? m.meta?.anexos?.find((a: any) => a.type === 'audio' && a.media_id) : null
    let midia = null
    if (audio) midia = await baixarMidiaWa(audio.media_id).catch((e) => (console.error('áudio:', e), null))
    conversaIA.push({ autor: m.autor, texto: m.texto, audio: midia })
  }
  const decisao = await decidirResposta(db, conversaIA, 'whatsapp')

  if (decisao.transcricao) {
    const ultimoAudio = [...historico].reverse().find((m: any) => m.autor === 'cliente' && m.texto === TEXTO_AUDIO)
    if (ultimoAudio) await db.from('ig_mensagens').update({ texto: `🎤 ${decisao.transcricao}` }).eq('id', ultimoAudio.id)
  }

  try {
    const id = await enviarTextoWa(telefone, decisao.resposta)
    await db.from('ig_mensagens').insert({
      conversa_id: conversa.id, ig_mid: id, autor: 'bot', texto: decisao.resposta,
      meta: { acao: decisao.acao, motivo: decisao.motivo, origem: decisao.origem },
    })
  } catch (e) {
    console.error('Falha ao enviar resposta:', e)
    decisao.acao = 'passar_para_dona'
    decisao.motivo = `Não consegui enviar a resposta: ${e instanceof Error ? e.message : e}`
  }

  await db.from('ig_conversas').update({
    ultima_mensagem: decisao.resposta,
    ultima_em: new Date().toISOString(),
    ...(decisao.acao === 'passar_para_dona' ? { modo: 'dona', precisa_dona: true, pausado_ate: null } : {}),
  }).eq('id', conversa.id)
}

Deno.serve(async (req) => {
  const url = new URL(req.url)

  // verificação do webhook no painel da Meta
  if (req.method === 'GET') {
    const ok = url.searchParams.get('hub.mode') === 'subscribe' &&
      !!Deno.env.get('WA_VERIFY_TOKEN') && url.searchParams.get('hub.verify_token') === Deno.env.get('WA_VERIFY_TOKEN')
    return ok ? new Response(url.searchParams.get('hub.challenge')) : new Response('forbidden', { status: 403 })
  }
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 })

  const corpo = await req.text()
  if (!(await assinaturaValidaWa(corpo, req.headers.get('x-hub-signature-256')))) {
    return new Response('assinatura inválida', { status: 401 })
  }

  const dados = JSON.parse(corpo)
  // só mensagens novas da cliente; avisos de "entregue/lida" (statuses) são ignorados
  const tarefas: Promise<unknown>[] = []
  for (const entrada of dados.entry || []) {
    for (const mudanca of entrada.changes || []) {
      if (mudanca.field !== 'messages') continue
      const v = mudanca.value || {}
      for (const msg of v.messages || []) tarefas.push(processarMensagem(msg, v.contacts || []).catch((e) => console.error('mensagem:', e)))
    }
  }
  // responde 200 na hora (a Meta reenvia se demorar) e processa em segundo plano
  const trabalho = Promise.all(tarefas)
  // @ts-ignore EdgeRuntime existe no Supabase
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(trabalho)
  else await trabalho
  return new Response('EVENT_RECEIVED')
})
