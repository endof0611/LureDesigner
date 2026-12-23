// index.html's Content-Security-Policy names its script by hash, so the browser runs that script and no other. After
// any change to the script the hash must be written again, or the browser refuses the script and the page is dead:
//   npm run csp                          writes the hash of the script as it is now
//   node tools/csp-hash.js --check       only checks it (before the tests and before every Cloudflare deploy)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = path.join(__dirname, '..', 'index.html');
const STALE = 'index.html: the script changed but the hash in its Content-Security-Policy did not, so browsers would refuse to run it. Run: npm run csp';

// The page's text, the hash its policy names and the one its script has
function read(file = FILE) {
  const html = fs.readFileSync(file, 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/);
  const policy = html.match(/script-src '(sha256-[^']*)'/);
  // "<script" anywhere else, even in a comment, could be taken for the start of the script
  if (!script || html.match(/<script/gi).length !== 1 || !policy)
    throw new Error("index.html: expected \"<script\" exactly once (comments too) and a policy with script-src 'sha256-…'");
  // The browser reads CRLF as LF before it hashes (a Windows checkout may have CRLF)
  const text = script[1].replace(/\r\n?/g, '\n');
  return { html, named: policy[1], actual: 'sha256-' + crypto.createHash('sha256').update(text, 'utf8').digest('base64') };
}

function check(file) {
  const { named, actual } = read(file);
  if (named !== actual) throw new Error(STALE);
}

function write(file = FILE) {
  const { html, named, actual } = read(file);
  if (named !== actual) fs.writeFileSync(file, html.replace("script-src '" + named + "'", () => "script-src '" + actual + "'"));
  return named !== actual;
}

// Playwright's globalSetup calls the export: a stale hash stops the run at once instead of failing every test
module.exports = () => check();
Object.assign(module.exports, { check, write });

if (require.main === module) {
  try {
    if (process.argv.includes('--check')) { check(); console.log('index.html: script hash is up to date'); }
    else console.log('index.html: script hash ' + (write() ? 'updated' : 'already up to date'));
  } catch (e) { console.error(e.message); process.exit(1); }
}
