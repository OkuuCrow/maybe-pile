/**
 * 2.4 Stats additions (Full mode): sub-rating averages per media type (§1) and how items
 * were experienced, counted per platform / format for the selected year (§3).
 */
import { ratingLabel } from '../../../domain/rating';
import { isShown } from '../../../shared/feature-registry';
import { call, getApi, useAsync } from '../../app/api';
import { useApp } from '../../app/context';
import { typeLabelPlural } from '../../app/strings';

export function TrackingStats({ year }: { year: number | null }) {
  const app = useApp();
  const showAspects = isShown('item.aspects', app.level);
  const showExperience = isShown('item.experience', app.level);
  const aspects = useAsync(
    () => (showAspects ? call(getApi().aspects.stats()) : Promise.resolve([])),
    [showAspects, app.dataVersion],
  );
  const exp = useAsync(
    () => (showExperience ? call(getApi().experience.stats({ year })) : Promise.resolve([])),
    [showExperience, year, app.dataVersion],
  );
  const aspectGroups = (aspects.data ?? []).filter((g) => g.aspects.length > 0);
  const expRows = exp.data ?? [];
  return (
    <>
      {aspectGroups.length > 0 && (
        <section className="card" aria-labelledby="stats-aspects">
          <h2 id="stats-aspects">Sub-ratings</h2>
          {aspectGroups.map((g) => (
            <table key={g.type} className="table">
              <caption>{typeLabelPlural(g.type)}</caption>
              <thead>
                <tr>
                  <th scope="col">Aspect</th>
                  <th scope="col">Average</th>
                  <th scope="col">Rated items</th>
                </tr>
              </thead>
              <tbody>
                {g.aspects.map((a) => (
                  <tr key={a.id}>
                    <th scope="row">{a.name}</th>
                    <td>{ratingLabel(Math.round(a.average))}</td>
                    <td>{a.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        </section>
      )}
      {expRows.length > 0 && (
        <section className="card" aria-labelledby="stats-experience">
          <h2 id="stats-experience">How I experienced it{year !== null ? ` in ${year}` : ''}</h2>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Type</th>
                <th scope="col">Platform or format</th>
                <th scope="col">Items</th>
              </tr>
            </thead>
            <tbody>
              {expRows.map((r) => (
                <tr key={`${r.type}-${r.kind}-${r.name}`}>
                  <td>{typeLabelPlural(r.type)}</td>
                  <th scope="row">
                    {r.name} <span className="muted">({r.kind === 'platform' ? 'platform' : 'format'})</span>
                  </th>
                  <td>{r.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
