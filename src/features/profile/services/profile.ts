import { useMutation } from '@tanstack/react-query';
import { chooseLanguage } from '../../../shared/i18n/i18n';
import type {
  EmailCorrectionRequest,
  LearningLinkResponse,
  PasswordChangeRequest,
  ProfileChangeRequest,
} from '../../../shared/models/api';
import { rolesOf } from '../../../shared/models/role';
import { LEARNING_LINKS_KEY } from '../../../shared/services/learningLinks';
import {
  forgetThePauseOfTheAddressBefore,
  noteTheCorrection,
  showAndTellTheChange,
  showTheChange,
} from '../../../shared/services/me';
import {
  canHearTheOtherTabs,
  type Correction,
  tellTheChangeOfTheLinks,
  tellTheCorrection,
} from '../../../shared/services/otherTabs';
import { isLeft, type Owner, owned } from '../../../shared/services/owner';
import {
  type ApiError,
  currentSession,
  isApiError,
  request,
} from '../../../shared/services/request';
import { windowOf } from '../../../shared/services/toastHost';
import { useToasts } from '../../../shared/services/toasts';
import { displayNameAsKept } from './displayName';

const NOT_FOUND = 404;
const NOT_FOUND_CODE = 'common.not-found';

// The texts are of the profile, which its page has loaded before.
// teaching adds the role of a teacher, learning the role of a learner; neither can be taken back.
export function useStartRole(kind: 'teaching' | 'learning') {
  return useMutation({
    ...owned(
      async (_: void, asked, client) => {
        await request<void>(`/api/v1/users/me/${kind}`, { method: 'PUT' }, asked);
        await showAndTellTheChange(client);
      },
      {
        action: kind,
        // Added in another tab meanwhile, the role is there: nothing is left to ask for.
        saved: (user) =>
          String(rolesOf(user).includes(kind === 'teaching' ? 'teacher' : 'learner')),
      },
    ),
    // The message comes also after the window was closed with Cancel while the server answered.
    onSuccess: (_data, _variables, _result, context) =>
      useToasts
        .getState()
        .showDone(
          kind === 'teaching' ? 'profile:teach.done' : 'profile:learn.done',
          windowOf(context),
        ),
  });
}

// The user is not in the group any more, removed by the teacher or with the group gone: the wish is done.
async function leave(groupId: string, asked: Owner): Promise<void> {
  try {
    await request<void>(
      `/api/v1/groups/${encodeURIComponent(groupId)}/membership`,
      { method: 'DELETE' },
      asked,
    );
  } catch (error) {
    // request gives every failure as an ApiError, an answer without a connection too.
    const failure = error as ApiError;
    if (failure.status !== NOT_FOUND || failure.problem?.code !== NOT_FOUND_CODE) {
      throw error;
    }
  }
}

export function useLeaveGroup() {
  return useMutation({
    ...owned(
      async (groupId: string, asked, client) => {
        await leave(groupId, asked);
        tellTheChangeOfTheLinks();
        // The group left goes from the list at once: a list asked again and failing still has no action for it.
        client.setQueryData<LearningLinkResponse[]>(LEARNING_LINKS_KEY, (links) =>
          links?.map((link) => ({
            ...link,
            groups: link.groups.filter((group) => group.id !== groupId),
          })),
        );
        await client.refetchQueries({ queryKey: LEARNING_LINKS_KEY });
      },
      { action: 'leaving-a-group' },
    ),
    onSuccess: (_data, _variables, _result, context) =>
      useToasts.getState().showDone('profile:groups.left', windowOf(context)),
  });
}

function sendJson(
  path: string,
  method: 'PATCH' | 'PUT',
  body: unknown,
  asked: Owner,
): Promise<void> {
  return request<void>(
    path,
    { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
    asked,
  );
}

// After each change the profile shows what the server has saved, so "who am I" is asked anew.
// Each row of the profile is its own action: a name on its way does not hold the time zone.
const ROW_OF = { name: 'name', 'time-zone': 'timeZone', language: 'language' } as const;
const FIELD_OF = {
  name: 'displayName',
  'time-zone': 'timeZone',
  language: 'interfaceLanguage',
} as const;

// The screen turns to the new language before the change is over: the message is in it too, and no other language
// is chosen in the form meanwhile. Not for another user who has signed in since.
async function turnToTheLanguage(language: string | undefined, { owner }: Owner): Promise<void> {
  if (language !== undefined && owner === currentSession()) {
    await chooseLanguage(language);
  }
}

export function useChangeProfile(action: keyof typeof ROW_OF) {
  const row = ROW_OF[action];
  return useMutation({
    ...owned(
      async (change: ProfileChangeRequest, asked, client) => {
        await sendJson('/api/v1/users/me', 'PATCH', change, asked);
        const now = await showAndTellTheChange(client);
        // Another tab may have saved another language since: the one of the profile is taken.
        await turnToTheLanguage(
          change.interfaceLanguage && (now?.interfaceLanguage ?? change.interfaceLanguage),
          asked,
        );
      },
      {
        action,
        // A user without a name yet is not one named "null".
        saved: (user) => user[FIELD_OF[action]] ?? null,
        makes: ({ displayName, ...change }) =>
          displayName === undefined
            ? change
            : { ...change, displayName: displayNameAsKept(displayName) },
        outdatedBy: [action],
        toldWhenOutdated: true,
      },
    ),
    // Told also after the form was left; the form open still only leads back to the profile.
    onSuccess: (_data, _variables, _result, context) =>
      useToasts.getState().showDone(`profile:saved.${row}`, windowOf(context)),
    meta: { refusalShownByForm: true, nameOfTheForm: `profile:rows.${row}` },
  });
}

// The address was confirmed in the meantime, by a link of a letter: there is nothing to correct any more.
const ALREADY_CONFIRMED = 'user.email-already-confirmed';

function isConfirmedAlready(error: unknown): boolean {
  return isApiError(error) && error.problem?.code === ALREADY_CONFIRMED;
}

// Any answer "who am I" may name the new address before the correction itself is answered, so it is expected
// from the sending on, here and in the other tabs. Not where a message about another user may be lost:
// the address may be of that user, and only an accepted correction tells that it is the own one.
async function expectingTheAddress(
  address: string,
  asked: Owner,
  send: (asked: Owner) => Promise<void>,
): Promise<void> {
  const tell = (state: Correction['state']) => {
    noteTheCorrection({ address, state });
    tellTheCorrection({ address, state });
  };
  let told = false;
  const tellThatItIsNotOnItsWay = () => {
    if (told) {
      tell('failed');
      told = false;
    }
  };
  try {
    await send({
      ...asked,
      // Taken back while it waits for a new token, it must not end later over the same address sent anew.
      onRefusedToken: () => {
        tellThatItIsNotOnItsWay();
        asked.onRefusedToken();
      },
      beforeSending: async () => {
        await asked.beforeSending();
        if (canHearTheOtherTabs()) {
          tell('sent');
          told = true;
        }
      },
    });
  } catch (error) {
    // Also when no answer tells whether it was accepted: that the address is still the own one is not certain.
    // A correction taken back before it was sent says nothing of the same address sent after it.
    tellThatItIsNotOnItsWay();
    throw error;
  }
  tell('accepted');
}

// The page of the correction leads back to the profile once the address is confirmed, so the reason goes in a message.
export function useCorrectEmail() {
  return useMutation({
    ...owned(
      async (correction: EmailCorrectionRequest, asked, client) => {
        try {
          await expectingTheAddress(correction.email, asked, (expecting) =>
            sendJson('/api/v1/users/me/email', 'PUT', correction, expecting),
          );
          forgetThePauseOfTheAddressBefore(client, correction.email);
        } catch (error) {
          if (isConfirmedAlready(error)) {
            await showAndTellTheChange(client);
          }
          throw error;
        }
        await showTheChange(client);
      },
      {
        action: 'email',
        saved: ({ email }) => email,
        outdatedBy: ['email'],
        toldWhenOutdated: true,
      },
    ),
    onSuccess: (_data, _variables, _result, context) =>
      useToasts.getState().showDone('profile:email.saved', windowOf(context)),
    onError: (error, _variables, _result, context) => {
      // A form left before the answer has it told with its name by the common handler.
      if (isConfirmedAlready(error) && !isLeft(context)) {
        useToasts.getState().showDone(`refusals.${ALREADY_CONFIRMED}`, windowOf(context));
      }
    },
    meta: {
      refusalShownByForm: true,
      nameOfTheForm: 'profile:rows.email',
      // The page leads back to the profile then, and its form shows nothing.
      mayBeOnAnotherScreen: isConfirmedAlready,
    },
  });
}

export function useChangePassword() {
  return useMutation({
    ...owned(
      async (change: PasswordChangeRequest, asked, client) => {
        await sendJson('/api/v1/users/me/password', 'PUT', change, asked);
        await showTheChange(client);
      },
      { action: 'password' },
    ),
    onSuccess: (_data, _variables, _result, context) =>
      useToasts.getState().showDone('profile:password.saved', windowOf(context)),
    meta: { refusalShownByForm: true, nameOfTheForm: 'profile:rows.password' },
  });
}
