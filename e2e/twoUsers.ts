import type { Page } from '@playwright/test';
import type { LearningLinkResponse, MeResponse } from '../src/shared/models/api/index.ts';
import { learner, withTheToken } from './app.ts';

// Two users of one browser: what the server answers depends on whose session the shared cookie holds now.
export const ANNA = 'Anna Kowalska';
export const BOB = 'Bob Brown';
export const anna: MeResponse = { ...learner, displayName: ANNA, email: 'anna@example.com' };
export const bob: MeResponse = { ...learner, displayName: BOB, email: 'bob@example.com' };

export function aLink(user: MeResponse): LearningLinkResponse {
  return {
    id: `link-of-${user.email}`,
    kind: 'with_teacher',
    groups: [{ id: `group-of-${user.email}`, name: `Group of ${user.displayName ?? ''}` }],
    startedAt: '2026-12-01T10:00:00Z',
    studyLanguage: 'ru',
    teacherName: 'Teacher Tina',
  };
}

// An answer the test lets go at the moment it chooses.
export function heldBack() {
  let letGo = () => {};
  const done = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  return { done, letGo };
}

export type Held = ReturnType<typeof heldBack>;

type Write = { name: unknown; signedIn: string | null; status: number };

const NOBODY = { status: 401, json: { code: 'auth.unauthenticated', requestId: 'r' } };

// The server of the test: one cookie of the session for all tabs, as in a real browser.
export class Server {
  signedIn: MeResponse | null = null;
  // Who signs in with which address.
  accounts: readonly MeResponse[] = [anna, bob];
  readonly writes: Write[] = [];
  readonly heldSignIns = new Map<string, Held>();
  heldToken: Held | null = null;
  refuseTheFirstWrite = false;
  // The browser refuses the cookie: the sign-in is accepted, and the next "who am I" names nobody.
  keepsNoSession = false;
  // A saved name is what the next "who am I" says, as on the real server.
  appliesWrites = false;
  // The next "who am I" is answered as things stand when it is asked, but reaches the page when the test lets it go.
  nextRead: Held | null = null;
  // The next "who am I" fails with this status.
  nextReadFails: number | null = null;
  // Every "who am I" fails with this status until the test takes it away.
  readsFail: number | null = null;
  heldConsent: Held | null = null;
  readonly consents: boolean[] = [];

  holdTheNextRead(): Held {
    this.nextRead = heldBack();
    return this.nextRead;
  }

  async serve(page: Page): Promise<void> {
    await withTheToken(page);
    await page.route('**/api/v1/users/me', async (route) => {
      if (route.request().method() === 'GET') {
        const held = this.nextRead;
        const fails = this.readsFail ?? this.nextReadFails;
        this.nextRead = null;
        this.nextReadFails = null;
        const answer =
          fails !== null
            ? { status: fails, json: { code: 'common.unavailable', requestId: 'r' } }
            : this.signedIn === null
              ? NOBODY
              : { status: 200, json: this.signedIn };
        await held?.done;
        return route.fulfill(answer);
      }
      const name = (route.request().postDataJSON() as { displayName?: unknown }).displayName;
      const write: Write = { name, signedIn: this.signedIn?.email ?? null, status: 204 };
      if (this.refuseTheFirstWrite && this.writes.length === 0) {
        write.status = 403;
        this.writes.push(write);
        return route.fulfill({ status: 403, json: { code: 'auth.csrf', requestId: 'r' } });
      }
      this.writes.push(write);
      if (this.appliesWrites && this.signedIn !== null && typeof name === 'string') {
        this.signedIn = { ...this.signedIn, displayName: name };
      }
      return route.fulfill({ status: 204 });
    });
    await page.route('**/api/v1/users/me/statistics-consent', async (route) => {
      const { given } = route.request().postDataJSON() as { given: boolean };
      this.consents.push(given);
      // The server applies the choice for the user of the cookie the request came with.
      const sender = this.signedIn?.email;
      await this.heldConsent?.done;
      if (this.signedIn !== null && this.signedIn.email === sender) {
        this.signedIn = {
          ...this.signedIn,
          statisticsConsent: given,
          statisticsConsentQuestionPending: false,
        };
      }
      return route.fulfill({ status: 204 });
    });
    await page.route('**/api/v1/sessions', async (route) => {
      const { email } = route.request().postDataJSON() as { email: string };
      await this.heldSignIns.get(email)?.done;
      const user = this.accounts.find((account) => account.email === email) ?? null;
      this.signedIn = this.keepsNoSession ? null : user;
      return route.fulfill({ status: 201 });
    });
    await page.route('**/api/v1/sessions/current', (route) => {
      this.signedIn = null;
      return route.fulfill({ status: 204 });
    });
    await page.route('**/api/v1/learning-links', (route) =>
      route.fulfill({ json: this.signedIn === null ? [] : [aLink(this.signedIn)] }),
    );
    await page.route('**/api/v1/languages', async (route) => {
      await this.heldToken?.done;
      return route.fulfill({
        json: [
          { code: 'en', name: 'English' },
          { code: 'ru', name: 'Russian' },
        ],
      });
    });
  }
}

// The changes of the own data beside those of the common server: what each of them leaves in the answer "who am I".
export class OneUser extends Server {
  readonly sent: string[] = [];

  constructor(user: MeResponse) {
    super();
    this.signedIn = user;
  }

  change(changed: Partial<MeResponse>): void {
    this.signedIn = this.signedIn && { ...this.signedIn, ...changed };
  }

  override async serve(page: Page): Promise<void> {
    await super.serve(page);
    page.on('request', (request) => {
      if (request.method() !== 'GET') {
        this.sent.push(`${request.method()} ${new URL(request.url()).pathname}`);
      }
    });
    await page.route('**/api/v1/users/me', (route) => {
      if (route.request().method() !== 'PATCH') {
        return route.fallback();
      }
      this.change(route.request().postDataJSON() as Partial<MeResponse>);
      return route.fulfill({ status: 204 });
    });
    for (const [kind, role] of [
      ['teaching', 'teacher'],
      ['learning', 'learner'],
    ] as const) {
      await page.route(`**/api/v1/users/me/${kind}`, (route) => {
        this.change({ roles: [...new Set([...(this.signedIn?.roles ?? []), role])] });
        return route.fulfill({ status: 204 });
      });
    }
    await page.route('**/api/v1/email-confirmations', (route) => {
      const { value } = route.request().postDataJSON() as { value: string };
      if (value === 'own') {
        this.change({ emailConfirmed: true });
      }
      return route.fulfill({ status: 204 });
    });
  }
}

export async function anotherTab(page: Page, server: Server): Promise<Page> {
  const other = await page.context().newPage();
  await server.serve(other);
  return other;
}

export async function signIn(page: Page, user: MeResponse): Promise<void> {
  await page.getByLabel('E-mail').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill('a password of the test');
  await page.getByRole('button', { name: 'Sign in' }).click();
}

// Neither the channel nor the storage carries a message to this tab: it learns of another user only by asking.
export async function deafToTheOtherTabs(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'BroadcastChannel');
    Storage.prototype.setItem = () => {
      throw new DOMException('The storage is full.', 'QuotaExceededError');
    };
  });
}
