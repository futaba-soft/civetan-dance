import {
  resource_ref,
  target,
  first,
  atomic_action,
  visitor_plan,
  does,
  state_observation,
  predicate,
  expectation,
  url_string_pattern,
  type ResourceRef,
  type Target,
  type AtomicCommand,
  type EventQuery,
  type StreamQuery,
  type StateQuery,
} from '../dist/browser-ir.js';

interface PageValue { readonly page: unique symbol }
interface ResponseValue { readonly response: unique symbol }

const page = resource_ref<PageValue, 'page'>('page', 'page');
const anotherPage = resource_ref<ResponseValue, 'page'>('page', 'other page');
const response = resource_ref<ResponseValue, 'response'>('response', 'response');

declare let pageSlot: ResourceRef<PageValue, 'page'>;
pageSlot = page;
// @ts-expect-error ResourceRef<T> is invariant even when the runtime kind is the same
pageSlot = anotherPage;
// @ts-expect-error resource kinds cannot be interchanged
pageSlot = response;

const rows = target({ kind: 'css', selector: 'tr' }, { cardinality: 'many' });
const row = first(rows);
const one: Target<'strict-one'> = row;
void one;

atomic_action({ kind: 'click', target: row });
// @ts-expect-error actions require an explicitly strict target
atomic_action({ kind: 'click', target: rows });
// @ts-expect-error AtomicCommand is a closed union
const unknownCommand: AtomicCommand = { kind: 'double-click', target: row };
void unknownCommand;

const plan = does(visitor_plan('alice'), atomic_action({ kind: 'visit', url: url_string_pattern('/') }));
// @ts-expect-error Scenario collections are readonly
plan.actions.push(atomic_action({ kind: 'reload' }));
// @ts-expect-error Scenario visitors are readonly
plan.visitors.pop();

const title = state_observation<string>(page, { kind: 'title' }, 'title');
expectation(title, predicate<string>('is title', value => value.length > 0));
// @ts-expect-error the predicate value type must match the observation
expectation(title, predicate<number>('is number', value => value > 0));

const stateQuery: StateQuery = { kind: 'aria-snapshot' };
const eventQuery: EventQuery = { kind: 'request', method: 'POST' };
const streamQuery: StreamQuery = { kind: 'console', level: 'error' };
void stateQuery;
void eventQuery;
void streamQuery;
// @ts-expect-error state observation query is a closed union
const unknownStateQuery: StateQuery = { kind: 'html' };
// @ts-expect-error event observation query is a closed union
const unknownEventQuery: EventQuery = { kind: 'navigation' };
// @ts-expect-error stream observation query is a closed union
const unknownStreamQuery: StreamQuery = { kind: 'trace' };
void unknownStateQuery;
void unknownEventQuery;
void unknownStreamQuery;
