# Class 10 Report Library

A responsive, English-language library of sample-paper reports. The report dashboard includes a score gauge, feedback spotlight, subject and difficulty charts, comparison views, chapter groups, question grids, model solutions and re-attempt practice.

## Deploy to Vercel

1. Import this GitHub repository as a new Vercel project.
2. Select the Other framework preset if prompted.
3. Deploy from the repository root. The included `vercel.json` sets the build command and output directory.
4. Open the production URL shown by Vercel.

The project has no external dependencies, API keys, database or server-side user accounts.

## Run locally

Use Node.js 22, then run `npm run build` followed by `npm start`. Open the localhost address printed in the terminal.

## Add a report

1. Copy `reports/01.html` to `reports/02.html` using the next paper number. Update the title and the JSON in the `report-data` script, including each question's subject, chapter, marks, answer and feedback. Remove the previous review data if it is unavailable.
2. Add the paper's title, subject, chapters, score and maximum to `reports.json`. Add section scores when available.
3. Run `npm run build` and commit the source files and generated `index.html`. Vercel rebuilds the site when the connected branch changes.

Each report has a stable path such as `/reports/01.html`. Search, subject and chapter filters use the metadata in `reports.json`. Practice responses stay in the visitor's browser. The site has no automatic chat integration.

Reports may include a `reviewDate`, question-level part marks, grace-credit notes and a `documents` list. The Science and Hindi reports include public PDF copies of their question papers, answer scans and digitally marked reviews. Identifying details were removed from the shared copies. The original files remain unchanged.

The optional `annotationReview` field adds a handwriting review tab with a PDF link and page-by-page notes. Spelling suggestions do not incur separate deductions.

For each future sample-paper upload, add the question paper, answer scan and a digitally marked copy under `documents/<subject>-<number>/`. Check each response against the paper, record question-level scores and page notes, and reflect any requested syllabus grace in the report data. Add the marked PDF URL and page notes under `annotationReview`, add the source PDF links under `documents`, then build and publish the updated report. The helper `tools/annotate_handwriting.py` draws marks from `tools/reviews/*.json` and requires Python with Pillow and Poppler. Each future paper needs a separate review and repository update after its files are received. The site does not upload new files automatically.

Difficulty is estimated from question format and marks. Rank, exam timing and peer statistics are unavailable unless supplied. Score percentage is shown in the Accuracy view.

Published reports and answer feedback are public. Review them for personal information before adding them.
