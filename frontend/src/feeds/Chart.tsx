// The chart of a feed's page (the canvas's Feed artboard): the articles
// of each of thirteen weeks, stacked by what became of them, the weeks
// the period does not count dimmed. A bar's measures come from counts
// the service gave, so they are SVG attributes and never styles (the
// policy allows no style from a value of the API).
import styles from "./feed.module.css";
import { Swatch } from "./parts";
import { BAR, chartNote, chartOf, PLOT, segmentPath, type Period, type Week } from "./words";

export function Chart({ weeks, period }: { weeks: readonly Week[]; period: Period }) {
  const chart = chartOf(weeks, period);
  return (
    <figure className={styles.figure}>
      <div className={styles.figureHead}>
        <figcaption className={styles.caption}>Articles a week, by what became of them</figcaption>
        <div aria-label="Colours" className={styles.legend}>
          <Swatch series="auto">report, confirmed automatically</Swatch>
          <Swatch series="review">report, sent to review</Swatch>
          <Swatch series="none">no report</Swatch>
        </div>
      </div>
      {/* A box that scrolls is a Tab stop of its own in Firefox; nothing in it is pressed. */}
      <div className={styles.scroll} tabIndex={-1}>
        <div className={styles.chart}>
          <div aria-hidden="true" className={styles.axis}>
            <span>{chart.top}</span>
            <span>{chart.mid}</span>
            <span>0</span>
          </div>
          <div className={styles.plotted}>
            <div className={styles.plot}>
              {chart.bars.map((bar) => (
                <div
                  key={bar.week}
                  role="img"
                  aria-label={bar.title}
                  title={bar.title}
                  className={bar.counted ? styles.week : `${styles.week} ${styles.dim}`}
                >
                  <svg width={BAR} height={PLOT} aria-hidden="true" className={styles.bar}>
                    {bar.segments.map((segment) => (
                      <path
                        key={segment.series}
                        className={styles[segment.series]}
                        d={segmentPath(segment)}
                      />
                    ))}
                  </svg>
                </div>
              ))}
            </div>
            <div aria-hidden="true" className={styles.weekLabels}>
              {chart.bars.map((bar) => (
                <span
                  key={bar.week}
                  className={bar.counted ? styles.weekLabel : `${styles.weekLabel} ${styles.faint}`}
                >
                  {bar.label}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
      <p className={styles.figureNote}>{chartNote(weeks, period)}</p>
    </figure>
  );
}
