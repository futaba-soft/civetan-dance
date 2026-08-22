import {
  any,
  reject,
  reject_with,
  have_size,
  have_length,
  be,
  eq,
  eq_strict,
  include_properties,
  matching,
  should,
  should_not
} from '#civetan';

declare const text: string;
declare const status: 'open' | 'closed';
declare const result: { status: string; count: number };
declare const values: number[];
declare const map: Map<string, number>;
declare const set: Set<string>;

should(text, eq('x'));
should(status, eq('open'));
should(status, eq_strict('open'));
should(status, be('open'));
should(result, eq({ status: 'ok', count: 1 }));
should(values, eq([1, 2]));
should(map, eq(new Map([['a', 1]])));
should(set, eq(new Set(['a'])));
should(result, eq({ status: matching(/^o/), count: any(Number) }));

// @ts-expect-error expected literal is outside the actual union
should(status, eq('unknown'));
// @ts-expect-error identity matcher is outside the actual union
should(status, be('unknown'));
// @ts-expect-error nested property has the wrong type
should(result, eq({ status: 'ok', count: 'one' }));
// @ts-expect-error Map value has the wrong type
should(map, eq(new Map([['a', 'one']])));

declare const requiredCriteria: { limit: number; offset: number };
declare const optionalCriteria: { limit?: number; offset?: number };
declare const wrongCriteria: { limit?: string };
declare const unrelated: { name: string };

should(requiredCriteria, include_properties({ limit: 10 }));
should(optionalCriteria, include_properties({ limit: 10, offset: 1 }));
should(optionalCriteria, include_properties({ limit: any(Number) }));

// @ts-expect-error optional property has the wrong type
should(wrongCriteria, include_properties({ limit: 10 }));
// @ts-expect-error actual has no compatible expected property
should(unrelated, include_properties({ limit: 10 }));

// Nested literal unions. This came from porting es-toolkit's partition: widening a nested
// element pushes a valid expected value outside the union and rejects it.
declare const pairs: [truthy: (1 | 2 | 3 | 4 | 5)[], falsy: (1 | 2 | 3 | 4 | 5)[]];
declare const rows: (1 | 2 | 3)[][];

should(pairs, eq([[2, 4], [1, 3, 5]]));
should(rows, eq([[1, 2], [3]]));

// @ts-expect-error nested literal is outside the actual union
should(rows, eq([[1, 9], [3]]));
// @ts-expect-error nested element has the wrong type
should(values, eq(['a']));

// it.skip can omit the body. This keeps cases that do not run in an environment in the list,
// as used by the README's "Keep environment-dependent cases without deleting them."
declare const cases: import('#civetan').Subject<number>;
cases.skip('not in this environment');
cases.skip('has one', v => v);

// The implementation answers nullish values with a?.length, so the type accepts them too. This came
// from porting ni's catalog: match the length of something that may not be found, including that case.
declare const maybeList: string[] | undefined;
declare const maybeSet: Set<string> | null;
should(maybeList, have_length(2));
should(maybeSet, have_size(1));

// @ts-expect-error a number has no length
should(3, have_length(1));

// reject only matches a promise. A value cannot be said to have rejected.
declare const pending: Promise<number>;
should(pending, reject);
should(pending, reject_with("boom"));
should_not(pending, reject);
// @ts-expect-error a number is not something that can reject
should(3, reject);
// @ts-expect-error the same, with a message
should("boom", reject_with("boom"));
