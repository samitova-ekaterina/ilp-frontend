import { useTranslation } from 'react-i18next';
import { EmptyText } from '../../../shared/components/EmptyText';
import { LoadingPlaceholder } from '../../../shared/components/LoadingPlaceholder';
import { useMaterialExercises } from '../services/parsedMaterial';

// The report counts the same zeros when every exercise is excluded and when one that is not has neither a type nor
// tasks: only the exercises themselves tell which it is. The words for the second case are true in both.
export function NothingLeft({ id }: { id: string }) {
  const { t } = useTranslation('library');
  const { data: exercises, isError } = useMaterialExercises(id);
  if (exercises === undefined && !isError) {
    return <LoadingPlaceholder />;
  }
  const areAllExcluded = exercises?.every(({ excluded }) => excluded) ?? false;
  return <EmptyText>{t(areAllExcluded ? 'report.allExcluded' : 'report.nothingReady')}</EmptyText>;
}
