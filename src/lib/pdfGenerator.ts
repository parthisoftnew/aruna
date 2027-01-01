import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import type { Customer, Invoice, Payment, SellerSettings } from '../types/domain';
import { formatDateIN } from './dates';
import { fromPaise } from './money';

function formatPdfINR(paise: number, showDecimals = false): string {
  const num = fromPaise(paise);
  const dec = showDecimals || paise % 100 !== 0 ? 2 : 0;
  return `Rs. ${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  }).format(num)}`;
}

export function buildInvoicePdfDoc(invoice: Invoice, settings: SellerSettings): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  let y = 14;

  // Seller Header
  if (settings.logoDataUrl && settings.logoDataUrl.startsWith('data:image/')) {
    try {
      doc.addImage(settings.logoDataUrl, 'PNG', margin, y, 22, 14);
    } catch {
      // ignore invalid logo image
    }
  }

  const headerX = settings.logoDataUrl ? margin + 26 : margin;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(settings.companyName || 'ARUNA ENTERPRISES', headerX, y + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(settings.address || '', headerX, y + 10);
  doc.text(
    `GSTIN: ${settings.gstin || '-'}   |   PAN: ${settings.pan || '-'}   |   State Code: ${settings.stateCode || '33'}`,
    headerX,
    y + 14.5
  );

  const docTitle =
    invoice.docType === 'CREDIT_NOTE'
      ? 'CREDIT NOTE'
      : invoice.docType === 'DEBIT_NOTE'
        ? 'DEBIT NOTE'
        : 'INVOICE';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(docTitle, pageWidth - margin, y + 6, { align: 'right' });

  y += 20;
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, pageWidth - margin, y);
  y += 6;

  // Customer Billing Block (left) & Invoice Meta (right)
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(100, 116, 139);
  doc.text('BILLING ADDRESS', margin, y);
  doc.text('INVOICE DETAILS', pageWidth / 2 + 8, y);
  y += 5;

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text(invoice.customerSnapshot.name, margin, y);

  const addrLines = doc.splitTextToSize(invoice.customerSnapshot.billingAddress || '-', 84);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(addrLines, margin, y + 4.5);

  const afterAddrY = y + 4.5 + addrLines.length * 4;
  doc.text(`PAN: ${invoice.customerSnapshot.pan || '-'}`, margin, afterAddrY + 1);
  doc.text(
    `GSTIN: ${invoice.customerSnapshot.gstin || '-'}   |   State Code: ${invoice.customerSnapshot.stateCode || '-'}`,
    margin,
    afterAddrY + 5.5
  );

  // Right Meta Table
  const metaX = pageWidth / 2 + 8;
  const valX = pageWidth - margin;
  const metaRows: Array<[string, string]> = [
    ['Invoice No:', invoice.invoiceNo],
    ['Invoice Date:', formatDateIN(invoice.invoiceDate)],
    ['Due Date:', formatDateIN(invoice.dueDate)],
    ['Billing Period:', `${formatDateIN(invoice.periodStart)} to ${formatDateIN(invoice.periodEnd)}`],
    ['RCM:', invoice.rcm ? 'YES' : 'NO'],
  ];
  if (invoice.parentInvoiceNo) {
    metaRows.push(['Ref. Invoice:', invoice.parentInvoiceNo]);
  }
  let my = y;
  for (const [label, val] of metaRows) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(label, metaX, my);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(val, valX, my, { align: 'right' });
    my += 5;
  }

  y = Math.max(afterAddrY + 11, my + 4);

  // Page 1 Route Summary Table
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['Date Range', 'Destination / Route', 'Shipments', 'Weight (kg)', 'Chargeable Amount']],
    body: invoice.routeSummaries.map((r) => [
      `${formatDateIN(r.dateRangeStart)} to ${formatDateIN(r.dateRangeEnd)}`,
      r.routeCode,
      String(r.shipmentCount),
      r.totalWeightKg.toFixed(2),
      formatPdfINR(r.amountPaise),
    ]),
    styles: { fontSize: 8.5, cellPadding: 3, textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 30) + 6;

  // Totals Breakdown
  const summaryRows: Array<[string, string]> = [
    ['Total Invoice Amount', formatPdfINR(invoice.subtotalPaise, true)],
  ];
  if (invoice.rcm) {
    summaryRows.push(['CGST', '-']);
    summaryRows.push(['SGST', '-']);
    summaryRows.push(['IGST', '-']);
  } else {
    summaryRows.push([
      `CGST (${invoice.cgstPaise > 0 ? `${invoice.gstRatePct / 2}%` : '0%'})`,
      invoice.cgstPaise > 0 ? formatPdfINR(invoice.cgstPaise, true) : '-',
    ]);
    summaryRows.push([
      `SGST (${invoice.sgstPaise > 0 ? `${invoice.gstRatePct / 2}%` : '0%'})`,
      invoice.sgstPaise > 0 ? formatPdfINR(invoice.sgstPaise, true) : '-',
    ]);
    summaryRows.push([
      `IGST (${invoice.igstPaise > 0 ? `${invoice.gstRatePct}%` : '0%'})`,
      invoice.igstPaise > 0 ? formatPdfINR(invoice.igstPaise, true) : '-',
    ]);
  }
  if (invoice.roundOffPaise !== 0) {
    const sign = invoice.roundOffPaise > 0 ? '+' : '';
    summaryRows.push(['Round Off', `${sign}${formatPdfINR(invoice.roundOffPaise, true)}`]);
  }
  summaryRows.push(['Grand Total', formatPdfINR(invoice.grandTotalPaise)]);

  autoTable(doc, {
    startY: y,
    margin: { left: pageWidth / 2 - 5, right: margin },
    body: summaryRows,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [15, 23, 42] },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252] },
      1: { halign: 'right', fontStyle: 'bold' },
    },
    didParseCell: (data) => {
      if (data.row.index === summaryRows.length - 1) {
        data.cell.styles.fillColor = [15, 23, 42];
        data.cell.styles.textColor = [255, 255, 255];
      }
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 40) + 7;

  // RCM declaration & Amount in Words
  if (invoice.rcm) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Declaration: GST payable under reverse charge by recipient.', margin, y);
    y += 6;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Amount in Words:', margin, y);
  doc.setFont('helvetica', 'normal');
  const wordsLines = doc.splitTextToSize(invoice.amountInWords, pageWidth - margin * 2 - 32);
  doc.text(wordsLines, margin + 30, y);
  y += wordsLines.length * 4.5 + 6;

  // Bank Details & Signatures
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, y, 108, 28);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('BANK DETAILS FOR NEFT / RTGS', margin + 3, y + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Bank Name: ${settings.bankName}`, margin + 3, y + 10.5);
  doc.text(`Account No: ${settings.accountNo}`, margin + 3, y + 15);
  doc.text(`Branch: ${settings.branch}`, margin + 3, y + 19.5);
  doc.text(`IFSC Code: ${settings.ifscCode}`, margin + 3, y + 24);

  // Receiver & Authorised Signatory boxes
  doc.rect(margin + 112, y, 70, 28);
  if (settings.signatureDataUrl && settings.signatureDataUrl.startsWith('data:image/')) {
    try {
      doc.addImage(settings.signatureDataUrl, 'PNG', margin + 125, y + 5, 35, 12);
    } catch {
      // ignore invalid image
    }
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(`For ${settings.companyName}`, margin + 147, y + 5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.text('Receiver Signature / Authorised Signatory', margin + 147, y + 24, { align: 'center' });

  y += 34;
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(settings.footerNote || '', margin, y);

  // Page 2+: Annexure
  if (invoice.lines.length > 0) {
    doc.addPage();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(`ANNEXURE — ${invoice.invoiceNo}`, margin, 15);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `${invoice.customerSnapshot.name}  |  Period: ${formatDateIN(invoice.periodStart)} to ${formatDateIN(invoice.periodEnd)}`,
      margin,
      20
    );

    autoTable(doc, {
      startY: 24,
      margin: { left: margin, right: margin },
      showHead: 'everyPage',
      head: [['Date', 'AWB No', 'Destination', 'No. of Pieces', 'Weight (kg)', 'Rate (Rs./kg)', 'Chargeable Amount']],
      body: invoice.lines.map((l) => [
        formatDateIN(l.date),
        l.awbNo,
        l.routeCode,
        String(l.pieces),
        l.weightKg.toFixed(2),
        fromPaise(l.ratePerKgPaise).toFixed(2),
        `${formatPdfINR(l.chargeableAmountPaise)}${l.minChargeApplied ? ' (Min)' : ''}`,
      ]),
      styles: { fontSize: 8, cellPadding: 2.2, textColor: [15, 23, 42] },
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: {
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right' },
        6: { halign: 'right' },
      },
    });
  }

  // Watermarks & Page x of y
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    if (invoice.status === 'Draft' || invoice.status === 'Cancelled') {
      doc.saveGraphicsState();
      doc.setTextColor(220, 38, 38);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(48);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      doc.setGState(new (doc as any).GState({ opacity: 0.14 }));
      doc.text(invoice.status.toUpperCase(), pageWidth / 2, 155, {
        align: 'center',
        angle: 35,
      });
      doc.restoreGraphicsState();
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Page ${p} of ${totalPages}`,
      pageWidth - margin,
      doc.internal.pageSize.getHeight() - 8,
      { align: 'right' }
    );
  }

  return doc;
}

export function downloadInvoicePdf(invoice: Invoice, settings: SellerSettings) {
  const doc = buildInvoicePdfDoc(invoice, settings);
  const safeNo = (invoice.invoiceNo || invoice.id).replace(/[/\\?%*:|"<>]/g, '_');
  doc.save(`${safeNo}.pdf`);
}

export async function downloadMonthlyInvoicesZip(
  invoices: Invoice[],
  settings: SellerSettings,
  zipFileName: string
) {
  const zip = new JSZip();
  for (const inv of invoices) {
    const doc = buildInvoicePdfDoc(inv, settings);
    const blob = doc.output('arraybuffer');
    const safeNo = (inv.invoiceNo || inv.id).replace(/[/\\?%*:|"<>]/g, '_');
    zip.file(`${safeNo}.pdf`, blob);
  }
  const content = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(content);
  const a = document.createElement('a');
  a.href = url;
  a.download = zipFileName;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadCustomerStatementPdf(params: {
  customer: Customer;
  invoices: Invoice[];
  payments: Payment[];
  settings: SellerSettings;
}) {
  const { customer, invoices, payments, settings } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const margin = 14;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`${settings.companyName} — Customer Ledger Statement`, margin, 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Customer: ${customer.name}`, margin, 23);
  doc.text(`GSTIN: ${customer.gstin || '-'}  |  PAN: ${customer.pan || '-'}`, margin, 28);

  type LedgerRow = { date: string; ref: string; type: string; debit: number; credit: number };
  const entries: LedgerRow[] = [];

  for (const inv of invoices) {
    if (inv.status === 'Cancelled' || inv.status === 'Draft') continue;
    entries.push({
      date: inv.invoiceDate,
      ref: inv.invoiceNo,
      type: inv.docType === 'CREDIT_NOTE' ? 'Credit Note' : 'Invoice',
      debit: inv.docType === 'CREDIT_NOTE' ? 0 : inv.grandTotalPaise,
      credit: inv.docType === 'CREDIT_NOTE' ? inv.grandTotalPaise : 0,
    });
  }
  for (const pay of payments) {
    entries.push({
      date: pay.date,
      ref: pay.referenceNo || pay.mode,
      type: `Payment (${pay.mode})`,
      debit: 0,
      credit: pay.totalSettledPaise,
    });
  }

  entries.sort((a, b) => a.date.localeCompare(b.date));
  let running = 0;
  const body = entries.map((e) => {
    running += e.debit - e.credit;
    return [
      formatDateIN(e.date),
      e.ref,
      e.type,
      e.debit > 0 ? formatPdfINR(e.debit) : '-',
      e.credit > 0 ? formatPdfINR(e.credit) : '-',
      formatPdfINR(running),
    ];
  });

  autoTable(doc, {
    startY: 34,
    margin: { left: margin, right: margin },
    head: [['Date', 'Reference', 'Particulars', 'Debit', 'Credit', 'Balance']],
    body,
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [15, 23, 42] },
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right', fontStyle: 'bold' },
    },
  });

  doc.save(`${customer.shortCode || 'Customer'}_Ledger.pdf`);
}

export function exportReportTableXlsx(title: string, headers: string[], rows: (string | number)[][], fileName: string) {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([[title], [], headers, ...rows]);
  XLSX.utils.book_append_sheet(wb, ws, 'Report');
  XLSX.writeFile(wb, fileName);
}

export function exportReportTablePdf(title: string, headers: string[], rows: (string | number)[][], fileName: string) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(title, 14, 15);
  autoTable(doc, {
    startY: 20,
    head: [headers],
    body: rows.map((r) => r.map(String)),
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [15, 23, 42] },
  });
  doc.save(fileName);
}
