import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  Controller,
  type FieldErrors,
  type FieldPath,
  useForm,
  type UseFormSetError,
  useWatch,
} from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { languageOfTheTexts, languageOfTheUser } from '../../../shared/i18n/i18n';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { BackLink } from '../../../shared/components/BackLink';
import { Button } from '../../../shared/components/Button';
import { Checkbox } from '../../../shared/components/Checkbox';
import { ErrorMessage } from '../../../shared/components/ErrorMessage';
import { FormRefusal } from '../../../shared/components/FormRefusal';
import { LoadingPlaceholder } from '../../../shared/components/LoadingPlaceholder';
import { MainActions } from '../../../shared/components/MainActions';
import { NewPasswordField } from '../../../shared/components/NewPasswordField';
import { PageHeading } from '../../../shared/components/PageHeading';
import { Select } from '../../../shared/components/Select';
import { TermsBox } from '../../../shared/components/TermsBox';
import { TextField } from '../../../shared/components/TextField';
import { TextLink } from '../../../shared/components/TextLink';
import type { CountryResponse } from '../../../shared/models/api';
import {
  type BirthMonth,
  monthsForAgeGroup,
  nameOfMonth,
} from '../../../shared/services/comingOfAge';
import { emailRule } from '../../../shared/services/emailAddress';
import { askOnce, useOnItsWay } from '../../../shared/services/actions';
import { useAcceptedAction } from '../../../shared/services/acceptedAction';
import { applyRefusal, fieldErrorText, namedRefusal } from '../../../shared/services/formRefusals';
import { nobodyIsKnown } from '../../../shared/services/me';
import { useChosenAddress } from '../../../shared/services/openAddress';
import { hasLeft, useNotSentAfterLeaving } from '../../../shared/services/owner';
import { passwordRuleState } from '../../../shared/services/passwordRule';
import { CURRENT_POLICY_KEY, useCurrentPolicy } from '../../../shared/services/policy';
import { refusalText } from '../../../shared/services/refusals';
import { failureKey } from '../../../shared/services/request';
import { keptReturn } from '../../../shared/services/returnAddress';
import { SIGN_IN_PATH } from '../../../shared/services/session';
import { useShownRefusal } from '../../../shared/services/shownRefusal';
import { isTheSameAddress } from '../../../shared/services/thePage';
import { FORGOT_PASSWORD_PATH } from '../paths';
import { EMAIL_TAKEN, useCountries, useRegister } from '../services/registration';
import styles from './AuthForm.module.css';
import own from './CreateAccountPage.module.css';

const STEP = 'step';
const BELOW_CONSENT_AGE = 'below-consent-age';
const MINOR = '14-17';
const ADULT = 'adult';
const FIRST_SCREEN = ['email', 'password', 'countryCode'] as const;
const SERVER_FIELDS = [
  ...FIRST_SCREEN,
  'ageGroup',
  'role',
  'birthMonth',
  'birthYear',
  'acceptedPolicyVersion',
] as const;

const LABEL_OF = {
  ageGroup: 'createAccount.age',
  role: 'createAccount.role',
  birthMonth: 'createAccount.birth',
} as const;
type SecondField = keyof typeof LABEL_OF;

// The month of birth is one list: its value holds the year and the month, as "2011-3".
const rules = z
  .object({
    email: emailRule,
    password: z.string(),
    countryCode: z.string().min(1, { error: 'not-blank' }),
    ageGroup: z.string(),
    role: z.string(),
    birthMonth: z.string(),
    agreed: z.boolean(),
    statistics: z.boolean(),
  })
  .superRefine((values, context) => {
    const password = passwordRuleState(values.password);
    if (password !== 'fits') {
      context.addIssue({ code: 'custom', path: ['password'], message: password });
    }
    if (values.ageGroup === '' || values.ageGroup === BELOW_CONSENT_AGE) {
      const message = values.ageGroup === '' ? 'not-blank' : BELOW_CONSENT_AGE;
      context.addIssue({ code: 'custom', path: ['ageGroup'], message });
    }
    if (values.ageGroup === ADULT && values.role === '') {
      context.addIssue({ code: 'custom', path: ['role'], message: 'not-blank' });
    }
    if (values.ageGroup === MINOR && values.birthMonth === '') {
      context.addIssue({ code: 'custom', path: ['birthMonth'], message: 'not-null' });
    }
  });

type Values = z.infer<typeof rules>;
// The server names the year of birth and the version of the terms too: they have no field of their own.
type ServerValues = Values & { birthYear: string; acceptedPolicyVersion: string };

// An empty new password is told by the words of the rule, as on the change of the password in the profile.
const RULE_TEXT = new Map([
  ['empty', 'password.rule.min'],
  ['short', 'password.rule.min'],
  ['long', 'password.rule.max'],
]);

function countryOf(countries: CountryResponse[] | undefined, code: string) {
  return countries?.find((country) => country.code === code);
}

function monthsOf(country: CountryResponse | undefined): BirthMonth[] {
  return country ? monthsForAgeGroup(country.consentAge, new Date()) : [];
}

function valueOf({ year, month }: BirthMonth): string {
  return `${year}-${month}`;
}

export default function CreateAccountPage() {
  const { t, i18n } = useTranslation('auth');
  const common = i18n.getFixedT(null, 'common');
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const chosen = useChosenAddress() ?? pathname;
  const client = useQueryClient();
  const countries = useCountries();
  const policy = useCurrentPolicy();
  const register = useRegister();
  // While the account is being created, nothing on the screen changes what has been sent.
  const [sendingHere, setSending] = useState(false);
  useNotSentAfterLeaving('registration', () => {
    register.reset();
    setSending(false);
  });
  // An account asked for on this page opened earlier is still on its way: nothing is sent again meanwhile.
  const sentBefore = useOnItsWay('registration');
  const sending = sendingHere || sentBefore;
  const shown = useShownRefusal('registration');
  // The first screen is passed by "Next"; the second screen opened without it goes back to the first.
  const [firstDone, setFirstDone] = useState(false);
  // The account is created, but the browser has not kept the session: the form is not sent a second time.
  const notKept =
    useAcceptedAction() === 'registration' &&
    !register.isPending &&
    !sentBefore &&
    nobodyIsKnown(client);
  // The version whose text has been read to the end: the agreement is given to that version, and it is sent.
  const [readVersion, setReadVersion] = useState<string | null>(null);
  const read = readVersion !== null && readVersion === policy.data?.versionNumber;
  const [outdated, setOutdated] = useState(false);
  // The fields of the second screen refused by the server: after Back they are told on the first one, by their names.
  const [refused, setRefused] = useState<SecondField[]>([]);
  // A new reading of the terms starts the box anew, also when the server gives the same version again.
  const [termsRound, setTermsRound] = useState(0);
  const focusOnReturn = useRef<FieldPath<Values> | null>(null);
  const {
    register: field,
    control,
    handleSubmit,
    trigger,
    setError,
    clearErrors,
    setFocus,
    setValue,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(rules),
    defaultValues: {
      email: '',
      password: '',
      countryCode: '',
      ageGroup: '',
      role: '',
      birthMonth: '',
      agreed: false,
      statistics: false,
    },
  });

  const second = search.get(STEP) === '2';
  const firstSearch = new URLSearchParams(search);
  firstSearch.delete(STEP);
  const secondSearch = new URLSearchParams(firstSearch);
  secondSearch.set(STEP, '2');

  // After a refusal of a field of the first screen the user is brought back to it, to the refused field.
  const [returns, setReturns] = useState(0);
  useEffect(() => {
    if (!second && focusOnReturn.current !== null) {
      setFocus(focusOnReturn.current);
      focusOnReturn.current = null;
    }
  }, [second, setFocus, returns]);

  // The second screen is shown from its beginning: on a low screen the scroll of the first one leaves it out of sight.
  const beginning = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (second) {
      beginning.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [second]);

  const [countryCode, ageGroup, agreed] = useWatch({
    control,
    name: ['countryCode', 'ageGroup', 'agreed'],
  });
  const country = countryOf(countries.data, countryCode);
  const consentAge = country?.consentAge ?? 0;
  const months = monthsOf(country);

  // Several refused fields of the first screen bring the user back once, to the first of them.
  // A user who has chosen another page by then goes on there: the refusal is told in a message.
  const backToTheFirstScreen = (name: FieldPath<Values>) => {
    if (hasLeft(pathname)) {
      return;
    }
    if (focusOnReturn.current === null) {
      focusOnReturn.current = name;
      // The first screen may be open already, as after Back while the account was being created: then only the
      // focus is waited for, and going to the first screen again changes nothing.
      setReturns((count) => count + 1);
      void navigate({ search: firstSearch.toString() });
    }
  };

  const fromTheServer: UseFormSetError<ServerValues> = (name, error) => {
    if (name === 'acceptedPolicyVersion') {
      setOutdated(true);
      setReadVersion(null);
      setValue('agreed', false);
      setTermsRound((round) => round + 1);
      // The old text goes at once: until the new one has come, there is nothing to read or to agree to.
      void client.resetQueries({ queryKey: CURRENT_POLICY_KEY });
      return;
    }
    const own = name === 'birthYear' ? 'birthMonth' : (name as FieldPath<Values>);
    setError(own, error, { shouldFocus: second });
    if ((FIRST_SCREEN as readonly string[]).includes(own)) {
      if (second) {
        backToTheFirstScreen(own);
      }
    } else {
      setRefused((names) => [...new Set([...names, own as SecondField])]);
    }
  };

  // Another age or another country: what the server has said of the last ones is not true of these.
  const forgetTheRefusalsOfTheAge = () => {
    setRefused([]);
    clearErrors(['ageGroup', 'role', 'birthMonth']);
  };

  const next = async () => {
    if (await trigger([...FIRST_SCREEN], { shouldFocus: true })) {
      setFirstDone(true);
      void navigate({ search: secondSearch.toString() });
    }
  };

  // A field of the first screen changed after Next, as by Back and Forward of the browser: the user is taken to it.
  const toTheFirstScreen = (invalid: FieldErrors<Values>) => {
    const first = FIRST_SCREEN.find((name) => invalid[name] !== undefined);
    if (first !== undefined) {
      backToTheFirstScreen(first);
    }
  };

  const send = handleSubmit((values) => {
    const minor = values.ageGroup === MINOR;
    // The list of months moves on with the calendar, also under a form left open over the end of a month.
    if (minor && !monthsOf(country).some((month) => valueOf(month) === values.birthMonth)) {
      setError('birthMonth', { type: 'range', message: 'out-of-range' }, { shouldFocus: true });
      return;
    }
    if (!askOnce('registration')) {
      return;
    }
    const [year, month] = values.birthMonth.split('-').map(Number);
    setSending(true);
    setRefused([]);
    register.mutate(
      {
        email: values.email,
        password: values.password,
        countryCode: values.countryCode,
        ageGroup: values.ageGroup,
        role: minor ? 'learner' : values.role,
        ...(minor ? { birthYear: year, birthMonth: month } : {}),
        acceptedPolicyVersion: readVersion ?? '',
        statisticsConsent: values.statistics,
        interfaceLanguage: languageOfTheUser(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
      {
        onSuccess: () => setSending(false),
        onError: (error) => {
          // The fields open before a refused one takes the focus.
          flushSync(() => setSending(false));
          const refusal = applyRefusal<ServerValues>(error, fromTheServer, SERVER_FIELDS);
          if (refusal === null) {
            return;
          }
          if (refusal.code === EMAIL_TAKEN) {
            setError('email', { type: 'server', message: EMAIL_TAKEN });
            backToTheFirstScreen('email');
            return;
          }
          shown.show(refusal);
        },
      },
    );
  }, toTheFirstScreen);

  const heading = (step: 1 | 2) => (
    <PageHeading note={t('createAccount.step', { step })}>{t('createAccount.title')}</PageHeading>
  );

  if (notKept) {
    return (
      <>
        {heading(2)}
        {/* The way to the sign-in, with the address to return to, is the menu of a guest under the line. */}
        <div className={styles.form}>
          <FormRefusal text={t('createAccount.notKept')} done />
        </div>
      </>
    );
  }
  if (countries.isError && countries.data === undefined) {
    return (
      <ErrorMessage
        title={t('common:errors.page.title')}
        reason={t(`common:${failureKey(countries.error)}`)}
        action={{
          label: t('common:errors.page.tryAgain'),
          onAction: () => void countries.refetch(),
        }}
      />
    );
  }
  // Without a country there is no age of consent to offer the ages by.
  const tooEarly = second && (!firstDone || country === undefined);
  // A guest who has chosen another page before the countries have come goes on there and is not brought back.
  if (countries.data === undefined || (tooEarly && !isTheSameAddress(chosen, pathname))) {
    return (
      <>
        {heading(1)}
        <LoadingPlaceholder />
      </>
    );
  }
  if (tooEarly) {
    return <Navigate to={{ search: firstSearch.toString() }} replace />;
  }

  const textOf = (name: keyof Values) => {
    const reason = errors[name]?.message;
    return reason === undefined ? undefined : fieldErrorText(t, name, reason);
  };
  const passwordReason = errors.password?.message;
  const passwordRule = passwordReason === undefined ? undefined : RULE_TEXT.get(passwordReason);
  const passwordError =
    passwordRule === undefined ? textOf('password') : t(`common:${passwordRule}`);
  const emailTaken = errors.email?.message === EMAIL_TAKEN;
  const ageError =
    errors.ageGroup?.message === BELOW_CONSENT_AGE
      ? t('fields.ageGroup.below-consent-age', { age: consentAge })
      : textOf('ageGroup');
  const line = shown.refusal && refusalText(shown.refusal, common);

  if (!second) {
    // After a Next that failed, a refused field is checked again as it is corrected, so its error goes with the mistake.
    const checkAgain = (name: (typeof FIRST_SCREEN)[number]) => {
      if (errors[name] !== undefined) {
        void trigger(name);
      }
    };
    const emailField = field('email', { onChange: () => checkAgain('email') });
    const countryField = field('countryCode', {
      // Another country has another age of consent: a month of the last one may not fit.
      onChange: () => {
        setValue('birthMonth', '');
        forgetTheRefusalsOfTheAge();
        // Too young for the last country is too young for this one too, or the words name its own age.
        if (ageGroup === BELOW_CONSENT_AGE) {
          void trigger('ageGroup');
        }
        checkAgain('countryCode');
      },
    });
    return (
      <>
        {heading(1)}
        <form
          noValidate
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            void next();
          }}
        >
          <div className={styles.lines}>
            <TextField
              label={t('createAccount.email')}
              type="email"
              autoComplete="username"
              spellCheck={false}
              autoCapitalize="none"
              error={emailTaken ? t(`common:refusals.${EMAIL_TAKEN}`) : textOf('email')}
              disabled={sending}
              {...emailField}
            />
            {emailTaken ? (
              <div className={own.links}>
                <TextLink to={{ pathname: SIGN_IN_PATH, search: keptReturn(search.toString()) }}>
                  {t('signIn.submit')}
                </TextLink>
                <TextLink
                  to={{ pathname: FORGOT_PASSWORD_PATH, search: keptReturn(search.toString()) }}
                >
                  {t('signIn.forgot')}
                </TextLink>
              </div>
            ) : null}
          </div>
          <Controller
            name="password"
            control={control}
            render={({ field: password }) => (
              <NewPasswordField
                label={t('createAccount.password')}
                error={passwordError}
                {...password}
                onChange={(value) => {
                  password.onChange(value);
                  checkAgain('password');
                }}
                disabled={sending}
              />
            )}
          />
          <Select
            label={t('createAccount.country')}
            options={[
              { value: '', label: t('createAccount.notChosen', { context: 'country' }) },
              ...countries.data.map(({ code, name }) => ({ value: code, label: name })),
            ]}
            error={textOf('countryCode')}
            disabled={sending}
            {...countryField}
          />
          {/* Back pressed before the answer: why no account was created is told here too. */}
          {outdated ? <FormRefusal text={t('fields.acceptedPolicyVersion.outdated')} /> : null}
          {refused.map((name) => {
            const text = name === 'ageGroup' ? ageError : textOf(name);
            return text ? (
              <FormRefusal key={name} text={namedRefusal(t(LABEL_OF[name]), text)} />
            ) : null;
          })}
          {line ? <FormRefusal text={line} /> : null}
          <MainActions>
            <Button variant="main" type="submit" disabled={sending}>
              {t('createAccount.next')}
            </Button>
          </MainActions>
        </form>
      </>
    );
  }

  const ageField = field('ageGroup', {
    // Under the age of consent the reason is told at once, before the form is sent.
    onChange: () => {
      forgetTheRefusalsOfTheAge();
      void trigger('ageGroup');
    },
  });
  const roleField = field('role');
  const birthField = field('birthMonth');

  return (
    <>
      <div ref={beginning} className={own.back}>
        <BackLink to={{ search: firstSearch.toString() }} />
      </div>
      {heading(2)}
      <form
        noValidate
        className={styles.form}
        onSubmit={(event) => {
          shown.clear();
          void send(event);
        }}
      >
        <Select
          label={t('createAccount.age')}
          options={[
            { value: '', label: t('createAccount.notChosen') },
            { value: BELOW_CONSENT_AGE, label: t('createAccount.ageUnder', { age: consentAge }) },
            { value: MINOR, label: t('createAccount.ageMinor', { age: consentAge }) },
            { value: ADULT, label: t('createAccount.ageAdult') },
          ]}
          error={ageError}
          disabled={sending}
          {...ageField}
        />
        {ageGroup === ADULT ? (
          <Select
            label={t('createAccount.role')}
            options={[
              { value: '', label: t('createAccount.notChosen') },
              { value: 'learner', label: t('createAccount.roleLearner') },
              { value: 'teacher', label: t('createAccount.roleTeacher') },
            ]}
            error={textOf('role')}
            disabled={sending}
            {...roleField}
          />
        ) : null}
        {ageGroup === MINOR ? (
          <Select
            label={t('createAccount.birth')}
            options={[
              { value: '', label: t('createAccount.notChosenPlural') },
              ...months.map((month) => ({
                value: valueOf(month),
                label: nameOfMonth(month, languageOfTheTexts()),
              })),
            ]}
            error={textOf('birthMonth')}
            disabled={sending}
            {...birthField}
          />
        ) : null}
        <div className={own.terms}>
          <TermsBox key={termsRound} onReadToEnd={setReadVersion} />
          {outdated ? <FormRefusal text={t('fields.acceptedPolicyVersion.outdated')} /> : null}
          <div className={own.consents}>
            <Controller
              name="agreed"
              control={control}
              render={({ field: box }) => (
                <Checkbox
                  label={t('createAccount.agree')}
                  checked={box.value}
                  onChange={(checked) => {
                    box.onChange(checked);
                    setOutdated(false);
                  }}
                  disabled={!read || sending}
                  name={box.name}
                  ref={box.ref}
                />
              )}
            />
            <Controller
              name="statistics"
              control={control}
              render={({ field: box }) => (
                <Checkbox
                  label={t('createAccount.statistics')}
                  checked={box.value}
                  onChange={box.onChange}
                  disabled={!read || sending}
                  name={box.name}
                  ref={box.ref}
                />
              )}
            />
          </div>
        </div>
        {line ? <FormRefusal text={line} /> : null}
        <MainActions>
          <Button
            variant="main"
            type="submit"
            disabled={!agreed || !read || sending || shown.waiting}
          >
            {sending ? t('common:busy.create') : t('createAccount.submit')}
          </Button>
        </MainActions>
      </form>
    </>
  );
}
