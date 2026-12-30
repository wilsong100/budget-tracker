// Copies a finished build into a checkout of decision-tools:
//   node scripts/publish-to-site.mjs <path-to-decision-tools>
// The web app goes under site/. The sync module goes under worker/, never site/, so it is only
// ever served to licence holders.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { addCard } from './site-card.mjs';

const target = process.argv[2];
if (!target) throw new Error('Give the path to a decision-tools checkout.');
const root = resolve(target);
const homePath = join(root, 'site/index.html');
// Read and check everything before changing anything.
const home = addCard(readFileSync(homePath, 'utf8'));
const premium = readFileSync('dist/premium/premium.js');
readFileSync('dist/web/index.html');

const app = join(root, 'site/budget-planner');
rmSync(app, { recursive: true, force: true });
// A local sync trial leaves premium.js beside the web app: it must never go under site/.
cpSync('dist/web', app, { recursive: true, filter: (from) => !from.endsWith('premium.js') });
mkdirSync(join(root, 'worker/budget-planner'), { recursive: true });
writeFileSync(join(root, 'worker/budget-planner/premium.js'), premium);
writeFileSync(homePath, home);
console.log(`Published the budget planner into ${root}`);
