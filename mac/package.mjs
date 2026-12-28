import { readFileSync, writeFileSync, cpSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2];
if (!root) throw new Error('Provide a new output directory.');
mkdirSync(root);
cpSync('THIRD-PARTY-NOTICES.txt',join(root,'THIRD-PARTY-NOTICES.txt'));
for (const name of ['Start Beat Buddy.command', 'READ ME.txt']) cpSync(join('mac',name), join(root,name));
const studio = join(root, 'Studio');
mkdirSync(studio);
for (const path of ['public','package.json','server.mjs','ai-client.mjs','budget.mjs']) cpSync(path,join(studio,path),{recursive:true});
const html = join(studio,'public/index.html');
writeFileSync(html,readFileSync(html,'utf8').replace('<body>', '<body>\n  <div class="mac-beta" role="note">THIS IS IN BETA AND VERY LIKELY BROKEN</div>'));
const css = join(studio,'public/sleeve.css');
writeFileSync(css,readFileSync(css,'utf8') + `
.mac-beta { padding:7px 12px; text-align:center; font:bold 13px/1.35 -apple-system,sans-serif; background:#ffcd5b; color:#172e31 }
#drag-part,#drag-midi {display:none!important}
`);
const app = join(studio,'public/app.js');
writeFileSync(app,readFileSync(app,'utf8').replaceAll('Ctrl+C','Command+C'));
