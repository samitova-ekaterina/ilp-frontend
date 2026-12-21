import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ErrorMessage } from '../../../shared/components/ErrorMessage';
import { FormRefusal } from '../../../shared/components/FormRefusal';
import { LoadingPlaceholder } from '../../../shared/components/LoadingPlaceholder';
import { PageHeading } from '../../../shared/components/PageHeading';
import { Select } from '../../../shared/components/Select';
import { chooseLanguage } from '../../../shared/i18n/i18n';
import type { Language } from '../../../shared/models/language';
import { useLanguages } from '../../../shared/services/languages';
import { failureKey } from '../../../shared/services/request';
import { fieldErrorText } from '../../../shared/services/formRefusals';
import { useMe } from '../../../shared/services/me';
import { BackToTheProfile, ChangeScreen } from '../components/ChangeScreen';
import styles from '../components/ChangeScreen.module.css';
import { useClosedWhileSending } from '../../../shared/services/closedWhileSending';
import { useChangeProfile } from '../services/profile';
import { askOnce, useOnItsWay } from '../../../shared/services/oneAtATime';
import { useRefusalLine } from '../services/refusalLine';
import { useBackToTheProfile, useStillOpen } from '../services/saved';

type Values = { interfaceLanguage: string };

// The form opens only with the list: the language seen in the field is the language that is sent.
export default function LanguagePage() {
  const { t } = useTranslation(['profile', 'common']);
  const languages = useLanguages({ failureShownByThePage: true });
  if (languages.data) {
    return <LanguageForm languages={languages.data} />;
  }
  if (languages.isError) {
    return (
      <>
        <BackToTheProfile />
        <ErrorMessage
          title={t('common:errors.page.title')}
          reason={t(`common:${failureKey(languages.error)}`)}
          action={{
            label: t('common:errors.page.tryAgain'),
            onAction: () => void languages.refetch(),
          }}
        />
      </>
    );
  }
  return (
    <>
      <BackToTheProfile />
      <PageHeading>{t('rows.language')}</PageHeading>
      <LoadingPlaceholder />
    </>
  );
}

function LanguageForm({ languages }: { languages: Language[] }) {
  const { t, i18n } = useTranslation('profile');
  const me = useMe();
  const change = useChangeProfile('language');
  const onItsWay = useOnItsWay('language');
  const open = useStillOpen();
  const back = useBackToTheProfile();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({
    values: { interfaceLanguage: me.data?.interfaceLanguage ?? '' },
    resetOptions: { keepDirtyValues: true },
  });
  const refusal = useRefusalLine(setError, ['interfaceLanguage'], 'language');
  const fields = useClosedWhileSending();

  const send = handleSubmit((values) => {
    if (!askOnce('language')) {
      return;
    }
    refusal.clear();
    fields.close();
    change.mutate(values, {
      onError: (error) => {
        fields.open();
        refusal.take(error);
      },
      // The screen turns to the new language first, so the message is in it too.
      onSuccess: async () => {
        fields.open();
        await chooseLanguage(values.interfaceLanguage);
        await i18n.loadNamespaces('profile');
        // The texts may come late: a form opened meanwhile, or another user, is not closed by them.
        if (open.current) {
          back(i18n.t('profile:saved'));
        }
      },
    });
  });

  const options = languages.map((language) => ({
    value: language.code,
    label: language.name,
    lang: language.code,
  }));
  const field = register('interfaceLanguage');
  return (
    <ChangeScreen
      title={t('rows.language')}
      busy={change.isPending || onItsWay}
      closed={fields.closed}
      waiting={refusal.waiting}
      onSubmit={(event) => void send(event)}
    >
      <div className={styles.lines}>
        <Select
          label={t('rows.language')}
          options={options}
          error={
            errors.interfaceLanguage &&
            fieldErrorText(t, 'interfaceLanguage', errors.interfaceLanguage.message)
          }
          {...field}
        />
        {refusal.line ? <FormRefusal text={refusal.line} /> : null}
      </div>
    </ChangeScreen>
  );
}
