import { a } from "./a.js";
import { b } from "./b.js";
import { heavy } from "./heavy.js";

export function App() {
  return `${a}${b}${heavy()}`;
}
