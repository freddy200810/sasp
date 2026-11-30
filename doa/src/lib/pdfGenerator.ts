import { jsPDF } from 'jspdf';
import type {
  CustomFieldDef,
  Informant,
  InvestigationCase,
  PdfTemplateConfig,
  Seizure,
  SiteConfig,
  WantedNotice,
} from '../types.ts';
import { formatDateShort, formatDateTime, resolveAssetUrl } from './api.ts';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [11, 25, 44];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

async function loadImageAsPngDataUrl(url: string): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (!url) return null;
  const resolved = resolveAssetUrl(url);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const maxSide = 700;
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        canvas.width = Math.max(1, Math.round((img.naturalWidth || 200) * scale));
        canvas.height = Math.max(1, Math.round((img.naturalHeight || 200) * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve({ dataUrl: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = resolved;
  });
}

function isSectionEnabled(template: PdfTemplateConfig, key: string): boolean {
  const found = template.sections.find((s) => s.key === key);
  return found ? found.enabled : true;
}

function getSectionTitle(template: PdfTemplateConfig, key: string, fallback: string): string {
  return template.sections.find((s) => s.key === key)?.label || fallback;
}

class DoaPdfBuilder {
  public doc: jsPDF;
  public y = 20;
  public pageWidth: number;
  public pageHeight: number;
  public margin = 15;
  public contentWidth: number;
  public accentRgb: [number, number, number];
  public template: PdfTemplateConfig;

  constructor(template: PdfTemplateConfig) {
    this.doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    this.pageWidth = this.doc.internal.pageSize.getWidth();
    this.pageHeight = this.doc.internal.pageSize.getHeight();
    this.contentWidth = this.pageWidth - this.margin * 2;
    this.accentRgb = hexToRgb(template.accentColor || '#0B192C');
    this.template = template;
  }

  public ensureSpace(neededMm: number) {
    if (this.y + neededMm > this.pageHeight - 20) {
      this.doc.addPage();
      this.y = 18;
    }
  }

  public async drawHeader(referenceCode: string) {
    const [r, g, b] = this.accentRgb;
    this.doc.setFillColor(r, g, b);
    this.doc.rect(0, 0, this.pageWidth, 34, 'F');

    const logo = await loadImageAsPngDataUrl(this.template.logoUrl);
    if (logo) {
      try {
        this.doc.setFillColor(255, 255, 255);
        this.doc.circle(21, 17, 9.5, 'F');
        this.doc.addImage(logo.dataUrl, 'PNG', 12.5, 8.5, 17, 17);
      } catch {
        // ignore logo draw error
      }
    }

    const textStartX = logo ? 35 : this.margin;
    this.doc.setTextColor(210, 224, 242);
    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(8);
    this.doc.text(this.template.agencyLine || 'SAN ANDREAS STATE POLICE — DOA', textStartX, 11);

    this.doc.setTextColor(255, 255, 255);
    this.doc.setFontSize(14);
    this.doc.text(this.template.documentTitle || 'RAPPORT OFFICIEL DOA', textStartX, 19);

    this.doc.setTextColor(220, 230, 245);
    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(8.5);
    this.doc.text(this.template.headerSubtitle || '', textStartX, 25.5);

    if (this.template.classificationBadge) {
      const badgeText = this.template.classificationBadge.toUpperCase();
      this.doc.setFont('helvetica', 'bold');
      this.doc.setFontSize(7.5);
      const badgeW = Math.min(54, this.doc.getTextWidth(badgeText) + 8);
      this.doc.setFillColor(255, 255, 255);
      this.doc.roundedRect(this.pageWidth - this.margin - badgeW, 7.5, badgeW, 6.5, 1.5, 1.5, 'F');
      this.doc.setTextColor(r, g, b);
      this.doc.text(badgeText, this.pageWidth - this.margin - badgeW / 2, 12, { align: 'center' });
    }

    this.doc.setTextColor(255, 255, 255);
    this.doc.setFont('courier', 'bold');
    this.doc.setFontSize(9);
    this.doc.text(`RÉF : ${referenceCode}`, this.pageWidth - this.margin, 25.5, { align: 'right' });

    this.y = 42;

    if (this.template.introText) {
      this.doc.setFillColor(248, 250, 252);
      this.doc.setDrawColor(226, 232, 240);
      const lines = this.doc.splitTextToSize(this.template.introText, this.contentWidth - 8);
      const boxH = lines.length * 4.5 + 6;
      this.doc.roundedRect(this.margin, this.y, this.contentWidth, boxH, 1.5, 1.5, 'FD');
      this.doc.setTextColor(71, 85, 105);
      this.doc.setFont('helvetica', 'italic');
      this.doc.setFontSize(8.5);
      this.doc.text(lines, this.margin + 4, this.y + 5);
      this.y += boxH + 6;
    }
  }

  public drawSectionTitle(title: string) {
    this.ensureSpace(14);
    const [r, g, b] = this.accentRgb;
    this.doc.setFillColor(241, 245, 249);
    this.doc.rect(this.margin, this.y, this.contentWidth, 7.5, 'F');
    this.doc.setFillColor(r, g, b);
    this.doc.rect(this.margin, this.y, 2.2, 7.5, 'F');
    this.doc.setTextColor(15, 23, 42);
    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(10);
    this.doc.text(title, this.margin + 5.5, this.y + 5.2);
    this.y += 11;
  }

  public drawKeyValueGrid(pairs: Array<{ label: string; value: string }>) {
    const colW = (this.contentWidth - 6) / 2;
    for (let i = 0; i < pairs.length; i += 2) {
      const left = pairs[i]!;
      const right = pairs[i + 1];
      const leftLines = this.doc.splitTextToSize(left.value || '—', colW - 4);
      const rightLines = right ? this.doc.splitTextToSize(right.value || '—', colW - 4) : [];
      const maxLines = Math.max(leftLines.length, rightLines.length, 1);
      const rowH = maxLines * 4.4 + 7;
      this.ensureSpace(rowH + 2);

      const drawCell = (x: number, item: { label: string; value: string }, lines: string[]) => {
        this.doc.setDrawColor(226, 232, 240);
        this.doc.setFillColor(255, 255, 255);
        this.doc.roundedRect(x, this.y, colW, rowH, 1.2, 1.2, 'FD');
        this.doc.setTextColor(100, 116, 139);
        this.doc.setFont('helvetica', 'bold');
        this.doc.setFontSize(7.5);
        this.doc.text(item.label.toUpperCase(), x + 3, this.y + 4.2);
        this.doc.setTextColor(15, 23, 42);
        this.doc.setFont('helvetica', 'normal');
        this.doc.setFontSize(9);
        this.doc.text(lines, x + 3, this.y + 8.8);
      };

      drawCell(this.margin, left, leftLines);
      if (right) drawCell(this.margin + colW + 6, right, rightLines);
      this.y += rowH + 3;
    }
  }

  public drawParagraphBlock(label: string, content: string) {
    const text = content?.trim() ? content : 'Aucune information consignée.';
    const lines = this.doc.splitTextToSize(text, this.contentWidth - 6);
    const boxH = lines.length * 4.5 + 9;
    this.ensureSpace(Math.min(boxH + 4, 60));

    this.doc.setTextColor(71, 85, 105);
    this.doc.setFont('helvetica', 'bold');
    this.doc.setFontSize(8);
    this.doc.text(label.toUpperCase(), this.margin, this.y + 3);
    this.y += 5;

    this.doc.setTextColor(30, 41, 59);
    this.doc.setFont('helvetica', 'normal');
    this.doc.setFontSize(9);
    for (const line of lines) {
      this.ensureSpace(6);
      this.doc.text(line, this.margin + 2, this.y + 3.5);
      this.y += 4.6;
    }
    this.y += 4;
  }

  public drawCustomFields(customValues: Record<string, unknown>, fieldDefs: CustomFieldDef[]) {
    if (!this.template.showCustomFields) return;
    const extraFields = fieldDefs.filter((f) => !f.isSystem && f.visible);
    if (extraFields.length === 0) return;

    const pairs = extraFields.map((f) => ({
      label: f.label,
      value: customValues && customValues[f.key] !== undefined ? String(customValues[f.key] || '—') : '—',
    }));
    this.drawSectionTitle('Champs personnalisés DOA');
    this.drawKeyValueGrid(pairs);
  }

  public async drawPhotos(photoUrls: string[]) {
    if (!this.template.showPhotos || photoUrls.length === 0) return;
    this.drawSectionTitle('Photographies & Pièces visuelles');
    const imgW = 56;
    const imgH = 38;
    let x = this.margin;
    this.ensureSpace(imgH + 6);
    for (const url of photoUrls.slice(0, 6)) {
      const loaded = await loadImageAsPngDataUrl(url);
      if (!loaded) continue;
      if (x + imgW > this.pageWidth - this.margin + 1) {
        x = this.margin;
        this.y += imgH + 4;
        this.ensureSpace(imgH + 6);
      }
      this.doc.setDrawColor(203, 213, 225);
      this.doc.rect(x, this.y, imgW, imgH);
      try {
        this.doc.addImage(loaded.dataUrl, 'PNG', x + 0.5, this.y + 0.5, imgW - 1, imgH - 1);
      } catch {
        // ignore image render issue
      }
      x += imgW + 5;
    }
    this.y += imgH + 6;
  }

  public finalizeFooters() {
    const pageCount = this.doc.getNumberOfPages();
    const stamp = formatDateTime(new Date().toISOString());
    for (let p = 1; p <= pageCount; p += 1) {
      this.doc.setPage(p);
      this.doc.setDrawColor(226, 232, 240);
      this.doc.line(this.margin, this.pageHeight - 14, this.pageWidth - this.margin, this.pageHeight - 14);
      this.doc.setTextColor(100, 116, 139);
      this.doc.setFont('helvetica', 'normal');
      this.doc.setFontSize(7.5);
      this.doc.text(this.template.footerText || 'SASP DOA · Document officiel', this.margin, this.pageHeight - 9);
      this.doc.text(`Généré le ${stamp} · Page ${p}/${pageCount}`, this.pageWidth - this.margin, this.pageHeight - 9, {
        align: 'right',
      });
    }
  }
}

export async function generateInformantPdf(
  informant: Informant,
  config: SiteConfig,
  mode: 'download' | 'blobUrl' = 'download'
): Promise<string> {
  const tpl = config.pdfTemplates.informant;
  const builder = new DoaPdfBuilder(tpl);
  await builder.drawHeader(`IND-${informant.id} · ${informant.code_name}`);

  if (isSectionEnabled(tpl, 'identity')) {
    builder.drawSectionTitle(getSectionTitle(tpl, 'identity', '1. Identification & Rattachement'));
    builder.drawKeyValueGrid([
      { label: 'Nom de code', value: informant.code_name },
      { label: 'Identité', value: informant.full_name },
      { label: 'Catégorie', value: informant.category },
      { label: 'Coordonnées', value: informant.contact_info || 'Non renseigné' },
      { label: 'Groupe / Organisation', value: informant.organization || 'Indépendant' },
      { label: 'Fonction ou rôle', value: informant.role_in_org || 'Non renseigné' },
    ]);
  }

  if (isSectionEnabled(tpl, 'reliability')) {
    builder.drawSectionTitle(getSectionTitle(tpl, 'reliability', '2. Référent, Fiabilité & Statut'));
    builder.drawKeyValueGrid([
      { label: 'Agent référent DOA', value: informant.referent_agent },
      { label: 'Fiabilité évaluée', value: `${informant.reliability} / 5` },
      { label: 'Statut actuel', value: informant.status },
      { label: 'Dernière mise à jour', value: formatDateTime(informant.updated_at) },
    ]);
  }

  if (isSectionEnabled(tpl, 'intel')) {
    builder.drawSectionTitle(getSectionTitle(tpl, 'intel', '3. Informations communiquées'));
    builder.drawParagraphBlock('Synthèse des renseignements', informant.intel_summary);
  }

  if (isSectionEnabled(tpl, 'compensation')) {
    builder.drawSectionTitle(getSectionTitle(tpl, 'compensation', '4. Rémunération / Arrangement & Observations'));
    builder.drawParagraphBlock('Rémunération ou arrangement', informant.compensation);
    builder.drawParagraphBlock('Observations & sécurité', informant.observations);
  }

  builder.drawCustomFields(informant.custom_fields, config.forms.informant.fields);
  if (informant.photo_url) {
    await builder.drawPhotos([informant.photo_url]);
  }

  builder.finalizeFooters();
  const safeName = `DOA_Indicateur_${informant.code_name.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  if (mode === 'download') {
    builder.doc.save(safeName);
    return safeName;
  }
  return String(builder.doc.output('bloburl'));
}

export async function generateWantedPdf(
  wanted: WantedNotice,
  config: SiteConfig,
  mode: 'download' | 'blobUrl' = 'download'
): Promise<string> {
  const tpl = config.pdfTemplates.wanted;
  const builder = new DoaPdfBuilder(tpl);
  await builder.drawHeader(wanted.notice_number);

  if (isSectionEnabled(tpl, 'suspect')) {
    builder.drawSectionTitle(getSectionTitle(tpl, 'suspect', '1. Identité & Signalement du suspect'));
    builder.drawKeyValueGrid([
      { label: 'Numéro d’avis', value: wanted.notice_number },
      { label: 'Identité du suspect', value: wanted.suspect_name },
      { label: 'Niveau de dangerosité', value: wanted.danger_level },
      { label: 'Statut de la recherche', value: wanted.status },
    ]);
    builder.drawParagraphBlock('Description physique', wanted.physical_description);
  }

  if (isSectionEnabled(tpl, 'offenses')) {
    builder.drawSectionTitle(getSectionTitle(tpl, 'offenses', '2. Motif de recherche & Infractions reprochées'));
    builder.drawParagraphBlock('Motif principal', wanted.search_reason);
    builder.drawParagraphBlock('Infractions reprochées', wanted.offenses);
  }

  if (isSectionEnabled(tpl, 'tracking')) {
    builder.drawSectionTitle(getSectionTitle(tpl, 'tracking', '3. Localisation, Véhicule & Suivi'));
    builder.drawKeyValueGrid([
      { label: 'Dernière localisation connue', value: wanted.last_known_location || 'Inconnue' },
      { label: 'Véhicule éventuel', value: wanted.vehicle_info || 'Aucun véhicule identifié' },
      { label: 'Agent responsable', value: wanted.responsible_agent },
      { label: 'Date de mise à jour', value: formatDateTime(wanted.updated_at) },
    ]);
  }

  builder.drawCustomFields(wanted.custom_fields, config.forms.wanted.fields);
  if (wanted.photo_url) {
    await builder.drawPhotos([wanted.photo_url]);
  }

  builder.finalizeFooters();
  const safeName = `DOA_AvisRecherche_${wanted.notice_number.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  if (mode === 'download') {
    builder.doc.save(safeName);
    return safeName;
  }
  return String(builder.doc.output('bloburl'));
}

export async function generateSeizurePdf(
  seizure: Seizure,
  config: SiteConfig,
  mode: 'download' | 'blobUrl' = 'download'
): Promise<string> {
  const tpl = config.pdfTemplates.seizure;
  const builder = new DoaPdfBuilder(tpl);
  await builder.drawHeader(seizure.file_number);

  if (isSectionEnabled(tpl, 'context')) {
    builder.drawSectionTitle(getSectionTitle(tpl, 'context', '1. Contexte & Intervenants'));
    builder.drawKeyValueGrid([
      { label: 'Numéro de dossier', value: seizure.file_number },
      { label: 'Date de la saisie', value: formatDateShort(seizure.seizure_date) },
      { label: 'Agent responsable', value: seizure.responsible_agent },
      { label: 'Agents participants', value: seizure.participating_agents || 'Aucun autre agent' },
      { label: 'Lieu de saisie', value: seizure.location },
      { label: 'Personne / Organisation concernée', value: seizure.concerned_entity },
      { label: 'Nature de la saisie', value: seizure.nature },
      { label: 'Dossier associé', value: seizure.associated_case_ref || 'Aucun dossier lié' },
    ]);
  }

  if (isSectionEnabled(tpl, 'items')) {
    builder.drawSectionTitle(getSectionTitle(tpl, 'items', '2. Détail des éléments saisis et quantités'));
    builder.ensureSpace(14);
    builder.doc.setFillColor(11, 25, 44);
    builder.doc.rect(builder.margin, builder.y, builder.contentWidth, 7, 'F');
    builder.doc.setTextColor(255, 255, 255);
    builder.doc.setFont('helvetica', 'bold');
    builder.doc.setFontSize(8.5);
    builder.doc.text('Élément saisi', builder.margin + 3, builder.y + 4.8);
    builder.doc.text('Quantité / Unité', builder.margin + 95, builder.y + 4.8);
    builder.doc.text('Précisions', builder.margin + 135, builder.y + 4.8);
    builder.y += 7;

    seizure.items.forEach((item, idx) => {
      builder.ensureSpace(8);
      if (idx % 2 === 0) {
        builder.doc.setFillColor(248, 250, 252);
        builder.doc.rect(builder.margin, builder.y, builder.contentWidth, 7, 'F');
      }
      builder.doc.setDrawColor(226, 232, 240);
      builder.doc.rect(builder.margin, builder.y, builder.contentWidth, 7);
      builder.doc.setTextColor(15, 23, 42);
      builder.doc.setFont('helvetica', 'normal');
      builder.doc.setFontSize(8.5);
      builder.doc.text((item.name || '').slice(0, 48), builder.margin + 3, builder.y + 4.8);
      builder.doc.setFont('courier', 'bold');
      builder.doc.text(`${item.quantity || '0'} ${item.unit || ''}`.trim(), builder.margin + 95, builder.y + 4.8);
      builder.doc.setFont('helvetica', 'normal');
      builder.doc.text((item.notes || '—').slice(0, 26), builder.margin + 135, builder.y + 4.8);
      builder.y += 7;
    });
    builder.y += 4;
  }

  if (isSectionEnabled(tpl, 'observations')) {
    builder.drawSectionTitle(getSectionTitle(tpl, 'observations', '3. Observations & Dossier associé'));
    builder.drawParagraphBlock('Observations & chaîne de scellés', seizure.observations);
  }

  builder.drawCustomFields(seizure.custom_fields, config.forms.seizure.fields);
  await builder.drawPhotos(seizure.photos || []);

  builder.finalizeFooters();
  const safeName = `DOA_Saisie_${seizure.file_number.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  if (mode === 'download') {
    builder.doc.save(safeName);
    return safeName;
  }
  return String(builder.doc.output('bloburl'));
}

export async function generateCasePdf(
  invCase: InvestigationCase,
  config: SiteConfig,
  linkedData: {
    informants: Informant[];
    seizures: Seizure[];
    wanted: WantedNotice[];
  },
  mode: 'download' | 'blobUrl' = 'download'
): Promise<string> {
  const tpl = config.pdfTemplates.case;
  const builder = new DoaPdfBuilder(tpl);
  await builder.drawHeader(invCase.case_number);

  if (isSectionEnabled(tpl, 'overview')) {
    builder.drawSectionTitle(getSectionTitle(tpl, 'overview', '1. Identification & Cibles de l’enquête'));
    builder.drawKeyValueGrid([
      { label: 'Numéro de dossier', value: invCase.case_number },
      { label: 'Intitulé', value: invCase.title },
      { label: 'Date d’ouverture', value: formatDateShort(invCase.opened_date) },
      { label: 'Statut / Confidentialité', value: `${invCase.status} · ${invCase.confidentiality_level}` },
      { label: 'Agent responsable', value: invCase.responsible_agent },
      { label: 'Agents participants', value: invCase.participating_agents || 'Aucun' },
      { label: 'Personnes concernées', value: invCase.concerned_persons || 'Non précisé' },
      { label: 'Organisations concernées', value: invCase.concerned_organizations || 'Non précisé' },
    ]);
  }

  if (isSectionEnabled(tpl, 'summary')) {
    builder.drawSectionTitle(getSectionTitle(tpl, 'summary', '2. Résumé & Informations recueillies'));
    builder.drawParagraphBlock('Résumé de l’enquête', invCase.summary);
    builder.drawParagraphBlock('Informations et renseignements recueillis', invCase.gathered_intel);
  }

  if (isSectionEnabled(tpl, 'timeline') && invCase.timeline.length > 0) {
    builder.drawSectionTitle(getSectionTitle(tpl, 'timeline', '3. Chronologie des faits'));
    for (const ev of invCase.timeline) {
      builder.drawParagraphBlock(`${ev.date || 'Date N/C'} — ${ev.title}`, ev.description);
    }
  }

  if (isSectionEnabled(tpl, 'reports') && invCase.reports.length > 0) {
    builder.drawSectionTitle(getSectionTitle(tpl, 'reports', '4. Comptes rendus d’enquête'));
    for (const rep of invCase.reports) {
      builder.drawParagraphBlock(`${rep.date || ''} · ${rep.title} (par ${rep.author || 'Agent DOA'})`, rep.content);
    }
  }

  if (isSectionEnabled(tpl, 'links')) {
    const linkedInf = linkedData.informants.filter((i) => invCase.linked_informant_ids.includes(i.id));
    const linkedSz = linkedData.seizures.filter((s) => invCase.linked_seizure_ids.includes(s.id));
    const linkedWn = linkedData.wanted.filter((w) => invCase.linked_wanted_ids.includes(w.id));
    if (linkedInf.length > 0 || linkedSz.length > 0 || linkedWn.length > 0) {
      builder.drawSectionTitle(getSectionTitle(tpl, 'links', '5. Indicateurs, Saisies & Avis associés'));
      builder.drawKeyValueGrid([
        {
          label: 'Indicateurs associés',
          value: linkedInf.map((i) => `${i.code_name} (${i.full_name})`).join(', ') || 'Aucun',
        },
        {
          label: 'Saisies associées',
          value: linkedSz.map((s) => `${s.file_number} (${s.nature})`).join(', ') || 'Aucune',
        },
        {
          label: 'Avis de recherche associés',
          value: linkedWn.map((w) => `${w.notice_number} — ${w.suspect_name}`).join(', ') || 'Aucun',
        },
        {
          label: 'Documents joints',
          value: invCase.documents.map((d) => `${d.title}: ${d.url}`).join('\n') || 'Aucun',
        },
      ]);
    }
  }

  if (isSectionEnabled(tpl, 'conclusion')) {
    builder.drawSectionTitle(getSectionTitle(tpl, 'conclusion', '6. Conclusion du dossier'));
    builder.drawParagraphBlock('Conclusion', invCase.conclusion || 'Enquête en cours.');
  }

  builder.drawCustomFields(invCase.custom_fields, config.forms.case.fields);
  await builder.drawPhotos(invCase.photos || []);

  builder.finalizeFooters();
  const safeName = `DOA_Dossier_${invCase.case_number.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  if (mode === 'download') {
    builder.doc.save(safeName);
    return safeName;
  }
  return String(builder.doc.output('bloburl'));
}
