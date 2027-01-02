import type { Locator, Page } from '@playwright/test';
import type { FlaggedPlace, MeResponse } from '../src/shared/models/api/index.ts';
import type { LetterAction, OnceAtATime } from '../src/shared/services/actions.ts';
import {
  aPlace,
  expect,
  GUEST,
  learner,
  material,
  teacherAndLearner,
  test,
  thePlaces,
  withTheListsOfTheUpload,
  withTheToken,
} from './app.ts';
import { countTheMessages, everythingHasGone, untilUsed } from './answers.ts';
import { aLink, bob, type Held, heldBack } from './twoUsers.ts';

// Each action that changes something against each event that may come between its press and its answer.
// The rows are typed by the names of the actions: an action added without a row does not compile, so the build is red.

type Answer = { status: number; json?: unknown; headers?: Record<string, string> };

type Row = {
  user: MeResponse | null;
  path: string;
  // The request of the action.
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  api: string;
  // From the page just opened to the button ready to be pressed: the fields filled in, or the question opened.
  prepare?: (page: Page) => Promise<unknown>;
  // The button of the action, also while it says that the action is on its way; an action without one goes by itself.
  button?: (page: Page) => Locator;
  // The user goes to another page and comes back to the place of the action.
  leave: (page: Page) => Promise<unknown>;
  comeBack: (page: Page) => Promise<unknown>;
  // Come back to before the answer: how the place shows that the action is on its way, unless by the closed button.
  onItsWay?: (page: Page) => Promise<unknown>;
  // The answer to an accepted action, unless it is one without a body.
  accepted?: Answer;
  // What the server does with an accepted action.
  apply?: (user: MeResponse | null) => MeResponse | null;
  // The places of the material the action is about, before the action is accepted and after it.
  places?: (isDone: boolean, isPrepared: boolean) => FlaggedPlace[];
  // A change made on the way to the button, on this page: the exercise to be returned is excluded first.
  madeOnTheWay?: 'PUT';
  // An action not sent yet: taken back when the user leaves, or sent once the network is back.
  notSentYet: 'taken back' | 'goes';
  // The same action done in another tab while this one waits; a guest has no data that another tab could change.
  doneInAnotherTab: 'not sent' | 'goes' | 'no data';
  done: (page: Page) => Locator;
  // The message at the top of the screen in Russian, or nothing for a result shown by the page itself.
  saidInRussian: string | null;
  refusal: Answer;
  // What is said of the refusal, as the form shows it: a message puts the name of the form before it and ends it.
  refused: { form?: string; reason: string };
  // The place of the action counts a pause of the server itself: its button is the one of a form, or closes for it.
  countsThePause?: (page: Page) => Promise<unknown>;
  // The result waits on the page of its own letter; any other is told wherever the user is by then.
  toldOnItsPage?: true;
  // Its page has no menu on a phone: the way to a page that has one.
  toTheMenu?: (page: Page) => Promise<unknown>;
  // After its answer the profile is read anew.
  readsTheProfile?: true;
  // Its result is of the next user too: it is the sign-in itself, or a letter, which belongs to no user.
  ofAnyUser?: true;
  // What another tab of the same user shows after it.
  seenInAnotherTab?: (page: Page) => Locator;
};

const PASSWORD = 'a password of the test';
const unconfirmed: MeResponse = { ...teacherAndLearner, emailConfirmed: false };

const problem = (code: string, errors?: { field: string; code: string }[]) => ({
  code,
  requestId: 'prepared',
  errors,
});
const refusedField = (field: string, code: string): Answer => ({
  status: 400,
  json: problem('common.validation', [{ field, code }]),
});
const NOT_DONE: Answer = { status: 409, json: problem('common.conflict') };
const PAUSE: Answer = {
  status: 429,
  headers: { 'Retry-After': '60' },
  json: problem('auth.too-many-attempts'),
};

const PAUSE_TEXT = /Too many attempts\. Try again in/;

const text = (words: string | RegExp) => (page: Page) => page.getByText(words).first();
const heading = (name: string) => (page: Page) => page.getByRole('heading', { level: 1, name });
const ofTheMenu = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('link', { name, exact: true });
const inTheMenu = (name: string) => (page: Page) => ofTheMenu(page, name).click();
const theRow = (name: RegExp) => (page: Page) => page.getByRole('link', { name }).click();
const submit = (page: Page) => page.locator('form button[type=submit]');
const inTheWindow = (page: Page) => page.getByRole('dialog').getByRole('button').last();

async function closeTheWindow(page: Page): Promise<void> {
  const window = page.getByRole('dialog');
  if (await window.isVisible()) {
    await page.keyboard.press('Escape');
    await expect(window).toBeHidden();
  }
}

// As a message says it, wherever the user is by then.
const toldRefusal =
  ({ refused: { form, reason } }: Row) =>
  (page: Page) =>
    text(form === undefined ? reason : `${form}: ${reason.replace(/\.?$/, '.')}`)(page);

// A row of the profile with a screen of its own.
const ofTheProfile = (row: RegExp) => ({
  user: unconfirmed,
  button: submit,
  leave: inTheMenu('Profile'),
  comeBack: theRow(row),
  doneInAnotherTab: 'not sent' as const,
  readsTheProfile: true as const,
});

// A button of the profile itself.
const onTheProfile = {
  user: unconfirmed,
  path: '/profile',
  leave: async (page: Page) => {
    await closeTheWindow(page);
    await inTheMenu('Lessons')(page);
  },
  comeBack: inTheMenu('Profile'),
  notSentYet: 'goes' as const,
  doneInAnotherTab: 'not sent' as const,
  refusal: NOT_DONE,
  refused: { reason: 'It did not work.' },
};

const consent = {
  ...onTheProfile,
  method: 'PUT' as const,
  api: '**/api/v1/users/me/statistics-consent',
  apply: (user: MeResponse | null) =>
    user && { ...user, statisticsConsent: true, statisticsConsentQuestionPending: false },
  readsTheProfile: true as const,
  saidInRussian: null,
};
const theSwitchIsOn = (page: Page) =>
  page.getByRole('switch', { name: 'Statistics', checked: true, disabled: false });

const aRole = (kind: 'teaching' | 'learning') => {
  const [has, row] = kind === 'teaching' ? ['learner', 'I teach'] : ['teacher', 'I learn'];
  const added: Row = {
    ...onTheProfile,
    user: { ...unconfirmed, roles: [has] },
    method: 'PUT',
    api: `**/api/v1/users/me/${kind}`,
    leave: async (page) => {
      await closeTheWindow(page);
      await inTheMenu(kind === 'teaching' ? 'Today' : 'Lessons')(page);
    },
    prepare: (page) => page.getByRole('button', { name: row }).click(),
    button: inTheWindow,
    onItsWay: async (page) => {
      await page.getByRole('button', { name: row }).click();
      await expect(inTheWindow(page)).toBeDisabled();
      await closeTheWindow(page);
    },
    // Its window is closed with Cancel before the page is left.
    notSentYet: 'taken back',
    apply: (user) => user && { ...user, roles: ['teacher', 'learner'] },
    done: text(kind === 'teaching' ? 'You can teach now.' : 'You can learn now.'),
    saidInRussian:
      kind === 'teaching' ? 'Теперь вы можете преподавать.' : 'Теперь вы можете учиться.',
    readsTheProfile: true,
    seenInAnotherTab: (page) => page.getByText(row).and(page.locator(':not(button, button *)')),
  };
  return added;
};

// The check of the places of a material: one place in each of two exercises.
// From the keyboard: on a phone the message about the connection stands over Back until it is closed.
const toTheReport = (page: Page) => page.getByRole('link', { name: 'Back' }).press('Enter');
const ofTheFirst = aPlace('place-1');
const ofTheSecond = aPlace('place-2', { exercise: { ...ofTheFirst.exercise, id: 'exercise-3' } });
const aCheck = {
  user: teacherAndLearner,
  path: '/library/materials/material-1/flagged',
  leave: toTheReport,
  comeBack: (page: Page) => page.getByRole('link', { name: /^Check flagged places/ }).click(),
  toTheMenu: toTheReport,
  // Nothing of the user changes with it.
  apply: (user: MeResponse | null) => user,
  notSentYet: 'goes' as const,
  // The server answers again with the same, and what it has is read after that.
  doneInAnotherTab: 'goes' as const,
  saidInRussian: null,
  refusal: NOT_DONE,
  refused: { reason: 'It did not work.' },
  // Left before the answer, it is seen in the places read anew.
  toldOnItsPage: true as const,
};
const anExclusion = {
  ...aCheck,
  api: '**/api/v1/exercises/*/exclusion',
};

const ROWS: Record<OnceAtATime | LetterAction, Row | Record<string, Row>> = {
  name: {
    ...ofTheProfile(/^Name/),
    path: '/profile/name',
    method: 'PATCH',
    api: '**/api/v1/users/me',
    prepare: (page) => page.getByRole('textbox', { name: 'Name' }).fill('Nina'),
    apply: (user) => user && { ...user, displayName: 'Nina' },
    notSentYet: 'goes',
    done: text('Name saved.'),
    saidInRussian: 'Имя сохранено.',
    refusal: refusedField('displayName', 'size'),
    refused: { form: 'Name', reason: 'At most 100 characters' },
    seenInAnotherTab: text('Nina'),
  },
  'time-zone': {
    ...ofTheProfile(/^Time zone/),
    path: '/profile/time-zone',
    method: 'PATCH',
    api: '**/api/v1/users/me',
    prepare: (page) => page.getByLabel('Time zone').selectOption('Europe/Paris'),
    apply: (user) => user && { ...user, timeZone: 'Europe/Paris' },
    notSentYet: 'goes',
    done: text('Time zone saved.'),
    saidInRussian: 'Часовой пояс сохранён.',
    refusal: refusedField('timeZone', 'unknown'),
    refused: { form: 'Time zone', reason: 'Check this field' },
    seenInAnotherTab: text('Europe/Paris'),
  },
  language: {
    ...ofTheProfile(/^Language/),
    path: '/profile/language',
    method: 'PATCH',
    api: '**/api/v1/users/me',
    prepare: (page) => page.getByLabel('Language').selectOption('ru'),
    apply: (user) => user && { ...user, interfaceLanguage: 'ru' },
    notSentYet: 'goes',
    done: text(/^(Язык сохранён|Language saved)\.$/),
    // It is the change of the language itself.
    saidInRussian: null,
    refusal: refusedField('interfaceLanguage', 'unknown'),
    refused: { form: 'Language', reason: 'Check this field' },
    seenInAnotherTab: heading('Профиль'),
  },
  email: {
    ...ofTheProfile(/^E-mail/),
    path: '/profile/email',
    method: 'PUT',
    api: '**/api/v1/users/me/email',
    prepare: async (page) => {
      await page.getByLabel('New e-mail').fill('new@example.com');
      await page.getByLabel('Current password', { exact: true }).fill(PASSWORD);
    },
    apply: (user) => user && { ...user, email: 'new@example.com' },
    notSentYet: 'taken back',
    done: text('E-mail changed.'),
    saidInRussian: 'Почта изменена. Подтвердите её по ссылке из нового письма.',
    refusal: refusedField('currentPassword', 'incorrect'),
    refused: { form: 'E-mail', reason: 'Current password is incorrect' },
    seenInAnotherTab: text('new@example.com'),
  },
  password: {
    ...ofTheProfile(/^Change password/),
    path: '/profile/password',
    method: 'PUT',
    api: '**/api/v1/users/me/password',
    prepare: async (page) => {
      await page.getByLabel('Current password', { exact: true }).fill(PASSWORD);
      await page.getByLabel('New password', { exact: true }).fill(`${PASSWORD} anew`);
    },
    notSentYet: 'taken back',
    // The server compares the current password, and the one typed here is not current any more.
    doneInAnotherTab: 'goes',
    done: text('Password changed. Other devices are signed out.'),
    saidInRussian: 'Пароль изменён. На других устройствах выполнен выход.',
    refusal: refusedField('currentPassword', 'incorrect'),
    refused: { form: 'Change password', reason: 'Current password is incorrect' },
  },
  'statistics-consent': {
    'by the switch of the profile': {
      ...consent,
      button: (page) => page.getByRole('switch', { name: 'Statistics' }),
      done: theSwitchIsOn,
      toldOnItsPage: true,
      seenInAnotherTab: theSwitchIsOn,
    },
    'by the question after 18': {
      ...consent,
      user: { ...unconfirmed, statisticsConsentQuestionPending: true },
      prepare: (page) => page.getByRole('dialog').getByRole('switch').click(),
      button: inTheWindow,
      // Put off with Cancel, the question is not asked again: the switch of the profile waits for the same choice.
      onItsWay: (page) => expect(page.getByRole('switch', { name: 'Statistics' })).toBeDisabled(),
      notSentYet: 'taken back',
      done: theSwitchIsOn,
      toldOnItsPage: true,
      seenInAnotherTab: theSwitchIsOn,
    },
  },
  teaching: aRole('teaching'),
  learning: aRole('learning'),
  'leaving-a-group': {
    ...onTheProfile,
    path: '/profile/groups',
    method: 'DELETE',
    api: '**/api/v1/groups/*/membership',
    prepare: (page) => page.getByRole('button', { name: 'Leave group' }).click(),
    button: inTheWindow,
    onItsWay: (page) => expect(page.getByRole('button', { name: 'Leave group' })).toBeDisabled(),
    leave: async (page) => {
      await closeTheWindow(page);
      await inTheMenu('Profile')(page);
    },
    comeBack: theRow(/^My groups/),
    notSentYet: 'taken back',
    // The group is left already, and the server says so.
    doneInAnotherTab: 'goes',
    done: text('You left the group.'),
    saidInRussian: 'Вы вышли из группы.',
    seenInAnotherTab: (page) => page.getByRole('link', { name: 'My groups 0 groups' }),
  },
  'confirmation-letter': {
    ...onTheProfile,
    method: 'POST',
    api: '**/api/v1/email-confirmation-letters',
    // The line under the heading stands on every page: the button is the same one there.
    button: (page) => page.getByRole('button', { name: /^(Send again|Sending…)$/ }).first(),
    done: text('Letter sent.'),
    saidInRussian: 'Письмо отправлено.',
  },
  'sign-out': {
    ...onTheProfile,
    method: 'DELETE',
    api: '**/api/v1/sessions/current',
    button: (page) => page.getByRole('button', { name: 'Sign out' }),
    apply: () => null,
    doneInAnotherTab: 'no data',
    done: heading('Sign in'),
    saidInRussian: null,
    ofAnyUser: true,
  },
  'sign-in': {
    user: GUEST,
    path: '/sign-in',
    method: 'POST',
    api: '**/api/v1/sessions',
    prepare: async (page) => {
      await page.getByLabel('E-mail').fill('anna@example.com');
      await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    },
    button: submit,
    leave: inTheMenu('Create account'),
    comeBack: inTheMenu('Sign in'),
    // Answered with no body: the session is in the cookie.
    accepted: { status: 201 },
    apply: () => learner,
    notSentYet: 'taken back',
    doneInAnotherTab: 'no data',
    done: heading('Today'),
    saidInRussian: null,
    refusal: { status: 401, json: problem('auth.invalid-credentials') },
    refused: { form: 'Sign in', reason: 'Incorrect e-mail or password.' },
    readsTheProfile: true,
    ofAnyUser: true,
  },
  registration: {
    user: GUEST,
    path: '/create-account',
    method: 'POST',
    api: '**/api/v1/users',
    prepare: async (page) => {
      await page.getByLabel('E-mail').fill('anna@example.com');
      await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
      await page.getByLabel('Country').selectOption('LT');
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByLabel('Age', { exact: true }).selectOption('adult');
      await page.getByLabel('Role').selectOption('learner');
      const terms = page.getByRole('region', { name: 'Terms and policy' });
      await terms.evaluate((element) => element.scrollTo(0, element.scrollHeight));
      await page.getByRole('checkbox', { name: 'I agree to the Terms and policy' }).check();
    },
    button: submit,
    leave: inTheMenu('Sign in'),
    comeBack: inTheMenu('Create account'),
    // Answered with no body: the session is in the cookie.
    accepted: { status: 201 },
    apply: () => learner,
    notSentYet: 'taken back',
    doneInAnotherTab: 'no data',
    done: heading('Today'),
    saidInRussian: null,
    refusal: { status: 409, json: problem('user.email-taken') },
    refused: { form: 'Create account', reason: 'An account with this e-mail already exists.' },
    readsTheProfile: true,
    ofAnyUser: true,
  },
  'password-reset-letter': {
    user: GUEST,
    path: '/forgot-password',
    method: 'POST',
    api: '**/api/v1/password-reset-letters',
    prepare: (page) => page.getByLabel('E-mail').fill('anna@example.com'),
    button: submit,
    leave: inTheMenu('Sign in'),
    comeBack: (page) => page.getByRole('link', { name: 'Forgot password?' }).click(),
    notSentYet: 'taken back',
    doneInAnotherTab: 'no data',
    done: text('If an account with this e-mail exists'),
    saidInRussian: 'Если аккаунт с этой почтой есть, письмо со ссылкой уже в пути.',
    refusal: NOT_DONE,
    refused: { form: 'Forgot password', reason: 'It did not work.' },
  },
  'password-reset': {
    user: GUEST,
    path: '/password-reset#of-the-letter',
    method: 'POST',
    api: '**/api/v1/password-resets',
    prepare: (page) => page.getByLabel('New password', { exact: true }).fill(PASSWORD),
    button: submit,
    onItsWay: (page) => expect(text('Saving…')(page)).toBeVisible(),
    leave: inTheMenu('Sign in'),
    comeBack: (page) => page.goBack(),
    notSentYet: 'taken back',
    doneInAnotherTab: 'no data',
    done: text('Password changed. Sign in with the new password.'),
    saidInRussian: null,
    refusal: refusedField('password', 'compromised'),
    refused: { reason: 'Found among leaked passwords' },
    toldOnItsPage: true,
    ofAnyUser: true,
  },
  'material-upload': {
    user: teacherAndLearner,
    path: '/library/upload',
    method: 'POST',
    api: '**/api/v1/materials',
    prepare: async (page) => {
      await page.locator('input[type=file]').setInputFiles({
        name: 'Travel.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF'),
      });
      await page.getByLabel('Material level').selectOption('A2');
      await page.getByRole('button', { name: 'Upload', exact: true }).click();
    },
    // The question closes with the press, and the button of the form says from then on that the file is on its way.
    button: (page) => page.getByRole('button', { name: /^(Yes, upload|Uploading…)$/ }),
    leave: inTheMenu('Lessons'),
    comeBack: (page) => page.goBack(),
    notSentYet: 'taken back',
    // Another tab uploads a material of its own.
    doneInAnotherTab: 'goes',
    accepted: { status: 201, json: material },
    countsThePause: (page) => expect(submit(page)).toBeDisabled(),
    done: text('Material uploaded.'),
    saidInRussian: 'Материал загружен.',
    refusal: { status: 400, json: problem('material.too-many-pages') },
    refused: {
      form: 'Upload material',
      reason: 'The file has more than 30 pages. Split it and upload the parts.',
    },
  },
  'place-confirmation': {
    ...aCheck,
    method: 'POST',
    api: '**/api/v1/flags/*/confirmation',
    button: (page) => page.getByRole('button', { name: 'Confirm this place' }),
    places: (isDone) => [
      isDone ? { ...ofTheFirst, checked: true, actions: ['correct', 'exclude'] } : ofTheFirst,
      ofTheSecond,
    ],
    // The next place has opened, or the same one, come back to, has nothing to confirm any more.
    done: (page) =>
      page
        .getByText('2 of 2')
        .or(
          page
            .locator('main:has(h2)')
            .filter({ hasNot: page.getByRole('button', { name: 'Confirm this place' }) }),
        ),
    refusal: { status: 409, json: problem('flag.closed') },
    refused: { reason: 'This place is already checked.' },
  },
  'exercise-exclusion': {
    ...anExclusion,
    method: 'PUT',
    button: (page) => page.getByRole('button', { name: 'Exclude exercise' }),
    places: (isDone) => (isDone ? [ofTheSecond] : [ofTheFirst, ofTheSecond]),
    done: text('1 of 1'),
  },
  'exercise-return': {
    ...anExclusion,
    method: 'DELETE',
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Exclude exercise' }).click();
      await expect(page.getByText('1 of 1')).toBeVisible();
    },
    button: (page) => page.getByRole('button', { name: 'Return' }),
    // The message went with the page: while the exercise is being returned nothing else is offered either.
    onItsWay: (page) =>
      expect(page.getByRole('button', { name: 'Exclude exercise' })).toBeDisabled(),
    madeOnTheWay: 'PUT',
    places: (isDone, isOut) => (isOut && !isDone ? [ofTheSecond] : [ofTheFirst, ofTheSecond]),
    done: text(/^\d of 2$/),
  },
  'email-confirmation': {
    user: GUEST,
    path: '/email-confirmation#of-the-letter',
    method: 'POST',
    api: '**/api/v1/email-confirmations',
    onItsWay: (page) => expect(text('Checking the link…')(page)).toBeVisible(),
    leave: inTheMenu('Sign in'),
    comeBack: (page) => page.goBack(),
    notSentYet: 'goes',
    doneInAnotherTab: 'no data',
    done: text('Your e-mail is confirmed.'),
    saidInRussian: null,
    refusal: { status: 409, json: problem('auth.link-expired') },
    refused: { reason: 'The link has expired.' },
    toldOnItsPage: true,
    readsTheProfile: true,
    ofAnyUser: true,
  },
};

function isARow(row: Row | Record<string, Row>): row is Row {
  return typeof row.path === 'string';
}

// An action with an empty group of rows would lose every test in silence: the run stops instead.
function rowsOf(action: string, row: Row | Record<string, Row>): { name: string; row: Row }[] {
  if (isARow(row)) {
    return [{ name: action, row }];
  }
  const ways = Object.entries(row);
  if (ways.length === 0) {
    throw new Error(`The action "${action}" has no row in the table`);
  }
  return ways.map(([how, one]) => ({ name: `${action} ${how}`, row: one }));
}

const rows = Object.entries(ROWS).flatMap(([action, row]) => rowsOf(action, row));

// The address of the action as the page asks for it, while its answer is held back.
const pathOf = ({ api }: Row) => new RegExp(`${api.replace('**', '').replace('*', '[^/]+')}$`);

// The server of one row: whose session it is, the answer to the action and what holds it.
class TheServer {
  user: MeResponse | null;
  sent = 0;
  held: Held | null = null;
  heldToken: Held | null = null;
  askedForTheHeldToken = 0;
  heldProfile: Held | null = null;
  askedForTheHeldProfile = 0;
  profileFails = 0;
  // The first request is refused with its token, and the new one comes once it is let go.
  newToken: Held | null = null;
  tokenRefused = false;
  askedAfterTheRefusal = 0;
  answer: Answer = { status: 204 };

  row: Row;
  apply: Row['apply'];
  // The groups are left by their own requests: once one is accepted, the list has no group.
  groupLeft = false;
  isDone = false;

  constructor(row: Row) {
    this.row = row;
    this.apply = row.apply;
    this.user = row.user;
    this.answer = row.accepted ?? this.answer;
  }

  async serve(page: Page): Promise<void> {
    let isPrepared = false;
    await withTheToken(page);
    await withTheListsOfTheUpload(page);
    await page.route('**/api/v1/languages', async (route) => {
      if (this.heldToken !== null) {
        this.askedForTheHeldToken += 1;
        await this.heldToken.done;
        await withTheToken(page);
      }
      if (this.tokenRefused) {
        this.askedAfterTheRefusal += 1;
        await this.newToken?.done;
        await withTheToken(page, 'a new token');
      }
      return route.fulfill({
        json: [
          { code: 'en', name: 'English' },
          { code: 'ru', name: 'Russian' },
        ],
      });
    });
    await page.route('**/api/v1/learning-links', (route) =>
      route.fulfill({ json: this.user === null || this.groupLeft ? [] : [aLink(this.user)] }),
    );
    await page.route('**/api/v1/users/me', async (route) => {
      if (route.request().method() !== 'GET') {
        return route.fallback();
      }
      const user = this.user;
      const fails = this.profileFails > 0;
      if (fails) {
        this.profileFails -= 1;
      }
      this.askedForTheHeldProfile += this.heldProfile === null ? 0 : 1;
      await this.heldProfile?.done;
      return route
        .fulfill(
          fails
            ? { status: 503, json: problem('common.unavailable') }
            : user === null
              ? { status: 401, json: problem('auth.unauthenticated') }
              : { json: user },
        )
        .catch(() => undefined);
    });
    await page.route('**/api/v1/materials/*/flagged-places', (route) =>
      route.fulfill({ json: thePlaces(this.row.places?.(this.isDone, isPrepared) ?? []) }),
    );
    await page.route(this.row.api, async (route) => {
      if (route.request().method() === this.row.madeOnTheWay) {
        isPrepared = true;
        return route.fulfill({ status: 204 });
      }
      if (route.request().method() !== this.row.method) {
        return route.fallback();
      }
      this.sent += 1;
      await this.held?.done;
      if (this.newToken !== null && this.sent === 1) {
        this.tokenRefused = true;
        return route.fulfill({ status: 403, json: problem('auth.csrf') });
      }
      this.groupLeft ||=
        this.answer.status < 300 && this.row.method === 'DELETE' && /groups/.test(this.row.api);
      if (this.answer.status < 300 && this.apply) {
        this.user = this.apply(this.user);
        this.isDone = true;
      }
      return route.fulfill(this.answer);
    });
  }
}

const network = (page: Page, event: 'offline' | 'online') =>
  page.evaluate((name) => window.dispatchEvent(new Event(name)), event);

// Opened, filled in and, unless the action goes by itself, not pressed yet. A letter is opened from another page,
// so that the network or the token can be taken away before its action goes.
async function open(page: Page, server: TheServer, before?: () => Promise<unknown>): Promise<void> {
  const { row } = server;
  await server.serve(page);
  if (row.button === undefined) {
    await page.goto('/sign-in');
    await expect(heading('Sign in')(page)).toBeVisible();
    await before?.();
    await page.evaluate((address) => {
      window.history.pushState({ idx: 1, key: 'letter', usr: null }, '', address);
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    }, row.path);
    await expect(heading('E-mail confirmation')(page)).toBeVisible();
    return;
  }
  await page.goto(row.path);
  await row.prepare?.(page);
  await expect(row.button(page)).toBeEnabled();
  await before?.();
}

async function start(page: Page, server: TheServer, before?: () => Promise<unknown>) {
  await open(page, server, before);
  await server.row.button?.(page).click();
}

async function left(page: Page, { leave }: Row): Promise<void> {
  const from = await page.getByRole('heading', { level: 1 }).innerText();
  await leave(page);
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(from);
}

// The place of the action does not offer it a second time.
async function expectOnItsWay(page: Page, { onItsWay, button }: Row): Promise<void> {
  await (onItsWay?.(page) ?? expect(button!(page)).toBeDisabled());
}

// The press has been taken here: from now on the action waits.
async function expectPressed(page: Page, row: Row): Promise<void> {
  await expect(row.button!(page)).toBeDisabled();
}

// A closed button tells only that the press was taken: that the token is asked for is told by the request itself.
async function untilItWaitsForTheToken(server: TheServer): Promise<void> {
  await expect.poll(() => server.askedForTheHeldToken).toBeGreaterThan(0);
}

// Its button is closed while it waits; a role got in another tab has no button at all.
async function isOnItsWay(page: Page, row: Row): Promise<boolean> {
  // Read at once: a button that goes away with its page must not be waited for.
  return row.button!(page).evaluateAll((buttons) =>
    buttons.some((button) => button.matches(':disabled, [aria-disabled="true"]')),
  );
}

// The language is changed as a user does it: a guest in the menu, a signed-in user on the screen of the profile.
async function turnToRussian(page: Page, server: TheServer): Promise<void> {
  if (server.user === null) {
    await page.getByRole('button', { name: 'Русский' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
    return;
  }
  await page.route('**/api/v1/users/me', (route) => {
    const change = route.request().method() === 'PATCH' ? route.request().postDataJSON() : null;
    if (server.user === null || !change?.interfaceLanguage) {
      return route.fallback();
    }
    server.user = { ...server.user, interfaceLanguage: 'ru' };
    return route.fulfill({ status: 204 });
  });
  await inTheMenu('Profile')(page);
  await theRow(/^Language/)(page);
  await page.getByLabel('Language').selectOption('ru');
  await submit(page).click();
  await expect(text('Язык сохранён.')(page)).toBeVisible();
}

test.describe.configure({ mode: 'parallel' });

for (const { name, row } of rows) {
  test.describe(name, () => {
    test.use({ user: GUEST });

    let server: TheServer;
    test.beforeEach(() => {
      server = new TheServer(row);
    });

    if (row.button !== undefined) {
      test('pressed twice: goes once', async ({ page }) => {
        server.held = heldBack();
        await open(page, server);

        await row.button!(page).dblclick();
        await expect.poll(() => server.sent).toBe(1);
        await everythingHasGone(page, pathOf(row));

        expect(server.sent).toBe(1);
      });
    }

    for (const [what, how] of [
      ['done', 'success'],
      ['refused', 'refusal'],
    ] as const) {
      test(`left before the answer: the ${how} is told`, async ({ page }) => {
        server.held = heldBack();
        server.answer = what === 'done' ? server.answer : row.refusal;
        await start(page, server);
        await expect.poll(() => server.sent).toBe(1);
        await left(page, row);

        server.held.letGo();

        const own = what === 'done' && row.toldOnItsPage;
        if (own || (row.toldOnItsPage && row.user === GUEST)) {
          await row.comeBack(page);
        }
        await expect((what === 'done' ? row.done : toldRefusal(row))(page)).toBeVisible();
        expect(server.sent).toBe(1);
      });
    }

    const inRussian = row.saidInRussian;
    if (inRussian !== null) {
      test('left, and the language changed before the answer: told in the new one', async ({
        page,
      }) => {
        server.held = heldBack();
        await start(page, server);
        await expect.poll(() => server.sent).toBe(1);
        await left(page, row);
        await turnToRussian(page, server);

        server.held.letGo();

        await expect(page.getByText(inRussian)).toBeVisible();
      });
    }

    for (const wait of ['the network', 'the token'] as const) {
      test(`left while it waits for ${wait}: ${row.notSentYet}`, async ({ page }) => {
        const token = heldBack();
        await start(page, server, async () => {
          if (wait === 'the network') {
            await network(page, 'offline');
          } else {
            await page.context().clearCookies();
            server.heldToken = token;
          }
        });
        if (wait === 'the token') {
          await untilItWaitsForTheToken(server);
        }
        await left(page, row);
        expect(server.sent).toBe(0);

        if (wait === 'the network') {
          await network(page, 'online');
        }
        token.letGo();
        await everythingHasGone(page);

        await expect.poll(() => server.sent).toBe(row.notSentYet === 'goes' ? 1 : 0);
      });
    }

    const goesAgain = row.notSentYet === 'goes' ? 'goes again' : 'does not go again';
    for (const moment of [
      'before its token is refused',
      'while a new token is asked for',
    ] as const) {
      test(`left ${moment}: ${goesAgain}`, async ({ page }) => {
        const refusal = heldBack();
        server.held = refusal;
        server.newToken = heldBack();
        await start(page, server);
        await expect.poll(() => server.sent).toBe(1);
        // The page opened next may ask for the languages too, from where the token comes.
        const theTokenIsRefused = async () => {
          refusal.letGo();
          await expect.poll(() => server.askedAfterTheRefusal).toBeGreaterThan(0);
        };

        if (moment === 'before its token is refused') {
          await left(page, row);
          if (row.notSentYet === 'taken back') {
            // It ends with the refusal: there is no second try, so no new token is asked for.
            await everythingHasGone(page, pathOf(row));
            const refused = page.waitForResponse(row.api);
            refusal.letGo();
            await refused;
            server.newToken.letGo();
            await everythingHasGone(page);
            // The one question is of this test: with it everythingHasGone sees that nothing more comes.
            expect(server.askedAfterTheRefusal).toBe(1);
            expect(server.sent).toBe(1);
            return;
          }
          await theTokenIsRefused();
        } else {
          await theTokenIsRefused();
          await left(page, row);
        }
        await untilUsed(page, '/api/v1/languages', server.newToken.letGo);
        await everythingHasGone(page);

        await expect.poll(() => server.sent).toBe(row.notSentYet === 'goes' ? 2 : 1);
      });
    }

    test('come back to before the answer: not offered again', async ({ page }) => {
      server.held = heldBack();
      await start(page, server);
      await expect.poll(() => server.sent).toBe(1);
      await left(page, row);

      await row.comeBack(page);

      await expectOnItsWay(page, row);
      server.held.letGo();
      await expect(row.done(page)).toBeVisible();
      expect(server.sent).toBe(1);
    });

    test('left before a pause of the server: told and kept', async ({ page }) => {
      server.held = heldBack();
      server.answer = PAUSE;
      await start(page, server);
      await expect.poll(() => server.sent).toBe(1);
      await left(page, row);

      server.held.letGo();

      if (row.toldOnItsPage && row.user === GUEST) {
        await row.comeBack(page);
      }
      await expect(page.getByText(PAUSE_TEXT).first()).toBeVisible();
      // The form opened again counts the same pause.
      if ((row.button === submit || row.countsThePause) && !row.toldOnItsPage) {
        await row.comeBack(page);
        await expect(page.getByRole('main').getByText(PAUSE_TEXT)).toBeVisible();
        await row.countsThePause?.(page);
        await expect(page.getByText(PAUSE_TEXT)).toHaveCount(1);
      }
    });

    if (row.readsTheProfile) {
      test('done, and the profile does not come: Try again asks only for the profile', async ({
        page,
      }) => {
        await start(page, server, () => {
          server.profileFails = 3;
          return Promise.resolve();
        });

        const again = page.getByRole('button', { name: /^(Try again|Повторить)$/ });
        await expect(again).toBeVisible({ timeout: 15_000 });
        await again.click();

        await expect(again).toBeHidden();
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await everythingHasGone(page);
        expect(server.sent).toBe(1);
        await expect(page.getByRole('dialog')).toBeHidden();
      });

      test('done, and come back to while the profile is read: not offered again', async ({
        page,
      }) => {
        const profile = heldBack();
        await start(page, server, () => {
          server.heldProfile = profile;
          return Promise.resolve();
        });
        await expect.poll(() => server.sent).toBe(1);
        await left(page, row);

        await row.comeBack(page);

        // The result of a letter waits for no profile.
        await (row.toldOnItsPage && row.user === GUEST
          ? expect(row.done(page)).toBeVisible()
          : expectOnItsWay(page, row));
        await expect(page.getByText('did not keep the session')).toHaveCount(0);
        profile.letGo();
        await expect(row.done(page)).toBeVisible();
        await expect(page.getByRole('dialog')).toBeHidden();
        expect(server.sent).toBe(1);
      });
    }

    if (!row.ofAnyUser && row.user !== GUEST) {
      for (const how of ['success', 'refusal'] as const) {
        test(`another user has signed in before the answer: nothing of the ${how} is shown`, async ({
          page,
        }) => {
          server.held = heldBack();
          server.answer = how === 'refusal' ? row.refusal : server.answer;
          await start(page, server);
          await expect.poll(() => server.sent).toBe(1);
          const other = await page.context().newPage();
          await other.goto('/');
          // The next user has the other role, so the menu tells whose profile is shown.
          const taught = row.user?.roles[0] === 'learner';
          server.user = { ...bob, roles: [taught ? 'teacher' : 'learner'], emailConfirmed: false };
          // What is shown before the profile is read, and what is told after it.
          const profile = heldBack();
          server.heldProfile = profile;
          server.askedForTheHeldProfile = 0;
          await other.evaluate(() => new BroadcastChannel('ilp.user').postMessage('user-changed'));
          // Only the question "who am I" tells that this tab has heard of the change.
          await expect.poll(() => server.askedForTheHeldProfile).toBeGreaterThan(0);
          const nothingOfTheUserBefore = async () => {
            await expect(page.getByRole('dialog')).toHaveCount(0);
            await expect(row.done(page)).toHaveCount(0);
            await expect(page.getByText(row.refused.reason)).toHaveCount(0);
            await expect(page.getByText('Travel.pdf')).toHaveCount(0);
          };
          await nothingOfTheUserBefore();
          const answered = page.waitForResponse(row.api);

          // The server has carried it out for the user who asked, not for the one signed in now.
          server.apply = undefined;
          server.held.letGo();
          await answered;
          await everythingHasGone(page, /\/users\/me$/);
          await nothingOfTheUserBefore();
          await untilUsed(page, '/api/v1/users/me', profile.letGo);
          await everythingHasGone(page);

          await row.toTheMenu?.(page);
          await expect(ofTheMenu(page, taught ? 'Lessons' : 'Today')).toBeVisible();
          await expect(ofTheMenu(page, taught ? 'Today' : 'Lessons')).toHaveCount(0);
          await nothingOfTheUserBefore();
        });
      }
    }

    if (row.doneInAnotherTab !== 'no data') {
      const both = row.doneInAnotherTab === 'goes' ? 2 : 1;
      for (const wait of ['the network', 'the token'] as const) {
        test(`done in another tab while it waits for ${wait}: ${row.doneInAnotherTab}`, async ({
          page,
        }) => {
          const other = await page.context().newPage();
          await server.serve(other);
          await other.goto(row.path);
          await row.prepare?.(other);
          await expect(row.button!(other)).toBeEnabled();
          const token = heldBack();
          await start(page, server, async () => {
            if (wait === 'the network') {
              await network(page, 'offline');
            } else {
              await page.context().clearCookies();
              server.heldToken = token;
            }
          });
          await expectPressed(page, row);
          if (wait === 'the token') {
            await untilItWaitsForTheToken(server);
          }
          await withTheToken(page);
          const heard = await countTheMessages(page);

          await row.button!(other).click();
          await expect(row.done(other)).toBeVisible();
          // An action that goes anyway tells nothing to wait for.
          if (both === 1) {
            await expect.poll(heard).toBeGreaterThan(0);
          }
          expect(server.sent).toBe(1);

          if (wait === 'the network') {
            await network(page, 'online');
            await everythingHasGone(page);
          } else {
            await untilUsed(page, '/api/v1/languages', token.letGo);
          }
          await expect.poll(() => server.sent).toBe(both);
          // The place of the action is free again: what waited has ended.
          await expect.poll(() => isOnItsWay(page, row)).toBe(false);
          expect(server.sent).toBe(both);
        });
      }
    }

    if (row.seenInAnotherTab) {
      const seen = row.seenInAnotherTab;
      test('done: another tab of the user shows it', async ({ page }) => {
        const other = await page.context().newPage();
        await server.serve(other);
        await other.goto('/profile');
        await expect(heading('Profile')(other)).toBeVisible();

        await start(page, server);

        await expect(seen(other)).toBeVisible();
        await expect(other.getByRole('dialog')).toBeHidden();
      });
    }
  });
}
