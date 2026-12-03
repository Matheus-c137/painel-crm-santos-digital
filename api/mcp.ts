import crypto from 'node:crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

// ==============================================================================
// Servidor MCP Remoto (Streamable HTTP / JSON-RPC 2.0) — Superadmin CRM
// Endpoint: /api/mcp
// Autenticação: Authorization: Bearer <token> ou ?token=<token>
// ==============================================================================

const SERVER_INFO = {
  name: 'santos-digital-crm-superadmin',
  version: '1.0.0',
};

function getSupabaseAdmin(): SupabaseClient {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error(
      'Variáveis SUPABASE_URL (ou VITE_SUPABASE_URL) e SUPABASE_SERVICE_ROLE_KEY precisam estar configuradas na Vercel.'
    );
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function sha256(str: string): string {
  return crypto.createHash('sha256').update(str).digest('hex');
}

function hojeFortaleza(): string {
  return new Date(
    new Date().toLocaleString('en-US', { timeZone: 'America/Fortaleza' })
  )
    .toISOString()
    .slice(0, 10);
}

function somarDias(baseIso: string, dias: number): string {
  const d = new Date(baseIso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function diffDiasEntre(inicio: string, fim: string): number {
  const a = new Date(inicio.slice(0, 10) + 'T12:00:00Z');
  const b = new Date(fim.slice(0, 10) + 'T12:00:00Z');
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / 864e5));
}

function noPeriodo(dataStr: string | null | undefined, inicio?: string, fim?: string): boolean {
  if (!inicio && !fim) return true;
  if (!dataStr) return false;
  const iso = dataStr.slice(0, 10);
  if (inicio && iso < inicio) return false;
  if (fim && iso > fim) return false;
  return true;
}

// ==============================================================================
// Definição das Ferramentas MCP do Superadmin
// ==============================================================================

const TOOLS = [
  {
    name: 'resumo_executivo',
    description:
      'Retorna o resumo executivo de todos os clientes (ou de um cliente específico): leads, vendas, faturamento, meta %, ticket médio, taxa de fechamento, comissão da agência, follow-ups atrasados e orçamentos abertos.',
    inputSchema: {
      type: 'object',
      properties: {
        cliente_id: { type: 'string', description: 'UUID do cliente (opcional; se omitido, retorna todos).' },
        data_inicio: { type: 'string', description: 'Data inicial YYYY-MM-DD (opcional).' },
        data_fim: { type: 'string', description: 'Data final YYYY-MM-DD (opcional).' },
      },
    },
  },
  {
    name: 'analise_comercial',
    description:
      'Retorna análise comercial completa de um cliente: ciclo médio, histórico médio de atendimento, fechamentos no follow-up por nº de chamadas, orçamentos por status (pendente, enviado, renegociado, perdido, cancelado), sem resposta, motivos de perda e conversão por canal de origem.',
    inputSchema: {
      type: 'object',
      properties: {
        cliente_id: { type: 'string', description: 'UUID do cliente (obrigatório).' },
        data_inicio: { type: 'string', description: 'Data inicial YYYY-MM-DD (opcional).' },
        data_fim: { type: 'string', description: 'Data final YYYY-MM-DD (opcional).' },
      },
      required: ['cliente_id'],
    },
  },
  {
    name: 'listar_clientes',
    description: 'Lista todas as empresas clientes cadastradas com serviços, metas, ciclo de follow-up e comissão.',
    inputSchema: {
      type: 'object',
      properties: {
        apenas_ativos: { type: 'boolean', description: 'Se true, retorna apenas clientes ativos.' },
      },
    },
  },
  {
    name: 'listar_leads',
    description:
      'Lista leads/negociações de um cliente com filtros por status, origem, busca textual, período ou apenas follow-ups atrasados.',
    inputSchema: {
      type: 'object',
      properties: {
        cliente_id: { type: 'string', description: 'UUID do cliente (obrigatório).' },
        status: {
          type: 'string',
          enum: ['Novo', 'Visita', 'Orçamento', 'Follow-up', 'Fechou', 'Não fechou'],
        },
        origem: { type: 'string' },
        apenas_followup_atrasado: { type: 'boolean', description: 'Filtra leads em Follow-up vencidos ou vencendo hoje.' },
        busca: { type: 'string', description: 'Filtra por nome, telefone ou serviço.' },
        data_inicio: { type: 'string', description: 'YYYY-MM-DD' },
        data_fim: { type: 'string', description: 'YYYY-MM-DD' },
        limite: { type: 'number', description: 'Máximo de registros (padrão 50, máx 500).' },
      },
      required: ['cliente_id'],
    },
  },
  {
    name: 'listar_orcamentos',
    description: 'Lista orçamentos de um cliente com filtro por status, renegociados e período.',
    inputSchema: {
      type: 'object',
      properties: {
        cliente_id: { type: 'string', description: 'UUID do cliente (obrigatório).' },
        status: {
          type: 'string',
          enum: ['Rascunho', 'Pendente', 'Enviado', 'Em negociação', 'Aprovado', 'Perdido', 'Cancelado'],
        },
        apenas_renegociados: { type: 'boolean' },
        data_inicio: { type: 'string' },
        data_fim: { type: 'string' },
        limite: { type: 'number' },
      },
      required: ['cliente_id'],
    },
  },
  {
    name: 'listar_usuarios',
    description: 'Lista usuários/vendedores do painel (todos ou filtrados por cliente_id).',
    inputSchema: {
      type: 'object',
      properties: {
        cliente_id: { type: 'string', description: 'UUID do cliente (opcional).' },
      },
    },
  },
  {
    name: 'consultar_atividades',
    description: 'Consulta o log de auditoria (log_atividade) para monitorar o que a equipe fez recentemente.',
    inputSchema: {
      type: 'object',
      properties: {
        cliente_id: { type: 'string', description: 'UUID do cliente (opcional).' },
        limite: { type: 'number', description: 'Quantidade de registros (padrão 30, máx 200).' },
      },
    },
  },
  {
    name: 'criar_ou_atualizar_cliente',
    description: 'Cria um novo cliente (empresa) ou atualiza um existente (nome, segmento, serviços, meta, investimento, ciclo de follow-up, comissão, ativo).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID do cliente (se informado, atualiza; se omitido, cria novo).' },
        nome: { type: 'string' },
        segmento: { type: 'string' },
        servicos: { type: 'array', items: { type: 'string' } },
        investimento_mensal: { type: 'number' },
        meta_mensal: { type: 'number' },
        followup_dias: { type: 'number', description: 'Ciclo de follow-up em dias (1 a 90).' },
        percentual_comissao: { type: 'number', description: 'Comissão da agência (%).' },
        ativo: { type: 'boolean' },
      },
    },
  },
  {
    name: 'criar_leads_em_lote',
    description:
      'Cadastra ou atualiza um ou vários leads de uma vez para um cliente. Apenas telefone é obrigatório em cada item (nome, origem, serviço, bairro, visita e observações são opcionais).',
    inputSchema: {
      type: 'object',
      properties: {
        cliente_id: { type: 'string', description: 'UUID do cliente.' },
        leads: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              telefone: { type: 'string' },
              nome: { type: 'string' },
              bairro: { type: 'string' },
              servico: { type: 'string' },
              origem: {
                type: 'string',
                enum: ['Google Ads', 'Google Maps', 'Site', 'Meta Ads', 'Instagram', 'Indicação', 'Ligação', 'Cliente antigo'],
              },
              responsavel_id: { type: 'string' },
              observacoes: { type: 'string' },
              visita_em: { type: 'string', description: 'ISO datetime opcional para agendar visita.' },
              visita_status: { type: 'string', enum: ['agendada', 'realizada', 'cancelada'] },
            },
            required: ['telefone'],
          },
        },
      },
      required: ['cliente_id', 'leads'],
    },
  },
  {
    name: 'mover_leads_em_lote',
    description:
      'Move um ou vários leads para uma nova etapa do pipeline (Novo, Visita, Orçamento, Follow-up, Fechou ou Não fechou). Sincroniza orçamentos automaticamente.',
    inputSchema: {
      type: 'object',
      properties: {
        itens: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              negociacao_id: { type: 'string' },
              novo_status: {
                type: 'string',
                enum: ['Novo', 'Visita', 'Orçamento', 'Follow-up', 'Fechou', 'Não fechou'],
              },
              valor_fechado: { type: 'number', description: 'Obrigatório se novo_status = Fechou.' },
              data_fechamento: { type: 'string', description: 'YYYY-MM-DD (padrão hoje).' },
              motivo_perda: {
                type: 'string',
                enum: ['Preço', 'Só pesquisando', 'Sem resposta', 'Fechou com outro', 'Serviço que não fazemos', 'Adiou a decisão'],
                description: 'Obrigatório se novo_status = Não fechou.',
              },
            },
            required: ['negociacao_id', 'novo_status'],
          },
        },
      },
      required: ['itens'],
    },
  },
  {
    name: 'criar_ou_atualizar_orcamento',
    description:
      'Cria ou atualiza um orçamento vinculado a um lead. Mudar status para Enviado coloca o lead automaticamente em Follow-up; Aprovado fecha a venda.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID do orçamento (se informado, atualiza).' },
        cliente_id: { type: 'string' },
        negociacao_id: { type: 'string' },
        descricao: { type: 'string' },
        valor: { type: 'number' },
        status: {
          type: 'string',
          enum: ['Rascunho', 'Pendente', 'Enviado', 'Em negociação', 'Aprovado', 'Perdido', 'Cancelado'],
        },
        motivo_perda: {
          type: 'string',
          enum: ['Preço', 'Só pesquisando', 'Sem resposta', 'Fechou com outro', 'Serviço que não fazemos', 'Adiou a decisão'],
        },
        observacoes: { type: 'string' },
      },
      required: ['cliente_id', 'negociacao_id', 'valor', 'status'],
    },
  },
  {
    name: 'registrar_followup',
    description:
      'Registra um follow-up feito em um lead, incrementa o contador de tentativas e agenda o próximo ciclo (mantendo o lead em Follow-up).',
    inputSchema: {
      type: 'object',
      properties: {
        negociacao_id: { type: 'string' },
        resultado: {
          type: 'string',
          enum: ['Sem resposta', 'Respondeu, vai pensar', 'Renegociando', 'Pediu para retornar depois'],
        },
        observacao: { type: 'string' },
        proximo_em: { type: 'string', description: 'YYYY-MM-DD (opcional; se omitido usa ciclo do cliente).' },
      },
      required: ['negociacao_id', 'resultado'],
    },
  },
  {
    name: 'registrar_venda_cliente_antigo',
    description: 'Registra uma venda direta de cliente antigo (origem sempre marcada como Cliente antigo).',
    inputSchema: {
      type: 'object',
      properties: {
        cliente_id: { type: 'string' },
        telefone: { type: 'string' },
        nome: { type: 'string' },
        bairro: { type: 'string' },
        servico: { type: 'string' },
        valor: { type: 'number' },
        data: { type: 'string', description: 'YYYY-MM-DD (padrão hoje).' },
        responsavel_id: { type: 'string' },
        observacoes: { type: 'string' },
      },
      required: ['cliente_id', 'telefone', 'servico', 'valor'],
    },
  },
  {
    name: 'gerenciar_usuario',
    description: 'Cria um novo login, atualiza dados/status (suspender/reativar) ou altera a senha de um usuário.',
    inputSchema: {
      type: 'object',
      properties: {
        acao: { type: 'string', enum: ['criar', 'atualizar', 'alterar_senha', 'excluir'] },
        user_id: { type: 'string', description: 'UUID do usuário (obrigatório para atualizar/alterar_senha/excluir).' },
        nome: { type: 'string' },
        email: { type: 'string' },
        senha: { type: 'string', description: 'Mínimo 6 caracteres (para criar ou alterar_senha).' },
        papel: { type: 'string', enum: ['superadmin', 'agencia', 'admin_cliente', 'comercial', 'visualizador'] },
        cliente_id: { type: 'string' },
        status: { type: 'string', enum: ['ativo', 'suspenso'] },
      },
      required: ['acao'],
    },
  },
  {
    name: 'excluir_registros',
    description: 'Exclui negociações (leads) ou orçamentos específicos por lista de IDs.',
    inputSchema: {
      type: 'object',
      properties: {
        tipo: { type: 'string', enum: ['negociacoes', 'orcamentos'] },
        ids: { type: 'array', items: { type: 'string' } },
      },
      required: ['tipo', 'ids'],
    },
  },
];

// ==============================================================================
// Execução das Ferramentas
// ==============================================================================

async function executarFerramenta(
  sb: SupabaseClient,
  name: string,
  args: Record<string, any> = {}
) {
  const hoje = hojeFortaleza();

  switch (name) {
    case 'listar_clientes': {
      let q = sb.from('clientes').select('*').order('nome');
      if (args.apenas_ativos) q = q.eq('ativo', true);
      const { data: clientes, error } = await q;
      if (error) throw error;
      const { data: comissoes } = await sb.from('comissao_config').select('cliente_id, percentual');
      const mapCom = new Map((comissoes || []).map((c: any) => [c.cliente_id, c.percentual]));
      return (clientes || []).map((c: any) => ({
        ...c,
        percentual_comissao: mapCom.get(c.id) ?? 1,
      }));
    }

    case 'resumo_executivo': {
      let qCli = sb.from('clientes').select('*').order('nome');
      if (args.cliente_id) qCli = qCli.eq('id', args.cliente_id);
      const { data: clientes, error: eCli } = await qCli;
      if (eCli) throw eCli;

      const { data: comissoes } = await sb.from('comissao_config').select('cliente_id, percentual');
      const mapCom = new Map((comissoes || []).map((c: any) => [c.cliente_id, Number(c.percentual)]));

      const resultados = [];
      for (const cli of clientes || []) {
        const [{ data: negs }, { data: orcs }] = await Promise.all([
          sb.from('negociacoes').select('*').eq('cliente_id', cli.id).limit(10000),
          sb.from('orcamentos').select('*').eq('cliente_id', cli.id).limit(10000),
        ]);

        const negsPeriodo = (negs || []).filter((n: any) =>
          noPeriodo(n.data_abertura, args.data_inicio, args.data_fim)
        );
        const vendas = (negs || []).filter(
          (n: any) => n.status === 'Fechou' && noPeriodo(n.data_fechamento, args.data_inicio, args.data_fim)
        );
        const faturamento = vendas.reduce((acc: number, v: any) => acc + Number(v.valor_fechado || 0), 0);
        const comPct = mapCom.get(cli.id) ?? 1;
        const followupsAtivos = (negs || []).filter((n: any) => n.status === 'Follow-up');
        const followupsAtrasados = followupsAtivos.filter(
          (n: any) => !n.proximo_followup || n.proximo_followup <= hoje
        );
        const orcsAbertos = (orcs || []).filter((o: any) =>
          ['Rascunho', 'Pendente', 'Enviado', 'Em negociação'].includes(o.status)
        );

        resultados.push({
          cliente_id: cli.id,
          cliente: cli.nome,
          ativo: cli.ativo,
          ciclo_followup_dias: cli.followup_dias ?? 7,
          leads_periodo: negsPeriodo.length,
          vendas_periodo: vendas.length,
          taxa_fechamento_pct: negsPeriodo.length ? Math.round((vendas.length / negsPeriodo.length) * 1000) / 10 : 0,
          faturamento,
          meta_mensal: Number(cli.meta_mensal || 0),
          meta_atingida_pct: cli.meta_mensal ? Math.round((faturamento / Number(cli.meta_mensal)) * 1000) / 10 : null,
          ticket_medio: vendas.length ? Math.round(faturamento / vendas.length) : 0,
          comissao_pct: comPct,
          comissao_agencia_estimada: Math.round((faturamento * comPct) / 100),
          followups_ativos: followupsAtivos.length,
          followups_atrasados_ou_hoje: followupsAtrasados.length,
          orcamentos_em_aberto: orcsAbertos.length,
          valor_orcamentos_abertos: orcsAbertos.reduce((a: number, o: any) => a + Number(o.valor || 0), 0),
        });
      }
      return { periodo: { inicio: args.data_inicio || null, fim: args.data_fim || null }, clientes: resultados };
    }

    case 'analise_comercial': {
      const [{ data: negs, error: e1 }, { data: orcs, error: e2 }, { data: fus, error: e3 }] =
        await Promise.all([
          sb.from('negociacoes').select('*').eq('cliente_id', args.cliente_id).limit(10000),
          sb.from('orcamentos').select('*').eq('cliente_id', args.cliente_id).limit(10000),
          sb.from('followups').select('*').eq('cliente_id', args.cliente_id).limit(10000),
        ]);
      if (e1) throw e1;
      if (e2) throw e2;
      if (e3) throw e3;

      const negsF = (negs || []).filter((n: any) => noPeriodo(n.data_abertura, args.data_inicio, args.data_fim));
      const orcsF = (orcs || []).filter((o: any) => noPeriodo(o.criado_em, args.data_inicio, args.data_fim));
      const fusF = (fus || []).filter((f: any) => noPeriodo(f.data, args.data_inicio, args.data_fim));

      const vendas = negsF.filter((n: any) => n.status === 'Fechou');
      const perdidos = negsF.filter((n: any) => n.status === 'Não fechou');
      const fat = vendas.reduce((a: number, v: any) => a + Number(v.valor_fechado || 0), 0);
      const media = (arr: number[]) => (arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : 0);

      const historicoMedioDias = media(
        negsF.map((n: any) => diffDiasEntre(n.data_abertura, n.data_fechamento || n.ultima_interacao))
      );
      const cicloMedioDias = media(
        vendas.filter((v: any) => v.data_fechamento).map((v: any) => diffDiasEntre(v.data_abertura, v.data_fechamento))
      );
      const vendasFollowUp = vendas.filter((v: any) => (v.followup_count || 0) > 0 || v.entrou_followup_em);
      const chamadasMedia = media(vendasFollowUp.map((v: any) => Number(v.followup_count || 0)));

      const porCanal: Record<string, any> = {};
      for (const n of negsF) {
        const ch = n.origem || 'Não informada';
        if (!porCanal[ch]) porCanal[ch] = { canal: ch, leads: 0, valor_orcado: 0, vendas: 0, faturamento: 0 };
        porCanal[ch].leads++;
        porCanal[ch].valor_orcado += Number(n.valor_orcamento || 0);
        if (n.status === 'Fechou') {
          porCanal[ch].vendas++;
          porCanal[ch].faturamento += Number(n.valor_fechado || 0);
        }
      }
      const canais = Object.values(porCanal).map((c: any) => ({
        ...c,
        taxa_fechamento_pct: c.leads ? Math.round((c.vendas / c.leads) * 1000) / 10 : 0,
        ticket_medio: c.vendas ? Math.round(c.faturamento / c.vendas) : 0,
      }));

      const motivos: Record<string, { qtd: number; valor: number }> = {};
      for (const p of perdidos) {
        const m = p.motivo_perda || 'Não informado';
        if (!motivos[m]) motivos[m] = { qtd: 0, valor: 0 };
        motivos[m].qtd++;
        motivos[m].valor += Number(p.valor_orcamento || 0);
      }

      const contarOrc = (st: string) => {
        const sub = orcsF.filter((o: any) => o.status === st);
        return { qtd: sub.length, valor: sub.reduce((a: number, o: any) => a + Number(o.valor || 0), 0) };
      };
      const reneg = orcsF.filter((o: any) => o.foi_renegociado);

      return {
        total_leads: negsF.length,
        total_vendas: vendas.length,
        faturamento: fat,
        ticket_medio: vendas.length ? Math.round(fat / vendas.length) : 0,
        taxa_fechamento_geral_pct: negsF.length ? Math.round((vendas.length / negsF.length) * 1000) / 10 : 0,
        historico_medio_atendimento_dias: historicoMedioDias,
        ciclo_medio_cliente_dias: cicloMedioDias,
        followup: {
          vendas_via_followup: vendasFollowUp.length,
          media_chamadas_ate_fechar: chamadasMedia,
          total_tentativas_registradas: fusF.length,
          tentativas_sem_resposta: fusF.filter((f: any) => f.resultado === 'Sem resposta').length,
          perdidos_sem_resposta: perdidos.filter((p: any) => p.motivo_perda === 'Sem resposta').length,
        },
        orcamentos: {
          total: orcsF.length,
          rascunho: contarOrc('Rascunho'),
          pendente: contarOrc('Pendente'),
          enviado: contarOrc('Enviado'),
          em_negociacao: contarOrc('Em negociação'),
          aprovado: contarOrc('Aprovado'),
          perdido: contarOrc('Perdido'),
          cancelado: contarOrc('Cancelado'),
          renegociados: { qtd: reneg.length, valor: reneg.reduce((a: number, o: any) => a + Number(o.valor || 0), 0) },
        },
        motivos_perda: motivos,
        conversao_por_canal: canais,
      };
    }

    case 'listar_leads': {
      const lim = Math.min(500, Math.max(1, Number(args.limite) || 50));
      let q = sb
        .from('negociacoes')
        .select('*, contatos(*), perfis(id, nome)')
        .eq('cliente_id', args.cliente_id)
        .order('data_abertura', { ascending: false })
        .limit(1000);
      if (args.status) q = q.eq('status', args.status);
      if (args.origem) q = q.eq('origem', args.origem);
      if (args.apenas_followup_atrasado) q = q.eq('status', 'Follow-up');

      const { data, error } = await q;
      if (error) throw error;

      let lista = (data || []).filter((n: any) => noPeriodo(n.data_abertura, args.data_inicio, args.data_fim));
      if (args.apenas_followup_atrasado) {
        lista = lista.filter((n: any) => !n.proximo_followup || n.proximo_followup <= hoje);
      }
      if (args.busca) {
        const b = String(args.busca).toLowerCase();
        lista = lista.filter((n: any) =>
          `${n.contatos?.nome || ''} ${n.contatos?.telefone || ''} ${n.servico || ''}`.toLowerCase().includes(b)
        );
      }
      return { total_encontrado: lista.length, leads: lista.slice(0, lim) };
    }

    case 'listar_orcamentos': {
      const lim = Math.min(500, Math.max(1, Number(args.limite) || 50));
      let q = sb
        .from('orcamentos')
        .select('*, negociacoes(id, status, origem, contatos(nome, telefone))')
        .eq('cliente_id', args.cliente_id)
        .order('criado_em', { ascending: false })
        .limit(1000);
      if (args.status) q = q.eq('status', args.status);
      if (args.apenas_renegociados) q = q.eq('foi_renegociado', true);

      const { data, error } = await q;
      if (error) throw error;
      const filtrados = (data || []).filter((o: any) => noPeriodo(o.criado_em, args.data_inicio, args.data_fim));
      return { total_encontrado: filtrados.length, orcamentos: filtrados.slice(0, lim) };
    }

    case 'listar_usuarios': {
      let q = sb.from('perfis').select('*').order('nome');
      if (args.cliente_id) q = q.eq('cliente_id', args.cliente_id);
      const { data, error } = await q;
      if (error) throw error;
      return data || [];
    }

    case 'consultar_atividades': {
      const lim = Math.min(200, Math.max(1, Number(args.limite) || 30));
      let q = sb
        .from('log_atividade')
        .select('*, clientes(nome), perfis(nome)')
        .order('criado_em', { ascending: false })
        .limit(lim);
      if (args.cliente_id) q = q.eq('cliente_id', args.cliente_id);
      const { data, error } = await q;
      if (error) throw error;
      return data || [];
    }

    case 'criar_ou_atualizar_cliente': {
      const payload: Record<string, any> = {};
      if (args.nome !== undefined) payload.nome = args.nome;
      if (args.segmento !== undefined) payload.segmento = args.segmento;
      if (args.servicos !== undefined) payload.servicos = args.servicos;
      if (args.investimento_mensal !== undefined) payload.investimento_mensal = Number(args.investimento_mensal);
      if (args.meta_mensal !== undefined) payload.meta_mensal = Number(args.meta_mensal);
      if (args.followup_dias !== undefined) payload.followup_dias = Number(args.followup_dias);
      if (args.ativo !== undefined) payload.ativo = Boolean(args.ativo);

      let cliData: any;
      if (args.id) {
        const { data, error } = await sb.from('clientes').update(payload).eq('id', args.id).select().single();
        if (error) throw error;
        cliData = data;
      } else {
        if (!payload.nome) throw new Error('Informe o nome da empresa para criar um cliente.');
        const { data, error } = await sb.from('clientes').insert({ ativo: true, ...payload }).select().single();
        if (error) throw error;
        cliData = data;
      }

      if (args.percentual_comissao !== undefined) {
        await sb.from('comissao_config').upsert({
          cliente_id: cliData.id,
          percentual: Number(args.percentual_comissao),
        });
      }
      return cliData;
    }

    case 'criar_leads_em_lote': {
      const leads = Array.isArray(args.leads) ? args.leads : [];
      const criados: any[] = [];
      const erros: any[] = [];

      for (const item of leads) {
        try {
          const tel = String(item.telefone || '').trim();
          const digitos = tel.replace(/\D/g, '');
          if (!digitos) throw new Error('Telefone inválido');

          // Upsert contato
          const { data: existing } = await sb
            .from('contatos')
            .select('id, nome, bairro')
            .eq('cliente_id', args.cliente_id)
            .eq('telefone_digitos', digitos)
            .maybeSingle();

          let contatoId: string;
          if (existing) {
            contatoId = existing.id;
            const upd: Record<string, any> = { telefone: tel };
            if (item.nome?.trim()) upd.nome = item.nome.trim();
            if (item.bairro?.trim()) upd.bairro = item.bairro.trim();
            await sb.from('contatos').update(upd).eq('id', contatoId);
          } else {
            const { data: novoC, error: eC } = await sb
              .from('contatos')
              .insert({
                cliente_id: args.cliente_id,
                nome: item.nome?.trim() || '',
                telefone: tel,
                bairro: item.bairro?.trim() || '',
              })
              .select('id')
              .single();
            if (eC) throw eC;
            contatoId = novoC.id;
          }

          const { data: neg, error: eN } = await sb
            .from('negociacoes')
            .insert({
              cliente_id: args.cliente_id,
              contato_id: contatoId,
              servico: item.servico?.trim() || '',
              origem: item.origem || null,
              responsavel_id: item.responsavel_id || null,
              status: item.visita_status === 'agendada' && item.visita_em ? 'Visita' : 'Novo',
              observacoes: item.observacoes || '',
              visita_em: item.visita_em || null,
              visita_status: item.visita_status || null,
              data_abertura: hoje,
              ultima_interacao: hoje,
            })
            .select('id, status')
            .single();
          if (eN) throw eN;
          criados.push({ telefone: tel, negociacao_id: neg.id, status: neg.status });
        } catch (err: any) {
          erros.push({ telefone: item.telefone, erro: err.message });
        }
      }
      return { total_criados: criados.length, total_erros: erros.length, criados, erros };
    }

    case 'mover_leads_em_lote': {
      const itens = Array.isArray(args.itens) ? args.itens : [];
      const ok: any[] = [];
      const erros: any[] = [];

      for (const it of itens) {
        try {
          const upd: Record<string, any> = {
            status: it.novo_status,
            ultima_interacao: hoje,
          };
          if (it.novo_status === 'Fechou') {
            if (!it.valor_fechado || Number(it.valor_fechado) <= 0) {
              throw new Error('valor_fechado > 0 é obrigatório para Fechou.');
            }
            upd.valor_fechado = Number(it.valor_fechado);
            upd.data_fechamento = it.data_fechamento || hoje;
            upd.motivo_perda = null;
          } else if (it.novo_status === 'Não fechou') {
            if (!it.motivo_perda) throw new Error('motivo_perda é obrigatório para Não fechou.');
            upd.motivo_perda = it.motivo_perda;
            upd.valor_fechado = 0;
            upd.data_fechamento = null;
          } else {
            upd.valor_fechado = 0;
            upd.data_fechamento = null;
            upd.motivo_perda = null;
          }

          const { error } = await sb.from('negociacoes').update(upd).eq('id', it.negociacao_id);
          if (error) throw error;
          ok.push({ negociacao_id: it.negociacao_id, novo_status: it.novo_status });
        } catch (err: any) {
          erros.push({ negociacao_id: it.negociacao_id, erro: err.message });
        }
      }
      return { atualizados: ok.length, erros_count: erros.length, ok, erros };
    }

    case 'criar_ou_atualizar_orcamento': {
      const payload = {
        cliente_id: args.cliente_id,
        negociacao_id: args.negociacao_id,
        descricao: args.descricao || '',
        valor: Number(args.valor) || 0,
        status: args.status,
        motivo_perda: args.status === 'Perdido' || args.status === 'Cancelado' ? args.motivo_perda || null : null,
        observacoes: args.observacoes || '',
      };

      if (args.id) {
        const { data, error } = await sb.from('orcamentos').update(payload).eq('id', args.id).select().single();
        if (error) throw error;
        return data;
      } else {
        const { data, error } = await sb.from('orcamentos').insert(payload).select().single();
        if (error) throw error;
        return data;
      }
    }

    case 'registrar_followup': {
      const { data: neg, error: eNeg } = await sb
        .from('negociacoes')
        .select('id, cliente_id, followup_count, status')
        .eq('id', args.negociacao_id)
        .single();
      if (eNeg || !neg) throw new Error('Negociação não encontrada.');

      const { data: cli } = await sb
        .from('clientes')
        .select('followup_dias')
        .eq('id', neg.cliente_id)
        .single();
      const dias = cli?.followup_dias ?? 7;
      const proximo = args.proximo_em || somarDias(hoje, dias);

      const { error: eFu } = await sb.from('followups').insert({
        cliente_id: neg.cliente_id,
        negociacao_id: neg.id,
        data: hoje,
        resultado: args.resultado,
        observacao: args.observacao || '',
        proximo_em: proximo,
      });
      if (eFu) throw eFu;

      const { error: eUpd } = await sb
        .from('negociacoes')
        .update({
          followup_count: Number(neg.followup_count || 0) + 1,
          ultima_interacao: hoje,
          proximo_followup: proximo,
          status: ['Fechou', 'Não fechou'].includes(neg.status) ? neg.status : 'Follow-up',
        })
        .eq('id', neg.id);
      if (eUpd) throw eUpd;

      return { ok: true, negociacao_id: neg.id, proximo_followup: proximo, total_followups: Number(neg.followup_count || 0) + 1 };
    }

    case 'registrar_venda_cliente_antigo': {
      const tel = String(args.telefone || '').trim();
      const digitos = tel.replace(/\D/g, '');
      if (!digitos) throw new Error('Telefone inválido.');

      const { data: existing } = await sb
        .from('contatos')
        .select('id')
        .eq('cliente_id', args.cliente_id)
        .eq('telefone_digitos', digitos)
        .maybeSingle();

      let contatoId: string;
      if (existing) {
        contatoId = existing.id;
      } else {
        const { data: novoC, error: eC } = await sb
          .from('contatos')
          .insert({
            cliente_id: args.cliente_id,
            nome: args.nome?.trim() || tel,
            telefone: tel,
            bairro: args.bairro?.trim() || '',
          })
          .select('id')
          .single();
        if (eC) throw eC;
        contatoId = novoC.id;
      }

      const dt = args.data || hoje;
      const { data: neg, error: eN } = await sb
        .from('negociacoes')
        .insert({
          cliente_id: args.cliente_id,
          contato_id: contatoId,
          servico: args.servico,
          origem: 'Cliente antigo',
          responsavel_id: args.responsavel_id || null,
          status: 'Fechou',
          valor_orcamento: 0,
          valor_fechado: Number(args.valor),
          data_fechamento: dt,
          data_abertura: dt,
          ultima_interacao: dt,
          observacoes: args.observacoes || '',
        })
        .select()
        .single();
      if (eN) throw eN;
      return neg;
    }

    case 'gerenciar_usuario': {
      if (args.acao === 'criar') {
        if (!args.email || !args.senha || !args.nome || !args.papel) {
          throw new Error('Informe nome, email, senha e papel para criar usuário.');
        }
        const { data: created, error: eAuth } = await sb.auth.admin.createUser({
          email: String(args.email).trim().toLowerCase(),
          password: String(args.senha),
          email_confirm: true,
          user_metadata: { nome: args.nome, papel: args.papel, cliente_id: args.cliente_id || null },
        });
        if (eAuth) throw eAuth;
        const { data: perfil, error: ePerf } = await sb
          .from('perfis')
          .upsert({
            id: created.user.id,
            nome: args.nome,
            email: String(args.email).trim().toLowerCase(),
            papel: args.papel,
            cliente_id: ['superadmin', 'agencia'].includes(args.papel) ? null : args.cliente_id || null,
            status: 'ativo',
          })
          .select()
          .single();
        if (ePerf) throw ePerf;
        return perfil;
      }

      if (!args.user_id) throw new Error('Informe user_id.');

      if (args.acao === 'alterar_senha') {
        if (!args.senha || String(args.senha).length < 6) {
          throw new Error('Senha precisa ter no mínimo 6 caracteres.');
        }
        const { error } = await sb.auth.admin.updateUserById(args.user_id, {
          password: String(args.senha),
        });
        if (error) throw error;
        return { ok: true, mensagem: 'Senha alterada com sucesso.' };
      }

      if (args.acao === 'atualizar') {
        const upd: Record<string, any> = {};
        if (args.nome !== undefined) upd.nome = args.nome;
        if (args.email !== undefined) upd.email = String(args.email).trim().toLowerCase();
        if (args.papel !== undefined) upd.papel = args.papel;
        if (args.status !== undefined) upd.status = args.status;
        if (args.cliente_id !== undefined) upd.cliente_id = args.cliente_id;

        if (upd.email) {
          const { error: eAuth } = await sb.auth.admin.updateUserById(args.user_id, { email: upd.email });
          if (eAuth) throw eAuth;
        }
        const { data, error } = await sb.from('perfis').update(upd).eq('id', args.user_id).select().single();
        if (error) throw error;
        return data;
      }

      if (args.acao === 'excluir') {
        const { error } = await sb.auth.admin.deleteUser(args.user_id);
        if (error) throw error;
        await sb.from('perfis').delete().eq('id', args.user_id);
        return { ok: true, excluido: args.user_id };
      }

      throw new Error(`Ação desconhecida: ${args.acao}`);
    }

    case 'excluir_registros': {
      const ids = Array.isArray(args.ids) ? args.ids : [];
      if (!ids.length) throw new Error('Informe ao menos um ID.');
      const tabela = args.tipo === 'orcamentos' ? 'orcamentos' : 'negociacoes';
      const { error } = await sb.from(tabela).delete().in('id', ids);
      if (error) throw error;
      return { ok: true, tabela, excluidos: ids.length };
    }

    default:
      throw new Error(`Ferramenta desconhecida: ${name}`);
  }
}

// ==============================================================================
// Handler HTTP da Vercel (/api/mcp)
// ==============================================================================

export default async function handler(req: any, res: any) {
  // CORS completo (necessário para Claude Web, MCP Inspector, etc.)
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Mcp-Session-Id, Accept');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  // Healthcheck / diagnóstico rápido via GET
  if (req.method === 'GET') {
    let dbOk = false;
    let dbError: string | null = null;
    let tokensAtivos = 0;
    try {
      const sbDiag = getSupabaseAdmin();
      const { data, error, status } = await sbDiag
        .from('mcp_tokens')
        .select('id')
        .eq('ativo', true)
        .limit(50);
      if (error) {
        dbError = `[HTTP ${status}] ${error.code || ''} ${error.message || JSON.stringify(error)}`;
      } else {
        dbOk = true;
        tokensAtivos = (data || []).length;
      }
    } catch (e: any) {
      dbError = e.message;
    }

    return res.status(200).json({
      ok: true,
      server: SERVER_INFO,
      protocol: 'MCP Streamable HTTP (JSON-RPC 2.0)',
      tools_count: TOOLS.length,
      env_ready: Boolean((process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL) && process.env.SUPABASE_SERVICE_ROLE_KEY),
      db_ok: dbOk,
      tokens_ativos: tokensAtivos,
      db_error: dbError,
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Use POST para chamadas MCP JSON-RPC 2.0.' });
  }

  let sb: SupabaseClient;
  try {
    sb = getSupabaseAdmin();
  } catch (err: any) {
    return res.status(500).json({
      jsonrpc: '2.0',
      id: req.body?.id ?? null,
      error: { code: -32000, message: err.message },
    });
  }

  // Autenticação do token Superadmin (Header Bearer, query ?token= ou path /api/mcp/<token>)
  const authHeader = String(req.headers?.authorization || '');
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const queryToken = typeof req.query?.token === 'string' ? req.query.token.trim() : '';
  const urlPath = String(req.url || '').split('?')[0];
  const pathMatch = urlPath.match(/\/api\/mcp\/([^/]+)$/);
  const pathToken = pathMatch ? decodeURIComponent(pathMatch[1]).trim() : '';
  const token = bearerToken || queryToken || pathToken;

  if (!token) {
    return res.status(401).json({
      jsonrpc: '2.0',
      id: req.body?.id ?? null,
      error: { code: -32001, message: 'Token MCP ausente. Envie Authorization: Bearer <token> ou ?token=<token>.' },
    });
  }

  let tokenRowId: string | null = null;
  const masterToken = process.env.MCP_MASTER_TOKEN;
  if (!masterToken || token !== masterToken) {
    const hash = sha256(token);
    const { data: tok, error: eTok } = await sb
      .from('mcp_tokens')
      .select('id, ativo, total_chamadas')
      .eq('token_hash', hash)
      .maybeSingle();

    if (eTok) {
      return res.status(500).json({
        jsonrpc: '2.0',
        id: req.body?.id ?? null,
        error: { code: -32000, message: `Erro ao consultar mcp_tokens no Supabase: ${eTok.message}` },
      });
    }

    if (!tok || !tok.ativo) {
      return res.status(401).json({
        jsonrpc: '2.0',
        id: req.body?.id ?? null,
        error: { code: -32001, message: 'Token MCP inválido ou revogado.' },
      });
    }

    tokenRowId = tok.id;
    await sb
      .from('mcp_tokens')
      .update({ ultimo_uso: new Date().toISOString(), total_chamadas: Number(tok.total_chamadas || 0) + 1 })
      .eq('id', tok.id);
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  if (!body || typeof body !== 'object') {
    return res.status(400).json({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'JSON inválido.' },
    });
  }

  const { id, method, params } = body;

  // Notificações JSON-RPC (sem id)
  if (method === 'notifications/initialized' || id === undefined) {
    return res.status(202).end();
  }

  if (method === 'initialize') {
    return res.status(200).json({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: params?.protocolVersion || '2025-03-26',
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
      },
    });
  }

  if (method === 'ping') {
    return res.status(200).json({ jsonrpc: '2.0', id, result: {} });
  }

  if (method === 'tools/list') {
    return res.status(200).json({
      jsonrpc: '2.0',
      id,
      result: { tools: TOOLS },
    });
  }

  if (method === 'tools/call') {
    const toolName = String(params?.name || '');
    const toolArgs = (params?.arguments && typeof params.arguments === 'object') ? params.arguments : {};

    try {
      const resultado = await executarFerramenta(sb, toolName, toolArgs);

      await sb.from('mcp_logs').insert({
        token_id: tokenRowId,
        ferramenta: toolName,
        argumentos: toolArgs,
        sucesso: true,
      });

      return res.status(200).json({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(resultado, null, 2) }],
        },
      });
    } catch (err: any) {
      await sb.from('mcp_logs').insert({
        token_id: tokenRowId,
        ferramenta: toolName,
        argumentos: toolArgs,
        sucesso: false,
        erro: err.message || 'Erro desconhecido',
      });

      return res.status(200).json({
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: `Erro ao executar ${toolName}: ${err.message}` }],
        },
      });
    }
  }

  return res.status(200).json({
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Método MCP não suportado: ${method}` },
  });
}
