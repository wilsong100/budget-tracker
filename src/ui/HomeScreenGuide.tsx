import { buildTarget } from '../build-target';
import { showHomeScreenGuide } from '../pwa/install';

/**
 * How to install on iPhone and iPad. A Home Screen app there keeps its own storage, apart from
 * Safari's, so it's best added before setup, and anyone with a budget must take a backup across.
 */
export function HomeScreenGuide({ hasBudget }: { hasBudget: boolean }) {
  if (buildTarget() !== 'web' || !showHomeScreenGuide()) return null;
  return (
    <section class="panel" aria-labelledby="install-h">
      <h2 id="install-h">Add it to your Home Screen</h2>
      <p>
        It then opens like any other app, works with no signal, and Safari won’t clear your budget
        after a week away.
      </p>
      {hasBudget && (
        <p>
          <strong>Back up your budget first.</strong> The Home Screen app starts empty, so choose
          “Restore” there and pick your backup.
        </p>
      )}
      <ol>
        <li>Tap the Share button in your browser.</li>
        <li>Choose “Add to Home Screen”, then “Add”.</li>
        <li>Open Budget planner from your Home Screen.</li>
      </ol>
    </section>
  );
}
