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

Reports may include a `reviewDate`, question-level part marks, grace-credit notes and a `documents` list. The Hindi report includes public PDF copies of the question paper and both answer sheets. Identifying details were removed from those copies. The original files remain unchanged.

The optional `annotationReview` field adds a handwriting review tab with a PDF link and page-by-page notes. The Hindi report includes a seven-page digitally annotated copy. Spelling suggestions do not incur separate deductions.

Difficulty is estimated from question format and marks. Rank, exam timing and peer statistics are unavailable unless supplied. Score percentage is shown in the Accuracy view.

Published reports and answer feedback are public. Review them for personal information before adding them.
