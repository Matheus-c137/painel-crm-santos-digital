import React, { useState, useEffect } from 'react';
import { Modal } from '../../components/Modal';
import { useSalvarLead, useNegociacoes, useUsuarios, useOrcamentos, useExcluirOrcamento } from '../../queries';
import { Origem, VisitaStatus } from '../../types';
import { ORIGENS_LISTA } from '../../lib/constantes';
import { brl } from '../../lib/format';
import { PillOrcamento } from '../../components/Pills';
import { useToast } from '../../components/Toast';
import { Icon } from '../../components/Icon';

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
  const salvarLead = useSalvarLead();
  const excluirOrcamento = useExcluirOrcamento();
  const { showToast } = useToast();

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

  const [saving, setSaving] = useState(false);

  const orcamentosDoLead = leadId
    ? orcamentos.filter((o) => o.negociacao_id === leadId)
    : [];

  useEffect(() => {
    if (!isOpen) return;
    if (leadId) {
      const n = negociacoes.find((item) => item.id === leadId);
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
      setResponsavelId('');
      setObservacoes('');
      setTemVisita(false);
      setVisitaEm('');
      setVisitaStatus('agendada');
    }
  }, [leadId, isOpen, negociacoes]);

  const handleSubmit = async (e: React.FormEvent, abrirOrcamentoDepois = false) => {
    e.preventDefault();
    if (!telefone.trim()) {
      showToast('Informe o telefone do contato.');
      return;
    }

    if (temVisita && visitaStatus === 'agendada' && !visitaEm) {
      showToast('Informe a data e hora da visita agendada.');
      return;
    }

    setSaving(true);
    try {
      const savedId = await salvarLead.mutateAsync({
        id: leadId || undefined,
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

      showToast(leadId ? 'Dados do lead atualizados' : 'Contato cadastrado');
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
      title={leadId ? 'Atualizar contato / lead' : 'Novo contato'}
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

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="lead-origem">
              Origem <span className="font-normal opacity-70">(opcional)</span>
            </label>
            <select
              id="lead-origem"
              value={origem}
              onChange={(e) => setOrigem(e.target.value)}
              className="input-field text-sm"
            >
              <option value="">Não informada ainda</option>
              {ORIGENS_LISTA.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="lead-servico">
              O que deseja / Serviço <span className="font-normal opacity-70">(opcional)</span>
            </label>
            <select
              id="lead-servico"
              value={servico}
              onChange={(e) => setServico(e.target.value)}
              className="input-field text-sm"
            >
              <option value="">A definir na conversa</option>
              {servicos.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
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
        {leadId && orcamentosDoLead.length > 0 && (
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
                          onAbrirOrcamento(leadId, o.id);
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
              disabled={saving}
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
            <button type="submit" disabled={saving} className="btn btn-sm btn-primary">
              {saving ? 'Salvando...' : 'Salvar'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
