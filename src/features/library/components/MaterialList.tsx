import { useTranslation } from 'react-i18next';
import { ListSection } from '../../../shared/components/ListSection';
import type {
  MaterialLevelCountResponse,
  MaterialSummaryResponse,
} from '../../../shared/models/api';
import { useWideScreen } from '../../../shared/services/wideScreen';
import { groupsByLevel, type MaterialView, viewsOf } from '../services/materialView';
import styles from './MaterialList.module.css';
import { MaterialRow } from './MaterialRow';

type Row = { material: MaterialSummaryResponse; view: MaterialView };

function Rows({ rows, wide, label }: { rows: Row[]; wide: boolean; label?: string }) {
  return (
    <ul aria-label={label} className={wide ? styles.table : styles.cards}>
      {rows.map(({ material: { id, name, level }, view }) => (
        <MaterialRow key={id} name={name} level={level} view={view} wide={wide} />
      ))}
    </ul>
  );
}

type MaterialListProps = {
  materials: MaterialSummaryResponse[];
  counts: MaterialLevelCountResponse[] | undefined;
  folded: readonly string[];
  onFold: (folded: readonly string[]) => void;
};

// On a phone the cards stand under the headings of their levels, on a computer each row names its level.
export function MaterialList({ materials, counts, folded, onFold }: MaterialListProps) {
  const { t } = useTranslation(['library', 'common']);
  const wide = useWideScreen();
  const views = viewsOf(materials);
  const rows = materials.map((material, index) => ({ material, view: views[index] }));
  if (wide) {
    return <Rows rows={rows} wide label={t('common:menu.library')} />;
  }
  return (
    <div className={styles.levels}>
      {groupsByLevel(rows, ({ material }) => material.level).map(([level, own]) => {
        if (level === null) {
          return <Rows key="" rows={own} wide={false} />;
        }
        const count = counts?.find((counted) => counted.level === level)?.count;
        return (
          <ListSection
            key={level}
            title={level}
            count={count}
            countLabel={count === undefined ? undefined : t('list.materials', { count })}
            defaultOpen={!folded.includes(level)}
            onToggle={(open) =>
              onFold(open ? folded.filter((other) => other !== level) : [...folded, level])
            }
          >
            <Rows rows={own} wide={false} />
          </ListSection>
        );
      })}
    </div>
  );
}
