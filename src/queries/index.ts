import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import {
  Cliente,
  Contato,
  Negociacao,
  Perfil,
  Orcamento,
  FollowUpItem,
  StatusNegociacao,
  StatusOrcamento,
  VisitaStatus,
  ResultadoFollowUp,
  Origem,
  MotivoPerda,
} from '../types';

export const useClientes = () => {
  return useQuery({
    queryKey: ['clientes'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('clientes')
        .select('*')
        .order('nome');

      if (error) throw error;

      const { data: comissoes } = await supabase
        .from('comissao_config')
        .select('cliente_id, percentual');

      const comissaoMap = new Map((comissoes || []).map((c) => [c.cliente_id, c.percentual]));

      return (data || []).map((cli) => ({
        ...cli,
        percentual_comissao: comissaoMap.get(cli.id),
      })) as Cliente[];
    },
  });
};

export const useNegociacoes = (clienteId?: string) => {
  return useQuery({
    queryKey: ['negociacoes', clienteId],
    enabled: !!clienteId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('negociacoes')
        .select(`
          *,
          contatos (*),
          perfis (*)
        `)
        .eq('cliente_id', clienteId!)
        .order('data_abertura', { ascending: false })
        .limit(10000);

      if (error) throw error;
      return (data || []) as Negociacao[];
    },
  });
};

export const useOrcamentos = (clienteId?: string) => {
  return useQuery({
    queryKey: ['orcamentos', clienteId],
    enabled: !!clienteId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('orcamentos')
        .select(`
          *,
          negociacoes (
            *,
            contatos (*),
            perfis (*)
          )
        `)
        .eq('cliente_id', clienteId!)
        .order('criado_em', { ascending: false })
        .limit(10000);

      if (error) throw error;
      return (data || []) as Orcamento[];
    },
  });
};

export const useFollowUps = (clienteId?: string) => {
  return useQuery({
    queryKey: ['followups', clienteId],
    enabled: !!clienteId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('followups')
        .select('*')
        .eq('cliente_id', clienteId!)
        .order('criado_em', { ascending: false })
        .limit(10000);

      if (error) throw error;
      return (data || []) as FollowUpItem[];
    },
  });
};

export const useContatos = (clienteId?: string) => {
  return useQuery({
    queryKey: ['contatos', clienteId],
    enabled: !!clienteId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('contatos')
        .select('*')
        .eq('cliente_id', clienteId!)
        .order('nome')
        .limit(10000);

      if (error) throw error;
      return (data || []) as Contato[];
    },
  });
};

export const useUsuarios = (clienteId?: string | null) => {
  return useQuery({
    queryKey: ['usuarios', clienteId],
    queryFn: async () => {
      let query = supabase.from('perfis').select('*').order('nome');
      if (clienteId) {
        query = query.eq('cliente_id', clienteId);
      }
      const { data, error } = await query;
      if (error) throw error;
      return (data || []) as Perfil[];
    },
  });
};

export const useSalvarLead = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      id?: string;
      cliente_id: string;
      nome?: string;
      telefone: string;
      bairro?: string;
      servico?: string;
      origem?: Origem | null;
      responsavel_id?: string | null;
      observacoes?: string;
      visita_em?: string | null;
      visita_status?: VisitaStatus | null;
    }) => {
      const { data, error } = await supabase.rpc('salvar_lead', {
        p_id: payload.id || null,
        p_cliente_id: payload.cliente_id,
        p_nome: payload.nome || '',
        p_telefone: payload.telefone,
        p_bairro: payload.bairro || '',
        p_servico: payload.servico || '',
        p_origem: payload.origem || null,
        p_responsavel_id: payload.responsavel_id || null,
        p_observacoes: payload.observacoes || '',
        p_visita_em: payload.visita_em || null,
        p_visita_status: payload.visita_status || null,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['negociacoes', vars.cliente_id] });
      queryClient.invalidateQueries({ queryKey: ['orcamentos', vars.cliente_id] });
      queryClient.invalidateQueries({ queryKey: ['contatos', vars.cliente_id] });
    },
  });
};

export const useSalvarNegociacao = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      id?: string;
      cliente_id: string;
      nome: string;
      telefone: string;
      bairro?: string;
      servico: string;
      origem: Origem;
      responsavel_id?: string | null;
      status: StatusNegociacao;
      valor_orcamento?: number;
      valor_fechado?: number;
      data_fechamento?: string | null;
      motivo_perda?: MotivoPerda | null;
      observacoes?: string;
    }) => {
      const { data, error } = await supabase.rpc('salvar_negociacao', {
        p_id: payload.id || null,
        p_cliente_id: payload.cliente_id,
        p_nome: payload.nome,
        p_telefone: payload.telefone,
        p_bairro: payload.bairro || '',
        p_servico: payload.servico,
        p_origem: payload.origem,
        p_responsavel_id: payload.responsavel_id || null,
        p_status: payload.status,
        p_valor_orcamento: payload.valor_orcamento || 0,
        p_valor_fechado: payload.valor_fechado || 0,
        p_data_fechamento: payload.data_fechamento || null,
        p_motivo_perda: payload.motivo_perda || null,
        p_observacoes: payload.observacoes || '',
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['negociacoes', vars.cliente_id] });
      queryClient.invalidateQueries({ queryKey: ['orcamentos', vars.cliente_id] });
      queryClient.invalidateQueries({ queryKey: ['contatos', vars.cliente_id] });
    },
  });
};

export const useRegistrarVendaDireta = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      cliente_id: string;
      nome: string;
      telefone: string;
      bairro?: string;
      servico: string;
      origem: Origem;
      responsavel_id?: string | null;
      valor: number;
      data: string;
      observacoes?: string;
    }) => {
      const { data, error } = await supabase.rpc('registrar_venda_direta', {
        p_cliente_id: payload.cliente_id,
        p_nome: payload.nome,
        p_telefone: payload.telefone,
        p_bairro: payload.bairro || '',
        p_servico: payload.servico,
        p_origem: payload.origem,
        p_responsavel_id: payload.responsavel_id || null,
        p_valor: payload.valor,
        p_data: payload.data,
        p_observacoes: payload.observacoes || '',
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['negociacoes', vars.cliente_id] });
      queryClient.invalidateQueries({ queryKey: ['orcamentos', vars.cliente_id] });
      queryClient.invalidateQueries({ queryKey: ['contatos', vars.cliente_id] });
    },
  });
};

export const useMoverNegociacao = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      id: string;
      cliente_id: string;
      novo_status: StatusNegociacao;
      valor_fechado?: number;
      data_fechamento?: string;
      motivo_perda?: MotivoPerda;
    }) => {
      const { data, error } = await supabase.rpc('mover_negociacao', {
        p_id: payload.id,
        p_novo_status: payload.novo_status,
        p_valor_fechado: payload.valor_fechado ?? null,
        p_data_fechamento: payload.data_fechamento ?? null,
        p_motivo_perda: payload.motivo_perda ?? null,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['negociacoes', vars.cliente_id] });
      queryClient.invalidateQueries({ queryKey: ['orcamentos', vars.cliente_id] });
      queryClient.invalidateQueries({ queryKey: ['contatos', vars.cliente_id] });
    },
  });
};

export const useSalvarOrcamento = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      id?: string;
      cliente_id: string;
      negociacao_id: string;
      descricao: string;
      valor: number;
      status: StatusOrcamento;
      motivo_perda?: MotivoPerda | null;
      observacoes?: string;
    }) => {
      if (payload.id) {
        const { data, error } = await supabase
          .from('orcamentos')
          .update({
            descricao: payload.descricao,
            valor: payload.valor,
            status: payload.status,
            motivo_perda:
              payload.status === 'Perdido' || payload.status === 'Cancelado'
                ? payload.motivo_perda || null
                : null,
            observacoes: payload.observacoes || '',
          })
          .eq('id', payload.id)
          .select()
          .single();
        if (error) throw error;
        return data;
      } else {
        const { data, error } = await supabase
          .from('orcamentos')
          .insert({
            cliente_id: payload.cliente_id,
            negociacao_id: payload.negociacao_id,
            descricao: payload.descricao,
            valor: payload.valor,
            status: payload.status,
            motivo_perda:
              payload.status === 'Perdido' || payload.status === 'Cancelado'
                ? payload.motivo_perda || null
                : null,
            observacoes: payload.observacoes || '',
          })
          .select()
          .single();
        if (error) throw error;
        return data;
      }
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['orcamentos', vars.cliente_id] });
      queryClient.invalidateQueries({ queryKey: ['negociacoes', vars.cliente_id] });
    },
  });
};

export const useExcluirOrcamento = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { id: string; cliente_id: string }) => {
      const { error } = await supabase.from('orcamentos').delete().eq('id', payload.id);
      if (error) throw error;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['orcamentos', vars.cliente_id] });
      queryClient.invalidateQueries({ queryKey: ['negociacoes', vars.cliente_id] });
    },
  });
};

export const useRegistrarFollowUp = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      negociacao_id: string;
      cliente_id: string;
      resultado: ResultadoFollowUp;
      observacao?: string;
      proximo?: string | null;
    }) => {
      const { error } = await supabase.rpc('registrar_followup', {
        p_negociacao_id: payload.negociacao_id,
        p_resultado: payload.resultado,
        p_observacao: payload.observacao || '',
        p_proximo: payload.proximo || null,
      });
      if (error) throw error;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['negociacoes', vars.cliente_id] });
      queryClient.invalidateQueries({ queryKey: ['followups', vars.cliente_id] });
      queryClient.invalidateQueries({ queryKey: ['orcamentos', vars.cliente_id] });
    },
  });
};

export const useDefinirFollowUpDias = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { cliente_id: string; dias: number }) => {
      const { error } = await supabase.rpc('definir_followup_dias', {
        p_cliente_id: payload.cliente_id,
        p_dias: payload.dias,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['clientes'] });
    },
  });
};

export const useAtualizarCategoriasCliente = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      cliente_id: string;
      servicos?: string[];
      origens?: string[];
      renomear_servico_de?: string;
      renomear_servico_para?: string;
      renomear_origem_de?: string;
      renomear_origem_para?: string;
    }) => {
      const { error } = await supabase.rpc('atualizar_categorias_cliente', {
        p_cliente_id: payload.cliente_id,
        p_servicos: payload.servicos ?? null,
        p_origens: payload.origens ?? null,
        p_renomear_servico_de: payload.renomear_servico_de ?? null,
        p_renomear_servico_para: payload.renomear_servico_para ?? null,
        p_renomear_origem_de: payload.renomear_origem_de ?? null,
        p_renomear_origem_para: payload.renomear_origem_para ?? null,
      });
      if (error) throw error;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['clientes'] });
      queryClient.invalidateQueries({ queryKey: ['negociacoes', vars.cliente_id] });
      queryClient.invalidateQueries({ queryKey: ['orcamentos', vars.cliente_id] });
    },
  });
};

export const useRegistrarInteracao = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { id: string; cliente_id: string; data?: string }) => {
      const hoje = payload.data || new Date().toISOString().slice(0, 10);
      const { data, error } = await supabase
        .from('negociacoes')
        .update({ ultima_interacao: hoje })
        .eq('id', payload.id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['negociacoes', vars.cliente_id] });
    },
  });
};
