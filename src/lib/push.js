/**
 * Notificação no celular (Web Push), como as do Instagram e do WhatsApp:
 * chega mesmo com o painel fechado. No iPhone só funciona com o painel
 * instalado na tela de início (Safari → Compartilhar → Adicionar à Tela de Início, iOS 16.4+).
 */
import { api } from './api.js'

export const ehIphone = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export const instalado = () =>
  window.navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches

export const pushSuportado = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** iPhone no Safari comum: precisa instalar antes de ativar. */
export const precisaInstalar = () => ehIphone() && !instalado()

let chaveCache = null
/** Busca a chave pública antes do clique (o iPhone exige que a permissão saia direto do toque). */
export async function carregarChave() {
  if (chaveCache) return chaveCache
  const { chave } = await api.funcao('aviso-pedido', { acao: 'chave' })
  if (!chave) throw new Error('Notificação ainda não configurada no servidor (VAPID).')
  chaveCache = chave
  return chave
}

function base64ParaBytes(b64) {
  const s = (b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
}

export async function registrarSW() {
  if (!('serviceWorker' in navigator)) return null
  try {
    return await navigator.serviceWorker.register('/sw.js')
  } catch {
    return null
  }
}

/** Este aparelho já recebe as notificações? */
export async function pushAtivo() {
  if (!pushSuportado() || Notification.permission !== 'granted') return false
  const reg = await navigator.serviceWorker.getRegistration()
  return !!(await reg?.pushManager.getSubscription())
}

/** Chamar logo depois que a permissão foi concedida (dentro do clique). */
export async function ativarPush() {
  if (!pushSuportado()) throw new Error('Este navegador não recebe notificações.')
  if (Notification.permission !== 'granted') throw new Error('Permita as notificações para o painel nos ajustes do celular.')
  const chave = await carregarChave()
  const reg = (await navigator.serviceWorker.getRegistration()) || (await registrarSW())
  if (!reg) throw new Error('Não consegui preparar as notificações neste aparelho.')
  await navigator.serviceWorker.ready
  let inscricao = await reg.pushManager.getSubscription()
  if (!inscricao) inscricao = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64ParaBytes(chave) })
  const j = inscricao.toJSON()
  await api.salvarPushInscricao({
    endpoint: j.endpoint,
    p256dh: j.keys.p256dh,
    auth: j.keys.auth,
    aparelho: navigator.userAgent.slice(0, 200),
  })
  return true
}
