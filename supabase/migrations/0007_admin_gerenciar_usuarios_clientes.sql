-- ==============================================================================
-- 0007_admin_gerenciar_usuarios_clientes.sql
-- Funções administrativas: alterar senha, editar login, excluir login e
-- excluir cliente (com todos os dados e acessos vinculados).
-- ==============================================================================

create extension if not exists "pgcrypto";

-- ------------------------------------------------------------------------------
-- Helper: verifica se quem chama pode gerenciar o usuário alvo
-- ------------------------------------------------------------------------------
create or replace function public.pode_gerenciar_usuario(p_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_caller papel;
  v_caller_cliente uuid;
  v_alvo_papel papel;
  v_alvo_cliente uuid;
begin
  v_caller := eu_papel();
  v_caller_cliente := eu_cliente();

  select papel, cliente_id into v_alvo_papel, v_alvo_cliente
  from public.perfis where id = p_user_id;

  if v_alvo_papel is null then
    return false;
  end if;

  if v_caller = 'superadmin' then
    return true;
  end if;

  if v_caller = 'agencia' then
    return v_alvo_papel in ('admin_cliente', 'comercial', 'visualizador');
  end if;

  if v_caller = 'admin_cliente' then
    return v_alvo_papel in ('comercial', 'visualizador')
       and v_alvo_cliente = v_caller_cliente;
  end if;

  return false;
end;
$$;

-- ------------------------------------------------------------------------------
-- 1. Alterar senha de um usuário
-- ------------------------------------------------------------------------------
create or replace function public.admin_alterar_senha(
  p_user_id uuid,
  p_nova_senha text
)
returns void
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_nome text;
  v_cliente uuid;
begin
  if p_user_id <> auth.uid() and not public.pode_gerenciar_usuario(p_user_id) then
    raise exception 'Você não tem permissão para alterar a senha deste usuário.';
  end if;

  if p_nova_senha is null or length(p_nova_senha) < 6 then
    raise exception 'A senha precisa ter no mínimo 6 caracteres.';
  end if;

  update auth.users
     set encrypted_password = extensions.crypt(p_nova_senha, extensions.gen_salt('bf')),
         updated_at = now()
   where id = p_user_id;

  select nome, cliente_id into v_nome, v_cliente from public.perfis where id = p_user_id;

  insert into public.log_atividade (cliente_id, usuario_id, texto)
  values (v_cliente, auth.uid(), 'alterou a senha de acesso de <b>' || coalesce(v_nome, '') || '</b>');
end;
$$;

-- ------------------------------------------------------------------------------
-- 2. Editar dados do login (nome, e-mail, papel, cliente)
-- ------------------------------------------------------------------------------
create or replace function public.admin_atualizar_usuario(
  p_user_id uuid,
  p_nome text,
  p_email text,
  p_papel papel,
  p_cliente_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_caller papel;
  v_email text;
begin
  v_caller := eu_papel();

  if not public.pode_gerenciar_usuario(p_user_id) then
    raise exception 'Você não tem permissão para editar este usuário.';
  end if;

  if v_caller <> 'superadmin' and p_papel in ('superadmin', 'agencia') then
    raise exception 'Apenas o superadmin pode conceder papéis de agência/superadmin.';
  end if;

  if v_caller = 'admin_cliente' then
    if p_papel not in ('comercial', 'visualizador') or p_cliente_id is distinct from eu_cliente() then
      raise exception 'Admin do cliente só pode gerenciar comerciais e visualizadores da própria empresa.';
    end if;
  end if;

  if p_papel in ('admin_cliente', 'comercial', 'visualizador') and p_cliente_id is null then
    raise exception 'Usuários de cliente precisam estar vinculados a uma empresa.';
  end if;

  v_email := lower(trim(p_email));
  if v_email is null or v_email = '' then
    raise exception 'Informe o e-mail.';
  end if;

  if exists (select 1 from auth.users where lower(email) = v_email and id <> p_user_id) then
    raise exception 'Já existe outro usuário com este e-mail.';
  end if;

  update auth.users
     set email = v_email,
         raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
           || jsonb_build_object('nome', p_nome, 'papel', p_papel, 'cliente_id', p_cliente_id),
         updated_at = now()
   where id = p_user_id;

  update auth.identities
     set identity_data = coalesce(identity_data, '{}'::jsonb) || jsonb_build_object('email', v_email),
         updated_at = now()
   where user_id = p_user_id and provider = 'email';

  update public.perfis
     set nome = trim(p_nome),
         email = v_email,
         papel = p_papel,
         cliente_id = case when p_papel in ('superadmin', 'agencia') then null else p_cliente_id end
   where id = p_user_id;
end;
$$;

-- ------------------------------------------------------------------------------
-- 3. Excluir um login
-- ------------------------------------------------------------------------------
create or replace function public.admin_excluir_usuario(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_nome text;
  v_cliente uuid;
begin
  if p_user_id = auth.uid() then
    raise exception 'Você não pode excluir o seu próprio login.';
  end if;

  if not public.pode_gerenciar_usuario(p_user_id) then
    raise exception 'Você não tem permissão para excluir este usuário.';
  end if;

  select nome, cliente_id into v_nome, v_cliente from public.perfis where id = p_user_id;

  -- perfis é removido em cascata; negociações ficam sem responsável (set null)
  delete from auth.users where id = p_user_id;
  delete from public.perfis where id = p_user_id;

  if v_cliente is not null and exists (select 1 from public.clientes where id = v_cliente) then
    insert into public.log_atividade (cliente_id, usuario_id, texto)
    values (v_cliente, auth.uid(), 'excluiu o login de <b>' || coalesce(v_nome, '') || '</b>');
  end if;
end;
$$;

-- ------------------------------------------------------------------------------
-- 4. Excluir cliente (empresa) com todos os dados e logins vinculados
-- ------------------------------------------------------------------------------
create or replace function public.admin_excluir_cliente(p_cliente_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if eu_papel() <> 'superadmin' then
    raise exception 'Apenas o superadmin pode excluir clientes.';
  end if;

  if not exists (select 1 from public.clientes where id = p_cliente_id) then
    raise exception 'Cliente não encontrado.';
  end if;

  -- Remove os logins vinculados à empresa
  delete from auth.users
   where id in (select id from public.perfis where cliente_id = p_cliente_id);

  -- Remove a empresa (contatos, negociações, histórico, faturamento,
  -- comissões e logs são removidos em cascata)
  delete from public.clientes where id = p_cliente_id;
end;
$$;

grant execute on function public.pode_gerenciar_usuario(uuid) to authenticated;
grant execute on function public.admin_alterar_senha(uuid, text) to authenticated;
grant execute on function public.admin_atualizar_usuario(uuid, text, text, papel, uuid) to authenticated;
grant execute on function public.admin_excluir_usuario(uuid) to authenticated;
grant execute on function public.admin_excluir_cliente(uuid) to authenticated;
