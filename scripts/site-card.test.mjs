import { describe, expect, it } from 'vitest';
import { addCard } from './site-card.mjs';

const OLD = `<div class="tools">
  <a class="tool" href="/let-or-sell/">
    <h2>Let or Sell</h2>
    <span class="go">Open the calculator →</span>
  </a>
</div>`;

const NEW = `<section id="tools">
  <a class="tool" href="/let-or-sell/">
    <div><h3>Let or Sell</h3></div>
    <span class="open">Open the calculator</span>
  </a>
  <p class="soon">More on the way.</p>
</section>`;

describe('addCard', () => {
  it('puts the card after Let or Sell, in the page’s own markup', () => {
    const old = addCard(OLD);
    expect(old).toContain('<h2>Budget planner</h2>');
    expect(old.indexOf('Budget planner')).toBeGreaterThan(old.indexOf('Let or Sell'));
    const restyled = addCard(NEW);
    expect(restyled).toContain('<h3>Budget planner</h3>');
    expect(restyled.indexOf('Budget planner')).toBeLessThan(restyled.indexOf('class="soon"'));
  });

  it('changes nothing the second time', () => {
    for (const page of [OLD, NEW]) expect(addCard(addCard(page))).toBe(addCard(page));
  });

  it('follows the page when it is restyled', () => {
    const published = addCard(OLD);
    const card = published.slice(published.indexOf('<!-- budget-planner card'));
    const restyled = NEW.replace(
      '<p class="soon">',
      `${card.replace('</div>', '')}<p class="soon">`,
    );
    const again = addCard(restyled);
    expect(again).toContain('<h3>Budget planner</h3>');
    expect(again).not.toContain('<h2>Budget planner</h2>');
  });

  it('refuses a page it does not recognise', () => {
    expect(() => addCard('<p>Hello</p>')).toThrow(/Let or Sell/);
  });
});
