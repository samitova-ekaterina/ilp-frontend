# ILP front end

[![Checks](https://github.com/samitova-ekaterina/ilp-frontend/actions/workflows/checks.yml/badge.svg?branch=develop)](https://github.com/samitova-ekaterina/ilp-frontend/actions/workflows/checks.yml)

The browser application of ILP, a web system that turns PDF learning materials into interactive exercises with adaptive spaced repetition. It is a single-page application written in React and TypeScript and built with Vite. The server lives in the repository [ilp-backend](https://github.com/samitova-ekaterina/ilp-backend).

## How to run the project

You need Node.js 24 (the file `.node-version` names the version) and npm.

| Command                      | What it does                                                                                                                                                                                                                                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm ci`                     | Installs the libraries exactly as `package-lock.json` records them                                                                                                                                                                                                                                                 |
| `npm run dev`                | Starts the application at `http://localhost:5173`; requests that start with `/api` are passed to the server at `http://localhost:8080`                                                                                                                                                                             |
| `npm run build`              | Checks the types and builds the application into the folder `dist`                                                                                                                                                                                                                                                 |
| `npm run preview`            | Serves the built application on the local computer                                                                                                                                                                                                                                                                 |
| `npm run lint`               | Checks the code style with ESLint                                                                                                                                                                                                                                                                                  |
| `npm run lint:styles`        | Checks with Stylelint that the style files of components take colours, fonts and spacing from the style variables                                                                                                                                                                                                  |
| `npm run format:check`       | Checks the code format with Prettier; `npm run format` rewrites the files                                                                                                                                                                                                                                          |
| `npm run test`               | Runs the component tests and measures the coverage; the run fails when a test fails or when the tests cover less than 80 % of the lines. `npm run test:watch` runs the tests again after every change of the code                                                                                                  |
| `npm run test:e2e`           | Builds the application, opens it in three browser engines (Chromium, Firefox, WebKit) and in two window sizes, a phone 360 px wide and a computer, and runs the end-to-end tests with the accessibility check. The browsers are downloaded once with `npx playwright install chromium firefox webkit`              |
| `npm run test:mutation`      | Changes the code of the request layer and of error handling in small ways and checks that the component tests notice each change; the run fails when they notice less than 80 % of the changes. It takes several minutes and is not a part of `npm run check`                                                      |
| `npm run api:types`          | Generates the TypeScript types of requests and responses from the saved API description                                                                                                                                                                                                                            |
| `npm run libraries:licences` | Checks the licences of the libraries that go into the application against the allowed list (MIT, ISC, Apache-2.0, BSD and, for the fonts of Fontsource only, OFL-1.1) and writes the list to `reports/licences`; first checks the check itself on examples; the build and check tools are not checked for licences |
| `npm run libraries:audit`    | Checks all packages, the build and check tools included, for known vulnerabilities with `npm audit`; the run fails on a critical vulnerability. It needs the internet and is not a part of `npm run check`                                                                                                         |
| `npm run check`              | Runs the code style check, the check of style files, the format check, the licence check, the component tests with the coverage threshold, the build and the end-to-end tests one after another                                                                                                                    |

To see data from the server, start `ilp-backend` first; its README says how.

In Windows PowerShell with scripts disabled by the execution policy, call `npm.cmd` instead of `npm`.

## Where the Front-End criterion is implemented

The table lists what is in the repository now.

| Requirement                                                                     | Where                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A single-page application built with a modern framework and a bundler           | React 19 and Vite 8: `index.html`, `src/main.tsx`, `vite.config.ts`                                                                                                                                                                                                                                                                                                                             |
| A clear project structure                                                       | `src/app` holds the start of the application and its common settings, `src/features` holds one folder for every section of the application, `src/shared` holds what all sections use, in the folders `components`, `services`, `models`, `styles` and `i18n`. A folder appears together with its first code                                                                                     |
| Separation into feature modules                                                 | A section takes common things from `src/shared` and never imports from another section; `src/shared` imports from no section. ESLint checks both rules: `eslint.config.js`                                                                                                                                                                                                                      |
| Clear data interfaces and types for the API                                     | `api/openapi.json` is the saved API description of the server; the types in `src/shared/models/api` are generated from it and are not written by hand                                                                                                                                                                                                                                           |
| Pages and routing                                                               | `src/app/router.tsx` lists every address of the application; the pages live in `src/features/<section>/pages`. `src/app/access.ts` decides who may see a page. The sections below name the pages and say where a guest and a person of each role get to                                                                                                                                         |
| Lazy loading of routes                                                          | Every page is a separate file of the build and is downloaded when it is opened: the function `page` in `src/app/router.tsx`                                                                                                                                                                                                                                                                     |
| Centralized request handling                                                    | `src/shared/services/request.ts` is the only file that calls `fetch`, and ESLint forbids `fetch` anywhere else. A failed request becomes an `ApiError` with the status and the error body of the server. The same file sends the anti-forgery token with every changing request. `src/shared/services/languages.ts` is the first request: the list of interface languages                       |
| Handling of 401, 403, 404 and 500                                               | `src/app/queryClient.ts`, one place for all requests. The section below says what each status leads to                                                                                                                                                                                                                                                                                          |
| A global error handler                                                          | `src/app/RouteErrorPage.tsx` is the error boundary of the routes: a page that fails is replaced by a message, and the menu stays on the screen                                                                                                                                                                                                                                                  |
| Clear error messages and loading states                                         | Messages: `src/shared/components/ToastList.tsx` and `ErrorMessage.tsx`; the text of a refusal is chosen by the name of its reason in `src/shared/services/refusals.ts`. Loading: `src/shared/components/LoadingPlaceholder.tsx`, shown while a page, its texts or a request are loading                                                                                                         |
| Global state                                                                    | Data of the server is kept by TanStack Query, also the person who has signed in: `src/shared/services/me.ts`. Zustand keeps only what does not come from the server: the messages to the user, `src/shared/services/toasts.ts`, and the role whose menu a person with both roles saw last, `src/app/menuRole.ts`                                                                                |
| Basic logging                                                                   | `src/shared/services/logger.ts` writes every failure to the browser console: failed requests, failed pages and rejected promises. ESLint forbids `console` anywhere else                                                                                                                                                                                                                        |
| Interface texts outside the code, a choice of the language                      | `public/locales/<language>/<section>.json`, English and Russian. ESLint rejects a text written in the markup. The list of languages in `src/shared/components/LanguageSwitcher.tsx` comes from the server                                                                                                                                                                                       |
| Reusable components and layout components                                       | `src/app/AppLayout.tsx` is the frame of every page, `src/app/MainMenu.tsx` is the main menu; `src/shared/components` holds the components all sections use: the page heading, the button, the loading placeholder, the messages. The components are written for this project, no UI library is used                                                                                             |
| Responsive layout                                                               | The styles are written for a narrow screen from 360 px; from 1024 px the menu moves from the bottom of the screen to the left side and shows the full names of the sections instead of the short ones: `src/app/MainMenu.module.css`, `src/app/AppLayout.module.css`                                                                                                                            |
| CSS architecture                                                                | `src/shared/styles/tokens.css` names every colour, font, size and spacing of the visual style as a variable; every component has its own style file (CSS Modules) and takes the values from the variables. Stylelint rejects a colour or a size written in a component: `stylelint.config.js`. Another visual style is one more set of values for the same variables                            |
| ESLint and a formatter                                                          | `eslint.config.js`, `stylelint.config.js` and `.prettierrc.json`. The type `any` and styles written in the markup are errors                                                                                                                                                                                                                                                                    |
| Unit tests of key components and services, tests of states and of the API logic | Component tests next to the code: `src/shared/services/request.test.ts`, `src/app/queryClient.test.tsx`, `src/shared/components/*.test.tsx`, `src/app/App.test.tsx`. The section "Tests" below says what they cover                                                                                                                                                                             |
| End-to-end tests                                                                | The folder `e2e`: the sign-in page, the choice of the language, the menu, an unknown address                                                                                                                                                                                                                                                                                                    |
| Accessibility                                                                   | `e2e/accessibility.spec.ts` checks every page against WCAG 2.1, levels A and AA, in two window sizes                                                                                                                                                                                                                                                                                            |
| Checks on every push                                                            | `.github/workflows/checks.yml`: the code style, the style files, the code format, the generated types, the build, the component tests with the coverage threshold (one of them compares the files of interface texts of the languages), the end-to-end tests with the accessibility check, the mutation tests of the request layer, and the licences and known vulnerabilities of the libraries |

## The pages and their addresses

| Section              | Address                                       | Page                               | Who may open it      |
| -------------------- | --------------------------------------------- | ---------------------------------- | -------------------- |
| Sign in              | `/sign-in`                                    | Sign in                            | A guest              |
| Lessons              | `/lessons`                                    | Lessons                            | A teacher            |
| Lessons              | `/lessons/:lessonId`                          | Lesson summary                     | A teacher            |
| Students             | `/students`                                   | Students                           | A teacher            |
| Students             | `/students/:studentId`                        | Student card                       | A teacher            |
| Students             | `/students/:studentId/proposals/:proposalId`  | Adaptation proposal with rationale | A teacher            |
| Students             | `/students/:studentId/homework/new`           | Homework assignment                | A teacher            |
| Library              | `/library`                                    | Author's library                   | A teacher, a learner |
| Library              | `/library/upload`                             | Material upload                    | A teacher, a learner |
| Library              | `/library/materials/:materialId/split`        | Document split                     | A teacher, a learner |
| Library              | `/library/materials/:materialId/report`       | Parsing report                     | A teacher, a learner |
| Library              | `/library/materials/:materialId/flagged`      | Confirmation of flagged items      | A teacher, a learner |
| Library              | `/library/exercises/:exerciseId/presentation` | Exercise presentation              | A teacher, a learner |
| Today                | `/today`                                      | Daily queue                        | A learner            |
| Today                | `/today/tasks/:taskId`                        | Task and answer result             | A learner            |
| My level             | `/level`                                      | My level                           | A learner            |
| Profile and settings | `/profile`                                    | Profile and settings               | A teacher, a learner |

Any other address shows the message "Nothing found" to a person who has signed in; a guest gets to the Sign in page from it, as from every closed page. Every page shows its heading; the content of a page arrives together with its feature. The Sign in page and the Profile and settings page also hold the choice of the interface language.

## Who has signed in and where a person gets to

When the application opens, it asks the server "who am I" (`GET /api/v1/users/me`, `src/shared/services/me.ts`). The answer is kept by TanStack Query only: nothing about the person is stored in the browser. Until the answer comes, the page says "Loading..."; after ten seconds the words change to "The app is starting. This takes a few minutes.", because the server of the free hosting plan sleeps when nobody uses it and needs a few minutes to wake up.

`src/app/access.ts` is the one place that decides who may see a page; the frame of the page, `src/app/AppLayout.tsx`, asks it before it shows anything. A page for a guest is marked in the list of routes with `handle: { guest: true }`; every other page is closed. The role of a section is written into each of its routes, and the page is judged by the route the router has chosen (`src/app/openedRoute.ts`), so another spelling of an address, such as `/Students`, opens nothing more than the address itself.

| Who opens what                                                | Where the person gets to                                                                                                                                                                |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A guest opens a closed page                                   | The Sign in page; the address of the closed page, with the place inside the page, is kept in the parameter `from`                                                                       |
| A person signs in, or is signed in and opens the Sign in page | The page from the parameter `from`, if the browser reads it as an address inside the application; otherwise the home page                                                               |
| A person opens the address `/`                                | The home page: Lessons for a teacher, Daily queue for a learner                                                                                                                         |
| A person opens a page of the other role                       | The home page                                                                                                                                                                           |
| The session ends in the middle of the work                    | The Sign in page with the message "Your session has ended. Sign in to continue where you stopped."; the address of the open page is kept, so the person returns to it after the sign-in |

The session has ended when the server answers 401 with the reason `auth.unauthenticated`, or 401 without a description, to any request, and when it stops knowing the person at the next "who am I". The first answer 401 to "who am I" means a guest, and a guest is told nothing. The answer 401 with another reason, such as `auth.invalid-credentials`, refuses that one request: the person stays signed in and reads the text of the reason. While a person is taken to another page, the page says "Loading...".

The menu shows the sections of the role of the person. A person with both roles sees the sections of the role the open page belongs to.

The interface language is taken in this order: the language remembered on the device, the language of the browser, English. After the answer "who am I" the interface switches to the language of the profile. The device remembers only the code of the last language, chosen by a guest or taken from the profile, so the pages before the sign-in open in it next time.

## What a failed request leads to

| Answer of the server             | What the person sees                                                                                                                                                                                                                         |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401, the person is not signed in | The Sign in page opens; a person whose session has ended reads a message about it and returns to the open page after the sign-in                                                                                                             |
| 403, no access                   | The heading "No access" in place of the page                                                                                                                                                                                                 |
| 404, not found                   | The heading "Nothing found" in place of the page                                                                                                                                                                                             |
| 500 and above                    | A request for data is repeated twice, then the message "Try again in a minute" appears                                                                                                                                                       |
| No answer at all                 | A request for data is repeated twice, then the message "No connection" appears                                                                                                                                                               |
| The browser is offline           | The message "No connection" appears at once; the requests wait and go on by themselves when the connection is back, and the message disappears                                                                                               |
| Too many attempts, 429           | The text of the reason and the time to wait: "Too many attempts. Try again in 58 seconds."; a repeated refusal keeps one message with the latest time, and an answer without a reason gets the spare text with the time, also in one message |
| Any other refusal                | The text of its reason; a reason that has no text yet gets the message "It did not work"                                                                                                                                                     |

A message says what did not work and what the person can do; it does not say what the person sees without it, and it does not mention the server. Every refusal that an action can get from the server receives its own text together with that action. "It did not work" is the spare text for a refusal that has no text of its own yet.

The server names the reason of a refusal in the field `code` of the error body, for example `auth.too-many-attempts`. The text of a reason stands in `public/locales/<language>/common.json` under `refusals` and the same name, so a new reason needs a text and no code. The sign-in and access reasons `auth.*` have their texts in English and in Russian. When the server asks for a pause, the header `Retry-After` gives its length in seconds. A pause shorter than a minute is told in seconds, a longer one in minutes, rounded up. The browser builds the words "in 58 seconds" itself, in the language of the interface (`Intl.RelativeTimeFormat`), so a language with other word forms needs no code either.

The choice of the language is an auxiliary part of a page. If the list of languages does not arrive, the choice is not shown, the page is not replaced and keeps working in the current language. A lost connection, the answers 401 and 500 and any other refusal are handled as the table says. Only for the answers 403 and 404 nothing is written on the screen: the person can do nothing about them.

The `requestId` of the error body is not shown on the screen. It is written to the log of the browser together with the failure, and the same number stands in the log of the server.

## The anti-forgery token

The server gives the token in the cookie `XSRF-TOKEN` and expects it back in the header `X-XSRF-TOKEN` of every changing request: `POST`, `PUT`, `PATCH`, `DELETE`. `src/shared/services/request.ts` adds the header, so a page or a form never deals with the token.

- The token is read from the cookie at the moment of each request and is not kept: the server gives a new one after a sign-in and a sign-out.
- If the browser holds no token yet, a reading request is sent first, and the server gives the token with its answer.
- A changing request is never sent without the token. If the reading request fails or brings no token, the caller gets that failure and the changing request does not leave the browser.
- If the server refuses the token (`auth.csrf`), a new one is taken and the request is sent once more. The server has not carried out the refused request, so the repetition changes nothing twice. A second refusal is reported as any other failure, and so is the first one when the server gives the same token again: the request is not repeated with a token that was refused.

## The API description and the generated types

The server keeps the description of its API in `docs/api/openapi.json` of `ilp-backend`. This repository holds a copy of that file in `api/openapi.json`.

When the API of the server changes:

1. Copy the new `docs/api/openapi.json` from `ilp-backend` to `api/openapi.json`.
2. Run `npm run api:types`.
3. Run `npm run build`: it names every place of the code that no longer fits the new description.
4. Commit `api/openapi.json` together with the folder `src/shared/models/api`.

The check on GitHub generates the types again and fails when they differ from the committed ones.

## Tests

The rules for the names and the structure of tests are common to both projects and are kept in the repository of the server: [testing conventions](https://github.com/samitova-ekaterina/ilp-backend/blob/develop/docs/testing-conventions.md). A defect that a test has found is recorded in [defects found by automated tests](https://github.com/samitova-ekaterina/ilp-backend/blob/develop/docs/defects-found-by-tests.md).

| Kind                                      | Tools                                       | Command                      | Report                                                               |
| ----------------------------------------- | ------------------------------------------- | ---------------------------- | -------------------------------------------------------------------- |
| Component tests with a coverage threshold | Vitest, Testing Library, MSW                | `npm run test`               | `reports/coverage/index.html`, `reports/tests/junit.xml`             |
| End-to-end tests                          | Playwright                                  | `npm run test:e2e`           | `reports/e2e/index.html`, `reports/tests/junit-e2e.xml`              |
| Accessibility check                       | axe-core inside the end-to-end tests        | `npm run test:e2e`           | The same report                                                      |
| Mutation tests                            | Stryker                                     | `npm run test:mutation`      | `reports/mutation/index.html`                                        |
| Licences of the libraries                 | license-checker-rseidelsohn, spdx-satisfies | `npm run libraries:licences` | `reports/licences/licences.csv`                                      |
| Known vulnerabilities                     | `npm audit`                                 | `npm run libraries:audit`    | The output of the command; on GitHub also `reports/audit/audit.json` |

`npm run check` runs all of them except the mutation tests and the check for vulnerabilities. On GitHub every kind is a job of the workflow, and its report is kept with the run: `test-and-coverage-reports`, `end-to-end-report`, `mutation-report`, `library-reports`.

**Component tests.** A test lies next to the file it checks and is named after it. The folder `src/shared/testing` prepares the tests: the answers of the server are replaced by prepared ones at the level of the network, so the code of requests runs as it is; a request no test has prepared an answer for fails the test, also a test that expects a failure of the network; the files of interface texts are given to the tests unchanged, so a test reads the texts a person reads. The tests cover the request layer (a successful answer, an answer without a body, the answers 401, 403, 404 and 500, an answer that is not JSON, no answer at all), what each failure leads to, the messages, the loading placeholder, the choice of the language, the main menu, the loss of the connection and every address of the application. One test compares the files of interface texts of the languages and fails when a text is missing in one of them.

**Coverage.** Every file in `src` is counted, also a file that no test opens. The file that starts the application (`src/main.tsx`), the tests and the folder `src/shared/testing` are not counted. The threshold is 80 % of lines. When coverage falls below it, tests are added; the threshold is not lowered.

**End-to-end tests and accessibility.** The tests open the built application, the same files the hosting platform serves, in three browser engines (Chromium, Firefox, WebKit) and in two window sizes: a phone 360 px wide and a computer. A run builds and serves the application itself on port 4173 and stops with an explanation when the port is taken, so the tests never open another copy of the project. They check that the sign-in page opens, that the language can be changed, that the menu leads from section to section and that an unknown address says so. On every page, on the two pages shown instead of a page and on a message about a failure, axe-core looks for errors of WCAG 2.1, levels A and AA, the contrast of text included; every page is also checked for sideways scrolling.

**Mutation tests.** Stryker changes the code of eight files in small ways, one change at a time: `src/shared/services/request.ts`, `refusals.ts`, `toasts.ts`, `languages.ts`, `me.ts`, `src/app/queryClient.ts`, `src/app/access.ts` and `src/app/openedRoute.ts`. They decide what a person sees when a request fails and who may see a page. The run fails when the component tests notice less than 80 % of the changes.

**Libraries.** The licence check covers the libraries that go into the application; the allowed list is in `scripts/licences.mjs`. license-checker-rseidelsohn collects the libraries, and spdx-satisfies compares each licence with the list as an expression: with `AND` every part has to be allowed, and a text that is not a licence expression is refused. OFL-1.1 is allowed only to the packages of fonts, which are told by the names `@fontsource/` and `@fontsource-variable/`. Only the project itself is left out: a library marked as private is listed and refused until a person reads its licence. The examples in `scripts/licences.test.mjs` run before the check. The rule behind the list and the check on the server are described in [checks of the libraries](https://github.com/samitova-ekaterina/ilp-backend/blob/develop/docs/library-checks.md). `npm audit` reads all packages, the build and check tools included, and fails on a critical vulnerability.

### What the tests do not cover

| What                                                      | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The work of the application together with the real server | The repository holds no server; the end-to-end tests answer the requests of the application themselves: the list of languages and "who am I". Tests with a started server come with the sign-in pages                                                                                                                                                                                                                                                                                                                             |
| Safari on a device of Apple                               | The tests run WebKit, the engine of Safari, in the build that Playwright provides, not Safari itself                                                                                                                                                                                                                                                                                                                                                                                                                              |
| The look of the pages                                     | No test compares screenshots. The tests check the structure of a page, its accessibility and the absence of sideways scrolling                                                                                                                                                                                                                                                                                                                                                                                                    |
| Work with a keyboard only and with a screen reader        | An automatic check finds only a part of accessibility problems; this part needs a person                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| The file that starts the application, `src/main.tsx`      | It only connects the parts; the end-to-end tests show that the application starts                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| One change of the mutation tests in `request.ts`          | An empty handler of a body that is not JSON gives the same result as the handler that is there, so no test can tell them apart                                                                                                                                                                                                                                                                                                                                                                                                    |
| Vulnerabilities below critical in the check tools         | On the day the check was added `npm audit` reported several of moderate severity inside Stryker and the licence checker. These tools read the files of the project and are not a part of the application, and `npm audit fix` cannot remove the vulnerabilities, because the tools fix the versions of the packages concerned. The licence checker is kept at version 4: version 5 brings packages of npm itself with more known vulnerabilities, one of them of high severity. The saved report of every run lists what is found |

Property-based tests are not used in the front end yet. Such a test checks a calculation on many generated values. The front end has one small calculation so far, the length of a pause told in seconds or in minutes (`src/shared/services/refusals.ts`): its boundaries are checked by examples and by the mutation tests.

## How the application is deployed

The application is a static site on Render. Its public address is `https://ilp-frontend-apex.onrender.com`.

- [`render.yaml`](render.yaml) describes the site for Render: the build command, the folder with the built files and two rules.
- Render builds and publishes a new version only when all checks of the commit have passed.
- The first rule passes every request that starts with `/api` to the server, `https://ilp-backend-7jv7.onrender.com`. The browser sees one address for the pages and for the API, the same as during development.
- The second rule opens the application at any other address, so a page can be reloaded or opened by a link.

What the one address costs was measured on 03.12.2026 from one computer with the request for the list of languages, 20 requests each way. The values are medians.

| How the requests are sent                          | Straight to the server | Through the address of the site | Added time |
| -------------------------------------------------- | ---------------------- | ------------------------------- | ---------- |
| A new connection for every request                 | 128 ms                 | 448 ms                          | 320 ms     |
| One connection for all requests, as a browser does | 90 ms                  | 410 ms                          | 320 ms     |

The free service of the server stops after 15 minutes without requests. A request sent through the address of the site while the server was stopped waited 157 seconds and then received the usual answer; no error came back. During this time the page shows the loading placeholder.

## The pipeline

The checks of this repository run in GitHub Actions; the file is [`.github/workflows/checks.yml`](.github/workflows/checks.yml). They start on every push, on a pull request into `develop` or `main`, and by hand.

| Job                                     | What it does                                                                                                                        |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Code style                              | Checks the code with ESLint, the style files with Stylelint and the format with Prettier                                            |
| Build                                   | Checks that the generated API types match the saved API description, checks the types and builds the application                    |
| Tests and coverage                      | Runs the component tests and checks that they cover at least 80 % of the lines                                                      |
| End-to-end tests and accessibility      | Opens the built application in three browser engines and two window sizes and runs the end-to-end tests with an accessibility check |
| Mutation tests                          | Changes the code of the request layer in small ways and checks that the tests notice                                                |
| Libraries: licences and vulnerabilities | Checks the licences of the libraries and runs `npm audit`; a critical vulnerability fails the run                                   |
| All checks                              | Is green only when every other job is green                                                                                         |

The four jobs before the last one run at the same time, after the build; the job All checks waits for every other job.

The jobs Code style, Tests and coverage, End-to-end tests and accessibility, Mutation tests and Libraries write their results to the first page of the run: the numbers of the tests, the coverage of lines, the results of the three code style checks, the detected mutants, the licences and the vulnerabilities. The tables are written by the script [`scripts/write-summary.mjs`](scripts/write-summary.mjs), also when a job fails.

Every run saves the built site and four sets of reports: the tests and the coverage, the end-to-end tests, the mutation tests, the licences and the vulnerabilities. Render publishes a new version only when all checks of the commit have passed.

The branches `develop` and `main` are protected by a ruleset described in [`.github/rulesets/green-pipeline.json`](.github/rulesets/green-pipeline.json): a change reaches them only through a pull request, the job All checks must be green, and the branch must hold the latest changes of the target branch. In the trial on 08.12.2026, [pull request #289](https://github.com/samitova-ekaterina/ilp-frontend/pull/289) with a test that fails on purpose was blocked, and GitHub refused to merge it. The command that applies the file and the details are in [the common document](https://github.com/samitova-ekaterina/ilp-backend/blob/develop/docs/pipeline.md#the-rule-for-develop-and-main).

The pipelines of both repositories, the environments and the table of the CI/CD criterion are described in [the common document](https://github.com/samitova-ekaterina/ilp-backend/blob/develop/docs/pipeline.md).

## Status and plan

The project is in active development on the `develop` branch.

- Implemented now: see the sections above.
- Planned: screens, forms with validation.
- Each planned piece of work is an issue with sub-issues: [milestones](https://github.com/samitova-ekaterina/ilp-frontend/milestones), [issues](https://github.com/samitova-ekaterina/ilp-frontend/issues).
