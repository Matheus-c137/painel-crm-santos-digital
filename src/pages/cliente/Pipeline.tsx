import React, { useState, useMemo } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useNegociacoes, useMoverNegociacao, useClientes } from '../../queries';
import { StatusNegociacao, Negociacao, MotivoPerda } from '../../types';
import { STATUS_LISTA, MOTIVOS_LISTA } from '../../lib/constantes';
import { brl, contatoTexto, diffDias, nomeContato, fdatetime, fdata, digits } from '../../lib/format';
import { PillStatus, PillTipo } from '../../components/Pills';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { FormLead } from './FormLead';
import { FormVenda } from './FormVenda';
import { FormOrcamento } from './FormOrcamento';
import { useToast } from '../../components/Toast';
import { FiltroPeriodo, PeriodoState, estaNoPeriodo } from '../../components/FiltroPeriodo';

export const Pipeline: React.FC = () => {
  const { clienteId } = useParams<{ clienteId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const modoView = searchParams.get('view') === 'lista' ? 'lista' : 'pipeline';

  const { data: negociacoes = [], isLoading } = useNegociacoes(clienteId);
  const { data: clientes = [] } = useClientes();
  const moverNegociacao = useMoverNegociacao();
  const { showToast } = useToast();

  const clienteAtual = clientes.find((c) => c.id === clienteId);

  // Filtros
  const [periodo, setPeriodo] = useState<PeriodoState>({ tipo: 'todos' });
  const [busca, setBusca] = useState('');
  const [filtroStatus, setFiltroStatus] = useState<string>('Todos');

  // Modais
  const [modalLeadOpen, setModalLeadOpen] = useState(false);
  const [modalVendaOpen, setModalVendaOpen] = useState(false);
  const [editingLeadId, setEditingLeadId] = useState<string | null>(null);
  const [orcamentoLeadId, setOrcamentoLeadId] = useState<string | null>(null);
  const [editingOrcamentoId, setEditingOrcamentoId] = useState<string | null>(null);

  // Modal para fechar ou não fechar ao soltar no kanban
  const [dropAction, setDropAction] = useState<{
    negociacao: Negociacao;
    novoStatus: StatusNegociacao;
  } | null>(null);

  const [valorFechado, setValorFechado] = useState('');
  const [dataFechamento, setDataFechamento] = useState(new Date().toISOString().slice(0, 10));
  const [motivoPerda, setMotivoPerda] = useState<MotivoPerda>('Preço');

  // Drag and Drop simples via HTML5 Drag API
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);

  const setModoView = (v: 'pipeline' | 'lista') => {
    if (v === 'lista') {
      setSearchParams({ view: 'lista' });
    } else {
      setSearchParams({});
    }
  };

  const handleDragStart = (e: React.DragEvent, id: string) => {
    setDraggedId(id);
    e.dataTransfer.setData('text/plain', id);
  };

  const handleDragOver = (e: React.DragEvent, colStatus: string) => {
    e.preventDefault();
    setDragOverCol(colStatus);
  };

  const handleDragLeave = () => {
    setDragOverCol(null);
  };

  const handleDrop = async (colStatus: StatusNegociacao) => {
    setDragOverCol(null);
    if (!draggedId || !clienteId) return;

    const neg = negociacoes.find((n) => n.id === draggedId);
    if (!neg || neg.status === colStatus) return;

    if (colStatus === 'Fechou' || colStatus === 'Não fechou') {
      setDropAction({ negociacao: neg, novoStatus: colStatus });
      setValorFechado(neg.valor_orcamento ? String(neg.valor_orcamento) : '');
      return;
    }

    try {
      await moverNegociacao.mutateAsync({
        id: neg.id,
        cliente_id: clienteId,
        novo_status: colStatus,
      });
      showToast(`Movido para ${colStatus}`);
    } catch (err: any) {
      showToast(err.message || 'Erro ao mover negociação.');
    }
  };

  const handleConfirmDropAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dropAction || !clienteId) return;

    try {
      if (dropAction.novoStatus === 'Fechou') {
        const val = Number(valorFechado);
        if (!val || val <= 0) {
          showToast('Informe o valor fechado.');
          return;
        }
        await moverNegociacao.mutateAsync({
          id: dropAction.negociacao.id,
          cliente_id: clienteId,
          novo_status: 'Fechou',
          valor_fechado: val,
          data_fechamento: dataFechamento,
        });
        showToast('Venda concluída com sucesso!');
      } else if (dropAction.novoStatus === 'Não fechou') {
        await moverNegociacao.mutateAsync({
          id: dropAction.negociacao.id,
          cliente_id: clienteId,
          novo_status: 'Não fechou',
          motivo_perda: motivoPerda,
        });
        showToast('Negociação arquivada como Não fechou.');
      }
      setDropAction(null);
    } catch (err: any) {
      showToast(err.message || 'Erro ao atualizar status.');
    }
  };

  // Filtrar negociações pelo período + busca
  const negociacoesFiltradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return negociacoes.filter((n) => {
      const dataRef = n.status === 'Fechou' && n.data_fechamento ? n.data_fechamento : n.data_abertura;
      if (!estaNoPeriodo(dataRef, periodo)) return false;
      if (!q) return true;
      const texto = `${n.contatos?.nome || ''} ${n.contatos?.telefone || ''} ${n.servico || ''} ${n.contatos?.bairro || ''}`.toLowerCase();
      return texto.includes(q);
    });
  }, [negociacoes, periodo, busca]);

  const listaFiltrada = useMemo(() => {
    if (filtroStatus === 'Todos') return negociacoesFiltradas;
    return negociacoesFiltradas.filter((n) => n.status === filtroStatus);
  }, [negociacoesFiltradas, filtroStatus]);

  return (
    <div>
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">Leads e Pipeline</h1>
          <p className="text-muted text-xs mt-1">
            {modoView === 'pipeline'
              ? 'Arraste uma negociação entre colunas ou clique para atualizar dados e gerar orçamento.'
              : 'Visualize todos os contatos e negociações em tabela com filtros rápidos.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Alternador Pipeline / Lista */}
          <div className="flex items-center gap-1 p-1 bg-surface border border-line rounded-[10px]">
            <button
              type="button"
              onClick={() => setModoView('pipeline')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] text-xs font-semibold transition-all ${
                modoView === 'pipeline'
                  ? 'bg-accent text-white shadow-sm'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <Icon name="kanban" size={14} /> Pipeline
            </button>
            <button
              type="button"
              onClick={() => setModoView('lista')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] text-xs font-semibold transition-all ${
                modoView === 'lista'
                  ? 'bg-accent text-white shadow-sm'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <Icon name="list" size={14} /> Lista
            </button>
          </div>

          <FiltroPeriodo value={periodo} onChange={setPeriodo} />

          <button
            onClick={() => setModalVendaOpen(true)}
            className="btn"
            title="Registrar venda de cliente antigo"
          >
            <Icon name="money" size={16} /> Registrar venda
          </button>
          <button
            onClick={() => {
              setEditingLeadId(null);
              setModalLeadOpen(true);
            }}
            className="btn btn-primary"
          >
            <Icon name="plus" size={16} /> Novo lead
          </button>
        </div>
      </div>

      {/* Barra de busca (e chips de status no modo Lista) */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="relative min-w-[240px]">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted">
            <Icon name="search" size={16} />
          </span>
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nome, telefone ou serviço"
            className="input-field pl-9 text-xs"
          />
        </div>

        {modoView === 'lista' ? (
          <div className="flex flex-wrap gap-1.5">
            {['Todos', ...STATUS_LISTA].map((st) => (
              <button
                key={st}
                onClick={() => setFiltroStatus(st)}
                className={`chip ${filtroStatus === st ? 'active' : ''}`}
              >
                {st}
              </button>
            ))}
          </div>
        ) : (
          <div className="text-xs text-muted">
            Ao mover para “Fechou” ou “Não fechou”, o painel pede o valor ou o motivo.
          </div>
        )}
      </div>

      {modoView === 'pipeline' ? (
        /* Kanban Board */
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-3 overflow-x-auto pb-4">
          {STATUS_LISTA.map((status) => {
            const leadsDaColuna = negociacoesFiltradas.filter((n) => n.status === status);
            const totalValor = leadsDaColuna.reduce(
              (acc, curr) => acc + (status === 'Fechou' ? curr.valor_fechado : curr.valor_orcamento),
              0
            );
            const isOver = dragOverCol === status;

            return (
              <div
                key={status}
                onDragOver={(e) => handleDragOver(e, status)}
                onDragLeave={handleDragLeave}
                onDrop={() => handleDrop(status)}
                className={`bg-line2 rounded-card p-2.5 min-h-[360px] flex flex-col gap-2 transition-all ${
                  isOver ? 'ring-2 ring-accent ring-inset' : ''
                }`}
              >
                {/* Header da coluna */}
                <div className="flex items-center justify-between px-1 py-1">
                  <PillStatus status={status} />
                  <small className="num text-muted text-xs font-semibold">
                    {leadsDaColuna.length}
                    {totalValor > 0 && ` · ${brl(totalValor)}`}
                  </small>
                </div>

                {/* Cards da coluna */}
                <div className="flex flex-col gap-2 flex-1">
                  {isLoading ? (
                    <div className="text-xs text-muted text-center py-4">Carregando...</div>
                  ) : leadsDaColuna.length === 0 ? (
                    <div className="text-[11px] text-muted text-center py-6">
                      Solte um lead aqui
                    </div>
                  ) : (
                    leadsDaColuna.map((neg) => {
                      const diasParado = diffDias(neg.ultima_interacao);
                      const hojeIso = new Date().toISOString().slice(0, 10);
                      const fuVencido =
                        neg.status === 'Follow-up' &&
                        (!neg.proximo_followup || neg.proximo_followup.slice(0, 10) <= hojeIso);
                      const parado =
                        fuVencido ||
                        (neg.status !== 'Fechou' && neg.status !== 'Não fechou' && diasParado >= 3);

                      return (
                        <div
                          key={neg.id}
                          draggable
                          onDragStart={(e) => handleDragStart(e, neg.id)}
                          onClick={() => {
                            setEditingLeadId(neg.id);
                            setModalLeadOpen(true);
                          }}
                          className="card p-3 cursor-grab hover:border-accent active:cursor-grabbing transition-colors"
                        >
                          <b className="block text-sm text-ink leading-snug truncate">
                            {nomeContato(neg.contatos)}
                          </b>
                          <span className="text-muted text-[11px] block truncate mb-1">
                            {neg.servico || 'Serviço a definir'}
                          </span>

                          {neg.status === 'Visita' && neg.visita_em && (
                            <div className="text-[10px] text-warn bg-warn-soft px-1.5 py-0.5 rounded font-semibold inline-block mb-1">
                              Visita: {fdatetime(neg.visita_em)}
                            </div>
                          )}

                          {neg.status === 'Follow-up' && neg.proximo_followup && (
                            <div
                              className={`text-[10px] px-1.5 py-0.5 rounded font-semibold inline-block mb-1 ${
                                fuVencido ? 'text-bad bg-bad-soft' : 'text-muted bg-line2'
                              }`}
                            >
                              {fuVencido ? 'Cobrar agora' : `Próx.: ${fdata(neg.proximo_followup)}`}
                              {(neg.followup_count || 0) > 0 && ` · ${neg.followup_count}x`}
                            </div>
                          )}

                          <div className="flex items-center justify-between text-xs text-muted mt-2">
                            <span className="num font-bold text-ink">
                              {neg.status === 'Fechou'
                                ? brl(neg.valor_fechado)
                                : neg.valor_orcamento
                                ? brl(neg.valor_orcamento)
                                : 'Sem valor'}
                            </span>
                            <span
                              className={
                                parado
                                  ? 'text-bad bg-bad-soft px-1.5 py-0.5 rounded text-[10px] font-semibold'
                                  : 'text-[11px]'
                              }
                            >
                              {contatoTexto(neg.ultima_interacao)}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Modo Lista (Tabela) */
        <div className="card">
          {isLoading ? (
            <div className="text-center py-8 text-muted text-xs">Carregando negociações...</div>
          ) : !listaFiltrada.length ? (
            <div className="text-center py-8 text-muted text-xs">Nenhuma negociação encontrada.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-line text-xs font-semibold text-muted">
                    <th className="py-2.5 px-3">Data</th>
                    <th className="py-2.5 px-3">Cliente</th>
                    <th className="py-2.5 px-3">Serviço</th>
                    <th className="py-2.5 px-3">Origem</th>
                    <th className="py-2.5 px-3">Tipo</th>
                    <th className="py-2.5 px-3">Responsável</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Orçamento</th>
                    <th className="py-2.5 px-3 text-right">Fechado</th>
                    <th className="py-2.5 px-3 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line2">
                  {listaFiltrada.map((l) => (
                    <tr key={l.id} className="hover:bg-bg/50 transition-colors">
                      <td className="py-3 px-3 num text-muted text-xs whitespace-nowrap">
                        {fdata(l.data_abertura)}
                      </td>
                      <td className="py-3 px-3">
                        <b className="block text-ink text-sm leading-snug">
                          {nomeContato(l.contatos)}
                        </b>
                        <span className="text-muted text-xs">
                          {l.contatos?.bairro && `${l.contatos.bairro} · `}
                          {l.contatos?.nome ? l.contatos?.telefone : ''}
                        </span>
                        {l.visita_status === 'agendada' && l.visita_em && (
                          <span className="block text-[10px] text-warn font-semibold mt-0.5">
                            Visita: {fdatetime(l.visita_em)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs">{l.servico || '—'}</td>
                      <td className="py-3 px-3 text-xs text-muted">
                        {l.origem === 'Cliente antigo' ? (
                          <span className="pill pill-warn">Cliente antigo</span>
                        ) : (
                          l.origem || '—'
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <PillTipo tipo={l.tipo_cliente} />
                      </td>
                      <td className="py-3 px-3 text-xs text-muted">
                        {l.perfis?.nome || '—'}
                      </td>
                      <td className="py-3 px-3">
                        <PillStatus status={l.status} />
                      </td>
                      <td className="py-3 px-3 text-right num text-xs">
                        {l.valor_orcamento ? brl(l.valor_orcamento) : '—'}
                      </td>
                      <td className="py-3 px-3 text-right num text-xs">
                        {l.valor_fechado ? brl(l.valor_fechado) : '—'}
                      </td>
                      <td className="py-3 px-3 text-right space-x-1.5 whitespace-nowrap">
                        {l.contatos?.telefone && (
                          <a
                            href={`https://wa.me/55${digits(l.contatos.telefone)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-sm"
                            title="Conversar no WhatsApp"
                          >
                            <Icon name="chat" size={14} /> WhatsApp
                          </a>
                        )}
                        <button
                          onClick={() => setOrcamentoLeadId(l.id)}
                          className="btn btn-sm"
                          title="Gerar orçamento para este lead"
                        >
                          Orçamento
                        </button>
                        <button
                          onClick={() => {
                            setEditingLeadId(l.id);
                            setModalLeadOpen(true);
                          }}
                          className="btn btn-sm"
                        >
                          Editar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modais de Ação */}
      {clienteAtual && (
        <>
          <FormLead
            isOpen={modalLeadOpen}
            onClose={() => setModalLeadOpen(false)}
            clienteId={clienteAtual.id}
            servicos={clienteAtual.servicos}
            leadId={editingLeadId}
            onAbrirOrcamento={(negId, orcId) => {
              setOrcamentoLeadId(negId);
              setEditingOrcamentoId(orcId || null);
            }}
          />
          <FormOrcamento
            isOpen={!!orcamentoLeadId}
            onClose={() => {
              setOrcamentoLeadId(null);
              setEditingOrcamentoId(null);
            }}
            clienteId={clienteAtual.id}
            servicos={clienteAtual.servicos}
            orcamentoId={editingOrcamentoId}
            defaultNegociacaoId={orcamentoLeadId}
          />
          <FormVenda
            isOpen={modalVendaOpen}
            onClose={() => setModalVendaOpen(false)}
            clienteId={clienteAtual.id}
            servicos={clienteAtual.servicos}
          />
        </>
      )}

      {/* Modal de Transição de Status (Fechou ou Não fechou) */}
      <Modal
        isOpen={!!dropAction}
        onClose={() => setDropAction(null)}
        title={
          dropAction?.novoStatus === 'Fechou'
            ? 'Confirmar Venda Fechada'
            : 'Motivo da Perda da Negociação'
        }
        subtitle={
          dropAction?.novoStatus === 'Fechou'
            ? `Informe os dados do fechamento para ${nomeContato(dropAction?.negociacao.contatos)}.`
            : `Por qual motivo a negociação de ${nomeContato(dropAction?.negociacao.contatos)} não fechou?`
        }
      >
        <form onSubmit={handleConfirmDropAction} className="space-y-4">
          {dropAction?.novoStatus === 'Fechou' ? (
            <>
              <div>
                <label className="block text-xs font-semibold text-muted mb-1" htmlFor="val-fech">
                  Valor Fechado (R$) *
                </label>
                <input
                  id="val-fech"
                  type="number"
                  required
                  min="0.01"
                  step="0.01"
                  value={valorFechado}
                  onChange={(e) => setValorFechado(e.target.value)}
                  className="input-field text-sm"
                  placeholder="Ex.: 1500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted mb-1" htmlFor="dt-fech">
                  Data do Fechamento *
                </label>
                <input
                  id="dt-fech"
                  type="date"
                  required
                  max={new Date().toISOString().slice(0, 10)}
                  value={dataFechamento}
                  onChange={(e) => setDataFechamento(e.target.value)}
                  className="input-field text-sm"
                />
              </div>
            </>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-muted mb-1" htmlFor="motivo-drop">
                Motivo *
              </label>
              <select
                id="motivo-drop"
                value={motivoPerda}
                onChange={(e) => setMotivoPerda(e.target.value as MotivoPerda)}
                className="input-field text-sm"
              >
                {MOTIVOS_LISTA.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-line">
            <button
              type="button"
              onClick={() => setDropAction(null)}
              className="btn btn-sm"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn-sm btn-primary"
            >
              Salvar
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
