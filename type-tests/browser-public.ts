// The names a spec's own helpers need. A table of steps is the ordinary reason to write one of
// these down, and until these were exported the only way to say it was surgery on Visitor.
import {
  browse,
  button,
  click,
  show,
  visit,
  type Action,
  type Expectation,
  type Scenario,
  type Target,
} from '../dist/browser-public.js';

const save: Target<'strict-one'> = button('Save');
const steps: Action[] = [visit('/profile'), click(save)];
const expectations: Expectation<boolean>[] = [show(save)];
const scenario: Scenario = browse().does(...steps);

void scenario;
void expectations;
