import type { ComponentType } from 'react';
import { createBrowserRouter, redirect, type RouteObject } from 'react-router';
import { hearOfEveryLeaving } from '../shared/services/owner';
import { SIGN_IN_PATH } from './access';
import { AppLayout } from './AppLayout';
import { NotFoundPage } from './NotFoundPage';
import type { RouteHandle } from './openedRoute';
import { RouteErrorPage } from './RouteErrorPage';
import { roleOfPath } from './sections';
import { StartPage } from './StartPlaceholder';

// The code of a page is downloaded only when the page is opened.
function page(load: () => Promise<{ default: ComponentType }>) {
  return async () => ({ Component: (await load()).default });
}

// The role of a section is written into each of its routes, so the access is checked by the chosen route.
function withRoles(routes: RouteObject[]): RouteObject[] {
  return routes.map((route) => {
    const role = route.path === undefined ? null : roleOfPath(`/${route.path}`);
    return role === null ? route : { ...route, handle: { role } satisfies RouteHandle };
  });
}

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
            lazy: page(() => import('../features/auth/pages/SignInPage')),
          },
          {
            path: 'create-account',
            handle: { guest: true } satisfies RouteHandle,
            lazy: page(() => import('../features/auth/pages/CreateAccountPage')),
          },
          {
            path: 'forgot-password',
            // A user signed in with another account may need a new link for a forgotten password too.
            handle: { forEveryone: true } satisfies RouteHandle,
            lazy: page(() => import('../features/auth/pages/ForgotPasswordPage')),
          },
          {
            path: 'password-reset',
            handle: { forEveryone: true, ownSignIn: true } satisfies RouteHandle,
            lazy: page(() => import('../features/auth/pages/PasswordResetPage')),
          },
          {
            path: 'email-confirmation',
            handle: { forEveryone: true, ownSignIn: true } satisfies RouteHandle,
            lazy: page(() => import('../features/auth/pages/EmailConfirmationPage')),
          },
          { path: 'lessons', lazy: page(() => import('../features/lessons/pages/LessonsPage')) },
          {
            path: 'lessons/:lessonId',
            lazy: page(() => import('../features/lessons/pages/LessonSummaryPage')),
          },
          { path: 'students', lazy: page(() => import('../features/students/pages/StudentsPage')) },
          {
            path: 'students/:studentId',
            lazy: page(() => import('../features/students/pages/StudentCardPage')),
          },
          {
            path: 'students/:studentId/proposals/:proposalId',
            lazy: page(() => import('../features/students/pages/AdaptationProposalPage')),
          },
          {
            path: 'students/:studentId/homework/new',
            lazy: page(() => import('../features/students/pages/HomeworkAssignmentPage')),
          },
          {
            path: 'library',
            lazy: page(() => import('../features/library/pages/AuthorLibraryPage')),
          },
          {
            path: 'library/upload',
            lazy: page(() => import('../features/library/pages/MaterialUploadPage')),
          },
          {
            path: 'library/materials/:materialId/split',
            lazy: page(() => import('../features/library/pages/DocumentSplitPage')),
          },
          {
            path: 'library/materials/:materialId/report',
            lazy: page(() => import('../features/library/pages/ParsingReportPage')),
          },
          {
            path: 'library/materials/:materialId/flagged',
            lazy: page(() => import('../features/library/pages/FlaggedItemsPage')),
          },
          {
            path: 'library/exercises/:exerciseId/presentation',
            lazy: page(() => import('../features/library/pages/ExercisePresentationPage')),
          },
          { path: 'today', lazy: page(() => import('../features/today/pages/DailyQueuePage')) },
          {
            path: 'today/tasks/:taskId',
            lazy: page(() => import('../features/today/pages/TaskPage')),
          },
          { path: 'level', lazy: page(() => import('../features/level/pages/MyLevelPage')) },
          { path: 'profile', lazy: page(() => import('../features/profile/pages/ProfilePage')) },
          {
            path: 'profile/name',
            lazy: page(() => import('../features/profile/pages/NamePage')),
          },
          {
            path: 'profile/email',
            lazy: page(() => import('../features/profile/pages/EmailPage')),
          },
          {
            path: 'profile/password',
            lazy: page(() => import('../features/profile/pages/PasswordPage')),
          },
          {
            path: 'profile/language',
            lazy: page(() => import('../features/profile/pages/LanguagePage')),
          },
          {
            path: 'profile/time-zone',
            lazy: page(() => import('../features/profile/pages/TimeZonePage')),
          },
          {
            path: 'profile/groups',
            lazy: page(() => import('../features/profile/pages/GroupsPage')),
            handle: { role: 'learner' },
          },
          { path: '*', Component: NotFoundPage },
        ]),
      },
    ],
  },
]);

hearOfEveryLeaving(router);
