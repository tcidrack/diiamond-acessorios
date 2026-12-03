/** Confere a assinatura X-Hub-Signature-256 que a Meta (Instagram e WhatsApp) manda no webhook. */
export async function assinaturaMetaValida(corpoBruto: string, cabecalho: string | null, segredo: string | undefined): Promise<boolean> {
  if (!segredo || !cabecalho?.startsWith('sha256=')) return false
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const assinatura = await crypto.subtle.sign('HMAC', chave, new TextEncoder().encode(corpoBruto))
  const esperado = Array.from(new Uint8Array(assinatura)).map((b) => b.toString(16).padStart(2, '0')).join('')
  const recebido = cabecalho.slice(7)
  if (recebido.length !== esperado.length) return false
  let diferenca = 0
  for (let i = 0; i < esperado.length; i++) diferenca |= esperado.charCodeAt(i) ^ recebido.charCodeAt(i)
  return diferenca === 0
}

/** Hora de agora está dentro da faixa (aceita faixa que vira a meia-noite). Sem faixa = sempre. */
export function dentroDoHorario(inicio: string | null, fim: string | null): boolean {
  if (!inicio || !fim) return true
  const agora = new Date().toLocaleTimeString('en-GB', { timeZone: 'America/Sao_Paulo', hour12: false }).slice(0, 5)
  const [i, f] = [inicio.slice(0, 5), fim.slice(0, 5)]
  return i <= f ? agora >= i && agora < f : agora >= i || agora < f
}
