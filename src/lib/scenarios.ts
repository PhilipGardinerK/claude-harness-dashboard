/** Example conversations for the conversation test. Generic, text-only questions of the kind a developer asks in a working session. */
export type Scenario = { id: string; title: string; turns: string[] };

export const SCENARIOS: Scenario[] = [
  {
    id: "ci",
    title: "Debugging a failing CI pipeline",
    turns: [
      "My Python tests pass locally but fail in CI. What are the first things I should check?",
      "It turns out CI uses a different Python version from my laptop. How do I pin it so they match?",
      "Installs are now the slowest step in CI. How can I speed them up?",
      "Should I cache the virtual environment or just the package download cache?",
      "Give me a short checklist I can paste into the README so the team avoids this next time.",
    ],
  },
  {
    id: "monorepo",
    title: "Working in a pnpm monorepo",
    turns: [
      "I have a pnpm workspace with several packages. How do I run only one package's tests?",
      "How do I run tests only for the packages that changed on a branch?",
      "CI installs dependencies from scratch every time. What should I cache?",
      "What commit message format works well when a change touches several packages?",
      "Summarise all of that as a short team guide.",
    ],
  },
  {
    id: "review",
    title: "Reviewing and shipping a change",
    turns: [
      "Write a short checklist for reviewing a pull request that changes database migrations.",
      "What could go wrong if the migration runs while the old version of the app is still serving traffic?",
      "How should I split this into small, reviewable pull requests?",
      "Draft the description for the first pull request in that series.",
    ],
  },
];
