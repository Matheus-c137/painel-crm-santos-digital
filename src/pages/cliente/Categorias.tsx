import React, { useState, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import {
  useClientes,
  useNegociacoes,
  useAtualizarCategoriasCliente,
} from '../../queries';
import { ORIGENS_LISTA } from '../../lib/constantes';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/Toast';
import { useAuth } from '../../auth/AuthContext';

const norm = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

export const Categorias: React.FC = () => {
  const { clienteId } = useParams<{ clienteId: string }>();
  const { perfil } = useAuth();
  const { data: clientes = [] } = useClientes();
  const { data: negociacoes = [] } = useNegociacoes(clienteId);
  const atualizarCategorias = useAtualizarCategoriasCliente();
  const { showToast } = useToast();

  const clienteAtual = clientes.find((c) => c.id === clienteId);
  const podeEditar = perfil?.papel !== 'visualizador';

  const origens = useMemo(
    () =>
      clienteAtual?.origens && clienteAtual.origens.length > 0
        ? clienteAtual.origens
        : ORIGENS_LISTA,
    [clienteAtual?.origens]
  );

  const servicos = useMemo(
    () => clienteAtual?.servicos || [],
    [clienteAtual?.servicos]
  );

  // Contagem de uso em leads existentes
  const contagemOrigens = useMemo(() => {
    const map: Record<string, number> = {};
    negociacoes.forEach((n) => {
      if (n.origem) map[n.origem] = (map[n.origem] || 0) + 1;
    });
    return map;
  }, [negociacoes]);

  const contagemServicos = useMemo(() => {
    const map: Record<string, number> = {};
    negociacoes.forEach((n) => {
      if (n.servico) map[n.servico] = (map[n.servico] || 0) + 1;
    });
    return map;
  }, [negociacoes]);

  // Estado de criação
  const [novaOrigem, setNovaOrigem] = useState('');
  const [novoServico, setNovoServico] = useState('');

  // Estado de edição inline
  const [editandoOrigem, setEditandoOrigem] = useState<string | null>(null);
  const [valorEditOrigem, setValorEditOrigem] = useState('');
  const [editandoServico, setEditandoServico] = useState<string | null>(null);
  const [valorEditServico, setValorEditServico] = useState('');

  const handleAdicionarOrigem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clienteId) return;
    const limpo = novaOrigem.trim();
    if (!limpo) return;
    if (origens.some((o) => norm(o) === norm(limpo))) {
      showToast('Essa origem já existe.');
      return;
    }
    try {
      await atualizarCategorias.mutateAsync({
        cliente_id: clienteId,
        origens: [...origens, limpo],
      });
      setNovaOrigem('');
      showToast(`Origem "${limpo}" adicionada`);
    } catch (err: any) {
      showToast(err.message || 'Erro ao adicionar origem.');
    }
  };

  const handleSalvarEditOrigem = async (antigo: string) => {
    if (!clienteId) return;
    const novo = valorEditOrigem.trim();
    if (!novo) return;
    if (norm(novo) !== norm(antigo) && origens.some((o) => norm(o) === norm(novo))) {
      showToast('Já existe outra origem com esse nome.');
      return;
    }
    try {
      const novaLista = origens.map((o) => (o === antigo ? novo : o));
      await atualizarCategorias.mutateAsync({
        cliente_id: clienteId,
        origens: novaLista,
        renomear_origem_de: antigo,
        renomear_origem_para: novo,
      });
      setEditandoOrigem(null);
      showToast(`Origem atualizada para "${novo}"`);
    } catch (err: any) {
      showToast(err.message || 'Erro ao renomear origem.');
    }
  };

  const handleApagarOrigem = async (item: string) => {
    if (!clienteId) return;
    if (origens.length <= 1) {
      showToast('Mantenha pelo menos uma origem cadastrada.');
      return;
    }
    const uso = contagemOrigens[item] || 0;
    const aviso =
      uso > 0
        ? `Remover a origem "${item}" das opções? (${uso} lead(s) antigos mantêm o histórico, mas ela não aparecerá mais para novos cadastros.)`
        : `Apagar a origem "${item}"?`;
    if (!window.confirm(aviso)) return;
    try {
      await atualizarCategorias.mutateAsync({
        cliente_id: clienteId,
        origens: origens.filter((o) => o !== item),
      });
      showToast(`Origem "${item}" removida`);
    } catch (err: any) {
      showToast(err.message || 'Erro ao apagar origem.');
    }
  };

  const handleAdicionarServico = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clienteId) return;
    const limpo = novoServico.trim();
    if (!limpo) return;
    if (servicos.some((s) => norm(s) === norm(limpo))) {
      showToast('Esse serviço/interesse já existe.');
      return;
    }
    try {
      await atualizarCategorias.mutateAsync({
        cliente_id: clienteId,
        servicos: [...servicos, limpo],
      });
      setNovoServico('');
      showToast(`Serviço "${limpo}" adicionado`);
    } catch (err: any) {
      showToast(err.message || 'Erro ao adicionar serviço.');
    }
  };

  const handleSalvarEditServico = async (antigo: string) => {
    if (!clienteId) return;
    const novo = valorEditServico.trim();
    if (!novo) return;
    if (norm(novo) !== norm(antigo) && servicos.some((s) => norm(s) === norm(novo))) {
      showToast('Já existe outro serviço com esse nome.');
      return;
    }
    try {
      const novaLista = servicos.map((s) => (s === antigo ? novo : s));
      await atualizarCategorias.mutateAsync({
        cliente_id: clienteId,
        servicos: novaLista,
        renomear_servico_de: antigo,
        renomear_servico_para: novo,
      });
      setEditandoServico(null);
      showToast(`Serviço atualizado para "${novo}"`);
    } catch (err: any) {
      showToast(err.message || 'Erro ao renomear serviço.');
    }
  };

  const handleApagarServico = async (item: string) => {
    if (!clienteId) return;
    const uso = contagemServicos[item] || 0;
    const aviso =
      uso > 0
        ? `Remover "${item}" da lista? (${uso} lead(s) antigos mantêm o histórico, mas ele não aparecerá mais como opção.)`
        : `Apagar "${item}"?`;
    if (!window.confirm(aviso)) return;
    try {
      await atualizarCategorias.mutateAsync({
        cliente_id: clienteId,
        servicos: servicos.filter((s) => s !== item),
      });
      showToast(`Serviço "${item}" removido`);
    } catch (err: any) {
      showToast(err.message || 'Erro ao apagar serviço.');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink">Categorias do CRM</h1>
        <p className="text-muted text-xs mt-1">
          Crie, edite ou apague livremente as <b>Origens dos leads</b> e os <b>Serviços (o que o lead deseja)</b>.
          Ao renomear um item, os leads e análises existentes são atualizados automaticamente.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Card 1: Origens do Lead */}
        <div className="card space-y-4">
          <div>
            <h2 className="text-sm font-bold text-ink">Origens do lead ({origens.length})</h2>
            <p className="text-xs text-muted mt-0.5">
              Canais por onde os contatos chegam (ex.: Google Ads, Instagram, Indicação, TikTok, Fachada).
            </p>
          </div>

          {podeEditar && (
            <form onSubmit={handleAdicionarOrigem} className="flex gap-2">
              <input
                type="text"
                value={novaOrigem}
                onChange={(e) => setNovaOrigem(e.target.value)}
                placeholder="Nova origem (ex.: TikTok, Panfleto, Parceiro...)"
                className="input-field text-xs flex-1"
              />
              <button
                type="submit"
                disabled={atualizarCategorias.isPending || !novaOrigem.trim()}
                className="btn btn-sm btn-primary flex-none"
              >
                <Icon name="plus" size={14} /> Adicionar
              </button>
            </form>
          )}

          <div className="divide-y divide-line2">
            {origens.map((item) => {
              const emEdicao = editandoOrigem === item;
              const qtd = contagemOrigens[item] || 0;

              return (
                <div key={item} className="py-2.5 flex items-center justify-between gap-2">
                  {emEdicao ? (
                    <div className="flex items-center gap-2 flex-1">
                      <input
                        type="text"
                        autoFocus
                        value={valorEditOrigem}
                        onChange={(e) => setValorEditOrigem(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSalvarEditOrigem(item);
                          }
                          if (e.key === 'Escape') setEditandoOrigem(null);
                        }}
                        className="input-field text-xs flex-1"
                      />
                      <button
                        type="button"
                        onClick={() => handleSalvarEditOrigem(item)}
                        disabled={atualizarCategorias.isPending}
                        className="btn btn-sm btn-primary"
                      >
                        Salvar
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditandoOrigem(null)}
                        className="btn btn-sm"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="text-sm font-medium text-ink truncate">{item}</span>
                        <span className="text-[11px] text-muted num">
                          {qtd > 0 ? `${qtd} lead(s)` : ''}
                        </span>
                      </div>
                      {podeEditar && (
                        <div className="flex items-center gap-1.5 flex-none">
                          <button
                            type="button"
                            onClick={() => {
                              setEditandoOrigem(item);
                              setValorEditOrigem(item);
                            }}
                            className="btn btn-sm"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApagarOrigem(item)}
                            className="btn btn-sm btn-danger"
                          >
                            Apagar
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Card 2: Serviços / O que o lead deseja */}
        <div className="card space-y-4">
          <div>
            <h2 className="text-sm font-bold text-ink">
              Serviços / O que o lead deseja ({servicos.length})
            </h2>
            <p className="text-xs text-muted mt-0.5">
              Produtos ou serviços oferecidos que aparecem no cadastro do lead, orçamento e venda.
            </p>
          </div>

          {podeEditar && (
            <form onSubmit={handleAdicionarServico} className="flex gap-2">
              <input
                type="text"
                value={novoServico}
                onChange={(e) => setNovoServico(e.target.value)}
                placeholder="Novo serviço (ex.: Película Blackout, PPF, Envelopamento...)"
                className="input-field text-xs flex-1"
              />
              <button
                type="submit"
                disabled={atualizarCategorias.isPending || !novoServico.trim()}
                className="btn btn-sm btn-primary flex-none"
              >
                <Icon name="plus" size={14} /> Adicionar
              </button>
            </form>
          )}

          {!servicos.length ? (
            <div className="text-center py-6 text-xs text-muted">
              Nenhum serviço cadastrado ainda. Adicione acima.
            </div>
          ) : (
            <div className="divide-y divide-line2">
              {servicos.map((item) => {
                const emEdicao = editandoServico === item;
                const qtd = contagemServicos[item] || 0;

                return (
                  <div key={item} className="py-2.5 flex items-center justify-between gap-2">
                    {emEdicao ? (
                      <div className="flex items-center gap-2 flex-1">
                        <input
                          type="text"
                          autoFocus
                          value={valorEditServico}
                          onChange={(e) => setValorEditServico(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSalvarEditServico(item);
                            }
                            if (e.key === 'Escape') setEditandoServico(null);
                          }}
                          className="input-field text-xs flex-1"
                        />
                        <button
                          type="button"
                          onClick={() => handleSalvarEditServico(item)}
                          disabled={atualizarCategorias.isPending}
                          className="btn btn-sm btn-primary"
                        >
                          Salvar
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditandoServico(null)}
                          className="btn btn-sm"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="text-sm font-medium text-ink truncate">{item}</span>
                          <span className="text-[11px] text-muted num">
                            {qtd > 0 ? `${qtd} lead(s)` : ''}
                          </span>
                        </div>
                        {podeEditar && (
                          <div className="flex items-center gap-1.5 flex-none">
                            <button
                              type="button"
                              onClick={() => {
                                setEditandoServico(item);
                                setValorEditServico(item);
                              }}
                              className="btn btn-sm"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApagarServico(item)}
                              className="btn btn-sm btn-danger"
                            >
                              Apagar
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
