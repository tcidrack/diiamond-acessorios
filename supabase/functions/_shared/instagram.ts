import { assinaturaMetaValida } from './meta.ts'

/**
 * Instagram Messaging (Graph API).
 * Padrão: "Instagram API com login do Instagram" -> https://graph.instagram.com
 * Se o app usar login pelo Facebook (Página), defina IG_API_BASE=https://graph.facebook.com/v23.0
 * e IG_ACCOUNT_ID=<id da Página>.
 */
const BASE = Deno.env.get('IG_API_BASE') || 'https://graph.instagram.com/v23.0'
const CONTA = Deno.env.get('IG_ACCOUNT_ID') || 'me'
const TOKEN = () => Deno.env.get('IG_ACCESS_TOKEN') || ''

async function chamar(caminho: string, init: RequestInit = {}) {
  const url = `${BASE}/${caminho}${caminho.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(TOKEN())}`
  const resp = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers || {}) } })
  const corpo = await resp.json().catch(() => ({}))
  if (!resp.ok) throw new Error(`Instagram ${resp.status}: ${corpo?.error?.message || 'erro desconhecido'}`)
  return corpo
}

/** Envia texto ao cliente. Só funciona até 24h depois da última mensagem dele (regra da Meta). */
export async function enviarTexto(destinatario: string, texto: string): Promise<string | null> {
  // o Instagram corta mensagens acima de 1000 caracteres
  const corpo = await chamar(`${CONTA}/messages`, {
    method: 'POST',
    body: JSON.stringify({ recipient: { id: destinatario }, message: { text: texto.slice(0, 1000) } }),
  })
  return corpo.message_id ?? null
}

export async function perfil(igsid: string): Promise<{ name?: string; username?: string }> {
  try {
    return await chamar(`${igsid}?fields=name,username`)
  } catch {
    return {}
  }
}

export interface MensagemIG {
  id: string
  message?: string
  created_time: string
  from: { id: string; username?: string }
}

export async function listarConversas(limite = 25): Promise<{ id: string; messages?: { data: MensagemIG[] } }[]> {
  const corpo = await chamar(`${CONTA}/conversations?platform=instagram&limit=${limite}&fields=messages.limit(40){id,message,created_time,from}`)
  return corpo.data || []
}

/** Confere a assinatura X-Hub-Signature-256 que a Meta manda no webhook. */
export function assinaturaValida(corpoBruto: string, cabecalho: string | null): Promise<boolean> {
  return assinaturaMetaValida(corpoBruto, cabecalho, Deno.env.get('IG_APP_SECRET'))
}
