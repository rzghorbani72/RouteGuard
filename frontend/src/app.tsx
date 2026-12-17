import type { ReactElement } from "react";
import { messages } from "./messages";

export function App(): ReactElement {
  return (
    <main>
      <h1>{messages.en.appName}</h1>
      <p>{messages.en.description}</p>
    </main>
  );
}
