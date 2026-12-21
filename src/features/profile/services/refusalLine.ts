import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { applyRefusal } from '../../../shared/services/formRefusals';
import { refusalText } from '../../../shared/services/refusals';
import type { OnceAtATime } from '../../../shared/services/oneAtATime';
import { useShownRefusal } from '../../../shared/services/shownRefusal';

// A refusal about a field goes under it; any other, a pause too, is a line under the last field.
export function useRefusalLine<T extends FieldValues>(
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
  action: OnceAtATime,
) {
  // The refusals are common to every form, so the texts of the common file.
  const { t, i18n } = useTranslation();
  const shown = useShownRefusal(action);
  return {
    line: shown.refusal && refusalText(shown.refusal, t, i18n.language),
    waiting: shown.waiting,
    clear: shown.clear,
    take: (error: unknown) => {
      const refusal = applyRefusal(error, setError, fields);
      if (refusal !== null) {
        shown.show(refusal);
      }
    },
  };
}
