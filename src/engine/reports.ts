import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type {
  Authority,
  Company,
  Obligation,
  ObligationPeriod,
  Payment,
  Period,
  ReportType,
} from '../types/domain';
import { formatMoney, sumSeparatedByCurrency } from './money';

export interface ReportDataset {
  company: Company;
  reportType: ReportType;
  title: string;
  periodLabel: string;
  generatedAt: string;
  generatedBy: string;
  obligations: Obligation[];
  authorities: Authority[];
  periods: Period[];
  obligationPeriods: ObligationPeriod[];
  payments: Payment[];
}

export function buildReportRows(dataset: ReportDataset): Array<{
  code: string;
  obligation: string;
  authority: string;
  period: string;
  dueDate: string;
  currency: string;
  calculated: string;
  declared: string;
  paid: string;
  balance: string;
  status: string;
}> {
  const obMap = new Map(dataset.obligations.map((o) => [o.id, o]));
  const authMap = new Map(dataset.authorities.map((a) => [a.id, a]));
  const periodMap = new Map(dataset.periods.map((p) => [p.id, p]));

  let filtered = [...dataset.obligationPeriods];
  if (dataset.reportType === 'impayes') {
    filtered = filtered.filter((op) => Number(op.remainingBalance) > 0);
  } else if (dataset.reportType === 'retards') {
    filtered = filtered.filter((op) => op.status === 'en_retard');
  } else if (dataset.reportType === 'paiements') {
    filtered = filtered.filter((op) => Number(op.paidAmount) > 0);
  }

  return filtered.map((op) => {
    const ob = obMap.get(op.obligationId);
    const auth = ob ? authMap.get(ob.authorityId) : undefined;
    const period = periodMap.get(op.periodId);

    return {
      code: ob?.code ?? op.obligationId,
      obligation: ob?.name ?? 'Obligation',
      authority: auth?.shortName ?? 'Administration',
      period: period?.label ?? op.periodId,
      dueDate: op.dueDate,
      currency: op.currency,
      calculated: formatMoney(op.calculatedAmount, op.currency),
      declared: formatMoney(op.declaredAmount, op.currency),
      paid: formatMoney(op.paidAmount, op.currency),
      balance: formatMoney(op.remainingBalance, op.currency),
      status: op.status,
    };
  });
}

export function generateReportPDF(dataset: ReportDataset): Uint8Array {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const rows = buildReportRows(dataset);

  const calcTotals = sumSeparatedByCurrency(
    dataset.obligationPeriods.map((op) => ({ amount: op.calculatedAmount, currency: op.currency })),
  );
  const paidTotals = sumSeparatedByCurrency(
    dataset.obligationPeriods.map((op) => ({ amount: op.paidAmount, currency: op.currency })),
  );
  const balanceTotals = sumSeparatedByCurrency(
    dataset.obligationPeriods.map((op) => ({ amount: op.remainingBalance, currency: op.currency })),
  );

  doc.setFillColor(11, 25, 44); // Bleu nuit
  doc.rect(0, 0, 842, 78, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text('ÉCHÉANCE PRO RDC — Rapport Fiscal et Social', 40, 32);
  doc.setFontSize(10);
  doc.text(`${dataset.company.name} · NIF: ${dataset.company.nif} · RCCM: ${dataset.company.rccm}`, 40, 50);
  doc.text(`${dataset.title} · Période: ${dataset.periodLabel}`, 40, 65);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9);
  doc.text(
    `Synthèse CDF (FC) — Calculé: ${formatMoney(calcTotals.CDF, 'CDF')} | Payé: ${formatMoney(paidTotals.CDF, 'CDF')} | Solde restant: ${formatMoney(balanceTotals.CDF, 'CDF')}`,
    40,
    100,
  );
  doc.text(
    `Synthèse USD ($)   — Calculé: ${formatMoney(calcTotals.USD, 'USD')} | Payé: ${formatMoney(paidTotals.USD, 'USD')} | Solde restant: ${formatMoney(balanceTotals.USD, 'USD')}`,
    40,
    115,
  );

  autoTable(doc, {
    startY: 132,
    head: [
      ['Code', 'Obligation', 'Admin.', 'Période', 'Échéance', 'Dev.', 'Calculé', 'Déclaré', 'Payé', 'Solde', 'Statut'],
    ],
    body: rows.map((r) => [
      r.code,
      r.obligation,
      r.authority,
      r.period,
      r.dueDate,
      r.currency,
      r.calculated,
      r.declared,
      r.paid,
      r.balance,
      r.status,
    ]),
    styles: { fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [29, 78, 216], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 500;
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Généré le ${dataset.generatedAt} par ${dataset.generatedBy} — Totaux CDF et USD présentés séparément conformément aux normes comptables.`,
    40,
    Math.min(560, finalY + 24),
  );

  return new Uint8Array(doc.output('arraybuffer'));
}

export function generateReportExcel(dataset: ReportDataset): Uint8Array {
  const rows = buildReportRows(dataset);
  const calcTotals = sumSeparatedByCurrency(
    dataset.obligationPeriods.map((op) => ({ amount: op.calculatedAmount, currency: op.currency })),
  );
  const paidTotals = sumSeparatedByCurrency(
    dataset.obligationPeriods.map((op) => ({ amount: op.paidAmount, currency: op.currency })),
  );
  const balanceTotals = sumSeparatedByCurrency(
    dataset.obligationPeriods.map((op) => ({ amount: op.remainingBalance, currency: op.currency })),
  );

  const wb = XLSX.utils.book_new();

  const summarySheet = XLSX.utils.aoa_to_sheet([
    ['ÉCHÉANCE PRO RDC — Synthèse Fiscale & Sociale'],
    ['Entreprise', dataset.company.name],
    ['NIF', dataset.company.nif],
    ['RCCM', dataset.company.rccm],
    ['Rapport', dataset.title],
    ['Période', dataset.periodLabel],
    ['Généré le', dataset.generatedAt],
    ['Généré par', dataset.generatedBy],
    [],
    ['Devise', 'Total Calculé', 'Total Payé', 'Solde Restant'],
    ['CDF (FC)', Number(calcTotals.CDF), Number(paidTotals.CDF), Number(balanceTotals.CDF)],
    ['USD ($)', Number(calcTotals.USD), Number(paidTotals.USD), Number(balanceTotals.USD)],
  ]);
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Synthèse');

  const detailSheet = XLSX.utils.json_to_sheet(
    rows.map((r) => ({
      Code: r.code,
      Obligation: r.obligation,
      Administration: r.authority,
      Période: r.period,
      Échéance: r.dueDate,
      Devise: r.currency,
      Calculé: r.calculated,
      Déclaré: r.declared,
      Payé: r.paid,
      Solde: r.balance,
      Statut: r.status,
    })),
  );
  XLSX.utils.book_append_sheet(wb, detailSheet, 'Obligations');

  const paymentSheet = XLSX.utils.json_to_sheet(
    dataset.payments.map((p) => ({
      Date: p.paymentDate,
      Banque: p.bankName,
      Référence: p.referenceNumber,
      Montant: Number(p.amount),
      Devise: p.currency,
      Taux_Change: Number(p.exchangeRateUsed),
      Montant_Converti: Number(p.convertedAmountPrimary),
      Mode: p.paymentMode,
    })),
  );
  XLSX.utils.book_append_sheet(wb, paymentSheet, 'Paiements');

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(out);
}
