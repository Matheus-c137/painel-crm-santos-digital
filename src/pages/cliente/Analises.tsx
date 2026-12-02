import React, { useState, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { useNegociacoes, useOrcamentos, useFollowUps } from '../../queries';
import { brl, pct, diffDiasEntre } from '../../lib/format';
import { FiltroPeriodo, PeriodoState, estaNoPeriodo } from '../../components/FiltroPeriodo';

const media = (nums: number[]) =>
  nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;

export const Analises: React.FC = () => {
  const { clienteId } = useParams<{ clienteId: string }>();
  const { data: negociacoes = [], isLoading: loadingNeg } = useNegociacoes(clienteId);
  const { data: orcamentos = [], isLoading: loadingOrc } = useOrcamentos(clienteId);
  const { data: followups = [] } = useFollowUps(clienteId);

  const [periodo, setPeriodo] = useState<PeriodoState>({ tipo: 'mes' });

  const dados = useMemo(() => {
    const negs = negociacoes.filter((n) => estaNoPeriodo(n.data_abertura, periodo));
    const orcs = orcamentos.filter((o) => estaNoPeriodo(o.criado_em, periodo));
    const fus = followups.filter((f) => estaNoPeriodo(f.data, periodo));

    const vendas = negs.filter((n) => n.status === 'Fechou');
    const perdidos = negs.filter((n) => n.status === 'Não fechou');

    const faturamento = vendas.reduce((acc, v) => acc + (v.valor_fechado || 0), 0);
    const ticketMedio = vendas.length ? faturamento / vendas.length : 0;
    const taxaFechamentoGeral = negs.length ? vendas.length / negs.length : 0;

    // 1. Histórico médio de atendimento (dias entre abertura e última interação/fechamento)
    const diasAtendimento = negs.map((n) =>
      diffDiasEntre(n.data_abertura, n.data_fechamento || n.ultima_interacao)
    );
    const historicoMedioDias = media(diasAtendimento);

    // 2. Ciclo do cliente (dias da abertura até o fechamento)
    const diasCiclo = vendas
      .filter((v) => v.data_fechamento)
      .map((v) => diffDiasEntre(v.data_abertura, v.data_fechamento!));
    const cicloMedioDias = media(diasCiclo);

    // 3. Fechamento do follow-up em número de chamadas
    const vendasDoFollowUp = vendas.filter(
      (v) => (v.followup_count || 0) > 0 || v.entrou_followup_em != null
    );
    const chamadasMediaFollowUp = media(vendasDoFollowUp.map((v) => v.followup_count || 0));
    const diasFollowUpAteFechar = media(
      vendasDoFollowUp
        .filter((v) => v.entrou_followup_em && v.data_fechamento)
        .map((v) => diffDiasEntre(v.entrou_followup_em!, v.data_fechamento!))
    );

    const distChamadas = {
      zero: vendasDoFollowUp.filter((v) => (v.followup_count || 0) === 0).length,
      uma: vendasDoFollowUp.filter((v) => (v.followup_count || 0) === 1).length,
      duas: vendasDoFollowUp.filter((v) => (v.followup_count || 0) === 2).length,
      tresOuMais: vendasDoFollowUp.filter((v) => (v.followup_count || 0) >= 3).length,
    };

    // 4. Orçamentos por situação
    const orcResumo = {
      total: orcs.length,
      valorTotal: orcs.reduce((acc, o) => acc + (Number(o.valor) || 0), 0),
      rascunho: orcs.filter((o) => o.status === 'Rascunho'),
      pendentes: orcs.filter((o) => o.status === 'Pendente'),
      enviados: orcs.filter((o) => o.status === 'Enviado'),
      emNegociacao: orcs.filter((o) => o.status === 'Em negociação'),
      aprovados: orcs.filter((o) => o.status === 'Aprovado'),
      perdidos: orcs.filter((o) => o.status === 'Perdido'),
      cancelados: orcs.filter((o) => o.status === 'Cancelado'),
      renegociados: orcs.filter((o) => o.foi_renegociado),
    };

    // Sem resposta: leads perdidos por "Sem resposta" + tentativas de follow-up sem resposta
    const perdidosSemResposta = perdidos.filter((n) => n.motivo_perda === 'Sem resposta').length;
    const followupsSemResposta = fus.filter((f) => f.resultado === 'Sem resposta').length;

    // 5. Ranking de motivos (negociações perdidas + orçamentos perdidos/cancelados)
    const motivosMap: Record<string, { qtd: number; valor: number }> = {};
    perdidos.forEach((n) => {
      const m = n.motivo_perda || 'Não informado';
      if (!motivosMap[m]) motivosMap[m] = { qtd: 0, valor: 0 };
      motivosMap[m].qtd++;
      motivosMap[m].valor += n.valor_orcamento || 0;
    });
    orcs
      .filter((o) => o.status === 'Cancelado' && o.motivo_perda)
      .forEach((o) => {
        const m = `${o.motivo_perda} (cancelado)`;
        if (!motivosMap[m]) motivosMap[m] = { qtd: 0, valor: 0 };
        motivosMap[m].qtd++;
        motivosMap[m].valor += Number(o.valor) || 0;
      });

    const totalMotivos = Object.values(motivosMap).reduce((a, b) => a + b.qtd, 0);
    const motivosRanking = Object.entries(motivosMap)
      .map(([motivo, info]) => ({
        motivo,
        qtd: info.qtd,
        valor: info.valor,
        share: totalMotivos ? info.qtd / totalMotivos : 0,
      }))
      .sort((a, b) => b.qtd - a.qtd);

    // 6. Performance por canal de origem
    const canaisMap: Record<
      string,
      {
        canal: string;
        leads: number;
        orcamentosQtd: number;
        valorOrcado: number;
        vendas: number;
        faturamento: number;
      }
    > = {};

    const garantirCanal = (canal: string) => {
      if (!canaisMap[canal]) {
        canaisMap[canal] = {
          canal,
          leads: 0,
          orcamentosQtd: 0,
          valorOrcado: 0,
          vendas: 0,
          faturamento: 0,
        };
      }
      return canaisMap[canal];
    };

    negs.forEach((n) => {
      const c = garantirCanal(n.origem || 'Não informada');
      c.leads++;
      if (n.valor_orcamento > 0) {
        c.orcamentosQtd++;
        c.valorOrcado += n.valor_orcamento;
      }
      if (n.status === 'Fechou') {
        c.vendas++;
        c.faturamento += n.valor_fechado || 0;
      }
    });

    const canais = Object.values(canaisMap)
      .map((c) => ({
        ...c,
        taxa: c.leads ? c.vendas / c.leads : 0,
        ticket: c.vendas ? c.faturamento / c.vendas : 0,
      }))
      .sort((a, b) => b.leads - a.leads);

    return {
      totalLeads: negs.length,
      totalVendas: vendas.length,
      faturamento,
      ticketMedio,
      taxaFechamentoGeral,
      historicoMedioDias,
      cicloMedioDias,
      vendasDoFollowUpCount: vendasDoFollowUp.length,
      chamadasMediaFollowUp,
      diasFollowUpAteFechar,
      distChamadas,
      orcResumo,
      perdidosSemResposta,
      followupsSemResposta,
      totalFollowupsFeitos: fus.length,
      motivosRanking,
      canais,
    };
  }, [negociacoes, orcamentos, followups, periodo]);

  const sumVal = (arr: { valor: number }[]) =>
    arr.reduce((acc, item) => acc + (Number(item.valor) || 0), 0);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">Análises comerciais</h1>
          <p className="text-muted text-xs mt-1">
            Ciclo de vendas, eficiência do follow-up, status de orçamentos, motivos de perda e conversão por canal.
          </p>
        </div>
        <FiltroPeriodo value={periodo} onChange={setPeriodo} />
      </div>

      {loadingNeg || loadingOrc ? (
        <div className="card p-10 text-center text-xs text-muted">Calculando indicadores...</div>
      ) : (
        <>
          {/* Linha 1: KPIs principais */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="card p-4">
              <div className="text-xs text-muted font-medium">Taxa de fechamento geral</div>
              <div className="text-2xl font-extrabold text-good num mt-1">
                {pct(dados.taxaFechamentoGeral)}
              </div>
              <div className="text-[11px] text-muted mt-0.5">
                {dados.totalVendas} vendas de {dados.totalLeads} leads
              </div>
            </div>

            <div className="card p-4">
              <div className="text-xs text-muted font-medium">Ticket médio</div>
              <div className="text-2xl font-extrabold text-ink num mt-1">
                {brl(dados.ticketMedio)}
              </div>
              <div className="text-[11px] text-muted mt-0.5">
                Faturamento: {brl(dados.faturamento)}
              </div>
            </div>

            <div className="card p-4">
              <div className="text-xs text-muted font-medium">Ciclo do cliente</div>
              <div className="text-2xl font-extrabold text-ink num mt-1">
                {dados.cicloMedioDias.toFixed(1).replace('.', ',')} dias
              </div>
              <div className="text-[11px] text-muted mt-0.5">
                da abertura até fechar venda
              </div>
            </div>

            <div className="card p-4">
              <div className="text-xs text-muted font-medium">Histórico médio atendimento</div>
              <div className="text-2xl font-extrabold text-ink num mt-1">
                {dados.historicoMedioDias.toFixed(1).replace('.', ',')} dias
              </div>
              <div className="text-[11px] text-muted mt-0.5">
                tempo médio ativo por lead
              </div>
            </div>

            <div className="card p-4 col-span-2 lg:col-span-1">
              <div className="text-xs text-muted font-medium">Fechamento no follow-up</div>
              <div className="text-2xl font-extrabold text-accent num mt-1">
                {dados.chamadasMediaFollowUp.toFixed(1).replace('.', ',')} chamadas
              </div>
              <div className="text-[11px] text-muted mt-0.5">
                {dados.vendasDoFollowUpCount} venda(s) · {dados.diasFollowUpAteFechar.toFixed(1).replace('.', ',')}d após envio
              </div>
            </div>
          </div>

          {/* Linha 2: Orçamentos por situação + Eficiência de Follow-up */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="card">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h2 className="text-sm font-bold text-ink">Situação dos orçamentos</h2>
                  <p className="text-[11px] text-muted">
                    Total no período: {dados.orcResumo.total} ({brl(dados.orcResumo.valorTotal)})
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div className="p-3 rounded-xl bg-bg/60 border border-line2">
                  <div className="text-[11px] text-muted">Pendentes / Rascunho</div>
                  <div className="text-lg font-extrabold text-ink num mt-0.5">
                    {dados.orcResumo.pendentes.length + dados.orcResumo.rascunho.length}
                  </div>
                  <div className="text-[11px] text-muted num">
                    {brl(sumVal([...dados.orcResumo.pendentes, ...dados.orcResumo.rascunho]))}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-bg/60 border border-line2">
                  <div className="text-[11px] text-muted">Enviados</div>
                  <div className="text-lg font-extrabold text-info num mt-0.5">
                    {dados.orcResumo.enviados.length}
                  </div>
                  <div className="text-[11px] text-muted num">
                    {brl(sumVal(dados.orcResumo.enviados))}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-bg/60 border border-line2">
                  <div className="text-[11px] text-muted">Renegociados</div>
                  <div className="text-lg font-extrabold text-gold num mt-0.5">
                    {dados.orcResumo.renegociados.length}
                  </div>
                  <div className="text-[11px] text-muted num">
                    {brl(sumVal(dados.orcResumo.renegociados))}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-bg/60 border border-line2">
                  <div className="text-[11px] text-muted">Aprovados</div>
                  <div className="text-lg font-extrabold text-good num mt-0.5">
                    {dados.orcResumo.aprovados.length}
                  </div>
                  <div className="text-[11px] text-muted num">
                    {brl(sumVal(dados.orcResumo.aprovados))}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-bg/60 border border-line2">
                  <div className="text-[11px] text-muted">Perdidos</div>
                  <div className="text-lg font-extrabold text-bad num mt-0.5">
                    {dados.orcResumo.perdidos.length}
                  </div>
                  <div className="text-[11px] text-muted num">
                    {brl(sumVal(dados.orcResumo.perdidos))}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-bg/60 border border-line2">
                  <div className="text-[11px] text-muted">Cancelados</div>
                  <div className="text-lg font-extrabold text-muted num mt-0.5">
                    {dados.orcResumo.cancelados.length}
                  </div>
                  <div className="text-[11px] text-muted num">
                    {brl(sumVal(dados.orcResumo.cancelados))}
                  </div>
                </div>
              </div>
            </div>

            {/* Follow-up em número de chamadas + Sem resposta */}
            <div className="card flex flex-col justify-between">
              <div>
                <h2 className="text-sm font-bold text-ink mb-1">
                  Follow-up: chamadas até fechar e sem resposta
                </h2>
                <p className="text-[11px] text-muted mb-4">
                  Quantas cobranças foram necessárias para fechar os leads que entraram em follow-up.
                </p>

                <div className="grid grid-cols-4 gap-2 mb-4">
                  <div className="p-2.5 rounded-xl bg-bg/60 border border-line2 text-center">
                    <div className="text-[11px] text-muted">Antes da 1ª</div>
                    <div className="text-lg font-extrabold text-ink num mt-0.5">
                      {dados.distChamadas.zero}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-bg/60 border border-line2 text-center">
                    <div className="text-[11px] text-muted">1 chamada</div>
                    <div className="text-lg font-extrabold text-good num mt-0.5">
                      {dados.distChamadas.uma}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-bg/60 border border-line2 text-center">
                    <div className="text-[11px] text-muted">2 chamadas</div>
                    <div className="text-lg font-extrabold text-good num mt-0.5">
                      {dados.distChamadas.duas}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-bg/60 border border-line2 text-center">
                    <div className="text-[11px] text-muted">3+ chamadas</div>
                    <div className="text-lg font-extrabold text-accent num mt-0.5">
                      {dados.distChamadas.tresOuMais}
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-3 border-t border-line2">
                <div>
                  <div className="text-xs text-muted">Perdidos sem resposta</div>
                  <div className="text-lg font-extrabold text-bad num">
                    {dados.perdidosSemResposta}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted">Tentativas sem resposta</div>
                  <div className="text-lg font-extrabold text-ink num">
                    {dados.followupsSemResposta}{' '}
                    <span className="text-xs font-normal text-muted">
                      de {dados.totalFollowupsFeitos} follow-ups
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Linha 3: Taxa de fechamento por canal de origem */}
          <div className="card">
            <h2 className="text-sm font-bold text-ink mb-1">
              Conversão e valor orçado por canal de origem
            </h2>
            <p className="text-[11px] text-muted mb-3">
              Compare volume de leads, valor de orçamento, vendas e taxa de fechamento de cada canal.
            </p>

            {!dados.canais.length ? (
              <div className="text-center py-6 text-xs text-muted">
                Nenhum lead registrado no período selecionado.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-line text-xs font-semibold text-muted">
                      <th className="py-2.5 px-3">Canal de origem</th>
                      <th className="py-2.5 px-3 text-right">Leads</th>
                      <th className="py-2.5 px-3 text-right">Orçamentos</th>
                      <th className="py-2.5 px-3 text-right">Valor orçado</th>
                      <th className="py-2.5 px-3 text-right">Vendas</th>
                      <th className="py-2.5 px-3 text-right">Faturamento</th>
                      <th className="py-2.5 px-3 text-right">Ticket médio</th>
                      <th className="py-2.5 px-3 text-right">Taxa de fechamento</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line2">
                    {dados.canais.map((c) => (
                      <tr key={c.canal} className="hover:bg-bg/40 transition-colors">
                        <td className="py-2.5 px-3 font-semibold text-ink text-xs">{c.canal}</td>
                        <td className="py-2.5 px-3 text-right num text-xs">{c.leads}</td>
                        <td className="py-2.5 px-3 text-right num text-xs text-muted">
                          {c.orcamentosQtd}
                        </td>
                        <td className="py-2.5 px-3 text-right num text-xs">
                          {c.valorOrcado ? brl(c.valorOrcado) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right num text-xs font-semibold text-good">
                          {c.vendas}
                        </td>
                        <td className="py-2.5 px-3 text-right num text-xs font-bold text-ink">
                          {c.faturamento ? brl(c.faturamento) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right num text-xs text-muted">
                          {c.ticket ? brl(c.ticket) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right num text-xs">
                          <span
                            className={`pill ${
                              c.taxa >= dados.taxaFechamentoGeral && c.vendas > 0
                                ? 'pill-good'
                                : 'pill-n'
                            }`}
                          >
                            {pct(c.taxa)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Linha 4: Motivos de perda e cancelamento */}
          <div className="card">
            <h2 className="text-sm font-bold text-ink mb-1">Motivos de perda e cancelamento</h2>
            <p className="text-[11px] text-muted mb-3">
              Principais motivos pelos quais os orçamentos e leads não fecharam no período.
            </p>

            {!dados.motivosRanking.length ? (
              <div className="text-center py-6 text-xs text-muted">
                Nenhuma perda registrada no período selecionado.
              </div>
            ) : (
              <div className="space-y-2.5">
                {dados.motivosRanking.map((m) => (
                  <div key={m.motivo} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-ink">{m.motivo}</span>
                      <span className="num text-muted">
                        <b className="text-ink">{m.qtd}</b> ({pct(m.share)})
                        {m.valor > 0 && ` · ${brl(m.valor)}`}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-line2 overflow-hidden">
                      <div
                        className="h-full bg-bad rounded-full"
                        style={{ width: `${Math.max(4, Math.round(m.share * 100))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
