import React, { useState, useMemo, useEffect } from 'react';
import { Modal } from '../../components/Modal';
import { useRegistrarVendaDireta, useUsuarios, useContatos } from '../../queries';
import { nomeContato, digits } from '../../lib/format';
import { useToast } from '../../components/Toast';
import { Icon } from '../../components/Icon';
import { useAuth } from '../../auth/AuthContext';

interface FormVendaProps {
  isOpen: boolean;
  onClose: () => void;
  clienteId: string;
  servicos: string[];
}

export const FormVenda: React.FC<FormVendaProps> = ({
  isOpen,
  onClose,
  clienteId,
  servicos,
}) => {
  const { data: usuarios = [] } = useUsuarios(clienteId);
  const { data: contatos = [] } = useContatos(clienteId);
  const { perfil } = useAuth();
  const registrarVenda = useRegistrarVendaDireta();
  const { showToast } = useToast();

  const responsavelPadrao = useMemo(() => {
    const ativos = usuarios.filter((u) => u.status === 'ativo');
    if (ativos.length === 1) return ativos[0].id;
    if (perfil?.id && ativos.some((u) => u.id === perfil.id)) return perfil.id;
    if (usuarios.length === 1) return usuarios[0].id;
    return '';
  }, [usuarios, perfil?.id]);

  // 'cadastrado' = já existe no sistema | 'externo' = cliente antigo de outro sistema
  const [modo, setModo] = useState<'cadastrado' | 'externo'>('cadastrado');
  const [buscaContato, setBuscaContato] = useState('');
  const [contatoSelecionadoId, setContatoSelecionadoId] = useState('');

  // Campos para cliente antigo de outro sistema
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [bairro, setBairro] = useState('');

  const [servico, setServico] = useState(servicos[0] || '');
  const [valor, setValor] = useState('');
  const [data, setData] = useState(new Date().toISOString().slice(0, 10));
  const [responsavelId, setResponsavelId] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setModo(contatos.length > 0 ? 'cadastrado' : 'externo');
    setBuscaContato('');
    setContatoSelecionadoId('');
    setNome('');
    setTelefone('');
    setBairro('');
    setServico(servicos[0] || '');
    setValor('');
    setData(new Date().toISOString().slice(0, 10));
    setResponsavelId(responsavelPadrao);
    setObservacoes('');
  }, [isOpen, servicos, contatos.length, responsavelPadrao]);

  const contatosFiltrados = useMemo(() => {
    const q = buscaContato.trim().toLowerCase();
    const qDig = digits(q);
    if (!q) return contatos.slice(0, 50);
    return contatos
      .filter((c) => {
        const n = (c.nome || '').toLowerCase();
        const t = c.telefone_digitos || digits(c.telefone);
        return n.includes(q) || (qDig && t.includes(qDig)) || (c.telefone || '').includes(q);
      })
      .slice(0, 50);
  }, [contatos, buscaContato]);

  const contatoSelecionado = useMemo(
    () => contatos.find((c) => c.id === contatoSelecionadoId) || null,
    [contatos, contatoSelecionadoId]
  );

  // No modo "externo", detecta se o telefone já está cadastrado no sistema
  const contatoDuplicadoExterno = useMemo(() => {
    if (modo !== 'externo') return null;
    const d = digits(telefone);
    const norm = d.length >= 12 && d.startsWith('55') ? d.slice(2) : d;
    if (norm.length < 8) return null;
    return (
      contatos.find((c) => {
        const cd = c.telefone_digitos || digits(c.telefone);
        const cnorm = cd.length >= 12 && cd.startsWith('55') ? cd.slice(2) : cd;
        return cnorm === norm;
      }) || null
    );
  }, [modo, telefone, contatos]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(valor);

    let nomeFinal = '';
    let telFinal = '';
    let bairroFinal = '';

    if (modo === 'cadastrado') {
      if (!contatoSelecionado) {
        showToast('Selecione um cliente já cadastrado no sistema.');
        return;
      }
      nomeFinal = contatoSelecionado.nome || contatoSelecionado.telefone;
      telFinal = contatoSelecionado.telefone;
      bairroFinal = contatoSelecionado.bairro || '';
    } else {
      if (!telefone.trim()) {
        showToast('Informe o telefone do cliente antigo.');
        return;
      }
      nomeFinal = nome.trim() || telefone.trim();
      telFinal = telefone.trim();
      bairroFinal = bairro.trim();
    }

    if (!servico || !val || val <= 0) {
      showToast('Preencha o serviço e o valor da venda.');
      return;
    }

    setSaving(true);
    try {
      await registrarVenda.mutateAsync({
        cliente_id: clienteId,
        nome: nomeFinal,
        telefone: telFinal,
        bairro: bairroFinal,
        servico,
        origem: 'Cliente antigo',
        responsavel_id: responsavelId || null,
        valor: val,
        data,
        observacoes: observacoes.trim(),
      });

      showToast('Venda de cliente antigo registrada com sucesso!');
      onClose();
    } catch (err: any) {
      showToast(err.message || 'Erro ao registrar venda.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Registrar venda de cliente antigo"
      subtitle="Exclusivo para clientes que já compraram antes. Leads novos devem passar pelo fluxo de orçamento."
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {/* Alternador: já cadastrado vs. cliente antigo de outro sistema */}
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-bg rounded-[10px] border border-line">
          <button
            type="button"
            onClick={() => setModo('cadastrado')}
            className={`py-1.5 px-2.5 rounded-[8px] text-xs font-semibold transition-all ${
              modo === 'cadastrado'
                ? 'bg-accent text-white shadow-sm'
                : 'text-muted hover:text-ink'
            }`}
          >
            Já cadastrado no sistema
          </button>
          <button
            type="button"
            onClick={() => setModo('externo')}
            className={`py-1.5 px-2.5 rounded-[8px] text-xs font-semibold transition-all ${
              modo === 'externo'
                ? 'bg-accent text-white shadow-sm'
                : 'text-muted hover:text-ink'
            }`}
          >
            Antigo de outro sistema
          </button>
        </div>

        {/* Tag fixa de Cliente antigo */}
        <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-gold-soft/40 border border-gold/30 text-xs">
          <span className="text-muted">Origem registrada automaticamente:</span>
          <span className="pill pill-warn font-bold">Cliente antigo</span>
        </div>

        {modo === 'cadastrado' ? (
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-muted" htmlFor="venda-busca">
              Buscar cliente cadastrado *
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted">
                <Icon name="search" size={15} />
              </span>
              <input
                id="venda-busca"
                type="text"
                value={buscaContato}
                onChange={(e) => setBuscaContato(e.target.value)}
                className="input-field pl-9 text-sm"
                placeholder="Digite o nome ou telefone..."
              />
            </div>

            {contatos.length === 0 ? (
              <div className="text-xs text-muted p-3 rounded-lg bg-bg border border-line text-center">
                Nenhum contato cadastrado ainda.{' '}
                <button
                  type="button"
                  onClick={() => setModo('externo')}
                  className="text-accent font-semibold underline"
                >
                  Cadastrar cliente antigo de outro sistema
                </button>
              </div>
            ) : (
              <select
                required
                value={contatoSelecionadoId}
                onChange={(e) => setContatoSelecionadoId(e.target.value)}
                className="input-field text-sm"
              >
                <option value="">
                  Selecione o cliente ({contatosFiltrados.length} encontrado(s))...
                </option>
                {contatosFiltrados.map((c) => (
                  <option key={c.id} value={c.id}>
                    {nomeContato(c)}
                    {c.nome && c.telefone ? ` · ${c.telefone}` : ''}
                    {c.bairro ? ` (${c.bairro})` : ''}
                  </option>
                ))}
              </select>
            )}
          </div>
        ) : (
          <div className="space-y-3 p-3 rounded-xl border border-line bg-bg/40">
            <div className="text-[11px] text-muted">
              Para clientes antigos que ainda não estavam neste painel. Eles serão salvos com a tag{' '}
              <b className="text-ink">Cliente antigo</b>.
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-muted mb-1" htmlFor="venda-tel">
                  Telefone *
                </label>
                <input
                  id="venda-tel"
                  type="text"
                  required
                  value={telefone}
                  onChange={(e) => setTelefone(e.target.value)}
                  className="input-field text-sm"
                  placeholder="(85) 99999-9999"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted mb-1" htmlFor="venda-nome">
                  Nome <span className="font-normal opacity-70">(opcional)</span>
                </label>
                <input
                  id="venda-nome"
                  type="text"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  className="input-field text-sm"
                  placeholder="Nome do cliente"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-muted mb-1" htmlFor="venda-bairro">
                Bairro
              </label>
              <input
                id="venda-bairro"
                type="text"
                value={bairro}
                onChange={(e) => setBairro(e.target.value)}
                className="input-field text-sm"
                placeholder="Ex.: Aldeota"
              />
            </div>

            {contatoDuplicadoExterno && (
              <div className="p-2.5 rounded-lg border border-warn/40 bg-warn-soft/30 text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="text-ink">
                  Este telefone já está cadastrado como <b>{nomeContato(contatoDuplicadoExterno)}</b>.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setModo('cadastrado');
                    setContatoSelecionadoId(contatoDuplicadoExterno.id);
                  }}
                  className="btn btn-sm btn-primary flex-none"
                >
                  Usar cadastro existente
                </button>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="venda-servico">
              Serviço *
            </label>
            <select
              id="venda-servico"
              value={servico}
              onChange={(e) => setServico(e.target.value)}
              className="input-field text-sm"
            >
              {servicos.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="venda-resp">
              Responsável
            </label>
            <select
              id="venda-resp"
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

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="venda-valor">
              Valor da venda (R$) *
            </label>
            <input
              id="venda-valor"
              type="number"
              min="0.01"
              step="0.01"
              required
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              className="input-field text-sm"
              placeholder="Ex.: 1854,35"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted mb-1" htmlFor="venda-data">
              Data da venda *
            </label>
            <input
              id="venda-data"
              type="date"
              required
              max={new Date().toISOString().slice(0, 10)}
              value={data}
              onChange={(e) => setData(e.target.value)}
              className="input-field text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-muted mb-1" htmlFor="venda-obs">
            Observações
          </label>
          <textarea
            id="venda-obs"
            rows={2}
            value={observacoes}
            onChange={(e) => setObservacoes(e.target.value)}
            className="input-field text-sm"
          />
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-line">
          <button type="button" onClick={onClose} className="btn btn-sm">
            Cancelar
          </button>
          <button type="submit" disabled={saving} className="btn btn-sm btn-primary">
            {saving ? 'Registrando...' : 'Registrar venda'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
