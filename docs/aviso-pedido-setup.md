# Aviso de pedido novo (notificação no celular + WhatsApp)

A cada pedido feito no site, a dona recebe um aviso **mesmo com o site fechado**:
- **Notificação no celular**, igual às do Instagram, em todo aparelho que tocou em "Ativar alertas". É grátis.
- **Mensagem no WhatsApp** (opcional, desligada hoje) para os números de `ia_config.telefones_aviso`. Usa um modelo aprovado pela Meta, que cobra centavos por mensagem.

O aviso já vem ligado. Para desligar, rode no SQL Editor: `update ia_config set avisar_pedido_ativo = false where id = 1;`.

O número da própria loja não recebe a mensagem, porque o WhatsApp não manda mensagem para ele mesmo. Para a loja, o aviso é a notificação no celular. Cada pedido avisa uma vez só, e venda registrada à mão no painel não avisa.

> Faça antes os passos do `README.md` (Supabase + site no ar).

## 0. Publicar o site
Todo `git push` na `main` publica na Vercel. Espere o deploy terminar (vercel.com → projeto → Deployments).

## 1. Chaves de notificação (VAPID)
1. Na pasta do projeto, gere as chaves:
   ```
   npx web-push generate-vapid-keys
   ```
2. Copie a **Public Key** e a **Private Key** e salve no Supabase:
   ```
   supabase secrets set VAPID_PUBLIC_KEY="..." VAPID_PRIVATE_KEY="..." VAPID_SUBJECT="mailto:seu-email@gmail.com"
   ```
3. Confira com `supabase secrets list`.

Nunca coloque a Private Key em arquivo do projeto. Se trocar as chaves, todo aparelho precisa tocar em "Ativar alertas" de novo.

## 2. Modelo de mensagem no WhatsApp (opcional)
Pule este passo se só quiser a notificação no celular. Para usar, o WhatsApp da loja precisa estar ligado à API da Meta (segredos `WA_TOKEN` e `WA_PHONE_ID`).

1. Em business.facebook.com, vá em **WhatsApp Manager → Gerenciar modelos → Criar modelo**.
2. Preencha:
   - **Categoria:** Utilidade
   - **Nome:** `novo_pedido`
   - **Idioma:** Português (BR)
3. Cole o corpo. Se os `{{n}}` não forem reconhecidos, use **Adicionar variável**:
   ```
   💎 Novo pedido {{1}} no site!

   Cliente: {{2}}
   Total: {{3}}
   {{4}}

   Abra o pedido no painel: {{5}}
   Confira e responda a cliente o quanto antes.
   ```
   O texto não pode terminar com uma variável, porque a Meta recusa.
4. Use estas amostras:
   - {{1}} `DM1001`
   - {{2}} `Maria Silva`
   - {{3}} `R$ 89,90`
   - {{4}} `Retirada · Pix`
   - {{5}} `https://diiamond-acessorios.vercel.app/admin/pedidos/1`
5. Envie e aguarde a aprovação, que leva de minutos a algumas horas.

6. Salve os números que vão receber (com DDD) e, se mudou, o nome do modelo, no SQL Editor:
   ```sql
   update ia_config set telefones_aviso = '{85999999999}', wa_template_pedido = 'novo_pedido' where id = 1;
   ```

A conta do WhatsApp precisa ter forma de pagamento cadastrada.

## 3. Banco de dados e função
1. No Supabase, abra **SQL Editor → New query**, cole todo o `supabase/migrations/0019_aviso_pedido.sql` e clique em **Run**.
2. Publique a função:
   ```
   supabase functions deploy aviso-pedido --no-verify-jwt
   ```

## 4. Ativar no iPhone (iOS 16.4 ou mais novo)
1. Se já existe um ícone antigo do site na tela de início, remova (segure o ícone → Remover App).
2. No **Safari** (tem que ser o Safari), feche as abas do site e abra uma **aba nova** direto em `diiamond-acessorios.vercel.app/admin`.
3. Toque em **Compartilhar** (quadrado com seta ↑) → **Adicionar à Tela de Início**. Confira se o nome é **Painel Diiamond** e se o endereço termina em **/admin** (o painel tem página própria, `admin.html`). Toque em **Adicionar**.
   Se aparecer "Diiamond" com o endereço terminando em `/`, limpe o cache em Ajustes → Apps → Safari → Limpar Histórico e Dados de Sites e repita.
4. Abra pelo **ícone novo** e faça login de novo, porque o app instalado não usa o login do Safari.
5. Toque em **Ativar alertas** na faixa amarela e depois em **Permitir**.
6. Em Ajustes → Notificações → **Painel Diiamond**, deixe ligados Permitir, Banners e Sons. Se usar algum Foco (Não Perturbe, Sono), libere o app.

No Android, basta abrir o painel no Chrome e tocar em **Ativar alertas**.

## 5. Testar
1. Faça um pedido de teste no site com o celular bloqueado. A notificação deve chegar em todos os aparelhos ativados, e tocar nela abre o pedido.
2. Cancele o pedido de teste no painel.

Se não chegar, veja os logs da função em Supabase → Edge Functions → **aviso-pedido** → Logs. A tabela `push_inscricoes` mostra os aparelhos ativados.

| Erro | O que fazer |
|---|---|
| `VAPID não configurado` | Refaça o passo 1 e publique a função de novo. |
| Nenhum aparelho em `push_inscricoes` | Nenhum aparelho ativou: refaça o passo 4. |
| `template name does not exist` / `132001` | O modelo ainda não foi aprovado ou o nome está diferente. |
| `WhatsApp não configurado` | Faltam os segredos `WA_TOKEN` / `WA_PHONE_ID`. |
| `131030` (número não permitido) | O app da Meta está em modo de teste: adicione o número como destinatário de teste ou ative o app. |
| Erro de pagamento | Cadastre a forma de pagamento na conta do WhatsApp. |
