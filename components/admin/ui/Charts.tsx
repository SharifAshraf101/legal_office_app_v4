'use client';

// Small SVG charts written here (no chart library).
//
//   <BarChart title={tx.chartCollected} labels={series.map((p) => fmt.month(p.month, 'short'))}
//             series={[{ id: 'collected', label: tx.collected, values: series.map((p) => p.collected) }]}
//             formatValue={(n) => fmt.ils(n)} />
//   <LineChart title={tx.chartAiCost} labels={…}
//              series={[{ id: 'usd', label: tx.costUsd, values: series.map((p) => p.ai_cost_usd) }]}
//              formatValue={(n) => fmt.usd(n)} nullText={t.missing.unpriced} />
//
// Props (both charts)
//   title         shown above the chart and used as its accessible name
//   labels        one text per point on the horizontal axis, already in the interface language
//   series        [{ id, label, values: (number | null)[], color? }] — values line up with `labels`.
//                 null = no figure: a gap in a line, no bar, and the tooltip says `nullText`.
//                 NEVER pass 0 for a figure that does not exist.
//   formatValue   number -> text, for the axis, the tooltip and the data table (fmt.ils, fmt.usd, fmt.count)
//   formatAxis    optional shorter format for the vertical axis (fmt.compact)
//   nullText      what a missing value is called (default "no figure")
//   height        px, default 200
//   emptyText     shown instead of the chart when every value is null or there are no points
//   note          a line under the chart (e.g. "estimated")
//
// Direction: time always runs left to right and the scale keeps its orientation in all three
// languages — the plot is laid out left-to-right on purpose (physical left/right in the CSS of
// .sa-chart is deliberate). Only the texts follow the language.
// Every chart carries its figures as a table for screen readers.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAdmin } from '../AdminContext';
import { EmptyState } from './States';
import { cx } from './util';

export interface ChartSeries {
  id: string;
  label: string;
  values: Array<number | null>;
  color?: string;
}

interface ChartProps {
  title: string;
  labels: string[];
  series: ChartSeries[];
  formatValue: (n: number) => string;
  formatAxis?: (n: number) => string;
  nullText?: string;
  height?: number;
  emptyText?: string;
  note?: ReactNode;
}

const PALETTE = ['var(--sa-navy)', 'var(--sa-gold)', 'var(--sa-success)', 'var(--sa-warning)'];

/** A "nice" upper bound and step for an axis that starts at 0. */
function niceScale(max: number): { top: number; ticks: number[] } {
  if (!(max > 0)) return { top: 1, ticks: [0, 1] };
  const rough = max / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) || 10 * pow;
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 1000; v += step) ticks.push(Number(v.toPrecision(12)));
  return { top, ticks };
}

function useWidth(): [React.RefObject<HTMLDivElement>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => setWidth(node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function Chart({ kind, title, labels, series, formatValue, formatAxis, nullText, height = 200, emptyText, note }: ChartProps & { kind: 'bar' | 'line' }) {
  const { t, dir } = useAdmin();
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);

  const all = series.flatMap((s) => s.values).filter((v): v is number => typeof v === 'number');
  const empty = labels.length === 0 || all.length === 0;
  const { top, ticks } = niceScale(Math.max(0, ...all));
  const axisText = formatAxis || formatValue;
  const missing = nullText || t.chart.noValue;

  const padTop = 8;
  const padBottom = 6;
  const axisW = Math.min(84, Math.max(36, ...ticks.map((v) => axisText(v).length * 7 + 10)));
  const plotW = Math.max(0, width - axisW - 6);
  const plotH = height - padTop - padBottom;
  const n = labels.length;
  const band = n > 0 ? plotW / n : 0;
  const x = (i: number) => axisW + band * i + band / 2;
  const y = (v: number) => padTop + plotH - (v / top) * plotH;
  const every = band > 0 ? Math.max(1, Math.ceil(46 / band)) : 1;
  const color = (i: number) => series[i].color || PALETTE[i % PALETTE.length];

  return (
    <figure className="sa-chart">
      <figcaption className="sa-chart-title">{title}</figcaption>
      {series.length > 1 && !empty && (
        <ul className="sa-chart-legend">
          {series.map((s, i) => (
            <li key={s.id}>
              <span className={cx('sa-chart-swatch', kind === 'line' && 'sa-chart-swatch-line')} style={{ background: color(i) }} />
              {s.label}
            </li>
          ))}
        </ul>
      )}
      {empty ? (
        <EmptyState compact icon="fa-chart-simple" title={emptyText || t.chart.noData} />
      ) : (
        /* dir="ltr": the plot never mirrors — time runs left to right in every language */
        <div className="sa-chart-plot" dir="ltr" ref={ref} onMouseLeave={() => setHover(null)}>
          {width > 0 && (
            <svg width={width} height={height} role="img" aria-label={title}>
              {ticks.map((v) => (
                <g key={v}>
                  <line x1={axisW} x2={width - 6} y1={y(v)} y2={y(v)} className={v === 0 ? 'sa-chart-base' : 'sa-chart-grid'} />
                  <text x={axisW - 6} y={y(v) + 4} textAnchor="end" className="sa-chart-tick">
                    {axisText(v)}
                  </text>
                </g>
              ))}
              {hover !== null && <rect x={axisW + band * hover} y={padTop} width={band} height={plotH} className="sa-chart-hover" />}
              {kind === 'bar'
                ? series.map((s, si) => {
                    const group = Math.min(band * 0.7, 44 * series.length);
                    const w = group / series.length;
                    return s.values.map((v, i) =>
                      typeof v === 'number' ? (
                        <rect key={`${s.id}-${i}`} x={x(i) - group / 2 + w * si} y={y(v)} width={Math.max(1, w - 2)} height={Math.max(v > 0 ? 1.5 : 0, y(0) - y(v))} rx={2} fill={color(si)} />
                      ) : (
                        <line key={`${s.id}-${i}`} x1={x(i) - 5} x2={x(i) + 5} y1={y(0) - 4} y2={y(0) - 4} className="sa-chart-null" />
                      ),
                    );
                  })
                : series.map((s, si) => {
                    let d = '';
                    let pen = false;
                    s.values.forEach((v, i) => {
                      if (typeof v !== 'number') {
                        pen = false;
                        return;
                      }
                      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
                      pen = true;
                    });
                    return (
                      <g key={s.id}>
                        <path d={d} fill="none" stroke={color(si)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                        {s.values.map((v, i) =>
                          typeof v === 'number' ? (
                            <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 4 : 2.5} fill="var(--sa-surface)" stroke={color(si)} strokeWidth={2} />
                          ) : (
                            <line key={i} x1={x(i) - 5} x2={x(i) + 5} y1={y(0) - 4} y2={y(0) - 4} className="sa-chart-null" />
                          ),
                        )}
                      </g>
                    );
                  })}
              {labels.map((_, i) => (
                <rect key={i} x={axisW + band * i} y={0} width={band} height={height} fill="transparent" onMouseEnter={() => setHover(i)} />
              ))}
            </svg>
          )}
          <div className="sa-chart-x" style={{ paddingLeft: axisW, paddingRight: 6 }} aria-hidden="true">
            {labels.map((label, i) => (
              <span key={i} dir={dir} className={hover === i ? 'sa-chart-x-on' : undefined}>
                {i % every === 0 || hover === i ? label : ''}
              </span>
            ))}
          </div>
          {hover !== null && width > 0 && (
            <div
              className="sa-chart-tip"
              dir={dir}
              style={x(hover) > width / 2 ? { right: width - x(hover) + 10 } : { left: x(hover) + 10 }}
              aria-hidden="true"
            >
              <strong>{labels[hover]}</strong>
              {series.map((s, si) => {
                const v = s.values[hover];
                return (
                  <span key={s.id} className="sa-chart-tip-row">
                    <span className="sa-chart-swatch" style={{ background: color(si) }} />
                    {series.length > 1 && <span>{s.label}</span>}
                    {typeof v === 'number' ? <bdi dir="ltr">{formatValue(v)}</bdi> : <span className="sa-dash-reason">— {missing}</span>}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}
      {!empty && (
        <table className="sa-sr-only">
          <caption>
            {title} — {t.chart.dataTable}
          </caption>
          <thead>
            <tr>
              <th scope="col" />
              {series.map((s) => (
                <th key={s.id} scope="col">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {labels.map((label, i) => (
              <tr key={i}>
                <th scope="row">{label}</th>
                {series.map((s) => (
                  <td key={s.id}>{typeof s.values[i] === 'number' ? formatValue(s.values[i] as number) : missing}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {note && <div className="sa-chart-note">{note}</div>}
    </figure>
  );
}

export function BarChart(props: ChartProps) {
  return <Chart kind="bar" {...props} />;
}

export function LineChart(props: ChartProps) {
  return <Chart kind="line" {...props} />;
}
