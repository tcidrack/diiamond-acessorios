/**
 * WhatsApp Cloud API (oficial da Meta).
 * Segredos: WA_TOKEN (token permanente do usuário do sistema), WA_PHONE_ID (id do número),
 * WA_APP_SECRET (chave secreta do app, para conferir o webhook), WA_VERIFY_TOKEN (texto combinado no webhook).
 *
 * Custo zero: só mandamos mensagem até 24 h depois da última mensagem da cliente (janela de atendimento).
 */
import { encodeBase64 } from 'jsr:@std/encoding@1/base64'
import { assinaturaMetaValida } from './meta.ts'

const BASE = Deno.env.get('WA_API_BASE') || 'https://graph.facebook.com/v23.0'
const TOKEN = () => Deno.env.get('WA_TOKEN') || ''
const MAX_MIDIA = 10 * 1024 * 1024

/** Janela grátis da Meta: 24 h desde a última mensagem da cliente (com 10 min de folga). */
export const JANELA_MS = 24 * 3600_000 - 10 * 60_000
export const janelaAberta = (clienteUltimaEm: string | null | undefined) =>
  !!clienteUltimaEm && Date.now() - new Date(clienteUltimaEm).getTime() < JANELA_MS

/**
 * Chave para comparar telefones do Brasil: DDD + 8 últimos dígitos.
 * O WhatsApp às vezes manda o número sem o 9 (558599998888) e o pedido tem com 9 (85999998888).
 */
export function chaveTelefone(t: string | null | undefined): string {
  let d = String(t || '').replace(/\D/g, '')
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2)
  if (d.length < 10) return d
  return d.slice(0, 2) + d.slice(-8)
}

async function chamar(caminho: string, init: RequestInit = {}) {
  const resp = await fetch(`${BASE}/${caminho}`, {
    ...init,
    headers: { Authorization: `Bearer ${TOKEN()}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  })
  const corpo = await resp.json().catch(() => ({}))
  if (!resp.ok) throw new Error(`WhatsApp ${resp.status}: ${corpo?.error?.error_data?.details || corpo?.error?.message || 'erro desconhecido'}`)
  return corpo
}

/** Envia texto para o número (como veio da Meta, ex.: 5585999998888). Devolve o id da mensagem. */
export async function enviarTextoWa(para: string, texto: string): Promise<string | null> {
  const corpo = await chamar(`${Deno.env.get('WA_PHONE_ID')}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: para,
      type: 'text',
      text: { body: texto.slice(0, 4000), preview_url: true },
    }),
  })
  return corpo.messages?.[0]?.id ?? null
}

/**
 * Envia um modelo (template) aprovado no WhatsApp Manager. Serve fora da janela de 24 h
 * (ex.: aviso de pedido para a dona). `params` preenche {{1}}, {{2}}… do corpo.
 */
export async function enviarTemplateWa(para: string, nome: string, idioma: string, params: string[]): Promise<string | null> {
  const corpo = await chamar(`${Deno.env.get('WA_PHONE_ID')}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: para,
      type: 'template',
      template: {
        name: nome,
        language: { code: idioma },
        components: params.length
          ? [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: String(p || '-').replace(/\s+/g, ' ').slice(0, 900) })) }]
          : [],
      },
    }),
  })
  return corpo.messages?.[0]?.id ?? null
}

/** Baixa um áudio/arquivo mandado pela cliente (para o Gemini ouvir). */
export async function baixarMidiaWa(id: string): Promise<{ data: string; mimeType: string }> {
  const info = await chamar(id)
  if (!info.url) throw new Error('mídia sem endereço')
  if (Number(info.file_size) > MAX_MIDIA) throw new Error('arquivo grande demais')
  const resp = await fetch(info.url, { headers: { Authorization: `Bearer ${TOKEN()}` } })
  if (!resp.ok) throw new Error(`não consegui baixar a mídia (${resp.status})`)
  const bytes = new Uint8Array(await resp.arrayBuffer())
  if (bytes.byteLength > MAX_MIDIA) throw new Error('arquivo grande demais')
  return { data: encodeBase64(bytes), mimeType: String(info.mime_type || 'audio/ogg').split(';')[0] }
}

export function assinaturaValidaWa(corpoBruto: string, cabecalho: string | null) {
  // o WhatsApp pode estar no mesmo app da Meta que o Instagram: aceita a chave de qualquer um dos dois
  const segredo = Deno.env.get('WA_APP_SECRET') || Deno.env.get('IG_APP_SECRET')
  return assinaturaMetaValida(corpoBruto, cabecalho, segredo)
}
