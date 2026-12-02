import React from 'react';
import { StatusNegociacao, StatusOrcamento, TipoCliente } from '../types';

export const PillStatus: React.FC<{ status: StatusNegociacao }> = ({ status }) => {
  const styles: Record<StatusNegociacao, string> = {
    Novo: 'pill-info',
    Visita: 'pill-warn',
    Orçamento: 'pill-warn',
    'Follow-up': 'pill-acc',
    Fechou: 'pill-good',
    'Não fechou': 'pill-bad',
  };

  return <span className={`pill ${styles[status] || 'pill-n'}`}>{status}</span>;
};

export const PillOrcamento: React.FC<{ status: StatusOrcamento }> = ({ status }) => {
  const styles: Record<StatusOrcamento, string> = {
    Rascunho: 'pill-n',
    Pendente: 'pill-warn',
    Enviado: 'pill-info',
    'Em negociação': 'pill-acc',
    Aprovado: 'pill-good',
    Perdido: 'pill-bad',
    Cancelado: 'pill-n',
  };

  return <span className={`pill ${styles[status] || 'pill-n'}`}>{status}</span>;
};

export const PillTipo: React.FC<{ tipo: TipoCliente }> = ({ tipo }) => {
  const labels: Record<TipoCliente, string> = {
    Novo: 'Cliente novo',
    Recorrente: 'Recorrente',
    Reativação: 'Reativado',
  };

  const styles: Record<TipoCliente, string> = {
    Novo: 'pill-info',
    Recorrente: 'pill-acc',
    Reativação: 'pill-warn',
  };

  return <span className={`pill ${styles[tipo]}`}>{labels[tipo]}</span>;
};
