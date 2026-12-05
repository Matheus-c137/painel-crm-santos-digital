import React, { useState } from 'react';
import { useClientes, useUsuarios } from '../../queries';
import { brl, ini } from '../../lib/format';
import { Cliente, Perfil } from '../../types';
import { PAPEL_LABELS } from '../../lib/constantes';
import { EditarUsuarioModal } from '../../components/EditarUsuarioModal';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { useAuth } from '../../auth/AuthContext';
import { supabase } from '../../lib/supabase';
import { useToast } from '../../components/Toast';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';

export const Clientes: React.FC = () => {
  const { data: clientes = [], isLoading } = useClientes();
  const { perfil } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Form state
  const [nome, setNome] = useState('');
  const [segmento, setSegmento] = useState('');
  const [servicosStr, setServicosStr] = useState('');
  const [investimento, setInvestimento] = useState('0');
  const [meta, setMeta] = useState('0');
  const [comissao, setComissao] = useState('1');
  const [followupDias, setFollowupDias] = useState('7');
  const [saving, setSaving] = useState(false);

  const isSuperadmin = perfil?.papel === 'superadmin';

  const { data: usuarios = [] } = useUsuarios();
  const [acessosCliente, setAcessosCliente] = useState<Cliente | null>(null);
  const [editandoUsuario, setEditandoUsuario] = useState<Perfil | null>(null);
  const [excluirCliente, setExcluirCliente] = useState<Cliente | null>(null);
  const [confirmaNome, setConfirmaNome] = useState('');
  const [excluindo, setExcluindo] = useState(false);

  const acessosDoCliente = acessosCliente
    ? usuarios.filter((u) => u.cliente_id === acessosCliente.id)
    : [];

  const handleExcluirCliente = async () => {
    if (!excluirCliente) return;
    setExcluindo(true);
    try {
      const { error } = await supabase.rpc('admin_excluir_cliente', {
        p_cliente_id: excluirCliente.id,
      });
      if (error) throw error;
      showToast(`Cliente ${excluirCliente.nome} excluído`);
      setExcluirCliente(null);
      queryClient.invalidateQueries({ queryKey: ['clientes'] });
      queryClient.invalidateQueries({ queryKey: ['usuarios'] });
    } catch (err: any) {
      showToast(err.message || 'Erro ao excluir cliente.');
    } finally {
      setExcluindo(false);
    }
  };

  const handleOpenCreate = () => {
    setEditingId(null);
    setNome('');
    setSegmento('');
    setServicosStr('');
    setInvestimento('0');
    setMeta('0');
    setComissao('1');
    setFollowupDias('7');
    setModalOpen(true);
  };

  const handleOpenEdit = (c: any) => {
    setEditingId(c.id);
    setNome(c.nome);
    setSegmento(c.segmento);
    setServicosStr(c.servicos.join(', '));
    setInvestimento(String(c.investimento_mensal || 0));
    setMeta(String(c.meta_mensal || 0));
    setComissao(String(c.percentual_comissao ?? 1));
    setFollowupDias(String(c.followup_dias ?? 7));
    setModalOpen(true);
  };

  const handleToggleAtivo = async (c: any) => {
    try {
      const { error } = await supabase
        .from('clientes')
        .update({ ativo: !c.ativo })
        .eq('id', c.id);

      if (error) throw error;
      showToast(c.ativo ? 'Cliente pausado' : 'Cliente reativado');
      queryClient.invalidateQueries({ queryKey: ['clientes'] });
    } catch (err: any) {
      showToast(err.message || 'Erro ao alterar status.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nome.trim()) {
      showToast('Informe o nome da empresa.');
      return;
    }
    const norm = (s: string) =>
      s
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

    const duplicado = clientes.find(
      (c) => c.id !== editingId && norm(c.nome) === norm(nome)
    );
    if (duplicado) {
      showToast(`Já existe um cliente cadastrado com o nome "${duplicado.nome}".`);
      return;
    }
    const servicos = servicosStr.split(',').map((s) => s.trim()).filter(Boolean);
    if (!servicos.length) {
      showToast('Informe ao menos um serviço.');
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        // Atualizar
        const { error } = await supabase
          .from('clientes')
          .update({
            nome,
            segmento: segmento || 'Sem segmento',
            servicos,
            investimento_mensal: Number(investimento) || 0,
            meta_mensal: Number(meta) || 0,
            followup_dias: Math.max(1, Math.min(90, Number(followupDias) || 7)),
          })
          .eq('id', editingId);

        if (error) throw error;

        // Se superadmin, atualizar comissão se tabela permitir
        if (isSuperadmin) {
          await supabase
            .from('comissao_config')
            .upsert({
              cliente_id: editingId,
              percentual: Number(comissao) || 1,
            });
        }
        showToast('Cliente atualizado');
      } else {
        // Criar
        const { data, error } = await supabase
          .from('clientes')
          .insert({
            nome,
            segmento: segmento || 'Sem segmento',
            servicos,
            investimento_mensal: Number(investimento) || 0,
            meta_mensal: Number(meta) || 0,
            followup_dias: Math.max(1, Math.min(90, Number(followupDias) || 7)),
            ativo: true,
          })
          .select()
          .single();

        if (error) throw error;

        if (isSuperadmin && data) {
          await supabase.from('comissao_config').insert({
            cliente_id: data.id,
            percentual: Number(comissao) || 1,
          });
        }
        showToast('Cliente criado');
      }

      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['clientes'] });
    } catch (err: any) {
      showToast(err.message || 'Erro ao salvar cliente.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">Clientes</h1>
          <p className="text-muted text-xs mt-1">
            Crie, edite e pause os painéis dos seus clientes.
          </p>
        </div>
        {isSuperadmin && (
          <button onClick={handleOpenCreate} className="btn btn-primary">
            <Icon name="plus" size={16} /> Novo cliente
          </button>
        )}
      </div>

      <div className="card">
        {isLoading ? (
          <div className="text-center py-8 text-muted text-xs">Carregando clientes...</div>
        ) : !clientes.length ? (
          <div className="text-center py-8 text-muted text-xs">Nenhum cliente cadastrado.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-line text-xs font-semibold text-muted">
                  <th className="py-2.5 px-3">Cliente</th>
                  <th className="py-2.5 px-3">Status</th>
                  {isSuperadmin && <th className="py-2.5 px-3 text-right">Comissão</th>}
                  <th className="py-2.5 px-3 text-right">Meta mensal</th>
                  <th className="py-2.5 px-3 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line2">
                {clientes.map((c) => (
                  <tr key={c.id} className="hover:bg-bg/50 transition-colors">
                    <td className="py-3 px-3">
                      <b className="block text-ink text-sm leading-snug">{c.nome}</b>
                      <span className="text-muted text-xs">{c.segmento}</span>
                    </td>
                    <td className="py-3 px-3">
                      <span className={`pill ${c.ativo ? 'pill-good' : 'pill-n'}`}>
                        {c.ativo ? 'Ativo' : 'Pausado'}
                      </span>
                    </td>
                    {isSuperadmin && (
                      <td className="py-3 px-3 text-right num text-xs">
                        {c.percentual_comissao != null
                          ? `${String(c.percentual_comissao).replace('.', ',')}%`
                          : '—'}
                      </td>
                    )}
                    <td className="py-3 px-3 text-right num text-xs">
                      {c.meta_mensal ? brl(c.meta_mensal) : '—'}
                    </td>
                    <td className="py-3 px-3 text-right space-x-1.5 whitespace-nowrap">
                      <Link to={`/c/${c.id}/pipeline`} className="btn btn-sm">
                        Abrir painel
                      </Link>
                      {isSuperadmin && (
                        <>
                          <button
                            onClick={() => setAcessosCliente(c)}
                            className="btn btn-sm"
                          >
                            Acessos
                          </button>
                          <button
                            onClick={() => handleOpenEdit(c)}
                            className="btn btn-sm"
                          >
                            Editar
                          </button>
                          <button
                            onClick={() => handleToggleAtivo(c)}
                            className={`btn btn-sm ${c.ativo ? 'btn-danger' : ''}`}
                          >
                            {c.ativo ? 'Pausar' : 'Reativar'}
                          </button>
                          <button
                            onClick={() => {
                              setExcluirCliente(c);
                              setConfirmaNome('');
                            }}
                            className="btn btn-sm btn-danger"
                            title="Excluir cliente"
                          >
                            Excluir
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Editar cliente' : 'Novo cliente'}
        subtitle={
          editingId
            ? 'Altere as informações do cliente.'
            : 'Cria um painel novo e vazio, pronto para receber usuários e leads.'
        }
      >
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="nome">
              Nome da empresa *
            </label>
            <input
              id="nome"
              type="text"
              required
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              className="input-field text-sm"
              placeholder="Ex.: Studio Santos"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="segmento">
              Segmento
            </label>
            <input
              id="segmento"
              type="text"
              value={segmento}
              onChange={(e) => setSegmento(e.target.value)}
              className="input-field text-sm"
              placeholder="Ex.: Películas e estética automotiva"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="servicos">
              Serviços (separados por vírgula) *
            </label>
            <input
              id="servicos"
              type="text"
              required
              value={servicosStr}
              onChange={(e) => setServicosStr(e.target.value)}
              className="input-field text-sm"
              placeholder="Ex.: Película térmica, PPF, Polimento"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-muted mb-1" htmlFor="investimento">
                Investimento mensal (R$)
              </label>
              <input
                id="investimento"
                type="number"
                min="0"
                value={investimento}
                onChange={(e) => setInvestimento(e.target.value)}
                className="input-field text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-muted mb-1" htmlFor="meta">
                Meta mensal de faturamento (R$)
              </label>
              <input
                id="meta"
                type="number"
                min="0"
                value={meta}
                onChange={(e) => setMeta(e.target.value)}
                className="input-field text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {isSuperadmin && (
              <div>
                <label className="block text-xs font-semibold text-muted mb-1" htmlFor="comissao">
                  Sua comissão sobre o faturamento (%)
                </label>
                <input
                  id="comissao"
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  value={comissao}
                  onChange={(e) => setComissao(e.target.value)}
                  className="input-field text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-muted mb-1" htmlFor="followup-dias">
                Ciclo de follow-up (dias)
              </label>
              <input
                id="followup-dias"
                type="number"
                min="1"
                max="90"
                value={followupDias}
                onChange={(e) => setFollowupDias(e.target.value)}
                className="input-field text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-line">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="btn btn-sm"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn btn-sm btn-primary"
            >
              {saving ? 'Salvando...' : editingId ? 'Salvar' : 'Criar cliente'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Acessos (logins) do cliente */}
      <Modal
        isOpen={!!acessosCliente}
        onClose={() => setAcessosCliente(null)}
        title={`Acessos · ${acessosCliente?.nome ?? ''}`}
        subtitle="Logins que entram no painel deste cliente. Edite dados, troque a senha ou exclua."
      >
        {!acessosDoCliente.length ? (
          <div className="text-center py-6 text-muted text-xs">
            Nenhum login criado para este cliente.{' '}
            <Link to="/agencia/usuarios" className="text-accent font-semibold">
              Criar login
            </Link>
          </div>
        ) : (
          <div className="divide-y divide-line2">
            {acessosDoCliente.map((u) => (
              <div key={u.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-[30px] h-[30px] rounded-full bg-gold-soft text-gold flex items-center justify-center text-xs font-bold flex-none">
                    {ini(u.nome)}
                  </div>
                  <div className="min-w-0">
                    <b className="block text-ink text-sm leading-snug truncate">{u.nome}</b>
                    <span className="text-muted text-xs truncate block">
                      {u.email} · {PAPEL_LABELS[u.papel]}
                      {u.status === 'suspenso' ? ' · Suspenso' : ''}
                    </span>
                  </div>
                </div>
                <button onClick={() => setEditandoUsuario(u)} className="btn btn-sm flex-none">
                  Editar / senha
                </button>
              </div>
            ))}
          </div>
        )}
      </Modal>

      <EditarUsuarioModal
        usuario={editandoUsuario}
        clientes={clientes}
        onClose={() => setEditandoUsuario(null)}
      />

      {/* Confirmação de exclusão do cliente */}
      <Modal
        isOpen={!!excluirCliente}
        onClose={() => setExcluirCliente(null)}
        title="Excluir cliente"
        subtitle="Esta ação é definitiva e não pode ser desfeita."
      >
        <div className="space-y-3.5">
          <div className="rounded-xl bg-bad-soft text-bad text-xs p-3 leading-relaxed">
            Serão apagados <b>todos</b> os leads, negociações, vendas, histórico e{' '}
            <b>todos os logins</b> vinculados a <b>{excluirCliente?.nome}</b>. Se só quer
            bloquear o acesso temporariamente, use <b>Pausar</b>.
          </div>
          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="conf-nome">
              Digite <b className="text-ink">{excluirCliente?.nome}</b> para confirmar
            </label>
            <input
              id="conf-nome"
              type="text"
              value={confirmaNome}
              onChange={(e) => setConfirmaNome(e.target.value)}
              className="input-field text-sm"
              autoComplete="off"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-line">
            <button type="button" onClick={() => setExcluirCliente(null)} className="btn btn-sm">
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleExcluirCliente}
              disabled={excluindo || confirmaNome.trim() !== excluirCliente?.nome.trim()}
              className="btn btn-sm btn-danger"
            >
              {excluindo ? 'Excluindo...' : 'Excluir definitivamente'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
