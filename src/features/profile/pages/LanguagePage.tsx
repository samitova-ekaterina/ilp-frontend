import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormRefusal } from '../../../shared/components/FormRefusal';
import { Select } from '../../../shared/components/Select';
import { chooseLanguage } from '../../../shared/i18n/i18n';
import { useLanguages } from '../../../shared/services/languages';
import { fieldErrorText } from '../../../shared/services/formRefusals';
import { useMe } from '../../../shared/services/me';
import { ChangeScreen } from '../components/ChangeScreen';
import styles from '../components/ChangeScreen.module.css';
import { useChangeProfile } from '../services/profile';
import { useRefusalLine } from '../services/refusalLine';
import { useBackToTheProfile } from '../services/saved';

type Values = { interfaceLanguage: string };

export default function LanguagePage() {
  const { t, i18n } = useTranslation('profile');
  const me = useMe();
  const languages = useLanguages();
  const change = useChangeProfile();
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
  const refusal = useRefusalLine(setError, ['interfaceLanguage']);

  const send = handleSubmit((values) => {
    refusal.clear();
    change.mutate(values, {
      onError: refusal.take,
      // The screen turns to the new language first, so the message is in it too.
      onSuccess: async () => {
        await chooseLanguage(values.interfaceLanguage);
        await i18n.loadNamespaces('profile');
        back(i18n.t('profile:saved'));
      },
    });
  });

  const options = (languages.data ?? []).map((language) => ({
    value: language.code,
    label: language.name,
    lang: language.code,
  }));
  const field = register('interfaceLanguage');
  return (
    <ChangeScreen
      title={t('rows.language')}
      busy={change.isPending}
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
