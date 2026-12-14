/** 2.4 §7 tag autocomplete (core): suggestions ranked by main (prefix, then frequency, then recency). */
import type { ListSuggestion } from '../../components/Fields';
import { call, getApi } from '../../app/api';

export function suggestTags(draft: string, exclude: string[]): Promise<ListSuggestion[]> {
  return call(
    getApi().tags.suggest({ query: draft.slice(0, 200), exclude: exclude.slice(0, 200), limit: 8 }),
  );
}
