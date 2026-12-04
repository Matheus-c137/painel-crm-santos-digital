-- ==============================================================================
-- 0010_corrigir_orcamentos_e_cancelamento.sql
-- Corrige:
--   1. Alterar valor/serviço de orçamento aprovado atualiza valor_fechado e servico
--      na negociação (não fica preso no valor antigo) e marca como renegociado.
--   2. Cancelar, marcar como perdido ou excluir um orçamento aprovado remove a
--      negociação de "Vendas fechadas" (Fechou -> Não fechou / reabre).
--   3. Permite excluir orçamentos diretamente também para o papel 'comercial'.
--   4. Sincroniza automaticamente qualquer venda/cancelamento já existente no banco.
-- ==============================================================================

-- 1. Permitir que comercial também possa remover orçamentos incorretos/antigos da ficha
drop policy if exists "orcamentos_delete" on orcamentos;
create policy "orcamentos_delete" on orcamentos for delete to authenticated
  using (
    pode_acessar_cliente(cliente_id)
    and eu_papel() in ('superadmin', 'agencia', 'admin_cliente', 'comercial')
  );

-- 2. Trigger BEFORE em orcamentos: registra renegociação também ao mudar valor de Enviado/Em negociação/Aprovado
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

    if new.valor <> old.valor and old.status in ('Enviado', 'Em negociação', 'Aprovado') then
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

-- 3. Trigger AFTER em orcamentos (INSERT, UPDATE e DELETE)
create or replace function trg_orcamento_after_fn()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hoje date := (now() at time zone 'America/Fortaleza')::date;
  v_neg_id uuid;
  v_status text;
  v_novo_status text;
  v_valor_orc numeric;
  v_outro_aprovado record;
  v_tem_enviado boolean;
  v_abertos integer;
begin
  v_neg_id := case when tg_op = 'DELETE' then old.negociacao_id else new.negociacao_id end;

  select status::text into v_status from negociacoes where id = v_neg_id;
  if v_status is null then
    return coalesce(new, old);
  end if;

  -- Valor do orçamento mais recente não cancelado/perdido (fallback para qualquer não cancelado)
  select valor into v_valor_orc
    from orcamentos
   where negociacao_id = v_neg_id and status <> 'Cancelado'
   order by (status = 'Aprovado') desc, criado_em desc
   limit 1;

  -- Caso A: EXCLUSÃO de orçamento
  if tg_op = 'DELETE' then
    if old.status = 'Aprovado' and v_status = 'Fechou' then
      select valor, descricao, decidido_em into v_outro_aprovado
        from orcamentos
       where negociacao_id = v_neg_id and status = 'Aprovado'
       order by criado_em desc
       limit 1;

      if v_outro_aprovado is not null then
        update negociacoes set
          valor_fechado = v_outro_aprovado.valor,
          valor_orcamento = v_outro_aprovado.valor,
          servico = case when trim(coalesce(v_outro_aprovado.descricao, '')) <> '' then v_outro_aprovado.descricao else servico end,
          ultima_interacao = v_hoje
        where id = v_neg_id;
      else
        select exists (
          select 1 from orcamentos
           where negociacao_id = v_neg_id and status in ('Enviado', 'Em negociação')
        ) into v_tem_enviado;

        update negociacoes set
          status = (case when v_tem_enviado then 'Follow-up' else 'Orçamento' end)::status_negociacao,
          valor_fechado = 0,
          data_fechamento = null,
          valor_orcamento = coalesce(v_valor_orc, 0),
          ultima_interacao = v_hoje
        where id = v_neg_id;
      end if;
    else
      update negociacoes set
        valor_orcamento = coalesce(v_valor_orc, 0)
      where id = v_neg_id and valor_orcamento <> coalesce(v_valor_orc, 0);
    end if;

    return old;
  end if;

  -- Caso B: Orçamento APROVADO -> sempre sincroniza valor_fechado, servico e status Fechou
  if new.status = 'Aprovado' then
    update negociacoes set
      status = 'Fechou',
      valor_fechado = new.valor,
      valor_orcamento = new.valor,
      data_fechamento = coalesce(new.decidido_em, data_fechamento, v_hoje),
      servico = case when trim(coalesce(new.descricao, '')) <> '' then new.descricao else servico end,
      motivo_perda = null,
      ultima_interacao = v_hoje
    where id = v_neg_id;

    if v_status <> 'Fechou' then
      insert into historico_negociacao (negociacao_id, data, texto, criado_por)
      values (v_neg_id, v_hoje, 'Orçamento aprovado (R$ ' || to_char(new.valor, 'FM999G999G990D00') || ')', auth.uid());
    elsif tg_op = 'UPDATE' and old.valor <> new.valor then
      insert into historico_negociacao (negociacao_id, data, texto, criado_por)
      values (v_neg_id, v_hoje, 'Valor da venda atualizado de R$ ' || to_char(old.valor, 'FM999G999G990D00') || ' para R$ ' || to_char(new.valor, 'FM999G999G990D00'), auth.uid());
    end if;
    return new;
  end if;

  -- Caso C: Orçamento que estava APROVADO foi CANCELADO, PERDIDO ou reaberto
  if tg_op = 'UPDATE' and old.status = 'Aprovado' and new.status <> 'Aprovado' and v_status = 'Fechou' then
    select valor, descricao into v_outro_aprovado
      from orcamentos
     where negociacao_id = v_neg_id and id <> new.id and status = 'Aprovado'
     order by criado_em desc
     limit 1;

    if v_outro_aprovado is not null then
      update negociacoes set
        valor_fechado = v_outro_aprovado.valor,
        valor_orcamento = v_outro_aprovado.valor,
        servico = case when trim(coalesce(v_outro_aprovado.descricao, '')) <> '' then v_outro_aprovado.descricao else servico end,
        ultima_interacao = v_hoje
      where id = v_neg_id;
      return new;
    end if;

    if new.status in ('Cancelado', 'Perdido') then
      update negociacoes set
        status = 'Não fechou',
        valor_fechado = 0,
        data_fechamento = null,
        motivo_perda = coalesce(new.motivo_perda, 'Adiou a decisão'::motivo_perda),
        valor_orcamento = coalesce(v_valor_orc, new.valor, 0),
        ultima_interacao = v_hoje
      where id = v_neg_id;

      insert into historico_negociacao (negociacao_id, data, texto, criado_por)
      values (v_neg_id, v_hoje, 'Venda cancelada (' || coalesce(new.motivo_perda::text, 'Desistência') || ')', auth.uid());
      return new;
    else
      -- Voltou para Rascunho / Pendente / Enviado / Em negociação
      update negociacoes set
        status = (case when new.status in ('Enviado', 'Em negociação') then 'Follow-up' else 'Orçamento' end)::status_negociacao,
        valor_fechado = 0,
        data_fechamento = null,
        valor_orcamento = coalesce(v_valor_orc, new.valor, 0),
        ultima_interacao = v_hoje
      where id = v_neg_id;
      return new;
    end if;
  end if;

  -- Caso D: Demais transições normais de orçamento
  v_novo_status := v_status;

  if new.status in ('Rascunho', 'Pendente') and v_status in ('Novo', 'Visita') then
    v_novo_status := 'Orçamento';
  elsif new.status in ('Enviado', 'Em negociação') and v_status in ('Novo', 'Visita', 'Orçamento') then
    v_novo_status := 'Follow-up';
  elsif new.status in ('Perdido', 'Cancelado') and v_status not in ('Fechou', 'Não fechou') then
    select count(*) into v_abertos
      from orcamentos
     where negociacao_id = v_neg_id
       and id <> new.id
       and status in ('Rascunho', 'Pendente', 'Enviado', 'Em negociação');

    if v_abertos = 0 then
      update negociacoes set
        status = 'Não fechou',
        motivo_perda = coalesce(new.motivo_perda, 'Sem resposta'::motivo_perda),
        valor_orcamento = coalesce(v_valor_orc, valor_orcamento),
        ultima_interacao = v_hoje
      where id = v_neg_id;

      insert into historico_negociacao (negociacao_id, data, texto, criado_por)
      values (v_neg_id, v_hoje, 'Orçamento ' || lower(new.status) || ': ' || coalesce(new.motivo_perda::text, 'Sem resposta'), auth.uid());
      return new;
    end if;
  end if;

  update negociacoes set
    status = v_novo_status::status_negociacao,
    valor_orcamento = coalesce(v_valor_orc, 0),
    ultima_interacao = case when v_novo_status <> v_status then v_hoje else ultima_interacao end
  where id = v_neg_id
    and (status::text <> v_novo_status or valor_orcamento <> coalesce(v_valor_orc, 0));

  if v_novo_status <> v_status then
    insert into historico_negociacao (negociacao_id, data, texto, criado_por)
    values (v_neg_id, v_hoje,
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
  after insert or update or delete on orcamentos
  for each row execute function trg_orcamento_after_fn();

-- 4. Correção retroativa dos dados já salvos no banco:
-- 4a) Negociações que ficaram em 'Fechou', mas têm orçamentos e NENHUM aprovado (todos cancelados/perdidos)
update negociacoes n set
  status = 'Não fechou',
  valor_fechado = 0,
  data_fechamento = null,
  motivo_perda = coalesce(
    (select o.motivo_perda from orcamentos o where o.negociacao_id = n.id and o.motivo_perda is not null order by o.atualizado_em desc limit 1),
    'Adiou a decisão'::motivo_perda
  )
where n.status = 'Fechou'
  and exists (select 1 from orcamentos o where o.negociacao_id = n.id)
  and not exists (select 1 from orcamentos o where o.negociacao_id = n.id and o.status = 'Aprovado');

-- 4b) Negociações em 'Fechou' cujo orçamento aprovado mais recente tem valor diferente de valor_fechado
update negociacoes n set
  valor_fechado = o.valor,
  valor_orcamento = o.valor,
  servico = case when trim(coalesce(o.descricao, '')) <> '' then o.descricao else n.servico end
from (
  select distinct on (negociacao_id) negociacao_id, valor, descricao
  from orcamentos
  where status = 'Aprovado'
  order by negociacao_id, atualizado_em desc, criado_em desc
) o
where n.id = o.negociacao_id
  and n.status = 'Fechou'
  and (n.valor_fechado <> o.valor or (trim(coalesce(o.descricao, '')) <> '' and n.servico <> o.descricao));
