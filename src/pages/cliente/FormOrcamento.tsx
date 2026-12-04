import React, { useState, useEffect } from 'react';
import { Modal } from '../../components/Modal';
import { useNegociacoes, useOrcamentos, useSalvarOrcamento, useExcluirOrcamento } from '../../queries';
import { StatusOrcamento, MotivoPerda } from '../../types';
import { STATUS_ORCAMENTO_LISTA, MOTIVOS_LISTA } from '../../lib/constantes';
import { nomeContato } from '../../lib/format';
import { useToast } from '../../components/Toast';

interface FormOrcamentoProps {
  isOpen: boolean;
  onClose: () => void;
  clienteId: string;
  servicos: string[];
  orcamentoId?: string | null;
  defaultNegociacaoId?: string | null;
}

export const FormOrcamento: React.FC<FormOrcamentoProps> = ({
  isOpen,
  onClose,
  clienteId,
  servicos,
  orcamentoId,
  defaultNegociacaoId,
}) => {
  const { data: negociacoes = [] } = useNegociacoes(clienteId);
  const { data: orcamentos = [] } = useOrcamentos(clienteId);
  const salvarOrcamento = useSalvarOrcamento();
  const excluirOrcamento = useExcluirOrcamento();
  const { showToast } = useToast();

  const [negociacaoId, setNegociacaoId] = useState('');
  const [descricao, setDescricao] = useState('');
  const [valor, setValor] = useState('');
  const [status, setStatus] = useState<StatusOrcamento>('Rascunho');
  const [motivoPerda, setMotivoPerda] = useState<MotivoPerda>('Preço');
  const [observacoes, setObservacoes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (orcamentoId) {
      const o = orcamentos.find((item) => item.id === orcamentoId);
      if (o) {
        setNegociacaoId(o.negociacao_id);
        setDescricao(o.descricao || '');
        setValor(o.valor ? String(o.valor) : '');
        setStatus(o.status);
        setMotivoPerda(o.motivo_perda || 'Preço');
        setObservacoes(o.observacoes || '');
      }
    } else {
      const targetNegId = defaultNegociacaoId || negociacoes[0]?.id || '';
      const targetNeg = negociacoes.find((n) => n.id === targetNegId);
      setNegociacaoId(targetNegId);
      setDescricao(targetNeg?.servico || servicos[0] || '');
      setValor('');
      setStatus('Rascunho');
      setMotivoPerda('Preço');
      setObservacoes('');
    }
  }, [isOpen, orcamentoId, defaultNegociacaoId, orcamentos, negociacoes, servicos]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!negociacaoId) {
      showToast('Selecione o lead para vincular o orçamento.');
      return;
    }
    const valorNum = Number(valor) || 0;
    if (status === 'Aprovado' && valorNum <= 0) {
      showToast('Orçamento aprovado precisa ter valor maior que zero.');
      return;
    }

    setSaving(true);
    try {
      await salvarOrcamento.mutateAsync({
        id: orcamentoId || undefined,
        cliente_id: clienteId,
        negociacao_id: negociacaoId,
        descricao: descricao.trim(),
        valor: valorNum,
        status,
        motivo_perda: status === 'Perdido' || status === 'Cancelado' ? motivoPerda : null,
        observacoes: observacoes.trim(),
      });

      if (status === 'Enviado') {
        showToast('Orçamento enviado! O lead entrou automaticamente no Follow-up.');
      } else if (status === 'Aprovado') {
        showToast('Orçamento aprovado! Venda registrada automaticamente.');
      } else {
        showToast(orcamentoId ? 'Orçamento atualizado' : 'Orçamento criado');
      }
      onClose();
    } catch (err: any) {
      showToast(err.message || 'Erro ao salvar orçamento.');
    } finally {
      setSaving(false);
    }
  };

  const handleExcluir = async () => {
    if (!orcamentoId) return;
    if (!window.confirm('Excluir este orçamento?')) return;
    try {
      await excluirOrcamento.mutateAsync({ id: orcamentoId, cliente_id: clienteId });
      showToast('Orçamento excluído');
      onClose();
    } catch (err: any) {
      showToast(err.message || 'Erro ao excluir orçamento.');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={orcamentoId ? 'Editar orçamento' : 'Novo orçamento'}
      subtitle="Quando o status mudar para Enviado, o lead entra automaticamente no ciclo de Follow-up."
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="block text-xs font-semibold text-muted mb-1" htmlFor="orc-lead">
            Lead / Contato *
          </label>
          <select
            id="orc-lead"
            required
            disabled={!!orcamentoId}
            value={negociacaoId}
            onChange={(e) => {
              const id = e.target.value;
              setNegociacaoId(id);
              const n = negociacoes.find((item) => item.id === id);
              if (n?.servico && !descricao) setDescricao(n.servico);
            }}
            className="input-field text-sm"
          >
            <option value="">Selecione um lead...</option>
            {negociacoes.map((n) => (
              <option key={n.id} value={n.id}>
                {nomeContato(n.contatos)}
                {n.contatos?.nome && n.contatos?.telefone ? ` · ${n.contatos.telefone}` : ''}
                {n.servico ? ` (${n.servico})` : ''}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-muted mb-1" htmlFor="orc-desc">
            Descrição / Serviço orçado *
          </label>
          <input
            id="orc-desc"
            type="text"
            required
            list="servicos-sugestoes"
            value={descricao}
            onChange={(e) => setDescricao(e.target.value)}
            className="input-field text-sm"
            placeholder="Ex.: Película residencial sala + 2 quartos"
          />
          <datalist id="servicos-sugestoes">
            {servicos.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="orc-val">
              Valor do orçamento (R$) *
            </label>
            <input
              id="orc-val"
              type="number"
              min="0"
              step="0.01"
              required
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              className="input-field text-sm"
              placeholder="Ex.: 1854,35"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="orc-st">
              Status do orçamento *
            </label>
            <select
              id="orc-st"
              value={status}
              onChange={(e) => setStatus(e.target.value as StatusOrcamento)}
              className="input-field text-sm"
            >
              {STATUS_ORCAMENTO_LISTA.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </div>

        {status === 'Enviado' && (
          <div className="p-2.5 rounded-lg bg-info-soft text-info text-xs">
            Ao salvar como <b>Enviado</b>, o lead entra no pipeline de <b>Follow-up</b> e o sistema
            vai lembrar de retornar no prazo configurado.
          </div>
        )}

        {status === 'Em negociação' && (
          <div className="p-2.5 rounded-lg bg-accent-soft text-accent text-xs">
            Alterar o valor ou marcar como <b>Em negociação</b> registra automaticamente o orçamento
            como <b>renegociado</b> para suas métricas.
          </div>
        )}

        {status === 'Aprovado' && (
          <div className="p-2.5 rounded-lg bg-good-soft text-good text-xs">
            Ao salvar como <b>Aprovado</b>, a venda é fechada automaticamente e o lead sai da fila de
            follow-up.
          </div>
        )}

        {(status === 'Perdido' || status === 'Cancelado') && (
          <div className="p-3 bg-bad-soft/30 rounded-lg border border-bad/20">
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="orc-motivo">
              Motivo ({status === 'Perdido' ? 'da perda' : 'do cancelamento'}) *
            </label>
            <select
              id="orc-motivo"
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

        <div>
          <label className="block text-xs font-semibold text-muted mb-1" htmlFor="orc-obs">
            Observações do orçamento
          </label>
          <textarea
            id="orc-obs"
            rows={2}
            value={observacoes}
            onChange={(e) => setObservacoes(e.target.value)}
            className="input-field text-sm"
            placeholder="Condições de pagamento, validade, detalhes técnicos..."
          />
        </div>

        <div className="flex items-center justify-between gap-2 pt-3 border-t border-line">
          {orcamentoId ? (
            <button type="button" onClick={handleExcluir} className="btn btn-sm btn-danger">
              Excluir
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="btn btn-sm">
              Cancelar
            </button>
            <button type="submit" disabled={saving} className="btn btn-sm btn-primary">
              {saving ? 'Salvando...' : 'Salvar orçamento'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
