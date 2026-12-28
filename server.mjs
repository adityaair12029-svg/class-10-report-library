import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { GoogleGenAI } from '@google/genai';
import { buildAnnotatedReviewPdf } from './tools/pdfAnnotator.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');
const builtInReportsDir = path.join(__dirname, 'reports');
const dataDir = path.join(__dirname, 'data');
const userReportsDir = path.join(dataDir, 'reports');
const uploadsDir = path.join(dataDir, 'uploads');

// Ensure dist exists
if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  execFileSync(process.execPath, [path.join(__dirname, 'build.cjs')], { stdio: 'inherit' });
}
fs.mkdirSync(userReportsDir, { recursive: true });
fs.mkdirSync(uploadsDir, { recursive: true });

const app = express();
app.use(express.json({ limit: '160mb' }));

// Allowed upload MIME types
const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);
const EXT_FOR_MIME = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
};

const VALID_REPORT_NUM = /^\d{1,4}$/;
const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB per file
const INLINE_SAFE_BYTES = 12 * 1024 * 1024; // Auto-compress files >12 MB before inline Gemini call

function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured on the server. Add your key in Settings > Secrets.');
    err.status = 500;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function formatDate(d = new Date()) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

function extractReportJsonFromHtml(html) {
  const match = html.match(/<script\s+id="report-data"\s+type="application\/json">([\s\S]*?)<\/script>/i);
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

function summarizeReport(full, meta = {}) {
  const qs = Array.isArray(full.questions) ? full.questions : [];
  const sectionMap = new Map();
  for (const q of qs) {
    const name = String(q.subject || full.subject || 'General').trim() || 'General';
    const cur = sectionMap.get(name) || { name, score: 0, maximum: 0 };
    cur.score += Number(q.score) || 0;
    cur.maximum += Number(q.max) || 0;
    sectionMap.set(name, cur);
  }
  const sections = meta.sections?.length
    ? meta.sections
    : [...sectionMap.values()].map(s => ({
        name: s.name,
        score: Number(s.score.toFixed(2)),
        maximum: Number(s.maximum.toFixed(2)),
      }));
  const totalScore = Number((meta.score ?? sections.reduce((a, s) => a + s.score, 0)).toFixed(2));
  const totalMax = Number((meta.maximum ?? sections.reduce((a, s) => a + s.maximum, 0)).toFixed(2));
  const chapters = meta.chapters?.length
    ? meta.chapters
    : [...new Set(qs.map(q => q.chapter).filter(Boolean))];
  const areas = meta.areas?.length ? meta.areas : sections.map(s => s.name);

  return {
    number: String(full.number || meta.number),
    title: String(full.title || meta.title || `Sample Paper ${full.number}`),
    subject: String(full.subject || meta.subject || 'General'),
    scope: String(full.scope || meta.scope || 'Full syllabus'),
    areas,
    chapters,
    score: totalScore,
    maximum: totalMax,
    sections,
    reviewDate: full.reviewDate || meta.reviewDate || formatDate(),
    source: meta.source || (full.source || 'builtin'),
    reviewNote: full.reviewNote || '',
    documents: Array.isArray(full.documents) ? full.documents : [],
    annotationReview: full.annotationReview || null,
    questions: qs,
  };
}

function loadBuiltInReports() {
  let manifest = [];
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'reports.json'), 'utf8')).reports || [];
  } catch {
    manifest = [];
  }
  const manifestMap = new Map(manifest.map(r => [String(r.number), r]));
  const result = [];
  if (fs.existsSync(builtInReportsDir)) {
    const files = fs.readdirSync(builtInReportsDir).filter(f => /^\d+\.html$/.test(f)).sort();
    for (const f of files) {
      const num = f.replace(/\.html$/, '');
      const html = fs.readFileSync(path.join(builtInReportsDir, f), 'utf8');
      const full = extractReportJsonFromHtml(html);
      if (full) {
        result.push(summarizeReport(full, { ...(manifestMap.get(num) || {}), source: 'builtin' }));
      }
    }
  }
  return result;
}

function loadUserReports() {
  const result = [];
  if (!fs.existsSync(userReportsDir)) return result;
  const files = fs.readdirSync(userReportsDir).filter(f => /^\d+\.json$/.test(f)).sort();
  for (const f of files) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(userReportsDir, f), 'utf8'));
      result.push(summarizeReport(raw, { source: raw.source || 'ai' }));
    } catch {
      // skip corrupt file
    }
  }
  return result;
}

function loadAllReports() {
  const builtIn = loadBuiltInReports();
  const user = loadUserReports();
  return [...builtIn, ...user].sort((a, b) => Number(a.number) - Number(b.number));
}

function nextPaperNumber() {
  const all = loadAllReports();
  const maxNum = all.reduce((m, r) => Math.max(m, Number(r.number) || 0), 0);
  const next = maxNum + 1;
  return next < 10 ? `0${next}` : String(next);
}

function validateUploadFile(file, label) {
  if (!file || typeof file !== 'object') {
    const err = new Error(`${label} is required.`);
    err.status = 400;
    throw err;
  }
  const mimeType = String(file.mimeType || '').toLowerCase();
  if (!ALLOWED_MIME.has(mimeType)) {
    const err = new Error(`${label} must be a PDF, PNG, JPEG, or WebP file.`);
    err.status = 400;
    throw err;
  }
  const base64 = String(file.data || '').replace(/^data:[^;]+;base64,/, '');
  if (!base64) {
    const err = new Error(`${label} file content is empty.`);
    err.status = 400;
    throw err;
  }
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length > MAX_FILE_BYTES) {
    const err = new Error(`${label} exceeds the 50 MB limit.`);
    err.status = 400;
    throw err;
  }
  return { mimeType, base64, buffer, name: String(file.name || label).slice(0, 120) };
}

/**
 * Keep the original upload intact for storage, while automatically compressing
 * oversized (>12 MB) PDFs or images so Gemini inline requests never fail on a 50 MB scan.
 */
async function compressForGemini(buffer, mimeType, base64) {
  if (buffer.length <= INLINE_SAFE_BYTES) {
    return { mimeType, base64, compressed: false };
  }
  if (mimeType === 'application/pdf') {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'c10-comp-'));
    try {
      const inPath = path.join(tmpDir, 'in.pdf');
      const outPath = path.join(tmpDir, 'out.pdf');
      fs.writeFileSync(inPath, buffer);
      for (const preset of ['/ebook', '/screen']) {
        execFileSync(
          'gs',
          [
            '-dSAFER',
            '-dBATCH',
            '-dNOPAUSE',
            '-dQUIET',
            '-sDEVICE=pdfwrite',
            '-dCompatibilityLevel=1.4',
            `-dPDFSETTINGS=${preset}`,
            '-dDetectDuplicateImages=true',
            '-dCompressFonts=true',
            `-sOutputFile=${outPath}`,
            inPath,
          ],
          { stdio: 'pipe', timeout: 120000 }
        );
        const outBuf = fs.readFileSync(outPath);
        if (outBuf.length <= INLINE_SAFE_BYTES || preset === '/screen') {
          return { mimeType: 'application/pdf', base64: outBuf.toString('base64'), compressed: true, byteSize: outBuf.length };
        }
      }
    } catch (err) {
      console.warn('[compressForGemini] PDF compression skipped:', err?.message);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  } else if (mimeType.startsWith('image/')) {
    try {
      const jpg = await sharp(buffer)
        .rotate()
        .flatten({ background: '#ffffff' })
        .resize({ width: 2200, height: 2800, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toBuffer();
      return { mimeType: 'image/jpeg', base64: jpg.toString('base64'), compressed: true, byteSize: jpg.length };
    } catch (err) {
      console.warn('[compressForGemini] Image compression skipped:', err?.message);
    }
  }
  return { mimeType, base64, compressed: false };
}

function sanitizeQuestions(rawQuestions, defaultSubject) {
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    throw new Error('The AI response did not include any graded questions.');
  }
  return rawQuestions.map((q, idx) => {
    const max = Math.max(0.5, Number(q.max) || 1);
    const rawScore = Number(q.score);
    const score = Number.isFinite(rawScore) ? Math.min(max, Math.max(0, Number(rawScore.toFixed(2)))) : 0;
    const options = Array.isArray(q.options) && q.options.length > 0 ? q.options.map(o => String(o)) : null;
    const correct = options && Number.isInteger(q.correct) && q.correct >= 0 && q.correct < options.length ? q.correct : null;
    const parts = Array.isArray(q.parts) && q.parts.length > 0
      ? q.parts.map(p => ({ label: String(p.label || ''), marks: String(p.marks || '') }))
      : undefined;
    const allowedTags = new Set(['', 'Concept', 'Calculation', 'Incomplete', 'Blank part', 'Other']);
    const tag = allowedTags.has(String(q.tag || '')) ? String(q.tag || '') : (score < max ? 'Other' : '');
    const out = {
      id: Number.isInteger(q.id) && q.id > 0 ? q.id : idx + 1,
      subject: String(q.subject || defaultSubject || 'General').trim() || 'General',
      chapter: String(q.chapter || 'General').trim() || 'General',
      max,
      score,
      prompt: String(q.prompt || `Question ${idx + 1}`).trim(),
      given: String(q.given || 'Not clearly visible / left blank.').trim(),
      answer: String(q.answer || '').trim(),
      note: String(q.note || '').trim(),
      tag,
      options,
      correct,
      waiver: Boolean(q.waiver),
      type: options ? 'Multiple choice' : (q.type === 'Mixed response' ? 'Mixed response' : 'Written response'),
    };
    if (parts) out.parts = parts;
    return out;
  });
}

// --- API Routes ---

app.get('/api/reports', (_req, res) => {
  try {
    const reports = loadAllReports();
    res.json({ reports });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to load reports.' });
  }
});

app.get('/api/reports/:number', (req, res) => {
  const num = String(req.params.number || '');
  if (!VALID_REPORT_NUM.test(num)) {
    return res.status(400).json({ error: 'Invalid report number.' });
  }
  const found = loadAllReports().find(r => r.number === num);
  if (!found) return res.status(404).json({ error: 'Report not found.' });
  res.json({ report: found });
});

app.get('/api/reports/:number/document/:file', (req, res) => {
  const num = String(req.params.number || '');
  const file = String(req.params.file || '');
  if (!VALID_REPORT_NUM.test(num) || !/^[a-zA-Z0-9._-]+$/.test(file)) {
    return res.status(400).json({ error: 'Invalid document path.' });
  }
  const targetDir = path.resolve(uploadsDir, num);
  const targetFile = path.resolve(targetDir, file);
  if (!targetFile.startsWith(targetDir + path.sep) || !fs.existsSync(targetFile)) {
    return res.status(404).json({ error: 'Document not found.' });
  }
  res.sendFile(targetFile);
});

app.delete('/api/reports/:number', (req, res) => {
  const num = String(req.params.number || '');
  if (!VALID_REPORT_NUM.test(num)) {
    return res.status(400).json({ error: 'Invalid report number.' });
  }
  const builtInPath = path.join(builtInReportsDir, `${num}.html`);
  if (fs.existsSync(builtInPath)) {
    return res.status(400).json({ error: 'Built-in sample reports cannot be deleted.' });
  }
  const userPath = path.resolve(userReportsDir, `${num}.json`);
  if (!userPath.startsWith(userReportsDir + path.sep) || !fs.existsSync(userPath)) {
    return res.status(404).json({ error: 'Report not found.' });
  }
  fs.unlinkSync(userPath);
  const docDir = path.resolve(uploadsDir, num);
  if (docDir.startsWith(uploadsDir + path.sep) && fs.existsSync(docDir)) {
    fs.rmSync(docDir, { recursive: true, force: true });
  }
  res.json({ ok: true });
});

app.post('/api/reports/import', (req, res) => {
  try {
    const incoming = req.body?.report;
    if (!incoming || typeof incoming !== 'object') {
      return res.status(400).json({ error: 'Missing report object.' });
    }
    const number = nextPaperNumber();
    const subject = String(incoming.subject || 'General').slice(0, 80);
    const questions = sanitizeQuestions(incoming.questions, subject);
    const saved = summarizeReport({
      number,
      title: String(incoming.title || `Imported Paper ${number}`).slice(0, 140),
      subject,
      scope: String(incoming.scope || 'Full syllabus').slice(0, 100),
      reviewDate: incoming.reviewDate || formatDate(),
      reviewNote: String(incoming.reviewNote || 'Imported report.').slice(0, 1000),
      documents: [],
      annotationReview: incoming.annotationReview || null,
      questions,
      source: 'imported',
    });
    fs.writeFileSync(path.join(userReportsDir, `${number}.json`), JSON.stringify(saved, null, 2));
    res.status(201).json({ report: saved });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Could not import report.' });
  }
});

// --- Async Job Store for AI Paper Checker (prevents proxy timeouts & empty JSON errors) ---
const gradingJobs = new Map();
const JOB_TTL_MS = 30 * 60 * 1000;

function cleanupOldJobs() {
  const now = Date.now();
  for (const [id, job] of gradingJobs.entries()) {
    if (now - job.updatedAt > JOB_TTL_MS) gradingJobs.delete(id);
  }
}

function updateJob(jobId, patch) {
  const cur = gradingJobs.get(jobId);
  if (!cur) return;
  Object.assign(cur, patch, { updatedAt: Date.now() });
}

function extractJsonObject(rawText) {
  let s = String(rawText || '').trim();
  if (!s) throw new Error('The AI grader returned an empty response. Please try clearer scans or smaller PDFs.');
  if (s.startsWith('```')) {
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  try {
    return JSON.parse(s);
  } catch {
    const first = s.indexOf('{');
    const last = s.lastIndexOf('}');
    if (first !== -1 && last > first) {
      return JSON.parse(s.slice(first, last + 1));
    }
    throw new Error('The AI grader returned malformed JSON. Please retry checking this paper.');
  }
}

function parseGeminiError(err, fallbackMessage = 'AI request failed.') {
  const rawBody = typeof err?.body === 'string' ? err.body : '';
  let apiErrMessage = '';
  let apiErrReason = '';
  if (rawBody) {
    try {
      const parsedErr = JSON.parse(rawBody);
      const item = Array.isArray(parsedErr) ? parsedErr[0] : parsedErr;
      apiErrMessage = item?.error?.message || '';
      const details = Array.isArray(item?.error?.details) ? item.error.details : [];
      const info = details.find(d => d?.reason);
      apiErrReason = info?.reason || '';
    } catch {
      // ignore non-JSON body
    }
  }
  const combined = `${apiErrReason} ${apiErrMessage} ${err?.message || ''}`;
  let status = Number(err?.statusCode || err?.status) || 500;
  let message = apiErrMessage || err?.message || fallbackMessage;
  if (
    status === 403 ||
    apiErrReason === 'API_KEY_INVALID' ||
    combined.includes('PERMISSION_DENIED') ||
    combined.includes('API_KEY_INVALID') ||
    combined.includes('API key not valid')
  ) {
    status = status === 403 ? 403 : 400;
    message = 'Invalid or unauthorized Gemini API key. Check your key in Settings > Secrets.';
  } else if (status === 429 || combined.includes('RESOURCE_EXHAUSTED') || combined.includes('too_many_requests')) {
    status = 429;
    message = 'AI rate limit or quota reached. Please wait ~30 seconds and try again.';
  } else if (combined.includes('GEMINI_API_KEY is not configured')) {
    message = 'GEMINI_API_KEY is not configured. Check your key in Settings > Secrets.';
  }
  return { status, message };
}

async function runCheckPaperJob({
  jobId,
  questionPaper,
  answerSheet,
  customTitle,
  subjectHint,
  scopeHint,
  graceNote,
  feedbackLang,
}) {
  try {
    updateJob(jobId, { status: 'running', stage: 'Connecting to Gemini AI and reading your PDFs…', progress: 18 });
    const ai = getAiClient();

    const langInstruction = feedbackLang === 'hinglish'
      ? 'Write teacher feedback notes, reviewNote, and handwriting review comments in friendly, encouraging Hinglish (Roman Hindi mixed with English technical terms).'
      : feedbackLang === 'hi'
        ? 'If the paper is in Hindi, write model answers and notes in clear Hindi (Devanagari); otherwise use clear English with Hindi terms where helpful.'
        : 'Write teacher feedback notes and review comments in clear, simple English (keep Hindi model answers in Devanagari for Hindi papers).';

    const systemInstruction = [
      'You are an experienced CBSE Class 10 board exam teacher checking a student\'s handwritten answer sheet against the provided question paper.',
      'Carefully read every question and mark every attempted/unattempted answer accurately.',
      'Award step-wise partial marks fairly where deserved (in 0.5 mark increments if appropriate).',
      'Tag deductions accurately using only one of: "" (for full marks or waiver), "Concept", "Calculation", "Incomplete", "Blank part", or "Other".',
      'Group questions into accurate Class 10 sections/subjects (e.g., Biology/Chemistry/Physics for Science; Reading/Grammar/Literature/Writing for Hindi/English; chapter topic group for Maths/Social Science).',
      'Flag spelling mistakes explicitly in notes (e.g. "Spelling tip: respiration") without extra deduction unless the rubric requires it.',
      'Produce concise page-by-page handwriting review notes (annotationPages) so nothing is missed.',
      'Keep model answers concise, crisp, and board-exam ready so the JSON stays compact and complete.',
      langInstruction,
      graceNote ? `Apply these student-requested grace/exemption rules carefully and set waiver=true where fully exempted:\n${graceNote}` : '',
    ].filter(Boolean).join('\n');

    const schema = {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short report title, e.g. Class 10 Science Sample Paper 02' },
        subject: { type: 'string', description: 'Main paper subject, e.g. Science, Mathematics, Hindi (A), English, Social Science' },
        scope: { type: 'string', description: 'Paper scope, e.g. Full syllabus or chapters covered' },
        reviewNote: { type: 'string', description: 'Concise overall teacher summary, marking policy, and key improvement tip' },
        questions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'integer' },
              subject: { type: 'string', description: 'Section name such as Biology, Chemistry, Physics, Reading, Grammar, Literature, Writing, Algebra, etc.' },
              chapter: { type: 'string', description: 'Chapter or topic name' },
              max: { type: 'number' },
              score: { type: 'number' },
              prompt: { type: 'string' },
              given: { type: 'string', description: 'Short summary of what the student actually wrote (or Left blank)' },
              answer: { type: 'string', description: 'Concise ideal board-style model answer' },
              note: { type: 'string', description: 'Specific teacher feedback explaining marks awarded/deducted and spelling tips' },
              tag: { type: 'string', description: 'One of: "", "Concept", "Calculation", "Incomplete", "Blank part", "Other"' },
              type: { type: 'string', description: 'Multiple choice, Written response, or Mixed response' },
              options: {
                type: 'array',
                items: { type: 'string' },
                description: 'MCQ options array if question is multiple choice, otherwise empty array',
              },
              correct: {
                type: 'integer',
                description: '0-based index of the correct MCQ option when options is non-empty, or -1 otherwise',
              },
              waiver: { type: 'boolean' },
            },
            required: ['id', 'subject', 'chapter', 'max', 'score', 'prompt', 'given', 'answer', 'note', 'tag', 'waiver'],
          },
        },
        annotationPages: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              page: { type: 'integer' },
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    q: { type: 'string' },
                    score: { type: 'string' },
                    note: { type: 'string' },
                    label: { type: 'string' },
                  },
                  required: ['q', 'score', 'note'],
                },
              },
            },
            required: ['page', 'items'],
          },
        },
      },
      required: ['title', 'subject', 'scope', 'reviewNote', 'questions', 'annotationPages'],
    };

    if (questionPaper.buffer.length > INLINE_SAFE_BYTES || answerSheet.buffer.length > INLINE_SAFE_BYTES) {
      updateJob(jobId, { stage: 'Optimizing large PDF(s) for AI grading…', progress: 26 });
    }
    const [qReady, aReady] = await Promise.all([
      compressForGemini(questionPaper.buffer, questionPaper.mimeType, questionPaper.base64),
      compressForGemini(answerSheet.buffer, answerSheet.mimeType, answerSheet.base64),
    ]);

    const qBlock = qReady.mimeType === 'application/pdf'
      ? { type: 'document', mime_type: 'application/pdf', data: qReady.base64 }
      : { type: 'image', mime_type: qReady.mimeType, data: qReady.base64 };

    const aBlock = aReady.mimeType === 'application/pdf'
      ? { type: 'document', mime_type: 'application/pdf', data: aReady.base64 }
      : { type: 'image', mime_type: aReady.mimeType, data: aReady.base64 };

    const promptParts = [
      'Document 1 below is the Question Paper (it may optionally include a solution key for reference — rely on Document 2 for the student\'s actual answers). Document 2 below is the Student Handwritten Answer Sheet.',
      customTitle ? `Suggested title: ${customTitle}` : '',
      subjectHint ? `Subject hint: ${subjectHint}` : '',
      scopeHint ? `Scope: ${scopeHint}` : '',
      'Grade EVERY question present in the question paper against the student\'s answer sheet. Output valid JSON matching the schema.',
    ].filter(Boolean).join('\n');

    updateJob(jobId, { stage: 'Grading every question & checking handwritten answers…', progress: 35 });

    let parsed;
    let lastParseErr;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: [
          { type: 'text', text: promptParts },
          { type: 'text', text: '--- DOCUMENT 1: QUESTION PAPER ---' },
          qBlock,
          { type: 'text', text: '--- DOCUMENT 2: STUDENT ANSWER SHEET ---' },
          aBlock,
        ],
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      });
      try {
        parsed = extractJsonObject(interaction.output_text);
        break;
      } catch (parseErr) {
        lastParseErr = parseErr;
        if (attempt === 1) {
          updateJob(jobId, { stage: 'Retrying grading for clean JSON output…', progress: 48 });
        }
      }
    }
    if (!parsed) throw lastParseErr || new Error('Could not parse AI grading output.');

    const number = nextPaperNumber();
    const docDir = path.join(uploadsDir, number);
    fs.mkdirSync(docDir, { recursive: true });

    const qFileName = `question-paper${EXT_FOR_MIME[questionPaper.mimeType] || '.pdf'}`;
    const aFileName = `answer-sheet${EXT_FOR_MIME[answerSheet.mimeType] || '.pdf'}`;
    const annotatedFileName = 'annotated-handwritten-review.pdf';
    fs.writeFileSync(path.join(docDir, qFileName), questionPaper.buffer);
    fs.writeFileSync(path.join(docDir, aFileName), answerSheet.buffer);

    const subject = subjectHint || String(parsed.subject || 'General').trim();
    const sanitizedQs = sanitizeQuestions(parsed.questions.map(q => ({
      ...q,
      options: Array.isArray(q.options) && q.options.length > 0 ? q.options : null,
      correct: typeof q.correct === 'number' && q.correct >= 0 ? q.correct : null,
    })), subject);

    const title = customTitle || String(parsed.title || `Class 10 ${subject} Paper ${number}`);
    const totalScore = Number(sanitizedQs.reduce((a, q) => a + q.score, 0).toFixed(2));
    const totalMax = Number(sanitizedQs.reduce((a, q) => a + q.max, 0).toFixed(2));
    const scoreLabel = `${totalScore}/${totalMax}`;

    const qUrl = `/api/reports/${number}/document/${qFileName}`;
    const aUrl = `/api/reports/${number}/document/${aFileName}`;
    const annotatedUrl = `/api/reports/${number}/document/${annotatedFileName}`;

    const fallbackPages = Array.isArray(parsed.annotationPages)
      ? parsed.annotationPages.map((p, idx) => ({
          page: Number(p.page) || idx + 1,
          items: Array.isArray(p.items) ? p.items.map(it => ({
            q: String(it.q || ''),
            score: String(it.score || ''),
            note: String(it.note || ''),
            ...(it.label ? { label: String(it.label) } : {}),
          })) : [],
        }))
      : [];

    // Generate teacher-style red-pen annotated PDF (circles on wrong/spelling, ticks, crosses, grace G, margin notes)
    let annotationReview = null;
    let annotatedCreated = false;
    try {
      const pdfRes = await buildAnnotatedReviewPdf({
        ai,
        answerBuffer: answerSheet.buffer,
        answerMimeType: answerSheet.mimeType,
        outputPath: path.join(docDir, annotatedFileName),
        title,
        scoreLabel,
        questions: sanitizedQs,
        fallbackPages,
        feedbackLang,
        onProgress: (stage, progress) => updateJob(jobId, { stage, progress }),
      });
      annotatedCreated = pdfRes.byteSize > 0;
      annotationReview = {
        url: annotatedUrl,
        pages: pdfRes.reviewPages.length ? pdfRes.reviewPages : fallbackPages,
      };
    } catch (annErr) {
      console.error('[check-paper][annotator]', annErr?.message || annErr);
      annotationReview = fallbackPages.length
        ? { url: aUrl, pages: fallbackPages }
        : null;
    }

    updateJob(jobId, { stage: 'Saving report to library…', progress: 95 });

    const documents = [
      ...(annotatedCreated ? [{ name: 'Annotated handwritten review (red-pen PDF)', url: annotatedUrl }] : []),
      { name: `Question paper · ${questionPaper.name}`, url: qUrl },
      { name: `Submitted answer sheet · ${answerSheet.name}`, url: aUrl },
    ];

    const fullReport = summarizeReport({
      number,
      title,
      subject,
      scope: scopeHint || String(parsed.scope || 'Full syllabus'),
      reviewDate: formatDate(),
      reviewNote: String(parsed.reviewNote || 'AI-assisted teacher-style review. Scores are estimates.'),
      documents,
      annotationReview,
      questions: sanitizedQs,
      source: 'ai',
    });

    fs.writeFileSync(path.join(userReportsDir, `${number}.json`), JSON.stringify(fullReport, null, 2));
    updateJob(jobId, {
      status: 'done',
      stage: annotatedCreated ? 'Paper checked & red-pen annotated PDF ready!' : 'Paper checked and saved!',
      progress: 100,
      report: fullReport,
      annotatedPdfUrl: annotatedCreated ? annotatedUrl : null,
    });
  } catch (err) {
    console.error('[check-paper]', err?.name, err?.statusCode || err?.status, err?.body || err?.message);
    const { message } = parseGeminiError(err, 'Failed to check paper with AI.');
    updateJob(jobId, {
      status: 'error',
      stage: 'Failed',
      progress: 0,
      error: message,
    });
  }
}

app.post('/api/check-paper', (req, res) => {
  cleanupOldJobs();
  try {
    const questionPaper = validateUploadFile(req.body?.questionPaper, 'Question paper');
    const answerSheet = validateUploadFile(req.body?.answerSheet, 'Answer sheet');
    const customTitle = String(req.body?.title || '').trim().slice(0, 140);
    const subjectHint = String(req.body?.subject || '').trim().slice(0, 80);
    const scopeHint = String(req.body?.scope || 'Full syllabus').trim().slice(0, 100);
    const graceNote = String(req.body?.graceNote || '').trim().slice(0, 2000);
    const feedbackLang = ['en', 'hi', 'hinglish'].includes(req.body?.feedbackLanguage)
      ? req.body.feedbackLanguage
      : 'en';

    const jobId = crypto.randomUUID();
    gradingJobs.set(jobId, {
      jobId,
      status: 'running',
      stage: 'Starting paper check…',
      progress: 8,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    // Fire background grading so the HTTP response returns instantly (zero proxy timeout)
    setImmediate(() => {
      runCheckPaperJob({
        jobId,
        questionPaper,
        answerSheet,
        customTitle,
        subjectHint,
        scopeHint,
        graceNote,
        feedbackLang,
      });
    });

    return res.status(202).json({
      jobId,
      status: 'running',
      stage: 'Starting paper check…',
      progress: 8,
    });
  } catch (err) {
    return res.status(err?.status || 400).json({ error: err.message || 'Invalid upload request.' });
  }
});

app.get('/api/check-paper/:jobId', (req, res) => {
  cleanupOldJobs();
  const job = gradingJobs.get(String(req.params.jobId || ''));
  if (!job) {
    return res.status(404).json({ error: 'Grading job not found or expired. Please submit again.' });
  }
  return res.json({
    jobId: job.jobId,
    status: job.status,
    stage: job.stage,
    progress: job.progress,
    ...(job.status === 'done' ? { report: job.report, annotatedPdfUrl: job.annotatedPdfUrl || null } : {}),
    ...(job.status === 'error' ? { error: job.error || 'Paper check failed.' } : {}),
  });
});

function sendGeminiError(res, err, fallbackMessage = 'AI request failed.') {
  console.error('[gemini]', err?.name, err?.statusCode || err?.status, err?.body || err?.message);
  const rawBody = typeof err?.body === 'string' ? err.body : '';
  let apiErrMessage = '';
  let apiErrReason = '';
  if (rawBody) {
    try {
      const parsedErr = JSON.parse(rawBody);
      const item = Array.isArray(parsedErr) ? parsedErr[0] : parsedErr;
      apiErrMessage = item?.error?.message || '';
      const details = Array.isArray(item?.error?.details) ? item.error.details : [];
      const info = details.find(d => d?.reason);
      apiErrReason = info?.reason || '';
    } catch {
      // ignore non-JSON body
    }
  }
  const combined = `${apiErrReason} ${apiErrMessage} ${err?.message || ''}`;
  let status = Number(err?.statusCode || err?.status) || 500;
  let message = apiErrMessage || err?.message || fallbackMessage;
  if (
    status === 403 ||
    apiErrReason === 'API_KEY_INVALID' ||
    combined.includes('PERMISSION_DENIED') ||
    combined.includes('API_KEY_INVALID') ||
    combined.includes('API key not valid')
  ) {
    status = status === 403 ? 403 : 400;
    message = 'Invalid or unauthorized Gemini API key. Check your key in Settings > Secrets.';
  } else if (status === 429 || combined.includes('RESOURCE_EXHAUSTED') || combined.includes('too_many_requests')) {
    status = 429;
    message = 'AI rate limit or quota reached. Please wait ~30 seconds and try again.';
  } else if (combined.includes('GEMINI_API_KEY is not configured')) {
    message = 'GEMINI_API_KEY is not configured. Check your key in Settings > Secrets.';
  }
  return res.status(status).json({ error: message });
}

// --- Multi-turn Gemini Chatbot (free-tier models) ---
const ALLOWED_CHAT_MODELS = new Set(['gemini-helium', 'gemini-3.5-flash-lite']);
const ROLE_INSTRUCTIONS = {
  tutor: 'You are a supportive CBSE Class 10 board exam tutor. Explain concepts clearly with step-by-step reasoning, examples, and exam tips. Match the student\'s language (English, Hindi, or Hinglish).',
  grader: 'You are a strict yet fair CBSE board examiner. Help students evaluate answers using marking-scheme keywords, step marks, and presentation tips.',
  revision: 'You are a rapid revision coach. Summarize topics into crisp bullet points, mnemonics, key formulas, and likely 1–3 mark exam questions.',
  hindi: 'You are a Class 10 Hindi (A) teacher. Answer literature, grammar (vyakaran), and writing questions in accurate, clear Devanagari Hindi with concise English explanations when helpful.',
};

app.post('/api/chat', async (req, res) => {
  try {
    const model = String(req.body?.model || 'gemini-helium');
    if (!ALLOWED_CHAT_MODELS.has(model)) {
      return res.status(400).json({ error: 'Selected model requires a paid API key. Use gemini-helium or gemini-3.5-flash-lite.' });
    }
    const role = String(req.body?.role || 'tutor');
    const customSys = String(req.body?.systemInstruction || '').trim().slice(0, 1200);
    const systemInstruction = customSys || ROLE_INSTRUCTIONS[role] || ROLE_INSTRUCTIONS.tutor;
    const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages.slice(-20) : [];
    const messages = rawMessages
      .filter(m => m && (m.role === 'user' || m.role === 'model') && String(m.text || '').trim())
      .map(m => ({ role: m.role, text: String(m.text).slice(0, 8000) }));

    if (!messages.length || messages[messages.length - 1].role !== 'user') {
      return res.status(400).json({ error: 'Provide a user message to send.' });
    }

    const thinkingReq = String(req.body?.thinkingLevel || '');
    const generationConfig = model === 'gemini-3.5-flash-lite'
      ? { thinking_level: 'minimal' }
      : (['minimal', 'low', 'medium', 'high'].includes(thinkingReq) ? { thinking_level: thinkingReq } : { thinking_level: 'low' });

    const input = messages.map(m =>
      m.role === 'user'
        ? { type: 'user_input', content: [{ type: 'text', text: m.text }] }
        : { type: 'model_output', content: [{ type: 'text', text: m.text }] }
    );

    const ai = getAiClient();
    const interaction = await ai.interactions.create({
      model,
      system_instruction: systemInstruction,
      input,
      generation_config: generationConfig,
      store: false,
    });

    const reply = interaction.output_text?.trim();
    if (!reply) throw new Error('No response returned by the model.');
    res.json({ reply, model });
  } catch (err) {
    sendGeminiError(res, err, 'Failed to get chat response.');
  }
});

// --- Analyze Documents & Files (.pdf, .docx, .xlsx, .pptx, text, image) ---
const DOC_MIME_MAP = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};
const ALLOWED_DOC_MIMES = new Set(Object.values(DOC_MIME_MAP));

app.post('/api/analyze-doc', async (req, res) => {
  try {
    const file = req.body?.file;
    if (!file || typeof file !== 'object') {
      return res.status(400).json({ error: 'Please upload a file to analyze.' });
    }
    const name = String(file.name || 'document').slice(0, 140);
    const ext = path.extname(name).toLowerCase();
    let mimeType = String(file.mimeType || '').toLowerCase();
    if (!ALLOWED_DOC_MIMES.has(mimeType) && DOC_MIME_MAP[ext]) {
      mimeType = DOC_MIME_MAP[ext];
    }
    if (!ALLOWED_DOC_MIMES.has(mimeType)) {
      return res.status(400).json({ error: 'Supported formats: PDF, DOCX, XLSX, PPTX, TXT, CSV, PNG, JPG, WebP.' });
    }
    const base64 = String(file.data || '').replace(/^data:[^;]+;base64,/, '');
    if (!base64) return res.status(400).json({ error: 'Uploaded file is empty.' });
    const buf = Buffer.from(base64, 'base64');
    if (buf.length > MAX_FILE_BYTES) {
      return res.status(400).json({ error: 'File exceeds the 50 MB limit.' });
    }

    const mode = ['summary', 'extract', 'qa'].includes(req.body?.mode) ? req.body.mode : 'summary';
    const question = String(req.body?.question || '').trim().slice(0, 2000);
    const prompt = mode === 'extract'
      ? `Analyze the attached file "${name}" and extract all structured data clearly (tables, headings, key numbers, dates, formulas, questions & marks) using clean formatted Markdown tables and bullet lists.${question ? `\nFocus on: ${question}` : ''}`
      : mode === 'qa'
        ? `Answer the following question strictly grounded in the attached file "${name}". Quote relevant sections/numbers where helpful and say clearly if the file does not contain the answer.\n\nQuestion: ${question || 'What are the most important details in this file?'}`
        : `Summarize the attached file "${name}" into: (1) Brief Overview, (2) Key Points & Takeaways, (3) Important Terms / Formulas / Facts, and (4) Recommended Study or Action Items.${question ? `\nAdditional focus: ${question}` : ''}`;

    const ready = (mimeType === 'application/pdf' || mimeType.startsWith('image/'))
      ? await compressForGemini(buf, mimeType, base64)
      : { mimeType, base64 };

    const fileBlock = mimeType === 'text/plain' || mimeType === 'text/csv'
      ? { type: 'text', text: `--- FILE CONTENT (${name}) ---\n${buf.toString('utf8').slice(0, 120000)}` }
      : ready.mimeType.startsWith('image/')
        ? { type: 'image', mime_type: ready.mimeType, data: ready.base64 }
        : { type: 'document', mime_type: ready.mimeType, data: ready.base64 };

    const ai = getAiClient();
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        { type: 'text', text: prompt },
        fileBlock,
      ],
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const result = interaction.output_text?.trim();
    if (!result) throw new Error('The analyzer returned an empty response.');
    res.json({ result, fileName: name, mimeType });
  } catch (err) {
    sendGeminiError(res, err, 'Failed to analyze document.');
  }
});

// --- Smart Semantic Search & Match (gemini-embedding-2 + cosine similarity) ---
const embeddingCache = new Map();

function cosineSim(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

async function embedOne(ai, content) {
  const res = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    contents: [content],
  });
  return res.embeddings?.[0]?.values || [];
}

function buildSearchCorpus() {
  const reports = loadAllReports();
  const docs = [];
  for (const r of reports) {
    for (const q of (r.questions || [])) {
      const text = `Paper ${r.number} (${r.subject}) - ${q.subject} - ${q.chapter}. Q${q.id}: ${q.prompt}. Answer: ${q.answer}. Student: ${q.given}. Feedback: ${q.note}`;
      docs.push({
        key: `${r.number}:${q.id}:${text.length}`,
        paper: r.number,
        paperTitle: r.title,
        paperSource: r.source,
        id: q.id,
        subject: q.subject || r.subject,
        chapter: q.chapter || 'General',
        score: q.score,
        max: q.max,
        tag: q.tag || '',
        prompt: q.prompt || '',
        given: q.given || '',
        note: q.note || '',
        answer: q.answer || '',
        text,
      });
    }
  }
  return docs;
}

app.post('/api/semantic-search', async (req, res) => {
  try {
    const query = String(req.body?.query || '').trim().slice(0, 1000);
    const media = req.body?.media; // optional { mimeType, data } for image/audio query
    if (!query && !media?.data) {
      return res.status(400).json({ error: 'Enter a search query or attach an image/audio clip.' });
    }
    const ai = getAiClient();

    let queryInput;
    if (media?.data && media?.mimeType) {
      const allowedMedia = new Set(['image/png', 'image/jpeg', 'image/webp', 'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/ogg', 'audio/webm']);
      const mm = String(media.mimeType).toLowerCase();
      if (!allowedMedia.has(mm)) {
        return res.status(400).json({ error: 'Supported media queries: PNG, JPG, WebP, MP3, WAV, OGG, WebM.' });
      }
      const b64 = String(media.data).replace(/^data:[^;]+;base64,/, '');
      if (Buffer.from(b64, 'base64').length > 10 * 1024 * 1024) {
        return res.status(400).json({ error: 'Media query exceeds 10 MB limit.' });
      }
      queryInput = query ? { parts: [{ text: query }, { inlineData: { data: b64, mimeType: mm } }] } : { inlineData: { data: b64, mimeType: mm } };
    } else {
      queryInput = query;
    }

    const qVec = await embedOne(ai, queryInput);
    if (!qVec.length) throw new Error('Could not compute query embedding.');

    const corpus = buildSearchCorpus();
    const missing = corpus.filter(d => !embeddingCache.has(d.key));
    // Embed missing items in small parallel batches
    const BATCH = 6;
    for (let i = 0; i < missing.length; i += BATCH) {
      const slice = missing.slice(i, i + BATCH);
      const vecs = await Promise.all(slice.map(d => embedOne(ai, d.text)));
      slice.forEach((d, idx) => {
        if (vecs[idx]?.length) embeddingCache.set(d.key, vecs[idx]);
      });
    }

    const limit = Math.min(25, Math.max(3, Number(req.body?.limit) || 12));
    const matches = corpus
      .map(d => {
        const vec = embeddingCache.get(d.key);
        const similarity = vec ? cosineSim(qVec, vec) : 0;
        const { text: _t, key: _k, ...pub } = d;
        return { ...pub, similarity: Number((similarity * 100).toFixed(1)) };
      })
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, limit);

    res.json({ matches, indexedCount: corpus.length, newlyEmbedded: missing.length });
  } catch (err) {
    sendGeminiError(res, err, 'Semantic search failed.');
  }
});

// --- Web Research (free-tier Search Grounding via gemini-helium) ---
app.post('/api/web-research', async (req, res) => {
  try {
    const query = String(req.body?.query || '').trim().slice(0, 1500);
    if (!query) return res.status(400).json({ error: 'Enter a research topic or question.' });
    const ai = getAiClient();
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: 'Conduct thorough, accurate web research on the user\'s topic. Present a structured report with Overview, Key Findings, Important Details / Facts, and Practical Exam/Study Takeaways.',
      input: query,
      tools: [{ type: 'google_search' }],
      store: false,
    });
    const text = interaction.output_text?.trim() || '';
    const seenUrls = new Set();
    const sources = [];
    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url && !seenUrls.has(ann.url)) {
                seenUrls.add(ann.url);
                sources.push({ url: ann.url, title: ann.title || ann.url });
              }
            }
          }
        }
      }
    }
    res.json({ report: text, sources });
  } catch (err) {
    sendGeminiError(res, err, 'Web research failed.');
  }
});

// Serve static built site from dist
app.use(express.static(distDir, { extensions: ['html'] }));

// Express JSON error handler (ensures PayloadTooLarge / bad JSON returns JSON, never HTML)
app.use((err, req, res, next) => {
  if (!err) return next();
  if (req.path.startsWith('/api/')) {
    const status = err.type === 'entity.too.large' ? 413 : (Number(err.status) || 400);
    const msg = err.type === 'entity.too.large'
      ? 'Uploaded files are too large together (limit 50 MB per file / ~100 MB total). Please compress the PDFs and try again.'
      : (err.message || 'Invalid request payload.');
    return res.status(status).json({ error: msg });
  }
  return next(err);
});

// Fallback 404 handler (Express 5 compatible)
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API route not found.' });
  }
  res.status(404).sendFile(path.join(distDir, 'index.html'));
});

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
app.listen(PORT, HOST, () => {
  console.log(`Class 10 Report Library listening on http://${HOST}:${PORT}`);
});
