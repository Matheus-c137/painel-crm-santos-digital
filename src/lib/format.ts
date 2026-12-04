import { Contato } from '../types';

export const brl = (v?: number | null) => {
  if (v == null || isNaN(v)) return '—';
  const temCentavos = Math.abs(v % 1) > 0.001;
  return v.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: temCentavos ? 2 : 0,
    maximumFractionDigits: temCentavos ? 2 : 0,
  });
};

export const pct = (v?: number | null) => {
  if (v == null || !isFinite(v)) return '—';
  return Math.round(v * 100) + '%';
};

export const ini = (nome: string) => {
  return String(nome || '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
};

export const fdata = (iso?: string | null) => {
  if (!iso) return '—';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length < 3) return iso;
  return `${parts[2]}/${parts[1]}`;
};

export const fdatetime = (iso?: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const digits = (s?: string | null) => {
  return String(s || '').replace(/\D/g, '');
};

export const diffDias = (isoDate: string) => {
  const agora = new Date();
  const d = new Date(isoDate.slice(0, 10) + 'T12:00:00Z');
  return Math.round((agora.getTime() - d.getTime()) / 864e5);
};

export const diffDiasEntre = (inicioIso: string, fimIso: string) => {
  const a = new Date(inicioIso.slice(0, 10) + 'T12:00:00Z');
  const b = new Date(fimIso.slice(0, 10) + 'T12:00:00Z');
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / 864e5));
};

export const contatoTexto = (ultimaInteracao: string) => {
  const d = diffDias(ultimaInteracao);
  if (d <= 0) return 'hoje';
  if (d === 1) return 'ontem';
  return `há ${d} dias`;
};

export const nomeContato = (c?: Partial<Contato> | null) => {
  const nome = c?.nome?.trim();
  if (nome) return nome;
  return c?.telefone?.trim() || 'Sem nome';
};
