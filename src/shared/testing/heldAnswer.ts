// The server holds an answer until the test lets it go: what the screen shows meanwhile is seen on a machine of any speed.
export function anAnswerHeldBack() {
  let letItGo = () => {};
  const untilLetGo = new Promise<void>((resolve) => {
    letItGo = resolve;
  });
  let asked = 0;
  return {
    // Awaited inside a handler of the server before it answers.
    held: async () => {
      asked += 1;
      await untilLetGo;
    },
    letItGo: () => letItGo(),
    asked: () => asked,
  };
}
