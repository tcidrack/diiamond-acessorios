-- Horário de retirada, separado do horário de entrega (texto livre, uma linha por período).
-- Vazio = a loja mostra o "Horário de atendimento" geral na retirada, como antes.

alter table config_loja add column if not exists horario_retirada text not null default '';
