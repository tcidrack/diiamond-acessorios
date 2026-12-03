# Aviso de pedido novo (notificação no celular + WhatsApp)

A cada pedido feito no site, a dona recebe um aviso **mesmo com o site fechado**:
- **Notificação no celular**, igual às do Instagram, em todo aparelho que tocou em "Ativar alertas". É grátis.
- **Mensagem no WhatsApp** para os números da lista em *Configurações → Aviso de pedido novo*. Usa um modelo aprovado pela Meta, que cobra centavos por mensagem.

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

## 2. Modelo de mensagem no WhatsApp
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

Se usar outro nome no modelo, coloque esse nome em *Configurações → Nome do modelo*. A conta do WhatsApp precisa ter forma de pagamento cadastrada.

## 3. Banco de dados e função
1. No Supabase, abra **SQL Editor → New query**, cole todo o `supabase/migrations/0019_aviso_pedido.sql` e clique em **Run**.
2. Publique a função:
   ```
   supabase functions deploy aviso-pedido --no-verify-jwt
   ```

## 4. Ativar no iPhone (iOS 16.4 ou mais novo)
1. Se já existe um ícone antigo do site na tela de início, remova (segure o ícone → Remover App).
2. No **Safari** (tem que ser o Safari), abra `diiamond-acessorios.vercel.app/admin` e faça login.
3. Toque em **Compartilhar** (quadrado com seta ↑) → **Adicionar à Tela de Início** → **Adicionar**.
4. Abra pelo **ícone novo** e faça login de novo, porque o app instalado não usa o login do Safari.
5. Toque em **Ativar alertas** na faixa amarela e depois em **Permitir**.
6. Em Ajustes → Notificações → **Painel Diiamond**, deixe ligados Permitir, Banners e Sons. Se usar algum Foco (Não Perturbe, Sono), libere o app.

No Android, basta abrir o painel no Chrome e tocar em **Ativar alertas**.

## 5. Testar
1. Em *Configurações → Aviso de pedido novo*, coloque os números (com DDD, um por linha) e toque em **Salvar avisos**.
2. Toque em **Enviar aviso de teste**. O esperado é *Celular: 1 de 1 aparelho(s)* e *WhatsApp: 1 de 1 número(s)*.
3. Faça um pedido de teste no site com o celular bloqueado e depois cancele.

| Erro | O que fazer |
|---|---|
| `VAPID não configurado` | Refaça o passo 1 e publique a função de novo. |
| `Celular: 0 de 0 aparelho(s)` | Nenhum aparelho ativou: refaça o passo 4. |
| `template name does not exist` / `132001` | O modelo ainda não foi aprovado ou o nome está diferente. |
| `WhatsApp não configurado` | Faltam os segredos `WA_TOKEN` / `WA_PHONE_ID`. |
| `131030` (número não permitido) | O app da Meta está em modo de teste: adicione o número como destinatário de teste ou ative o app. |
| Erro de pagamento | Cadastre a forma de pagamento na conta do WhatsApp. |
