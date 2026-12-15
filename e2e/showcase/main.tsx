import '@fontsource-variable/inter';
import { zodResolver } from '@hookform/resolvers/zod';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ArrowDownUp, CircleX, Trash2 } from 'lucide-react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { useForm } from 'react-hook-form';
import { MemoryRouter } from 'react-router';
import { z } from 'zod';
import { BackLink } from '../../src/shared/components/BackLink';
import { Button } from '../../src/shared/components/Button';
import { IconButton } from '../../src/shared/components/IconButton';
import { LanguageSwitcher } from '../../src/shared/components/LanguageSwitcher';
import { LoadingPlaceholder } from '../../src/shared/components/LoadingPlaceholder';
import { MainActions } from '../../src/shared/components/MainActions';
import { NewPasswordField } from '../../src/shared/components/NewPasswordField';
import { PasswordField } from '../../src/shared/components/PasswordField';
import { Select } from '../../src/shared/components/Select';
import { TextButton } from '../../src/shared/components/TextButton';
import { TextField } from '../../src/shared/components/TextField';
import { TextLink } from '../../src/shared/components/TextLink';
import { ToastList } from '../../src/shared/components/ToastList';
import { Tooltip } from '../../src/shared/components/Tooltip';
import { startI18n } from '../../src/shared/i18n/i18n';
import type { Language } from '../../src/shared/models/language';
import { useToasts } from '../../src/shared/services/toasts';
import '../../src/shared/styles/tokens.css';
import '../../src/shared/styles/base.css';
import { SHOWCASE_MARK } from './mark';
import styles from './showcase.module.css';

const nothing = () => {};

// The showcase opens without the server, so the languages the server gives are put in beforehand.
const LANGUAGES: Language[] = [
  { code: 'en', name: 'English' },
  { code: 'ru', name: 'Russian' },
];
const queryClient = new QueryClient();
queryClient.setQueryData(['languages'], LANGUAGES);

// A trial form, as a screen will write it: the rules in Zod, the fields given to React Hook Form.
const fieldRules = z.object({
  email: z.email({ error: 'Enter an e-mail address.' }),
  password: z.string().min(1, { error: 'Enter the password.' }),
  newPassword: z.string(),
  language: z.string(),
});

const STUDY_LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'pl', label: 'Polski', lang: 'pl' },
  { value: 'lt', label: 'Lietuvių', lang: 'lt' },
];

function Fields() {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof fieldRules>>({
    resolver: zodResolver(fieldRules),
    defaultValues: { email: '', password: '', newPassword: '', language: 'en' },
  });
  return (
    <form noValidate onSubmit={handleSubmit(nothing)} className={styles.fields}>
      <TextField
        label="E-mail"
        type="email"
        autoComplete="email"
        error={errors.email?.message}
        {...register('email')}
      />
      <PasswordField label="Password" error={errors.password?.message} {...register('password')} />
      <NewPasswordField label="New password" {...register('newPassword')} />
      <Select label="Study language" options={STUDY_LANGUAGES} {...register('language')} />
      <div className={styles.row}>
        <Button variant="main" type="submit">
          Check the fields
        </Button>
      </div>
    </form>
  );
}

function Showcase() {
  return (
    <main data-showcase={SHOWCASE_MARK} className={styles.page}>
      <h1 className={styles.title}>Showcase of the components</h1>

      <section aria-labelledby="buttons" className={styles.card}>
        <h2 id="buttons" className={styles.heading}>
          Buttons
        </h2>
        <div className={styles.row}>
          <Button variant="main" onClick={nothing}>
            Save
          </Button>
          <Button variant="main" disabled onClick={nothing}>
            Sign in
          </Button>
          <Button variant="secondary" onClick={nothing}>
            Cancel
          </Button>
          <Button variant="accent" onClick={nothing}>
            Create account
          </Button>
          <Button variant="danger" onClick={nothing}>
            Delete
          </Button>
          <Button variant="accent" size="compact" onClick={nothing}>
            Parse again
          </Button>
        </div>
      </section>

      <section aria-labelledby="text-actions" className={styles.card}>
        <h2 id="text-actions" className={styles.heading}>
          Text button, Back, icon buttons
        </h2>
        <div className={styles.row}>
          <TextLink to="/forgot-password">Forgot password?</TextLink>
          <BackLink to="/" />
          <TextButton onClick={nothing}>I teach</TextButton>
          <IconButton label="Sort by level" icon={ArrowDownUp} onClick={nothing} />
          <IconButton label="Delete material" icon={Trash2} disabled onClick={nothing} />
        </div>
      </section>

      <section aria-labelledby="clouds" className={styles.card}>
        <h2 id="clouds" className={styles.heading}>
          A cloud that adds to the name
        </h2>
        <div className={styles.row}>
          <Tooltip text="Not parsed. Parsing took too long." describes>
            {(describedBy) => (
              <button
                type="button"
                aria-label="Not parsed"
                aria-describedby={describedBy}
                className={styles.state}
              >
                <CircleX aria-hidden className={styles.icon} />
              </button>
            )}
          </Tooltip>
        </div>
      </section>

      <section aria-labelledby="messages" className={styles.card}>
        <h2 id="messages" className={styles.heading}>
          Messages
        </h2>
        <div className={styles.row}>
          <Button
            variant="secondary"
            onClick={() => useToasts.getState().showDone('Material deleted')}
          >
            Show a message after an action
          </Button>
          <Button variant="secondary" onClick={() => useToasts.getState().show('errors.network')}>
            Show an error
          </Button>
        </div>
      </section>

      <section aria-labelledby="waiting" className={styles.card}>
        <h2 id="waiting" className={styles.heading}>
          Waiting
        </h2>
        <LoadingPlaceholder />
        <LoadingPlaceholder shape="control" />
      </section>

      <section aria-labelledby="language" className={styles.card}>
        <h2 id="language" className={styles.heading}>
          Language: the other one
        </h2>
        <LanguageSwitcher />
      </section>

      <section aria-labelledby="fields" className={styles.card}>
        <h2 id="fields" className={styles.heading}>
          Fields
        </h2>
        <Fields />
      </section>

      <section aria-labelledby="main-button" className={styles.card}>
        <h2 id="main-button" className={styles.heading}>
          The place of the main button
        </h2>
        <div className={styles.frame}>
          <div className={styles.screen} data-testid="screen">
            <div className={styles.content}>
              {Array.from({ length: 12 }, (_, index) => (
                <p key={index} className={styles.line}>
                  Material {index + 1}
                </p>
              ))}
              <MainActions>
                <Button variant="accent" onClick={nothing}>
                  Upload material
                </Button>
                <Button variant="main" onClick={nothing}>
                  Invite a student
                </Button>
              </MainActions>
            </div>
          </div>
        </div>
      </section>

      <ToastList />
    </main>
  );
}

// Buttons smaller than the place to press, one in each direction: the test of the size has to find both.
function TooSmall() {
  return (
    <main data-showcase={SHOWCASE_MARK} className={styles.page}>
      <h1 className={styles.title}>Buttons that are too small</h1>
      <div className={styles.row}>
        <button type="button" className={styles.tooLow}>
          Too low
        </button>
        <button type="button" aria-label="Too narrow" className={styles.tooNarrow} />
      </div>
    </main>
  );
}

const root = document.getElementById('root')!;
const sample = new URLSearchParams(window.location.search).get('sample');
void startI18n().finally(() =>
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>{sample === 'small-buttons' ? <TooSmall /> : <Showcase />}</MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  ),
);
