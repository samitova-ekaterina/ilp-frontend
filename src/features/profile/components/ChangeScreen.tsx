import type { FormEvent, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BackLink } from '../../../shared/components/BackLink';
import { Button } from '../../../shared/components/Button';
import { MainActions } from '../../../shared/components/MainActions';
import { PageHeading } from '../../../shared/components/PageHeading';
import { PROFILE_PATH } from '../paths';
import styles from './ChangeScreen.module.css';

type ChangeScreenProps = {
  title: string;
  // The text above the fields, as on the correction of the e-mail.
  intro?: string;
  busy: boolean;
  // A pause of the server: the button stays closed until it ends.
  waiting?: boolean;
  submit?: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  children: ReactNode;
};

// Back at the top of a screen stands in the padding of the page, as on the frames ProfilePassword and GroupPhone.
export function BackToTheProfile() {
  return (
    <div className={styles.back}>
      <BackLink to={PROFILE_PATH} />
    </div>
  );
}

// A screen of one change of the profile: Back, the heading, the fields and the main button, as on the frame ProfilePassword.
export function ChangeScreen({
  title,
  intro,
  busy,
  waiting = false,
  submit,
  onSubmit,
  children,
}: ChangeScreenProps) {
  const { t } = useTranslation();
  return (
    <>
      <BackToTheProfile />
      <PageHeading>{title}</PageHeading>
      <form noValidate className={styles.form} onSubmit={onSubmit}>
        {intro ? <p className={styles.text}>{intro}</p> : null}
        {children}
        <MainActions>
          <Button variant="main" type="submit" disabled={busy || waiting}>
            {busy ? t('busy.save') : (submit ?? t('save'))}
          </Button>
        </MainActions>
      </form>
    </>
  );
}
