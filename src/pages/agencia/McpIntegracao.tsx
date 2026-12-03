import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { fdatetime } from '../../lib/format';

interface McpTokenRow {
  id: string;
  nome: string;
  token_prefix: string;
  ativo: boolean;
  ultimo_uso: string | null;
  total_chamadas: number;
  criado_em: string;
}

interface McpLogRow {
  id: string;
  ferramenta: string;
  argumentos: Record<string, any>;
  sucesso: boolean;
  erro: string | null;
  criado_em: string;
}

async function gerarTokenSeguro() {
  const bytes = new Uint8Array(24);
  window.crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const token = `sd_mcp_${hex}`;

  const enc = new TextEncoder().encode(token);
  const hashBuf = await window.crypto.subtle.digest('SHA-256', enc);
  const hash = Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return { token, hash, prefix: token.slice(0, 15) + '…' };
}

const FERRAMENTAS_RESUMO = [
  { nome: 'resumo_executivo', tipo: 'Leitura', desc: 'Raio-X de todos os clientes: metas, faturamento, comissão e atrasos.' },
  { nome: 'analise_comercial', tipo: 'Leitura', desc: 'Ciclo médio, follow-ups por nº de chamadas, perdas e conversão por canal.' },
  { nome: 'listar_clientes / leads / orcamentos / usuarios', tipo: 'Leitura', desc: 'Consulta detalhada com filtros de status, origem, busca e período.' },
  { nome: 'consultar_atividades', tipo: 'Leitura', desc: 'Auditoria do que cada vendedora fez no painel.' },
  { nome: 'criar_leads_em_lote', tipo: 'Escrita', desc: 'Cadastra ou atualiza dezenas de leads de uma vez.' },
  { nome: 'mover_leads_em_lote', tipo: 'Escrita', desc: 'Avança leads no pipeline, fecha vendas ou marca perdas em lote.' },
  { nome: 'criar_ou_atualizar_orcamento', tipo: 'Escrita', desc: 'Cria/envia/aprova/cancela orçamentos (ativa follow-up automático).' },
  { nome: 'registrar_followup', tipo: 'Escrita', desc: 'Registra tentativa de contato e renova o ciclo de X dias.' },
  { nome: 'registrar_venda_cliente_antigo', tipo: 'Escrita', desc: 'Registra venda direta com tag Cliente antigo.' },
  { nome: 'criar_ou_atualizar_cliente / gerenciar_usuario', tipo: 'Admin', desc: 'Gerencia empresas, logins, suspensões e troca de senhas.' },
];

export const McpIntegracao: React.FC = () => {
  const { perfil } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [modalNovo, setModalNovo] = useState(false);
  const [nomeToken, setNomeToken] = useState('Claude Superadmin');
  const [criando, setCriando] = useState(false);
  const [tokenRecemCriado, setTokenRecemCriado] = useState<string | null>(null);

  const [statusCheck, setStatusCheck] = useState<{
    ok: boolean;
    envReady: boolean;
    toolsCount?: number;
    msg: string;
  } | null>(null);
  const [testando, setTestando] = useState(false);

  const endpointUrl = `${window.location.origin}/api/mcp`;

  const { data: tokens = [], isLoading: loadingTokens } = useQuery({
    queryKey: ['mcp_tokens'],
    enabled: perfil?.papel === 'superadmin',
    queryFn: async () => {
      const { data, error } = await supabase
        .from('mcp_tokens')
        .select('id, nome, token_prefix, ativo, ultimo_uso, total_chamadas, criado_em')
        .order('criado_em', { ascending: false });
      if (error) throw error;
      return (data || []) as McpTokenRow[];
    },
  });

  const { data: logs = [] } = useQuery({
    queryKey: ['mcp_logs'],
    enabled: perfil?.papel === 'superadmin',
    queryFn: async () => {
      const { data, error } = await supabase
        .from('mcp_logs')
        .select('id, ferramenta, argumentos, sucesso, erro, criado_em')
        .order('criado_em', { ascending: false })
        .limit(25);
      if (error) throw error;
      return (data || []) as McpLogRow[];
    },
  });

  if (perfil?.papel !== 'superadmin') {
    return (
      <div className="card p-8 text-center text-sm text-muted">
        Acesso restrito ao Superadmin.
      </div>
    );
  }

  const copiar = async (texto: string, label = 'Copiado!') => {
    try {
      await navigator.clipboard.writeText(texto);
      showToast(label);
    } catch {
      showToast('Não foi possível copiar automaticamente.');
    }
  };

  const handleTestarServidor = async () => {
    setTestando(true);
    try {
      const resp = await fetch('/api/mcp');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = await resp.json();
      setStatusCheck({
        ok: Boolean(json.ok),
        envReady: Boolean(json.env_ready),
        toolsCount: json.tools_count,
        msg: json.env_ready
          ? `Servidor online com ${json.tools_count} ferramentas prontas!`
          : 'Servidor online, mas falta adicionar SUPABASE_SERVICE_ROLE_KEY na Vercel.',
      });
    } catch {
      setStatusCheck({
        ok: false,
        envReady: false,
        msg: 'Endpoint /api/mcp ainda não está ativo neste ambiente (funciona após deploy na Vercel).',
      });
    } finally {
      setTestando(false);
    }
  };

  const handleGerarToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nomeToken.trim()) return;
    setCriando(true);
    try {
      const { token, hash, prefix } = await gerarTokenSeguro();
      const { error } = await supabase.from('mcp_tokens').insert({
        nome: nomeToken.trim(),
        token_hash: hash,
        token_prefix: prefix,
        ativo: true,
        criado_por: perfil.id,
      });
      if (error) throw error;
      setTokenRecemCriado(token);
      setModalNovo(false);
      setNomeToken('Claude Superadmin');
      queryClient.invalidateQueries({ queryKey: ['mcp_tokens'] });
      showToast('Token MCP gerado! Copie agora antes de fechar.');
    } catch (err: any) {
      showToast(err.message || 'Erro ao gerar token. Verifique se rodou a migração 0009.');
    } finally {
      setCriando(false);
    }
  };

  const handleToggleToken = async (t: McpTokenRow) => {
    const { error } = await supabase
      .from('mcp_tokens')
      .update({ ativo: !t.ativo })
      .eq('id', t.id);
    if (error) {
      showToast(error.message);
      return;
    }
    showToast(t.ativo ? 'Token revogado' : 'Token reativado');
    queryClient.invalidateQueries({ queryKey: ['mcp_tokens'] });
  };

  const handleExcluirToken = async (t: McpTokenRow) => {
    if (!window.confirm(`Excluir definitivamente o token "${t.nome}"?`)) return;
    const { error } = await supabase.from('mcp_tokens').delete().eq('id', t.id);
    if (error) {
      showToast(error.message);
      return;
    }
    showToast('Token excluído');
    queryClient.invalidateQueries({ queryKey: ['mcp_tokens'] });
  };

  const urlComToken = tokenRecemCriado ? `${endpointUrl}?token=${tokenRecemCriado}` : `${endpointUrl}?token=SEU_TOKEN_AQUI`;

  const configClaudeCode = JSON.stringify(
    {
      mcpServers: {
        'santos-digital-crm': {
          type: 'http',
          url: endpointUrl,
          headers: {
            Authorization: `Bearer ${tokenRecemCriado || 'SEU_TOKEN_AQUI'}`,
          },
        },
      },
    },
    null,
    2
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">Integrações MCP (Claude)</h1>
          <p className="text-muted text-xs mt-1">
            Conecte seu Claude diretamente ao CRM com poder total de Superadmin para monitorar e operar em lote.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={handleTestarServidor} disabled={testando} className="btn">
            {testando ? 'Testando...' : 'Testar servidor'}
          </button>
          <button onClick={() => setModalNovo(true)} className="btn btn-primary">
            <Icon name="plus" size={16} /> Gerar token MCP
          </button>
        </div>
      </div>

      {/* Resultado do teste de servidor */}
      {statusCheck && (
        <div
          className={`p-3 rounded-xl border text-xs font-medium ${
            statusCheck.ok && statusCheck.envReady
              ? 'bg-good-soft/40 border-good/30 text-good'
              : 'bg-warn-soft/40 border-warn/30 text-warn'
          }`}
        >
          {statusCheck.msg}
        </div>
      )}

      {/* Token recém-gerado (exibido 1 única vez) */}
      {tokenRecemCriado && (
        <div className="card border-accent bg-accent-soft/20 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-ink">
                Seu novo Token MCP (salve agora — não será exibido novamente)
              </h2>
              <p className="text-xs text-muted mt-0.5">
                Use a <b>URL direta</b> no Claude Web/Mobile (Settings → Connectors → Add custom connector) ou o <b>JSON</b> no Claude Code / Desktop.
              </p>
            </div>
            <button onClick={() => setTokenRecemCriado(null)} className="btn btn-sm">
              Fechar aviso
            </button>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-muted">URL direta (Claude Web / Mobile):</div>
            <div className="flex items-center gap-2">
              <code className="flex-1 bg-bg border border-line rounded-lg px-3 py-2 text-xs text-ink break-all">
                {urlComToken}
              </code>
              <button onClick={() => copiar(urlComToken, 'URL com token copiada!')} className="btn btn-sm btn-primary flex-none">
                Copiar URL
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-muted">JSON (Claude Code / Desktop):</span>
              <button onClick={() => copiar(configClaudeCode, 'JSON copiado!')} className="btn btn-sm">
                Copiar JSON
              </button>
            </div>
            <pre className="bg-bg border border-line rounded-lg p-3 text-[11px] text-ink overflow-x-auto">
              {configClaudeCode}
            </pre>
          </div>
        </div>
      )}

      {/* Endpoint & Instruções rápidas */}
      <div className="card space-y-3">
        <h2 className="text-sm font-bold text-ink">Endereço do servidor MCP</h2>
        <div className="flex flex-wrap items-center gap-2">
          <code className="flex-1 bg-bg border border-line rounded-lg px-3 py-2 text-xs text-ink">
            {endpointUrl}
          </code>
          <button onClick={() => copiar(endpointUrl, 'Endpoint copiado!')} className="btn btn-sm">
            Copiar URL
          </button>
        </div>
        <p className="text-xs text-muted leading-relaxed">
          Na Vercel, adicione a variável <b>Secret</b> <code className="text-ink">SUPABASE_SERVICE_ROLE_KEY</code>{' '}
          (encontrada no Supabase em <b>Project Settings → API → service_role</b>) e faça <b>Redeploy</b>.
          Depois gere um token acima e cole a URL no seu Claude.
        </p>
      </div>

      {/* Tokens cadastrados */}
      <div className="card">
        <h2 className="text-sm font-bold text-ink mb-3">Tokens de acesso ({tokens.length})</h2>
        {loadingTokens ? (
          <div className="text-center py-6 text-xs text-muted">Carregando tokens...</div>
        ) : !tokens.length ? (
          <div className="text-center py-6 text-xs text-muted">
            Nenhum token gerado ainda. Clique em <b>Gerar token MCP</b> para conectar seu Claude.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-line text-xs font-semibold text-muted">
                  <th className="py-2 px-3">Nome</th>
                  <th className="py-2 px-3">Prefixo</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Último uso</th>
                  <th className="py-2 px-3 text-right">Chamadas</th>
                  <th className="py-2 px-3 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line2">
                {tokens.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 px-3 font-semibold text-ink text-xs">{t.nome}</td>
                    <td className="py-2.5 px-3 text-xs text-muted font-mono">{t.token_prefix}</td>
                    <td className="py-2.5 px-3">
                      <span className={`pill ${t.ativo ? 'pill-good' : 'pill-bad'}`}>
                        {t.ativo ? 'Ativo' : 'Revogado'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-muted">
                      {t.ultimo_uso ? fdatetime(t.ultimo_uso) : 'Nunca usado'}
                    </td>
                    <td className="py-2.5 px-3 text-right num text-xs">{t.total_chamadas}</td>
                    <td className="py-2.5 px-3 text-right space-x-1.5 whitespace-nowrap">
                      <button onClick={() => handleToggleToken(t)} className="btn btn-sm">
                        {t.ativo ? 'Revogar' : 'Reativar'}
                      </button>
                      <button onClick={() => handleExcluirToken(t)} className="btn btn-sm btn-danger">
                        Excluir
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Ferramentas disponíveis + Auditoria */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card">
          <h2 className="text-sm font-bold text-ink mb-3">Poderes liberados para o Claude (15 ferramentas)</h2>
          <div className="divide-y divide-line2">
            {FERRAMENTAS_RESUMO.map((f) => (
              <div key={f.nome} className="py-2 flex items-start justify-between gap-2">
                <div>
                  <code className="text-xs font-bold text-ink">{f.nome}</code>
                  <p className="text-[11px] text-muted mt-0.5">{f.desc}</p>
                </div>
                <span
                  className={`pill flex-none ${
                    f.tipo === 'Leitura' ? 'pill-info' : f.tipo === 'Escrita' ? 'pill-warn' : 'pill-acc'
                  }`}
                >
                  {f.tipo}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-ink">Últimas ações do Claude</h2>
            <button
              onClick={() => queryClient.invalidateQueries({ queryKey: ['mcp_logs'] })}
              className="btn btn-sm"
            >
              Atualizar
            </button>
          </div>
          {!logs.length ? (
            <div className="text-center py-8 text-xs text-muted">
              Nenhuma chamada registrada ainda. Assim que o Claude consultar ou editar o CRM, aparece aqui.
            </div>
          ) : (
            <div className="divide-y divide-line2 max-h-[420px] overflow-y-auto">
              {logs.map((l) => (
                <div key={l.id} className="py-2 text-xs flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <code className="font-bold text-ink">{l.ferramenta}</code>
                    {l.erro && <div className="text-bad text-[11px] mt-0.5">{l.erro}</div>}
                    <div className="text-[10px] text-muted mt-0.5">{fdatetime(l.criado_em)}</div>
                  </div>
                  <span className={`pill flex-none ${l.sucesso ? 'pill-good' : 'pill-bad'}`}>
                    {l.sucesso ? 'OK' : 'Erro'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Modal gerar novo token */}
      <Modal
        isOpen={modalNovo}
        onClose={() => setModalNovo(false)}
        title="Gerar novo token MCP"
        subtitle="Este token dá acesso total de Superadmin ao CRM via protocolo MCP."
      >
        <form onSubmit={handleGerarToken} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="mcp-nome">
              Identificação do token *
            </label>
            <input
              id="mcp-nome"
              type="text"
              required
              value={nomeToken}
              onChange={(e) => setNomeToken(e.target.value)}
              className="input-field text-sm"
              placeholder="Ex.: Claude Web, Claude Desktop"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-line">
            <button type="button" onClick={() => setModalNovo(false)} className="btn btn-sm">
              Cancelar
            </button>
            <button type="submit" disabled={criando} className="btn btn-sm btn-primary">
              {criando ? 'Gerando...' : 'Gerar token'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
