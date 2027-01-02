import type { ComponentType } from 'react';
import { createBrowserRouter, redirect, type RouteObject } from 'react-router';
import { LETTER_PAGES } from '../features/auth/paths';
import { takeTheLinksOfTheLetters } from '../shared/services/linkValue';
import { hearOfEveryLeaving } from '../shared/services/owner';
import { SIGN_IN_PATH } from './access';
import { AppLayout } from './AppLayout';
import { NotFoundPage } from './NotFoundPage';
import type { RouteHandle } from './openedRoute';
import { RouteErrorPage } from './RouteErrorPage';
import { roleOfPath } from './sections';
import { StartPage } from './StartPlaceholder';
import { forgetTheTextsAskedFor, TextsOfThePage } from './TextsOfThePage';

// The code of a page is downloaded only when the page is opened, and then the texts of its section.
function page(load: () => Promise<{ default: ComponentType }>, texts?: string) {
  return async () => {
    const { default: Page } = await load();
    return {
      Component:
        texts === undefined
          ? Page
          : () => (
              <TextsOfThePage section={texts}>
                <Page />
              </TextsOfThePage>
            ),
    };
  };
}

// The role of a section is written into each of its routes, so the access is checked by the chosen route.
function withRoles(routes: RouteObject[]): RouteObject[] {
  return routes.map((route) => {
    const role = route.path === undefined ? null : roleOfPath(`/${route.path}`);
    if (role === null) {
      return route;
    }
    const own = route.handle as RouteHandle | undefined;
    return { ...route, handle: { ...own, role } satisfies RouteHandle };
  });
}

takeTheLinksOfTheLetters(LETTER_PAGES);

export const router = createBrowserRouter([
  {
    path: '/',
    Component: AppLayout,
    ErrorBoundary: RouteErrorPage,
    HydrateFallback: StartPage,
    children: [
      {
        // A failure of one page leaves the menu on the screen.
        ErrorBoundary: RouteErrorPage,
        children: withRoles([
          { index: true, loader: () => redirect(SIGN_IN_PATH) },
          {
            path: 'sign-in',
            handle: { guest: true } satisfies RouteHandle,
            lazy: page(() => import('../features/auth/pages/SignInPage'), 'auth'),
          },
          {
            path: 'create-account',
            handle: { guest: true } satisfies RouteHandle,
            lazy: page(() => import('../features/auth/pages/CreateAccountPage'), 'auth'),
          },
          {
            path: 'forgot-password',
            // A user signed in with another account may need a new link for a forgotten password too.
            handle: { forEveryone: true } satisfies RouteHandle,
            lazy: page(() => import('../features/auth/pages/ForgotPasswordPage'), 'auth'),
          },
          {
            path: 'password-reset',
            handle: { forEveryone: true, ownSignIn: true } satisfies RouteHandle,
            lazy: page(() => import('../features/auth/pages/PasswordResetPage'), 'auth'),
          },
          {
            path: 'email-confirmation',
            handle: { forEveryone: true, ownSignIn: true } satisfies RouteHandle,
            lazy: page(() => import('../features/auth/pages/EmailConfirmationPage'), 'auth'),
          },
          {
            path: 'lessons',
            lazy: page(() => import('../features/lessons/pages/LessonsPage'), 'lessons'),
          },
          {
            path: 'lessons/:lessonId',
            lazy: page(() => import('../features/lessons/pages/LessonSummaryPage'), 'lessons'),
          },
          { path: 'students', lazy: page(() => import('../features/students/pages/StudentsPage')) },
          {
            path: 'students/:studentId',
            lazy: page(() => import('../features/students/pages/StudentCardPage'), 'students'),
          },
          {
            path: 'students/:studentId/proposals/:proposalId',
            lazy: page(
              () => import('../features/students/pages/AdaptationProposalPage'),
              'students',
            ),
          },
          {
            path: 'students/:studentId/homework/new',
            lazy: page(
              () => import('../features/students/pages/HomeworkAssignmentPage'),
              'students',
            ),
          },
          {
            path: 'library',
            lazy: page(() => import('../features/library/pages/AuthorLibraryPage'), 'library'),
          },
          {
            path: 'library/upload',
            lazy: page(() => import('../features/library/pages/MaterialUploadPage'), 'library'),
          },
          {
            path: 'library/materials/:materialId/split',
            lazy: page(() => import('../features/library/pages/DocumentSplitPage'), 'library'),
          },
          {
            path: 'library/materials/:materialId/report',
            lazy: page(() => import('../features/library/pages/ParsingReportPage'), 'library'),
          },
          {
            path: 'library/materials/:materialId/flagged',
            handle: { noMenuOnPhone: true } satisfies RouteHandle,
            lazy: page(() => import('../features/library/pages/FlaggedPlacesPage'), 'library'),
          },
          {
            path: 'library/exercises/:exerciseId/presentation',
            lazy: page(
              () => import('../features/library/pages/ExercisePresentationPage'),
              'library',
            ),
          },
          {
            path: 'today',
            lazy: page(() => import('../features/today/pages/DailyQueuePage'), 'today'),
          },
          {
            path: 'today/tasks/:taskId',
            lazy: page(() => import('../features/today/pages/TaskPage'), 'today'),
          },
          { path: 'level', lazy: page(() => import('../features/level/pages/MyLevelPage')) },
          {
            path: 'profile',
            lazy: page(() => import('../features/profile/pages/ProfilePage'), 'profile'),
          },
          {
            path: 'profile/name',
            lazy: page(() => import('../features/profile/pages/NamePage'), 'profile'),
          },
          {
            path: 'profile/email',
            lazy: page(() => import('../features/profile/pages/EmailPage'), 'profile'),
          },
          {
            path: 'profile/password',
            lazy: page(() => import('../features/profile/pages/PasswordPage'), 'profile'),
          },
          {
            path: 'profile/language',
            lazy: page(() => import('../features/profile/pages/LanguagePage'), 'profile'),
          },
          {
            path: 'profile/time-zone',
            lazy: page(() => import('../features/profile/pages/TimeZonePage'), 'profile'),
          },
          {
            path: 'profile/groups',
            lazy: page(() => import('../features/profile/pages/GroupsPage'), 'profile'),
            handle: { role: 'learner' },
          },
          { path: '*', Component: NotFoundPage },
        ]),
      },
    ],
  },
]);

hearOfEveryLeaving(router);

let opened = router.state.location;
router.subscribe(({ location }) => {
  if (location !== opened) {
    opened = location;
    forgetTheTextsAskedFor();
  }
});
