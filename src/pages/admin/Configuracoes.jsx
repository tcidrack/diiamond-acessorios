import { useEffect, useState } from 'react'
import { Campo, CampoSenha, Erro, Titulo, Toggle, useAviso } from '../../components/admin/UI.jsx'
import { useAuth } from '../../hooks/useAuth.js'
import { api } from '../../lib/api.js'
import { numeroParaCampo, parseBRL } from '../../lib/format.js'

export default function Configuracoes() {
  const [cfg, setCfg] = useState(null)
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [aviso, setAviso] = useAviso()

  useEffect(() => {
    api.getConfig().then(paraTela).catch((e) => setErro(e.message))
  }, [])

  // banners: lista de textos (antes da SQL 0012 só existe banner_texto, de um texto só)
  function paraTela(c) {
    const lista = Array.isArray(c.banners) && c.banners.length ? c.banners : c.banner_texto ? [c.banner_texto] : []
    setCfg({ ...c, pedido_minimo: numeroParaCampo(c.pedido_minimo), _temBanners: Array.isArray(c.banners), _banners: lista.length ? lista : [''] })
  }

  if (!cfg) return <p className="text-sm text-magenta/40">{erro || 'Carregando…'}</p>

  const set = (chave) => (e) => setCfg((c) => ({ ...c, [chave]: e?.target ? e.target.value : e }))

  const mudarBanner = (i, texto) => setCfg((c) => ({ ...c, _banners: c._banners.map((t, j) => (j === i ? texto : t)) }))
  const removerBanner = (i) => setCfg((c) => {
    const resto = c._banners.filter((_, j) => j !== i)
    return { ...c, _banners: resto.length ? resto : [''] }
  })
  const moverBanner = (i, d) => setCfg((c) => {
    const l = [...c._banners]
    ;[l[i], l[i + d]] = [l[i + d], l[i]]
    return { ...c, _banners: l }
  })

  const salvar = async (e) => {
    e.preventDefault()
    setSalvando(true)
    setErro('')
    try {
      const { id, updated_at, _temBanners, _banners, ...campos } = cfg
      const banners = _banners.map((t) => t.trim()).filter(Boolean)
      if (!_temBanners && banners.length > 1) throw new Error('Para usar mais de um aviso, rode a SQL 0012_banners_horario_frete_gratis.sql no Supabase.')
      const salvo = await api.salvarConfig({
        ...campos,
        banner_texto: banners[0] || '',
        ...(_temBanners ? { banners } : {}),
        whatsapp: String(campos.whatsapp || '').replace(/\D/g, ''),
        instagram: String(campos.instagram || '').replace(/^@/, '').trim(),
        infinitepay_handle: String(campos.infinitepay_handle || '').replace(/^\$/, '').trim(),
        pedido_minimo: parseBRL(campos.pedido_minimo) ?? 0,
      })
      paraTela(salvo)
      setAviso('Configurações salvas!')
    } catch (err) {
      setErro(err.message)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <>
      <form onSubmit={salvar} className="space-y-4">
        {aviso}
        <Titulo acao={<button type="submit" disabled={salvando} className="btn-primario">{salvando ? 'Salvando…' : 'Salvar'}</button>}>Configurações</Titulo>

        <div className="grid gap-4 lg:grid-cols-2">
          <section className="card space-y-4 p-5">
            <h2 className="font-display text-lg font-semibold text-magenta">Loja</h2>
            <Toggle ativo={cfg.aberta} onChange={set('aberta')} rotulo={cfg.aberta ? 'Aceitando pedidos' : 'Fechada para pedidos'} />
            <Campo rotulo="Nome da loja"><input value={cfg.nome || ''} onChange={set('nome')} className="campo" /></Campo>
            <Campo rotulo="Frase abaixo do nome"><input value={cfg.slogan || ''} onChange={set('slogan')} className="campo" /></Campo>
            <Campo rotulo="WhatsApp da loja (com DDD)" ajuda="Para onde chegam os pedidos e as dúvidas.">
              <input type="tel" value={cfg.whatsapp || ''} onChange={set('whatsapp')} className="campo" placeholder="61999999999" />
            </Campo>
            <Campo rotulo="Instagram"><input value={cfg.instagram || ''} onChange={set('instagram')} className="campo" placeholder="diiamondacessorios" /></Campo>
            <Campo rotulo="Horário de atendimento"><input value={cfg.horario || ''} onChange={set('horario')} className="campo" placeholder="Seg a sáb, 9h às 19h" /></Campo>
            <Campo rotulo="Local de retirada" ajuda="Aparece para quem escolhe retirar."><input value={cfg.endereco_retirada || ''} onChange={set('endereco_retirada')} className="campo" /></Campo>
            <div>
              <Toggle ativo={cfg.mostrar_ultimas !== false} onChange={set('mostrar_ultimas')} rotulo="Mostrar aviso de últimas unidades" />
              <p className="mt-1 text-xs text-magenta/55">Etiqueta "Últimas" e "Só resta 1 unidade!" nos produtos com até 3 peças em estoque.</p>
            </div>
            <Campo rotulo="Pedido mínimo (R$)" ajuda="0 = sem mínimo."><input inputMode="decimal" value={cfg.pedido_minimo} onChange={set('pedido_minimo')} className="campo" /></Campo>
            <Campo rotulo="Endereço do site" ajuda="Usado pela IA para mandar links de produtos. Ex.: https://diamondacessorios.com.br">
              <input value={cfg.url_loja || ''} onChange={set('url_loja')} className="campo" placeholder={window.location.origin} />
            </Campo>
          </section>

          <div className="space-y-4">
            <section className="card space-y-4 p-5">
              <h2 className="font-display text-lg font-semibold text-magenta">Avisos no topo</h2>
              <Toggle ativo={cfg.banner_ativo} onChange={set('banner_ativo')} rotulo="Mostrar avisos" />
              <p className="-mt-2 text-xs text-magenta/55">Com mais de um aviso, eles passam sozinhos, um de cada vez (a cada 4 segundos).</p>
              <div className="space-y-2">
                {cfg._banners.map((t, i) => (
                  <div key={i} className="flex items-center gap-1.5">
                    <input
                      value={t}
                      onChange={(e) => mudarBanner(i, e.target.value)}
                      className="campo"
                      placeholder={i === 0 ? 'Ex.: 5% OFF no Pix' : 'Ex.: Entrega grátis a partir de R$ 30,00'}
                      aria-label={`Aviso ${i + 1}`}
                    />
                    <button type="button" onClick={() => moverBanner(i, -1)} disabled={i === 0} className="btn-claro px-2.5" aria-label="Subir">↑</button>
                    <button type="button" onClick={() => moverBanner(i, 1)} disabled={i === cfg._banners.length - 1} className="btn-claro px-2.5" aria-label="Descer">↓</button>
                    <button type="button" onClick={() => removerBanner(i)} className="btn-claro px-2.5 text-vermelho" aria-label="Remover">✕</button>
                  </div>
                ))}
                <button type="button" onClick={() => setCfg((c) => ({ ...c, _banners: [...c._banners, ''] }))} className="btn-claro w-full">+ Adicionar aviso</button>
              </div>
            </section>

            <section className="card space-y-4 p-5">
              <h2 className="font-display text-lg font-semibold text-magenta">Pix</h2>
              <Campo rotulo="Chave Pix" ajuda="CPF, CNPJ, e-mail, celular ou chave aleatória."><input value={cfg.chave_pix || ''} onChange={set('chave_pix')} className="campo" /></Campo>
              <Campo rotulo="Nome do recebedor" ajuda="Como aparece no banco (sem acentos tudo bem)."><input value={cfg.pix_nome || ''} onChange={set('pix_nome')} className="campo" /></Campo>
              <Campo rotulo="Cidade do recebedor"><input value={cfg.pix_cidade || ''} onChange={set('pix_cidade')} className="campo" /></Campo>
            </section>

            <section className="card space-y-4 p-5">
              <h2 className="font-display text-lg font-semibold text-magenta">Cartão online (InfinitePay)</h2>
              <Campo rotulo="InfiniteTag" ajuda="Sua tag da InfinitePay, sem o $. Com ela preenchida, o cliente pode pagar no cartão pelo site (crédito em até 12x). Vazio = opção escondida.">
                <input value={cfg.infinitepay_handle || ''} onChange={set('infinitepay_handle')} className="campo" placeholder="diiamondacessorios" />
              </Campo>
            </section>
          </div>
        </div>
        <Erro>{erro}</Erro>
      </form>
      <AvisosPedido whatsappLoja={cfg.whatsapp} />
      <AlterarSenha />
    </>
  )
}

/** Aviso de pedido novo: notificação no celular + WhatsApp (SQL 0019 + função aviso-pedido). */
function AvisosPedido({ whatsappLoja }) {
  const [ia, setIa] = useState(null)
  const [aparelhos, setAparelhos] = useState(null)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState('')
  const [resultado, setResultado] = useState('')
  const [aviso, setAviso] = useAviso()

  useEffect(() => {
    api.getIaConfig()
      .then((c) => {
        if (!('telefones_aviso' in c)) throw new Error('Para configurar os avisos de pedido, rode a SQL 0019_aviso_pedido.sql no Supabase.')
        setIa({ ativo: c.avisar_pedido_ativo !== false, telefones: (c.telefones_aviso || []).join('\n'), template: c.wa_template_pedido || 'novo_pedido', abrirWa: (c.telefones_aviso || []).length > 0 })
      })
      .catch((e) => setErro(e.message))
    api.contarAparelhosPush().then(setAparelhos).catch(() => {})
  }, [])

  if (!ia) return erro ? <p className="card mt-4 p-5 text-sm text-magenta/60">{erro}</p> : null

  const soDigitos = (t) => t.replace(/\D/g, '')
  const lista = ia.telefones.split(/[\n,;]+/).map(soDigitos).filter(Boolean)
  const loja = soDigitos(whatsappLoja || '')
  const ehDaLoja = (n) => loja && n.slice(-8) === loja.slice(-8)

  const salvar = async (e) => {
    e.preventDefault()
    setErro('')
    if (lista.some((n) => n.length < 10)) return setErro('Coloque cada número com DDD (ex.: 61999999999).')
    setOcupado('salvar')
    try {
      await api.salvarIaConfig({ avisar_pedido_ativo: ia.ativo, telefones_aviso: lista, wa_template_pedido: ia.template.trim() || 'novo_pedido' })
      setIa((c) => ({ ...c, telefones: lista.join('\n') }))
      setAviso('Avisos salvos!')
    } catch (err) {
      setErro(err.message)
    } finally {
      setOcupado('')
    }
  }

  const testar = async () => {
    setErro('')
    setResultado('')
    setOcupado('teste')
    try {
      const r = await api.testarAvisoPedido()
      const partes = [
        r.push?.erro ? `Celular: ${r.push.erro}` : `Celular: ${r.push?.enviados || 0} de ${r.push?.aparelhos || 0} aparelho(s)`,
        ...(r.push?.aparelhos === 0 ? ['Nenhum aparelho ativado: abra o painel no celular e toque em "Ativar alertas".'] : []),
        // WhatsApp é opcional: só mostra quando há número na lista
        ...(lista.length
          ? [r.whatsapp?.erro ? `WhatsApp: ${r.whatsapp.erro}` : `WhatsApp: ${r.whatsapp?.enviados || 0} de ${r.whatsapp?.numeros || 0} número(s)`]
          : []),
        ...(r.push?.erros || []), ...(lista.length ? r.whatsapp?.erros || [] : []),
      ]
      setResultado(partes.join('\n'))
    } catch (err) {
      setErro(err.message)
    } finally {
      setOcupado('')
    }
  }

  return (
    <form onSubmit={salvar} className="card mt-4 space-y-4 p-5 lg:max-w-[calc(50%-0.5rem)]">
      {aviso}
      <div>
        <h2 className="font-display text-lg font-semibold text-magenta">Aviso de pedido novo</h2>
        <p className="mt-0.5 text-xs text-magenta/55">Chega mesmo com o site fechado, como notificação no celular.</p>
      </div>
      <Toggle ativo={ia.ativo} onChange={(v) => setIa((c) => ({ ...c, ativo: v }))} rotulo={ia.ativo ? 'Avisar a cada pedido novo' : 'Avisos desligados'} />
      <p className="rounded-xl bg-cream-deep px-3 py-2 text-xs text-magenta/70">
        <b>Notificação no celular:</b> {aparelhos === null ? '…' : aparelhos === 1 ? '1 aparelho ativado' : `${aparelhos} aparelhos ativados`}.
        {' '}Para ativar num aparelho, abra o painel nele e toque em "Ativar alertas" (no iPhone, antes instale: Safari → Compartilhar → Adicionar à Tela de Início).
      </p>
      <details open={ia.abrirWa || undefined}className="rounded-xl border border-blush px-3 py-2">
        <summary className="cursor-pointer text-sm font-medium text-magenta">Avisar também por WhatsApp (opcional)</summary>
        <div className="mt-3 space-y-4">
          <p className="text-xs text-magenta/55">
            Só funciona com o WhatsApp da loja ligado à API da Meta e um modelo de mensagem aprovado (veja docs/aviso-pedido-setup.md). Sem isso, deixe vazio.
          </p>
          <Campo rotulo="WhatsApp para avisar (um por linha, com DDD)" ajuda="O número da própria loja não recebe: o WhatsApp não manda mensagem para ele mesmo.">
            <textarea rows={3} value={ia.telefones} onChange={(e) => setIa((c) => ({ ...c, telefones: e.target.value }))} className="campo" placeholder="61999999999" />
          </Campo>
          {lista.some(ehDaLoja) && <p className="-mt-2 text-xs text-ambar">Um dos números é o da loja: ele será pulado. Use a notificação no celular para a loja.</p>}
          <Campo rotulo="Nome do modelo no WhatsApp Manager" ajuda="Modelo de Utilidade em português (pt_BR) com {{1}} código, {{2}} cliente, {{3}} total, {{4}} entrega e pagamento, {{5}} link.">
            <input value={ia.template} onChange={(e) => setIa((c) => ({ ...c, template: e.target.value }))} className="campo" placeholder="novo_pedido" />
          </Campo>
        </div>
      </details>
      <Erro>{erro}</Erro>
      {resultado && <p className="whitespace-pre-line rounded-xl bg-verde-bg px-3 py-2 text-xs text-verde">{resultado}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={!!ocupado} className="btn-primario">{ocupado === 'salvar' ? 'Salvando…' : 'Salvar avisos'}</button>
        <button type="button" onClick={testar} disabled={!!ocupado} className="btn-claro">{ocupado === 'teste' ? 'Enviando…' : 'Enviar aviso de teste'}</button>
      </div>
    </form>
  )
}

function AlterarSenha() {
  const { usuario } = useAuth()
  const [campos, setCampos] = useState({ atual: '', nova: '', repetir: '' })
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [aviso, setAviso] = useAviso()

  const set = (chave) => (e) => setCampos((c) => ({ ...c, [chave]: e.target.value }))

  const alterar = async (e) => {
    e.preventDefault()
    setErro('')
    if (campos.nova.length < 8) return setErro('A nova senha precisa ter pelo menos 8 caracteres.')
    if (campos.nova !== campos.repetir) return setErro('As duas novas senhas não são iguais.')
    if (campos.nova === campos.atual) return setErro('A nova senha precisa ser diferente da atual.')
    setSalvando(true)
    try {
      await api.alterarSenha(campos.atual, campos.nova)
      setCampos({ atual: '', nova: '', repetir: '' })
      setAviso('Senha alterada!')
    } catch (err) {
      setErro(err.message)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <form onSubmit={alterar} className="card mt-4 space-y-4 p-5 lg:max-w-[calc(50%-0.5rem)]">
      {aviso}
      <div>
        <h2 className="font-display text-lg font-semibold text-magenta">Senha de acesso</h2>
        <p className="mt-0.5 text-xs text-magenta/55">Troca a senha do login que está usando agora{usuario?.email ? <> ({usuario.email})</> : null}.</p>
      </div>
      <Campo rotulo="Senha atual"><CampoSenha required autoComplete="current-password" value={campos.atual} onChange={set('atual')} /></Campo>
      <Campo rotulo="Nova senha" ajuda="Pelo menos 8 caracteres."><CampoSenha required autoComplete="new-password" value={campos.nova} onChange={set('nova')} /></Campo>
      <Campo rotulo="Repetir nova senha"><CampoSenha required autoComplete="new-password" value={campos.repetir} onChange={set('repetir')} /></Campo>
      <Erro>{erro}</Erro>
      <button type="submit" disabled={salvando} className="btn-claro w-full sm:w-auto">{salvando ? 'Alterando…' : 'Alterar senha'}</button>
    </form>
  )
}
