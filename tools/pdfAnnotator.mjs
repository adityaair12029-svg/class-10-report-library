import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';

const execFileAsync = promisify(execFile);

const RED = '#c0282d';
const RED_SOFT = '#e6b1b1';
const PAPER = '#fffefa';
const INK = '#263342';
const MUTED = '#465563';
const RULE = '#c7cdd0';
const FONT_STACK = 'Noto Sans, Noto Sans Devanagari, DejaVu Sans, sans-serif';
const MAX_ANNOTATED_PAGES = 20;
const PAGE_WIDTH = 1200;
const MARGIN_WIDTH = 470;
const PAD_LEFT = 24;
const PAD_RIGHT = 24;
const TOP_BAR = 86;
const BOTTOM_BAR = 54;

function escXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, Number(val) || 0));
}

function sanitizeJsonText(raw) {
  let s = String(raw || '').trim();
  if (s.startsWith('```')) {
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  if (first !== -1 && last > first) return s.slice(first, last + 1);
  return s;
}

/**
 * Convert an uploaded PDF or image buffer into normalized PNG/JPEG page objects.
 */
export async function renderAnswerSheetPages(buffer, mimeType) {
  const pages = [];
  if (mimeType === 'application/pdf') {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'c10-pdf-'));
    try {
      const srcPath = path.join(tmpDir, 'input.pdf');
      const outPattern = path.join(tmpDir, 'page-%03d.png');
      fs.writeFileSync(srcPath, buffer);
      await execFileAsync(
        'gs',
        [
          '-dSAFER',
          '-dBATCH',
          '-dNOPAUSE',
          '-dQUIET',
          `-dLastPage=${MAX_ANNOTATED_PAGES}`,
          '-dTextAlphaBits=4',
          '-dGraphicsAlphaBits=4',
          '-sDEVICE=png16m',
          '-r130',
          `-sOutputFile=${outPattern}`,
          srcPath,
        ],
        { timeout: 120000 }
      );
      const files = fs
        .readdirSync(tmpDir)
        .filter(f => /^page-\d+\.png$/i.test(f))
        .sort();
      for (let i = 0; i < files.length; i++) {
        const rawPng = fs.readFileSync(path.join(tmpDir, files[i]));
        const resized = await sharp(rawPng)
          .flatten({ background: '#ffffff' })
          .resize({ width: PAGE_WIDTH, height: 2200, fit: 'inside', withoutEnlargement: false })
          .png()
          .toBuffer({ resolveWithObject: true });
        const jpeg = await sharp(resized.data).jpeg({ quality: 82 }).toBuffer();
        pages.push({
          page: i + 1,
          width: resized.info.width,
          height: resized.info.height,
          pngBuffer: resized.data,
          jpegBase64: jpeg.toString('base64'),
        });
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  } else {
    const resized = await sharp(buffer)
      .rotate()
      .flatten({ background: '#ffffff' })
      .resize({ width: PAGE_WIDTH, height: 2200, fit: 'inside', withoutEnlargement: false })
      .png()
      .toBuffer({ resolveWithObject: true });
    const jpeg = await sharp(resized.data).jpeg({ quality: 82 }).toBuffer();
    pages.push({
      page: 1,
      width: resized.info.width,
      height: resized.info.height,
      pngBuffer: resized.data,
      jpegBase64: jpeg.toString('base64'),
    });
  }
  return pages;
}

/**
 * Hand-drawn wobbly red oval path matching annotate_handwriting.py
 */
function wobblyOvalPath(x1, y1, x2, y2, seed = 0.7) {
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const rx = Math.max(12, Math.abs(x2 - x1) / 2);
  const ry = Math.max(10, Math.abs(y2 - y1) / 2);
  const pts = [];
  const steps = 64;
  for (let i = 0; i <= steps; i++) {
    const a = (2 * Math.PI * i) / steps;
    const wobble = 1 + 0.02 * Math.sin(3 * a + seed);
    pts.push(`${(cx + rx * Math.cos(a) * wobble).toFixed(1)} ${(cy + ry * Math.sin(a) * wobble).toFixed(1)}`);
  }
  return `M ${pts.join(' L ')} Z`;
}

/**
 * Slightly wavy red underline path
 */
function wavyUnderlinePath(x1, x2, y) {
  const start = Math.min(x1, x2);
  const end = Math.max(x1, x2);
  const span = Math.max(16, end - start);
  const segs = Math.max(2, Math.round(span / 28));
  let d = `M ${start.toFixed(1)} ${y.toFixed(1)}`;
  for (let i = 1; i <= segs; i++) {
    const tx = start + (span * i) / segs;
    const midX = start + (span * (i - 0.5)) / segs;
    const amp = i % 2 === 0 ? -2.2 : 2.2;
    d += ` Q ${midX.toFixed(1)} ${(y + amp).toFixed(1)} ${tx.toFixed(1)} ${y.toFixed(1)}`;
  }
  return d;
}

/**
 * Conservative word wrapper that handles both English and Devanagari strings.
 */
function wrapText(text, maxChars) {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const words = cleaned.split(' ');
  const out = [];
  let line = '';
  for (const word of words) {
    // Handle unusually long unbroken tokens
    if (word.length > maxChars) {
      if (line) {
        out.push(line);
        line = '';
      }
      for (let i = 0; i < word.length; i += maxChars) {
        out.push(word.slice(i, i + maxChars));
      }
      continue;
    }
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length > maxChars && line) {
      out.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) out.push(line);
  return out;
}

/**
 * Estimate pixel width of a short inline label for its subtle white halo rect.
 */
function approxTextWidth(text, fontSize) {
  let w = 0;
  for (const ch of String(text || '')) {
    w += /[\u0900-\u097f]/.test(ch) ? fontSize * 0.62 : fontSize * 0.56;
  }
  return Math.max(24, w + 12);
}

/**
 * Ask Gemini vision to locate exact normalized [0..1000] red-pen teacher marks on one page.
 */
async function locateAnnotationsForPage({ ai, pageObj, totalPages, questionsSummary, feedbackLang, fallbackNotes }) {
  const langRule =
    feedbackLang === 'hinglish'
      ? 'Write short teacher notes and labels in concise Hinglish (Roman Hindi + English keywords).'
      : feedbackLang === 'hi'
        ? 'If the sheet has Hindi answers, write notes in clear Hindi (Devanagari); otherwise concise English.'
        : 'Write short teacher notes and labels in concise English (keep Hindi corrections in Devanagari when needed).';

  const schema = {
    type: 'object',
    properties: {
      circles: {
        type: 'array',
        description: 'Red oval circles around wrong answers, incorrect words, wrong MCQ options, or spelling mistakes.',
        items: {
          type: 'object',
          properties: {
            ymin: { type: 'number', description: 'Top edge normalized 0..1000' },
            xmin: { type: 'number', description: 'Left edge normalized 0..1000' },
            ymax: { type: 'number', description: 'Bottom edge normalized 0..1000' },
            xmax: { type: 'number', description: 'Right edge normalized 0..1000' },
            kind: { type: 'string', description: 'wrong or spelling or review' },
            label: { type: 'string', description: 'Short correction label near the circle (max 28 chars), e.g. spelling: respiration or Tt' },
          },
          required: ['ymin', 'xmin', 'ymax', 'xmax', 'kind'],
        },
      },
      ticks: {
        type: 'array',
        description: 'Red checkmarks placed next to correct answers/steps.',
        items: {
          type: 'object',
          properties: {
            y: { type: 'number' },
            x: { type: 'number' },
            score: { type: 'string', description: 'Optional short mark beside tick like 1/1 or 2/2' },
          },
          required: ['y', 'x'],
        },
      },
      crosses: {
        type: 'array',
        description: 'Red X marks next to clearly incorrect answers/MCQs.',
        items: {
          type: 'object',
          properties: {
            y: { type: 'number' },
            x: { type: 'number' },
          },
          required: ['y', 'x'],
        },
      },
      underlines: {
        type: 'array',
        description: 'Wavy red underlines under misspelled words or weak/incomplete phrases.',
        items: {
          type: 'object',
          properties: {
            y: { type: 'number' },
            x1: { type: 'number' },
            x2: { type: 'number' },
            label: { type: 'string', description: 'Optional short correction tip (max 28 chars)' },
          },
          required: ['y', 'x1', 'x2'],
        },
      },
      grace: {
        type: 'array',
        description: 'Red G markers for exempted/grace questions.',
        items: {
          type: 'object',
          properties: {
            y: { type: 'number' },
            x: { type: 'number' },
          },
          required: ['y', 'x'],
        },
      },
      blanks: {
        type: 'array',
        description: 'Red left bracket for skipped/blank parts.',
        items: {
          type: 'object',
          properties: {
            y1: { type: 'number' },
            x: { type: 'number' },
            y2: { type: 'number' },
            label: { type: 'string' },
          },
          required: ['y1', 'x', 'y2'],
        },
      },
      notes: {
        type: 'array',
        description: 'Concise teacher margin notes for questions visible on THIS page only (max 8 items).',
        items: {
          type: 'object',
          properties: {
            q: { type: 'string', description: 'e.g. Q1-8, Q9, Spelling' },
            score: { type: 'string', description: 'e.g. 0/1, 2/3, No extra cut' },
            note: { type: 'string', description: 'Short actionable teacher note (1-2 sentences)' },
            label: { type: 'string', description: 'Optional spelling/correction keyword' },
          },
          required: ['q', 'score', 'note'],
        },
      },
    },
    required: ['circles', 'ticks', 'crosses', 'underlines', 'grace', 'blanks', 'notes'],
  };

  const prompt = [
    `This is Page ${pageObj.page} of ${totalPages} of a Class 10 student's handwritten answer sheet.`,
    'Locate exact, TIGHT bounding boxes and points in normalized 0..1000 coordinates (0=top/left, 1000=bottom/right) so a red-pen teacher overlay can be drawn directly over the student\'s handwriting.',
    'Precision rules:',
    '- Circle ONLY the specific wrong word, wrong formula, wrong MCQ letter, or single misspelled word tightly (height usually 25–65 units for one line, never wrap unrelated lines or blank margins).',
    '- For spelling mistakes set kind="spelling" and put the corrected spelling in label (max 24 chars, e.g. "respiration").',
    '- For wrong concepts/values/MCQ choices set kind="wrong" and put a brief fix label (max 26 chars, e.g. "Tt, not TT" or "Option B").',
    '- Place wavy red underlines tightly directly beneath weak/incomplete handwritten lines or secondary spelling errors (y = bottom baseline of that line).',
    '- Place red ticks (with short mark like "1/1", "2/2") just to the RIGHT of each correct answer/line.',
    '- Place red crosses just to the RIGHT of clearly wrong answers or MCQs.',
    '- Place grace "G" ONLY for explicitly exempted/waived questions.',
    '- In "notes", list ONLY the questions actually visible on THIS page (plus one "Spelling" entry if spelling mistakes exist on this page). Keep each note concise (max 22 words).',
    langRule,
    '',
    'Graded questions reference (use these exact marks):',
    questionsSummary,
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: [
      { type: 'text', text: prompt },
      { type: 'image', mime_type: 'image/jpeg', data: pageObj.jpegBase64 },
    ],
    store: false,
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    },
  });

  const raw = interaction.output_text?.trim() || '';
  const parsed = JSON.parse(sanitizeJsonText(raw));
  return {
    page: pageObj.page,
    circles: Array.isArray(parsed.circles) ? parsed.circles.slice(0, 24) : [],
    ticks: Array.isArray(parsed.ticks) ? parsed.ticks.slice(0, 28) : [],
    crosses: Array.isArray(parsed.crosses) ? parsed.crosses.slice(0, 16) : [],
    underlines: Array.isArray(parsed.underlines) ? parsed.underlines.slice(0, 20) : [],
    grace: Array.isArray(parsed.grace) ? parsed.grace.slice(0, 8) : [],
    blanks: Array.isArray(parsed.blanks) ? parsed.blanks.slice(0, 8) : [],
    notes: Array.isArray(parsed.notes) && parsed.notes.length
      ? parsed.notes.slice(0, 10)
      : (fallbackNotes || []),
  };
}

/**
 * Render one annotated teacher-style sheet (scan + SVG red marks + right margin notes).
 */
async function renderAnnotatedPageJpeg({ pageObj, totalPages, title, scoreLabel, marks }) {
  const w = pageObj.width;
  const h = pageObj.height;
  const canvasW = PAD_LEFT + w + MARGIN_WIDTH + PAD_RIGHT;
  const canvasH = TOP_BAR + h + BOTTOM_BAR;

  const toX = nx => (clamp(nx, 0, 1000) / 1000) * w;
  const toY = ny => (clamp(ny, 0, 1000) / 1000) * h;

  const overlayEls = [];

  // 1. Wobbly red circles (wrong answers & spelling mistakes)
  (marks.circles || []).forEach((c, idx) => {
    const x1 = toX(Math.min(c.xmin, c.xmax));
    const x2 = toX(Math.max(c.xmin, c.xmax));
    const y1 = toY(Math.min(c.ymin, c.ymax));
    const y2 = toY(Math.max(c.ymin, c.ymax));
    // Skip absurdly oversized boxes covering most of the page
    if (x2 - x1 > w * 0.92 && y2 - y1 > h * 0.7) return;
    const pad = 6;
    const bx1 = Math.max(3, x1 - pad);
    const by1 = Math.max(3, y1 - pad);
    const bx2 = Math.min(w - 3, x2 + pad);
    const by2 = Math.min(h - 3, y2 + pad);
    const isSpelling = String(c.kind || '').toLowerCase() === 'spelling';
    const d = wobblyOvalPath(bx1, by1, bx2, by2, 0.7 + idx * 0.9);
    overlayEls.push(
      `<path d="${d}" fill="${isSpelling ? 'rgba(220,38,38,0.06)' : 'rgba(192,40,45,0.04)'}" stroke="${RED}" stroke-width="${isSpelling ? 3.2 : 4.2}" stroke-linejoin="round" ${isSpelling ? 'stroke-dasharray="9 4"' : ''}/>`
    );
    if (c.label) {
      const lbl = String(c.label).trim().slice(0, 32);
      const fsSize = 16;
      const tw = approxTextWidth(lbl, fsSize);
      const lx = Math.min(Math.max(4, bx1), Math.max(4, w - tw - 6));
      const ly = by1 > 28 ? by1 - 24 : Math.min(h - 24, by2 + 6);
      overlayEls.push(
        `<rect x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" width="${tw.toFixed(1)}" height="22" rx="5" fill="#fffefae8" stroke="${RED_SOFT}" stroke-width="1"/>` +
        `<text x="${(lx + 6).toFixed(1)}" y="${(ly + 16).toFixed(1)}" font-family="${FONT_STACK}" font-size="${fsSize}" font-weight="700" fill="${RED}">${escXml(lbl)}</text>`
      );
    }
  });

  // 2. Wavy red underlines
  (marks.underlines || []).forEach(u => {
    const x1 = toX(u.x1);
    const x2 = toX(u.x2);
    const y = toY(u.y);
    overlayEls.push(
      `<path d="${wavyUnderlinePath(x1, x2, y)}" fill="none" stroke="${RED}" stroke-width="3" stroke-linecap="round"/>`
    );
    if (u.label) {
      const lbl = String(u.label).trim().slice(0, 28);
      const fsSize = 14;
      const tw = approxTextWidth(lbl, fsSize);
      const lx = Math.min(Math.max(4, Math.min(x1, x2)), Math.max(4, w - tw - 6));
      const ly = Math.min(h - 22, y + 5);
      overlayEls.push(
        `<rect x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" width="${tw.toFixed(1)}" height="19" rx="4" fill="#fffefae6"/>` +
        `<text x="${(lx + 5).toFixed(1)}" y="${(ly + 14).toFixed(1)}" font-family="${FONT_STACK}" font-size="${fsSize}" font-weight="600" fill="${RED}">${escXml(lbl)}</text>`
      );
    }
  });

  // 3. Red ticks
  (marks.ticks || []).forEach(t => {
    const x = clamp(toX(t.x), 8, w - 42);
    const y = clamp(toY(t.y), 20, h - 18);
    overlayEls.push(
      `<path d="M ${x.toFixed(1)} ${y.toFixed(1)} L ${(x + 10).toFixed(1)} ${(y + 12).toFixed(1)} L ${(x + 30).toFixed(1)} ${(y - 14).toFixed(1)}" fill="none" stroke="${RED}" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"/>`
    );
    if (t.score) {
      const sTxt = String(t.score).trim().slice(0, 10);
      const tw = approxTextWidth(sTxt, 15);
      const lx = Math.min(w - tw - 4, x + 34);
      const ly = Math.max(4, y - 13);
      overlayEls.push(
        `<rect x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" width="${tw.toFixed(1)}" height="20" rx="4" fill="#fffefae6"/>` +
        `<text x="${(lx + 5).toFixed(1)}" y="${(ly + 15).toFixed(1)}" font-family="${FONT_STACK}" font-size="15" font-weight="700" fill="${RED}">${escXml(sTxt)}</text>`
      );
    }
  });

  // 4. Red crosses
  (marks.crosses || []).forEach(xPt => {
    const x = clamp(toX(xPt.x), 14, w - 14);
    const y = clamp(toY(xPt.y), 14, h - 14);
    overlayEls.push(
      `<path d="M ${(x - 10).toFixed(1)} ${(y - 10).toFixed(1)} L ${(x + 10).toFixed(1)} ${(y + 10).toFixed(1)} M ${(x - 10).toFixed(1)} ${(y + 10).toFixed(1)} L ${(x + 10).toFixed(1)} ${(y - 10).toFixed(1)}" fill="none" stroke="${RED}" stroke-width="4.2" stroke-linecap="round"/>`
    );
  });

  // 5. Blank brackets
  (marks.blanks || []).forEach(b => {
    const x = clamp(toX(b.x), 8, w - 30);
    const y1 = clamp(toY(Math.min(b.y1, b.y2)), 6, h - 20);
    const y2 = clamp(toY(Math.max(b.y1, b.y2)), y1 + 16, h - 6);
    overlayEls.push(
      `<path d="M ${(x + 12).toFixed(1)} ${y1.toFixed(1)} L ${x.toFixed(1)} ${y1.toFixed(1)} L ${x.toFixed(1)} ${y2.toFixed(1)} L ${(x + 12).toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="${RED}" stroke-width="3.2" stroke-linecap="round"/>`
    );
    if (b.label) {
      const lbl = String(b.label).trim().slice(0, 22);
      const tw = approxTextWidth(lbl, 14);
      overlayEls.push(
        `<rect x="${(x + 16).toFixed(1)}" y="${(((y1 + y2) / 2) - 10).toFixed(1)}" width="${tw.toFixed(1)}" height="20" rx="4" fill="#fffefae6"/>` +
        `<text x="${(x + 21).toFixed(1)}" y="${(((y1 + y2) / 2) + 5).toFixed(1)}" font-family="${FONT_STACK}" font-size="14" font-weight="700" fill="${RED}">${escXml(lbl)}</text>`
      );
    }
  });

  // 6. Grace markers (G)
  (marks.grace || []).forEach(g => {
    const x = clamp(toX(g.x), 20, w - 20);
    const y = clamp(toY(g.y), 20, h - 20);
    overlayEls.push(
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="18" fill="#fffefae8" stroke="${RED}" stroke-width="3"/>` +
      `<text x="${x.toFixed(1)}" y="${(y + 7).toFixed(1)}" text-anchor="middle" font-family="${FONT_STACK}" font-size="22" font-weight="800" fill="${RED}">G</text>`
    );
  });

  const scanSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${overlayEls.join('')}</svg>`;
  const annotatedScan = await sharp(pageObj.pngBuffer)
    .composite([{ input: Buffer.from(scanSvg), top: 0, left: 0 }])
    .png()
    .toBuffer();

  // Build right-side margin panel + chrome SVG with adaptive sizing so notes never overflow
  const notes = Array.isArray(marks.notes) ? marks.notes : [];
  const marginX = PAD_LEFT + w + 28;
  const maxBodyHeight = h - 72;

  function layoutNotes(scale) {
    const qSize = Math.round(26 * scale);
    const sSize = Math.round(21 * scale);
    const nSize = Math.round(21 * scale);
    const lineH = Math.round(29 * scale);
    const maxChars = Math.max(22, Math.floor((MARGIN_WIDTH - 48) / (nSize * 0.56)));
    let curY = TOP_BAR + 68;
    const svgParts = [];
    for (const item of notes) {
      const q = String(item.q || 'Note').slice(0, 30);
      const sc = String(item.score || '').slice(0, 26);
      const wrapped = wrapText(item.note || '', maxChars);
      svgParts.push(
        `<text x="${marginX}" y="${curY}" font-family="${FONT_STACK}" font-size="${qSize}" font-weight="700" fill="${RED}">${escXml(q)}</text>`
      );
      curY += Math.round(30 * scale);
      if (sc) {
        svgParts.push(
          `<text x="${marginX}" y="${curY}" font-family="${FONT_STACK}" font-size="${sSize}" font-weight="600" fill="${RED}">${escXml(sc)}</text>`
        );
        curY += Math.round(28 * scale);
      }
      for (const ln of wrapped) {
        svgParts.push(
          `<text x="${marginX}" y="${curY}" font-family="${FONT_STACK}" font-size="${nSize}" fill="${RED}">${escXml(ln)}</text>`
        );
        curY += lineH;
      }
      if (item.label) {
        const lbl = `↳ ${String(item.label).slice(0, 38)}`;
        svgParts.push(
          `<text x="${marginX}" y="${curY}" font-family="${FONT_STACK}" font-size="${Math.max(13, Math.round(18 * scale))}" font-weight="700" fill="#991b1b">${escXml(lbl)}</text>`
        );
        curY += Math.round(26 * scale);
      }
      curY += Math.round(10 * scale);
      svgParts.push(
        `<line x1="${marginX}" y1="${curY}" x2="${canvasW - PAD_RIGHT}" y2="${curY}" stroke="${RED_SOFT}" stroke-width="1.5"/>`
      );
      curY += Math.round(28 * scale);
    }
    return { usedHeight: curY - (TOP_BAR + 68), svg: svgParts.join('') };
  }

  let layout = layoutNotes(1.0);
  if (layout.usedHeight > maxBodyHeight) {
    const ratio = Math.max(0.56, (maxBodyHeight / layout.usedHeight) * 0.96);
    layout = layoutNotes(ratio);
  }

  const safeTitle = String(title || 'Class 10 Report').slice(0, 72);
  const chromeSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${canvasH}">
      <rect width="${canvasW}" height="${canvasH}" fill="${PAPER}"/>
      <text x="${PAD_LEFT}" y="46" font-family="${FONT_STACK}" font-size="29" font-weight="700" fill="${INK}">${escXml(safeTitle)}</text>
      <text x="${canvasW - PAD_RIGHT}" y="46" text-anchor="end" font-family="${FONT_STACK}" font-size="22" font-weight="600" fill="${MUTED}">${escXml(scoreLabel)}   |   Page ${pageObj.page}/${totalPages}</text>
      <line x1="${PAD_LEFT}" y1="68" x2="${canvasW - PAD_RIGHT}" y2="68" stroke="${RULE}" stroke-width="2"/>
      <line x1="${PAD_LEFT + w + 14}" y1="${TOP_BAR}" x2="${PAD_LEFT + w + 14}" y2="${TOP_BAR + h}" stroke="${RED_SOFT}" stroke-width="2"/>
      <text x="${marginX}" y="${TOP_BAR + 34}" font-family="${FONT_STACK}" font-size="27" font-weight="700" fill="${RED}">Review notes</text>
      ${layout.svg}
      <text x="${PAD_LEFT}" y="${canvasH - 18}" font-family="${FONT_STACK}" font-size="18" font-weight="500" fill="${MUTED}">AI-assisted teacher-style review  |  Tick: accepted  ·  Solid circle: wrong  ·  Dashed circle: spelling  ·  X: incorrect  ·  G: grace</text>
    </svg>`;

  const finalJpeg = await sharp(Buffer.from(chromeSvg))
    .composite([{ input: annotatedScan, top: TOP_BAR, left: PAD_LEFT }])
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();

  return {
    jpegBuffer: finalJpeg,
    width: canvasW,
    height: canvasH,
    notes,
  };
}

/**
 * Full pipeline: render answer sheet pages → locate red-pen teacher marks with Gemini vision →
 * draw wobbly red circles, ticks, crosses, underlines, grace G, margin notes → save multi-page PDF.
 */
export async function buildAnnotatedReviewPdf({
  ai,
  answerBuffer,
  answerMimeType,
  outputPath,
  title,
  scoreLabel,
  questions,
  fallbackPages,
  feedbackLang = 'en',
  onProgress,
}) {
  if (onProgress) onProgress('Rendering answer-sheet pages for red-pen marking…', 62);
  const pages = await renderAnswerSheetPages(answerBuffer, answerMimeType);
  if (!pages.length) {
    throw new Error('Could not render any pages from the uploaded answer sheet.');
  }

  const questionsSummary = (questions || [])
    .slice(0, 60)
    .map(q => {
      const status = q.waiver ? 'GRACE' : (q.score >= q.max ? 'CORRECT' : (q.score > 0 ? 'PARTIAL' : 'WRONG'));
      const shortNote = String(q.note || '').replace(/\s+/g, ' ').slice(0, 110);
      return `Q${q.id} [${status} ${q.score}/${q.max}${q.tag ? ' · ' + q.tag : ''}]: ${shortNote}`;
    })
    .join('\n');

  const annotations = new Array(pages.length);
  const BATCH = 2; // Run 2 pages concurrently for fast + rate-limit-friendly vision marking
  for (let i = 0; i < pages.length; i += BATCH) {
    const slice = pages.slice(i, i + BATCH);
    if (onProgress) {
      const pct = 65 + Math.round((i / pages.length) * 20);
      onProgress(`Marking red-pen circles, ticks & spelling errors (page ${i + 1}${slice.length > 1 ? `–${i + slice.length}` : ''} of ${pages.length})…`, pct);
    }
    const results = await Promise.all(
      slice.map(async p => {
        const fb = fallbackPages?.find(fp => Number(fp.page) === p.page)?.items || [];
        try {
          return await locateAnnotationsForPage({
            ai,
            pageObj: p,
            totalPages: pages.length,
            questionsSummary,
            feedbackLang,
            fallbackNotes: fb,
          });
        } catch (err) {
          console.warn(`[annotator] page ${p.page} vision pass fell back to margin notes:`, err?.message);
          return {
            page: p.page,
            circles: [],
            ticks: [],
            crosses: [],
            underlines: [],
            grace: [],
            blanks: [],
            notes: fb.length
              ? fb
              : [{ q: `Page ${p.page}`, score: 'Reviewed', note: 'See full report for question-by-question marks and model answers.' }],
          };
        }
      })
    );
    results.forEach((r, idx) => {
      annotations[i + idx] = r;
    });
  }

  if (onProgress) onProgress('Composing annotated teacher-review PDF…', 88);
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`${title} - Annotated Review`);
  pdfDoc.setAuthor('Class 10 Report Library · AI Teacher Review');

  const reviewPages = [];
  for (let i = 0; i < pages.length; i++) {
    const rendered = await renderAnnotatedPageJpeg({
      pageObj: pages[i],
      totalPages: pages.length,
      title,
      scoreLabel,
      marks: annotations[i],
    });
    const img = await pdfDoc.embedJpg(rendered.jpegBuffer);
    // Scale cleanly to PDF points (~150 DPI aesthetic)
    const pdfPage = pdfDoc.addPage([rendered.width * 0.5, rendered.height * 0.5]);
    pdfPage.drawImage(img, {
      x: 0,
      y: 0,
      width: rendered.width * 0.5,
      height: rendered.height * 0.5,
    });
    reviewPages.push({
      page: pages[i].page,
      items: (rendered.notes || []).map(it => ({
        q: String(it.q || ''),
        score: String(it.score || ''),
        note: String(it.note || ''),
        ...(it.label ? { label: String(it.label) } : {}),
      })),
    });
  }

  const pdfBytes = await pdfDoc.save();
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, pdfBytes);

  return { pageCount: pages.length, reviewPages, byteSize: pdfBytes.length };
}
