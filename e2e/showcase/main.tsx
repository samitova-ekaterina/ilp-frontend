import '@fontsource-variable/inter';
import { zodResolver } from '@hookform/resolvers/zod';
import i18n from 'i18next';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ArrowDownUp, CircleX, Trash2 } from 'lucide-react';
import { StrictMode, useState, type JSX } from 'react';
import { createRoot } from 'react-dom/client';
import { Controller, useForm } from 'react-hook-form';
import { MemoryRouter } from 'react-router';
import { z } from 'zod';
import { BackLink } from '../../src/shared/components/BackLink';
import { Button } from '../../src/shared/components/Button';
import { ButtonLink } from '../../src/shared/components/ButtonLink';
import { Checkbox } from '../../src/shared/components/Checkbox';
import { EmptyText } from '../../src/shared/components/EmptyText';
import { HintButton } from '../../src/shared/components/HintButton';
import { IconButton } from '../../src/shared/components/IconButton';
import { FormRefusal } from '../../src/shared/components/FormRefusal';
import { LanguageSwitcher } from '../../src/shared/components/LanguageSwitcher';
import { ListError } from '../../src/shared/components/ListError';
import { ListSection } from '../../src/shared/components/ListSection';
import { LoadingPlaceholder } from '../../src/shared/components/LoadingPlaceholder';
import { MainActions } from '../../src/shared/components/MainActions';
import { NewPasswordField } from '../../src/shared/components/NewPasswordField';
import { PageHeading } from '../../src/shared/components/PageHeading';
import { PasswordField } from '../../src/shared/components/PasswordField';
import { QuestionDialog } from '../../src/shared/components/QuestionDialog';
import { RoleIcons } from '../../src/shared/components/RoleSwitch';
import { Select } from '../../src/shared/components/Select';
import {
  SettingsAction,
  SettingsInfo,
  SettingsLink,
  SettingsList,
} from '../../src/shared/components/Settings';
import { SwitchRow } from '../../src/shared/components/SwitchRow';
import { TermsBox } from '../../src/shared/components/TermsBox';
import { TextButton } from '../../src/shared/components/TextButton';
import { TextField } from '../../src/shared/components/TextField';
import { TextLink } from '../../src/shared/components/TextLink';
import { ActionMessage } from '../../src/shared/components/ActionMessage';
import { ToastList } from '../../src/shared/components/ToastList';
import { Tooltip } from '../../src/shared/components/Tooltip';
import { startI18n } from '../../src/shared/i18n/i18n';
import type { PolicyVersionResponse } from '../../src/shared/models/api';
import type { Language } from '../../src/shared/models/language';
import { CURRENT_POLICY_KEY } from '../../src/shared/services/policy';
import { type DoneMessage, useToasts } from '../../src/shared/services/toasts';
import '../../src/shared/styles/tokens.css';
import '../../src/shared/styles/base.css';
import { SHOWCASE_MARK } from './mark';
import { POLICY, SHORT_POLICY } from './policy';
import styles from './showcase.module.css';

const nothing = () => {};

// Its words are in the texts of the library, which the pages of the library ask for themselves.
async function offerAnAction(): Promise<void> {
  await i18n.loadNamespaces('library');
  useToasts.getState().offer({
    says: 'library:places.excluded',
    offers: { label: 'library:places.return', onAct: nothing, waitsFor: [] },
  });
}

// The showcase opens without the server, so the languages the server gives are put in beforehand.
const LANGUAGES: Language[] = [
  { code: 'en', name: 'English' },
  { code: 'ru', name: 'Russian' },
];
const queryClient = new QueryClient();
queryClient.setQueryData(['languages'], LANGUAGES);
// From three languages on the choice is a list; these languages are given only here, so no name repeats the other one.
const LIST_OF_LANGUAGES: Language[] = [
  { code: 'en', name: 'English' },
  { code: 'lt', name: 'Lithuanian' },
  { code: 'pl', name: 'Polish' },
];
const listClient = new QueryClient();
listClient.setQueryData(['languages'], LIST_OF_LANGUAGES);

// The terms are put in beforehand too, and never asked again: the showcase has no server.
function withTerms(policy: PolicyVersionResponse): QueryClient {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(CURRENT_POLICY_KEY, policy);
  return client;
}
queryClient.setQueryData(CURRENT_POLICY_KEY, POLICY);
const shortTermsClient = withTerms(SHORT_POLICY);
// A request for the terms that failed: the box shows its failure and does not ask again by itself.
const failedTermsClient = new QueryClient({
  defaultOptions: { queries: { retry: false, retryOnMount: false, staleTime: Infinity } },
});
failedTermsClient
  .getQueryCache()
  .build(failedTermsClient, { queryKey: CURRENT_POLICY_KEY })
  .setState({
    status: 'error',
    error: new Error('The showcase has no server.'),
    fetchStatus: 'idle',
  });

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
    control,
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
      <Controller
        name="newPassword"
        control={control}
        render={({ field }) => <NewPasswordField label="New password" {...field} />}
      />
      <Select label="Study language" options={STUDY_LANGUAGES} {...register('language')} />
      <div className={styles.row}>
        <Button variant="main" type="submit">
          Check the fields
        </Button>
      </div>
    </form>
  );
}

// A refusal of the whole form: the line stands under the password, the frames of both fields are red.
function RefusedForm() {
  return (
    <form noValidate onSubmit={(event) => event.preventDefault()} className={styles.fields}>
      <TextField label="E-mail" type="email" defaultValue="liza@example.com" markedBy="refusal" />
      <div className={styles.refused}>
        <PasswordField label="Password" markedBy="refusal" />
        <FormRefusal id="refusal" text="Incorrect e-mail or password." />
      </div>
      <FormRefusal
        text="If an account with this e-mail exists, a letter with a link is on its way."
        done
      />
    </form>
  );
}

function Settings() {
  const [statistics, setStatistics] = useState(false);
  return (
    <SettingsList label="Account">
      <SettingsLink to="/profile/name" label="Name" value="Liza" />
      <SettingsInfo label="E-mail" value="liza@example.com" />
      <SwitchRow label="Statistics" on={statistics} onChange={setStatistics} />
      <SettingsLink to="/profile/language" label="Language" value="English" />
      <SettingsAction onClick={nothing}>Start teaching</SettingsAction>
      <SettingsInfo label="I learn" value="On" checkMark />
      <SwitchRow label="Daily reminder" on onChange={nothing} disabled />
    </SettingsList>
  );
}

function SwitchCard() {
  const [first, setFirst] = useState(true);
  return <SwitchRow label="Lesson work first" on={first} onChange={setFirst} card />;
}

function Questions() {
  const [asked, setAsked] = useState<'delete' | 'rights' | null>(null);
  const close = () => setAsked(null);
  return (
    <>
      <div className={styles.row}>
        <Button variant="secondary" onClick={() => setAsked('delete')}>
          Ask before deleting
        </Button>
        <Button variant="secondary" onClick={() => setAsked('rights')}>
          Ask about the rights
        </Button>
      </div>
      <QuestionDialog
        open={asked === 'delete'}
        question="Delete material?"
        subject="Clothes worksheet"
        consequence="It cannot be restored."
        action="Delete"
        variant="danger"
        onConfirm={close}
        onCancel={close}
      />
      <QuestionDialog
        open={asked === 'rights'}
        question="Do you have the rights to this material?"
        subject="Clothes worksheet.pdf"
        action="Yes, upload"
        onConfirm={close}
        onCancel={close}
      >
        <TextButton wide expanded={false} onClick={nothing}>
          Terms
        </TextButton>
      </QuestionDialog>
    </>
  );
}

// The second screen of the registration in short: the checkboxes open once the text is read to the end.
function Terms() {
  const [read, setRead] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [statistics, setStatistics] = useState(false);
  return (
    <>
      <TermsBox onReadToEnd={() => setRead(true)} />
      <section aria-label="Consents" className={styles.checkboxes}>
        <Checkbox
          label="I agree to the Terms and policy"
          checked={agreed}
          onChange={setAgreed}
          disabled={!read}
        />
        <Checkbox
          label="Statistics"
          checked={statistics}
          onChange={setStatistics}
          disabled={!read}
        />
      </section>
    </>
  );
}

// Every state of a checkbox side by side: ticked, not ticked, unavailable and with an error.
function Checkboxes() {
  const [ticked, setTicked] = useState(true);
  const [empty, setEmpty] = useState(false);
  const [wrong, setWrong] = useState(false);
  return (
    <>
      <section aria-label="Checkbox states" className={styles.checkboxes}>
        <Checkbox label="Ticked" checked={ticked} onChange={setTicked} />
        <Checkbox label="Not ticked" checked={empty} onChange={setEmpty} />
        <Checkbox label="Unavailable" checked={false} onChange={nothing} disabled />
      </section>
      <Checkbox
        label="With an error"
        checked={wrong}
        onChange={setWrong}
        error={wrong ? undefined : 'Tick it to go on.'}
      />
    </>
  );
}

const HINT = 'PDF with selectable text, up to 30 pages and 50 MB';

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
          <Button variant="accent" onClick={nothing}>
            Parse again
          </Button>
          <Button variant="notYet" onClick={nothing}>
            Not yet
          </Button>
        </div>
      </section>

      <section aria-labelledby="text-actions" className={styles.card}>
        <h2 id="text-actions" className={styles.heading}>
          Text button, Back, icon buttons
        </h2>
        <div className={styles.row}>
          {/* A word shorter than 48 px: the place to press stays 48 wide. */}
          <TextButton onClick={nothing}>Edit</TextButton>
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
          <HintButton label="About the file" text={HINT} />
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
            onClick={() => useToasts.getState().showDone('emailLine.sent')}
          >
            Show a message after an action
          </Button>
          <Button variant="secondary" onClick={() => useToasts.getState().show('errors.network')}>
            Show an error
          </Button>
          <Button variant="secondary" onClick={() => void offerAnAction()}>
            Show a message with an action
          </Button>
        </div>
        <ActionMessage />
      </section>

      <section aria-labelledby="waiting" className={styles.card}>
        <h2 id="waiting" className={styles.heading}>
          Waiting
        </h2>
        <LoadingPlaceholder />
        <LoadingPlaceholder shape="control" />
        <LoadingPlaceholder label="Checking the link…" />
        <LoadingPlaceholder shape="row" label="Parsing" />
        <EmptyText>Nothing to practise yet</EmptyText>
      </section>

      <section aria-labelledby="lists" className={styles.card}>
        <h2 id="lists" className={styles.heading}>
          Lists
        </h2>
        <ListSection title="A1" count={2} countLabel="2 materials">
          <p>Food, Family</p>
        </ListSection>
        <ListSection title="B1" count={1} countLabel="1 material" defaultOpen={false}>
          <p>Travel</p>
        </ListSection>
        <ListSection title="Members" count={0} countLabel="0 students" foldable={false} level={3}>
          <p>Nobody yet</p>
        </ListSection>
        <ListError reason="No connection. Check your internet connection." onTryAgain={nothing} />
      </section>

      <section aria-labelledby="roles" className={styles.card}>
        <h2 id="roles" className={styles.heading}>
          Icons of the roles: the current one pressed
        </h2>
        <div className={styles.row}>
          <RoleIcons current="teacher" onChoose={nothing} />
          <RoleIcons current="learner" onChoose={nothing} />
        </div>
      </section>

      <section aria-labelledby="language" className={styles.card}>
        <h2 id="language" className={styles.heading}>
          Language: the other one
        </h2>
        <LanguageSwitcher />
      </section>

      <section aria-labelledby="language-list" className={styles.card}>
        <h2 id="language-list" className={styles.heading}>
          Language: a list of choices
        </h2>
        <QueryClientProvider client={listClient}>
          <LanguageSwitcher />
        </QueryClientProvider>
      </section>

      <section aria-labelledby="fields" className={styles.card}>
        <h2 id="fields" className={styles.heading}>
          Fields
        </h2>
        <Fields />
      </section>

      <section aria-labelledby="refused-form" className={styles.card}>
        <h2 id="refused-form" className={styles.heading}>
          A refusal of the whole form
        </h2>
        <RefusedForm />
      </section>

      <section aria-labelledby="button-link" className={styles.card}>
        <h2 id="button-link" className={styles.heading}>
          A move in the look of a button
        </h2>
        <ButtonLink to="/create-account">Create account</ButtonLink>
        <ButtonLink to="/sign-in" main>
          Sign in
        </ButtonLink>
      </section>

      <section aria-labelledby="settings" className={styles.card}>
        <h2 id="settings" className={styles.heading}>
          Settings
        </h2>
        <Settings />
      </section>

      <section aria-labelledby="switch-card" className={styles.card}>
        <h2 id="switch-card" className={styles.heading}>
          Switch: a card of its own
        </h2>
        <SwitchCard />
      </section>

      <section aria-labelledby="questions" className={styles.card}>
        <h2 id="questions" className={styles.heading}>
          Question before an action
        </h2>
        <Questions />
      </section>

      <section aria-labelledby="terms" className={styles.card}>
        <h2 id="terms" className={styles.heading}>
          Terms and checkboxes
        </h2>
        <Terms />
      </section>

      <section aria-labelledby="checkboxes" className={styles.card}>
        <h2 id="checkboxes" className={styles.heading}>
          Checkboxes
        </h2>
        <Checkboxes />
      </section>

      <section aria-labelledby="terms-failed" className={styles.card}>
        <h2 id="terms-failed" className={styles.heading}>
          Terms that did not load
        </h2>
        <QueryClientProvider client={failedTermsClient}>
          <TermsBox onReadToEnd={nothing} />
        </QueryClientProvider>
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

// Buttons big enough but too close: 4 px apart, touching and overlapping; the test of the gaps has to find all three pairs.
function TooClose() {
  return (
    <main data-showcase={SHOWCASE_MARK} className={styles.page}>
      <h1 className={styles.title}>Buttons that are too close</h1>
      <div className={styles.tooClose}>
        <button type="button" className={styles.closeSample}>
          First
        </button>
        <button type="button" className={styles.closeSample}>
          Second
        </button>
      </div>
      <div className={styles.stacked}>
        <button type="button" className={styles.closeSample}>
          Third
        </button>
        <button type="button" className={styles.closeSample}>
          Fourth
        </button>
      </div>
      <div className={`${styles.stacked} ${styles.overlapping}`}>
        <button type="button" className={styles.closeSample}>
          Fifth
        </button>
        <button type="button" className={styles.closeSample}>
          Sixth
        </button>
      </div>
      {/* Lines with a checkbox that touch outside a named list: the check has to find them. */}
      <div className={styles.checkboxes}>
        <Checkbox label="Seventh" checked={false} onChange={nothing} />
        <Checkbox label="Eighth" checked={false} onChange={nothing} />
      </div>
    </main>
  );
}

const LONG_NAME = 'AleksandraAleksandraAleksandra';
const LONG_FILE = 'English_grammar_present_perfect_and_past_simple_worksheet.pdf';
// An address with no place to break, as the server could give it in the terms.
const longTermsClient = withTerms({
  ...POLICY,
  policyText: `Contact address: ${LONG_NAME}${LONG_NAME}@example.com.\n\n${POLICY.policyText}`,
});

// Values longer than their place, as a user can give them: each has to break inside its card, window or message.
function LongTexts() {
  const [asked, setAsked] = useState(false);
  return (
    <main data-showcase={SHOWCASE_MARK} className={styles.page}>
      <PageHeading>{LONG_FILE}</PageHeading>
      <SettingsList label="Account">
        <SettingsLink to="/profile/name" label="Name" value={LONG_NAME} />
        <SettingsInfo label="E-mail" value={`${LONG_NAME}@example.com`} />
      </SettingsList>
      <div className={styles.row}>
        <Button variant="secondary" onClick={() => setAsked(true)}>
          Ask about the rights
        </Button>
        <Button
          variant="secondary"
          // No message has a name of a file yet: the words are longer here than any key gives.
          onClick={() => useToasts.getState().showDone(`${LONG_FILE} deleted` as DoneMessage)}
        >
          Show a long message
        </Button>
      </div>
      <QueryClientProvider client={longTermsClient}>
        <TermsBox onReadToEnd={nothing} />
      </QueryClientProvider>
      <QuestionDialog
        open={asked}
        question="Do you have the rights to this material?"
        subject={LONG_FILE}
        action="Yes, upload"
        onConfirm={() => setAsked(false)}
        onCancel={() => setAsked(false)}
      >
        <TextButton wide expanded={false} onClick={nothing}>
          Terms
        </TextButton>
      </QuestionDialog>
      <ToastList />
    </main>
  );
}

// One button keeps the outline of the keyboard focus and one hides it: the check of the outline has to find the second.
function HiddenOutline() {
  return (
    <main data-showcase={SHOWCASE_MARK} className={styles.page}>
      <h1 className={styles.title}>A button that hides the focus outline</h1>
      <div className={styles.row}>
        <button type="button" className={styles.closeSample}>
          Shows the outline
        </button>
        <button type="button" className={`${styles.closeSample} ${styles.hidesOutline}`}>
          Hides the outline
        </button>
      </div>
    </main>
  );
}

// Twelve lines on each side of the icon: the block scrolls it right to its edge and out of sight.
const LINES = Array.from({ length: 24 }, (_, index) => `Material ${index + 1}`);

// A cloud in a block that scrolls by itself: the block, not only the screen, decides where the cloud is seen.
function CloudInABlock() {
  return (
    <main data-showcase={SHOWCASE_MARK} className={styles.page}>
      <h1 className={styles.title}>A cloud in a block that scrolls</h1>
      <div className={styles.scroller} data-testid="block">
        {LINES.slice(0, 12).map((line) => (
          <p key={line}>{line}</p>
        ))}
        <HintButton label="About the file" text={HINT} />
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
        {LINES.slice(12).map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <div className={styles.row}>
        <Button variant="secondary" onClick={nothing}>
          Show all
        </Button>
      </div>
    </main>
  );
}

// Both kinds of a cloud in every corner of the screen: there each side of a cloud can go out of it.
function CloudsAtTheEdges() {
  return (
    <main data-showcase={SHOWCASE_MARK} className={styles.corners}>
      {['the top left', 'the top right', 'the bottom left', 'the bottom right'].map((corner) => (
        <div key={corner} className={styles.corner}>
          <HintButton label={`A hint at ${corner}`} text={HINT} />
          <IconButton
            label={`Sort by the level of the material at ${corner}`}
            icon={ArrowDownUp}
            onClick={nothing}
          />
        </div>
      ))}
    </main>
  );
}

// Terms shorter than their box: the checkboxes open at once, with nothing to scroll.
function ShortTerms() {
  return (
    <main data-showcase={SHOWCASE_MARK} className={styles.page}>
      <h1 className={styles.title}>Short terms</h1>
      <QueryClientProvider client={shortTermsClient}>
        <Terms />
      </QueryClientProvider>
    </main>
  );
}

const SAMPLES: Record<string, () => JSX.Element> = {
  'short-terms': ShortTerms,
  'small-buttons': TooSmall,
  'close-buttons': TooClose,
  'long-texts': LongTexts,
  'hidden-outline': HiddenOutline,
  'cloud-in-a-block': CloudInABlock,
  'clouds-at-the-edges': CloudsAtTheEdges,
};

const root = document.getElementById('root')!;
const sample = new URLSearchParams(window.location.search).get('sample');
const Page = (sample && SAMPLES[sample]) || Showcase;
void startI18n().finally(() =>
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <Page />
        </MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  ),
);
