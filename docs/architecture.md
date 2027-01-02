# Front-end architecture

This document describes the structure of the application, the flow of data, the navigation between pages and the reasons for the chosen tools. The [README](../README.md#where-the-front-end-criterion-is-implemented) lists the files that implement each requirement and the [current status](../README.md#status-and-plan) of the work.

## Structure

An arrow means "depends on": the code at the start of the arrow imports the code at its end.

```mermaid
flowchart TB
  subgraph APP["src/app"]
    main["App.tsx<br/>starts the application"]:::app
    router["router.tsx<br/>routes, loads pages on demand"]:::app
    client["queryClient.ts<br/>handles failed requests"]:::app
    layout["AppLayout.tsx<br/>page frame, menu, messages"]:::app
    access["access.ts<br/>decides who can open a page"]:::app
    main --> router
    main --> client
    router --> layout
    layout --> access
  end
  subgraph FEATURES["src/features: one folder per section"]
    pages["pages"]:::feature
    parts["components"]:::feature
    logic["services"]:::feature
    pages --> parts
    pages --> logic
    parts --> logic
  end
  subgraph SHARED["src/shared"]
    ui["components<br/>buttons, fields, dialogs"]:::shared
    services["services<br/>requests, current user, messages"]:::shared
    models["models<br/>types generated from the API description"]:::shared
    i18n["i18n<br/>interface texts"]:::shared
    ui --> services
    services --> models
    services --> i18n
  end
  api["Server API, /api/v1"]:::external
  APP --> FEATURES
  APP --> SHARED
  FEATURES --> SHARED
  services -->|"HTTP"| api
  classDef app fill:#dae8fc,stroke:#333,color:#111
  classDef feature fill:#d5e8d4,stroke:#333,color:#111
  classDef shared fill:#f0f0f0,stroke:#333,color:#111
  classDef external fill:#ffffff,stroke:#333,color:#111
  style APP fill:#f7fbff,stroke:#777,color:#111
  style FEATURES fill:#f7fdf7,stroke:#777,color:#111
  style SHARED fill:#fcfcfc,stroke:#777,color:#111
  linkStyle default stroke:#7a828a
```

The sections are `auth`, `library`, `lessons`, `level`, `profile`, `students` and `today`. A section can use `src/shared` but not another section, and `src/shared` does not depend on any section. ESLint checks these rules, and the pipeline fails if they are broken.

## Approach

The application uses a component-based approach and is divided into feature modules, one for each section of the product. Each section has the same structure:

| Folder       | Responsibility                                                                                       |
| ------------ | ---------------------------------------------------------------------------------------------------- |
| `pages`      | One component per route. A page combines smaller components and handles the loading and error states |
| `components` | Parts of the interface used only in this section                                                     |
| `services`   | Hooks and functions that send requests and apply the rules of the section                            |

### Data flow

```mermaid
flowchart TB
  page["Page and its components"]:::feature
  form["React, React Hook Form<br/>state of one page"]:::state
  service["Service hook"]:::shared
  store["Zustand<br/>shared client state"]:::state
  query["TanStack Query<br/>server data"]:::state
  request["request.ts<br/>sends all API requests"]:::shared
  api["Server API, /api/v1"]:::external
  page <-->|"form values"| form
  page -->|"calls"| service
  page <-->|"current role"| store
  service -->|"success message"| store
  service -->|"query or mutation"| query
  query -->|"runs the request"| request
  request <-->|"HTTP"| api
  query -->|"data, loading, error"| page
  classDef feature fill:#d5e8d4,stroke:#333,color:#111
  classDef shared fill:#f0f0f0,stroke:#333,color:#111
  classDef state fill:#fff2cc,stroke:#333,color:#111
  classDef external fill:#ffffff,stroke:#333,color:#111
  linkStyle default stroke:#7a828a
```

Pages do not call the API directly. A page calls a hook from a service, and TanStack Query runs the request, stores the result and updates every page that uses it.

State is kept in three places:

| State               | Tool                   | Examples                                                                     |
| ------------------- | ---------------------- | ---------------------------------------------------------------------------- |
| Server data         | TanStack Query         | The current user, the list of language levels                                |
| Shared client state | Zustand                | Messages to the user, the current role of a user who both teaches and learns |
| State of one page   | React, React Hook Form | Form values, an open dialog                                                  |

Micro front ends were not used because one developer builds and releases the whole application. A single Flux store was not used either: most of the data comes from the server, and TanStack Query already manages it.

## Navigation

The diagram shows the routes of the main user scenarios. The grey pages do not require an account, and the blue pages are sections of the main menu. "Signed in" is not a page: it marks the point where the menu becomes available. Back links and signing out are not shown.

```mermaid
flowchart TB
  confirm["E-mail confirmation"]:::guest --> signIn["Sign in"]:::guest
  signIn <--> create["Create account"]:::guest
  signIn --> forgot["Forgot password"]:::guest
  forgot -->|"link in an e-mail"| reset["New password"]:::guest
  reset --> signIn
  signIn ----> home(["Signed in"]):::menu
  create ---> home
  home --> profile["Profile"]:::menu
  home --> library["Library"]:::menu
  home -->|"teacher"| lessons["Lessons"]:::menu
  home -->|"learner"| today["Today"]:::menu
  library --> report["Parsing report"]:::page
  library --> flagged
  report --> flagged["Flagged places"]:::page
  flagged -->|"approve"| library
  today -->|"start"| task["Task and result"]:::page
  task -->|"next task"| task
  task -->|"all done"| today
  library <--> upload["Upload material"]:::page
  today --> upload
  lessons --> upload
  classDef guest fill:#f0f0f0,stroke:#333,color:#111
  classDef menu fill:#dae8fc,stroke:#333,color:#111
  classDef page fill:#d5e8d4,stroke:#333,color:#111
  linkStyle default stroke:#7a828a
```

- After signing in or creating an account, a teacher sees Lessons first and a learner sees Today. A user with both roles returns to the section that was open last and can switch between Lessons and Today.
- A guest who opens a page that requires an account is sent to Sign in and then back to that page.
- A user who opens a page for the other role is sent to their own first page. Library and Profile are available to both roles.
- On Today, Upload material is available only to learners who study on their own.
- The links in e-mails open New password and E-mail confirmation. These two pages also work for a user who is already signed in.

The README lists [all routes and who can open them](../README.md#the-pages-and-their-addresses).

## Technology choices

| Area                | Choice                         | Reason                                                                                                                                                                   | Alternatives                                                                                                                                             |
| ------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework           | React, TypeScript              | Logic and markup use one language, and one compiler checks the types from the API response to the page. React also has a large community, which helps a single developer | Angular defines the structure of the whole application, which is more than this project needs. Vue needs a separate tool to check the types in templates |
| Build tool          | Vite                           | It needs little configuration and shares it with the component tests                                                                                                     | Webpack needs more configuration. Create React App is deprecated. Next.js includes its own server, but the ILP server is written in Java                 |
| Routing             | React Router                   | It loads pages on demand and shows an error page for one route without hiding the menu                                                                                   | TanStack Router has fewer learning resources                                                                                                             |
| Server data         | TanStack Query                 | It handles loading, errors and retries in the same way on every page                                                                                                     | Custom code would repeat this logic. RTK Query requires Redux                                                                                            |
| Shared client state | Zustand                        | There is little shared state, and a store takes only a few lines of code                                                                                                 | Redux Toolkit needs more code. React Context re-renders all its consumers when the value changes                                                         |
| Forms               | React Hook Form, Zod           | Validation rules are defined in one place, and typing does not re-render the whole form                                                                                  | With React alone, validation and error handling would have to be written by hand                                                                         |
| Styles              | CSS Modules, custom components | The product has its own visual design. Colours, fonts and spacing are CSS variables, so a new visual style changes only their values                                     | A UI library would bring its own design. Tailwind CSS would add another notation to the markup                                                           |
