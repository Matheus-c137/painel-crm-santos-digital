import React, { useState, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { useOrcamentos, useClientes, useSalvarOrcamento } from '../../queries';
import { STATUS_ORCAMENTO_LISTA } from '../../lib/constantes';
import { brl, fdata, digits, nomeContato, pct } from '../../lib/format';
import { PillOrcamento } from '../../components/Pills';
import { Icon } from '../../components/Icon';
import { FormOrcamento } from './FormOrcamento';
import { FiltroPeriodo, PeriodoState, estaNoPeriodo } from '../../components/FiltroPeriodo';
import { useToast } from '../../components/Toast';
import { Orcamento } from '../../types';

export const Orcamentos: React.FC = () => {
  const { clienteId } = useParams<{ clienteId: string }>();
  const { data: orcamentos = [], isLoading } = useOrcamentos(clienteId);
  const { data: clientes = [] } = useClientes();
  const salvarOrcamento = useSalvarOrcamento();
  const { showToast } = useToast();

  const clienteAtual = clientes.find((c) => c.id === clienteId);

  const [busca, setBusca] = useState('');
  const [filtroStatus, setFiltroStatus] = useState<string>('Todos');
  const [periodo, setPeriodo] = useState<PeriodoState>({ tipo: 'todos' });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const orcamentosPeriodo = useMemo(
    () => orcamentos.filter((o) => estaNoPeriodo(o.criado_em, periodo)),
    [orcamentos, periodo]
  );

  const orcamentosFiltrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return orcamentosPeriodo.filter((o) => {
      if (filtroStatus !== 'Todos' && o.status !== filtroStatus) return false;
      if (!q) return true;
      const contato = o.negociacoes?.contatos;
      const texto = `${contato?.nome || ''} ${contato?.telefone || ''} ${o.descricao} ${o.observacoes}`.toLowerCase();
      return texto.includes(q);
    });
  }, [orcamentosPeriodo, filtroStatus, busca]);

  // KPIs do período
  const kpis = useMemo(() => {
    const total = orcamentosPeriodo.length;
    const valorTotal = orcamentosPeriodo.reduce((acc, o) => acc + (Number(o.valor) || 0), 0);
    const emAberto = orcamentosPeriodo.filter((o) =>
      ['Rascunho', 'Pendente', 'Enviado', 'Em negociação'].includes(o.status)
    );
    const aprovados = orcamentosPeriodo.filter((o) => o.status === 'Aprovado');
    const decididos = orcamentosPeriodo.filter((o) =>
      ['Aprovado', 'Perdido', 'Cancelado'].includes(o.status)
    );
    const renegociados = orcamentosPeriodo.filter((o) => o.foi_renegociado).length;
    const taxaAprovacao = decididos.length ? aprovados.length / decididos.length : 0;

    return {
      total,
      valorTotal,
      emAbertoCount: emAberto.length,
      emAbertoValor: emAberto.reduce((acc, o) => acc + (Number(o.valor) || 0), 0),
      aprovadosCount: aprovados.length,
      aprovadosValor: aprovados.reduce((acc, o) => acc + (Number(o.valor) || 0), 0),
      taxaAprovacao,
      renegociados,
    };
  }, [orcamentosPeriodo]);

  const handleAcaoRapida = async (o: Orcamento, novoStatus: 'Enviado' | 'Aprovado') => {
    if (!clienteId) return;
    if (novoStatus === 'Aprovado' && (!o.valor || o.valor <= 0)) {
      setEditingId(o.id);
      setModalOpen(true);
      showToast('Informe o valor antes de aprovar o orçamento.');
      return;
    }
    try {
      await salvarOrcamento.mutateAsync({
        id: o.id,
        cliente_id: clienteId,
        negociacao_id: o.negociacao_id,
        descricao: o.descricao,
        valor: o.valor,
        status: novoStatus,
        observacoes: o.observacoes,
      });
      if (novoStatus === 'Enviado') {
        showToast('Orçamento enviado! O lead entrou automaticamente no Follow-up.');
      } else {
        showToast('Orçamento aprovado! Venda registrada.');
      }
    } catch (err: any) {
      showToast(err.message || 'Erro ao atualizar orçamento.');
    }
  };

  return (
    <div>
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">Orçamentos</h1>
          <p className="text-muted text-xs mt-1">
            Gerencie propostas por status. Ao marcar como <b>Enviado</b>, o lead entra automaticamente no Follow-up.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <FiltroPeriodo value={periodo} onChange={setPeriodo} />
          <button
            onClick={() => {
              setEditingId(null);
              setModalOpen(true);
            }}
            className="btn btn-primary"
          >
            <Icon name="plus" size={16} /> Novo orçamento
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <div className="card p-4">
          <div className="text-xs text-muted font-medium">Total orçado</div>
          <div className="text-xl font-extrabold text-ink num mt-1">{brl(kpis.valorTotal)}</div>
          <div className="text-[11px] text-muted mt-0.5">{kpis.total} orçamentos no período</div>
        </div>

        <div className="card p-4">
          <div className="text-xs text-muted font-medium">Em andamento</div>
          <div className="text-xl font-extrabold text-ink num mt-1">{brl(kpis.emAbertoValor)}</div>
          <div className="text-[11px] text-muted mt-0.5">{kpis.emAbertoCount} aguardando retorno</div>
        </div>

        <div className="card p-4">
          <div className="text-xs text-muted font-medium">Aprovados</div>
          <div className="text-xl font-extrabold text-good num mt-1">{brl(kpis.aprovadosValor)}</div>
          <div className="text-[11px] text-muted mt-0.5">
            {kpis.aprovadosCount} fechados · taxa {pct(kpis.taxaAprovacao)}
          </div>
        </div>

        <div className="card p-4">
          <div className="text-xs text-muted font-medium">Renegociados</div>
          <div className="text-xl font-extrabold text-ink num mt-1">{kpis.renegociados}</div>
          <div className="text-[11px] text-muted mt-0.5">propostas com revisão de valor</div>
        </div>
      </div>

      <div className="card">
        {/* Busca e Chips */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="relative min-w-[230px]">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted">
              <Icon name="search" size={16} />
            </span>
            <input
              type="text"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar por cliente, telefone ou serviço"
              className="input-field pl-9 text-xs"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {['Todos', ...STATUS_ORCAMENTO_LISTA].map((st) => (
              <button
                key={st}
                onClick={() => setFiltroStatus(st)}
                className={`chip ${filtroStatus === st ? 'active' : ''}`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <div className="text-center py-8 text-muted text-xs">Carregando orçamentos...</div>
        ) : !orcamentosFiltrados.length ? (
          <div className="text-center py-10 text-muted text-xs">
            Nenhum orçamento encontrado para os filtros selecionados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-line text-xs font-semibold text-muted">
                  <th className="py-2.5 px-3">Data</th>
                  <th className="py-2.5 px-3">Cliente</th>
                  <th className="py-2.5 px-3">Serviço / Descrição</th>
                  <th className="py-2.5 px-3">Origem</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Valor</th>
                  <th className="py-2.5 px-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line2">
                {orcamentosFiltrados.map((o) => {
                  const contato = o.negociacoes?.contatos;
                  const tel = contato?.telefone;

                  return (
                    <tr key={o.id} className="hover:bg-bg/50 transition-colors">
                      <td className="py-3 px-3 num text-muted text-xs whitespace-nowrap">
                        <div>{fdata(o.criado_em)}</div>
                        {o.enviado_em && (
                          <span className="text-[10px] opacity-75">Env. {fdata(o.enviado_em)}</span>
                        )}
                      </td>

                      <td className="py-3 px-3">
                        <b className="block text-ink text-sm leading-snug">
                          {nomeContato(contato)}
                        </b>
                        {contato?.nome && tel && (
                          <span className="text-muted text-xs">{tel}</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-xs">
                        <div className="text-ink font-medium">{o.descricao || '—'}</div>
                        {o.motivo_perda && (
                          <span className="text-[11px] text-bad block">Motivo: {o.motivo_perda}</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-xs text-muted">
                        {o.negociacoes?.origem || '—'}
                      </td>

                      <td className="py-3 px-3">
                        <div className="flex flex-wrap items-center gap-1">
                          <PillOrcamento status={o.status} />
                          {o.foi_renegociado && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-gold-soft text-gold font-semibold">
                              Renegociado
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right num text-xs whitespace-nowrap">
                        <b className="text-ink block">{brl(o.valor)}</b>
                        {o.foi_renegociado && o.valor_inicial > 0 && o.valor_inicial !== o.valor && (
                          <span className="text-[10px] text-muted line-through">
                            {brl(o.valor_inicial)}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right space-x-1.5 whitespace-nowrap">
                        {(o.status === 'Rascunho' || o.status === 'Pendente') && (
                          <button
                            onClick={() => handleAcaoRapida(o, 'Enviado')}
                            className="btn btn-sm btn-primary"
                            title="Marca como Enviado e move o lead para Follow-up"
                          >
                            Enviar
                          </button>
                        )}
                        {(o.status === 'Enviado' || o.status === 'Em negociação') && (
                          <button
                            onClick={() => handleAcaoRapida(o, 'Aprovado')}
                            className="btn btn-sm"
                            title="Aprovar orçamento e fechar venda"
                          >
                            Aprovar
                          </button>
                        )}
                        {tel && (
                          <a
                            href={`https://wa.me/55${digits(tel)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-sm"
                            title="Abrir WhatsApp"
                          >
                            <Icon name="chat" size={14} />
                          </a>
                        )}
                        <button
                          onClick={() => {
                            setEditingId(o.id);
                            setModalOpen(true);
                          }}
                          className="btn btn-sm"
                        >
                          Editar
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

      {clienteAtual && (
        <FormOrcamento
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          clienteId={clienteAtual.id}
          servicos={clienteAtual.servicos}
          orcamentoId={editingId}
        />
      )}
    </div>
  );
};
