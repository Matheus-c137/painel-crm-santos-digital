import React, { useState, useEffect, useMemo } from 'react';
import { Modal } from '../../components/Modal';
import {
  useSalvarLead,
  useNegociacoes,
  useUsuarios,
  useOrcamentos,
  useExcluirOrcamento,
  useClientes,
  useAtualizarCategoriasCliente,
} from '../../queries';
import { Origem, VisitaStatus } from '../../types';
import { ORIGENS_LISTA } from '../../lib/constantes';
import { brl, digits, fdata, nomeContato } from '../../lib/format';
import { PillOrcamento, PillStatus } from '../../components/Pills';
import { useToast } from '../../components/Toast';
import { Icon } from '../../components/Icon';
import { useAuth } from '../../auth/AuthContext';

const normalizarTel = (t?: string | null) => {
  const d = digits(t);
  if (d.length >= 12 && d.startsWith('55')) return d.slice(2);
  return d;
};

const normalizarTexto = (s?: string | null) =>
  String(s || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

interface FormLeadProps {
  isOpen: boolean;
  onClose: () => void;
  clienteId: string;
  servicos: string[];
  leadId?: string | null;
  onAbrirOrcamento?: (negociacaoId: string, orcamentoId?: string) => void;
}

const toLocalDatetimeInput = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const FormLead: React.FC<FormLeadProps> = ({
  isOpen,
  onClose,
  clienteId,
  servicos,
  leadId,
  onAbrirOrcamento,
}) => {
  const { data: negociacoes = [] } = useNegociacoes(clienteId);
  const { data: usuarios = [] } = useUsuarios(clienteId);
  const { data: orcamentos = [] } = useOrcamentos(clienteId);
  const { data: clientes = [] } = useClientes();
  const { perfil } = useAuth();
  const salvarLead = useSalvarLead();
  const excluirOrcamento = useExcluirOrcamento();
  const atualizarCategorias = useAtualizarCategoriasCliente();
  const { showToast } = useToast();

  const responsavelPadrao = useMemo(() => {
    const ativos = usuarios.filter((u) => u.status === 'ativo');
    if (ativos.length === 1) return ativos[0].id;
    if (perfil?.id && ativos.some((u) => u.id === perfil.id)) return perfil.id;
    if (usuarios.length === 1) return usuarios[0].id;
    return '';
  }, [usuarios, perfil?.id]);

  const [activeLeadId, setActiveLeadId] = useState<string | null>(leadId || null);
  const [telefone, setTelefone] = useState('');
  const [nome, setNome] = useState('');
  const [bairro, setBairro] = useState('');
  const [servico, setServico] = useState('');
  const [origem, setOrigem] = useState<string>('');
  const [responsavelId, setResponsavelId] = useState('');
  const [observacoes, setObservacoes] = useState('');

  // Visita presencial (opcional)
  const [temVisita, setTemVisita] = useState(false);
  const [visitaEm, setVisitaEm] = useState('');
  const [visitaStatus, setVisitaStatus] = useState<VisitaStatus>('agendada');

  const clienteAtual = clientes.find((c) => c.id === clienteId);
  const listaOrigens = useMemo(() => {
    const base =
      clienteAtual?.origens && clienteAtual.origens.length > 0
        ? clienteAtual.origens
        : ORIGENS_LISTA;
    if (origem && !base.includes(origem)) return [...base, origem];
    return base;
  }, [clienteAtual?.origens, origem]);

  const listaServicos = useMemo(() => {
    const base = clienteAtual?.servicos || servicos || [];
    if (servico && !base.includes(servico)) return [...base, servico];
    return base;
  }, [clienteAtual?.servicos, servicos, servico]);

  // Criação rápida inline de nova origem / novo serviço
  const [criandoOrigem, setCriandoOrigem] = useState(false);
  const [novaOrigemTxt, setNovaOrigemTxt] = useState('');
  const [criandoServico, setCriandoServico] = useState(false);
  const [novoServicoTxt, setNovoServicoTxt] = useState('');

  const handleCriarOrigemRapida = async () => {
    const limpo = novaOrigemTxt.trim();
    if (!limpo) return;
    const base =
      clienteAtual?.origens && clienteAtual.origens.length > 0
        ? clienteAtual.origens
        : ORIGENS_LISTA;
    if (!base.some((o) => normalizarTexto(o) === normalizarTexto(limpo))) {
      try {
        await atualizarCategorias.mutateAsync({
          cliente_id: clienteId,
          origens: [...base, limpo],
        });
        showToast(`Origem "${limpo}" salva!`);
      } catch (err: any) {
        showToast(err.message || 'Erro ao salvar nova origem.');
        return;
      }
    }
    setOrigem(limpo);
    setNovaOrigemTxt('');
    setCriandoOrigem(false);
  };

  const handleCriarServicoRapido = async () => {
    const limpo = novoServicoTxt.trim();
    if (!limpo) return;
    const base = clienteAtual?.servicos || servicos || [];
    if (!base.some((s) => normalizarTexto(s) === normalizarTexto(limpo))) {
      try {
        await atualizarCategorias.mutateAsync({
          cliente_id: clienteId,
          servicos: [...base, limpo],
        });
        showToast(`Serviço "${limpo}" salvo!`);
      } catch (err: any) {
        showToast(err.message || 'Erro ao salvar novo serviço.');
        return;
      }
    }
    setServico(limpo);
    setNovoServicoTxt('');
    setCriandoServico(false);
  };

  const [saving, setSaving] = useState(false);

  // Sincronizar activeLeadId quando o modal abre ou muda a prop leadId
  useEffect(() => {
    if (isOpen) {
      setActiveLeadId(leadId || null);
    }
  }, [isOpen, leadId]);

  const orcamentosDoLead = activeLeadId
    ? orcamentos.filter((o) => o.negociacao_id === activeLeadId)
    : [];

  // Detecção de duplicidade em tempo real (apenas ao criar novo lead)
  const duplicidade = useMemo(() => {
    if (activeLeadId) return null;
    const telNorm = normalizarTel(telefone);
    const nomeNorm = normalizarTexto(nome);

    if (telNorm.length >= 8) {
      const mesmoTel = negociacoes.filter(
        (n) => normalizarTel(n.contatos?.telefone) === telNorm
      );
      if (mesmoTel.length > 0) {
        const aberto = mesmoTel.find((n) => n.status !== 'Fechou' && n.status !== 'Não fechou');
        if (aberto) {
          return { tipo: 'tel_aberto' as const, lead: aberto, totalCompras: mesmoTel.filter((n) => n.status === 'Fechou').length };
        }
        return { tipo: 'tel_historico' as const, lead: mesmoTel[0], totalCompras: mesmoTel.filter((n) => n.status === 'Fechou').length };
      }
    }

    if (nomeNorm.length >= 4) {
      const mesmoNomeAberto = negociacoes.find(
        (n) =>
          n.status !== 'Fechou' &&
          n.status !== 'Não fechou' &&
          normalizarTexto(n.contatos?.nome) === nomeNorm
      );
      if (mesmoNomeAberto) {
        return { tipo: 'nome_aberto' as const, lead: mesmoNomeAberto, totalCompras: 0 };
      }
    }

    return null;
  }, [activeLeadId, telefone, nome, negociacoes]);

  useEffect(() => {
    if (!isOpen) return;
    if (activeLeadId) {
      const n = negociacoes.find((item) => item.id === activeLeadId);
      if (n) {
        setTelefone(n.contatos?.telefone || '');
        setNome(n.contatos?.nome || '');
        setBairro(n.contatos?.bairro || '');
        setServico(n.servico || '');
        setOrigem(n.origem || '');
        setResponsavelId(n.responsavel_id || '');
        setObservacoes(n.observacoes || '');
        const hasV = Boolean(n.visita_em || n.visita_status);
        setTemVisita(hasV);
        setVisitaEm(toLocalDatetimeInput(n.visita_em));
        setVisitaStatus(n.visita_status || 'agendada');
      }
    } else {
      setTelefone('');
      setNome('');
      setBairro('');
      setServico('');
      setOrigem('');
      setResponsavelId(responsavelPadrao);
      setObservacoes('');
      setTemVisita(false);
      setVisitaEm('');
      setVisitaStatus('agendada');
    }
  }, [activeLeadId, isOpen, negociacoes, responsavelPadrao]);

  const handleSubmit = async (e: React.FormEvent, abrirOrcamentoDepois = false) => {
    e.preventDefault();
    if (!telefone.trim()) {
      showToast('Informe o telefone do contato.');
      return;
    }

    if (!activeLeadId && duplicidade?.tipo === 'tel_aberto') {
      showToast('Este telefone já tem um lead em andamento. Clique em "Abrir ficha existente" para evitar duplicidade.');
      return;
    }

    if (temVisita && visitaStatus === 'agendada' && !visitaEm) {
      showToast('Informe a data e hora da visita agendada.');
      return;
    }

    setSaving(true);
    try {
      const savedId = await salvarLead.mutateAsync({
        id: activeLeadId || undefined,
        cliente_id: clienteId,
        telefone: telefone.trim(),
        nome: nome.trim(),
        bairro: bairro.trim(),
        servico: servico.trim(),
        origem: (origem || null) as Origem | null,
        responsavel_id: responsavelId || null,
        observacoes: observacoes.trim(),
        visita_em: temVisita && visitaEm ? new Date(visitaEm).toISOString() : null,
        visita_status: temVisita ? visitaStatus : null,
      });

      showToast(activeLeadId ? 'Dados do lead atualizados' : 'Contato cadastrado');
      onClose();
      if (abrirOrcamentoDepois && onAbrirOrcamento && savedId) {
        onAbrirOrcamento(savedId);
      }
    } catch (err: any) {
      showToast(err.message || 'Erro ao salvar lead.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={activeLeadId ? 'Atualizar contato / lead' : 'Novo contato'}
      subtitle="Apenas o telefone é obrigatório. Você pode completar nome, origem e serviço conforme a conversa evolui."
    >
      <form onSubmit={(e) => handleSubmit(e, false)} className="space-y-3.5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="lead-tel">
              Telefone / WhatsApp *
            </label>
            <input
              id="lead-tel"
              type="text"
              required
              autoFocus
              value={telefone}
              onChange={(e) => setTelefone(e.target.value)}
              className="input-field text-sm"
              placeholder="(85) 99999-9999"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="lead-nome">
              Nome <span className="font-normal opacity-70">(opcional)</span>
            </label>
            <input
              id="lead-nome"
              type="text"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              className="input-field text-sm"
              placeholder="Pode preencher depois"
            />
          </div>
        </div>

        {/* Alerta de duplicidade */}
        {duplicidade?.tipo === 'tel_aberto' && (
          <div className="p-3 rounded-xl border border-bad/40 bg-bad-soft/30 text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-bad font-bold">
                Telefone já cadastrado com atendimento em andamento!
              </div>
              <PillStatus status={duplicidade.lead.status} />
            </div>
            <div className="text-ink">
              <b>{nomeContato(duplicidade.lead.contatos)}</b>
              {duplicidade.lead.servico ? ` · ${duplicidade.lead.servico}` : ''} · aberto em{' '}
              {fdata(duplicidade.lead.data_abertura)}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setActiveLeadId(duplicidade.lead.id)}
                className="btn btn-sm btn-primary"
              >
                Abrir ficha existente
              </button>
            </div>
          </div>
        )}

        {duplicidade?.tipo === 'tel_historico' && (
          <div className="p-3 rounded-xl border border-gold/40 bg-gold-soft/30 text-xs flex flex-wrap items-center justify-between gap-2">
            <div>
              <b className="text-ink block">
                Cliente já cadastrado ({duplicidade.totalCompras > 0 ? `${duplicidade.totalCompras} compra(s) anterior(es)` : 'atendimento anterior encerrado'})
              </b>
              <span className="text-muted">
                {nomeContato(duplicidade.lead.contatos)}
                {duplicidade.lead.contatos?.bairro ? ` · ${duplicidade.lead.contatos.bairro}` : ''} — você pode abrir uma nova negociação de retorno.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (duplicidade.lead.contatos?.nome) setNome(duplicidade.lead.contatos.nome);
                if (duplicidade.lead.contatos?.bairro) setBairro(duplicidade.lead.contatos.bairro);
                if (!origem) setOrigem('Cliente antigo');
              }}
              className="btn btn-sm flex-none"
            >
              Preencher dados
            </button>
          </div>
        )}

        {duplicidade?.tipo === 'nome_aberto' && (
          <div className="p-2.5 rounded-xl border border-warn/40 bg-warn-soft/30 text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="text-ink">
              Já existe um lead em andamento com esse nome (<b>{duplicidade.lead.contatos?.telefone}</b>).
            </span>
            <button
              type="button"
              onClick={() => setActiveLeadId(duplicidade.lead.id)}
              className="btn btn-sm flex-none"
            >
              Abrir ficha existente
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-muted" htmlFor="lead-origem">
                Origem <span className="font-normal opacity-70">(opcional)</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setCriandoOrigem((v) => !v);
                  setNovaOrigemTxt('');
                }}
                className="text-[11px] font-semibold text-accent hover:underline"
              >
                {criandoOrigem ? 'Cancelar' : '+ Nova'}
              </button>
            </div>
            {criandoOrigem ? (
              <div className="flex gap-1.5">
                <input
                  type="text"
                  autoFocus
                  value={novaOrigemTxt}
                  onChange={(e) => setNovaOrigemTxt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCriarOrigemRapida();
                    }
                  }}
                  placeholder="Ex.: TikTok, Fachada..."
                  className="input-field text-xs flex-1"
                />
                <button
                  type="button"
                  onClick={handleCriarOrigemRapida}
                  disabled={atualizarCategorias.isPending || !novaOrigemTxt.trim()}
                  className="btn btn-sm btn-primary flex-none"
                >
                  Salvar
                </button>
              </div>
            ) : (
              <select
                id="lead-origem"
                value={origem}
                onChange={(e) => setOrigem(e.target.value)}
                className="input-field text-sm"
              >
                <option value="">Não informada ainda</option>
                {listaOrigens.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-muted" htmlFor="lead-servico">
                O que deseja / Serviço <span className="font-normal opacity-70">(opcional)</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setCriandoServico((v) => !v);
                  setNovoServicoTxt('');
                }}
                className="text-[11px] font-semibold text-accent hover:underline"
              >
                {criandoServico ? 'Cancelar' : '+ Novo'}
              </button>
            </div>
            {criandoServico ? (
              <div className="flex gap-1.5">
                <input
                  type="text"
                  autoFocus
                  value={novoServicoTxt}
                  onChange={(e) => setNovoServicoTxt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCriarServicoRapido();
                    }
                  }}
                  placeholder="Ex.: Película Blackout..."
                  className="input-field text-xs flex-1"
                />
                <button
                  type="button"
                  onClick={handleCriarServicoRapido}
                  disabled={atualizarCategorias.isPending || !novoServicoTxt.trim()}
                  className="btn btn-sm btn-primary flex-none"
                >
                  Salvar
                </button>
              </div>
            ) : (
              <select
                id="lead-servico"
                value={servico}
                onChange={(e) => setServico(e.target.value)}
                className="input-field text-sm"
              >
                <option value="">A definir na conversa</option>
                {listaServicos.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="lead-bairro">
              Bairro / Endereço
            </label>
            <input
              id="lead-bairro"
              type="text"
              value={bairro}
              onChange={(e) => setBairro(e.target.value)}
              className="input-field text-sm"
              placeholder="Ex.: Aldeota"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="lead-resp">
              Responsável
            </label>
            <select
              id="lead-resp"
              value={responsavelId}
              onChange={(e) => setResponsavelId(e.target.value)}
              className="input-field text-sm"
            >
              <option value="">Sem responsável</option>
              {usuarios.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nome}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Visita Presencial (Opcional) */}
        <div className="p-3 rounded-xl border border-line bg-bg/40 space-y-2.5">
          <label className="flex items-center gap-2 text-xs font-semibold text-ink cursor-pointer select-none">
            <input
              type="checkbox"
              checked={temVisita}
              onChange={(e) => {
                setTemVisita(e.target.checked);
                if (e.target.checked && !visitaStatus) setVisitaStatus('agendada');
              }}
              className="rounded border-line"
            />
            <Icon name="calendar" size={14} />
            <span>Precisa de visita presencial antes do orçamento</span>
          </label>

          {temVisita && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-semibold text-muted mb-1" htmlFor="lead-visita-em">
                  Data e hora da visita
                </label>
                <input
                  id="lead-visita-em"
                  type="datetime-local"
                  value={visitaEm}
                  onChange={(e) => setVisitaEm(e.target.value)}
                  className="input-field text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-muted mb-1" htmlFor="lead-visita-st">
                  Situação da visita
                </label>
                <select
                  id="lead-visita-st"
                  value={visitaStatus}
                  onChange={(e) => setVisitaStatus(e.target.value as VisitaStatus)}
                  className="input-field text-xs"
                >
                  <option value="agendada">Agendada</option>
                  <option value="realizada">Realizada</option>
                  <option value="cancelada">Cancelada</option>
                </select>
              </div>
            </div>
          )}
        </div>

        {/* Orçamentos vinculados (ao editar) */}
        {activeLeadId && orcamentosDoLead.length > 0 && (
          <div className="p-3 rounded-xl border border-line bg-bg/40 space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-[11px] font-semibold text-muted uppercase tracking-wider">
                Orçamentos deste lead ({orcamentosDoLead.length})
              </div>
              <span className="text-[10px] text-muted">Edite para atualizar valor ou serviço sem duplicar</span>
            </div>
            <div className="divide-y divide-line2">
              {orcamentosDoLead.map((o) => (
                <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 text-xs py-1.5">
                  <div className="min-w-0">
                    <span className="truncate text-ink font-medium block">
                      {o.descricao || 'Orçamento'}
                    </span>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="num font-bold text-ink">{brl(o.valor)}</span>
                      {o.foi_renegociado && o.valor_inicial > 0 && o.valor_inicial !== o.valor && (
                        <span className="text-[10px] text-muted line-through num">
                          {brl(o.valor_inicial)}
                        </span>
                      )}
                      <PillOrcamento status={o.status} />
                      {o.foi_renegociado && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-gold-soft text-gold font-semibold">
                          Renegociado
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 flex-none">
                    {onAbrirOrcamento && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onAbrirOrcamento(activeLeadId, o.id);
                        }}
                        className="btn btn-sm"
                      >
                        Editar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm(`Remover o orçamento "${o.descricao || 'Orçamento'}" (${brl(o.valor)})?`)) return;
                        try {
                          await excluirOrcamento.mutateAsync({ id: o.id, cliente_id: clienteId });
                          showToast('Orçamento removido');
                        } catch (err: any) {
                          showToast(err.message || 'Erro ao remover orçamento.');
                        }
                      }}
                      className="btn btn-sm btn-danger"
                    >
                      Remover
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-muted mb-1" htmlFor="lead-obs">
            Anotações da conversa
          </label>
          <textarea
            id="lead-obs"
            rows={2}
            value={observacoes}
            onChange={(e) => setObservacoes(e.target.value)}
            className="input-field text-sm"
            placeholder="Detalhes do que o cliente precisa, medidas, preferências..."
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-line">
          {onAbrirOrcamento ? (
            <button
              type="button"
              disabled={saving || duplicidade?.tipo === 'tel_aberto'}
              onClick={(e) => handleSubmit(e, true)}
              className="btn btn-sm"
              title="Salva o contato e abre a tela para gerar um orçamento"
            >
              <Icon name="money" size={14} /> Salvar e gerar orçamento
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn btn-sm">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || duplicidade?.tipo === 'tel_aberto'}
              className="btn btn-sm btn-primary"
            >
              {saving ? 'Salvando...' : 'Salvar'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
