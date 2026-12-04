-- ==============================================================================
-- 0009_mcp_tokens.sql
-- Tabelas para autenticação e auditoria do Servidor MCP do Superadmin
-- ==============================================================================

create table if not exists mcp_tokens (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  token_hash text not null unique,
  token_prefix text not null,
  ativo boolean not null default true,
  ultimo_uso timestamptz,
  total_chamadas integer not null default 0,
  criado_por uuid references perfis(id) on delete set null,
  criado_em timestamptz not null default now()
);

create table if not exists mcp_logs (
  id uuid primary key default gen_random_uuid(),
  token_id uuid references mcp_tokens(id) on delete set null,
  ferramenta text not null,
  argumentos jsonb not null default '{}'::jsonb,
  sucesso boolean not null default true,
  erro text,
  criado_em timestamptz not null default now()
);

create index if not exists idx_mcp_tokens_hash on mcp_tokens(token_hash);
create index if not exists idx_mcp_logs_criado on mcp_logs(criado_em desc);

alter table mcp_tokens enable row level security;
alter table mcp_logs enable row level security;

-- Apenas o Superadmin pode visualizar, criar, revogar e auditar tokens MCP
drop policy if exists "superadmin_mcp_tokens" on mcp_tokens;
create policy "superadmin_mcp_tokens"
  on mcp_tokens
  for all
  to authenticated
  using (eh_superadmin())
  with check (eh_superadmin());

drop policy if exists "superadmin_mcp_logs" on mcp_logs;
create policy "superadmin_mcp_logs"
  on mcp_logs
  for select
  to authenticated
  using (eh_superadmin());

-- Garantir permissões para o papel service_role (usado pelo /api/mcp na Vercel)
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

