-- ==============================================================================
-- 0008_fluxo_orcamentos_followup.sql
-- Novo fluxo comercial:
--   Contato → Cadastro (só telefone já basta) → Visita (opcional) → Orçamento
--   → Follow-up (ciclo de X dias configurável) → Fechou / Não fechou
--
-- Rode este arquivo inteiro UMA vez no SQL Editor do Supabase.
-- É seguro: não apaga dados, só adiciona estrutura.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Etapas do lead (pipeline)
--    Novo → Visita → Orçamento → Follow-up → Fechou / Não fechou
-- ------------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
    where t.typname = 'status_negociacao' and e.enumlabel = 'Negociando'
  ) then
    alter type status_negociacao rename value 'Negociando' to 'Follow-up';
  end if;
end $$;

alter type status_negociacao add value if not exists 'Visita' before 'Orçamento';

-- ------------------------------------------------------------------------------
-- 2. Configuração do ciclo de follow-up por cliente (padrão 7 dias)
-- ------------------------------------------------------------------------------
alter table clientes
  add column if not exists followup_dias integer not null default 7
  check (followup_dias between 1 and 90);

-- ------------------------------------------------------------------------------
-- 3. Cadastro flexível: só o telefone é obrigatório
-- ------------------------------------------------------------------------------
alter table contatos alter column nome set default '';
alter table negociacoes alter column origem drop not null;
alter table negociacoes alter column origem drop default;
alter table negociacoes alter column servico set default '';

-- ------------------------------------------------------------------------------
-- 4. Novos campos da negociação: visita e follow-up
-- ------------------------------------------------------------------------------
alter table negociacoes add column if not exists visita_em timestamptz;
alter table negociacoes add column if not exists visita_status text
  check (visita_status in ('agendada', 'realizada', 'cancelada'));
alter table negociacoes add column if not exists proximo_followup date;
alter table negociacoes add column if not exists followup_count integer not null default 0;
alter table negociacoes add column if not exists entrou_followup_em date;

create index if not exists idx_negociacoes_proximo_followup
  on negociacoes(cliente_id, proximo_followup);

-- ------------------------------------------------------------------------------
-- 5. Tabela de Orçamentos
-- ------------------------------------------------------------------------------
create table if not exists orcamentos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes(id) on delete cascade,
  negociacao_id uuid not null references negociacoes(id) on delete cascade,
  descricao text not null default '',
  valor numeric(12,2) not null default 0,
  valor_inicial numeric(12,2) not null default 0,
  status text not null default 'Rascunho'
    check (status in ('Rascunho', 'Pendente', 'Enviado', 'Em negociação', 'Aprovado', 'Perdido', 'Cancelado')),
  motivo_perda motivo_perda,
  observacoes text not null default '',
  revisoes integer not null default 0,
  foi_renegociado boolean not null default false,
  enviado_em date,
  decidido_em date,
  criado_por uuid references perfis(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists idx_orcamentos_cliente on orcamentos(cliente_id, status);
create index if not exists idx_orcamentos_negociacao on orcamentos(negociacao_id);

-- ------------------------------------------------------------------------------
-- 6. Tabela de Follow-ups (cada tentativa de contato fica registrada)
-- ------------------------------------------------------------------------------
create table if not exists followups (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes(id) on delete cascade,
  negociacao_id uuid not null references negociacoes(id) on delete cascade,
  data date not null default (now() at time zone 'America/Fortaleza')::date,
  resultado text not null default 'Sem resposta'
    check (resultado in ('Sem resposta', 'Respondeu, vai pensar', 'Renegociando', 'Pediu para retornar depois')),
  observacao text not null default '',
  proximo_em date,
  criado_por uuid references perfis(id) on delete set null,
  criado_em timestamptz not null default now()
);

create index if not exists idx_followups_negociacao on followups(negociacao_id);
create index if not exists idx_followups_cliente on followups(cliente_id, data);

-- ------------------------------------------------------------------------------
-- 7. RLS das novas tabelas
-- ------------------------------------------------------------------------------
alter table orcamentos enable row level security;
alter table followups enable row level security;

drop policy if exists "orcamentos_select" on orcamentos;
create policy "orcamentos_select" on orcamentos for select to authenticated
  using (pode_acessar_cliente(cliente_id));
drop policy if exists "orcamentos_insert" on orcamentos;
create policy "orcamentos_insert" on orcamentos for insert to authenticated
  with check (pode_acessar_cliente(cliente_id) and eu_papel() in ('superadmin', 'agencia', 'admin_cliente', 'comercial'));
drop policy if exists "orcamentos_update" on orcamentos;
create policy "orcamentos_update" on orcamentos for update to authenticated
  using (pode_acessar_cliente(cliente_id) and eu_papel() in ('superadmin', 'agencia', 'admin_cliente', 'comercial'));
drop policy if exists "orcamentos_delete" on orcamentos;
create policy "orcamentos_delete" on orcamentos for delete to authenticated
  using (pode_acessar_cliente(cliente_id) and eu_papel() in ('superadmin', 'agencia', 'admin_cliente'));

drop policy if exists "followups_select" on followups;
create policy "followups_select" on followups for select to authenticated
  using (pode_acessar_cliente(cliente_id));
drop policy if exists "followups_insert" on followups;
create policy "followups_insert" on followups for insert to authenticated
  with check (pode_acessar_cliente(cliente_id) and eu_papel() in ('superadmin', 'agencia', 'admin_cliente', 'comercial'));
drop policy if exists "followups_delete" on followups;
create policy "followups_delete" on followups for delete to authenticated
  using (pode_acessar_cliente(cliente_id) and eu_papel() in ('superadmin', 'agencia', 'admin_cliente'));

-- ------------------------------------------------------------------------------
-- 8. Regras automáticas da negociação (follow-up e visita)
-- ------------------------------------------------------------------------------
create or replace function trg_negociacao_followup_fn()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hoje date := (now() at time zone 'America/Fortaleza')::date;
  v_dias integer;
begin
  if new.status::text in ('Fechou', 'Não fechou') then
    new.proximo_followup := null;
  elsif new.status::text = 'Follow-up' then
    if new.proximo_followup is null then
      select followup_dias into v_dias from clientes where id = new.cliente_id;
      new.proximo_followup := v_hoje + coalesce(v_dias, 7);
    end if;
    if new.entrou_followup_em is null then
      new.entrou_followup_em := v_hoje;
    end if;
  end if;

  -- Visita agendada em lead novo move para a etapa Visita
  if new.status::text = 'Novo' and new.visita_status = 'agendada' and new.visita_em is not null then
    new.status := 'Visita';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_negociacoes_followup on negociacoes;
create trigger trg_negociacoes_followup
  before insert or update on negociacoes
  for each row execute function trg_negociacao_followup_fn();

-- ------------------------------------------------------------------------------
-- 9. Regras automáticas do orçamento
-- ------------------------------------------------------------------------------
create or replace function trg_orcamento_before_fn()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hoje date := (now() at time zone 'America/Fortaleza')::date;
begin
  if tg_op = 'INSERT' then
    new.valor_inicial := new.valor;
    if new.criado_por is null then
      new.criado_por := auth.uid();
    end if;
  else
    new.atualizado_em := now();

    -- Mudou o valor depois de enviado = renegociação
    if new.valor <> old.valor and old.status in ('Enviado', 'Em negociação') then
      new.revisoes := old.revisoes + 1;
      new.foi_renegociado := true;
    end if;

    if new.status = 'Em negociação' and old.status <> 'Em negociação' then
      new.foi_renegociado := true;
    end if;
  end if;

  if new.status in ('Enviado', 'Em negociação') and new.enviado_em is null then
    new.enviado_em := v_hoje;
  end if;

  if new.status in ('Aprovado', 'Perdido', 'Cancelado') then
    if new.decidido_em is null then
      new.decidido_em := v_hoje;
    end if;
  else
    new.decidido_em := null;
  end if;

  if new.status <> 'Perdido' and new.status <> 'Cancelado' then
    new.motivo_perda := null;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_orcamentos_before on orcamentos;
create trigger trg_orcamentos_before
  before insert or update on orcamentos
  for each row execute function trg_orcamento_before_fn();

create or replace function trg_orcamento_after_fn()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hoje date := (now() at time zone 'America/Fortaleza')::date;
  v_status text;
  v_novo_status text;
  v_valor_orc numeric;
  v_abertos integer;
begin
  select status::text into v_status from negociacoes where id = new.negociacao_id;
  if v_status is null then
    return new;
  end if;

  -- Valor do orçamento mais recente (não cancelado) espelhado na negociação
  select valor into v_valor_orc
    from orcamentos
   where negociacao_id = new.negociacao_id and status <> 'Cancelado'
   order by criado_em desc
   limit 1;

  v_novo_status := v_status;

  if new.status in ('Rascunho', 'Pendente') and v_status in ('Novo', 'Visita') then
    v_novo_status := 'Orçamento';
  elsif new.status in ('Enviado', 'Em negociação') and v_status in ('Novo', 'Visita', 'Orçamento') then
    v_novo_status := 'Follow-up';
  elsif new.status = 'Aprovado' and v_status <> 'Fechou' then
    update negociacoes set
      status = 'Fechou',
      valor_fechado = new.valor,
      data_fechamento = coalesce(new.decidido_em, v_hoje),
      valor_orcamento = coalesce(v_valor_orc, valor_orcamento),
      ultima_interacao = v_hoje
    where id = new.negociacao_id;

    insert into historico_negociacao (negociacao_id, data, texto, criado_por)
    values (new.negociacao_id, v_hoje, 'Orçamento aprovado (R$ ' || to_char(new.valor, 'FM999G999G990D00') || ')', auth.uid());
    return new;
  elsif new.status = 'Perdido' and v_status not in ('Fechou', 'Não fechou') then
    select count(*) into v_abertos
      from orcamentos
     where negociacao_id = new.negociacao_id
       and id <> new.id
       and status in ('Rascunho', 'Pendente', 'Enviado', 'Em negociação');

    if v_abertos = 0 then
      update negociacoes set
        status = 'Não fechou',
        motivo_perda = coalesce(new.motivo_perda, 'Sem resposta'),
        valor_orcamento = coalesce(v_valor_orc, valor_orcamento),
        ultima_interacao = v_hoje
      where id = new.negociacao_id;

      insert into historico_negociacao (negociacao_id, data, texto, criado_por)
      values (new.negociacao_id, v_hoje, 'Orçamento perdido: ' || coalesce(new.motivo_perda::text, 'Sem resposta'), auth.uid());
      return new;
    end if;
  end if;

  update negociacoes set
    status = v_novo_status::status_negociacao,
    valor_orcamento = coalesce(v_valor_orc, 0),
    ultima_interacao = case when v_novo_status <> v_status then v_hoje else ultima_interacao end
  where id = new.negociacao_id
    and (status::text <> v_novo_status or valor_orcamento <> coalesce(v_valor_orc, 0));

  if v_novo_status <> v_status then
    insert into historico_negociacao (negociacao_id, data, texto, criado_por)
    values (new.negociacao_id, v_hoje,
            case when v_novo_status = 'Follow-up'
                 then 'Orçamento enviado, lead entrou em follow-up'
                 else 'Orçamento criado' end,
            auth.uid());
  end if;

  return new;
end;
$$;

drop trigger if exists trg_orcamentos_after on orcamentos;
create trigger trg_orcamentos_after
  after insert or update on orcamentos
  for each row execute function trg_orcamento_after_fn();

-- ------------------------------------------------------------------------------
-- 10. RPC: salvar lead (cadastro rápido e atualização progressiva)
-- ------------------------------------------------------------------------------
create or replace function salvar_lead(
  p_id uuid,
  p_cliente_id uuid,
  p_nome text,
  p_telefone text,
  p_bairro text,
  p_servico text,
  p_origem origem,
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
      servico = coalesce(p_servico, ''),
      origem = p_origem,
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
      p_cliente_id, v_contato_id, coalesce(p_servico, ''), p_origem, p_responsavel_id, 'Novo',
      coalesce(p_observacoes, ''), v_hoje, v_hoje, p_visita_em, p_visita_status
    ) returning id into v_negociacao_id;

    insert into historico_negociacao (negociacao_id, data, texto, criado_por)
    values (v_negociacao_id, v_hoje, 'Lead cadastrado', auth.uid());
  end if;

  return v_negociacao_id;
end;
$$;

-- ------------------------------------------------------------------------------
-- 11. RPC: registrar follow-up feito (reinicia o ciclo de X dias)
-- ------------------------------------------------------------------------------
create or replace function registrar_followup(
  p_negociacao_id uuid,
  p_resultado text,
  p_observacao text default '',
  p_proximo date default null
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_hoje date := (now() at time zone 'America/Fortaleza')::date;
  v_cli uuid;
  v_dias integer;
  v_proximo date;
begin
  select n.cliente_id, c.followup_dias into v_cli, v_dias
    from negociacoes n join clientes c on c.id = n.cliente_id
   where n.id = p_negociacao_id;

  if v_cli is null then
    raise exception 'Negociação não encontrada.';
  end if;

  v_proximo := coalesce(p_proximo, v_hoje + coalesce(v_dias, 7));

  insert into followups (cliente_id, negociacao_id, data, resultado, observacao, proximo_em, criado_por)
  values (v_cli, p_negociacao_id, v_hoje, coalesce(p_resultado, 'Sem resposta'), coalesce(p_observacao, ''), v_proximo, auth.uid());

  update negociacoes set
    followup_count = followup_count + 1,
    ultima_interacao = v_hoje,
    proximo_followup = v_proximo,
    status = case when status::text in ('Fechou', 'Não fechou') then status else 'Follow-up'::status_negociacao end
  where id = p_negociacao_id;

  -- Renegociação marca o orçamento aberto mais recente
  if p_resultado = 'Renegociando' then
    update orcamentos set status = 'Em negociação'
     where id = (
       select id from orcamentos
        where negociacao_id = p_negociacao_id
          and status in ('Enviado', 'Pendente', 'Rascunho')
        order by criado_em desc limit 1
     );
  end if;

  insert into historico_negociacao (negociacao_id, data, texto, criado_por)
  values (p_negociacao_id, v_hoje,
          'Follow-up feito: ' || coalesce(p_resultado, 'Sem resposta')
          || case when coalesce(p_observacao, '') <> '' then ' · ' || p_observacao else '' end,
          auth.uid());
end;
$$;

-- ------------------------------------------------------------------------------
-- 12. RPC: mover negociação (pipeline / fechar / perder) sincronizando orçamentos
-- ------------------------------------------------------------------------------
create or replace function mover_negociacao(
  p_id uuid,
  p_novo_status status_negociacao,
  p_valor_fechado numeric default null,
  p_data_fechamento date default null,
  p_motivo_perda motivo_perda default null
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_hoje date := (now() at time zone 'America/Fortaleza')::date;
  v_orc_id uuid;
begin
  update negociacoes set
    status = p_novo_status,
    valor_fechado = case when p_novo_status::text = 'Fechou' then coalesce(p_valor_fechado, valor_fechado) else 0 end,
    data_fechamento = case when p_novo_status::text = 'Fechou' then coalesce(p_data_fechamento, v_hoje) else null end,
    motivo_perda = case when p_novo_status::text = 'Não fechou' then p_motivo_perda else null end,
    ultima_interacao = v_hoje
  where id = p_id;

  if p_novo_status::text = 'Fechou' then
    select id into v_orc_id from orcamentos
     where negociacao_id = p_id and status in ('Rascunho', 'Pendente', 'Enviado', 'Em negociação')
     order by criado_em desc limit 1;

    if v_orc_id is not null then
      update orcamentos set
        status = 'Aprovado',
        valor = coalesce(p_valor_fechado, valor),
        decidido_em = coalesce(p_data_fechamento, v_hoje)
      where id = v_orc_id;

      update orcamentos set status = 'Cancelado'
       where negociacao_id = p_id and id <> v_orc_id
         and status in ('Rascunho', 'Pendente', 'Enviado', 'Em negociação');
    end if;
  elsif p_novo_status::text = 'Não fechou' then
    update orcamentos set status = 'Perdido', motivo_perda = p_motivo_perda
     where negociacao_id = p_id
       and status in ('Rascunho', 'Pendente', 'Enviado', 'Em negociação');
  end if;

  insert into historico_negociacao (negociacao_id, data, texto, criado_por)
  values (p_id, v_hoje,
          'Status alterado para ' || p_novo_status::text
          || case when p_novo_status::text = 'Não fechou' and p_motivo_perda is not null
                  then ' (' || p_motivo_perda::text || ')' else '' end,
          auth.uid());
end;
$$;

-- ------------------------------------------------------------------------------
-- 13. RPC: configurar ciclo de follow-up do cliente
-- ------------------------------------------------------------------------------
create or replace function definir_followup_dias(p_cliente_id uuid, p_dias integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (
    eu_papel() in ('superadmin', 'agencia')
    or (eu_papel() = 'admin_cliente' and eu_cliente() = p_cliente_id)
  ) then
    raise exception 'Sem permissão para alterar o ciclo de follow-up.';
  end if;

  if p_dias is null or p_dias < 1 or p_dias > 90 then
    raise exception 'O ciclo deve ter entre 1 e 90 dias.';
  end if;

  update clientes set followup_dias = p_dias where id = p_cliente_id;
end;
$$;

grant execute on function salvar_lead(uuid, uuid, text, text, text, text, origem, uuid, text, timestamptz, text) to authenticated;
grant execute on function registrar_followup(uuid, text, text, date) to authenticated;
grant execute on function mover_negociacao(uuid, status_negociacao, numeric, date, motivo_perda) to authenticated;
grant execute on function definir_followup_dias(uuid, integer) to authenticated;

-- ------------------------------------------------------------------------------
-- 14. Ajuste dos dados que já existem
-- ------------------------------------------------------------------------------
-- Leads que estavam em "Negociando" (agora Follow-up) ganham data de próximo contato
update negociacoes n set
  proximo_followup = n.ultima_interacao + c.followup_dias,
  entrou_followup_em = coalesce(n.entrou_followup_em, n.ultima_interacao)
from clientes c
where c.id = n.cliente_id
  and n.status::text = 'Follow-up'
  and n.proximo_followup is null;

-- Cria orçamento para negociações antigas que tinham valor de orçamento
insert into orcamentos (cliente_id, negociacao_id, descricao, valor, status, motivo_perda, enviado_em, decidido_em, criado_em)
select
  n.cliente_id,
  n.id,
  coalesce(n.servico, ''),
  n.valor_orcamento,
  case n.status::text
    when 'Fechou' then 'Aprovado'
    when 'Não fechou' then 'Perdido'
    when 'Follow-up' then 'Enviado'
    else 'Pendente'
  end,
  case when n.status::text = 'Não fechou' then n.motivo_perda else null end,
  case when n.status::text in ('Follow-up', 'Fechou', 'Não fechou') then n.data_abertura else null end,
  case when n.status::text = 'Fechou' then n.data_fechamento
       when n.status::text = 'Não fechou' then n.ultima_interacao
       else null end,
  n.criado_em
from negociacoes n
where n.valor_orcamento > 0
  and not exists (select 1 from orcamentos o where o.negociacao_id = n.id);
