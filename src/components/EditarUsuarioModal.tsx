import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { supabase } from '../lib/supabase';
import { useToast } from './Toast';
import { useQueryClient } from '@tanstack/react-query';
import { Cliente, Papel, Perfil } from '../types';
import { useAuth } from '../auth/AuthContext';

interface Props {
  usuario: Perfil | null;
  clientes: Cliente[];
  onClose: () => void;
}

export const EditarUsuarioModal: React.FC<Props> = ({ usuario, clientes, onClose }) => {
  const { perfil } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [papel, setPapel] = useState<Papel>('comercial');
  const [clienteId, setClienteId] = useState('');
  const [novaSenha, setNovaSenha] = useState('');
  const [confirmaSenha, setConfirmaSenha] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [salvandoSenha, setSalvandoSenha] = useState(false);
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);
  const [excluindo, setExcluindo] = useState(false);

  const isSuperadmin = perfil?.papel === 'superadmin';
  const isEu = usuario?.id === perfil?.id;
  const papelInterno = papel === 'superadmin' || papel === 'agencia';

  useEffect(() => {
    if (usuario) {
      setNome(usuario.nome);
      setEmail(usuario.email);
      setPapel(usuario.papel);
      setClienteId(usuario.cliente_id || clientes[0]?.id || '');
      setNovaSenha('');
      setConfirmaSenha('');
      setConfirmarExclusao(false);
    }
  }, [usuario, clientes]);

  if (!usuario) return null;

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['usuarios'] });

  const handleSalvar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nome.trim() || !email.trim()) {
      showToast('Preencha nome e e-mail.');
      return;
    }
    setSalvando(true);
    try {
      const { error } = await supabase.rpc('admin_atualizar_usuario', {
        p_user_id: usuario.id,
        p_nome: nome.trim(),
        p_email: email.trim().toLowerCase(),
        p_papel: papel,
        p_cliente_id: papelInterno ? null : clienteId || null,
      });
      if (error) throw error;
      showToast('Usuário atualizado');
      refresh();
      onClose();
    } catch (err: any) {
      showToast(err.message || 'Erro ao atualizar usuário.');
    } finally {
      setSalvando(false);
    }
  };

  const handleAlterarSenha = async () => {
    if (novaSenha.length < 6) {
      showToast('A senha precisa ter no mínimo 6 caracteres.');
      return;
    }
    if (novaSenha !== confirmaSenha) {
      showToast('As senhas não conferem.');
      return;
    }
    setSalvandoSenha(true);
    try {
      const { error } = await supabase.rpc('admin_alterar_senha', {
        p_user_id: usuario.id,
        p_nova_senha: novaSenha,
      });
      if (error) throw error;
      showToast(`Senha de ${usuario.nome} alterada`);
      setNovaSenha('');
      setConfirmaSenha('');
    } catch (err: any) {
      showToast(err.message || 'Erro ao alterar senha.');
    } finally {
      setSalvandoSenha(false);
    }
  };

  const handleExcluir = async () => {
    setExcluindo(true);
    try {
      const { error } = await supabase.rpc('admin_excluir_usuario', { p_user_id: usuario.id });
      if (error) throw error;
      showToast('Login excluído');
      refresh();
      onClose();
    } catch (err: any) {
      showToast(err.message || 'Erro ao excluir usuário.');
    } finally {
      setExcluindo(false);
    }
  };

  return (
    <Modal
      isOpen={!!usuario}
      onClose={onClose}
      title="Editar acesso"
      subtitle="Altere os dados, a senha ou exclua o login deste usuário."
    >
      {(!isEu || isSuperadmin) && (
      <form onSubmit={handleSalvar} className="space-y-3.5">
        <div>
          <label className="block text-xs font-semibold text-muted mb-1" htmlFor="ed-nome">
            Nome *
          </label>
          <input
            id="ed-nome"
            type="text"
            required
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            className="input-field text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-muted mb-1" htmlFor="ed-email">
            E-mail de acesso *
          </label>
          <input
            id="ed-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="input-field text-sm"
          />
        </div>

        {!isEu && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-muted mb-1" htmlFor="ed-papel">
                Papel
              </label>
              <select
                id="ed-papel"
                value={papel}
                onChange={(e) => setPapel(e.target.value as Papel)}
                className="input-field text-sm"
              >
                {isSuperadmin && <option value="superadmin">Superadmin</option>}
                {isSuperadmin && <option value="agencia">Agência</option>}
                <option value="admin_cliente">Admin do cliente</option>
                <option value="comercial">Comercial</option>
                <option value="visualizador">Visualizador</option>
              </select>
            </div>

            {!papelInterno && (
              <div>
                <label className="block text-xs font-semibold text-muted mb-1" htmlFor="ed-cli">
                  Empresa / Cliente
                </label>
                <select
                  id="ed-cli"
                  value={clienteId}
                  onChange={(e) => setClienteId(e.target.value)}
                  className="input-field text-sm"
                >
                  {clientes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button type="submit" disabled={salvando} className="btn btn-sm btn-primary">
            {salvando ? 'Salvando...' : 'Salvar dados'}
          </button>
        </div>
      </form>
      )}

      <div className={`${!isEu || isSuperadmin ? 'mt-5 pt-4 border-t border-line' : ''}`}>
        <h3 className="text-sm font-bold text-ink mb-1">Alterar senha</h3>
        <p className="text-muted text-xs mb-3">
          Defina uma nova senha e repasse ao usuário. A senha antiga deixa de funcionar na hora.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <input
            type="password"
            value={novaSenha}
            onChange={(e) => setNovaSenha(e.target.value)}
            className="input-field text-sm"
            placeholder="Nova senha (mín. 6)"
            autoComplete="new-password"
          />
          <input
            type="password"
            value={confirmaSenha}
            onChange={(e) => setConfirmaSenha(e.target.value)}
            className="input-field text-sm"
            placeholder="Confirmar nova senha"
            autoComplete="new-password"
          />
        </div>
        <div className="flex justify-end mt-3">
          <button
            type="button"
            onClick={handleAlterarSenha}
            disabled={salvandoSenha || !novaSenha}
            className="btn btn-sm"
          >
            {salvandoSenha ? 'Alterando...' : 'Alterar senha'}
          </button>
        </div>
      </div>

      {!isEu && (
        <div className="mt-5 pt-4 border-t border-line">
          <h3 className="text-sm font-bold text-bad mb-1">Excluir login</h3>
          <p className="text-muted text-xs mb-3">
            O usuário perde o acesso de forma definitiva. Os leads que ele atendia continuam no
            painel, só ficam sem responsável.
          </p>
          {confirmarExclusao ? (
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmarExclusao(false)}
                className="btn btn-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleExcluir}
                disabled={excluindo}
                className="btn btn-sm btn-danger"
              >
                {excluindo ? 'Excluindo...' : 'Sim, excluir definitivamente'}
              </button>
            </div>
          ) : (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setConfirmarExclusao(true)}
                className="btn btn-sm btn-danger"
              >
                Excluir login
              </button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};
