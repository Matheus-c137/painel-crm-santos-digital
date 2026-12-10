import React, { useState, useMemo, useEffect } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  useNegociacoes,
  useFollowUps,
  useClientes,
  useUsuarios,
  useRegistrarFollowUp,
  useMoverNegociacao,
  useDefinirFollowUpDias,
} from '../../queries';
import { useAuth } from '../../auth/AuthContext';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { brl, diffDias, contatoTexto, digits, fdata, nomeContato } from '../../lib/format';
import { RESULTADOS_FOLLOWUP, MOTIVOS_LISTA } from '../../lib/constantes';
import { Negociacao, ResultadoFollowUp, MotivoPerda } from '../../types';
import { FormLead } from './FormLead';
import { FormOrcamento } from './FormOrcamento';
import { PillStatus } from '../../components/Pills';
import { useToast } from '../../components/Toast';
import { FiltroPeriodo, PeriodoState, estaNoPeriodo } from '../../components/FiltroPeriodo';

const somarDias = (dias: number) => {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return d.toISOString().slice(0, 10);
};

export const FollowUp: React.FC = () => {
  const { clienteId } = useParams<{ clienteId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') || 'fila';

  const { perfil } = useAuth();
  const { data: clientes = [] } = useClientes();
  const clienteAtual = clientes.find((c) => c.id === clienteId);
  const { data: negociacoes = [], isLoading } = useNegociacoes(clienteId);
  const { data: followups = [] } = useFollowUps(clienteId);
  const { data: usuarios = [] } = useUsuarios(clienteId);

  const registrarFollowUp = useRegistrarFollowUp();
  const moverNegociacao = useMoverNegociacao();
  const definirDias = useDefinirFollowUpDias();
  const { showToast } = useToast();

  const cicloDiasAtual = clienteAtual?.followup_dias ?? 7;
  const podeConfigurarCiclo =
    perfil?.papel === 'superadmin' ||
    perfil?.papel === 'agencia' ||
    perfil?.papel === 'admin_cliente';

  const [cicloInput, setCicloInput] = useState(String(cicloDiasAtual));
  useEffect(() => {
    setCicloInput(String(cicloDiasAtual));
  }, [cicloDiasAtual]);

  const [busca, setBusca] = useState('');
  const [filtroResponsavel, setFiltroResponsavel] = useState('todos');
  const [filtroUrgencia, setFiltroUrgencia] = useState<'todos' | 'pendentes' | 'no_prazo'>('todos');
  const [filtroTipoLead, setFiltroTipoLead] = useState<'todos' | 'com_orcamento' | 'sem_orcamento'>('todos');
  const [periodo, setPeriodo] = useState<PeriodoState>({ tipo: 'todos' });

  // Modal de editar lead e gerar orçamento
  const [modalLeadOpen, setModalLeadOpen] = useState(false);
  const [editingLeadId, setEditingLeadId] = useState<string | null>(null);
  const [orcamentoLeadId, setOrcamentoLeadId] = useState<string | null>(null);

  // Modal de registrar follow-up feito
  const [fuModalLead, setFuModalLead] = useState<Negociacao | null>(null);
  const [fuResultado, setFuResultado] = useState<ResultadoFollowUp>('Sem resposta');
  const [fuObs, setFuObs] = useState('');
  const [fuProximo, setFuProximo] = useState(somarDias(cicloDiasAtual));

  // Modal de encerrar (Fechou / Não fechou)
  const [encerrarAction, setEncerrarAction] = useState<{
    lead: Negociacao;
    tipo: 'Fechou' | 'Não fechou';
  } | null>(null);
  const [valorFechado, setValorFechado] = useState('');
  const [dataFechamento, setDataFechamento] = useState(new Date().toISOString().slice(0, 10));
  const [motivoPerda, setMotivoPerda] = useState<MotivoPerda>('Sem resposta');

  const hojeIso = new Date().toISOString().slice(0, 10);

  const getDataAlvo = (n: Negociacao) => {
    if (n.proximo_followup) return n.proximo_followup.slice(0, 10);
    if (n.status === 'Follow-up') return hojeIso;
    const base = new Date(n.ultima_interacao.slice(0, 10) + 'T12:00:00Z');
    base.setUTCDate(base.getUTCDate() + cicloDiasAtual);
    return base.toISOString().slice(0, 10);
  };

  // Calcula situação do prazo de follow-up
  const getSituacao = (n: Negociacao) => {
    const alvo = getDataAlvo(n);
    const atraso = diffDias(alvo); // > 0 atrasado, 0 hoje, < 0 falta X dias
    if (atraso > 0) {
      return {
        urgente: true,
        atrasado: true,
        atraso,
        label: atraso === 1 ? 'Venceu ontem' : `Atrasado há ${atraso}d`,
        badgeClass: 'pill-bad',
      };
    }
    if (atraso === 0) {
      return {
        urgente: true,
        atrasado: false,
        atraso: 0,
        label: 'Cobrar hoje',
        badgeClass: 'pill-warn',
      };
    }
    const faltam = Math.abs(atraso);
    return {
      urgente: false,
      atrasado: false,
      atraso,
      label: faltam === 1 ? 'Cobrar amanhã' : `Em ${faltam} dias (${fdata(alvo)})`,
      badgeClass: 'pill-n',
    };
  };

  // 1. Todos os leads em aberto (com orçamento enviado OU sem resposta antes do orçamento)
  // Só saem daqui quando marcados como Fechou ou Não fechou
  const filaFollowUp = useMemo(() => {
    return negociacoes
      .filter(
        (n) =>
          n.status !== 'Fechou' &&
          n.status !== 'Não fechou' &&
          estaNoPeriodo(n.data_abertura, periodo)
      )
      .sort((a, b) => getDataAlvo(a).localeCompare(getDataAlvo(b)));
  }, [negociacoes, periodo, hojeIso, cicloDiasAtual]);

  const filaFiltrada = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return filaFollowUp.filter((n) => {
      if (filtroResponsavel !== 'todos' && n.responsavel_id !== filtroResponsavel) return false;
      const sit = getSituacao(n);
      if (filtroUrgencia === 'pendentes' && !sit.urgente) return false;
      if (filtroUrgencia === 'no_prazo' && sit.urgente) return false;
      const temOrcamento = (n.valor_orcamento || 0) > 0;
      if (filtroTipoLead === 'com_orcamento' && !temOrcamento) return false;
      if (filtroTipoLead === 'sem_orcamento' && temOrcamento) return false;
      if (!q) return true;
      const texto = `${n.contatos?.nome || ''} ${n.contatos?.telefone || ''} ${n.servico || ''}`.toLowerCase();
      return texto.includes(q);
    });
  }, [filaFollowUp, filtroResponsavel, filtroUrgencia, filtroTipoLead, busca]);

  // 2. Clientes para reativação (compras fechadas há >= 90 dias sem lead aberto)
  const clientesReativacao = useMemo(() => {
    const map: Record<
      string,
      { nome: string; tel: string; bairro: string; ltv: number; compras: number; ultima: string; temAberto: boolean }
    > = {};

    negociacoes.forEach((n) => {
      const tel = n.contatos?.telefone;
      if (!tel) return;
      if (!map[tel]) {
        map[tel] = {
          nome: nomeContato(n.contatos),
          tel,
          bairro: n.contatos?.bairro || '',
          ltv: 0,
          compras: 0,
          ultima: '',
          temAberto: false,
        };
      }
      if (n.status === 'Fechou' && n.data_fechamento) {
        map[tel].ltv += n.valor_fechado || 0;
        map[tel].compras++;
        if (!map[tel].ultima || n.data_fechamento > map[tel].ultima) {
          map[tel].ultima = n.data_fechamento;
        }
      } else if (n.status !== 'Não fechou') {
        map[tel].temAberto = true;
      }
    });

    const q = busca.trim().toLowerCase();
    return Object.values(map)
      .filter((c) => c.compras > 0 && !c.temAberto && diffDias(c.ultima) >= 90)
      .filter((c) => !q || `${c.nome} ${c.tel} ${c.bairro}`.toLowerCase().includes(q))
      .sort((a, b) => b.ltv - a.ltv);
  }, [negociacoes, busca]);

  // KPIs
  const totalFila = filaFollowUp.length;
  const totalUrgentes = filaFollowUp.filter((n) => getSituacao(n).urgente).length;
  const valorEmFollowUp = filaFollowUp.reduce((acc, n) => acc + (n.valor_orcamento || 0), 0);

  // Mapa rápido de negociações para cruzar com o histórico de follow-ups
  const negMap = useMemo(() => {
    const m = new Map<string, Negociacao>();
    negociacoes.forEach((n) => m.set(n.id, n));
    return m;
  }, [negociacoes]);

  // 3. Histórico de follow-ups feitos agrupados por dia (para saber quantos foram feitos por dia e com quem)
  const followupsFeitosPeriodo = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return followups.filter((f) => {
      if (!estaNoPeriodo(f.data, periodo)) return false;
      const neg = negMap.get(f.negociacao_id);
      if (filtroResponsavel !== 'todos' && neg?.responsavel_id !== filtroResponsavel && f.criado_por !== filtroResponsavel) {
        return false;
      }
      if (!q) return true;
      const texto = `${neg?.contatos?.nome || ''} ${neg?.contatos?.telefone || ''} ${neg?.servico || ''} ${f.resultado} ${f.observacao || ''}`.toLowerCase();
      return texto.includes(q);
    });
  }, [followups, periodo, busca, filtroResponsavel, negMap]);

  const feitosHoje = useMemo(
    () => followups.filter((f) => f.data.slice(0, 10) === hojeIso).length,
    [followups, hojeIso]
  );

  const historicoPorDia = useMemo(() => {
    const grupos: Record<string, typeof followupsFeitosPeriodo> = {};
    followupsFeitosPeriodo.forEach((f) => {
      const dia = f.data.slice(0, 10);
      if (!grupos[dia]) grupos[dia] = [];
      grupos[dia].push(f);
    });
    return Object.entries(grupos)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([dia, itens]) => ({ dia, itens }));
  }, [followupsFeitosPeriodo]);

  const handleSalvarCiclo = async () => {
    if (!clienteId) return;
    const dias = Number(cicloInput);
    if (!dias || dias < 1 || dias > 90) {
      showToast('Informe um ciclo entre 1 e 90 dias.');
      return;
    }
    try {
      await definirDias.mutateAsync({ cliente_id: clienteId, dias });
      showToast(`Ciclo de follow-up atualizado para ${dias} dias`);
    } catch (err: any) {
      showToast(err.message || 'Erro ao salvar ciclo.');
    }
  };

  const abrirModalFollowUp = (lead: Negociacao) => {
    setFuModalLead(lead);
    setFuResultado('Sem resposta');
    setFuObs('');
    setFuProximo(somarDias(cicloDiasAtual));
  };

  const handleConfirmarFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fuModalLead || !clienteId) return;
    try {
      await registrarFollowUp.mutateAsync({
        negociacao_id: fuModalLead.id,
        cliente_id: clienteId,
        resultado: fuResultado,
        observacao: fuObs.trim(),
        proximo: fuProximo || somarDias(cicloDiasAtual),
      });
      showToast(`Follow-up registrado! Próximo lembrete em ${fdata(fuProximo)}.`);
      setFuModalLead(null);
    } catch (err: any) {
      showToast(err.message || 'Erro ao registrar follow-up.');
    }
  };

  const handleConfirmarEncerrar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!encerrarAction || !clienteId) return;
    try {
      if (encerrarAction.tipo === 'Fechou') {
        const val = Number(valorFechado);
        if (!val || val <= 0) {
          showToast('Informe o valor fechado.');
          return;
        }
        await moverNegociacao.mutateAsync({
          id: encerrarAction.lead.id,
          cliente_id: clienteId,
          novo_status: 'Fechou',
          valor_fechado: val,
          data_fechamento: dataFechamento,
        });
        showToast('Venda fechada! Lead saiu da fila de follow-up.');
      } else {
        await moverNegociacao.mutateAsync({
          id: encerrarAction.lead.id,
          cliente_id: clienteId,
          novo_status: 'Não fechou',
          motivo_perda: motivoPerda,
        });
        showToast('Lead marcado como perdido e removido da fila de follow-up.');
      }
      setEncerrarAction(null);
    } catch (err: any) {
      showToast(err.message || 'Erro ao encerrar negociação.');
    }
  };

  const gerarLinkWhatsapp = (n: Negociacao) => {
    const tel = digits(n.contatos?.telefone);
    const ddi = tel.startsWith('55') ? tel : `55${tel}`;
    const nome = n.contatos?.nome?.trim();
    const saudacao = nome ? `Olá ${nome}!` : 'Olá!';
    const emp = clienteAtual?.nome || 'nossa equipe';
    const serv = n.servico ? ` sobre ${n.servico}` : '';
    const temOrc = (n.valor_orcamento || 0) > 0;
    const msg = temOrc
      ? `${saudacao} Tudo bem? Aqui é da ${emp}. Passando para saber se conseguiu avaliar o orçamento${serv}. Posso ajudar com alguma dúvida?`
      : `${saudacao} Tudo bem? Aqui é da ${emp}. Passando para retomar nosso atendimento${serv} e montar o seu orçamento sem compromisso!`;
    return `https://api.whatsapp.com/send?phone=${ddi}&text=${encodeURIComponent(msg)}`;
  };

  return (
    <div>
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-extrabold tracking-tight text-ink">Follow-up</h1>
            {totalUrgentes > 0 && (
              <span className="pill pill-bad">{totalUrgentes} para cobrar agora</span>
            )}
          </div>
          <p className="text-muted text-xs mt-1">
            Todos os leads em aberto (com orçamento enviado ou sem resposta inicial) permanecem aqui em ciclo de <b>{cicloDiasAtual} dias</b> até
            você marcar como <b>Fechou</b> ou <b>Perdeu</b>.
          </p>
        </div>

        {/* Configurador do ciclo de X dias */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-surface border border-line rounded-[10px] px-3 py-1.5 text-xs">
            <Icon name="clock" size={14} />
            <span className="text-muted">Ciclo:</span>
            {podeConfigurarCiclo ? (
              <>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={cicloInput}
                  onChange={(e) => setCicloInput(e.target.value)}
                  className="w-12 bg-bg border border-line rounded px-1.5 py-0.5 text-center text-ink font-bold text-xs"
                />
                <span className="text-muted">dias</span>
                {Number(cicloInput) !== cicloDiasAtual && (
                  <button
                    type="button"
                    onClick={handleSalvarCiclo}
                    disabled={definirDias.isPending}
                    className="btn btn-sm btn-primary ml-1"
                  >
                    Salvar
                  </button>
                )}
              </>
            ) : (
              <b className="text-ink">{cicloDiasAtual} dias</b>
            )}
          </div>
          <FiltroPeriodo value={periodo} onChange={setPeriodo} />
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-5">
        <div className="card p-4">
          <div className="text-xs text-muted font-medium">Em follow-up ativo</div>
          <div className="text-xl font-extrabold text-ink num mt-1">{totalFila}</div>
          <div className="text-[11px] text-muted mt-0.5">com ou sem orçamento</div>
        </div>

        <div className="card p-4">
          <div className="text-xs text-muted font-medium">Cobrar hoje / atrasados</div>
          <div className={`text-xl font-extrabold num mt-1 ${totalUrgentes > 0 ? 'text-bad' : 'text-good'}`}>
            {totalUrgentes}
          </div>
          <div className="text-[11px] text-muted mt-0.5">precisam de retorno imediato</div>
        </div>

        <div className="card p-4">
          <div className="text-xs text-muted font-medium">Feitos hoje</div>
          <div className="text-xl font-extrabold text-good num mt-1">{feitosHoje}</div>
          <div className="text-[11px] text-muted mt-0.5">
            {followupsFeitosPeriodo.length} no período selecionado
          </div>
        </div>

        <div className="card p-4">
          <div className="text-xs text-muted font-medium">Valor em follow-up</div>
          <div className="text-xl font-extrabold text-ink num mt-1">{brl(valorEmFollowUp)}</div>
          <div className="text-[11px] text-muted mt-0.5">receita em aberto na fila</div>
        </div>

        <div className="card p-4 col-span-2 lg:col-span-1">
          <div className="text-xs text-muted font-medium">Clientes para reativar</div>
          <div className="text-xl font-extrabold text-ink num mt-1">{clientesReativacao.length}</div>
          <div className="text-[11px] text-muted mt-0.5">última compra há 90+ dias</div>
        </div>
      </div>

      {/* Abas */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <button
          onClick={() => setSearchParams({ tab: 'fila' })}
          className={`chip ${activeTab === 'fila' ? 'active' : ''}`}
        >
          Fila de Follow-up ({totalFila})
        </button>
        <button
          onClick={() => setSearchParams({ tab: 'historico' })}
          className={`chip ${activeTab === 'historico' ? 'active' : ''}`}
        >
          Feitos por dia ({followupsFeitosPeriodo.length})
        </button>
        <button
          onClick={() => setSearchParams({ tab: 'reativacao' })}
          className={`chip ${activeTab === 'reativacao' ? 'active' : ''}`}
        >
          Reativação de clientes ({clientesReativacao.length})
        </button>
      </div>

      <div className="card">
        {/* Filtros */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px]">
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

            {activeTab === 'fila' && (
              <>
                <select
                  value={filtroResponsavel}
                  onChange={(e) => setFiltroResponsavel(e.target.value)}
                  className="input-field text-xs w-auto"
                >
                  <option value="todos">Todos responsáveis</option>
                  {usuarios.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nome}
                    </option>
                  ))}
                </select>

                <div className="flex gap-1">
                  <button
                    onClick={() => setFiltroUrgencia('todos')}
                    className={`chip ${filtroUrgencia === 'todos' ? 'active' : ''}`}
                  >
                    Todos
                  </button>
                  <button
                    onClick={() => setFiltroUrgencia('pendentes')}
                    className={`chip ${filtroUrgencia === 'pendentes' ? 'active' : ''}`}
                  >
                    Cobrar agora ({totalUrgentes})
                  </button>
                  <button
                    onClick={() => setFiltroUrgencia('no_prazo')}
                    className={`chip ${filtroUrgencia === 'no_prazo' ? 'active' : ''}`}
                  >
                    No prazo
                  </button>
                </div>

                <div className="flex gap-1">
                  <button
                    onClick={() => setFiltroTipoLead('todos')}
                    className={`chip ${filtroTipoLead === 'todos' ? 'active' : ''}`}
                  >
                    Todos os leads
                  </button>
                  <button
                    onClick={() => setFiltroTipoLead('sem_orcamento')}
                    className={`chip ${filtroTipoLead === 'sem_orcamento' ? 'active' : ''}`}
                  >
                    Sem orçamento
                  </button>
                  <button
                    onClick={() => setFiltroTipoLead('com_orcamento')}
                    className={`chip ${filtroTipoLead === 'com_orcamento' ? 'active' : ''}`}
                  >
                    Com orçamento
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {activeTab === 'fila' ? (
          isLoading ? (
            <div className="text-center py-8 text-muted text-xs">Carregando fila de follow-up...</div>
          ) : !filaFiltrada.length ? (
            <div className="text-center py-10 text-muted text-xs">
              Nenhum lead na fila de follow-up. Assim que um orçamento for marcado como <b>Enviado</b>, o lead aparece aqui.
            </div>
          ) : (
            <div className="divide-y divide-line2">
              {filaFiltrada.map((n) => {
                const sit = getSituacao(n);
                const tel = n.contatos?.telefone;
                const tentativas = n.followup_count || 0;

                return (
                  <div
                    key={n.id}
                    className={`py-3.5 px-2 flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-lg transition-colors ${
                      sit.atrasado ? 'bg-bad-soft/20' : sit.urgente ? 'bg-warn-soft/20' : 'hover:bg-bg/40'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingLeadId(n.id);
                            setModalLeadOpen(true);
                          }}
                          className="font-bold text-sm text-ink hover:text-accent text-left"
                        >
                          {nomeContato(n.contatos)}
                        </button>
                        <span className={`pill ${sit.badgeClass}`}>{sit.label}</span>
                        <PillStatus status={n.status} />
                        {!(n.valor_orcamento > 0) && (
                          <span className="pill pill-info">Sem orçamento</span>
                        )}
                        <span className="pill pill-n">
                          {tentativas === 0
                            ? 'Nenhum follow-up ainda'
                            : tentativas === 1
                            ? '1 follow-up feito'
                            : `${tentativas} follow-ups feitos`}
                        </span>
                      </div>

                      <div className="text-xs text-muted flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        {n.contatos?.nome && tel && <span>{tel}</span>}
                        {n.servico && <span className="text-ink font-medium">{n.servico}</span>}
                        {n.valor_orcamento > 0 && (
                          <span className="num font-bold text-ink">{brl(n.valor_orcamento)}</span>
                        )}
                        {n.origem && <span>Origem: {n.origem}</span>}
                        <span>Último contato: {contatoTexto(n.ultima_interacao)}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 flex-none">
                      {tel && (
                        <a
                          href={gerarLinkWhatsapp(n)}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-sm"
                          title="Chamar no WhatsApp"
                        >
                          <Icon name="chat" size={14} /> WhatsApp
                        </a>
                      )}
                      {!(n.valor_orcamento > 0) && (
                        <button
                          onClick={() => setOrcamentoLeadId(n.id)}
                          className="btn btn-sm"
                          title="Gerar orçamento para este lead"
                        >
                          Orçamento
                        </button>
                      )}
                      <button
                        onClick={() => abrirModalFollowUp(n)}
                        className="btn btn-sm btn-primary"
                        title="Registra contato feito e reinicia o ciclo de follow-up"
                      >
                        <Icon name="checkCircle" size={14} /> Follow-up feito
                      </button>
                      <button
                        onClick={() => {
                          setEncerrarAction({ lead: n, tipo: 'Fechou' });
                          setValorFechado(n.valor_orcamento ? String(n.valor_orcamento) : '');
                          setDataFechamento(hojeIso);
                        }}
                        className="btn btn-sm"
                      >
                        Fechou
                      </button>
                      <button
                        onClick={() => {
                          setEncerrarAction({ lead: n, tipo: 'Não fechou' });
                          setMotivoPerda('Sem resposta');
                        }}
                        className="btn btn-sm btn-danger"
                      >
                        Perdeu
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : activeTab === 'historico' ? (
          !historicoPorDia.length ? (
            <div className="text-center py-10 text-muted text-xs">
              Nenhum follow-up registrado neste período. Quando você clicar em <b>Follow-up feito</b>,
              ele fica registrado aqui com a data e o nome do cliente.
            </div>
          ) : (
            <div className="space-y-4">
              {historicoPorDia.map(({ dia, itens }) => {
                const labelDia =
                  dia === hojeIso ? `Hoje (${fdata(dia)})` : fdata(dia);
                return (
                  <div key={dia} className="rounded-xl border border-line overflow-hidden">
                    <div className="flex items-center justify-between px-3.5 py-2 bg-bg/70 border-b border-line2">
                      <b className="text-xs text-ink">{labelDia}</b>
                      <span className="pill pill-good">
                        {itens.length === 1
                          ? '1 follow-up feito'
                          : `${itens.length} follow-ups feitos`}
                      </span>
                    </div>
                    <div className="divide-y divide-line2">
                      {itens.map((f) => {
                        const neg = negMap.get(f.negociacao_id);
                        const tel = neg?.contatos?.telefone;
                        return (
                          <div
                            key={f.id}
                            className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-bg/40"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (neg) {
                                      setEditingLeadId(neg.id);
                                      setModalLeadOpen(true);
                                    }
                                  }}
                                  className="font-bold text-ink hover:text-accent text-left"
                                >
                                  {neg ? nomeContato(neg.contatos) : 'Contato'}
                                </button>
                                <span className="pill pill-n">{f.resultado}</span>
                                {neg && <PillStatus status={neg.status} />}
                              </div>
                              <div className="text-muted flex flex-wrap gap-x-3">
                                {neg?.contatos?.nome && tel && <span>{tel}</span>}
                                {neg?.servico && <span>{neg.servico}</span>}
                                {f.observacao && <span className="text-ink">“{f.observacao}”</span>}
                              </div>
                            </div>
                            <div className="text-[11px] text-muted flex items-center gap-2 flex-none">
                              {f.proximo_em && <span>Próximo: {fdata(f.proximo_em)}</span>}
                              {tel && (
                                <a
                                  href={`https://wa.me/55${digits(tel)}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="btn btn-sm"
                                >
                                  <Icon name="chat" size={13} />
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : !clientesReativacao.length ? (
          <div className="text-center py-10 text-muted text-xs">
            Nenhum cliente antigo (90+ dias) disponível para reativação.
          </div>
        ) : (
          <div className="divide-y divide-line2">
            {clientesReativacao.map((c) => (
              <div
                key={c.tel}
                className="py-3 px-2 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <b className="text-sm text-ink block">{c.nome}</b>
                  <span className="text-xs text-muted">
                    {c.tel} · {c.compras} compra(s) · LTV <b className="text-ink num">{brl(c.ltv)}</b> ·
                    Última em {fdata(c.ultima)}
                  </span>
                </div>
                <a
                  href={`https://api.whatsapp.com/send?phone=55${digits(c.tel)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm btn-primary"
                >
                  <Icon name="chat" size={14} /> Reativar no WhatsApp
                </a>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal: Registrar Follow-up feito */}
      <Modal
        isOpen={!!fuModalLead}
        onClose={() => setFuModalLead(null)}
        title="Registrar follow-up feito"
        subtitle={`O lead ${nomeContato(fuModalLead?.contatos)} continua na fila de follow-up com o ciclo renovado.`}
      >
        <form onSubmit={handleConfirmarFollowUp} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="fu-res">
              O que aconteceu nesse contato? *
            </label>
            <select
              id="fu-res"
              value={fuResultado}
              onChange={(e) => setFuResultado(e.target.value as ResultadoFollowUp)}
              className="input-field text-sm"
            >
              {RESULTADOS_FOLLOWUP.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="fu-prox">
              Lembrar novamente em (ciclo padrão: {cicloDiasAtual} dias) *
            </label>
            <input
              id="fu-prox"
              type="date"
              required
              min={hojeIso}
              value={fuProximo}
              onChange={(e) => setFuProximo(e.target.value)}
              className="input-field text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="fu-obs">
              Observação (opcional)
            </label>
            <textarea
              id="fu-obs"
              rows={2}
              value={fuObs}
              onChange={(e) => setFuObs(e.target.value)}
              className="input-field text-sm"
              placeholder="Ex.: Pediu para retornar sexta após falar com o sócio"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-line">
            <button type="button" onClick={() => setFuModalLead(null)} className="btn btn-sm">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={registrarFollowUp.isPending}
              className="btn btn-sm btn-primary"
            >
              {registrarFollowUp.isPending ? 'Registrando...' : 'Confirmar follow-up'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Encerrar (Fechou ou Perdeu) */}
      <Modal
        isOpen={!!encerrarAction}
        onClose={() => setEncerrarAction(null)}
        title={encerrarAction?.tipo === 'Fechou' ? 'Fechar venda' : 'Marcar como perdido'}
        subtitle={
          encerrarAction?.tipo === 'Fechou'
            ? `Confirme o valor fechado de ${nomeContato(encerrarAction?.lead.contatos)}. O lead sairá do follow-up.`
            : `Informe o motivo da perda de ${nomeContato(encerrarAction?.lead.contatos)}. O lead sairá do follow-up.`
        }
      >
        <form onSubmit={handleConfirmarEncerrar} className="space-y-3.5">
          {encerrarAction?.tipo === 'Fechou' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-muted mb-1" htmlFor="fu-val">
                  Valor fechado (R$) *
                </label>
                <input
                  id="fu-val"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={valorFechado}
                  onChange={(e) => setValorFechado(e.target.value)}
                  className="input-field text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted mb-1" htmlFor="fu-dt">
                  Data do fechamento *
                </label>
                <input
                  id="fu-dt"
                  type="date"
                  required
                  max={hojeIso}
                  value={dataFechamento}
                  onChange={(e) => setDataFechamento(e.target.value)}
                  className="input-field text-sm"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-muted mb-1" htmlFor="fu-mot">
                Motivo da perda *
              </label>
              <select
                id="fu-mot"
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
            <button type="button" onClick={() => setEncerrarAction(null)} className="btn btn-sm">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={moverNegociacao.isPending}
              className={`btn btn-sm ${encerrarAction?.tipo === 'Fechou' ? 'btn-primary' : 'btn-danger'}`}
            >
              {moverNegociacao.isPending ? 'Salvando...' : 'Confirmar'}
            </button>
          </div>
        </form>
      </Modal>

      {clienteAtual && (
        <>
          <FormLead
            isOpen={modalLeadOpen}
            onClose={() => setModalLeadOpen(false)}
            clienteId={clienteAtual.id}
            servicos={clienteAtual.servicos}
            leadId={editingLeadId}
            onAbrirOrcamento={(negId) => setOrcamentoLeadId(negId)}
          />
          <FormOrcamento
            isOpen={!!orcamentoLeadId}
            onClose={() => setOrcamentoLeadId(null)}
            clienteId={clienteAtual.id}
            servicos={clienteAtual.servicos}
            defaultNegociacaoId={orcamentoLeadId}
          />
        </>
      )}
    </div>
  );
};
