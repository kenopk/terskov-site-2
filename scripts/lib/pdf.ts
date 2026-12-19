/**
 * PDF-резюме из тех же файлов контента (ТЗ, раздел 8).
 * Шрифт (V3-3): Commissioner — статические TTF из npm @expo-google-fonts/commissioner (OFL-1.1,
 * с кириллицей); если пакета нет — assets/fonts/pdf/{Regular,Bold}.ttf|otf; иначе ВРЕМЕННО системный DejaVu Sans.
 */
import { createWriteStream, existsSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import type { Content } from '../../src/content/content.ts';
import type { Lang } from '../../src/content/schema.ts';
import { buildDictionaries, translator } from '../../src/render/dictionary.ts';

export interface PdfFonts { regular: string; bold: string; temporary: boolean }

export const SYSTEM_FONT_CANDIDATES: Array<[string, string]> = [
  ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'],
  ['/usr/share/fonts/TTF/DejaVuSans.ttf', '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf'],
  ['/usr/share/fonts/dejavu/DejaVuSans.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf'],
];

export function findPdfFonts(root: string, system = SYSTEM_FONT_CANDIDATES): PdfFonts {
  const pkg = join(root, 'node_modules/@expo-google-fonts/commissioner');
  const commissioner = { regular: join(pkg, '400Regular/Commissioner_400Regular.ttf'), bold: join(pkg, '600SemiBold/Commissioner_600SemiBold.ttf') };
  if (existsSync(commissioner.regular) && existsSync(commissioner.bold)) return { ...commissioner, temporary: false };
  for (const ext of ['ttf', 'otf']) {
    const regular = join(root, `assets/fonts/pdf/Regular.${ext}`);
    const bold = join(root, `assets/fonts/pdf/Bold.${ext}`);
    if (existsSync(regular) && existsSync(bold)) return { regular, bold, temporary: false };
  }
  for (const [regular, bold] of system) {
    if (existsSync(regular) && existsSync(bold)) return { regular, bold, temporary: true };
  }
  throw new Error(
    'PDF: не найден шрифт с кириллицей. Положите assets/fonts/pdf/Regular.ttf и Bold.ttf ' +
      'или установите DejaVu (apt-get install fonts-dejavu-core).',
  );
}

export function renderResumePdf(content: Content, lang: Lang, outFile: string, fonts: PdfFonts, siteUrl?: string): Promise<void> {
  const t = translator(buildDictionaries(content)[lang]);
  const { site, projects } = content;
  const doc = new PDFDocument({
    size: 'A4',
    margin: 56,
    lang,
    displayTitle: true,
    info: { Title: `${t('site.name')} — ${t('site.role')}`, Author: t('site.name') },
  });
  doc.registerFont('R', fonts.regular);
  doc.registerFont('B', fonts.bold);
  const done = new Promise<void>((resolve, reject) => {
    const stream = createWriteStream(outFile);
    stream.on('finish', resolve);
    stream.on('error', reject);
    doc.pipe(stream);
  });

  const h2 = (s: string) => doc.moveDown(0.8).font('B').fontSize(13).text(s).moveDown(0.3);
  const p = (s: string, size = 10) => doc.font('R').fontSize(size).text(s, { lineGap: 2 });

  doc.font('B').fontSize(20).text(t('site.name'));
  p(t('site.role'), 12);
  const contacts = [site.contacts.email.value, site.contacts.telegram.value, site.links.github, site.links.gitflic, siteUrl]
    .filter(Boolean)
    .join('  ·  ');
  doc.moveDown(0.3);
  p(contacts, 9);

  for (const id of ['fact70', 'skills', 'experience', 'education'] as const) {
    const s = site.sections.find((x) => x.id === id);
    if (!s) continue;
    const k = `section.${id}`;
    h2(t(`${k}.title`));
    if (s.org) p(t(`${k}.org`), 11);
    s.body.forEach((_, i) => p(t(`${k}.body.${i}`)));
    s.items.forEach((_, i) => p(`•  ${t(`${k}.items.${i}`)}`));
    s.groups.forEach((_, i) => {
      doc.font('B').fontSize(10).text(`${t(`${k}.groups.${i}.label`)}: `, { continued: true }).font('R').text(t(`${k}.groups.${i}.value`), { lineGap: 2 });
    });
    s.entries.forEach((e, i) => {
      doc.moveDown(0.3).font('B').fontSize(10.5).text(t(`${k}.entries.${i}.title`), { continued: Boolean(e.period) });
      if (e.period) doc.font('R').text(`   ${t(`${k}.entries.${i}.period`)}`);
      e.items.forEach((_, j) => p(`${e.items.length > 1 ? '•  ' : ''}${t(`${k}.entries.${i}.items.${j}`)}`));
    });
  }

  h2(t('section.projects.title'));
  for (const pr of projects) {
    const year = pr.year ?? '';
    doc.font('B').fontSize(10).text(`${t(`project.${pr.slug}.title`)}`, { continued: true })
      .font('R').text(`   ${[year, t(`status.${pr.status}`)].filter(Boolean).join(' · ')}`);
    p(t(`project.${pr.slug}.summary`), 9);
    if (pr.primaryRepo) p(pr.primaryRepo.url, 8);
    doc.moveDown(0.3);
  }

  doc.end();
  return done;
}
