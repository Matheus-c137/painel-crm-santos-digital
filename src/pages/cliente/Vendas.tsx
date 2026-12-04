import React, { useState, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { useNegociacoes, useOrcamentos, useClientes, useMoverNegociacao } from '../../queries';
import { supabase } from '../../lib/supabase';
import { useQueryClient } from '@tanstack/react-query';
import { brl, fdata, pct, nomeContato, digits } from '../../lib/format';
import { MOTIVOS_LISTA } from '../../lib/constantes';
import { MotivoPerda, Negociacao, Orcamento } from '../../types';
import { PillTipo } from '../../components/Pills';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { FormVenda } from './FormVenda';
import { useToast } from '../../components/Toast';
import { FiltroPeriodo, PeriodoState, estaNoPeriodo } from '../../components/FiltroPeriodo';

export const Vendas: React.FC = () => {
  const { clienteId } = useParams<{ clienteId: string }>();
  const { data: negociacoes = [], isLoading } = useNegociacoes(clienteId);
  const { data: orcamentos = [] } = useOrcamentos(clienteId);
  const { data: clientes = [] } = useClientes();
  const moverNegociacao = useMoverNegociacao();
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const clienteAtual = clientes.find((c) => c.id === clienteId);
  const [aba, setAba] = useState<'fechadas' | 'canceladas'>('fechadas');
  const [modalVendaOpen, setModalVendaOpen] = useState(false);
  const [periodo, setPeriodo] = useState<PeriodoState>({ tipo: 'mes' });

  // Modal editar venda
  const [editandoVenda, setEditandoVenda] = useState<Negociacao | null>(null);
  const [editServico, setEditServico] = useState('');
  const [editValor, setEditValor] = useState('');
  const [editData, setEditData] = useState('');
  const [salvandoEdit, setSalvandoEdit] = useState(false);

  // Modal cancelar venda
  const [cancelandoVenda, setCancelandoVenda] = useState<Negociacao | null>(null);
  const [motivoCancel, setMotivoCancel] = useState<MotivoPerda>('Adiou a decisão');
  const [cancelando, setCancelando] = useState(false);
  const [reativandoId, setReativandoId] = useState<string | null>(null);

  // Vendas fechadas no período (somam no faturamento)
  const vendas = useMemo(() => {
    return negociacoes
      .filter((n) => n.status === 'Fechou' && n.data_fechamento && estaNoPeriodo(n.data_fechamento, periodo))
      .sort((a, b) => (b.data_fechamento || '').localeCompare(a.data_fechamento || ''));
  }, [negociacoes, periodo]);

  // Vendas / orçamentos cancelados no período (não somam no faturamento, ficam salvos para recuperação)
  const canceladas = useMemo(() => {
    return orcamentos
      .filter((o) => {
        if (o.status !== 'Cancelado') return false;
        const dtRef = o.decidido_em || o.atualizado_em || o.criado_em;
        return estaNoPeriodo(dtRef, periodo);
      })
      .sort((a, b) => (b.decidido_em || b.atualizado_em).localeCompare(a.decidido_em || a.atualizado_em));
  }, [orcamentos, periodo]);

  const totalVendas = vendas.length;
  const faturamentoTotal = vendas.reduce((acc, v) => acc + (v.valor_fechado || 0), 0);
  const ticketMedio = totalVendas ? faturamentoTotal / totalVendas : 0;
  const vendasRecompra = vendas.filter((v) => v.tipo_cliente !== 'Novo').length;
  const taxaRecompra = totalVendas ? vendasRecompra / totalVendas : 0;
  const valorCancelado = canceladas.reduce((acc, c) => acc + (Number(c.valor) || 0), 0);

  const abrirEditarVenda = (v: Negociacao) => {
    setEditandoVenda(v);
    setEditServico(v.servico || '');
    setEditValor(String(v.valor_fechado || ''));
    setEditData(v.data_fechamento || new Date().toISOString().slice(0, 10));
  };

  const handleSalvarEdicao = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editandoVenda || !clienteId) return;
    const val = Number(editValor);
    if (!val || val <= 0) {
      showToast('Informe um valor válido maior que zero.');
      return;
    }

    setSalvandoEdit(true);
    try {
      const { error } = await supabase
        .from('negociacoes')
        .update({
          servico: editServico.trim(),
          valor_fechado: val,
          data_fechamento: editData,
        })
        .eq('id', editandoVenda.id);

      if (error) throw error;

      const { data: orcAprov } = await supabase
        .from('orcamentos')
        .select('id')
        .eq('negociacao_id', editandoVenda.id)
        .eq('status', 'Aprovado')
        .order('criado_em', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (orcAprov) {
        await supabase
          .from('orcamentos')
          .update({ valor: val, descricao: editServico.trim(), decidido_em: editData })
          .eq('id', orcAprov.id);
      }

      showToast('Venda atualizada com sucesso!');
      setEditandoVenda(null);
      queryClient.invalidateQueries({ queryKey: ['negociacoes', clienteId] });
      queryClient.invalidateQueries({ queryKey: ['orcamentos', clienteId] });
    } catch (err: any) {
      showToast(err.message || 'Erro ao atualizar venda.');
    } finally {
      setSalvandoEdit(false);
    }
  };

  const handleConfirmarCancelamento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelandoVenda || !clienteId) return;

    setCancelando(true);
    try {
      // Verifica se já existe orçamento aprovado para marcar como Cancelado
      const { data: aprovados } = await supabase
        .from('orcamentos')
        .select('id')
        .eq('negociacao_id', cancelandoVenda.id)
        .eq('status', 'Aprovado');

      if (aprovados && aprovados.length > 0) {
        await supabase
          .from('orcamentos')
          .update({ status: 'Cancelado', motivo_perda: motivoCancel })
          .eq('negociacao_id', cancelandoVenda.id)
          .eq('status', 'Aprovado');
      } else {
        // Venda direta sem orçamento prévio: registra o histórico cancelado para aparecer na aba Canceladas
        await supabase.from('orcamentos').insert({
          cliente_id: clienteId,
          negociacao_id: cancelandoVenda.id,
          descricao: cancelandoVenda.servico || 'Venda cancelada',
          valor: cancelandoVenda.valor_fechado || 0,
          status: 'Cancelado',
          motivo_perda: motivoCancel,
          observacoes: cancelandoVenda.observacoes || '',
        });
      }

      // Move a negociação para Não fechou (remove de Vendas fechadas e do faturamento)
      await moverNegociacao.mutateAsync({
        id: cancelandoVenda.id,
        cliente_id: clienteId,
        novo_status: 'Não fechou',
        motivo_perda: motivoCancel,
      });

      showToast('Venda movida para Canceladas (não soma mais no faturamento).');
      setCancelandoVenda(null);
    } catch (err: any) {
      showToast(err.message || 'Erro ao cancelar venda.');
    } finally {
      setCancelando(false);
    }
  };

  const handleReativarVenda = async (o: Orcamento) => {
    if (!clienteId) return;
    if (!window.confirm(`Reativar a venda de ${nomeContato(o.negociacoes?.contatos)} (${brl(o.valor)})?`)) {
      return;
    }
    setReativandoId(o.id);
    try {
      const { error } = await supabase
        .from('orcamentos')
        .update({ status: 'Aprovado', motivo_perda: null })
        .eq('id', o.id);
      if (error) throw error;

      showToast('Venda reativada! Voltou para Vendas fechadas.');
      queryClient.invalidateQueries({ queryKey: ['negociacoes', clienteId] });
      queryClient.invalidateQueries({ queryKey: ['orcamentos', clienteId] });
      setAba('fechadas');
    } catch (err: any) {
      showToast(err.message || 'Erro ao reativar venda.');
    } finally {
      setReativandoId(null);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">Vendas</h1>
          <p className="text-muted text-xs mt-1">
            Acompanhe vendas fechadas e mantenha o histórico de vendas canceladas para recuperação futura.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <FiltroPeriodo value={periodo} onChange={setPeriodo} />
          <button
            onClick={() => setModalVendaOpen(true)}
            className="btn btn-primary"
          >
            <Icon name="money" size={16} /> Registrar venda
          </button>
        </div>
      </div>

      {/* KPIs da página de vendas (somente vendas fechadas ativas) */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
        <div className="card p-4">
          <span className="text-muted text-xs font-medium">Vendas fechadas</span>
          <b className="text-2xl font-extrabold text-ink num mt-1 block">
            {totalVendas}
          </b>
        </div>

        <div className="card p-4">
          <span className="text-muted text-xs font-medium">Faturamento total</span>
          <b className="text-2xl font-extrabold text-good num mt-1 block">
            {brl(faturamentoTotal)}
          </b>
        </div>

        <div className="card p-4">
          <span className="text-muted text-xs font-medium">Ticket médio</span>
          <b className="text-2xl font-extrabold text-ink num mt-1 block">
            {brl(ticketMedio)}
          </b>
        </div>

        <div className="card p-4">
          <span className="text-muted text-xs font-medium">Taxa de recompra</span>
          <b className="text-2xl font-extrabold text-ink num mt-1 block">
            {pct(taxaRecompra)}
          </b>
        </div>

        <div className="card p-4 col-span-2 md:col-span-1">
          <span className="text-muted text-xs font-medium">Canceladas</span>
          <b className="text-2xl font-extrabold text-bad num mt-1 block">
            {canceladas.length}
          </b>
          {valorCancelado > 0 && (
            <span className="text-[11px] text-muted num">{brl(valorCancelado)} a recuperar</span>
          )}
        </div>
      </div>

      {/* Abas: Fechadas vs Canceladas */}
      <div className="flex items-center gap-2 mb-3">
        <button
          onClick={() => setAba('fechadas')}
          className={`chip ${aba === 'fechadas' ? 'active' : ''}`}
        >
          Vendas fechadas ({totalVendas})
        </button>
        <button
          onClick={() => setAba('canceladas')}
          className={`chip ${aba === 'canceladas' ? 'active' : ''}`}
        >
          Vendas canceladas ({canceladas.length})
        </button>
      </div>

      {/* Tabela */}
      <div className="card">
        {aba === 'fechadas' ? (
          isLoading ? (
            <div className="text-center py-8 text-muted text-xs">Carregando vendas...</div>
          ) : !vendas.length ? (
            <div className="text-center py-8 text-muted text-xs">Nenhuma venda fechada no período.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-line text-xs font-semibold text-muted">
                    <th className="py-2.5 px-3">Data</th>
                    <th className="py-2.5 px-3">Cliente</th>
                    <th className="py-2.5 px-3">Serviço</th>
                    <th className="py-2.5 px-3">Tipo</th>
                    <th className="py-2.5 px-3">Origem</th>
                    <th className="py-2.5 px-3">Responsável</th>
                    <th className="py-2.5 px-3 text-right">Valor</th>
                    <th className="py-2.5 px-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line2">
                  {vendas.map((v) => (
                    <tr key={v.id} className="hover:bg-bg/50 transition-colors">
                      <td className="py-3 px-3 num text-muted text-xs whitespace-nowrap">
                        {fdata(v.data_fechamento)}
                      </td>
                      <td className="py-3 px-3">
                        <b className="block text-ink text-sm leading-snug">
                          {nomeContato(v.contatos)}
                        </b>
                        {v.contatos?.nome && v.contatos?.telefone && (
                          <span className="text-muted text-xs">{v.contatos.telefone}</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs">{v.servico || '—'}</td>
                      <td className="py-3 px-3">
                        <PillTipo tipo={v.tipo_cliente} />
                      </td>
                      <td className="py-3 px-3 text-xs text-muted">
                        {v.origem === 'Cliente antigo' ? (
                          <span className="pill pill-warn">Cliente antigo</span>
                        ) : (
                          v.origem || '—'
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-muted">
                        {v.perfis?.nome || '—'}
                      </td>
                      <td className="py-3 px-3 text-right num text-xs font-bold text-ink whitespace-nowrap">
                        {brl(v.valor_fechado)}
                      </td>
                      <td className="py-3 px-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          onClick={() => abrirEditarVenda(v)}
                          className="btn btn-sm"
                          title="Alterar serviço, valor ou data da venda"
                        >
                          Editar
                        </button>
                        <button
                          onClick={() => {
                            setCancelandoVenda(v);
                            setMotivoCancel('Adiou a decisão');
                          }}
                          className="btn btn-sm btn-danger"
                          title="Cancelar esta venda e mover para Canceladas"
                        >
                          Cancelar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : !canceladas.length ? (
          <div className="text-center py-8 text-muted text-xs">
            Nenhuma venda cancelada no período.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-line text-xs font-semibold text-muted">
                  <th className="py-2.5 px-3">Data</th>
                  <th className="py-2.5 px-3">Cliente</th>
                  <th className="py-2.5 px-3">Serviço</th>
                  <th className="py-2.5 px-3">Motivo</th>
                  <th className="py-2.5 px-3">Origem</th>
                  <th className="py-2.5 px-3 text-right">Valor</th>
                  <th className="py-2.5 px-3 text-right">Recuperação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line2">
                {canceladas.map((c) => {
                  const contato = c.negociacoes?.contatos;
                  const tel = contato?.telefone;
                  return (
                    <tr key={c.id} className="hover:bg-bg/50 transition-colors">
                      <td className="py-3 px-3 num text-muted text-xs whitespace-nowrap">
                        {fdata(c.decidido_em || c.atualizado_em)}
                      </td>
                      <td className="py-3 px-3">
                        <b className="block text-ink text-sm leading-snug">
                          {nomeContato(contato)}
                        </b>
                        {contato?.nome && tel && (
                          <span className="text-muted text-xs">{tel}</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs">{c.descricao || '—'}</td>
                      <td className="py-3 px-3 text-xs">
                        <span className="pill pill-bad">{c.motivo_perda || 'Cancelada'}</span>
                      </td>
                      <td className="py-3 px-3 text-xs text-muted">
                        {c.negociacoes?.origem || '—'}
                      </td>
                      <td className="py-3 px-3 text-right num text-xs text-muted line-through whitespace-nowrap">
                        {brl(c.valor)}
                      </td>
                      <td className="py-3 px-3 text-right space-x-1.5 whitespace-nowrap">
                        {tel && (
                          <a
                            href={`https://wa.me/55${digits(tel)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-sm"
                            title="Chamar no WhatsApp para tentar recuperar a venda"
                          >
                            <Icon name="chat" size={14} /> WhatsApp
                          </a>
                        )}
                        <button
                          onClick={() => handleReativarVenda(c)}
                          disabled={reativandoId === c.id}
                          className="btn btn-sm btn-primary"
                          title="Reativar venda e voltar para Vendas fechadas"
                        >
                          {reativandoId === c.id ? 'Reativando...' : 'Reativar venda'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Editar Venda */}
      <Modal
        isOpen={!!editandoVenda}
        onClose={() => setEditandoVenda(null)}
        title="Editar venda"
        subtitle={`Ajuste o serviço, valor (com centavos) ou data de ${nomeContato(editandoVenda?.contatos)}.`}
      >
        <form onSubmit={handleSalvarEdicao} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="ed-venda-serv">
              Serviço *
            </label>
            <input
              id="ed-venda-serv"
              type="text"
              required
              list="vendas-servicos-list"
              value={editServico}
              onChange={(e) => setEditServico(e.target.value)}
              className="input-field text-sm"
            />
            <datalist id="vendas-servicos-list">
              {(clienteAtual?.servicos || []).map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-muted mb-1" htmlFor="ed-venda-val">
                Valor fechado (R$) *
              </label>
              <input
                id="ed-venda-val"
                type="number"
                min="0.01"
                step="0.01"
                required
                value={editValor}
                onChange={(e) => setEditValor(e.target.value)}
                className="input-field text-sm"
                placeholder="Ex.: 1854,35"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-muted mb-1" htmlFor="ed-venda-dt">
                Data do fechamento *
              </label>
              <input
                id="ed-venda-dt"
                type="date"
                required
                max={new Date().toISOString().slice(0, 10)}
                value={editData}
                onChange={(e) => setEditData(e.target.value)}
                className="input-field text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-line">
            <button type="button" onClick={() => setEditandoVenda(null)} className="btn btn-sm">
              Cancelar
            </button>
            <button type="submit" disabled={salvandoEdit} className="btn btn-sm btn-primary">
              {salvandoEdit ? 'Salvando...' : 'Salvar alterações'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Cancelar Venda */}
      <Modal
        isOpen={!!cancelandoVenda}
        onClose={() => setCancelandoVenda(null)}
        title="Cancelar venda"
        subtitle={`Ao cancelar, ${nomeContato(cancelandoVenda?.contatos)} sai do faturamento e fica salva na aba Vendas canceladas para recuperação futura.`}
      >
        <form onSubmit={handleConfirmarCancelamento} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="cancel-motivo">
              Motivo do cancelamento / desistência *
            </label>
            <select
              id="cancel-motivo"
              value={motivoCancel}
              onChange={(e) => setMotivoCancel(e.target.value as MotivoPerda)}
              className="input-field text-sm"
            >
              {MOTIVOS_LISTA.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-line">
            <button type="button" onClick={() => setCancelandoVenda(null)} className="btn btn-sm">
              Voltar
            </button>
            <button type="submit" disabled={cancelando} className="btn btn-sm btn-danger">
              {cancelando ? 'Cancelando...' : 'Confirmar cancelamento'}
            </button>
          </div>
        </form>
      </Modal>

      {clienteAtual && (
        <FormVenda
          isOpen={modalVendaOpen}
          onClose={() => setModalVendaOpen(false)}
          clienteId={clienteAtual.id}
          servicos={clienteAtual.servicos}
        />
      )}
    </div>
  );
};
