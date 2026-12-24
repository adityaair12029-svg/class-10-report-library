# Class 10 Report Library

A responsive, English-language library of sample-paper reports. The first report includes subject and chapter analysis, question feedback, model solutions and re-attempt practice.

## Deploy to Vercel

1. Import this GitHub repository as a new Vercel project.
2. Select the Other framework preset if prompted.
3. Deploy from the repository root. The included `vercel.json` sets the build command and output directory.
4. Open the production URL shown by Vercel.

The project has no external dependencies, API keys, database or server-side user accounts.

## Run locally

Use Node.js 22, then run `npm run build` followed by `npm start`. Open the localhost address printed in the terminal.

## Add a report

1. Save a complete report page as `reports/02.html` using the next paper number.
2. Add its title, subject, chapters, score and maximum to `reports.json`. Add section scores when available.
3. Include a link to `../index.html` in the report page.
4. Run `npm run build` and commit the source files and generated `index.html`. Vercel rebuilds the site when the connected branch changes.

Each report has a stable path such as `/reports/01.html`. Search, subject and chapter filters use the metadata in `reports.json`. Practice responses stay in the visitor's browser. The site has no automatic chat integration.

Published reports and answer feedback are public. Review them for personal information before adding them.
