-- ==============================================================================
-- 0011_origens_e_servicos_customizaveis.sql
-- Permite criar, editar (renomear) e apagar Origens e Serviços livremente por
-- cliente, salvando tudo no banco sem ficar preso ao enum fixo de origem.
-- ==============================================================================

-- 1. Converter negociacoes.origem de enum para text (preserva todos os dados)
alter table negociacoes
  alter column origem type text using origem::text;

-- 2. Adicionar coluna origens (text[]) na tabela clientes com os padrões atuais
alter table clientes
  add column if not exists origens text[] not null default array[
    'Google Ads',
    'Google Maps',
    'Site',
    'Meta Ads',
    'Instagram',
    'Indicação',
    'Ligação',
    'Cliente antigo'
  ];

-- Garantir que clientes existentes tenham a lista preenchida caso vazia
update clientes
set origens = array[
  'Google Ads',
  'Google Maps',
  'Site',
  'Meta Ads',
  'Instagram',
  'Indicação',
  'Ligação',
  'Cliente antigo'
]
where origens is null or array_length(origens, 1) is null;

-- 3. Recriar RPCs que usavam o tipo enum `origem` para aceitar `text` livre
drop function if exists public.salvar_lead(uuid, uuid, text, text, text, text, origem, uuid, text, timestamptz, text);
create or replace function public.salvar_lead(
  p_id uuid,
  p_cliente_id uuid,
  p_nome text,
  p_telefone text,
  p_bairro text,
  p_servico text,
  p_origem text,
  p_responsavel_id uuid,
  p_observacoes text,
  p_visita_em timestamptz,
  p_visita_status text
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_contato_id uuid;
  v_negociacao_id uuid;
  v_hoje date := (now() at time zone 'America/Fortaleza')::date;
  v_visita_antes text;
  v_origem_limpa text := nullif(trim(coalesce(p_origem, '')), '');
begin
  if coalesce(regexp_replace(p_telefone, '\D', '', 'g'), '') = '' then
    raise exception 'Informe o telefone do contato.';
  end if;

  insert into contatos (cliente_id, nome, telefone, bairro)
  values (p_cliente_id, coalesce(trim(p_nome), ''), p_telefone, coalesce(p_bairro, ''))
  on conflict (cliente_id, telefone_digitos)
  do update set
    nome = case when excluded.nome <> '' then excluded.nome else contatos.nome end,
    telefone = excluded.telefone,
    bairro = case when excluded.bairro <> '' then excluded.bairro else contatos.bairro end,
    atualizado_em = now()
  returning id into v_contato_id;

  if p_id is not null then
    select visita_status into v_visita_antes from negociacoes where id = p_id;

    update negociacoes set
      contato_id = v_contato_id,
      servico = coalesce(trim(p_servico), ''),
      origem = v_origem_limpa,
      responsavel_id = p_responsavel_id,
      observacoes = coalesce(p_observacoes, ''),
      visita_em = p_visita_em,
      visita_status = p_visita_status,
      ultima_interacao = v_hoje
    where id = p_id and cliente_id = p_cliente_id
    returning id into v_negociacao_id;

    insert into historico_negociacao (negociacao_id, data, texto, criado_por)
    values (v_negociacao_id, v_hoje,
            case
              when p_visita_status is distinct from v_visita_antes and p_visita_status = 'agendada'
                then 'Visita agendada para ' || to_char(p_visita_em at time zone 'America/Fortaleza', 'DD/MM HH24:MI')
              when p_visita_status is distinct from v_visita_antes and p_visita_status = 'realizada'
                then 'Visita realizada'
              when p_visita_status is distinct from v_visita_antes and p_visita_status = 'cancelada'
                then 'Visita cancelada'
              else 'Dados do lead atualizados'
            end,
            auth.uid());
  else
    insert into negociacoes (
      cliente_id, contato_id, servico, origem, responsavel_id, status,
      observacoes, data_abertura, ultima_interacao, visita_em, visita_status
    ) values (
      p_cliente_id, v_contato_id, coalesce(trim(p_servico), ''), v_origem_limpa, p_responsavel_id, 'Novo',
      coalesce(p_observacoes, ''), v_hoje, v_hoje, p_visita_em, p_visita_status
    ) returning id into v_negociacao_id;

    insert into historico_negociacao (negociacao_id, data, texto, criado_por)
    values (v_negociacao_id, v_hoje, 'Lead cadastrado', auth.uid());
  end if;

  return v_negociacao_id;
end;
$$;

drop function if exists public.registrar_venda_direta(uuid, text, text, text, text, origem, uuid, numeric, date, text);
create or replace function public.registrar_venda_direta(
  p_cliente_id uuid,
  p_nome text,
  p_telefone text,
  p_bairro text,
  p_servico text,
  p_origem text,
  p_responsavel_id uuid,
  p_valor numeric,
  p_data date,
  p_observacoes text
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_contato_id uuid;
  v_negociacao_id uuid;
  v_hoje date := (now() at time zone 'America/Fortaleza')::date;
begin
  if p_data > v_hoje then
    raise exception 'Data da venda não pode ser no futuro.';
  end if;

  insert into contatos (cliente_id, nome, telefone, bairro)
  values (p_cliente_id, p_nome, p_telefone, coalesce(p_bairro, ''))
  on conflict (cliente_id, telefone_digitos)
  do update set
    nome = case when excluded.nome <> '' then excluded.nome else contatos.nome end,
    bairro = case when excluded.bairro <> '' then excluded.bairro else contatos.bairro end,
    atualizado_em = now()
  returning id into v_contato_id;

  insert into negociacoes (
    cliente_id, contato_id, servico, origem, responsavel_id, status,
    valor_orcamento, valor_fechado, data_fechamento, data_abertura, ultima_interacao, observacoes
  ) values (
    p_cliente_id, v_contato_id, coalesce(trim(p_servico), ''),
    coalesce(nullif(trim(coalesce(p_origem, '')), ''), 'Cliente antigo'),
    p_responsavel_id, 'Fechou', 0, p_valor, p_data, p_data, p_data, coalesce(p_observacoes, '')
  ) returning id into v_negociacao_id;

  insert into historico_negociacao (negociacao_id, data, texto, criado_por)
  values (v_negociacao_id, p_data, 'Venda direta registrada', auth.uid());

  return v_negociacao_id;
end;
$$;

drop function if exists public.salvar_negociacao(uuid, uuid, text, text, text, text, origem, uuid, status_negociacao, numeric, numeric, date, motivo_perda, text);
create or replace function public.salvar_negociacao(
  p_id uuid,
  p_cliente_id uuid,
  p_nome text,
  p_telefone text,
  p_bairro text,
  p_servico text,
  p_origem text,
  p_responsavel_id uuid,
  p_status status_negociacao,
  p_valor_orcamento numeric,
  p_valor_fechado numeric,
  p_data_fechamento date,
  p_motivo_perda motivo_perda,
  p_observacoes text
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_contato_id uuid;
  v_negociacao_id uuid;
  v_hoje date := (now() at time zone 'America/Fortaleza')::date;
begin
  insert into contatos (cliente_id, nome, telefone, bairro)
  values (p_cliente_id, p_nome, p_telefone, coalesce(p_bairro, ''))
  on conflict (cliente_id, telefone_digitos)
  do update set
    nome = excluded.nome,
    bairro = case when excluded.bairro <> '' then excluded.bairro else contatos.bairro end,
    atualizado_em = now()
  returning id into v_contato_id;

  if p_id is not null then
    update negociacoes set
      contato_id = v_contato_id,
      servico = coalesce(trim(p_servico), ''),
      origem = nullif(trim(coalesce(p_origem, '')), ''),
      responsavel_id = p_responsavel_id,
      status = p_status,
      valor_orcamento = coalesce(p_valor_orcamento, 0),
      valor_fechado = coalesce(p_valor_fechado, 0),
      data_fechamento = p_data_fechamento,
      motivo_perda = p_motivo_perda,
      observacoes = coalesce(p_observacoes, ''),
      ultima_interacao = v_hoje
    where id = p_id and cliente_id = p_cliente_id
    returning id into v_negociacao_id;
  else
    insert into negociacoes (
      cliente_id, contato_id, servico, origem, responsavel_id, status,
      valor_orcamento, valor_fechado, data_fechamento, motivo_perda, observacoes,
      data_abertura, ultima_interacao
    ) values (
      p_cliente_id, v_contato_id, coalesce(trim(p_servico), ''),
      nullif(trim(coalesce(p_origem, '')), ''),
      p_responsavel_id, p_status, coalesce(p_valor_orcamento, 0), coalesce(p_valor_fechado, 0),
      p_data_fechamento, p_motivo_perda, coalesce(p_observacoes, ''), v_hoje, v_hoje
    ) returning id into v_negociacao_id;
  end if;

  return v_negociacao_id;
end;
$$;

-- 4. RPC segura para gerenciar Origens e Serviços do cliente (criar, renomear, apagar)
create or replace function public.atualizar_categorias_cliente(
  p_cliente_id uuid,
  p_servicos text[] default null,
  p_origens text[] default null,
  p_renomear_servico_de text default null,
  p_renomear_servico_para text default null,
  p_renomear_origem_de text default null,
  p_renomear_origem_para text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (
    eu_papel() in ('superadmin', 'agencia')
    or (eu_papel() in ('admin_cliente', 'comercial') and eu_cliente() = p_cliente_id)
  ) then
    raise exception 'Sem permissão para alterar categorias deste cliente.';
  end if;

  update clientes set
    servicos = coalesce(p_servicos, servicos),
    origens = coalesce(p_origens, origens)
  where id = p_cliente_id;

  -- Se renomeou um serviço, atualiza também os registros existentes desse cliente
  if p_renomear_servico_de is not null and p_renomear_servico_para is not null
     and trim(p_renomear_servico_de) <> '' and trim(p_renomear_servico_para) <> '' then
    update negociacoes
       set servico = trim(p_renomear_servico_para)
     where cliente_id = p_cliente_id and servico = trim(p_renomear_servico_de);

    update orcamentos
       set descricao = trim(p_renomear_servico_para)
     where cliente_id = p_cliente_id and descricao = trim(p_renomear_servico_de);
  end if;

  -- Se renomeou uma origem, atualiza também os leads existentes desse cliente
  if p_renomear_origem_de is not null and p_renomear_origem_para is not null
     and trim(p_renomear_origem_de) <> '' and trim(p_renomear_origem_para) <> '' then
    update negociacoes
       set origem = trim(p_renomear_origem_para)
     where cliente_id = p_cliente_id and origem = trim(p_renomear_origem_de);
  end if;
end;
$$;

grant execute on function public.salvar_lead(uuid, uuid, text, text, text, text, text, uuid, text, timestamptz, text) to authenticated;
grant execute on function public.registrar_venda_direta(uuid, text, text, text, text, text, uuid, numeric, date, text) to authenticated;
grant execute on function public.salvar_negociacao(uuid, uuid, text, text, text, text, text, uuid, status_negociacao, numeric, numeric, date, motivo_perda, text) to authenticated;
grant execute on function public.atualizar_categorias_cliente(uuid, text[], text[], text, text, text, text) to authenticated;

-- Garantir também para service_role (MCP)
grant execute on all functions in schema public to service_role;
