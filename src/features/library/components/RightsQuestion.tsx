import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QuestionDialog } from '../../../shared/components/QuestionDialog';
import { TermsBox } from '../../../shared/components/TermsBox';
import { TextButton } from '../../../shared/components/TextButton';

// The terms open under their word in the same window: a page of their own would take the chosen file away.
function Terms() {
  const { t } = useTranslation('library');
  const [open, setOpen] = useState(false);
  return (
    <>
      <TextButton wide expanded={open} onClick={() => setOpen((shown) => !shown)}>
        {t('upload.rights.terms')}
      </TextButton>
      {open ? <TermsBox /> : null}
    </>
  );
}

type RightsQuestionProps = {
  // The name of the file asked about, or nothing while there is no question.
  file: string | null;
  onConfirm: () => void;
  onCancel: () => void;
};

// Asked before each upload and remembered nowhere.
export function RightsQuestion({ file, onConfirm, onCancel }: RightsQuestionProps) {
  const { t } = useTranslation('library');
  const open = file !== null;
  return (
    <QuestionDialog
      open={open}
      question={t('upload.rights.question')}
      subject={file ?? undefined}
      action={t('upload.rights.confirm')}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      {open ? <Terms /> : null}
    </QuestionDialog>
  );
}
