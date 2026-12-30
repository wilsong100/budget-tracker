// The budget planner's card on the site's home page. The markers let a later publish replace it.
const START = '<!-- budget-planner card: written by the budget-tracker repo -->';
const END = '<!-- /budget-planner card -->';
const TEXT =
  'See what’s safe to spend today, after your bills and savings. Your budget stays on your device.';

const PLAIN = `<a class="tool" href="/budget-planner/">
        <h2>Budget planner</h2>
        <p>${TEXT}</p>
        <span class="go">Open the planner →</span>
      </a>`;

const RESTYLED = `<a class="tool" href="/budget-planner/" style="margin-top:16px">
        <div>
          <h3>Budget planner</h3>
          <p>${TEXT}</p>
        </div>
        <span class="open">Open the planner <svg class="ar"><use href="#arr"/></svg></span>
      </a>`;

export function addCard(html) {
  const bare = html.replace(new RegExp(`\\n[ \\t]*${START}[\\s\\S]*?${END}`), '');
  const found = /<a class="tool" href="\/let-or-sell\/">[\s\S]*?<\/a>/.exec(bare);
  if (!found) throw new Error('The home page has no Let or Sell card to put ours after.');
  const card = found[0].includes('class="open"') ? RESTYLED : PLAIN;
  const at = found.index + found[0].length;
  return `${bare.slice(0, at)}\n      ${START}\n      ${card}\n      ${END}${bare.slice(at)}`;
}
