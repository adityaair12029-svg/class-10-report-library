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
 * Generates a complete, multi-page board-style Report Card PDF for a single paper,
 * covering: Subject Summary, All Chapters, Quiz & Mistake Summary, Complete
 * Question-by-Question Analysis (with student attempts, notes & model answers),
 * and Handwritten Review page-by-page remarks.
 */
export async function buildReportCardPdf(report) {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`${report.title} - Full Report Card`);
  pdfDoc.setAuthor('Class 10 Report Library');

  const overall = pct(report.score, report.maximum);
  const g = gradeFor(overall);
  const qs = Array.isArray(report.questions) ? report.questions : [];
  const sections = Array.isArray(report.sections) && report.sections.length
    ? report.sections
    : [{ name: report.subject || 'Overall', score: report.score, maximum: report.maximum }];
  const mistakes = qs.filter(q => !q.waiver && q.score < q.max);
  const wrongZero = qs.filter(q => !q.waiver && Number(q.score) === 0).length;
  const partialCount = qs.filter(q => !q.waiver && Number(q.score) > 0 && Number(q.score) < Number(q.max)).length;
  const fullMarks = qs.filter(q => !q.waiver && q.score >= q.max).length;
  const graced = qs.filter(q => q.waiver).length;

  // Error tag breakdown (Quiz & Mistake analysis)
  const tagMap = new Map();
  for (const m of mistakes) {
    const t = String(m.tag || 'Other');
    tagMap.set(t, (tagMap.get(t) || 0) + 1);
  }
  const tagRows = [...tagMap.entries()].sort((a, b) => b[1] - a[1]);

  // Aggregate ALL chapters for this paper
  const chMap = new Map();
  for (const q of qs) {
    const k = String(q.chapter || 'General');
    const c = chMap.get(k) || { name: k, subject: String(q.subject || report.subject || ''), score: 0, max: 0, count: 0, mistakes: 0 };
    c.score += Number(q.score) || 0;
    c.max += Number(q.max) || 0;
    c.count++;
    if (!q.waiver && q.score < q.max) c.mistakes++;
    chMap.set(k, c);
  }
  const chapters = [...chMap.values()]
    .map(c => ({ ...c, pct: pct(c.score, c.max) }))
    .sort((a, b) => a.pct - b.pct);

  const pageSvgs = [];
  const makeHeader = (titleText, subText = '') => (
    `<rect width="${W}" height="${H}" fill="#ffffff"/>` +
    `<rect x="0" y="0" width="${W}" height="104" fill="${NAVY}"/>` +
    `<text x="64" y="54" font-family="${FONT_STACK}" font-size="27" font-weight="800" fill="#ffffff">${escXml(titleText)}</text>` +
    (subText ? `<text x="64" y="84" font-family="${FONT_STACK}" font-size="16" fill="#cfe6f7">${escXml(subText)}</text>` : '')
  );

  // ---------------- PAGE 1: COVER + SUBJECT SUMMARY + QUIZ/MISTAKE SUMMARY ----------------
  const r = 58;
  const circ = 2 * Math.PI * r;
  const dash = (circ * Math.min(100, Math.max(0, overall))) / 100;
  let y = 70;
  const p1 = [];
  p1.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  p1.push(`<rect x="0" y="0" width="${W}" height="196" fill="${NAVY}"/>`);
  p1.push(`<text x="64" y="64" font-family="${FONT_STACK}" font-size="18" font-weight="700" fill="#9fd6f5" letter-spacing="2">FULL CLASS 10 REPORT CARD</text>`);
  p1.push(`<text x="64" y="118" font-family="${FONT_STACK}" font-size="36" font-weight="800" fill="#ffffff">${escXml(String(report.title || '').slice(0, 44))}</text>`);
  p1.push(`<text x="64" y="158" font-family="${FONT_STACK}" font-size="19" fill="#d3e6f6">${escXml(report.subject)}  ·  ${escXml(report.scope || 'Full syllabus')}  ·  Paper #${escXml(report.number)}  ·  ${escXml(report.reviewDate || '')}</text>`);

  p1.push(`<circle cx="1090" cy="98" r="${r}" fill="none" stroke="#ffffff33" stroke-width="12"/>`);
  p1.push(`<circle cx="1090" cy="98" r="${r}" fill="none" stroke="#38bdf8" stroke-width="12" stroke-linecap="round" stroke-dasharray="${dash.toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90 1090 98)"/>`);
  p1.push(`<text x="1090" y="102" text-anchor="middle" font-family="${FONT_STACK}" font-size="28" font-weight="800" fill="#ffffff">${overall.toFixed(1)}%</text>`);
  p1.push(`<text x="1090" y="126" text-anchor="middle" font-family="${FONT_STACK}" font-size="14" fill="#cfe6f7">${fmt(report.score)} / ${fmt(report.maximum)}</text>`);

  y = 234;
  const kpis = [
    ['Marks Scored', `${fmt(report.score)} / ${fmt(report.maximum)}`, `${overall.toFixed(1)}% overall`],
    ['Board Grade', g.grade, g.remark.slice(0, 26)],
    ['Full Marks Qs', String(fullMarks), `of ${qs.length} questions`],
    ['Mistakes / Grace', `${mistakes.length} / ${graced}`, `${wrongZero} wrong · ${partialCount} partial`],
  ];
  const cardW = 264;
  kpis.forEach(([lbl, val, sub], i) => {
    const x = 64 + i * (cardW + 18);
    p1.push(`<rect x="${x}" y="${y}" width="${cardW}" height="118" rx="14" fill="${i === 1 ? g.bg : SOFT}" stroke="${LINE}" stroke-width="1.5"/>`);
    p1.push(`<text x="${x + 20}" y="${y + 34}" font-family="${FONT_STACK}" font-size="16" font-weight="700" fill="${MUTED}">${escXml(lbl)}</text>`);
    p1.push(`<text x="${x + 20}" y="${y + 76}" font-family="${FONT_STACK}" font-size="33" font-weight="800" fill="${i === 1 ? g.color : NAVY}">${escXml(val)}</text>`);
    p1.push(`<text x="${x + 20}" y="${y + 101}" font-family="${FONT_STACK}" font-size="15" fill="${MUTED}">${escXml(sub)}</text>`);
  });

  // Subject / Section Summary
  y += 162;
  p1.push(`<text x="64" y="${y}" font-family="${FONT_STACK}" font-size="25" font-weight="800" fill="${NAVY}">Subject &amp; Section Summary</text>`);
  y += 20;
  const barColors = [BLUE, TEAL, '#7651c8', '#d97706', '#dc2626'];
  sections.slice(0, 7).forEach((s, i) => {
    const sp = pct(s.score, s.maximum);
    y += 42;
    p1.push(`<text x="64" y="${y}" font-family="${FONT_STACK}" font-size="20" font-weight="700" fill="${INK}">${escXml(s.name)}</text>`);
    p1.push(`<text x="1176" y="${y}" text-anchor="end" font-family="${FONT_STACK}" font-size="19" font-weight="700" fill="${INK}">${fmt(s.score)} / ${fmt(s.maximum)}  (${sp.toFixed(1)}%)</text>`);
    y += 12;
    p1.push(`<rect x="64" y="${y}" width="1112" height="14" rx="7" fill="#e6edf4"/>`);
    p1.push(`<rect x="64" y="${y}" width="${Math.max(4, (1112 * sp) / 100).toFixed(1)}" height="14" rx="7" fill="${barColors[i % barColors.length]}"/>`);
    y += 10;
  });

  // Teacher's Overall Remark
  y += 42;
  const noteLines = wrapText(report.reviewNote || 'Good effort. Revise marked mistakes and practice weak chapters before your next mock.', 86).slice(0, 4);
  const remarkH = Math.max(132, 68 + noteLines.length * 28);
  p1.push(`<rect x="64" y="${y}" width="1112" height="${remarkH}" rx="14" fill="#fffaf2" stroke="#f0d9ad" stroke-width="1.5"/>`);
  p1.push(`<text x="88" y="${y + 38}" font-family="${FONT_STACK}" font-size="21" font-weight="800" fill="#92400e">Teacher's Overall Remark</text>`);
  noteLines.forEach((ln, idx) => {
    p1.push(`<text x="88" y="${y + 74 + idx * 28}" font-family="${FONT_STACK}" font-size="18" fill="${INK}">${escXml(ln)}</text>`);
  });

  // Quiz & Mistake Summary box
  y += remarkH + 38;
  p1.push(`<text x="64" y="${y}" font-family="${FONT_STACK}" font-size="25" font-weight="800" fill="${NAVY}">Quiz &amp; Mistake Breakdown</text>`);
  y += 22;
  const qStats = [
    ['Correct / Full Marks', fullMarks, OK_FG, OK_BG],
    ['Partial Credit', partialCount, WARN_FG, WARN_BG],
    ['Zero / Wrong', wrongZero, ERR_FG, ERR_BG],
    ['Exempt / Grace', graced, BLUE, SOFT],
  ];
  qStats.forEach(([lbl, val, fg, bg], i) => {
    const x = 64 + i * 282;
    p1.push(`<rect x="${x}" y="${y}" width="264" height="92" rx="12" fill="${bg}" stroke="${LINE}" stroke-width="1"/>`);
    p1.push(`<text x="${x + 20}" y="${y + 34}" font-family="${FONT_STACK}" font-size="15" font-weight="700" fill="${fg}">${escXml(lbl)}</text>`);
    p1.push(`<text x="${x + 20}" y="${y + 74}" font-family="${FONT_STACK}" font-size="34" font-weight="800" fill="${fg}">${val} Qs</text>`);
  });
  y += 116;
  if (tagRows.length) {
    p1.push(`<text x="64" y="${y + 18}" font-family="${FONT_STACK}" font-size="18" font-weight="700" fill="${MUTED}">Mistake Categories:</text>`);
    let tx = 64;
    let ty = y + 36;
    tagRows.slice(0, 8).forEach(([tag, cnt]) => {
      const label = `${tag}: ${cnt}`;
      const bw = Math.max(130, label.length * 11 + 30);
      if (tx + bw > 1176) { tx = 64; ty += 42; }
      p1.push(`<rect x="${tx}" y="${ty}" width="${bw}" height="34" rx="17" fill="${SOFT}" stroke="#b9ddec" stroke-width="1.2"/>`);
      p1.push(`<text x="${tx + bw / 2}" y="${ty + 22}" text-anchor="middle" font-family="${FONT_STACK}" font-size="15" font-weight="700" fill="${NAVY}">${escXml(label)}</text>`);
      tx += bw + 12;
    });
    y = ty + 62;
  } else {
    p1.push(`<text x="64" y="${y + 24}" font-family="${FONT_STACK}" font-size="17" fill="${OK_FG}">Zero unwaived mistakes recorded in this paper.</text>`);
    y += 48;
  }

  // Documents Index on Page 1 if room
  const docs = Array.isArray(report.documents) ? report.documents : [];
  if (docs.length && y < H - 180) {
    p1.push(`<rect x="64" y="${y}" width="1112" height="${Math.min(150, 56 + docs.length * 26)}" rx="12" fill="${SOFT}" stroke="${LINE}" stroke-width="1"/>`);
    p1.push(`<text x="86" y="${y + 34}" font-family="${FONT_STACK}" font-size="18" font-weight="800" fill="${NAVY}">Included Report Sections &amp; Attached PDFs</text>`);
    const itemsText = docs.map(d => d.name).join('  ·  ');
    wrapText(`Attachments: ${itemsText}  |  Sections in this PDF: Subject Summary, All Chapters, Quiz & Mistakes, Question Analysis, Handwritten Review.`, 92).slice(0, 3).forEach((ln, i) => {
      p1.push(`<text x="86" y="${y + 64 + i * 24}" font-family="${FONT_STACK}" font-size="15" fill="${MUTED}">${escXml(ln)}</text>`);
    });
  }
  pageSvgs.push(p1);

  // ---------------- PAGE 2+: COMPLETE CHAPTER PERFORMANCE ----------------
  const chPerPage = 17;
  for (let start = 0; start < Math.max(1, chapters.length); start += chPerPage) {
    const slice = chapters.slice(start, start + chPerPage);
    const cp = [];
    cp.push(makeHeader(`Chapter Performance Summary (${chapters.length} Chapters)`, `${report.title} · Weakest chapters listed first`));
    let cy = 136;
    cp.push(`<rect x="64" y="${cy}" width="1112" height="44" rx="8" fill="${SOFT}"/>`);
    cp.push(`<text x="82" y="${cy + 29}" font-family="${FONT_STACK}" font-size="16" font-weight="700" fill="${MUTED}">CHAPTER &amp; SUBJECT</text>`);
    cp.push(`<text x="640" y="${cy + 29}" font-family="${FONT_STACK}" font-size="16" font-weight="700" fill="${MUTED}">QS / MISS</text>`);
    cp.push(`<text x="820" y="${cy + 29}" font-family="${FONT_STACK}" font-size="16" font-weight="700" fill="${MUTED}">SCORE</text>`);
    cp.push(`<text x="1020" y="${cy + 29}" font-family="${FONT_STACK}" font-size="16" font-weight="700" fill="${MUTED}">STATUS</text>`);
    cy += 52;
    if (!slice.length) {
      cp.push(`<text x="82" y="${cy + 36}" font-family="${FONT_STACK}" font-size="18" fill="${MUTED}">No chapter-level breakdown available for this paper.</text>`);
    } else {
      for (const ch of slice) {
        const col = ch.pct >= 85 ? OK_FG : ch.pct >= 60 ? WARN_FG : ERR_FG;
        const bg = ch.pct >= 85 ? OK_BG : ch.pct >= 60 ? WARN_BG : ERR_BG;
        const st = ch.pct >= 85 ? 'Strong' : ch.pct >= 60 ? 'Improving' : 'Needs focus';
        cp.push(`<line x1="64" y1="${cy + 74}" x2="1176" y2="${cy + 74}" stroke="${LINE}" stroke-width="1"/>`);
        cp.push(`<text x="82" y="${cy + 30}" font-family="${FONT_STACK}" font-size="18" font-weight="700" fill="${INK}">${escXml(String(ch.name).slice(0, 44))}</text>`);
        cp.push(`<text x="82" y="${cy + 54}" font-family="${FONT_STACK}" font-size="14" fill="${MUTED}">${escXml(ch.subject)}</text>`);
        cp.push(`<text x="640" y="${cy + 38}" font-family="${FONT_STACK}" font-size="16" fill="${MUTED}">${ch.count} Qs · ${ch.mistakes} miss</text>`);
        cp.push(`<text x="820" y="${cy + 30}" font-family="${FONT_STACK}" font-size="18" font-weight="700" fill="${INK}">${fmt(ch.score)}/${fmt(ch.max)} (${ch.pct.toFixed(0)}%)</text>`);
        cp.push(`<rect x="820" y="${cy + 42}" width="160" height="8" rx="4" fill="#e6edf4"/>`);
        cp.push(`<rect x="820" y="${cy + 42}" width="${Math.max(4, (160 * ch.pct) / 100).toFixed(1)}" height="8" rx="4" fill="${col}"/>`);
        cp.push(`<rect x="1016" y="${cy + 16}" width="144" height="32" rx="16" fill="${bg}"/>`);
        cp.push(`<text x="1088" y="${cy + 38}" text-anchor="middle" font-family="${FONT_STACK}" font-size="15" font-weight="700" fill="${col}">${st}</text>`);
        cy += 84;
      }
    }
    pageSvgs.push(cp);
  }

  // ---------------- QUESTION-BY-QUESTION DETAILED ANALYSIS ----------------
  let qp = [];
  let qy = 132;
  const startQPage = (idxLabel) => {
    qp = [makeHeader(`Question-by-Question Analysis`, `${report.title} · ${idxLabel}`)];
    qy = 130;
  };
  const flushQPage = () => { if (qp.length) pageSvgs.push(qp); qp = []; };

  if (qs.length) {
    startQPage(`${qs.length} questions with student attempts, feedback & model answers`);
    for (const q of qs) {
      const promptLines = wrapText(q.prompt || '', 96).slice(0, 3);
      const givenLines = wrapText(`Student: ${q.given || 'Not answered'}`, 98).slice(0, 2);
      const noteLines = wrapText(`Teacher: ${q.note || '—'}`, 98).slice(0, 2);
      const ansLines = wrapText(`Model Answer: ${q.answer || '—'}`, 98).slice(0, 3);
      const cardH = 54 + (promptLines.length + givenLines.length + noteLines.length + ansLines.length) * 21 + 20;

      if (qy + cardH > H - 102) {
        flushQPage();
        startQPage(`Continued · ${report.subject}`);
      }
      const stCol = q.waiver ? BLUE : q.score >= q.max ? OK_FG : q.score > 0 ? WARN_FG : ERR_FG;
      const stBg = q.waiver ? SOFT : q.score >= q.max ? OK_BG : q.score > 0 ? WARN_BG : ERR_BG;
      const stLabel = q.waiver ? 'Grace' : q.score >= q.max ? 'Full Marks' : q.tag || (Number(q.score) === 0 ? 'Wrong' : 'Partial');

      qp.push(`<rect x="64" y="${qy}" width="1112" height="${cardH}" rx="12" fill="#ffffff" stroke="${LINE}" stroke-width="1.4"/>`);
      qp.push(`<rect x="64" y="${qy}" width="7" height="${cardH}" rx="3" fill="${stCol}"/>`);
      qp.push(`<text x="88" y="${qy + 32}" font-family="${FONT_STACK}" font-size="19" font-weight="800" fill="${NAVY}">Q${escXml(q.id)} · ${escXml(String(q.chapter || 'General').slice(0, 42))}${q.subject ? ` (${escXml(q.subject)})` : ''}</text>`);
      qp.push(`<rect x="920" y="${qy + 11}" width="136" height="28" rx="14" fill="${stBg}"/>`);
      qp.push(`<text x="988" y="${qy + 30}" text-anchor="middle" font-family="${FONT_STACK}" font-size="13" font-weight="700" fill="${stCol}">${escXml(stLabel)}</text>`);
      qp.push(`<text x="1156" y="${qy + 32}" text-anchor="end" font-family="${FONT_STACK}" font-size="20" font-weight="800" fill="${stCol}">${fmt(q.score)}/${fmt(q.max)}</text>`);
      qp.push(`<line x1="88" y1="${qy + 46}" x2="1158" y2="${qy + 46}" stroke="#edf2f7" stroke-width="1"/>`);

      let ty = qy + 68;
      noteLinesDraw(qp, promptLines, 88, ty, 15.5, INK, 21); ty += promptLines.length * 21 + 4;
      noteLinesDraw(qp, givenLines, 88, ty, 14.5, MUTED, 21); ty += givenLines.length * 21 + 2;
      noteLinesDraw(qp, noteLines, 88, ty, 14.5, stCol, 21); ty += noteLines.length * 21 + 2;
      noteLinesDraw(qp, ansLines, 88, ty, 14.5, TEAL, 21);

      qy += cardH + 14;
    }
    flushQPage();
  }

  // ---------------- HANDWRITTEN ANSWER SHEET REVIEW ----------------
  const annPages = Array.isArray(report.annotationReview?.pages) ? report.annotationReview.pages : [];
  if (annPages.length) {
    let hp = [];
    let hy = 132;
    const startHPage = () => {
      hp = [makeHeader(`Handwritten Answer Sheet Review`, `${report.title} · Red-pen teacher copy remarks (${annPages.length} pages)`)];
      hy = 130;
    };
    const flushHPage = () => { if (hp.length) pageSvgs.push(hp); hp = []; };
    startHPage();
    for (const pg of annPages) {
      const items = Array.isArray(pg.items) ? pg.items : [];
      const rowLines = items.map(it => ({
        q: String(it.q || ''),
        score: String(it.score || ''),
        lines: wrapText(it.note || '', 84).slice(0, 3),
      }));
      const innerH = rowLines.reduce((acc, rl) => acc + Math.max(36, rl.lines.length * 21 + 16), 0);
      const boxH = Math.max(92, 54 + innerH + 14);
      if (hy + boxH > H - 102 && hy > 140) {
        flushHPage();
        startHPage();
      }
      hp.push(`<rect x="64" y="${hy}" width="1112" height="${boxH}" rx="12" fill="#fff8f8" stroke="#f2c4c4" stroke-width="1.4"/>`);
      hp.push(`<rect x="64" y="${hy}" width="1112" height="42" rx="12" fill="#fee2e2"/>`);
      hp.push(`<text x="86" y="${hy + 28}" font-family="${FONT_STACK}" font-size="18" font-weight="800" fill="${ERR_FG}">Answer Sheet Page ${escXml(pg.page || '')}</text>`);
      hp.push(`<text x="1156" y="${hy + 28}" text-anchor="end" font-family="${FONT_STACK}" font-size="14" font-weight="700" fill="${ERR_FG}">${items.length} remark${items.length === 1 ? '' : 's'}</text>`);
      let iy = hy + 68;
      if (!rowLines.length) {
        hp.push(`<text x="86" y="${iy}" font-family="${FONT_STACK}" font-size="15" fill="${MUTED}">Reviewed — no deductions noted on this page.</text>`);
      } else {
        for (const rl of rowLines) {
          hp.push(`<text x="86" y="${iy}" font-family="${FONT_STACK}" font-size="15.5" font-weight="800" fill="${NAVY}">${escXml(rl.q)}${rl.score ? ` [${escXml(rl.score)}]` : ''}</text>`);
          noteLinesDraw(hp, rl.lines, 240, iy, 15, INK, 21);
          iy += Math.max(34, rl.lines.length * 21 + 14);
        }
      }
      hy += boxH + 16;
    }
    flushHPage();
  }

  // Render all pages with exact "Page X of Y" footer
  const totalPages = pageSvgs.length;
  for (let i = 0; i < totalPages; i++) {
    const arr = pageSvgs[i];
    arr.push(`<line x1="64" y1="${H - 76}" x2="1176" y2="${H - 76}" stroke="${LINE}" stroke-width="1.5"/>`);
    arr.push(`<text x="64" y="${H - 42}" font-family="${FONT_STACK}" font-size="16" fill="${MUTED}">Class 10 Report Library · Paper #${escXml(report.number)} · Complete Report Card</text>`);
    arr.push(`<text x="1176" y="${H - 42}" text-anchor="end" font-family="${FONT_STACK}" font-size="16" font-weight="700" fill="${MUTED}">Page ${i + 1} of ${totalPages}</text>`);
    await svgPageToPdfPage(pdfDoc, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${arr.join('')}</svg>`);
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

/**
 * Generates a printable multi-page Mistake-Only Revision Booklet PDF grouped by chapter,
 * containing every wrong/partial question across all reports (optionally filtered by subject).
 */
export async function buildMistakeBookletPdf(reports, { subject = '' } = {}) {
  const pdfDoc = await PDFDocument.create();
  const subFilter = String(subject || '').trim();
  pdfDoc.setTitle(subFilter ? `Mistake Revision Booklet - ${subFilter}` : 'Class 10 Mistake Revision Booklet');
  pdfDoc.setAuthor('Class 10 Report Library');

  const mistakes = [];
  for (const r of reports) {
    for (const q of r.questions || []) {
      if (q.waiver || Number(q.score) >= Number(q.max)) continue;
      const qSubj = String(q.subject || r.subject || 'General').trim();
      if (subFilter && qSubj.toLowerCase() !== subFilter.toLowerCase()) continue;
      mistakes.push({
        paper: String(r.number || ''),
        paperTitle: String(r.title || ''),
        id: q.id,
        subject: qSubj,
        chapter: String(q.chapter || 'General').trim(),
        score: Number(q.score) || 0,
        max: Number(q.max) || 0,
        lost: Math.max(0, (Number(q.max) || 0) - (Number(q.score) || 0)),
        tag: String(q.tag || (Number(q.score) === 0 ? 'Concept' : 'Incomplete')).trim() || 'Other',
        prompt: String(q.prompt || '').trim(),
        given: String(q.given || 'Not attempted').trim(),
        note: String(q.note || '').trim(),
        answer: String(q.answer || '').trim(),
      });
    }
  }

  const totalLost = mistakes.reduce((a, m) => a + m.lost, 0);
  const zeroCount = mistakes.filter(m => m.score === 0).length;
  const partialCount = mistakes.filter(m => m.score > 0).length;
  const tagCounts = new Map();
  const chMap = new Map();
  for (const m of mistakes) {
    tagCounts.set(m.tag, (tagCounts.get(m.tag) || 0) + 1);
    const ck = `${m.subject} · ${m.chapter}`;
    const g = chMap.get(ck) || { key: ck, subject: m.subject, chapter: m.chapter, lost: 0, items: [] };
    g.lost += m.lost;
    g.items.push(m);
    chMap.set(ck, g);
  }
  const chapters = [...chMap.values()].sort((a, b) => b.lost - a.lost || b.items.length - a.items.length);
  const tags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1]);

  const makeHdr = (title, subtitle) => [
    `<rect width="${W}" height="${H}" fill="#ffffff"/>`,
    `<rect x="0" y="0" width="${W}" height="104" fill="${NAVY}"/>`,
    `<text x="64" y="50" font-family="${FONT_STACK}" font-size="28" font-weight="800" fill="#ffffff">${escXml(title)}</text>`,
    `<text x="64" y="82" font-family="${FONT_STACK}" font-size="16" fill="#bfdcf5">${escXml(subtitle)}</text>`,
  ].join('');

  const pageSvgs = [];

  // --- Cover / Summary Page ---
  const cover = [];
  cover.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  cover.push(`<rect x="0" y="0" width="${W}" height="212" fill="${NAVY}"/>`);
  cover.push(`<text x="64" y="68" font-family="${FONT_STACK}" font-size="17" font-weight="700" fill="#9fd6f5" letter-spacing="2">CLASS 10 REPORT LIBRARY · TARGETED REVISION</text>`);
  cover.push(`<text x="64" y="128" font-family="${FONT_STACK}" font-size="44" font-weight="800" fill="#ffffff">Mistake-Only Revision Booklet</text>`);
  cover.push(`<text x="64" y="172" font-family="${FONT_STACK}" font-size="20" fill="#d3e6f6">${escXml(subFilter ? `Subject: ${subFilter}` : 'All Checked Subjects')}  ·  ${chapters.length} Chapters  ·  Generated ${new Date().toISOString().slice(0, 10)}</text>`);

  let y = 252;
  const kpis = [
    ['Open Mistakes', String(mistakes.length), 'wrong & partial Qs', ERR_FG, ERR_BG],
    ['Zero-Mark Qs', String(zeroCount), 'need concept review', ERR_FG, '#fff5f5'],
    ['Partial-Mark Qs', String(partialCount), 'easy marks to gain', WARN_FG, WARN_BG],
    ['Marks Recoverable', fmt(totalLost), 'potential score boost', OK_FG, OK_BG],
  ];
  kpis.forEach(([lbl, val, sub, fg, bg], i) => {
    const x = 64 + i * 282;
    cover.push(`<rect x="${x}" y="${y}" width="264" height="124" rx="14" fill="${bg}" stroke="${LINE}" stroke-width="1.4"/>`);
    cover.push(`<text x="${x + 20}" y="${y + 34}" font-family="${FONT_STACK}" font-size="16" font-weight="700" fill="${MUTED}">${escXml(lbl)}</text>`);
    cover.push(`<text x="${x + 20}" y="${y + 78}" font-family="${FONT_STACK}" font-size="36" font-weight="800" fill="${fg}">${escXml(val)}</text>`);
    cover.push(`<text x="${x + 20}" y="${y + 104}" font-family="${FONT_STACK}" font-size="14.5" fill="${MUTED}">${escXml(sub)}</text>`);
  });

  // Error tag distribution
  y += 168;
  cover.push(`<text x="64" y="${y}" font-family="${FONT_STACK}" font-size="24" font-weight="800" fill="${NAVY}">Mistake Pattern Breakdown</text>`);
  y += 20;
  if (!tags.length) {
    cover.push(`<rect x="64" y="${y}" width="1112" height="90" rx="12" fill="${OK_BG}" stroke="${LINE}"/>`);
    cover.push(`<text x="96" y="${y + 52}" font-family="${FONT_STACK}" font-size="22" font-weight="700" fill="${OK_FG}">Zero open mistakes found${subFilter ? ` for ${escXml(subFilter)}` : ''} — amazing work!</text>`);
  } else {
    const tagColors = ['#dc2626', '#d97706', '#008dc4', '#7651c8', '#087e78', '#64748b'];
    tags.slice(0, 6).forEach(([label, count], i) => {
      const tp = pct(count, mistakes.length);
      y += 42;
      cover.push(`<text x="64" y="${y}" font-family="${FONT_STACK}" font-size="18" font-weight="700" fill="${INK}">${escXml(label)}</text>`);
      cover.push(`<text x="1176" y="${y}" text-anchor="end" font-family="${FONT_STACK}" font-size="17" font-weight="700" fill="${MUTED}">${count} Q${count === 1 ? '' : 's'} (${tp.toFixed(0)}%)</text>`);
      y += 10;
      cover.push(`<rect x="64" y="${y}" width="1112" height="12" rx="6" fill="#e6edf4"/>`);
      cover.push(`<rect x="64" y="${y}" width="${Math.max(8, (1112 * tp) / 100).toFixed(1)}" height="12" rx="6" fill="${tagColors[i % tagColors.length]}"/>`);
      y += 6;
    });
  }

  // Priority chapters index
  if (chapters.length) {
    y += 58;
    cover.push(`<text x="64" y="${y}" font-family="${FONT_STACK}" font-size="24" font-weight="800" fill="${NAVY}">Highest-Priority Chapters (Most Marks Lost)</text>`);
    y += 18;
    cover.push(`<rect x="64" y="${y}" width="1112" height="40" rx="8" fill="${SOFT}"/>`);
    cover.push(`<text x="82" y="${y + 26}" font-family="${FONT_STACK}" font-size="15" font-weight="700" fill="${MUTED}">CHAPTER &amp; SUBJECT</text>`);
    cover.push(`<text x="840" y="${y + 26}" font-family="${FONT_STACK}" font-size="15" font-weight="700" fill="${MUTED}">MISTAKES</text>`);
    cover.push(`<text x="1156" y="${y + 26}" text-anchor="end" font-family="${FONT_STACK}" font-size="15" font-weight="700" fill="${MUTED}">MARKS LOST</text>`);
    y += 46;
    chapters.slice(0, 12).forEach(ch => {
      if (y > H - 140) return;
      cover.push(`<line x1="64" y1="${y + 38}" x2="1176" y2="${y + 38}" stroke="${LINE}" stroke-width="1"/>`);
      cover.push(`<text x="82" y="${y + 26}" font-family="${FONT_STACK}" font-size="17" font-weight="600" fill="${INK}">${escXml(ch.key.slice(0, 62))}</text>`);
      cover.push(`<text x="840" y="${y + 26}" font-family="${FONT_STACK}" font-size="16" fill="${MUTED}">${ch.items.length} Q${ch.items.length === 1 ? '' : 's'}</text>`);
      cover.push(`<text x="1156" y="${y + 26}" text-anchor="end" font-family="${FONT_STACK}" font-size="17" font-weight="800" fill="${ERR_FG}">-${fmt(ch.lost)} m</text>`);
      y += 42;
    });
  }
  pageSvgs.push(cover);

  // --- Chapter-Grouped Mistake Cards ---
  let mp = [];
  let my = 128;
  const startMPage = (sub) => {
    mp = [makeHdr('Mistake Revision Sheets', sub)];
    my = 128;
  };
  const flushMPage = () => { if (mp.length) pageSvgs.push(mp); mp = []; };

  if (chapters.length) {
    startMPage(`${mistakes.length} questions grouped by chapter · revise model answers before your next paper`);
    for (const ch of chapters) {
      // Chapter banner fits with at least first question card
      if (my + 240 > H - 100 && my > 140) {
        flushMPage();
        startMPage(`Continued · ${subFilter || 'All Subjects'}`);
      }
      mp.push(`<rect x="64" y="${my}" width="1112" height="48" rx="10" fill="${SOFT}" stroke="#b8d9eb" stroke-width="1.2"/>`);
      mp.push(`<text x="86" y="${my + 31}" font-family="${FONT_STACK}" font-size="20" font-weight="800" fill="${NAVY}">${escXml(ch.key.slice(0, 68))}</text>`);
      mp.push(`<text x="1156" y="${my + 31}" text-anchor="end" font-family="${FONT_STACK}" font-size="15.5" font-weight="700" fill="${ERR_FG}">${ch.items.length} Q · -${fmt(ch.lost)} marks</text>`);
      my += 62;

      for (const m of ch.items) {
        const promptLines = wrapText(m.prompt, 94).slice(0, 4);
        const givenLines = wrapText(`Your attempt: ${m.given}`, 96).slice(0, 2);
        const noteLines = m.note ? wrapText(`Teacher note: ${m.note}`, 96).slice(0, 3) : [];
        const ansLines = m.answer ? wrapText(`Model answer: ${m.answer}`, 96).slice(0, 4) : [];
        const cardH = 58 + (promptLines.length + givenLines.length + noteLines.length + ansLines.length) * 21 + 22;

        if (my + cardH > H - 100 && my > 140) {
          flushMPage();
          startMPage(`Continued · ${ch.chapter}`);
        }
        const stCol = m.score === 0 ? ERR_FG : WARN_FG;
        const stBg = m.score === 0 ? ERR_BG : WARN_BG;

        mp.push(`<rect x="64" y="${my}" width="1112" height="${cardH}" rx="12" fill="#ffffff" stroke="${LINE}" stroke-width="1.4"/>`);
        mp.push(`<rect x="64" y="${my}" width="7" height="${cardH}" rx="3" fill="${stCol}"/>`);
        mp.push(`<text x="88" y="${my + 32}" font-family="${FONT_STACK}" font-size="18.5" font-weight="800" fill="${NAVY}">Paper ${escXml(m.paper)} · Q${escXml(m.id)}</text>`);
        mp.push(`<rect x="920" y="${my + 11}" width="132" height="28" rx="14" fill="${stBg}"/>`);
        mp.push(`<text x="986" y="${my + 30}" text-anchor="middle" font-family="${FONT_STACK}" font-size="13" font-weight="700" fill="${stCol}">${escXml(m.tag.slice(0, 14))}</text>`);
        mp.push(`<text x="1156" y="${my + 32}" text-anchor="end" font-family="${FONT_STACK}" font-size="20" font-weight="800" fill="${stCol}">${fmt(m.score)}/${fmt(m.max)}</text>`);
        mp.push(`<line x1="88" y1="${my + 46}" x2="1158" y2="${my + 46}" stroke="#edf2f7" stroke-width="1"/>`);

        let ty = my + 69;
        noteLinesDraw(mp, promptLines, 88, ty, 15.5, INK, 21); ty += promptLines.length * 21 + 5;
        noteLinesDraw(mp, givenLines, 88, ty, 14.5, MUTED, 21); ty += givenLines.length * 21 + 3;
        if (noteLines.length) {
          noteLinesDraw(mp, noteLines, 88, ty, 14.5, stCol, 21); ty += noteLines.length * 21 + 3;
        }
        if (ansLines.length) {
          noteLinesDraw(mp, ansLines, 88, ty, 14.5, TEAL, 21);
        }
        my += cardH + 14;
      }
      my += 8;
    }
    flushMPage();
  }

  const totalPages = pageSvgs.length;
  for (let i = 0; i < totalPages; i++) {
    const arr = pageSvgs[i];
    arr.push(`<line x1="64" y1="${H - 76}" x2="1176" y2="${H - 76}" stroke="${LINE}" stroke-width="1.5"/>`);
    arr.push(`<text x="64" y="${H - 42}" font-family="${FONT_STACK}" font-size="16" fill="${MUTED}">Class 10 Report Library · Mistake-Only Revision Booklet${subFilter ? ` · ${escXml(subFilter)}` : ''}</text>`);
    arr.push(`<text x="1176" y="${H - 42}" text-anchor="end" font-family="${FONT_STACK}" font-size="16" font-weight="700" fill="${MUTED}">Page ${i + 1} of ${totalPages}</text>`);
    await svgPageToPdfPage(pdfDoc, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${arr.join('')}</svg>`);
  }

  return Buffer.from(await pdfDoc.save());
}


