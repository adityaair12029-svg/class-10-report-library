import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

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
app.use(express.json({ limit: '45mb' }));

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
const MAX_FILE_BYTES = 18 * 1024 * 1024; // 18 MB per file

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
    const err = new Error(`${label} exceeds the 18 MB limit.`);
    err.status = 400;
    throw err;
  }
  return { mimeType, base64, buffer, name: String(file.name || label).slice(0, 120) };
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

app.post('/api/check-paper', async (req, res) => {
  try {
    const questionPaper = validateUploadFile(req.body?.questionPaper, 'Question paper');
    const answerSheet = validateUploadFile(req.body?.answerSheet, 'Answer sheet');
    const customTitle = String(req.body?.title || '').trim().slice(0, 140);
    const subjectHint = String(req.body?.subject || '').trim().slice(0, 80);
    const scopeHint = String(req.body?.scope || 'Full syllabus').trim().slice(0, 100);
    const graceNote = String(req.body?.graceNote || '').trim().slice(0, 500);
    const feedbackLang = ['en', 'hi', 'hinglish'].includes(req.body?.feedbackLanguage)
      ? req.body.feedbackLanguage
      : 'en';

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
      'Produce realistic page-by-page handwriting review notes (annotationReview.pages) flagging spelling tips (without extra deduction unless rubric demands), missing steps, circled errors, and ticks for accepted answers.',
      langInstruction,
      graceNote ? `Apply these student-requested grace/exemption rules and set waiver=true where fully exempted: ${graceNote}` : '',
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
              given: { type: 'string', description: 'Summary of what the student actually wrote (or Left blank)' },
              answer: { type: 'string', description: 'Ideal board-style model answer' },
              note: { type: 'string', description: 'Specific teacher feedback explaining marks awarded/deducted' },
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

    const qBlock = questionPaper.mimeType === 'application/pdf'
      ? { type: 'document', mime_type: 'application/pdf', data: questionPaper.base64 }
      : { type: 'image', mime_type: questionPaper.mimeType, data: questionPaper.base64 };

    const aBlock = answerSheet.mimeType === 'application/pdf'
      ? { type: 'document', mime_type: 'application/pdf', data: answerSheet.base64 }
      : { type: 'image', mime_type: answerSheet.mimeType, data: answerSheet.base64 };

    const promptParts = [
      'Document 1 below is the Question Paper. Document 2 below is the Student Handwritten Answer Sheet.',
      customTitle ? `Suggested title: ${customTitle}` : '',
      subjectHint ? `Subject hint: ${subjectHint}` : '',
      scopeHint ? `Scope: ${scopeHint}` : '',
      'Grade EVERY question present in the question paper against the student\'s answer sheet. Output valid JSON matching the schema.',
    ].filter(Boolean).join('\n');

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
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new Error('The AI grader returned an empty response. Please try clearer scans or smaller PDFs.');
    }

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Error('The AI grader returned malformed JSON. Please retry checking this paper.');
    }

    const number = nextPaperNumber();
    const docDir = path.join(uploadsDir, number);
    fs.mkdirSync(docDir, { recursive: true });

    const qFileName = `question-paper${EXT_FOR_MIME[questionPaper.mimeType] || '.pdf'}`;
    const aFileName = `answer-sheet${EXT_FOR_MIME[answerSheet.mimeType] || '.pdf'}`;
    fs.writeFileSync(path.join(docDir, qFileName), questionPaper.buffer);
    fs.writeFileSync(path.join(docDir, aFileName), answerSheet.buffer);

    const subject = subjectHint || String(parsed.subject || 'General').trim();
    const sanitizedQs = sanitizeQuestions(parsed.questions.map(q => ({
      ...q,
      options: Array.isArray(q.options) && q.options.length > 0 ? q.options : null,
      correct: typeof q.correct === 'number' && q.correct >= 0 ? q.correct : null,
    })), subject);

    const qUrl = `/api/reports/${number}/document/${qFileName}`;
    const aUrl = `/api/reports/${number}/document/${aFileName}`;

    const annotationReview = Array.isArray(parsed.annotationPages) && parsed.annotationPages.length > 0
      ? {
          url: aUrl,
          pages: parsed.annotationPages.map((p, idx) => ({
            page: Number(p.page) || idx + 1,
            items: Array.isArray(p.items) ? p.items.map(it => ({
              q: String(it.q || ''),
              score: String(it.score || ''),
              note: String(it.note || ''),
              ...(it.label ? { label: String(it.label) } : {}),
            })) : [],
          })),
        }
      : null;

    const fullReport = summarizeReport({
      number,
      title: customTitle || String(parsed.title || `Class 10 ${subject} Paper ${number}`),
      subject,
      scope: scopeHint || String(parsed.scope || 'Full syllabus'),
      reviewDate: formatDate(),
      reviewNote: String(parsed.reviewNote || 'AI-assisted teacher-style review. Scores are estimates.'),
      documents: [
        { name: `Question paper · ${questionPaper.name}`, url: qUrl },
        { name: `Submitted answer sheet · ${answerSheet.name}`, url: aUrl },
      ],
      annotationReview,
      questions: sanitizedQs,
      source: 'ai',
    });

    fs.writeFileSync(path.join(userReportsDir, `${number}.json`), JSON.stringify(fullReport, null, 2));
    res.status(201).json({ report: fullReport });
  } catch (err) {
    console.error('[check-paper]', err);
    const status = err.status || (String(err.message || '').includes('API_KEY') ? 401 : 500);
    let message = err.message || 'Failed to check paper with AI.';
    if (status === 403 || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')) {
      message = 'Invalid or unauthorized Gemini API key. Check your key in Settings > Secrets.';
    } else if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
      message = 'AI quota limit reached. Please wait a moment and try again or check billing in Settings > Secrets.';
    }
    res.status(status).json({ error: message });
  }
});

// Serve static built site from dist
app.use(express.static(distDir, { extensions: ['html'] }));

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
