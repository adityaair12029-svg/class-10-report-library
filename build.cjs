const fs = require('node:fs');
const path = require('node:path');
const root = __dirname;
const reports = JSON.parse(fs.readFileSync(path.join(root, 'reports.json'), 'utf8')).reports;
const seen = new Set();
for (const report of reports) {
  if (!/^\d+$/.test(report.number) || seen.has(report.number)) throw new Error('Invalid or duplicate paper number');
  if (!Number.isFinite(report.score) || !Number.isFinite(report.maximum) || report.maximum <= 0 || report.score < 0 || report.score > report.maximum) throw new Error('Invalid score for ' + report.number);
  if (!fs.existsSync(path.join(root, 'reports', report.number + '.html'))) throw new Error('Missing report ' + report.number);
  seen.add(report.number);
}
const template = fs.readFileSync(path.join(root, 'library-template.html'), 'utf8');
const index = template.replace('__REPORT_DATA__', JSON.stringify(reports).replace(/</g, '\\u003c'));
fs.writeFileSync(path.join(root, 'index.html'), index);
const dist = path.join(root, 'dist');
fs.mkdirSync(path.join(dist, 'reports'), { recursive: true });
fs.cpSync(path.join(root, 'assets'), path.join(dist, 'assets'), { recursive: true });
if (fs.existsSync(path.join(root, 'documents'))) fs.cpSync(path.join(root, 'documents'), path.join(dist, 'documents'), { recursive: true });
if (fs.existsSync(path.join(root, 'public'))) {
  for (const name of fs.readdirSync(path.join(root, 'public'))) {
    if (name === 'assets') continue;
    const src = path.join(root, 'public', name);
    const dst = path.join(dist, name);
    fs.cpSync(src, dst, { recursive: true });
  }
}
fs.writeFileSync(path.join(dist, 'index.html'), index);
if (fs.existsSync(path.join(root, 'report.html'))) {
  fs.copyFileSync(path.join(root, 'report.html'), path.join(dist, 'report.html'));
}
for (const report of reports) {
  fs.copyFileSync(path.join(root, 'reports', report.number + '.html'), path.join(dist, 'reports', report.number + '.html'));
}
console.log('Built ' + reports.length + ' report(s) into dist.');
