import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';

const FONT_STACK = 'Noto Sans, Noto Sans Devanagari, DejaVu Sans, sans-serif';
const NAVY = '#0f2744';
const BLUE = '#008dc4';
const TEAL = '#087e78';
const INK = '#1d2b3a';
const MUTED = '#5a6b7d';
const LINE = '#d7e0ea';
const SOFT = '#eef6fb';
const OK_BG = '#dcfce7';
const OK_FG = '#166534';
const WARN_BG = '#fef3c7';
const WARN_FG = '#92400e';
const ERR_BG = '#fee2e2';
const ERR_FG = '#991b1b';

const W = 1240;
const H = 1754; // A4 @ 150 DPI

function escXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmt(n) {
  return Number(Number(n || 0).toFixed(2)).toString();
}

function pct(n, m) {
  return m ? (100 * n) / m : 0;
}

function gradeFor(p) {
  if (p >= 91) return { grade: 'A1', remark: 'Outstanding board readiness', color: OK_FG, bg: OK_BG };
  if (p >= 81) return { grade: 'A2', remark: 'Excellent — polish minor gaps for 95+', color: OK_FG, bg: OK_BG };
  if (p >= 71) return { grade: 'B1', remark: 'Good grasp — revise weak chapters', color: TEAL, bg: '#e6f7f5' };
  if (p >= 61) return { grade: 'B2', remark: 'Above average — focus on accuracy', color: WARN_FG, bg: WARN_BG };
  if (p >= 51) return { grade: 'C1', remark: 'Developing — drill core concepts', color: WARN_FG, bg: WARN_BG };
  return { grade: 'C2', remark: 'Needs focused chapter revision', color: ERR_FG, bg: ERR_BG };
}

function wrapText(text, maxChars) {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const words = cleaned.split(' ');
  const out = [];
  let line = '';
  for (const w of words) {
    if (w.length > maxChars) {
      if (line) {
        out.push(line);
        line = '';
      }
      for (let i = 0; i < w.length; i += maxChars) out.push(w.slice(i, i + maxChars));
      continue;
    }
    const cand = line ? `${line} ${w}` : w;
    if (cand.length > maxChars && line) {
      out.push(line);
      line = w;
    } else {
      line = cand;
    }
  }
  if (line) out.push(line);
  return out;
}

async function svgPageToPdfPage(pdfDoc, svg) {
  const jpg = await sharp(Buffer.from(svg))
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
  const img = await pdfDoc.embedJpg(jpg);
  const page = pdfDoc.addPage([W * 0.48, H * 0.48]);
  page.drawImage(img, { x: 0, y: 0, width: W * 0.48, height: H * 0.48 });
}

/**
 * Generates a crisp, board-style printable Report Card PDF for a single paper.
 */
export async function buildReportCardPdf(report) {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`${report.title} - Report Card`);
  pdfDoc.setAuthor('Class 10 Report Library');

  const overall = pct(report.score, report.maximum);
  const g = gradeFor(overall);
  const qs = Array.isArray(report.questions) ? report.questions : [];
  const sections = Array.isArray(report.sections) ? report.sections : [];
  const mistakes = qs.filter(q => !q.waiver && q.score < q.max);
  const fullMarks = qs.filter(q => !q.waiver && q.score >= q.max).length;
  const graced = qs.filter(q => q.waiver).length;

  // Aggregate chapters for this paper
  const chMap = new Map();
  for (const q of qs) {
    const k = String(q.chapter || 'General');
    const c = chMap.get(k) || { name: k, score: 0, max: 0, count: 0 };
    c.score += Number(q.score) || 0;
    c.max += Number(q.max) || 0;
    c.count++;
    chMap.set(k, c);
  }
  const chapters = [...chMap.values()]
    .map(c => ({ ...c, pct: pct(c.score, c.max) }))
    .sort((a, b) => a.pct - b.pct);

  // Build ring arc path (circumference for r=58 -> 364.42)
  const r = 58;
  const circ = 2 * Math.PI * r;
  const dash = (circ * Math.min(100, Math.max(0, overall))) / 100;

  let y = 70;
  const parts = [];

  // Header band
  parts.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  parts.push(`<rect x="0" y="0" width="${W}" height="196" fill="${NAVY}"/>`);
  parts.push(`<text x="64" y="68" font-family="${FONT_STACK}" font-size="18" font-weight="700" fill="#9fd6f5" letter-spacing="2">CLASS 10 BOARD-STYLE REPORT CARD</text>`);
  parts.push(`<text x="64" y="122" font-family="${FONT_STACK}" font-size="38" font-weight="800" fill="#ffffff">${escXml(String(report.title || '').slice(0, 44))}</text>`);
  parts.push(`<text x="64" y="160" font-family="${FONT_STACK}" font-size="20" fill="#d3e6f6">${escXml(report.subject)}  ·  ${escXml(report.scope || 'Full syllabus')}  ·  Paper #${escXml(report.number)}  ·  Reviewed ${escXml(report.reviewDate || '')}</text>`);

  // Overall ring on header right
  parts.push(`<circle cx="1090" cy="98" r="${r}" fill="none" stroke="#ffffff33" stroke-width="12"/>`);
  parts.push(`<circle cx="1090" cy="98" r="${r}" fill="none" stroke="#38bdf8" stroke-width="12" stroke-linecap="round" stroke-dasharray="${dash.toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90 1090 98)"/>`);
  parts.push(`<text x="1090" y="102" text-anchor="middle" font-family="${FONT_STACK}" font-size="28" font-weight="800" fill="#ffffff">${overall.toFixed(1)}%</text>`);
  parts.push(`<text x="1090" y="126" text-anchor="middle" font-family="${FONT_STACK}" font-size="14" fill="#cfe6f7">${fmt(report.score)} / ${fmt(report.maximum)}</text>`);

  y = 236;
  // KPI strip
  const kpis = [
    ['Marks Scored', `${fmt(report.score)} / ${fmt(report.maximum)}`, `${overall.toFixed(1)}% overall`],
    ['Board Grade', g.grade, g.remark.slice(0, 26)],
    ['Full Marks Qs', String(fullMarks), `of ${qs.length} questions`],
    ['To Revise / Grace', `${mistakes.length} / ${graced}`, 'wrong or partial / waived'],
  ];
  const cardW = 264;
  kpis.forEach(([lbl, val, sub], i) => {
    const x = 64 + i * (cardW + 18);
    parts.push(`<rect x="${x}" y="${y}" width="${cardW}" height="118" rx="14" fill="${i === 1 ? g.bg : SOFT}" stroke="${LINE}" stroke-width="1.5"/>`);
    parts.push(`<text x="${x + 20}" y="${y + 34}" font-family="${FONT_STACK}" font-size="16" font-weight="700" fill="${MUTED}">${escXml(lbl)}</text>`);
    parts.push(`<text x="${x + 20}" y="${y + 76}" font-family="${FONT_STACK}" font-size="34" font-weight="800" fill="${i === 1 ? g.color : NAVY}">${escXml(val)}</text>`);
    parts.push(`<text x="${x + 20}" y="${y + 101}" font-family="${FONT_STACK}" font-size="15" fill="${MUTED}">${escXml(sub)}</text>`);
  });

  y += 156;
  // Section breakdown
  parts.push(`<text x="64" y="${y}" font-family="${FONT_STACK}" font-size="25" font-weight="800" fill="${NAVY}">Section Breakdown</text>`);
  y += 22;
  const barColors = [BLUE, TEAL, '#7651c8', '#d97706', '#dc2626'];
  sections.slice(0, 6).forEach((s, i) => {
    const sp = pct(s.score, s.maximum);
    y += 38;
    parts.push(`<text x="64" y="${y}" font-family="${FONT_STACK}" font-size="20" font-weight="700" fill="${INK}">${escXml(s.name)}</text>`);
    parts.push(`<text x="1176" y="${y}" text-anchor="end" font-family="${FONT_STACK}" font-size="19" font-weight="700" fill="${INK}">${fmt(s.score)} / ${fmt(s.maximum)}  (${sp.toFixed(0)}%)</text>`);
    y += 12;
    parts.push(`<rect x="64" y="${y}" width="1112" height="14" rx="7" fill="#e6edf4"/>`);
    parts.push(`<rect x="64" y="${y}" width="${Math.max(4, (1112 * sp) / 100).toFixed(1)}" height="14" rx="7" fill="${barColors[i % barColors.length]}"/>`);
    y += 10;
  });

  y += 42;
  // Teacher summary
  parts.push(`<rect x="64" y="${y}" width="1112" height="156" rx="14" fill="#fffaf2" stroke="#f0d9ad" stroke-width="1.5"/>`);
  parts.push(`<text x="88" y="${y + 38}" font-family="${FONT_STACK}" font-size="21" font-weight="800" fill="#92400e">Teacher's Overall Remark</text>`);
  const noteLines = wrapText(report.reviewNote || 'Good effort. Revise marked mistakes and practice weak chapters before your next mock.', 82).slice(0, 3);
  noteLines.forEach((ln, idx) => {
    parts.push(`<text x="88" y="${y + 76 + idx * 28}" font-family="${FONT_STACK}" font-size="19" fill="${INK}">${escXml(ln)}</text>`);
  });

  y += 196;
  // Priority chapters
  parts.push(`<text x="64" y="${y}" font-family="${FONT_STACK}" font-size="25" font-weight="800" fill="${NAVY}">Chapter Performance (Weakest First)</text>`);
  y += 24;
  parts.push(`<rect x="64" y="${y}" width="1112" height="44" rx="8" fill="${SOFT}"/>`);
  parts.push(`<text x="84" y="${y + 29}" font-family="${FONT_STACK}" font-size="17" font-weight="700" fill="${MUTED}">CHAPTER</text>`);
  parts.push(`<text x="820" y="${y + 29}" font-family="${FONT_STACK}" font-size="17" font-weight="700" fill="${MUTED}">SCORE</text>`);
  parts.push(`<text x="1010" y="${y + 29}" font-family="${FONT_STACK}" font-size="17" font-weight="700" fill="${MUTED}">STATUS</text>`);
  y += 44;

  const shownChapters = chapters.slice(0, 9);
  for (const ch of shownChapters) {
    const col = ch.pct >= 85 ? OK_FG : ch.pct >= 60 ? WARN_FG : ERR_FG;
    const bg = ch.pct >= 85 ? OK_BG : ch.pct >= 60 ? WARN_BG : ERR_BG;
    const st = ch.pct >= 85 ? 'Strong' : ch.pct >= 60 ? 'Improving' : 'Needs focus';
    y += 48;
    parts.push(`<line x1="64" y1="${y + 12}" x2="1176" y2="${y + 12}" stroke="${LINE}" stroke-width="1"/>`);
    parts.push(`<text x="84" y="${y - 4}" font-family="${FONT_STACK}" font-size="19" font-weight="600" fill="${INK}">${escXml(String(ch.name).slice(0, 52))}</text>`);
    parts.push(`<text x="820" y="${y - 4}" font-family="${FONT_STACK}" font-size="19" font-weight="700" fill="${INK}">${fmt(ch.score)}/${fmt(ch.max)} (${ch.pct.toFixed(0)}%)</text>`);
    parts.push(`<rect x="1008" y="${y - 26}" width="140" height="30" rx="15" fill="${bg}"/>`);
    parts.push(`<text x="1078" y="${y - 5}" text-anchor="middle" font-family="${FONT_STACK}" font-size="15" font-weight="700" fill="${col}">${st}</text>`);
  }

  // Footer page 1
  parts.push(`<line x1="64" y1="${H - 76}" x2="1176" y2="${H - 76}" stroke="${LINE}" stroke-width="1.5"/>`);
  parts.push(`<text x="64" y="${H - 42}" font-family="${FONT_STACK}" font-size="16" fill="${MUTED}">Class 10 Report Library · AI-assisted board-style report card · Page 1</text>`);

  await svgPageToPdfPage(pdfDoc, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${parts.join('')}</svg>`);

  // Page 2+: Question-by-question marks & mistakes
  const chunkSize = 14;
  for (let start = 0; start < qs.length; start += chunkSize) {
    const slice = qs.slice(start, start + chunkSize);
    const pageNum = 2 + Math.floor(start / chunkSize);
    const p2 = [];
    p2.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
    p2.push(`<rect x="0" y="0" width="${W}" height="96" fill="${NAVY}"/>`);
    p2.push(`<text x="64" y="60" font-family="${FONT_STACK}" font-size="26" font-weight="800" fill="#ffffff">Question-by-Question Marks  (${escXml(report.title)})</text>`);
    let qy = 132;
    p2.push(`<rect x="64" y="${qy}" width="1112" height="44" rx="8" fill="${SOFT}"/>`);
    p2.push(`<text x="80" y="${qy + 29}" font-family="${FONT_STACK}" font-size="16" font-weight="700" fill="${MUTED}">Q#</text>`);
    p2.push(`<text x="160" y="${qy + 29}" font-family="${FONT_STACK}" font-size="16" font-weight="700" fill="${MUTED}">CHAPTER &amp; FEEDBACK</text>`);
    p2.push(`<text x="1060" y="${qy + 29}" font-family="${FONT_STACK}" font-size="16" font-weight="700" fill="${MUTED}">MARKS</text>`);
    qy += 52;
    for (const q of slice) {
      const stCol = q.waiver ? BLUE : q.score >= q.max ? OK_FG : q.score > 0 ? WARN_FG : ERR_FG;
      const stLabel = q.waiver ? 'Grace' : q.score >= q.max ? 'Full' : q.tag || 'Partial';
      const noteSnippet = wrapText(q.note || q.prompt || '', 72).slice(0, 2);
      p2.push(`<line x1="64" y1="${qy + 86}" x2="1176" y2="${qy + 86}" stroke="${LINE}" stroke-width="1"/>`);
      p2.push(`<text x="80" y="${qy + 32}" font-family="${FONT_STACK}" font-size="20" font-weight="800" fill="${NAVY}">Q${escXml(q.id)}</text>`);
      p2.push(`<text x="160" y="${qy + 26}" font-family="${FONT_STACK}" font-size="17" font-weight="700" fill="${INK}">${escXml(String(q.chapter || 'General').slice(0, 42))} · ${escXml(q.subject || '')}</text>`);
      noteLinesDraw(p2, noteSnippet, 160, qy + 52, 16, MUTED, 23);
      p2.push(`<text x="1156" y="${qy + 34}" text-anchor="end" font-family="${FONT_STACK}" font-size="22" font-weight="800" fill="${stCol}">${fmt(q.score)}/${fmt(q.max)}</text>`);
      p2.push(`<text x="1156" y="${qy + 58}" text-anchor="end" font-family="${FONT_STACK}" font-size="14" font-weight="700" fill="${stCol}">${escXml(stLabel)}</text>`);
      qy += 102;
    }
    p2.push(`<line x1="64" y1="${H - 76}" x2="1176" y2="${H - 76}" stroke="${LINE}" stroke-width="1.5"/>`);
    p2.push(`<text x="64" y="${H - 42}" font-family="${FONT_STACK}" font-size="16" fill="${MUTED}">Class 10 Report Library · Paper #${escXml(report.number)} · Page ${pageNum}</text>`);
    await svgPageToPdfPage(pdfDoc, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${p2.join('')}</svg>`);
  }

  return Buffer.from(await pdfDoc.save());
}

function noteLinesDraw(arr, lines, x, yStart, size, color, step) {
  lines.forEach((ln, i) => {
    arr.push(`<text x="${x}" y="${yStart + i * step}" font-family="${FONT_STACK}" font-size="${size}" fill="${color}">${escXml(ln)}</text>`);
  });
}

/**
 * Generates a consolidated Parent / Teacher Progress Report PDF across ALL papers.
 */
export async function buildProgressReportPdf(reports, targetPct = 85) {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle('Class 10 Progress Report - Parent & Teacher Summary');
  pdfDoc.setAuthor('Class 10 Report Library');

  const totalScore = reports.reduce((a, r) => a + (Number(r.score) || 0), 0);
  const totalMax = reports.reduce((a, r) => a + (Number(r.maximum) || 0), 0);
  const overall = pct(totalScore, totalMax);
  const g = gradeFor(overall);

  // Aggregate subjects & chapters
  const subMap = new Map();
  const chMap = new Map();
  let totalMistakes = 0;
  for (const r of reports) {
    for (const q of r.questions || []) {
      const sn = String(q.subject || r.subject || 'General');
      const s = subMap.get(sn) || { name: sn, score: 0, max: 0 };
      s.score += Number(q.score) || 0;
      s.max += Number(q.max) || 0;
      subMap.set(sn, s);

      const ck = `${sn} · ${q.chapter || 'General'}`;
      const c = chMap.get(ck) || { name: ck, score: 0, max: 0, count: 0 };
      c.score += Number(q.score) || 0;
      c.max += Number(q.max) || 0;
      c.count++;
      chMap.set(ck, c);

      if (!q.waiver && q.score < q.max) totalMistakes++;
    }
  }
  const subjects = [...subMap.values()].map(s => ({ ...s, pct: pct(s.score, s.max) }));
  const weakChapters = [...chMap.values()]
    .map(c => ({ ...c, pct: pct(c.score, c.max) }))
    .filter(c => c.pct < 80)
    .sort((a, b) => a.pct - b.pct)
    .slice(0, 8);

  const p = [];
  p.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  p.push(`<rect x="0" y="0" width="${W}" height="184" fill="${NAVY}"/>`);
  p.push(`<text x="64" y="64" font-family="${FONT_STACK}" font-size="18" font-weight="700" fill="#9fd6f5" letter-spacing="2">PARENT &amp; TEACHER PROGRESS SUMMARY</text>`);
  p.push(`<text x="64" y="118" font-family="${FONT_STACK}" font-size="40" font-weight="800" fill="#ffffff">Class 10 Study Progress Report</text>`);
  p.push(`<text x="64" y="156" font-family="${FONT_STACK}" font-size="20" fill="#d3e6f6">${reports.length} Sample Paper(s) Reviewed  ·  Target Goal: ${targetPct}%  ·  Generated ${new Date().toISOString().slice(0, 10)}</text>`);

  let y = 224;
  const kpis = [
    ['Overall Score', `${overall.toFixed(1)}%`, `${fmt(totalScore)} / ${fmt(totalMax)} marks`],
    ['Board Grade', g.grade, g.remark.slice(0, 26)],
    ['Papers Checked', String(reports.length), `${subjects.length} subject areas`],
    ['Open Mistakes', String(totalMistakes), 'wrong / partial Qs'],
  ];
  kpis.forEach(([lbl, val, sub], i) => {
    const x = 64 + i * 282;
    p.push(`<rect x="${x}" y="${y}" width="264" height="118" rx="14" fill="${i === 1 ? g.bg : SOFT}" stroke="${LINE}" stroke-width="1.5"/>`);
    p.push(`<text x="${x + 20}" y="${y + 34}" font-family="${FONT_STACK}" font-size="16" font-weight="700" fill="${MUTED}">${escXml(lbl)}</text>`);
    p.push(`<text x="${x + 20}" y="${y + 76}" font-family="${FONT_STACK}" font-size="34" font-weight="800" fill="${i === 1 ? g.color : NAVY}">${escXml(val)}</text>`);
    p.push(`<text x="${x + 20}" y="${y + 101}" font-family="${FONT_STACK}" font-size="15" fill="${MUTED}">${escXml(sub)}</text>`);
  });

  // Bar chart of papers
  y += 158;
  p.push(`<text x="64" y="${y}" font-family="${FONT_STACK}" font-size="24" font-weight="800" fill="${NAVY}">Paper-by-Paper Score Trend</text>`);
  y += 22;
  const cx = 104, cy = y + 210, cw = 1040, ch = 178;
  [0, 50, 100].forEach(v => {
    const gy = cy - (ch * v) / 100;
    p.push(`<line x1="${cx}" y1="${gy}" x2="${cx + cw}" y2="${gy}" stroke="${LINE}" stroke-width="1.2"/>`);
    p.push(`<text x="${cx - 12}" y="${gy + 6}" text-anchor="end" font-family="${FONT_STACK}" font-size="15" fill="${MUTED}">${v}%</text>`);
  });
  const ty = cy - (ch * Math.min(100, Math.max(0, targetPct))) / 100;
  p.push(`<line x1="${cx}" y1="${ty}" x2="${cx + cw}" y2="${ty}" stroke="#f59e0b" stroke-width="2" stroke-dasharray="7 6"/>`);
  const sorted = [...reports].sort((a, b) => Number(a.number) - Number(b.number)).slice(-12);
  const slot = cw / Math.max(1, sorted.length);
  const bw = Math.min(72, slot * 0.56);
  sorted.forEach((r, i) => {
    const rp = pct(r.score, r.maximum);
    const bx = cx + slot * (i + 0.5) - bw / 2;
    const bh = (ch * rp) / 100;
    p.push(`<rect x="${bx.toFixed(1)}" y="${(cy - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="6" fill="${BLUE}"/>`);
    p.push(`<text x="${(bx + bw / 2).toFixed(1)}" y="${Math.max(y + 18, cy - bh - 10).toFixed(1)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="16" font-weight="700" fill="${INK}">${rp.toFixed(0)}%</text>`);
    p.push(`<text x="${(bx + bw / 2).toFixed(1)}" y="${cy + 26}" text-anchor="middle" font-family="${FONT_STACK}" font-size="15" font-weight="600" fill="${MUTED}">#${escXml(r.number)}</text>`);
  });

  // Subject breakdown
  y = cy + 72;
  p.push(`<text x="64" y="${y}" font-family="${FONT_STACK}" font-size="24" font-weight="800" fill="${NAVY}">Subject Performance</text>`);
  y += 14;
  subjects.slice(0, 6).forEach((s, i) => {
    const colors = [BLUE, TEAL, '#7651c8', '#d97706', '#dc2626', '#0284c7'];
    y += 42;
    p.push(`<text x="64" y="${y}" font-family="${FONT_STACK}" font-size="19" font-weight="700" fill="${INK}">${escXml(s.name)}</text>`);
    p.push(`<text x="1176" y="${y}" text-anchor="end" font-family="${FONT_STACK}" font-size="18" font-weight="700" fill="${INK}">${fmt(s.score)}/${fmt(s.max)} (${s.pct.toFixed(0)}%)</text>`);
    y += 10;
    p.push(`<rect x="64" y="${y}" width="1112" height="12" rx="6" fill="#e6edf4"/>`);
    p.push(`<rect x="64" y="${y}" width="${Math.max(4, (1112 * s.pct) / 100).toFixed(1)}" height="12" rx="6" fill="${colors[i % colors.length]}"/>`);
    y += 6;
  });

  // Top weak chapters
  y += 50;
  p.push(`<text x="64" y="${y}" font-family="${FONT_STACK}" font-size="24" font-weight="800" fill="${NAVY}">Top Chapters to Revise Next</text>`);
  y += 20;
  if (!weakChapters.length) {
    p.push(`<text x="64" y="${y + 30}" font-family="${FONT_STACK}" font-size="19" fill="${OK_FG}">All chapters are at or above 80% accuracy — keep revising regularly!</text>`);
  } else {
    weakChapters.forEach(c => {
      y += 44;
      const col = c.pct < 60 ? ERR_FG : WARN_FG;
      p.push(`<line x1="64" y1="${y + 12}" x2="1176" y2="${y + 12}" stroke="${LINE}" stroke-width="1"/>`);
      p.push(`<text x="72" y="${y - 4}" font-family="${FONT_STACK}" font-size="18" font-weight="600" fill="${INK}">${escXml(c.name.slice(0, 62))}</text>`);
      p.push(`<text x="1168" y="${y - 4}" text-anchor="end" font-family="${FONT_STACK}" font-size="18" font-weight="800" fill="${col}">${fmt(c.score)}/${fmt(c.max)} (${c.pct.toFixed(0)}%)</text>`);
    });
  }

  p.push(`<line x1="64" y1="${H - 76}" x2="1176" y2="${H - 76}" stroke="${LINE}" stroke-width="1.5"/>`);
  p.push(`<text x="64" y="${H - 42}" font-family="${FONT_STACK}" font-size="16" fill="${MUTED}">Class 10 Report Library · Shareable Parent / Teacher Progress Summary</text>`);

  await svgPageToPdfPage(pdfDoc, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${p.join('')}</svg>`);
  return Buffer.from(await pdfDoc.save());
}

/**
 * Generates a printable Class 10 Weekly Mastery Achievement Certificate PDF.
 */
export async function buildCertificatePdf({ studentName = 'Class 10 Scholar', streak = 0, totalPapers = 0, avgPct = 0, badges = [] }) {
  const pdfDoc = await PDFDocument.create();
  const W = 1600, H = 1120;
  const safeName = String(studentName || 'Class 10 Scholar').trim().slice(0, 60);
  const badgeList = Array.isArray(badges) ? badges.slice(0, 6) : [];
  const today = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  const parts = [];
  parts.push(`<rect width="${W}" height="${H}" fill="#fffdf7"/>`);
  parts.push(`<rect x="34" y="34" width="${W - 68}" height="${H - 68}" rx="20" fill="none" stroke="${NAVY}" stroke-width="6"/>`);
  parts.push(`<rect x="52" y="52" width="${W - 104}" height="${H - 104}" rx="12" fill="none" stroke="#d4a017" stroke-width="2.5" stroke-dasharray="10 6"/>`);
  parts.push(`<rect x="0" y="106" width="${W}" height="10" fill="${BLUE}" opacity="0.14"/>`);
  parts.push(`<text x="${W / 2}" y="176" text-anchor="middle" font-family="${FONT_STACK}" font-size="24" font-weight="700" letter-spacing="6" fill="${BLUE}">CLASS 10 REPORT LIBRARY · BOARD PREP HONORS</text>`);
  parts.push(`<text x="${W / 2}" y="278" text-anchor="middle" font-family="${FONT_STACK}" font-size="68" font-weight="800" fill="${NAVY}">Certificate of Achievement</text>`);
  parts.push(`<text x="${W / 2}" y="352" text-anchor="middle" font-family="${FONT_STACK}" font-size="28" fill="${MUTED}">This award is proudly presented to</text>`);
  parts.push(`<text x="${W / 2}" y="446" text-anchor="middle" font-family="${FONT_STACK}" font-size="58" font-weight="800" fill="${TEAL}">${escXml(safeName)}</text>`);
  parts.push(`<line x1="360" y1="472" x2="${W - 360}" y2="472" stroke="#d4a017" stroke-width="3"/>`);
  parts.push(`<text x="${W / 2}" y="538" text-anchor="middle" font-family="${FONT_STACK}" font-size="26" fill="${INK}">for consistent CBSE Class 10 board exam preparation and disciplined self-review.</text>`);

  const stats = [
    ['Papers Reviewed', String(totalPapers)],
    ['Average Score', `${Number(avgPct || 0).toFixed(1)}%`],
    ['Study Streak', `${streak} day${streak === 1 ? '' : 's'}`],
  ];
  stats.forEach(([lbl, val], i) => {
    const x = 230 + i * 390;
    parts.push(`<rect x="${x}" y="596" width="350" height="128" rx="16" fill="${SOFT}" stroke="${LINE}" stroke-width="2"/>`);
    parts.push(`<text x="${x + 175}" y="646" text-anchor="middle" font-family="${FONT_STACK}" font-size="19" font-weight="700" fill="${MUTED}">${escXml(lbl)}</text>`);
    parts.push(`<text x="${x + 175}" y="698" text-anchor="middle" font-family="${FONT_STACK}" font-size="40" font-weight="800" fill="${NAVY}">${escXml(val)}</text>`);
  });

  parts.push(`<text x="${W / 2}" y="792" text-anchor="middle" font-family="${FONT_STACK}" font-size="22" font-weight="700" fill="${NAVY}">Unlocked Mastery Badges</text>`);
  if (!badgeList.length) {
    parts.push(`<text x="${W / 2}" y="844" text-anchor="middle" font-family="${FONT_STACK}" font-size="20" fill="${MUTED}">Keep practicing to unlock more weekly mastery badges!</text>`);
  } else {
    const bw = 220, gap = 18;
    const totalW = badgeList.length * bw + (badgeList.length - 1) * gap;
    const sx = (W - totalW) / 2;
    badgeList.forEach((b, i) => {
      const bx = sx + i * (bw + gap);
      parts.push(`<rect x="${bx}" y="818" width="${bw}" height="64" rx="32" fill="#fff7e0" stroke="#d4a017" stroke-width="2"/>`);
      parts.push(`<text x="${bx + bw / 2}" y="857" text-anchor="middle" font-family="${FONT_STACK}" font-size="17" font-weight="700" fill="#92400e">${escXml(String(b).slice(0, 22))}</text>`);
    });
  }

  parts.push(`<line x1="180" y1="980" x2="540" y2="980" stroke="${MUTED}" stroke-width="2"/>`);
  parts.push(`<text x="360" y="1014" text-anchor="middle" font-family="${FONT_STACK}" font-size="19" fill="${MUTED}">Issued on ${escXml(today)}</text>`);
  parts.push(`<line x1="${W - 540}" y1="980" x2="${W - 180}" y2="980" stroke="${MUTED}" stroke-width="2"/>`);
  parts.push(`<text x="${W - 360}" y="1014" text-anchor="middle" font-family="${FONT_STACK}" font-size="19" fill="${MUTED}">Class 10 Report Library</text>`);

  await svgPageToPdfPage(pdfDoc, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${parts.join('')}</svg>`);
  return Buffer.from(await pdfDoc.save());
}

